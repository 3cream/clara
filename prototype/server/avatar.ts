// Clara's live face, powered by Anam (https://lab.anam.ai).
// The browser never sees the Anam API key. It asks this server for a short-lived
// session token, then streams the face straight from Anam over WebRTC.
// Claude still writes every word Clara says: "CUSTOMER_CLIENT_V1" tells Anam
// that our app supplies the words, and Anam only renders the face and voice
// and transcribes what the student says.

import { TUTOR_NAME } from "./persona.js";
import { VOICE_ENABLED } from "./voice.js";

const API_BASE = process.env.ANAM_API_BASE ?? "https://api.anam.ai";
const KEY = process.env.ANAM_API_KEY ?? "";
const AVATAR_ID = process.env.ANAM_AVATAR_ID ?? "";
const VOICE_ID = process.env.ANAM_VOICE_ID ?? "";
// cara-4-latest is Anam's newest face model. Set ANAM_AVATAR_MODEL=cara-4 to pin the stable one.
const AVATAR_MODEL = process.env.ANAM_AVATAR_MODEL ?? "cara-4-latest";
// How her face behaves while she talks, and while she listens and pauses. Plain English.
const SPEAKING_STYLE =
  process.env.ANAM_SPEAKING_STYLE ??
  "A warm, encouraging young tutor on a video call. Natural, lively facial expressions that follow what she says: smiles when she praises, looks thoughtful when she explains, raises her eyebrows when she asks a question.";
const LISTENING_STYLE =
  process.env.ANAM_LISTENING_STYLE ??
  "Listens attentively to the student with friendly eye contact. Nods now and then, gives small encouraging smiles, blinks naturally, and looks interested, the way a real person listens on a video call.";
// 0 is subtle, 1 is the strongest. Too high can look unstable.
const EXPRESSIVITY = Number(process.env.ANAM_EXPRESSIVITY ?? 0.6);
const MAX_SESSION_SECONDS = Number(process.env.ANAM_MAX_SESSION_SECONDS ?? 1800);

// With Clara's ElevenLabs voice on, Anam only draws her face, so it needs no Anam voice.
export const AVATAR_ENABLED = Boolean(KEY && AVATAR_ID && (VOICE_ID || VOICE_ENABLED));

export function avatarSetupProblem(): string | null {
  if (AVATAR_ENABLED) return null;
  const missing = [!KEY && "ANAM_API_KEY", !AVATAR_ID && "ANAM_AVATAR_ID", !VOICE_ID && !VOICE_ENABLED && "ANAM_VOICE_ID"].filter(Boolean);
  return `Live face is off. Missing in .env: ${missing.join(", ")}`;
}

// The avatar's still picture, shown before the live video starts so the face doesn't change.
let photoCache: { url: string | null; at: number } | null = null;
export async function getAvatarPhoto(): Promise<string | null> {
  if (!AVATAR_ENABLED) return null;
  if (photoCache && Date.now() - photoCache.at < 10 * 60_000) return photoCache.url;
  let url: string | null = null;
  try {
    const r = await fetch(`${API_BASE}/v1/avatars/${encodeURIComponent(AVATAR_ID)}`, {
      headers: { Authorization: `Bearer ${KEY}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (r.ok) {
      const a = (await r.json()) as { portraitImageUrl?: string; imageUrl?: string };
      const u = a.portraitImageUrl ?? a.imageUrl;
      url = typeof u === "string" && u.startsWith("https://") ? u : null;
    }
  } catch {
    // No picture: the app falls back to the photo in src/config.ts.
  }
  photoCache = { url, at: Date.now() };
  return url;
}

export async function createAvatarSession(): Promise<string> {
  if (!AVATAR_ENABLED) throw new Error(avatarSetupProblem() ?? "Live face is off");
  // Audio passthrough: Anam renders the face, and our app supplies Clara's voice.
  const personaConfig: Record<string, unknown> = VOICE_ENABLED
    ? { avatarId: AVATAR_ID, enableAudioPassthrough: true, maxSessionLengthSeconds: MAX_SESSION_SECONDS }
    : {
    name: TUTOR_NAME,
    avatarId: AVATAR_ID,
    voiceId: VOICE_ID,
    llmId: "CUSTOMER_CLIENT_V1",
    // Not used for replies (Claude writes those), but keeps the persona labeled.
    systemPrompt: `You are ${TUTOR_NAME}, a friendly AI algebra tutor.`,
    languageCode: "en",
    maxSessionLengthSeconds: MAX_SESSION_SECONDS,
  };
  personaConfig.avatarModel = AVATAR_MODEL;
  const notes: Record<string, unknown> = {};
  if (SPEAKING_STYLE) notes.customStylePrompt = SPEAKING_STYLE;
  if (LISTENING_STYLE) notes.customIdlingStylePrompt = LISTENING_STYLE;
  if (Number.isFinite(EXPRESSIVITY)) notes.expressivity = Math.min(1, Math.max(0, EXPRESSIVITY));
  if (Object.keys(notes).length) personaConfig.directorNotes = notes;

  const r = await fetch(`${API_BASE}/v1/auth/session-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ personaConfig }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await r.json().catch(() => ({}))) as { sessionToken?: string; message?: string; error?: string };
  if (!r.ok || !body.sessionToken) {
    throw new Error(`Anam session token failed (${r.status}): ${body.message ?? body.error ?? "no token in response"}`);
  }
  return body.sessionToken;
}
