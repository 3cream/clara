// Clara's live face. Anam streams a lip-synced video of Clara over WebRTC,
// speaks the words Claude writes, and transcribes the student's microphone.
// One object plays both roles the call screen needs: her voice and her ears.

import { AnamEvent, createClient, MessageRole, type AnamClient } from "@anam-ai/js-sdk";
import type { Listener, Speaker } from "./speech";

type TalkStream = ReturnType<AnamClient["createTalkMessageStream"]>;

const SENTENCE = /[^.!?]*[.!?]+["')\]]*\s+/g;
const SOUND_LEVEL = 0.012; // RMS above this means Clara's audio is playing
const TICK_MS = 150;

export class LiveAvatar implements Speaker, Listener {
  onSpeakingChange: (speaking: boolean) => void = () => {};
  onInterim: (text: string) => void = () => {};
  onUtterance: (text: string) => void = () => {};
  onBlocked: (reason: string) => void = () => {};
  /** The student talked over Clara and Anam cut her off. */
  onBargeIn: () => void = () => {};
  /** Video frames are showing. */
  onVideo: () => void = () => {};
  /** The live face stopped working. The call should fall back to photo mode. */
  onLost: (reason: string) => void = () => {};
  readonly supported = true;

  private client: AnamClient | null = null;
  private ready = false;
  private stopped = false;
  private listening = false;
  private paused = false;
  private _enabled = true;

  // Speech going out.
  private buf = "";
  private waiting: string[] = []; // sentences that arrived before the session was ready
  private endWhenReady = false;
  private stream: TalkStream | null = null;
  private streamText = "";
  private lastChunkAt = 0;
  private ownStreams = new Set<string>();

  // Speaking detection: is Clara's audio actually playing?
  private outstanding = false; // text sent that has not finished playing
  private endedAt = 0;
  private lastSoundAt = 0;
  private heardSound = false;
  private _speaking = false;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private ticker: number | undefined;

  constructor(private videoElementId: string) {}

  async connect(sessionToken: string) {
    const client = createClient(sessionToken);
    this.client = client;

    client.addListener(AnamEvent.SESSION_READY, () => {
      this.ready = true;
      const queued = this.waiting.splice(0);
      for (const s of queued) this.send(s);
      if (this.endWhenReady) { this.endWhenReady = false; this.endStream(); }
      if (!this.listening || this.paused) client.muteInputAudio();
    });
    client.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => this.onVideo());
    client.addListener(AnamEvent.AUDIO_STREAM_STARTED, (audio) => this.watchAudio(audio));
    client.addListener(AnamEvent.MIC_PERMISSION_DENIED, () =>
      this.onBlocked("Microphone access was blocked. Allow the mic in your browser's address bar, then call again."),
    );
    client.addListener(AnamEvent.CONNECTION_CLOSED, (reason, details) => {
      if (this.stopped) return;
      this.stopped = true;
      this.cleanup();
      this.onLost(details ? `${reason}: ${details}` : String(reason));
    });

    client.addListener(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (e) => {
      if (e.role === MessageRole.PERSONA) {
        if (e.interrupted || (e.endOfSpeech && this.endedAt)) this.outstanding = false;
        return;
      }
      // What the student said, transcribed by Anam.
      if (!this.listening || this.paused) return;
      const text = e.content.trim();
      if (e.endOfSpeech) { this.onInterim(""); if (text) this.onUtterance(text); }
      else if (text) this.onInterim(text);
    });
    client.addListener(AnamEvent.USER_SPEECH_STARTED, () => {
      if (this.listening && !this.paused) this.onInterim("…");
    });
    client.addListener(AnamEvent.TALK_STREAM_INTERRUPTED, (correlationId) => {
      // Ignore late notices about older replies, so they can't cut off a new one.
      if (this.stream?.getCorrelationId() !== correlationId) return;
      this.onBargeIn();
    });
    client.addListener(AnamEvent.MESSAGE_DELIVERY_FAILED, (failure) => {
      if (!this.ownStreams.has(failure.correlationId)) return;
      // The streamed reply didn't arrive. Say the same words in one go instead.
      const text = failure.correlationId === this.stream?.getCorrelationId() ? this.streamText : "";
      this.stream = null;
      if (text.trim()) void client.talk(text).catch(() => {});
    });

    this.ticker = window.setInterval(() => this.tick(), TICK_MS);
    await client.streamToVideoElement(this.videoElementId);
  }

  // ---- Speaker ----

  get enabled() { return this._enabled; }
  set enabled(on: boolean) {
    this._enabled = on;
    const v = document.getElementById(this.videoElementId) as HTMLVideoElement | null;
    if (v) v.muted = !on;
  }

  get speaking() { return this._speaking; }

  push(delta: string) {
    this.buf += delta;
    let last = 0;
    for (const m of this.buf.matchAll(SENTENCE)) {
      this.send(m[0]);
      last = (m.index ?? 0) + m[0].length;
    }
    this.buf = this.buf.slice(last);
  }

  flush() {
    if (this.buf.trim()) this.send(this.buf);
    this.buf = "";
    if (!this.ready) { this.endWhenReady = this.waiting.length > 0; return; }
    this.endStream();
  }

  cancel() {
    this.buf = "";
    this.waiting = [];
    this.endWhenReady = false;
    this.stream = null;
    this.outstanding = false;
    if (this.ready) this.client?.interruptPersona();
    this.setSpeaking(false);
  }

  /** Text that was never spoken because the face never connected. */
  takeUnspoken(): string {
    const text = this.waiting.join("") + this.buf;
    this.waiting = [];
    this.buf = "";
    return text;
  }

  // ---- Listener ----

  start() { this.listening = true; this.paused = false; this.mic(true); }
  pause() { this.paused = true; this.onInterim(""); this.mic(false); }
  resume() { this.paused = false; if (this.listening) this.mic(true); }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.cleanup();
    void this.client?.stopStreaming().catch(() => {});
  }

  // ---- internals ----

  private mic(on: boolean) {
    if (!this.ready || !this.client) return;
    if (on) this.client.unmuteInputAudio();
    else this.client.muteInputAudio();
  }

  private send(text: string) {
    if (!text.trim()) return;
    if (!this.ready || !this.client) { this.waiting.push(text); return; }
    // Anam closes a talk stream after 15s without text (for example while Claude
    // is drawing a graph), so start a fresh one whenever the last is done.
    if (this.stream?.isActive() && Date.now() - this.lastChunkAt > 12_000) void this.stream.endMessage().catch(() => {});
    if (!this.stream || !this.stream.isActive()) {
      this.stream = this.client.createTalkMessageStream();
      this.ownStreams.add(this.stream.getCorrelationId());
      this.streamText = "";
      this.heardSound = false;
    }
    this.streamText += text;
    this.lastChunkAt = Date.now();
    this.outstanding = true;
    this.endedAt = 0;
    this.setSpeaking(true);
    const s = this.stream;
    s.streamMessageChunk(text, false).catch(() => {
      if (this.stream === s) this.stream = null;
    });
  }

  private endStream() {
    const s = this.stream;
    if (!s) return;
    if (s.isActive()) void s.endMessage().catch(() => {});
    this.endedAt = Date.now();
  }

  private watchAudio(audio: MediaStream) {
    try {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(audio).connect(analyser); // measured only, not played twice
      this.audioCtx = ctx;
      this.analyser = analyser;
      this.samples = new Float32Array(analyser.fftSize);
      void ctx.resume().catch(() => {});
    } catch {
      // Without level metering, the face state falls back to Anam's transcript events.
    }
  }

  private tick() {
    const now = Date.now();
    if (this.analyser && this.samples) {
      this.analyser.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (const x of this.samples) sum += x * x;
      if (Math.sqrt(sum / this.samples.length) > SOUND_LEVEL) { this.lastSoundAt = now; this.heardSound = true; }
    }
    const audible = now - this.lastSoundAt < 450;
    // Once the reply is fully sent, call her done after a short silence.
    // If no audio has played yet, allow extra time for the voice to start.
    if (this.outstanding && this.endedAt && !audible) {
      const quietFor = now - Math.max(this.endedAt, this.lastSoundAt);
      if (quietFor > (this.heardSound ? 900 : 4000)) this.outstanding = false;
    }
    this.setSpeaking(this.outstanding || (audible && this.heardSound));
  }

  private setSpeaking(on: boolean) {
    if (on === this._speaking) return;
    this._speaking = on;
    this.onSpeakingChange(on);
  }

  private cleanup() {
    window.clearInterval(this.ticker);
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.analyser = null;
    this.ready = false;
    this.setSpeaking(false);
  }
}
