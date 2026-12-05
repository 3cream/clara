// Browser speech for the prototype. Speech recognition works best in Chrome and Edge.
// Later this is replaced by streaming speech services and the avatar's own voice.

/* Minimal typings for the Web Speech API, which TypeScript's DOM lib does not include. */
interface RecognitionResult { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEvent { resultIndex: number; results: ArrayLike<RecognitionResult> }
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;

function getRecognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canListen = () => getRecognitionCtor() !== null;

/** Clara's voice. Browser speech (Voice) or the live avatar (LiveAvatar). */
export interface Speaker {
  enabled: boolean;
  onSpeakingChange: (speaking: boolean) => void;
  readonly speaking: boolean;
  push(delta: string): void;
  flush(): void;
  cancel(): void;
}

/** Clara's ears. Browser recognition (Ears) or the live avatar's transcription. */
export interface Listener {
  onInterim: (text: string) => void;
  onUtterance: (text: string) => void;
  onBlocked: (reason: string) => void;
  readonly supported: boolean;
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** Listens to the student. Collects finished phrases and sends them after a short pause. */
export class Ears implements Listener {
  onInterim: (text: string) => void = () => {};
  onUtterance: (text: string) => void = () => {};
  onBlocked: (reason: string) => void = () => {};
  private rec: Recognition | null = null;
  private active = false;
  private paused = false;
  private pending = "";
  private sendTimer: number | undefined;

  constructor(private pauseMs = 800) {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.pending += r[0].transcript + " ";
        else interim += r[0].transcript;
      }
      this.onInterim((this.pending + interim).trim());
      window.clearTimeout(this.sendTimer);
      if (this.pending.trim() && !interim) {
        this.sendTimer = window.setTimeout(() => this.release(), this.pauseMs);
      }
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.active = false;
        this.onBlocked("Microphone access was blocked. Allow the mic in your browser, or type instead.");
      }
    };
    rec.onend = () => {
      if (this.active && !this.paused) window.setTimeout(() => this.safeStart(), 150);
    };
    this.rec = rec;
  }

  get supported() { return this.rec !== null; }

  start() { this.active = true; this.paused = false; this.safeStart(); }
  pause() { this.paused = true; this.discard(); this.rec?.abort(); }
  resume() { if (!this.active) return; this.paused = false; this.safeStart(); }
  stop() { this.active = false; this.discard(); this.rec?.abort(); }

  private release() {
    const text = this.pending.trim();
    this.pending = "";
    this.onInterim("");
    if (text) this.onUtterance(text);
  }
  private discard() { window.clearTimeout(this.sendTimer); this.pending = ""; this.onInterim(""); }
  private safeStart() {
    try { this.rec?.start(); } catch { /* already running */ }
  }
}

/** The tutor's voice. Speaks streamed text sentence by sentence so she starts talking sooner. */
export class Voice implements Speaker {
  enabled = true;
  onSpeakingChange: (speaking: boolean) => void = () => {};
  private buffer = "";
  private pending = 0;
  private voice: SpeechSynthesisVoice | null = null;
  private generation = 0;
  /** When the browser should finish everything queued so far, by the word-count estimate. */
  private queueFreeAt = 0;

  constructor(private preferred: string[]) {
    if (!("speechSynthesis" in window)) return;
    const pick = () => {
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
      this.voice =
        preferred.map((p) => voices.find((v) => v.name.includes(p))).find(Boolean) ??
        voices.find((v) => v.lang === "en-US") ??
        voices[0] ??
        null;
    };
    pick();
    speechSynthesis.addEventListener("voiceschanged", pick);
  }

  get speaking() { return this.pending > 0; }

  push(delta: string) {
    this.buffer += delta;
    for (;;) {
      const m = this.buffer.match(/^([\s\S]*?[.!?])(\s+)/) ?? (this.buffer.length > 180 ? this.buffer.match(/^([\s\S]{60,}?[,;:])(\s+)/) : null);
      if (!m) break;
      this.say(m[1]);
      this.buffer = this.buffer.slice(m[0].length);
    }
  }

  flush() {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (rest) this.say(rest);
  }

  cancel() {
    this.generation++;
    this.buffer = "";
    this.queueFreeAt = 0;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    if (this.pending) { this.pending = 0; this.onSpeakingChange(false); }
  }

  private say(raw: string) {
    const text = raw.replace(/[*_#`~|\\$]/g, "").replace(/\s+/g, " ").trim();
    if (!text) return;
    const gen = this.generation;
    this.pending++;
    if (this.pending === 1) this.onSpeakingChange(true);
    // Fallback timer: some browsers never fire "end", and silent mode has no audio at all.
    const estimateMs = 400 + text.split(" ").length * 330;
    let finished = false;
    const finish = () => {
      if (finished || gen !== this.generation) return;
      finished = true;
      this.pending = Math.max(0, this.pending - 1);
      if (this.pending === 0) this.onSpeakingChange(false);
    };
    if (!this.enabled || !("speechSynthesis" in window) || !this.voice) {
      window.setTimeout(finish, estimateMs);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = this.voice;
    u.lang = this.voice.lang;
    u.rate = 1.03;
    u.pitch = 1.05;
    u.onend = finish;
    u.onerror = finish;
    // Fallback timers count from when this sentence starts, not when it was queued. Otherwise a
    // long reply's later sentences "finish" while Clara is still talking and the mic reopens.
    let started = false;
    u.onstart = () => { started = true; window.setTimeout(finish, estimateMs * 2 + 3000); };
    const now = Date.now();
    this.queueFreeAt = Math.max(now, this.queueFreeAt) + estimateMs;
    window.setTimeout(() => { if (!started) finish(); }, (this.queueFreeAt - now) * 2 + 5000);
    speechSynthesis.speak(u);
  }
}

/**
 * Clara's real ElevenLabs voice, played straight in the browser. Used when the live face is off
 * or couldn't connect, so she still sounds like herself. Falls back to browser speech if the
 * server can't make her voice.
 */
export class ClaraVoice implements Speaker {
  enabled = true;
  onSpeakingChange: (speaking: boolean) => void = () => {};
  private buffer = "";
  private queue: { text: string; audio: Promise<AudioBuffer | null> }[] = [];
  private playing = false;
  private source: AudioBufferSourceNode | null = null;
  private fetches = new Set<AbortController>();
  private generation = 0;
  private ctx: AudioContext;
  private backup: Voice;
  private broken = false;
  private active = false;

  constructor(private sampleRate: number, preferredBackup: string[]) {
    this.ctx = new AudioContext();
    this.backup = new Voice(preferredBackup);
    this.backup.onSpeakingChange = () => this.update();
  }

  get speaking() { return this.playing || this.queue.length > 0 || this.backup.speaking; }

  push(delta: string) {
    this.buffer += delta;
    for (;;) {
      const m = this.buffer.match(/^([\s\S]*?[.!?])(\s+)/) ?? (this.buffer.length > 180 ? this.buffer.match(/^([\s\S]{60,}?[,;:])(\s+)/) : null);
      if (!m) break;
      this.say(m[1]);
      this.buffer = this.buffer.slice(m[0].length);
    }
  }

  flush() {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (rest) this.say(rest);
  }

  cancel() {
    this.generation++;
    this.buffer = "";
    this.queue = [];
    for (const f of this.fetches) f.abort();
    this.fetches.clear();
    try { this.source?.stop(); } catch { /* already stopped */ }
    this.source = null;
    this.playing = false;
    this.backup.cancel();
    this.update();
  }

  stop() { this.cancel(); void this.ctx.close().catch(() => {}); }

  private say(raw: string) {
    const text = raw.replace(/[*_#`~|\\$]/g, "").replace(/\s+/g, " ").trim();
    if (!text) return;
    if (this.broken) { this.backup.enabled = this.enabled; this.backup.push(text + " "); this.backup.flush(); return; }
    // Start making the audio right away, so the next sentence is ready when this one ends.
    this.queue.push({ text, audio: this.fetchAudio(text) });
    this.update();
    void this.playNext();
  }

  private async fetchAudio(text: string): Promise<AudioBuffer | null> {
    const ctrl = new AbortController();
    this.fetches.add(ctrl);
    try {
      const r = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: ctrl.signal,
      });
      if (!r.ok) throw new Error(`voice ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const samples = Math.floor(bytes.length / 2);
      if (!samples) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset, samples * 2);
      const buf = this.ctx.createBuffer(1, samples, this.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < samples; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
      return buf;
    } catch (err) {
      if (!ctrl.signal.aborted) {
        console.warn("[Clara's voice unavailable, using the browser voice]", err);
        this.broken = true;
      }
      return null;
    } finally {
      this.fetches.delete(ctrl);
    }
  }

  private async playNext() {
    if (this.playing) return;
    const item = this.queue[0];
    if (!item) { this.update(); return; }
    this.playing = true;
    const gen = this.generation;
    const audio = await item.audio;
    if (gen !== this.generation) return;
    this.queue.shift();
    if (!audio) {
      // Her voice failed: say this sentence with the browser voice instead.
      this.playing = false;
      this.backup.enabled = this.enabled;
      this.backup.push(item.text + " ");
      this.backup.flush();
      void this.playNext();
      return;
    }
    if (this.ctx.state === "suspended") await this.ctx.resume().catch(() => {});
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    const gain = this.ctx.createGain();
    gain.gain.value = this.enabled ? 1 : 0; // muted: stay silent but keep her timing
    src.connect(gain).connect(this.ctx.destination);
    this.source = src;
    src.onended = () => {
      if (gen !== this.generation) return;
      this.source = null;
      this.playing = false;
      void this.playNext();
    };
    src.start();
  }

  private update() {
    const now = this.speaking;
    if (now !== this.active) { this.active = now; this.onSpeakingChange(now); }
  }
}
