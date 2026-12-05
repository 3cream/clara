import { useEffect, useRef, useState } from "react";
import type { BoardAction, ShowPopup } from "../../shared/events";
import { TUTOR } from "../config";
import { newSession, streamTurn } from "../lib/api";
import { Ears, Voice } from "../lib/speech";
import { Board, type BoardItem } from "./Board";
import { CamIcon, HandIcon, HeadphonesIcon, MicIcon, PhoneIcon, SendIcon, SpeakerIcon } from "./Icons";
import { Popup } from "./Popup";
import { TutorFace, type FaceState } from "./TutorFace";

export interface CallSummary { seconds: number; problems: number }

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function CallScreen({ demo, onEnd }: { demo: boolean; onEnd: (s: CallSummary) => void }) {
  const [face, setFace] = useState<FaceState>("thinking");
  const [caption, setCaption] = useState("");
  const [heard, setHeard] = useState("");
  const [items, setItems] = useState<BoardItem[]>([]);
  const [popup, setPopup] = useState<{ id: number; data: ShowPopup } | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [headphones, setHeadphones] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [camOn, setCamOn] = useState(false);
  const [typed, setTyped] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);

  // Refs hold live call state so speech callbacks always see current values.
  const session = useRef<string | null>(null);
  const ears = useRef<Ears | null>(null);
  const voice = useRef<Voice | null>(null);
  const turn = useRef<AbortController | null>(null);
  const streamDone = useRef(true);
  const spokeThisTurn = useRef(false);
  const earsStarted = useRef(false);
  const micOnRef = useRef(micOn);
  const headphonesRef = useRef(headphones);
  const problems = useRef(0);
  const nextId = useRef(1);
  const selfView = useRef<HTMLVideoElement>(null);
  micOnRef.current = micOn;
  headphonesRef.current = headphones;

  const backToListening = () => {
    // Short silences between sentences keep the speaking look instead of flickering.
    if (!streamDone.current) { if (!spokeThisTurn.current) setFace("thinking"); return; }
    if (voice.current?.speaking) return;
    setFace("listening");
    if (!micOnRef.current) return;
    if (!earsStarted.current) { earsStarted.current = true; ears.current?.start(); }
    else ears.current?.resume();
  };

  const interrupt = (resume = true) => {
    turn.current?.abort();
    turn.current = null;
    streamDone.current = true;
    voice.current?.cancel();
    setFace("listening");
    if (resume && micOnRef.current && earsStarted.current) ears.current?.resume();
  };

  const handleBoard = (a: BoardAction) => {
    if (a.tool === "show_steps") {
      problems.current++;
      setItems((list) => [...list, { id: nextId.current++, kind: "steps", data: a.input }]);
    } else if (a.tool === "plot_graph") {
      setItems((list) => [...list, { id: nextId.current++, kind: "graph", data: a.input }]);
    } else if (a.tool === "show_popup") {
      setPopup({ id: nextId.current++, data: a.input });
    } else if (a.tool === "clear_board") {
      setItems([]);
    }
  };

  const send = async (text: string) => {
    if (!session.current) return;
    if (turn.current) interrupt(false);
    const ctrl = new AbortController();
    turn.current = ctrl;
    streamDone.current = false;
    spokeThisTurn.current = false;
    if (!headphonesRef.current) ears.current?.pause();
    setFace("thinking");
    setCaption("");
    try {
      await streamTurn(session.current, text, (e) => {
        if (ctrl.signal.aborted) return;
        if (e.type === "text") {
          spokeThisTurn.current = true;
          voice.current?.push(e.delta);
          setCaption((c) => c + e.delta);
        } else if (e.type === "board") {
          handleBoard(e.action);
        } else if (e.type === "error") {
          setCaption(e.message);
          voice.current?.push(e.message + " ");
        }
      }, ctrl.signal);
    } catch {
      if (!ctrl.signal.aborted) setCaption("Connection problem. Check your internet and try again.");
    }
    if (turn.current !== ctrl) return; // a newer turn took over
    turn.current = null;
    streamDone.current = true;
    voice.current?.flush();
    backToListening();
  };

  useEffect(() => {
    const v = new Voice(TUTOR.preferredVoices);
    const e = new Ears();
    voice.current = v;
    ears.current = e;
    v.onSpeakingChange = (speaking) => (speaking ? setFace("speaking") : backToListening());
    e.onInterim = (t) => {
      setHeard(t);
      // With headphones the mic stays open, so the student can talk over Emma to interrupt.
      if (t.length > 3 && headphonesRef.current && (v.speaking || turn.current)) interrupt();
    };
    e.onUtterance = (t) => void send(t);
    e.onBlocked = (reason) => { setNotice(reason); setMicOn(false); };
    if (!e.supported) { setNotice("Talking to Emma needs Chrome or Edge. You can type to her below."); setMicOn(false); }

    let cancelled = false;
    newSession()
      .then((id) => {
        if (cancelled) return;
        session.current = id;
        void send("[Call connected. The student just picked up.]");
      })
      .catch(() => setNotice("Couldn't reach Emma's server. Is it running?"));

    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      turn.current?.abort();
      v.cancel();
      e.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!camOn) return;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: 320, height: 240 }, audio: false })
      .then((s) => { stream = s; if (selfView.current) selfView.current.srcObject = s; })
      .catch(() => { setNotice("Camera access was blocked."); setCamOn(false); });
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [camOn]);

  const toggleMic = () => {
    const on = !micOn;
    setMicOn(on);
    micOnRef.current = on;
    if (!on) ears.current?.pause();
    else if (face === "listening") backToListening();
  };

  const toggleVoice = () => {
    const on = !voiceOn;
    setVoiceOn(on);
    if (voice.current) voice.current.enabled = on;
    if (!on) voice.current?.cancel();
  };

  const endCall = () => {
    interrupt(false);
    ears.current?.stop();
    onEnd({ seconds, problems: problems.current });
  };

  const submitTyped = (ev: React.FormEvent) => {
    ev.preventDefault();
    const t = typed.trim();
    if (!t) return;
    setTyped("");
    setHeard("");
    void send(t);
  };

  const busy = face === "speaking" || face === "thinking";

  return (
    <div className="call">
      <header className="call-top">
        <div className="call-who">
          <span className="live-dot" /> {TUTOR.name} <span className="muted">· {TUTOR.role}</span>
        </div>
        <div className="call-meta">
          {demo && <span className="demo-pill" title="No Claude key set, so Emma's replies are scripted">Demo mode</span>}
          <span className="timer">{fmtTime(seconds)}</span>
        </div>
      </header>

      <main className="call-main">
        <div className="stage">
          <TutorFace state={face} />
          {camOn && <video ref={selfView} className="self-view" autoPlay muted playsInline />}
          {popup && (
            <Popup
              key={popup.id}
              popup={popup.data}
              onClose={() => setPopup(null)}
              onAnswer={(choice, correct) =>
                void send(`[Quiz answer: the student picked "${choice}", which is ${correct ? "correct" : "incorrect"}.]`)
              }
            />
          )}
          <div className="captions" aria-live="polite">
            {caption && <p className="cap cap-emma"><b>{TUTOR.name}</b> {caption.length > 260 ? "…" + caption.slice(-260) : caption}</p>}
            {heard && <p className="cap cap-you"><b>You</b> {heard}</p>}
          </div>
        </div>
        <Board items={items} />
      </main>

      {notice && (
        <div className="notice" role="status">
          {notice} <button className="link-btn" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <footer className="controls">
        <form className="type-box" onSubmit={submitTyped}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`Type to ${TUTOR.name}…`} aria-label={`Message ${TUTOR.name}`} maxLength={1000} />
          <button type="submit" aria-label="Send" disabled={!typed.trim()}><SendIcon /></button>
        </form>
        <div className="buttons">
          <button className={`ctl ${micOn ? "" : "off"}`} onClick={toggleMic} title={micOn ? "Mute mic" : "Unmute mic"}><MicIcon off={!micOn} /></button>
          <button className={`ctl ${voiceOn ? "" : "off"}`} onClick={toggleVoice} title={voiceOn ? "Mute Emma" : "Unmute Emma"}><SpeakerIcon off={!voiceOn} /></button>
          <button className={`ctl ${camOn ? "on" : ""}`} onClick={() => setCamOn((c) => !c)} title={camOn ? "Turn camera off" : "Turn camera on"}><CamIcon off={!camOn} /></button>
          <button className={`ctl ${headphones ? "on" : ""}`} onClick={() => setHeadphones((h) => !h)}
            title={headphones ? "Headphones mode on: talk over Emma to interrupt" : "Headphones mode: lets you interrupt Emma by talking. Use with headphones."}><HeadphonesIcon /></button>
          <button className="ctl" onClick={() => interrupt()} disabled={!busy} title="Stop Emma so you can talk"><HandIcon /></button>
          <button className="ctl end" onClick={endCall} title="End call"><PhoneIcon hangup /></button>
        </div>
      </footer>
    </div>
  );
}
