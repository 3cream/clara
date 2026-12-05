// Scripted Emma for trying the call experience without a Claude API key.
import type { BoardAction } from "../shared/events.js";
import type { Emit, Session } from "./brain.js";

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(new Error("aborted"))), { once: true });
  });

async function say(text: string, emit: Emit, signal: AbortSignal) {
  for (const word of text.split(/(?<= )/)) {
    await wait(25, signal);
    emit({ type: "text", delta: word });
  }
}

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

// Solves ax + b = c, e.g. "2x + 3 = 11", "5x-4=16", "x + 7 = 2".
function solveLinear(text: string): BoardAction | null {
  const m = text.replace(/\s+/g, "").match(/(-?\d*\.?\d*)x([+-]\d+\.?\d*)?=(-?\d+\.?\d*)/i);
  if (!m) return null;
  const a = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : Number(m[1]);
  const b = m[2] ? Number(m[2]) : 0;
  const c = Number(m[3]);
  if (!a || [a, b, c].some(Number.isNaN)) return null;
  const ax = a === 1 ? "x" : a === -1 ? "-x" : `${fmt(a)}x`;
  const problem = `${ax}${b ? (b > 0 ? ` + ${fmt(b)}` : ` - ${fmt(-b)}`) : ""} = ${fmt(c)}`;
  const steps = [];
  if (b) steps.push({ math: `${ax} = ${fmt(c - b)}`, explanation: `${b > 0 ? "Subtract" : "Add"} ${fmt(Math.abs(b))} ${b > 0 ? "from" : "to"} both sides.` });
  if (a !== 1) steps.push({ math: `x = \\frac{${fmt(c - b)}}{${fmt(a)}} = ${fmt((c - b) / a)}`, explanation: `Divide both sides by ${fmt(a)}.` });
  steps.push({ math: `${ax.replace("x", `(${fmt((c - b) / a)})`)}${b ? (b > 0 ? ` + ${fmt(b)}` : ` - ${fmt(-b)}`) : ""} = ${fmt(c)} \\quad \\checkmark`, explanation: "Check by plugging the answer back in." });
  return { tool: "show_steps", input: { title: "Solving a linear equation", problem, steps, answer: `x = ${fmt((c - b) / a)}` } };
}

export async function runDemoTurn(session: Session, userText: string, emit: Emit, signal: AbortSignal) {
  const turn = session.messages.length;
  session.messages.push({ role: "user", content: userText });
  const t = userText.toLowerCase();
  try {
    if (t.startsWith("[call connected")) {
      await say("Hey there! I'm Emma, your algebra tutor. What are you working on today?", emit, signal);
    } else if (t.startsWith("[quiz answer")) {
      const right = t.includes("correct");
      await say(right ? "Yes! Nice work, that's exactly right." : "Close! The answer is three. Two times three plus one is seven.", emit, signal);
      if (right) emit({ type: "board", action: { tool: "show_popup", input: { kind: "badge", title: "Quick Thinker", body: "You nailed your first quiz question." } } });
    } else if (solveLinear(userText)) {
      await say("Great one. Let me show you how I'd solve it, step by step. Take a look at the board.", emit, signal);
      emit({ type: "board", action: solveLinear(userText)! });
      await say(" Notice we undo the adding first, then the multiplying. Want to try one on your own?", emit, signal);
    } else if (/slope|graph|line/.test(t)) {
      await say("Let's look at it on a graph. Here are two lines with different slopes.", emit, signal);
      emit({ type: "board", action: { tool: "plot_graph", input: { title: "Comparing slopes", functions: [{ expression: "2*x + 1", label: "y = 2x + 1" }, { expression: "-0.5*x + 3", label: "y = -0.5x + 3" }], x_min: -6, x_max: 6, points: [{ x: 0.8, y: 2.6, label: "they cross" }] } } });
      await say(" The steeper one goes up two for every one step right. That's a slope of two.", emit, signal);
    } else if (turn > 4 && turn % 3 === 0) {
      await say("Quick check before we keep going. Try the question on your screen.", emit, signal);
      emit({ type: "board", action: { tool: "show_popup", input: { kind: "quiz", title: "Quick quiz", body: "If 2x + 1 = 7, what is x?", choices: ["2", "3", "4"], correct_index: 1 } } });
    } else {
      await say(
        "I'm running in demo mode, so my answers are scripted for now. Try giving me an equation like two x plus three equals eleven, or ask me about slope.",
        emit,
        signal,
      );
    }
  } catch {
    session.interrupted = true;
  }
}
