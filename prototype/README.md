# Clara: AI Tutor Call Prototype

A browser prototype of a video-call AI tutor. Clara calls you, you pick up, and her face fills the screen. You talk to her out loud through your microphone. When she solves a problem or explains an idea, a box pops up over the call and builds step by step as she talks. A few seconds after she finishes, it fades away until she has something new to show.

## Run it on your computer

You need Node.js 20 or newer, Chrome or Edge, and a microphone.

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

Then open http://localhost:5173, click **Get a call from Clara**, accept the call, and allow the microphone when Chrome asks.

Without a Claude key, Clara runs in **demo mode** with scripted replies. Try saying "two x plus three equals eleven" or "what is slope?"

### Turn on the real tutor

Sign in to the Claude Console from your terminal:

```bash
ant auth login
```

Then set `DEMO_MODE=0` in `.env`. Or skip the sign-in and paste an API key into `ANTHROPIC_API_KEY` in `.env` instead. Restart `npm run dev` after changing `.env`.

If Claude Code warns that its own login is expiring, run `/login` in Claude Code first, so it doesn't switch to the Console sign-in and bill your conversation there.

### Use the real face

Download Clara's portrait from your Higgsfield account and save it as `public/clara.png`. Until then the app loads the original from Higgsfield, and shows a placeholder letter if that fails.

## What pops up on screen

| Box | When Clara uses it |
|---|---|
| Worked steps | Solving a problem. Steps appear one at a time while she explains. |
| Key info | Teaching a new idea: a formula and a few short points. |
| Graph | Slope, lines, systems, parabolas. Lines draw themselves in. |
| Quiz card | A quick question. Answer out loud or tap a choice. |
| Fact or badge | A fun fact on the topic, or a reward for a right answer. |

The box stays for 5 seconds after Clara stops talking. Change `infoLingerMs` in `src/config.ts` to adjust it.

## How it works

| Part | Where | What it does |
|---|---|---|
| Call screens | `src/App.tsx`, `src/components/CallScreen.tsx` | Ringing, accept, full-screen call, end screen |
| Face | `src/components/TutorFace.tsx` | Clara's photo with speaking, listening and thinking states |
| Pop-up boxes | `src/components/InfoBox.tsx`, `src/components/Popup.tsx` | Steps, key info, graphs, quizzes, badges |
| Speech | `src/lib/speech.ts` | Browser speech recognition and voice |
| Brain | `server/brain.ts`, `server/persona.ts` | Claude with Clara's teaching instructions and on-screen tools |
| Demo | `server/demo.ts` | Scripted Clara when no key is set |

When you stop talking, your words go to the server. Claude streams Clara's reply back, and she speaks it sentence by sentence as it arrives. When Claude calls an on-screen tool, the box pops up while she keeps talking.

To rename the tutor, change `TUTOR_NAME` in `server/persona.ts` and `name` in `src/config.ts`.

## Call controls

- **Mic:** mute or unmute. Clara listens automatically after she finishes talking.
- **Speaker:** mute Clara's voice.
- **CC:** show or hide captions of what Clara says.
- **Camera:** shows your own camera in a corner. Off by default, and never sent anywhere.
- **Headphones mode:** keeps the mic open while Clara talks, so you can interrupt by speaking. Use it only with headphones, or Clara hears herself.
- **Hand:** stop Clara mid-sentence.

## Known limits of this prototype

- The face is a still photo with light motion. Real lip-synced video comes from an avatar service such as Anam, Simli or Tavus, which needs that service's API key.
- The voice is the browser's built-in voice, so it sounds robotic.
- Voice input works in Chrome and Edge. Chrome sends microphone audio to Google's speech service to turn it into text, which matters for privacy with real students.
- Without headphones mode, Clara stops listening while she talks, so you wait for her to finish or tap the hand.
- Conversations live in server memory and disappear on restart. There are no accounts.
- It is not ready for children under 13. Parental consent and privacy work come first.
- The real-tutor path was tested against a fake copy of the Claude API, not live Claude. Check it with your own key.
