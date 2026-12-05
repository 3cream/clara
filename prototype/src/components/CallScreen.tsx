import { useEffect, useRef, useState } from "react";
import type { BoardAction, ShowPopup } from "../../shared/events";
import { TUTOR } from "../config";
import { getAvatarToken, newSession, reportLiveFaceProblem, streamTurn } from "../lib/api";
import { LiveAvatar } from "../lib/avatar";
import { ClaraVoice, Ears, Voice, type Listener, type Speaker } from "../lib/speech";
import { CamIcon, CaptionsIcon, HandIcon, HeadphonesIcon, MicIcon, PhoneIcon, SpeakerIcon } from "./Icons";
import { InfoBox, type InfoItem } from "./InfoBox";
import { Popup } from "./Popup";
import { TutorFace, type FaceState } from "./TutorFace";

export interface CallSummary { seconds: number; problems: number; sessionId: string | null }

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const FADE_MS = 450;
const VIDEO_ID = "clara-live-video";

type LiveState = "off" | "connecting" | "playing";

export function CallScreen({ demo, avatar, avatarVoice, voiceRate, avatarProblem, studentId, onEnd }: {
  demo: boolean;
  /** Why the server can't start the live face, if it can't. Shown as the same yellow note. */
  avatarProblem: string | null;
  /** Set when the server can speak in Clara's ElevenLabs voice, for when the live face is off. */
  voiceRate: number | null;
  /** Who's calling, so Clara remembers them. Null for a new student. */
  studentId: string | null;
  avatar: boolean;
  /** Set when Clara's voice comes from ElevenLabs and Anam only draws her face. */
  avatarVoice: { sampleRate: number } | null;
  onEnd: (s: CallSummary) => void;
}) {
  const [face, setFace] = useState<FaceState>("thinking");
  const [caption, setCaption] = useState("");
  const [heard, setHeard] = useState("");
  const [info, setInfo] = useState<{ id: number; item: InfoItem } | null>(null);
  const [infoLeaving, setInfoLeaving] = useState(false);
  const [popup, setPopup] = useState<{ id: number; data: ShowPopup } | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [headphones, setHeadphones] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [camOn, setCamOn] = useState(false);
  const [micProblem, setMicProblem] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  // Live face (Anam). Falls back to the photo and browser speech if it fails.
  const [live, setLive] = useState<LiveState>(avatar ? "connecting" : "off");
  // Why the live face failed, shown on screen so a broken setup isn't mistaken for "just a photo".
  const [liveProblem, setLiveProblem] = useState<string | null>(avatar ? null : avatarProblem);

  // Refs hold live call state so speech callbacks always see current values.
  const session = useRef<string | null>(null);
  const ears = useRef<Listener | null>(null);
  const voice = useRef<Speaker | null>(null);
  const turn = useRef<AbortController | null>(null);
  const streamDone = useRef(true);
  const spokeThisTurn = useRef(false);
  const earsStarted = useRef(false);
  const micOnRef = useRef(micOn);
  const headphonesRef = useRef(headphones);
  const voiceOnRef = useRef(voiceOn);
  const liveRef = useRef(avatar);
  // Whether the live face also hears the student (Anam voice mode). In passthrough mode it doesn't.
  const avatarHears = avatar && !avatarVoice;
  const hearsRef = useRef(avatarHears);
  const infoRef = useRef(info);
  const hideTimer = useRef<number | undefined>(undefined);
  const problems = useRef(0);
  const nextId = useRef(1);
  const selfView = useRef<HTMLVideoElement>(null);
  const camOnRef = useRef(false);
  // Whether the last thing the student said came with a snapshot, to tell Clara when the camera goes off.
  const sawCamera = useRef(false);
  micOnRef.current = micOn;
  headphonesRef.current = headphones;
  voiceOnRef.current = voiceOn;
  infoRef.current = info;
  camOnRef.current = camOn;

  /** A still from the student's camera, for Claude to look at. Null when the camera is off. */
  const snapshot = (): string | null => {
    const v = selfView.current;
    if (!camOnRef.current || !v || !v.videoWidth) return null;
    const scale = Math.min(1, 1024 / v.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  };

  // When Anam hears the student it cancels Clara's echo, so the mic can stay open while she
  // talks, just like headphones mode. Browser recognition without headphones takes turns.
  const fullDuplex = () => headphonesRef.current || hearsRef.current;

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

  const showInfo = (item: InfoItem) => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = undefined;
    setInfoLeaving(false);
    setInfo({ id: nextId.current++, item });
  };

  const handleBoard = (a: BoardAction) => {
    if (a.tool === "show_steps") { problems.current++; showInfo({ kind: "steps", data: a.input }); }
    else if (a.tool === "show_info") showInfo({ kind: "info", data: a.input });
    else if (a.tool === "plot_graph") showInfo({ kind: "graph", data: a.input });
    else if (a.tool === "show_popup") setPopup({ id: nextId.current++, data: a.input });
  };

  // When Clara finishes talking, the info box stays briefly, then fades away.
  // It does not come back until she shows something new.
  useEffect(() => {
    const current = infoRef.current;
    if (face !== "listening" || !current || hideTimer.current) return;
    hideTimer.current = window.setTimeout(() => {
      setInfoLeaving(true);
      window.setTimeout(() => {
        if (infoRef.current?.id === current.id) { setInfo(null); setInfoLeaving(false); }
      }, FADE_MS);
      hideTimer.current = undefined;
    }, TUTOR.infoLingerMs);
  }, [face, info]);

  const send = async (text: string) => {
    if (!session.current) return;
    if (turn.current) interrupt(false);
    const ctrl = new AbortController();
    turn.current = ctrl;
    streamDone.current = false;
    spokeThisTurn.current = false;
    if (!fullDuplex()) ears.current?.pause();
    setFace("thinking");
    setCaption("");
    // What the student says goes with a snapshot when their camera is on. App notes don't.
    let image: string | null = null;
    if (!text.startsWith("[")) {
      image = snapshot();
      if (!image && sawCamera.current) text = `[The student turned their camera off.] ${text}`;
      sawCamera.current = Boolean(image);
    }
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
      }, ctrl.signal, image);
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
    let cancelled = false;

    const wire = (v: Speaker, e: Listener) => {
      voice.current = v;
      ears.current = e;
      v.enabled = voiceOnRef.current;
      v.onSpeakingChange = (speaking) => (speaking ? setFace("speaking") : backToListening());
      e.onInterim = (t) => {
        setHeard(t);
        // When the mic stays open, the student can talk over Clara to interrupt.
        if (t.length > 3 && fullDuplex() && (v.speaking || turn.current)) interrupt();
      };
      e.onUtterance = (t) => {
        setPopup((p) => (p?.data.kind === "quiz" ? null : p)); // a spoken answer closes the quiz card
        void send(t);
      };
      e.onBlocked = (reason) => { setMicProblem(reason); setMicOn(false); micOnRef.current = false; };
    };

    const checkEars = (e: Listener) => {
      if (!e.supported) {
        setMicProblem(`Talking to ${TUTOR.name} needs a browser with speech recognition. Open this page in Chrome or Edge.`);
        setMicOn(false);
        micOnRef.current = false;
      } else if (earsStarted.current) {
        e.start();
        if (!micOnRef.current || (turn.current && !fullDuplex())) e.pause();
      }
    };

    const startBrowserSpeech = (carryOver = "") => {
      const old = ears.current;
      // Her real voice when the server can make it. The browser's robotic voice is the last resort.
      const v = voiceRate ? new ClaraVoice(voiceRate, TUTOR.preferredVoices) : new Voice(TUTOR.preferredVoices);
      const e = old instanceof Ears ? old : new Ears(); // keep listening if browser ears are already on
      wire(v, e);
      if (e !== old) checkEars(e);
      if (carryOver.trim()) { v.push(carryOver); if (streamDone.current) v.flush(); }
    };

    if (avatar) {
      const a = new LiveAvatar(VIDEO_ID, { passthroughRate: avatarVoice?.sampleRate });
      if (a.hears) wire(a, a);
      else { const e = new Ears(); wire(a, e); checkEars(e); }
      a.onBargeIn = () => interrupt();
      a.onVideo = () => setLive("playing");
      a.onLost = (why) => {
        if (cancelled || voice.current !== a) return;
        console.warn("[live face unavailable, using photo mode]", why);
        setLiveProblem(why);
        reportLiveFaceProblem(why);
        const unspoken = a.takeUnspoken();
        a.stop();
        if (ears.current === a) ears.current = null;
        liveRef.current = false;
        hearsRef.current = false;
        setLive("off");
        startBrowserSpeech(unspoken);
      };
      getAvatarToken()
        .then((token) => (cancelled ? undefined : a.connect(token)))
        .catch((err) => a.onLost(err instanceof Error ? err.message : String(err)));
    } else {
      startBrowserSpeech();
    }

    newSession(studentId)
      .then((id) => {
        if (cancelled) return;
        session.current = id;
        void send("[Call connected. The student just picked up.]");
      })
      .catch(() => setCaption(`Couldn't reach ${TUTOR.name}. Is the server running?`));

    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      cancelled = true;
      if (voice.current !== ears.current) (voice.current as { stop?: () => void } | null)?.stop?.();
      window.clearInterval(timer);
      window.clearTimeout(hideTimer.current);
      turn.current?.abort();
      voice.current?.cancel();
      ears.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Demo mode only: lets automated tests "speak" to Clara without a microphone.
  useEffect(() => {
    if (!demo) return;
    const w = window as unknown as { __tutorHear?: (t: string) => void };
    w.__tutorHear = (t) => ears.current?.onUtterance(t);
    return () => { delete w.__tutorHear; };
  }, [demo]);

  useEffect(() => {
    if (!camOn) return;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false })
      .then((s) => { stream = s; if (selfView.current) selfView.current.srcObject = s; })
      .catch(() => setCamOn(false));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [camOn]);

  const toggleMic = () => {
    if (micProblem && !micOn) return;
    const on = !micOn;
    setMicOn(on);
    micOnRef.current = on;
    if (!on) { ears.current?.pause(); setHeard(""); }
    else if (face === "listening") backToListening();
  };

  const toggleVoice = () => {
    const on = !voiceOn;
    setVoiceOn(on);
    if (voice.current) voice.current.enabled = on;
    // Browser speech stops when muted. The live face keeps talking silently so it stays in sync.
    if (!on && !liveRef.current) voice.current?.cancel();
  };

  const endCall = () => {
    interrupt(false);
    ears.current?.stop();
    if (voice.current !== ears.current) (voice.current as { stop?: () => void } | null)?.stop?.();
    onEnd({ seconds, problems: problems.current, sessionId: session.current });
  };

  const busy = face === "speaking" || face === "thinking";
  const capText = caption.length > 200 ? "…" + caption.slice(-200) : caption;

  return (
    <div className={`call ${info ? "has-info" : ""}`}>
      <TutorFace state={face} live={live === "off" ? undefined : { videoId: VIDEO_ID, playing: live === "playing" }} />

      <header className="call-top">
        <div className="call-who">
          <span className="live-dot" /> {TUTOR.name} <span className="muted">· {TUTOR.role}</span>
          <span className="badge-ai" title={`${TUTOR.name} is an AI, not a real person`}>AI</span>
        </div>
        <div className="call-meta">
          {live === "connecting" && <span className="demo-pill" title={`Connecting ${TUTOR.name}'s live video`}>Connecting video…</span>}
          {camOn && <span className="demo-pill see-pill" title={`${TUTOR.name} sees a snapshot from your camera each time you talk`}>{TUTOR.name} can see you</span>}
          {demo && <span className="demo-pill" title="No Claude key set, so Clara's replies are scripted">Demo mode</span>}
          <span className="timer">{fmtTime(seconds)}</span>
        </div>
      </header>

      {info && <InfoBox key={info.id} item={info.item} finished={face === "listening"} leaving={infoLeaving} />}

      {popup && (
        <Popup
          key={popup.id}
          popup={popup.data}
          onClose={() => setPopup(null)}
          onAnswer={(choice, correct) =>
            void send(`[Quiz answer: the student tapped "${choice}", which is ${correct ? "correct" : "incorrect"}.]`)
          }
        />
      )}

      {camOn && <video ref={selfView} className="self-view" autoPlay muted playsInline />}

      {liveProblem && (
        <div className="live-problem" role="status">
          <b>Clara's live face couldn't connect, so this is her photo and the backup voice.</b>
          <span>{liveProblem}</span>
          <button onClick={() => setLiveProblem(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      <div className="bottom">
        {micProblem ? (
          <div className="mic-problem" role="alert">{micProblem}</div>
        ) : !micOn ? (
          <div className="you-pill muted-pill">You're muted. Tap the mic to talk.</div>
        ) : heard ? (
          <div className="you-pill"><span className="you-dot" /> {heard}</div>
        ) : !camOn && seconds < 15 ? (
          <div className="you-pill muted-pill">Tip: turn on your camera so {TUTOR.name} can see you and your work.</div>
        ) : null}
        {captionsOn && capText && (
          <p className="cap" aria-live="polite"><b>{TUTOR.name}</b> {capText}</p>
        )}
        <div className="controls">
          <button className={`ctl ${micOn ? "" : "off"}`} onClick={toggleMic} title={micOn ? "Mute mic" : "Unmute mic"}><MicIcon off={!micOn} /></button>
          <button className={`ctl ${voiceOn ? "" : "off"}`} onClick={toggleVoice} title={voiceOn ? `Mute ${TUTOR.name}` : `Unmute ${TUTOR.name}`}><SpeakerIcon off={!voiceOn} /></button>
          <button className={`ctl ${captionsOn ? "on" : ""}`} onClick={() => setCaptionsOn((c) => !c)} title={captionsOn ? "Hide captions" : "Show captions"}><CaptionsIcon /></button>
          <button className={`ctl ${camOn ? "on" : ""}`} onClick={() => setCamOn((c) => !c)} title={camOn ? `Camera off: ${TUTOR.name} stops seeing you` : `Camera on: let ${TUTOR.name} see you and your work`}><CamIcon off={!camOn} /></button>
          {!(live !== "off" && avatarHears) && <button className={`ctl ${headphones ? "on" : ""}`} onClick={() => setHeadphones((h) => !h)}
            title={headphones ? `Headphones mode on: talk over ${TUTOR.name} to interrupt` : `Headphones mode: interrupt ${TUTOR.name} by talking. Use with headphones.`}><HeadphonesIcon /></button>}
          <button className="ctl" onClick={() => interrupt()} disabled={!busy} title={`Stop ${TUTOR.name} so you can talk`}><HandIcon /></button>
          <button className="ctl end" onClick={endCall} title="End call"><PhoneIcon hangup /></button>
        </div>
      </div>
    </div>
  );
}
