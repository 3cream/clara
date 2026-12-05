import "dotenv/config";
import express from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HealthInfo, TutorEvent } from "../shared/events.js";
import { MODEL, runLiveTurn, summarizeCall, type Session, type Snapshot } from "./brain.js";
import { AVATAR_ENABLED, avatarSetupProblem, createAvatarSession, getAvatarPhoto } from "./avatar.js";
import { runDemoTurn } from "./demo.js";
import { ANAM_SPEAKS, synthesize, TTS_READY, VOICE_ENABLED, VOICE_SAMPLE_RATE, voiceSetupProblem } from "./voice.js";
import { TUTOR_NAME } from "./persona.js";
import { addCall, briefing, deleteNote, deleteStudent, getStudent, listStudents } from "./students.js";

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const DEMO = process.env.DEMO_MODE === "1" || (!hasKey && process.env.DEMO_MODE !== "0");
const PORT = Number(process.env.PORT ?? 8787);
const SESSION_TTL_MS = 60 * 60 * 1000;

const sessions = new Map<string, Session>();
setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.lastUsed <= SESSION_TTL_MS) continue;
    sessions.delete(id);
    void finishCall(s, (s.lastUsed - s.startedAt) / 1000); // the tab closed without ending the call
  }
}, 60_000).unref();

/** Saves the call to the student's memory: Clara's own summary of it, for next time. */
async function finishCall(session: Session, seconds: number): Promise<string> {
  if (session.summarized || !session.studentId || !getStudent(session.studentId)) return "";
  session.summarized = true;
  let summary = "";
  try {
    summary = DEMO ? "" : await summarizeCall(session);
  } catch (err) {
    console.error("[call summary failed]", err instanceof Error ? err.message : err);
  }
  // A call that ended within seconds and taught nothing isn't worth a line on the parent page.
  if (summary || seconds >= 20) addCall(session.studentId, seconds, summary);
  return summary;
}

const app = express();
// Turns can carry a camera snapshot, so they get a bigger size limit than everything else.
const smallJson = express.json({ limit: "64kb" });
const turnJson = express.json({ limit: "3mb" });
app.use((req, res, next) => (req.path === "/api/turn" ? turnJson : smallJson)(req, res, next));

app.get("/api/health", async (_req, res) => {
  const info: HealthInfo = {
    mode: DEMO ? "demo" : "live",
    tutor: TUTOR_NAME,
    model: DEMO ? null : MODEL,
    avatar: AVATAR_ENABLED,
    avatarPhoto: await getAvatarPhoto(),
    avatarVoice: AVATAR_ENABLED && VOICE_ENABLED ? { sampleRate: VOICE_SAMPLE_RATE } : null,
    voice: TTS_READY ? { sampleRate: VOICE_SAMPLE_RATE } : null,
    avatarProblem: avatarSetupProblem(),
  };
  res.json(info);
});

app.post("/api/session", (req, res) => {
  const id = randomUUID();
  const asked = typeof req.body?.studentId === "string" ? req.body.studentId : undefined;
  const studentId = asked && getStudent(asked) ? asked : undefined;
  sessions.set(id, { messages: [], interrupted: false, lastUsed: Date.now(), startedAt: Date.now(), studentId });
  res.json({ sessionId: id });
});

// The call ended. Clara writes her note about it, and the app learns which student it was.
app.post("/api/session/end", async (req, res) => {
  const { sessionId, seconds } = req.body ?? {};
  const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
  if (!session) return void res.json({ studentId: null, summary: "" });
  const secs = typeof seconds === "number" && seconds >= 0 ? seconds : (Date.now() - session.startedAt) / 1000;
  const summary = await finishCall(session, secs);
  sessions.delete(sessionId);
  const student = session.studentId ? getStudent(session.studentId) : undefined;
  res.json({ studentId: student?.id ?? null, name: student?.name ?? null, summary });
});

// Clara's memory, for the "Who's calling?" picker and the parent page.
// Anyone who can reach this server can read it: fine on your own computer, not on the internet.
app.get("/api/students", (_req, res) => res.json({ students: listStudents() }));
app.get("/api/students/:id", (req, res) => {
  const s = getStudent(req.params.id);
  if (!s) return void res.status(404).json({ error: "No such student" });
  res.json(s);
});
app.delete("/api/students/:id", (req, res) => {
  res.status(deleteStudent(req.params.id) ? 204 : 404).end();
});
app.delete("/api/students/:id/notes/:noteId", (req, res) => {
  res.status(deleteNote(req.params.id, req.params.noteId) ? 204 : 404).end();
});

// Hands the browser a short-lived Anam token so it can stream Clara's live face.
app.post("/api/avatar/session", async (_req, res) => {
  try {
    res.json({ sessionToken: await createAvatarSession() });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    console.error("[avatar session failed]", why);
    // Anam's own error text (for example a wrong key). It never contains the key itself.
    res.status(AVATAR_ENABLED ? 502 : 503).json({ error: why.slice(0, 300) });
  }
});

// The browser reports here when the live face fails, so the reason shows in this terminal too.
let lastProblemLog = 0;
app.post("/api/live-face-problem", (req, res) => {
  const why = typeof req.body?.why === "string" ? req.body.why.replace(/[\r\n]+/g, " ").slice(0, 400) : "";
  if (why && Date.now() - lastProblemLog > 2000) {
    lastProblemLog = Date.now();
    console.warn(`[live face failed in the browser, using photo mode] ${why}`);
  }
  res.status(204).end();
});

// One sentence of Clara's ElevenLabs voice, as raw PCM for Anam to lip-sync.
app.post("/api/tts", async (req, res) => {
  const text = req.body?.text;
  if (!TTS_READY) return void res.status(503).json({ error: "Voice not set up" });
  if (typeof text !== "string" || !text.trim() || text.length > 1000) {
    return void res.status(400).json({ error: "Text must be 1 to 1000 characters." });
  }
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  try {
    const upstream = await synthesize(text.trim(), abort.signal);
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" });
    const reader = upstream.body!.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(value);
    }
    res.end();
  } catch (err) {
    if (abort.signal.aborted) return;
    console.error("[tts failed]", err instanceof Error ? err.message : err);
    if (!res.headersSent) res.status(502).json({ error: "Voice unavailable" });
    else res.end();
  }
});

app.post("/api/turn", async (req, res) => {
  const { sessionId, text, image } = req.body ?? {};
  const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
  if (!session) return void res.status(404).json({ error: "Unknown or expired session. Start a new call." });
  if (typeof text !== "string" || !text.trim() || text.length > 4000) {
    return void res.status(400).json({ error: "Text must be 1 to 4000 characters." });
  }
  // An optional camera snapshot as a data URL, e.g. "data:image/jpeg;base64,...".
  let snapshot: Snapshot | undefined;
  if (typeof image === "string") {
    const m = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[2].length > 2_800_000) return void res.status(400).json({ error: "Camera snapshot must be a JPEG, PNG or WebP under 2 MB." });
    snapshot = { mediaType: m[1] as Snapshot["mediaType"], data: m[2] };
  }
  session.lastUsed = Date.now();
  // At the start of a call Clara is told what she remembers about this student, or that they're new.
  const said = text.trim().startsWith("[Call connected")
    ? `${text.trim()}\n${briefing(session.studentId ? getStudent(session.studentId) : undefined)}`
    : text.trim();

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  const emit = (e: TutorEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);

  // When the student interrupts, the browser drops the connection and we stop generating.
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });

  try {
    await (DEMO ? runDemoTurn : runLiveTurn)(session, said, emit, abort.signal, snapshot);
    if (!abort.signal.aborted) emit({ type: "done" });
  } catch (err) {
    console.error("[turn failed]", err);
    if (!abort.signal.aborted) emit({ type: "error", message: `${TUTOR_NAME} lost her train of thought. Try saying that again.` });
  }
  res.end();
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, () => {
  console.log(`${TUTOR_NAME} server on http://localhost:${PORT} (${DEMO ? "demo mode, no Claude key" : `live, ${MODEL}`})`);
  console.log(
    avatarSetupProblem() ??
      (VOICE_ENABLED
        ? "Live face on (Anam), voice from ElevenLabs. Run `npm run link-voice` once so Anam speaks her voice and she stops when you talk."
        : ANAM_SPEAKS
          ? "Live face on (Anam), speaking and listening with her voice"
          : "Live face on (Anam)"),
  );
  const vp = voiceSetupProblem();
  if (vp) console.log(vp);
});
