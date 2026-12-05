// Clara's live face. Anam streams a lip-synced video of Clara over WebRTC.
// Two modes:
// - Anam voice: Anam speaks the words Claude writes and transcribes the student's mic,
//   so this one object is both her voice and her ears.
// - Passthrough: Clara's server turns each sentence into her ElevenLabs voice, and this
//   object feeds that audio to Anam, which lip-syncs her face to it. Anam doesn't
//   listen in this mode, so the call screen uses browser speech recognition as her ears.

import { AnamEvent, createClient, MessageRole, type AnamClient } from "@anam-ai/js-sdk";
import type { Listener, Speaker } from "./speech";

type TalkStream = ReturnType<AnamClient["createTalkMessageStream"]>;
type AudioStream = ReturnType<AnamClient["createAgentAudioInputStream"]>;

export interface LiveAvatarOptions {
  /** Sample rate of the server's PCM audio. Set it to use Clara's ElevenLabs voice. */
  passthroughRate?: number;
}

const SENTENCE = /[^.!?]*[.!?]+["')\]]*\s+/g;
const SOUND_LEVEL = 0.012; // RMS above this means Clara's audio is playing
const TICK_MS = 150;

const VIDEO_START_TIMEOUT_MS = 25_000;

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
  private videoStarted = false;
  private watchdog: number | undefined;

  // Passthrough mode: sentences waiting to be voiced, and the audio going to Anam.
  private readonly passthroughRate: number | null;
  private audio: AudioStream | null = null;
  private ttsQueue: string[] = [];
  private ttsBusy = false;
  private ttsAbort: AbortController | null = null;
  private ahead: { text: string; res: Promise<Response> } | null = null;
  private endRequested = false;

  constructor(private videoElementId: string, opts: LiveAvatarOptions = {}) {
    this.passthroughRate = opts.passthroughRate ?? null;
  }

  /** True when Anam transcribes the student, so this object can also be the call's ears. */
  get hears() { return this.passthroughRate === null; }

  async connect(sessionToken: string) {
    // In passthrough mode the browser's own recognition uses the mic, so Anam leaves it alone.
    const client = createClient(sessionToken, this.passthroughRate ? { disableInputAudio: true } : undefined);
    this.client = client;

    client.addListener(AnamEvent.SESSION_READY, () => {
      this.ready = true;
      if (this.passthroughRate) {
        this.audio = client.createAgentAudioInputStream({ encoding: "pcm_s16le", sampleRate: this.passthroughRate, channels: 1 });
        void this.pumpVoice();
        return;
      }
      const queued = this.waiting.splice(0);
      for (const s of queued) this.send(s);
      if (this.endWhenReady) { this.endWhenReady = false; this.endStream(); }
      if (!this.listening || this.paused) client.muteInputAudio();
    });
    client.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => { this.videoStarted = true; window.clearTimeout(this.watchdog); this.onVideo(); });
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
    // If the video never starts and nothing reports an error, don't leave a silent photo forever.
    this.watchdog = window.setTimeout(() => {
      if (this.videoStarted || this.stopped) return;
      this.stopped = true;
      this.cleanup();
      this.onLost(`The live video didn't start within ${VIDEO_START_TIMEOUT_MS / 1000} seconds. A VPN, firewall, or school or work network can block it.`);
    }, VIDEO_START_TIMEOUT_MS);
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
    if (this.passthroughRate) {
      this.endRequested = true;
      if (!this.ttsBusy && this.ready) this.finishVoice();
      return;
    }
    if (!this.ready) { this.endWhenReady = this.waiting.length > 0; return; }
    this.endStream();
  }

  cancel() {
    this.buf = "";
    this.waiting = [];
    this.ttsQueue = [];
    this.endRequested = false;
    this.ttsAbort?.abort();
    this.ttsAbort = null;
    this.ahead = null;
    if (this.audio && this.audio.getSequenceNumber() > 0) this.audio.endSequence();
    this.endWhenReady = false;
    this.stream = null;
    this.outstanding = false;
    if (this.ready) this.client?.interruptPersona();
    this.setSpeaking(false);
  }

  /** Text that was never spoken because the face never connected. */
  takeUnspoken(): string {
    const text = this.waiting.join("") + (this.ahead?.text ?? "") + this.ttsQueue.join("") + this.buf;
    this.waiting = [];
    this.ttsQueue = [];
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
    if (!this.ready || !this.client || this.passthroughRate) return;
    if (on) this.client.unmuteInputAudio();
    else this.client.muteInputAudio();
  }

  private send(text: string) {
    if (!text.trim()) return;
    if (this.passthroughRate) {
      this.ttsQueue.push(text);
      this.outstanding = true;
      this.endedAt = 0;
      this.setSpeaking(true);
      void this.pumpVoice();
      return;
    }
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

  // Passthrough: voice each queued sentence on the server and stream the audio to Anam, in order.
  // The next sentence is voiced while the current one streams, so Anam gets one unbroken
  // stream of speech. Gaps between sentences make her lips stall and drift from the sound.
  private async pumpVoice() {
    if (this.ttsBusy || !this.ready || !this.audio) return;
    this.ttsBusy = true;
    const ctrl = new AbortController();
    this.ttsAbort = ctrl;
    try {
      while ((this.ahead || this.ttsQueue.length) && !this.stopped && !ctrl.signal.aborted) {
        const item = this.ahead ?? this.voiceNext(ctrl.signal)!;
        this.ahead = null;
        try {
          await this.streamSentence(item.res, ctrl.signal);
        } catch (err) {
          if (ctrl.signal.aborted) break; // interrupted: cancel() already cleared the queue
          this.onLost(`Clara's voice failed: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
      }
    } finally {
      this.ttsBusy = false;
      if (this.ttsAbort === ctrl) this.ttsAbort = null;
      this.ahead = null;
    }
    if (ctrl.signal.aborted) {
      // Interrupted. If the next reply already started arriving, voice it now.
      if (this.ttsQueue.length && !this.stopped) void this.pumpVoice();
      return;
    }
    if (this.endRequested) this.finishVoice();
  }

  /** Starts voicing the next queued sentence on the server. */
  private voiceNext(signal: AbortSignal): { text: string; res: Promise<Response> } | null {
    const text = this.ttsQueue.shift();
    if (text === undefined) return null;
    const res = fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
    res.catch(() => {}); // handled where it's awaited
    return { text, res };
  }

  private async streamSentence(res: Promise<Response>, signal: AbortSignal) {
    const r = await res;
    if (!r.ok || !r.body) throw new Error(`server said ${r.status}`);
    const reader = r.body.getReader();
    let carry: Uint8Array | null = null; // 16-bit samples must not be split between chunks
    const CHUNK = 9600; // 200 ms at 24 kHz
    for (;;) {
      if (!this.ahead && !signal.aborted) this.ahead = this.voiceNext(signal);
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      let bytes: Uint8Array = value;
      if (carry) { const joined = new Uint8Array(carry.length + bytes.length); joined.set(carry); joined.set(bytes, carry.length); bytes = joined; carry = null; }
      const even = bytes.length - (bytes.length % 2);
      if (even < bytes.length) carry = bytes.slice(even);
      for (let i = 0; i < even; i += CHUNK) this.audio?.sendAudioChunk(bytes.subarray(i, Math.min(i + CHUNK, even)));
    }
  }

  private finishVoice() {
    this.endRequested = false;
    if (this.audio && this.audio.getSequenceNumber() > 0) this.audio.endSequence();
    this.endedAt = Date.now();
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
    window.clearTimeout(this.watchdog);
    window.clearInterval(this.ticker);
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.analyser = null;
    this.ready = false;
    this.setSpeaking(false);
  }
}
