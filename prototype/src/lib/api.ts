import type { HealthInfo, TutorEvent } from "../../shared/events";

export async function getHealth(): Promise<HealthInfo> {
  const r = await fetch("/api/health");
  if (!r.ok) throw new Error("Server is not reachable");
  return r.json();
}

export async function newSession(studentId?: string | null): Promise<string> {
  const r = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ studentId: studentId ?? undefined }),
  });
  if (!r.ok) throw new Error("Could not start a session");
  return (await r.json()).sessionId;
}

export async function getAvatarToken(): Promise<string> {
  const r = await fetch("/api/avatar/session", { method: "POST" });
  if (!r.ok) {
    const detail = ((await r.json().catch(() => ({}))) as { error?: string }).error;
    throw new Error(detail ?? `Live face unavailable (server answered ${r.status})`);
  }
  return (await r.json()).sessionToken;
}

// Streams one tutor turn. Resolves when the server finishes or the signal aborts.
export async function streamTurn(
  sessionId: string,
  text: string,
  onEvent: (e: TutorEvent) => void,
  signal: AbortSignal,
  image?: string | null,
) {
  const r = await fetch("/api/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, text, image: image ?? undefined }),
    signal,
  });
  if (!r.ok || !r.body) {
    const msg = await r.json().then((j) => j.error).catch(() => null);
    onEvent({ type: "error", message: msg ?? "Connection problem. Try again." });
    return;
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)) as TutorEvent);
    }
  }
}

/** Tells the server why the live face failed, so it prints in the terminal. Best effort. */
export function reportLiveFaceProblem(why: string) {
  void fetch("/api/live-face-problem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ why: why.slice(0, 400) }),
  }).catch(() => {});
}

// ---- Clara's memory of each student

export interface StudentListItem { id: string; name: string; grade?: string; lastCallAt: string | null }
export interface StudentNote { id: string; kind: string; text: string; at: string }
export interface StudentCall { at: string; seconds: number; summary: string }
export interface StudentFull extends StudentListItem { notes: StudentNote[]; calls: StudentCall[]; createdAt: string }

export async function listStudents(): Promise<StudentListItem[]> {
  const r = await fetch("/api/students");
  if (!r.ok) throw new Error("Couldn't load students");
  return (await r.json()).students;
}

export async function getStudentFull(id: string): Promise<StudentFull> {
  const r = await fetch(`/api/students/${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error("Couldn't load this student");
  return r.json();
}

export async function deleteStudent(id: string) {
  await fetch(`/api/students/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function deleteNote(id: string, noteId: string) {
  await fetch(`/api/students/${encodeURIComponent(id)}/notes/${encodeURIComponent(noteId)}`, { method: "DELETE" });
}

/** Ends the call on the server. Clara writes her note about it, which can take a few seconds. */
export async function endSession(sessionId: string, seconds: number): Promise<{ studentId: string | null; name: string | null; summary: string }> {
  const r = await fetch("/api/session/end", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, seconds }),
  });
  if (!r.ok) return { studentId: null, name: null, summary: "" };
  return r.json();
}
