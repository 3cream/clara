import Anthropic from "@anthropic-ai/sdk";
import type { BoardAction, TutorEvent } from "../shared/events.js";
import { MEMORY_TOOLS, SYSTEM_PROMPT, TOOLS, TOOL_VALIDATORS, TUTOR_NAME } from "./persona.js";
import { addNote, createStudent, getStudent, type NoteKind, updateStudent } from "./students.js";

export const MODEL = process.env.TUTOR_MODEL ?? "claude-opus-5-5";
// Low effort keeps replies fast enough for a live call. Raise it if the tutor makes math mistakes.
const EFFORT = (process.env.TUTOR_EFFORT ?? "low") as "low" | "medium" | "high" | "xhigh" | "max";
const MAX_TOOL_ROUNDS = 6;

export interface Session {
  messages: Anthropic.Beta.BetaMessageParam[];
  interrupted: boolean;
  lastUsed: number;
  startedAt: number;
  /** The student on this call, once known. Memory tools save to this profile. */
  studentId?: string;
  /** Set once the end-of-call summary is saved, so it isn't written twice. */
  summarized?: boolean;
}

/** A camera snapshot sent with what the student said. */
export interface Snapshot { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string }

export type Emit = (event: TutorEvent) => void;

const client = new Anthropic();

const REDIRECT = "Let's get back to your schoolwork. What are you working on right now?";

// Only the newest snapshot is worth its tokens. Older ones become a short placeholder.
function dropOldSnapshots(messages: Anthropic.Beta.BetaMessageParam[]) {
  for (const m of messages) {
    if (m.role !== "user" || typeof m.content === "string") continue;
    if (!m.content.some((b) => b.type === "image")) continue;
    m.content = m.content.map((b) => (b.type === "image" ? { type: "text" as const, text: "[earlier camera snapshot]" } : b));
  }
}

/** Runs a memory tool and returns what Clara is told back. */
function runMemoryTool(session: Session, name: string, input: unknown): string {
  if (name === "set_student_profile") {
    const p = input as { first_name?: string; grade?: string };
    const existing = session.studentId ? getStudent(session.studentId) : undefined;
    if (existing) {
      updateStudent(existing.id, { name: p.first_name, grade: p.grade });
      return "Saved.";
    }
    if (!p.first_name) return "Ask their first name too, then save both.";
    session.studentId = createStudent(p.first_name, p.grade).id;
    return "Saved. You'll remember them next time.";
  }
  const p = input as { kind: NoteKind; fact: string };
  if (!session.studentId) return "Not saved yet: ask their first name and save it with set_student_profile first.";
  const r = addNote(session.studentId, p.kind, p.fact);
  return typeof r === "string" ? r : "Saved.";
}

export async function runLiveTurn(session: Session, userText: string, emit: Emit, signal: AbortSignal, snapshot?: Snapshot) {
  const note = session.interrupted ? "[The student interrupted you mid-sentence.] " : "";
  session.interrupted = false;
  if (snapshot) {
    dropOldSnapshots(session.messages);
    session.messages.push({
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: snapshot.mediaType, data: snapshot.data } },
        { type: "text", text: `[Camera snapshot of the student as they said this.] ${note}${userText}` },
      ],
    });
  } else {
    session.messages.push({ role: "user", content: note + userText });
  }

  let retries = 0;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let spoken = "";
    const stream = client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 64000,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages: session.messages,
        output_config: { effort: EFFORT },
        cache_control: { type: "ephemeral" },
        // If a safety check declines a turn, the API retries it on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal },
    );
    stream.on("text", (delta) => {
      spoken += delta;
      emit({ type: "text", delta });
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      retries = 0;
    } catch (err) {
      if (signal.aborted) {
        // Student barged in. Keep what was already said so the history stays truthful.
        if (spoken.trim()) session.messages.push({ role: "assistant", content: spoken });
        session.interrupted = true;
        return;
      }
      if (err instanceof Anthropic.APIError || retries++ >= 2) throw err;
      console.warn("stream dropped or tool input unparseable, retrying the turn");
      continue;
    }

    const u = message.usage;
    console.log(
      `[turn] stop=${message.stop_reason} in=${u.input_tokens} cache_read=${u.cache_read_input_tokens ?? 0} cache_write=${u.cache_creation_input_tokens ?? 0} out=${u.output_tokens}`,
    );

    if (message.stop_reason === "refusal") {
      emit({ type: "text", delta: (spoken ? " " : "") + REDIRECT });
      session.messages.push({ role: "assistant", content: REDIRECT });
      return;
    }

    const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (toolUses.length > 0 && message.stop_reason === "max_tokens") {
      throw new Error("tool input was cut off at max_tokens");
    }
    if (message.stop_reason !== "tool_use" || toolUses.length === 0) {
      session.messages.push({ role: "assistant", content: message.content });
      return;
    }

    session.messages.push({ role: "assistant", content: message.content });

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const validator = TOOL_VALIDATORS[use.name];
      const parsed = validator?.safeParse(use.input);
      if (!validator || !parsed?.success) {
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          is_error: true,
          content: `Invalid input for ${use.name}: ${parsed?.error?.message ?? "unknown tool"}. Fix it and try again.`,
        });
        continue;
      }
      if (MEMORY_TOOLS.has(use.name)) {
        results.push({ type: "tool_result", tool_use_id: use.id, content: runMemoryTool(session, use.name, parsed.data) });
        continue;
      }
      emit({ type: "board", action: { tool: use.name, input: parsed.data } as BoardAction });
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        content:
          use.name === "show_popup" && (parsed.data as { kind: string }).kind === "quiz"
            ? "Quiz is on screen. The student's pick will arrive as a bracketed note."
            : "Shown to the student.",
      });
    }
    session.messages.push({ role: "user", content: results });
  }
}

/** The call as plain text, for the end-of-call summary. Snapshots and tool details are left out. */
function transcript(session: Session): string {
  const lines: string[] = [];
  for (const m of session.messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content } as const] : m.content;
    for (const b of blocks ?? []) {
      if (b.type === "text" && b.text.trim()) lines.push(`${m.role === "user" ? "Student" : "Clara"}: ${b.text.trim()}`);
      else if (b.type === "tool_use" && !MEMORY_TOOLS.has(b.name)) {
        const title = (b.input as { title?: string } | null)?.title;
        lines.push(`Clara showed ${b.name.replace("show_", "").replace("_", " ")}${title ? `: ${title}` : ""}`);
      }
    }
  }
  const text = lines.join("\n");
  return text.length > 16000 ? "…" + text.slice(-16000) : text;
}

/** Writes Clara's private note about this call, for next time. */
export async function summarizeCall(session: Session): Promise<string> {
  const studentTurns = session.messages.filter(
    (m) => m.role === "user" && (typeof m.content === "string" ? !m.content.startsWith("[Call connected") : !m.content.every((b) => b.type === "tool_result")),
  ).length;
  if (studentTurns < 2) return "";
  const message = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 1000,
    output_config: { effort: EFFORT },
    system:
      `You are ${TUTOR_NAME}, an AI algebra tutor, writing a private note to yourself after a tutoring call so you can pick up where you left off next time. ` +
      "In two to four short, plain sentences: what you worked on, what went well, what the student struggled with, and a good next step. " +
      "Only schoolwork and learning. No personal details. No markdown.",
    messages: [{ role: "user", content: `The call:\n${transcript(session)}` }],
  });
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join(" ")
    .trim();
}
