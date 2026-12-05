import { useEffect, useState } from "react";
import { TUTOR } from "../config";
import { deleteNote, deleteStudent, getStudentFull, listStudents, type StudentFull } from "../lib/api";

const KIND_LABEL: Record<string, string> = {
  goal: "Goal",
  strength: "Strength",
  struggle: "Needs practice",
  interest: "Interest",
  preference: "How they learn",
  other: "Note",
};
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** For parents: everything Clara remembers about each student, with delete buttons. */
export function ParentPage({ onBack }: { onBack: () => void }) {
  const [students, setStudents] = useState<StudentFull[] | null>(null);
  const [error, setError] = useState(false);

  const load = () =>
    listStudents()
      .then((list) => Promise.all(list.map((s) => getStudentFull(s.id))))
      .then(setStudents)
      .catch(() => setError(true));
  useEffect(() => { void load(); }, []);

  const removeNote = async (id: string, noteId: string) => { await deleteNote(id, noteId); void load(); };
  const removeStudent = async (s: StudentFull) => {
    if (!window.confirm(`Delete everything ${TUTOR.name} remembers about ${s.name}? This can't be undone.`)) return;
    await deleteStudent(s.id);
    void load();
  };

  return (
    <div className="screen parent">
      <button className="link-btn back" onClick={onBack}>← Back</button>
      <h1>What {TUTOR.name} remembers</h1>
      <p className="muted">
        {TUTOR.name} saves short notes about each student's learning, and a summary after every call, so she can pick up
        where you left off. She's told never to save contact details, addresses, school names or anything sensitive.
        You can delete any note, or everything about a student.
      </p>
      {error && <p className="warn">Couldn't load the memory. Is the server running?</p>}
      {students?.length === 0 && <p className="hint">Nothing yet. {TUTOR.name} starts remembering a student once they tell her their first name.</p>}
      {students?.map((s) => (
        <section key={s.id} className="memory-card">
          <header>
            <h2>{s.name}{s.grade ? <span className="muted"> · grade {s.grade}</span> : null}</h2>
            <button className="danger-btn" onClick={() => void removeStudent(s)}>Delete {s.name}</button>
          </header>
          <h3>Notes</h3>
          {s.notes.length === 0 ? <p className="hint">No notes yet.</p> : (
            <ul className="memory-notes">
              {s.notes.map((n) => (
                <li key={n.id}>
                  <span className={`kind kind-${n.kind}`}>{KIND_LABEL[n.kind] ?? n.kind}</span>
                  <span className="note-text">{n.text}</span>
                  <button className="x-btn" onClick={() => void removeNote(s.id, n.id)} aria-label={`Delete note: ${n.text}`} title="Delete this note">×</button>
                </li>
              ))}
            </ul>
          )}
          <h3>Calls</h3>
          {s.calls.length === 0 ? <p className="hint">No finished calls yet.</p> : (
            <ul className="memory-calls">
              {[...s.calls].reverse().map((c, i) => (
                <li key={i}>
                  <b>{when(c.at)}</b> <span className="muted">· {Math.max(1, Math.round(c.seconds / 60))} min</span>
                  {c.summary && <p>{c.summary}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
