# Emma: AI Tutor Call Prototype

A browser prototype of a video-call AI tutor. Emma calls you, you pick up, and you talk through Algebra 1 together. She explains out loud, and worked solutions, graphs, quizzes and badges appear on a board next to her.

## Run it on your computer

You need Node.js 20 or newer and Chrome or Edge.

```bash
cd prototype
```

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Then open http://localhost:5173 and click **Get a call from Emma**.

Without a Claude key, Emma runs in **demo mode** with scripted replies. Try typing `2x + 3 = 11` or asking about slope.

### Turn on the real tutor

Sign in to the Claude Console from your terminal:

```bash
ant auth login
```

Then set `DEMO_MODE=0` in `.env`. Or skip the sign-in and paste an API key into `ANTHROPIC_API_KEY` in `.env` instead. Restart `npm run dev` after changing `.env`.

If Claude Code warns that its own login is expiring, run `/login` in Claude Code first, so it doesn't switch to the Console sign-in and bill your conversation there.

### Use the real face

Download Emma's portrait from your Higgsfield account and save it as `public/emma.png`. Until then the app loads the original from Higgsfield, and shows a placeholder letter if that fails.

## How it works

| Part | Where | What it does |
|---|---|---|
| Call screens | `src/App.tsx`, `src/components/CallScreen.tsx` | Ringing, accept, live call, end screen |
| Face | `src/components/TutorFace.tsx` | Emma's photo with speaking, listening and thinking states |
| Board | `src/components/Board.tsx`, `src/components/Popup.tsx` | Step-by-step solutions, graphs, quizzes, badges |
| Speech | `src/lib/speech.ts` | Browser speech recognition and voice |
| Brain | `server/brain.ts`, `server/emma.ts` | Claude with Emma's teaching instructions and board tools |
| Demo | `server/demo.ts` | Scripted Emma when no key is set |

Each student turn goes to the server. Claude streams Emma's reply back. Text is spoken sentence by sentence as it arrives. When Claude calls a board tool, the board draws it and Emma keeps talking.

To rename the tutor, change `TUTOR_NAME` in `server/emma.ts` and `name` in `src/config.ts`.

## Call controls

- **Mic:** mute or unmute. Emma listens automatically after she finishes talking.
- **Speaker:** mute Emma's voice and read captions instead.
- **Camera:** shows your own camera in a corner. Off by default, and never sent anywhere.
- **Headphones mode:** keeps the mic open while Emma talks, so you can interrupt by speaking. Use it only with headphones, or Emma hears herself.
- **Hand:** stop Emma mid-sentence.
- **Type box:** type instead of talking.

## Known limits of this prototype

- The face is a still photo with light motion. Real lip-synced video comes from an avatar service such as Anam, Simli or Tavus, which needs that service's API key.
- The voice is the browser's built-in voice, so it sounds robotic. Microphone input works in Chrome and Edge, not Firefox.
- Conversations live in server memory and disappear on restart. There are no accounts.
- It is not ready for children under 13. Parental consent and privacy work come first.
- The real-tutor path was tested against a fake copy of the Claude API, not live Claude. Check it with your own key.
