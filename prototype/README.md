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

**Updating:** in the prototype folder, run `npm run update`. It downloads the newest Clara, keeps your `.env` and what she remembers about each student, installs, links her voice if needed, and starts her.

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

Clara's custom face and voice are already made. Her face is "Clara 2" in your Anam account, made from `faces/clara.jpg` on Anam's realistic Cara 4 model. Her voice is "Clara" in your ElevenLabs account, an original voice designed to fit her face. `.env.example` holds both IDs.

1. Copy `.env.example` to `.env` if you haven't.
2. In the [Anam Lab](https://lab.anam.ai), make an API key and type it after `ANAM_API_KEY=` in `.env` yourself. Use the same Anam account Clara's face was made in.
3. In ElevenLabs, open Developers, then API Keys, and create a key with Text to Speech access. Copy the long key that starts with `sk_` (it's shown only once) and type it after `ELEVENLABS_API_KEY=` in `.env`. Never paste either key into a chat.
4. Run this once. It lets Anam speak her voice itself, so Anam also hears you and Clara stops talking the moment you speak:

   ```bash
   npm run link-voice
   ```

   It saves your ElevenLabs key in your Anam account, adds her voice to Anam (her original voice, not a clone), and writes `ANAM_VOICE_ID` and `CLARA_VOICE=anam` into `.env`. To undo it, delete the `CLARA_VOICE=anam` line.
5. Run `npm run dev` again. The server prints `Live face on (Anam), speaking and listening with her voice`. Call Clara: her photo shows for a second or two, then the live video fades in.

How it works: Claude writes each sentence, and Anam speaks it in her voice and moves her face, using Anam's stable face model (`cara-4`). Her video is shown at about its real size on a soft blurred background, not stretched to fill the screen, so it stays sharp. If you want to direct her expressions, try `ANAM_SPEAKING_STYLE`, `ANAM_LISTENING_STYLE` or `ANAM_EXPRESSIVITY` in `.env`, one at a time: they are off by default because they can make the face less steady.

Before you run `npm run link-voice`, the server makes her ElevenLabs speech itself and Anam only lip-syncs it. That works too, but Chrome hears you instead of Anam, so she doesn't stop when you talk unless you turn on headphones mode.

If the live face can't connect, the call carries on with her photo and her own ElevenLabs voice (the browser's robotic voice only if ElevenLabs isn't set up either). A yellow note at the top of the call and a line in the terminal say why, for example a wrong key. Live-face minutes come out of your Anam plan, and every word she says comes out of your ElevenLabs characters (the Starter plan's 40,000 a month is about 40 minutes of her talking), so end calls when you're done testing.

## Clara sees you

Tap the camera button during a call and Clara can see you. Each time you speak, a snapshot from your camera goes to Claude with your words, so she can notice when you look confused, and read homework you hold up to the camera ("hold it a little closer"). She's told never to comment on how anyone looks or on their room. A green "Clara can see you" label shows while the camera is on. The camera is off until you turn it on.

Snapshots go to Claude (Anthropic) to be read. This app doesn't save them, and only the newest one is kept during the call.

## Clara remembers each student

The home screen asks **Who's calling?** Pick your name, or **+ New student**. On a first call Clara asks your first name and grade. During calls she quietly saves short notes that help her teach you: what you're studying, a test date, a mistake you keep making, what you're good at, an interest she can use in word problems. When the call ends she writes a few sentences about what you worked on and what to do next. Next time, she greets you by name and picks up where you left off.

She's told never to save last names, addresses, phone numbers, emails, passwords, school names, or family or health matters, and the server refuses notes that look like contact details.

**For parents:** the link at the bottom of the home screen (or http://localhost:5173/#parent) shows everything Clara remembers about each student, with every call's summary. Delete any note, or everything about a student.

Memory lives in `data/students.json` on the computer running the server. In demo mode, Clara remembers names and topics too, with simpler notes.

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
| Live face | `src/lib/avatar.ts`, `server/avatar.ts` | Connects to Anam: streams her face and feeds it her voice |
| Her voice | `server/voice.ts` | Turns each sentence into her ElevenLabs voice |
| Pop-up boxes | `src/components/InfoBox.tsx`, `src/components/Popup.tsx` | Steps, key info, graphs, quizzes, badges |
| Speech | `src/lib/speech.ts` | Browser speech recognition and voice, used when the live face is off |
| Brain | `server/brain.ts`, `server/persona.ts` | Claude with Clara's teaching instructions and on-screen tools |
| Demo | `server/demo.ts` | Scripted Clara when no key is set |

When you stop talking, your words go to the server. Claude streams Clara's reply back, and she speaks it sentence by sentence as it arrives. With the live face and her ElevenLabs voice on, each sentence becomes speech in her voice, and Anam lip-syncs her face to it. Chrome's speech recognition hears you. With the live face on Anam's own voice, Anam speaks, hears you, and cuts her off if you talk over her. When Claude calls an on-screen tool, the box pops up while she keeps talking.

To rename the tutor, change `TUTOR_NAME` in `server/persona.ts` and `name` in `src/config.ts`.

## Call controls

- **Mic:** mute or unmute. Clara listens automatically after she finishes talking.
- **Speaker:** mute Clara's voice.
- **CC:** show or hide captions of what Clara says.
- **Camera:** lets Clara see you and your work. Off until you turn it on. Your own view shows in a corner.
- **Headphones mode:** keeps the mic open while Clara talks, so you can interrupt by speaking. Use it only with headphones, or Clara hears herself. Hidden after `npm run link-voice`, because then Anam hears you and cancels her echo, so you can always talk over her.
- **Hand:** stop Clara mid-sentence.

## Known limits of this prototype

- Without the live face, Clara is a still photo with light motion and the browser's robotic voice. Voice input then works only in Chrome and Edge, and Chrome sends microphone audio to Google's speech service, which matters for privacy with real students. Without headphones mode, she stops listening while she talks.
- The live video was tested against a stand-in for Anam, because this build machine can't play Anam's video. Anam's real session tokens and ElevenLabs' real voice were tested. Check on your first call: how quickly she starts talking, and how her lips match her voice.
- With her ElevenLabs voice, Chrome hears you, so voice input needs Chrome or Edge, and Chrome sends your audio to Google to turn it into text. Use headphones mode to talk over her. Check Google's, Anam's and ElevenLabs' data terms before using it with real students.
- Anyone who can reach your server can start live-face sessions on your Anam plan. Add accounts and limits before putting it on the internet.
- There are no accounts or passwords. Anyone who can open the app can pick any student and see the parent page. That's fine on your own computer, but needs real sign-in before students use it over the internet.
- Clara's memory is a file on the server (`data/students.json`). Back it up if it matters. A call's back-and-forth lives in server memory and is gone on restart; only Clara's notes and summaries are kept.
- Camera snapshots and students' words go to Claude, so check Anthropic's data terms, and get parents' consent before Clara remembers or sees real students.
- It is not ready for children under 13. Parental consent and privacy work come first.
- The real-tutor path was tested against a fake copy of the Claude API, not live Claude. Check it with your own key.
