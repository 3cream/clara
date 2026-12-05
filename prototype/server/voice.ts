// Clara's own voice from ElevenLabs. When this is set up, the server turns each
// sentence Clara says into speech in her designed voice, and the browser hands that
// audio to Anam, which lip-syncs her face to it ("audio passthrough").
// The ElevenLabs key stays on the server.

const KEY = process.env.ELEVENLABS_API_KEY ?? "";
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID ?? "";
// eleven_multilingual_v2 sounds the most natural for streaming speech.
// eleven_flash_v2_5 starts faster but sounds a little flatter.
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";
const API_BASE = process.env.ELEVENLABS_API_BASE ?? "https://api.elevenlabs.io";

export const VOICE_SAMPLE_RATE = 24_000; // 16-bit mono PCM, what Anam's audio input takes
// CLARA_VOICE=anam: Anam speaks voice 9 itself (set up by `npm run link-voice`), so it can also
// hear the student and stop Clara when they talk. Then this server-side voice is not used.
export const ANAM_SPEAKS = (process.env.CLARA_VOICE ?? "").toLowerCase() === "anam";
export const VOICE_ENABLED = Boolean(KEY && VOICE_ID) && !ANAM_SPEAKS;
// Her ElevenLabs voice can be made here at all. Also used when the live face can't connect,
// so Clara still sounds like herself instead of the browser's robotic voice.
export const TTS_READY = Boolean(KEY && VOICE_ID);

export function voiceSetupProblem(): string | null {
  if (VOICE_ENABLED || ANAM_SPEAKS) return null;
  if (!KEY && !VOICE_ID) return null; // not configured at all: Anam's built-in voice is used
  return `Clara's ElevenLabs voice is off. Missing in .env: ${[!KEY && "ELEVENLABS_API_KEY", !VOICE_ID && "ELEVENLABS_VOICE_ID"].filter(Boolean).join(", ")}`;
}

/** Streams one sentence of Clara's speech as raw 16-bit PCM at 24 kHz. */
export async function synthesize(text: string, signal: AbortSignal): Promise<Response> {
  const url = `${API_BASE}/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}/stream?output_format=pcm_${VOICE_SAMPLE_RATE}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "xi-api-key": KEY },
    body: JSON.stringify({
      text,
      model_id: MODEL,
      voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true },
    }),
    signal,
  });
  if (!r.ok || !r.body) {
    const detail = await r.text().catch(() => "");
    throw new Error(`ElevenLabs speech failed (${r.status}): ${detail.slice(0, 200)}`);
  }
  return r;
}
