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

export interface ShowPopup {
  kind: "quiz" | "fact" | "tip" | "badge";
  title: string;
  body: string;
  choices?: string[];
  correct_index?: number;
}

export type BoardAction =
  | { tool: "show_steps"; input: ShowSteps }
  | { tool: "plot_graph"; input: PlotGraph }
  | { tool: "show_popup"; input: ShowPopup }
  | { tool: "clear_board"; input: Record<string, never> };

export type TutorEvent =
  | { type: "text"; delta: string }
  | { type: "board"; action: BoardAction }
  | { type: "done" }
  | { type: "error"; message: string };

export interface HealthInfo {
  mode: "live" | "demo";
  tutor: string;
  model: string | null;
}
