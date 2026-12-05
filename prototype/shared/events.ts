// Events the server streams to the browser during one tutor turn.

export interface Step {
  math: string;
  explanation: string;
}

export interface ShowSteps {
  title: string;
  problem: string;
  steps: Step[];
  answer?: string;
}

export interface PlotGraph {
  title: string;
  functions: { expression: string; label: string }[];
  x_min: number;
  x_max: number;
  points?: { x: number; y: number; label: string }[];
}

export interface ShowInfo {
  title: string;
  formula?: string;
  points: string[];
}

export interface ShowPopup {
  kind: "quiz" | "fact" | "badge";
  title: string;
  body: string;
  choices?: string[];
  correct_index?: number;
}

export type BoardAction =
  | { tool: "show_steps"; input: ShowSteps }
  | { tool: "show_info"; input: ShowInfo }
  | { tool: "plot_graph"; input: PlotGraph }
  | { tool: "show_popup"; input: ShowPopup };

export type TutorEvent =
  | { type: "text"; delta: string }
  | { type: "board"; action: BoardAction }
  | { type: "done" }
  | { type: "error"; message: string };

export interface HealthInfo {
  mode: "live" | "demo";
  tutor: string;
  model: string | null;
  /** True when the server can start Clara's live Anam face. */
  avatar: boolean;
  /** Still picture of the live avatar, so the face matches before the video starts. */
  avatarPhoto: string | null;
  /** Set when Clara's voice comes from ElevenLabs and Anam only draws her face. */
  avatarVoice: { sampleRate: number } | null;
  /** Why the live face is off, e.g. a key missing from .env. Null when it's set up. */
  avatarProblem: string | null;
  /** Set when the server can speak in Clara's ElevenLabs voice, used if the live face isn't on. */
  voice: { sampleRate: number } | null;
}
