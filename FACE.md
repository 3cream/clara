# Building Our Tutor Face

Goal: a lifelike tutor face that talks, listens, and reacts in real time on a video call, in the style of Nuance Labs' Nora and Emma, but original to us.

## 1. What "building the face" actually means

A live AI face has three layers. We own the first one completely. The other two we rent at first.

| Layer | What it is | Who builds it |
|---|---|---|
| 1. Identity | The tutor's look, name, voice, personality | Us, now |
| 2. Animation engine | The model that turns audio into a moving, lip-synced, reacting face in real time | Rent from an avatar vendor at first |
| 3. Brain and voice | Listening, thinking, speaking | Our tutor brain plus a voice service |

Nuance Labs built layer 2 themselves (their full-duplex model, Nuplex). That took a research team, large video datasets, and a lot of GPU spend. It is not a solo project. We get the same experience by giving our own face to a vendor's engine, and keep the option to swap engines later.

## 2. The three ways to animate our face

| Path | How it works | Cost | Quality | Solo-friendly |
|---|---|---|---|---|
| A. Vendor from one photo | Upload our tutor portrait to Anam, Simli, or Tavus. Their engine animates it live. | Free trials, then per minute | Good, improving fast | Yes. Hours, not weeks |
| B. Vendor from a video of an actor | Hire an actor, record 2-5 minutes of them talking. Vendor builds a "digital twin." | $500 - $5,000 for the actor and license, plus vendor fees | Best realism, like Nora | Yes, once we have money |
| C. Self-hosted open-source | Run an open-source talking-head model (MuseTalk, LivePortrait, LatentSync family) on rented GPUs | GPU rental per hour | Lower, more glitches, more tuning | Hard. Later, to cut costs |

**Plan:** start with path A using an AI-generated original face. Move to path B when there's revenue, if realism tests show it matters. Explore path C only when per-minute vendor costs become the problem.

## 3. Rules for our face

- **Original only.** The face must not copy Nora, Emma, or any real person. No celebrity lookalikes. Nora's face and voice are licensed from a real actress; ours must be ours.
- **Avatar-ready photo.** Facing the camera, head centered, mouth closed, soft even light, hands out of frame, simple background. Vendors animate this kind of image best.
- **Licensing.** If we use an AI-generated face, keep the generation records. If we use an actor, get a written license covering AI animation, commercial use, minors as audience, and duration.
- **Disclosure.** The app always tells users the tutor is an AI.
- **Consistency.** One face per tutor, used everywhere: the app, marketing, and the call.

## 4. Steps

1. **Pick faces.** Choose one English tutor and one Spanish tutor from the four candidates saved in your Higgsfield account on December 5, 2026. Save the chosen originals into the faces folder. Regenerate until both feel right.
2. **Name and personality.** Write a one-page persona for each: name, age, background, how they talk, catchphrases, how they encourage.
3. **Pick voices.** Choose a voice for each tutor that matches the face. Spanish voice must be a native speaker voice.
4. **Sign up for avatar trials.** Create free accounts with Anam, Simli, and Tavus, and get their API keys. Apply for Nuance Labs' beta API too.
5. **Upload the faces** and test each vendor live: lip-sync in English and Spanish, how it looks while listening, latency, and price per minute.
6. **Build the face test page.** A simple web page with a call screen where the chosen vendor's live face talks and you can talk back. Claude builds this once you have one API key.
7. **Pick the winner** and connect it to the tutor brain.

**Status (December 5, 2026):** Clara's face is chosen: option 4 from the second design round, an original mid-20s woman in an oatmeal sweater with a bookshelf behind her (`faces/clara.jpg`, made with Higgsfield Soul 2). It is her custom Anam avatar "Clara 2" on Cara 4. Her voice is original too: designed with ElevenLabs Voice Design (saved there as "Clara", voice 9 of the design rounds). The app streams it from ElevenLabs and Anam lip-syncs her face to it (audio passthrough). Her live face is built on Anam and connected to the tutor brain. Anam renders her face and voice and hears the student. Claude writes everything she says. Once you have an Anam key and Clara's avatar, follow "Turn on Clara's live face" in `prototype/README.md`. Simli and Tavus remain backups if Anam's quality or price disappoints.

## 5. What I need from you

- Your pick of faces, or what to change.
- Names for the two tutors.
- Sign up for at least one avatar vendor trial and give the API key to the project through an environment setting, never pasted in chat.
