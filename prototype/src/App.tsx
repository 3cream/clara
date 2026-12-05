import { useCallback, useEffect, useState } from "react";
import type { HealthInfo } from "../shared/events";
import { CallScreen, type CallSummary } from "./components/CallScreen";
import { PhoneIcon } from "./components/Icons";
import { TutorFace } from "./components/TutorFace";
import { preferPhoto, TUTOR } from "./config";
import { getHealth } from "./lib/api";
import { startRingtone } from "./lib/ringtone";

type Screen = "home" | "ringing" | "call" | "ended";

function Ringing({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  useEffect(() => {
    const stop = startRingtone();
    const missed = window.setTimeout(onDecline, 45_000);
    return () => { stop(); window.clearTimeout(missed); };
  }, [onDecline]);
  return (
    <div className="screen ringing">
      <div className="ring-pulse"><TutorFace state="idle" size="ring" /></div>
      <h1>{TUTOR.name}</h1>
      <p className="muted">is calling you… · {TUTOR.role} · AI</p>
      <div className="ring-actions">
        <div className="ring-btn-wrap"><button className="ring-btn decline" onClick={onDecline} aria-label="Decline"><PhoneIcon hangup /></button><span>Decline</span></div>
        <div className="ring-btn-wrap"><button className="ring-btn accept" onClick={onAccept} aria-label="Accept" autoFocus><PhoneIcon /></button><span>Accept</span></div>
      </div>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [serverDown, setServerDown] = useState(false);
  const [summary, setSummary] = useState<CallSummary | null>(null);

  useEffect(() => {
    getHealth()
      .then((h) => { if (h.avatarPhoto) preferPhoto(h.avatarPhoto); setHealth(h); })
      .catch(() => setServerDown(true));
  }, []);
  const accept = useCallback(() => setScreen("call"), []);
  const decline = useCallback(() => setScreen("home"), []);

  if (screen === "ringing") return <Ringing onAccept={accept} onDecline={decline} />;
  if (screen === "call") return <CallScreen demo={health?.mode === "demo"} avatar={health?.avatar ?? false} avatarVoice={health?.avatarVoice ?? null} onEnd={(s) => { setSummary(s); setScreen("ended"); }} />;

  if (screen === "ended" && summary) {
    return (
      <div className="screen ended">
        <TutorFace state="idle" size="ring" />
        <h1>Call ended</h1>
        <div className="summary">
          <div><b>{Math.floor(summary.seconds / 60)}:{String(summary.seconds % 60).padStart(2, "0")}</b><span>call length</span></div>
          <div><b>{summary.problems}</b><span>worked examples</span></div>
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
      <button className="primary big" onClick={() => setScreen("ringing")} disabled={serverDown}>
        <PhoneIcon /> Get a call from {TUTOR.name}
      </button>
      {serverDown && <p className="warn">Can't reach the tutor server. Start it with npm run dev.</p>}
      {health?.mode === "demo" && (
        <p className="hint">Demo mode: no Claude key is set, so {TUTOR.name}'s answers are scripted. Add a key to talk to the real tutor.</p>
      )}
      <p className="hint">You'll need a microphone. Works best in Chrome or Edge. {TUTOR.name} is an AI, not a real person.</p>
    </div>
  );
}
