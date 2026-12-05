import Anthropic from "@anthropic-ai/sdk";
import type { BoardAction, TutorEvent } from "../shared/events.js";
import { SYSTEM_PROMPT, TOOLS, TOOL_VALIDATORS } from "./persona.js";

export const MODEL = process.env.TUTOR_MODEL ?? "claude-opus-5-5";
// Low effort keeps replies fast enough for a live call. Raise it if the tutor makes math mistakes.
const EFFORT = (process.env.TUTOR_EFFORT ?? "low") as "low" | "medium" | "high" | "xhigh" | "max";
const MAX_TOOL_ROUNDS = 6;

export interface Session {
  messages: Anthropic.Beta.BetaMessageParam[];
  interrupted: boolean;
  lastUsed: number;
}

export type Emit = (event: TutorEvent) => void;

const client = new Anthropic();

const REDIRECT = "Let's get back to your schoolwork. What are you working on right now?";

export async function runLiveTurn(session: Session, userText: string, emit: Emit, signal: AbortSignal) {
  const note = session.interrupted ? "[The student interrupted you mid-sentence.] " : "";
  session.interrupted = false;
  session.messages.push({ role: "user", content: note + userText });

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
