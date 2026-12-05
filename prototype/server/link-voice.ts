// One-time setup: lets Anam speak Clara's original ElevenLabs voice (voice 9) itself.
// Run it with `npm run link-voice` after both keys are in .env.
//
// Why: when Anam speaks her voice, Anam also hears the student, so Clara stops talking the
// moment the student speaks, works in any browser, and starts answering sooner.
//
// What it does, using the keys in your .env (they never leave your computer except to go
// straight to Anam and ElevenLabs):
//   1. Saves your ElevenLabs key in your Anam account, which Anam needs to use a voice that
//      lives only in your ElevenLabs account. (This is the setting you couldn't find in the Lab.)
//   2. Adds Clara's voice to Anam as an Anam voice. It is her original voice, not a clone.
//   3. Writes the new voice into .env: ANAM_VOICE_ID=<id> and CLARA_VOICE=anam.
// To go back to the old way, delete the CLARA_VOICE=anam line from .env.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.ANAM_API_BASE ?? "https://api.anam.ai";
const ANAM_KEY = process.env.ANAM_API_KEY ?? "";
const EL_KEY = process.env.ELEVENLABS_API_KEY ?? "";
const EL_VOICE = process.env.ELEVENLABS_VOICE_ID ?? "";
// Anam's default for ElevenLabs voices is eleven_v3_conversational, made for live conversation.
// Override with: npm run link-voice -- eleven_multilingual_v2
const MODEL = process.argv[2];
const ENV_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");

function stop(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

async function anam(method: string, route: string, body: unknown) {
  const r = await fetch(`${API}${route}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ANAM_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, ok: r.ok, data };
}

// Sets NAME=value: replaces the setting's line, or a commented-out "# NAME=value" line, or appends.
function setEnvLine(text: string, name: string, value: string): string {
  const line = `${name}=${value}`;
  const active = new RegExp(`^${name}=.*$`, "m");
  if (active.test(text)) return text.replace(active, line);
  const commented = new RegExp(`^#[ \\t]*${name}=\\S*[ \\t]*$`, "m");
  if (commented.test(text)) return text.replace(commented, line);
  return `${text.replace(/\s*$/, "")}\n${line}\n`;
}

async function main() {
  if (!fs.existsSync(ENV_FILE)) stop("No .env file. Run `cp .env.example .env` and add your keys first.");
  const missing = [!ANAM_KEY && "ANAM_API_KEY", !EL_KEY && "ELEVENLABS_API_KEY", !EL_VOICE && "ELEVENLABS_VOICE_ID"].filter(Boolean);
  if (missing.length) stop(`Missing in .env: ${missing.join(", ")}`);

  console.log("1/3  Saving your ElevenLabs key in your Anam account…");
  const saved = await anam("PUT", "/v1/voices/elevenlabs-key", { apiKey: EL_KEY });
  if (saved.status === 401) stop("Anam didn't accept ANAM_API_KEY. Make a new key in the Anam Lab and put it in .env.");
  if (saved.status === 403) stop("Your Anam key isn't allowed to change voices. Make a key with full access in the Anam Lab.");
  if (!saved.ok) {
    stop(
      `Anam couldn't save the ElevenLabs key (${saved.status}): ${String(saved.data.message ?? saved.data.error ?? "")}\n` +
        "  Check that ELEVENLABS_API_KEY is the long key starting with sk_, with Text to Speech access.",
    );
  }

  console.log("2/3  Adding Clara's voice to Anam (this can take about a minute)…");
  const body: Record<string, unknown> = {
    provider: "ELEVENLABS",
    providerVoiceId: EL_VOICE,
    useOrganizationKey: true,
    displayName: "Clara (voice 9)",
    gender: "FEMALE",
  };
  if (MODEL) body.providerModelId = MODEL;
  let made = await anam("POST", "/v1/voice-imports", body);
  for (let i = 0; i < 3 && (made.status === 429 || made.status === 503 || made.data.code === "import_in_progress"); i++) {
    console.log("     Anam is busy, trying again in 20 seconds…");
    await new Promise((r) => setTimeout(r, 20_000));
    made = await anam("POST", "/v1/voice-imports", body);
  }
  const voiceId = typeof made.data.id === "string" ? made.data.id : "";
  if (!made.ok || !voiceId) {
    stop(`Anam couldn't add the voice (${made.status}): ${String(made.data.message ?? made.data.code ?? "no details")}`);
  }

  console.log("3/3  Writing the new voice into .env…");
  let env = fs.readFileSync(ENV_FILE, "utf8");
  env = setEnvLine(env, "ANAM_VOICE_ID", voiceId);
  env = setEnvLine(env, "CLARA_VOICE", "anam");
  fs.writeFileSync(ENV_FILE, env);

  console.log(`\n✓ Done. Anam now speaks Clara's voice ("${String(made.data.displayName ?? "Clara")}").`);
  console.log("  Start Clara again with: npm run dev\n");
}

main().catch((err) => stop(err instanceof Error ? err.message : String(err)));
