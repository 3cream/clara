// Scripted Clara for trying the call experience without a Claude API key.
import type { BoardAction } from "../shared/events.js";
import type { Emit, Session } from "./brain.js";
import { TUTOR_NAME } from "./persona.js";
import { addNote, createStudent, getStudent } from "./students.js";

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

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

// Turns speech-recognition text like "two x plus three equals eleven" into "2x+3=11".
export function spokenToMath(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b/g, (w) => String(NUMBER_WORDS[w]))
    .replace(/\b(negative)\s+/g, "-")
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/\b(equals|equal to|is equal to|=)\b/g, "=")
    .replace(/(\d)\s+(x)\b/g, "$1$2")
    .replace(/\s+/g, "");
}

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

// Solves ax + b = c, e.g. "2x + 3 = 11", "5x-4=16", "x + 7 = 2".
function solveLinear(text: string): BoardAction | null {
  const m = spokenToMath(text).match(/(-?\d*\.?\d*)x([+-]\d+\.?\d*)?=(-?\d+\.?\d*)/);
  if (!m) return null;
  const a = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : Number(m[1]);
  const b = m[2] ? Number(m[2]) : 0;
  const c = Number(m[3]);
  if (!a || [a, b, c].some(Number.isNaN)) return null;
  const ax = a === 1 ? "x" : a === -1 ? "-x" : `${fmt(a)}x`;
  const bPart = b ? (b > 0 ? ` + ${fmt(b)}` : ` - ${fmt(-b)}`) : "";
  const x = (c - b) / a;
  const steps = [];
  if (b) steps.push({ math: `${ax} = ${fmt(c - b)}`, explanation: `${b > 0 ? "Subtract" : "Add"} ${fmt(Math.abs(b))} ${b > 0 ? "from" : "to"} both sides.` });
  if (a !== 1) steps.push({ math: `x = \\frac{${fmt(c - b)}}{${fmt(a)}} = ${fmt(x)}`, explanation: `Divide both sides by ${fmt(a)}.` });
  steps.push({ math: `${ax.replace("x", `(${fmt(x)})`)}${bPart} = ${fmt(c)} \\quad \\checkmark`, explanation: "Check by plugging the answer back in." });
  return { tool: "show_steps", input: { title: "Solving a linear equation", problem: `${ax}${bPart} = ${fmt(c)}`, steps, answer: `x = ${fmt(x)}` } };
}

// "my name is Maya", "I'm Maya", or just "Maya" when Clara asked. Not "I'm stuck".
const NOT_NAMES = new Set(["stuck", "confused", "lost", "good", "fine", "okay", "ok", "ready", "here", "working", "doing", "not", "so", "just", "trying", "a", "the", "yes", "no", "hi", "hey", "hello"]);
function spokenName(text: string, askedForName: boolean): string | null {
  const m = text.match(/\b(?:my name is|my name's|i'm|i am|it's|call me|this is)\s+([a-z][a-z'-]{1,20})\b/i);
  const word = m?.[1] ?? (askedForName && /^[a-z][a-z'-]{1,20}[.!]?$/i.test(text.trim()) ? text.trim().replace(/[.!]$/, "") : null);
  if (!word || NOT_NAMES.has(word.toLowerCase()) || NUMBER_WORDS[word.toLowerCase()] !== undefined) return null;
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}

export async function runDemoTurn(session: Session, userText: string, emit: Emit, signal: AbortSignal) {
  const turn = session.messages.length;
  session.messages.push({ role: "user", content: userText });
  const t = userText.toLowerCase();
  const student = session.studentId ? getStudent(session.studentId) : undefined;
  const name = !student && !t.startsWith("[") ? spokenName(userText, turn <= 2) : null;
  try {
    if (t.startsWith("[call connected")) {
      if (student) {
        const last = student.notes.at(-1);
        await say(`Hey ${student.name}! Good to see you again.${last ? ` Last time you ${last.text.replace(/^Worked on/i, "worked on").replace(/ \(demo\)$/, "")}.` : ""} What are we working on today?`, emit, signal);
      } else {
        await say(`Hey there! I'm ${TUTOR_NAME}, your algebra tutor. What's your first name?`, emit, signal);
      }
    } else if (name) {
      session.studentId = createStudent(name).id;
      await say(`Nice to meet you, ${name}! I'll remember you next time. What are you working on today?`, emit, signal);
    } else if (t.startsWith("[quiz answer") || /^(it'?s |the answer is )?(3|three|b)\.?$/.test(t.trim())) {
      const right = t.includes("correct") ? !t.includes("incorrect") : /3|three|b/.test(t);
      await say(right ? "Yes! Nice work, that's exactly right." : "Close! It's three. Two times three plus one is seven.", emit, signal);
      if (right) emit({ type: "board", action: { tool: "show_popup", input: { kind: "badge", title: "Quick Thinker", body: "You nailed your first quiz question." } } });
    } else if (solveLinear(userText)) {
      if (session.studentId) addNote(session.studentId, "other", "Worked on solving two-step equations (demo)");
      emit({ type: "board", action: solveLinear(userText)! });
      await say("Great one. Let me walk you through it. First, we get the x term by itself by undoing the adding or subtracting. Then we undo the multiplying by dividing. And last, we always check our answer by plugging it back in. Want to try one on your own?", emit, signal);
    } else if (/slope|graph|steep/.test(t)) {
      if (session.studentId) addNote(session.studentId, "other", "Worked on what slope means (demo)");
      emit({ type: "board", action: { tool: "show_info", input: { title: "What is slope?", formula: "m = \\frac{\\text{rise}}{\\text{run}} = \\frac{y_2 - y_1}{x_2 - x_1}", points: ["Slope tells you how steep a line is.", "Positive slope goes up to the right. Negative slope goes down.", "A slope of 2 means up 2 for every 1 step right."] } } });
      await say("Slope is just how steep a line is. It's the rise over the run, how much you go up for every step to the right.", emit, signal);
      emit({ type: "board", action: { tool: "plot_graph", input: { title: "Two different slopes", functions: [{ expression: "2*x + 1", label: "slope 2" }, { expression: "-0.5*x + 3", label: "slope -1/2" }], x_min: -6, x_max: 6, points: [{ x: 0.8, y: 2.6, label: "they cross" }] } } });
      await say(" Here are two lines. The blue one climbs two for every step right. The pink one goes down a half. Make sense?", emit, signal);
    } else if (turn > 3 && turn % 3 === 0) {
      emit({ type: "board", action: { tool: "show_popup", input: { kind: "quiz", title: "Quick quiz", body: "If 2x + 1 = 7, what is x?", choices: ["2", "3", "4"], correct_index: 1 } } });
      await say("Quick check before we keep going. If two x plus one equals seven, what is x? Say it out loud or tap an answer.", emit, signal);
    } else {
      await say(
        "I'm in demo mode, so my answers are scripted for now. Try saying an equation, like two x plus three equals eleven, or ask me what slope means.",
        emit,
        signal,
      );
    }
  } catch {
    session.interrupted = true;
  }
}
