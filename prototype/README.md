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

### Clara's face photo

Clara's portrait is `public/clara.jpg` (full size in `faces/clara.jpg`). It shows on the home and ringing screens, and in the call when the live face is off. With the live face on, the app shows her Anam avatar's own picture until the video starts.

### Turn on Clara's live face

The live face is a real-time video of Clara that moves her lips, blinks and reacts as she talks. It comes from [Anam](https://lab.anam.ai). Anam also gives her a natural voice and listens to your microphone. Claude still writes every word she says.

Clara's custom face and voice are already made in your Anam account. Her face is "Clara 2" in the Lab, made from `faces/clara.jpg` on Anam's realistic Cara 4 model. Her voice is "Clara": an original voice designed in ElevenLabs to fit her face, then cloned into Anam so it runs on Anam's fast speech engine at no extra cost. `.env.example` holds both IDs and her warm facial style.

1. Copy `.env.example` to `.env` if you haven't.
2. In the [Anam Lab](https://lab.anam.ai), make an API key and type it after `ANAM_API_KEY=` in `.env` yourself. Use the same Anam account Clara's face was made in. Never paste the key into a chat.
3. Restart `npm run dev`. The server prints `Live face on (Anam)`. Call Clara: her photo shows for a second or two, then the live video fades in.

If the live face can't connect, the call carries on with her photo and the browser voice, and the browser console says why. Live-face minutes come out of your Anam plan, so end calls when you're done testing.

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
| Face | `src/components/TutorFace.tsx` | Clara's live video, or her photo with speaking, listening and thinking states |
| Live face | `src/lib/avatar.ts`, `server/avatar.ts` | Connects to Anam: streams her face, speaks Claude's words, hears the student |
| Pop-up boxes | `src/components/InfoBox.tsx`, `src/components/Popup.tsx` | Steps, key info, graphs, quizzes, badges |
| Speech | `src/lib/speech.ts` | Browser speech recognition and voice, used when the live face is off |
| Brain | `server/brain.ts`, `server/persona.ts` | Claude with Clara's teaching instructions and on-screen tools |
| Demo | `server/demo.ts` | Scripted Clara when no key is set |

When you stop talking, your words go to the server. Claude streams Clara's reply back, and she speaks it sentence by sentence as it arrives. With the live face on, each sentence goes to Anam, which turns it into her voice and lip movement. Anam also turns your speech into text and cuts her off if you talk over her. When Claude calls an on-screen tool, the box pops up while she keeps talking.

To rename the tutor, change `TUTOR_NAME` in `server/persona.ts` and `name` in `src/config.ts`.

## Call controls

- **Mic:** mute or unmute. Clara listens automatically after she finishes talking.
- **Speaker:** mute Clara's voice.
- **CC:** show or hide captions of what Clara says.
- **Camera:** shows your own camera in a corner. Off by default, and never sent anywhere.
- **Headphones mode:** keeps the mic open while Clara talks, so you can interrupt by speaking. Use it only with headphones, or Clara hears herself. Hidden with the live face, which cancels echo so you can always talk over her.
- **Hand:** stop Clara mid-sentence.

## Known limits of this prototype

- Without the live face, Clara is a still photo with light motion and the browser's robotic voice. Voice input then works only in Chrome and Edge, and Chrome sends microphone audio to Google's speech service, which matters for privacy with real students. Without headphones mode, she stops listening while she talks.
- The live face was tested against a stand-in for Anam, not Anam itself, because this build machine can't reach Anam. Check these with your own key: that Anam transcribes your speech in this mode, how quickly she starts talking, and how the face looks while she listens.
- With the live face, your voice goes to Anam to be turned into text. Check Anam's data terms before using it with real students.
- Anyone who can reach your server can start live-face sessions on your Anam plan. Add accounts and limits before putting it on the internet.
- Conversations live in server memory and disappear on restart. There are no accounts.
- It is not ready for children under 13. Parental consent and privacy work come first.
- The real-tutor path was tested against a fake copy of the Claude API, not live Claude. Check it with your own key.
