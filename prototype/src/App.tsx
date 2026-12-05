import { useCallback, useEffect, useState } from "react";
import type { HealthInfo } from "../shared/events";
import { CallScreen, type CallSummary } from "./components/CallScreen";
import { PhoneIcon } from "./components/Icons";
import { TutorFace } from "./components/TutorFace";
import { preferPhoto, TUTOR } from "./config";
import { endSession, getHealth, listStudents, type StudentListItem } from "./lib/api";
import { ParentPage } from "./components/ParentPage";
import { startRingtone } from "./lib/ringtone";

type Screen = "home" | "ringing" | "call" | "ended";

function Ringing({ name, onAccept, onDecline }: { name: string | null; onAccept: () => void; onDecline: () => void }) {
  useEffect(() => {
    const stop = startRingtone();
    const missed = window.setTimeout(onDecline, 45_000);
    return () => { stop(); window.clearTimeout(missed); };
  }, [onDecline]);
  return (
    <div className="screen ringing">
      <div className="ring-pulse"><TutorFace state="idle" size="ring" /></div>
      <h1>{TUTOR.name}</h1>
      <p className="muted">is calling {name ?? "you"}… · {TUTOR.role} · AI</p>
      <div className="ring-actions">
        <div className="ring-btn-wrap"><button className="ring-btn decline" onClick={onDecline} aria-label="Decline"><PhoneIcon hangup /></button><span>Decline</span></div>
        <div className="ring-btn-wrap"><button className="ring-btn accept" onClick={onAccept} aria-label="Accept" autoFocus><PhoneIcon /></button><span>Accept</span></div>
      </div>
    </div>
  );
}

const PICK_KEY = "clara.studentId";

/** "Who's calling?": each student gets their own Clara who remembers them. */
function WhoIsCalling({ students, selected, onSelect }: {
  students: StudentListItem[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (students.length === 0) return null;
  return (
    <div className="who">
      <p className="who-label">Who's calling?</p>
      <div className="who-chips">
        {students.map((s) => (
          <button key={s.id} className={`chip ${selected === s.id ? "on" : ""}`} onClick={() => onSelect(s.id)}>{s.name}</button>
        ))}
        <button className={`chip ${selected === null ? "on" : ""}`} onClick={() => onSelect(null)}>+ New student</button>
      </div>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [parent, setParent] = useState(() => window.location.hash === "#parent");
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(PICK_KEY));
  // What Clara saved at the end of the last call. Undefined while she's still writing it.
  const [memory, setMemory] = useState<{ name: string | null; summary: string } | undefined>(undefined);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [serverDown, setServerDown] = useState(false);
  const [summary, setSummary] = useState<CallSummary | null>(null);

  useEffect(() => {
    getHealth()
      .then((h) => { if (h.avatarPhoto) preferPhoto(h.avatarPhoto); setHealth(h); })
      .catch(() => setServerDown(true));
  }, []);
  const refreshStudents = useCallback(() => {
    listStudents()
      .then((list) => {
        setStudents(list);
        setSelected((cur) => (cur && list.some((s) => s.id === cur) ? cur : null));
      })
      .catch(() => {});
  }, []);
  useEffect(() => { refreshStudents(); }, [refreshStudents]);
  useEffect(() => {
    const onHash = () => setParent(window.location.hash === "#parent");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const select = useCallback((id: string | null) => {
    setSelected(id);
    if (id) localStorage.setItem(PICK_KEY, id); else localStorage.removeItem(PICK_KEY);
  }, []);
  const accept = useCallback(() => setScreen("call"), []);
  const decline = useCallback(() => setScreen("home"), []);

  const callerName = students.find((s) => s.id === selected)?.name ?? null;
  const endCall = (s: CallSummary) => {
    setSummary(s);
    setMemory(undefined);
    setScreen("ended");
    if (!s.sessionId) { setMemory({ name: null, summary: "" }); return; }
    endSession(s.sessionId, s.seconds)
      .then((r) => {
        setMemory({ name: r.name, summary: r.summary });
        if (r.studentId) select(r.studentId);
        refreshStudents();
      })
      .catch(() => setMemory({ name: null, summary: "" }));
  };

  if (parent) return <ParentPage onBack={() => { window.location.hash = ""; setParent(false); refreshStudents(); }} />;
  if (screen === "ringing") return <Ringing name={callerName} onAccept={accept} onDecline={decline} />;
  if (screen === "call") return <CallScreen demo={health?.mode === "demo"} avatar={health?.avatar ?? false} avatarVoice={health?.avatarVoice ?? null} voiceRate={health?.voice?.sampleRate ?? null} avatarProblem={health?.avatarProblem ?? null} studentId={selected} onEnd={endCall} />;

  if (screen === "ended" && summary) {
    return (
      <div className="screen ended">
        <TutorFace state="idle" size="ring" />
        <h1>Call ended</h1>
        <div className="summary">
          <div><b>{Math.floor(summary.seconds / 60)}:{String(summary.seconds % 60).padStart(2, "0")}</b><span>call length</span></div>
          <div><b>{summary.problems}</b><span>worked examples</span></div>
        </div>
        <div className="memory-note">
          {memory === undefined ? (
            <span className="muted">{TUTOR.name} is writing down what you worked on…</span>
          ) : memory.summary ? (
            <><b>{TUTOR.name} will remember{memory.name ? `, ${memory.name}` : ""}:</b> <span>{memory.summary}</span></>
          ) : memory.name ? (
            <span>{TUTOR.name} will remember you next time, {memory.name}.</span>
          ) : null}
        </div>
        <button className="primary" onClick={() => setScreen("ringing")}>Call {TUTOR.name} again</button>
        <button className="link-btn" onClick={() => setScreen("home")}>Back to home</button>
      </div>
    );
  }

  return (
    <div className="screen home">
      <TutorFace state="idle" size="ring" />
      <h1>{TUTOR.name} is ready when you are</h1>
      <p className="muted">Your AI {TUTOR.role.toLowerCase()}. Just talk out loud. She listens, explains, and pops up the steps on screen as she goes.</p>
      <WhoIsCalling students={students} selected={selected} onSelect={select} />
      <button className="primary big" onClick={() => setScreen("ringing")} disabled={serverDown}>
        <PhoneIcon /> Get a call from {TUTOR.name}
      </button>
      {serverDown && <p className="warn">Can't reach the tutor server. Start it with npm run dev.</p>}
      {health?.avatarProblem && (
        <p className="warn">{health.avatarProblem}. Add it to .env, then stop the server with Ctrl+C and run npm run dev again.</p>
      )}
      {health?.mode === "demo" && (
        <p className="hint">Demo mode: no Claude key is set, so {TUTOR.name}'s answers are scripted. Add a key to talk to the real tutor.</p>
      )}
      <p className="hint">You'll need a microphone. Works best in Chrome or Edge. {TUTOR.name} is an AI, not a real person.</p>
      <a className="link-btn small" href="#parent">For parents: see what {TUTOR.name} remembers</a>
    </div>
  );
}
