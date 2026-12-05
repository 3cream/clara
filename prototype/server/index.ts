import "dotenv/config";
import express from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HealthInfo, TutorEvent } from "../shared/events.js";
import { MODEL, runLiveTurn, type Session } from "./brain.js";
import { AVATAR_ENABLED, avatarSetupProblem, createAvatarSession, getAvatarPhoto } from "./avatar.js";
import { runDemoTurn } from "./demo.js";
import { ANAM_SPEAKS, synthesize, VOICE_ENABLED, VOICE_SAMPLE_RATE, voiceSetupProblem } from "./voice.js";
import { TUTOR_NAME } from "./persona.js";

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const DEMO = process.env.DEMO_MODE === "1" || (!hasKey && process.env.DEMO_MODE !== "0");
const PORT = Number(process.env.PORT ?? 8787);
const SESSION_TTL_MS = 60 * 60 * 1000;

const sessions = new Map<string, Session>();
setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.lastUsed > SESSION_TTL_MS) sessions.delete(id);
}, 60_000).unref();

const app = express();
app.use(express.json({ limit: "64kb" }));

app.get("/api/health", async (_req, res) => {
  const info: HealthInfo = {
    mode: DEMO ? "demo" : "live",
    tutor: TUTOR_NAME,
    model: DEMO ? null : MODEL,
    avatar: AVATAR_ENABLED,
    avatarPhoto: await getAvatarPhoto(),
    avatarVoice: AVATAR_ENABLED && VOICE_ENABLED ? { sampleRate: VOICE_SAMPLE_RATE } : null,
  };
  res.json(info);
});

app.post("/api/session", (_req, res) => {
  const id = randomUUID();
  sessions.set(id, { messages: [], interrupted: false, lastUsed: Date.now() });
  res.json({ sessionId: id });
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
  if (!VOICE_ENABLED) return void res.status(503).json({ error: "Voice not set up" });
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
  const { sessionId, text } = req.body ?? {};
  const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
  if (!session) return void res.status(404).json({ error: "Unknown or expired session. Start a new call." });
  if (typeof text !== "string" || !text.trim() || text.length > 4000) {
    return void res.status(400).json({ error: "Text must be 1 to 4000 characters." });
  }
  session.lastUsed = Date.now();

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  const emit = (e: TutorEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);

  // When the student interrupts, the browser drops the connection and we stop generating.
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });

  try {
    await (DEMO ? runDemoTurn : runLiveTurn)(session, text.trim(), emit, abort.signal);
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
