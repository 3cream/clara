# Live AI Tutor — Product, Technical, and Go-to-Market Plan

Working name: **Tutor Call** (placeholder, rename later)
Date: December 5, 2026
Status: v1 planning document. Nothing is built yet.

---

## 1. The idea in one paragraph

A video-call style tutoring app. A student opens the app, gets an incoming call from their tutor, accepts, and is face to face with a lifelike AI person who listens, talks back in real time, reacts with natural facial movement, and teaches. Next to the tutor's face is a shared "board" where worked solutions, diagrams, and short engaging popups appear as the tutor explains. It covers K-12 and college coursework. It ships with two tutors: one English-speaking, one Spanish-speaking. The experience should feel like Nuance Labs' Emma (a full-duplex, real-time video persona) but pointed entirely at school work and built to be trustworthy enough for kids.

## 2. Why this can win

- **Timing.** Real-time talking avatars became genuinely good in 2026. Nuance Labs launched Emma in November 2026 on a full-duplex model that listens and speaks at the same time, and several vendors (Tavus, Anam, HeyGen LiveAvatar, Simli, LemonSlice) now sell real-time avatar APIs. Nobody has yet built the "FaceTime your tutor" product on top of that for students.
- **A weak field.** The biggest name, Khanmigo, is a text chatbot at $4/month and reviewers in 2026 describe it as stalling. Synthesis Tutor is strong but only covers ages 5-11 math. General chatbots (ChatGPT, Gemini, Claude study modes) are text-first and not built around a person who teaches you. There is no mainstream product that feels like a human tutor on a call.
- **Spanish is underserved.** About 1 in 4 US K-12 students is Hispanic, and millions of parents prefer Spanish. A native Spanish tutor persona, not a translated English one, is a real differentiator.
- **Engagement is the moat.** Kids do not quit on a person the way they quit on a chat box. If the tutor feels present and the board makes things click, retention will beat every chatbot.

## 3. What the student experiences

1. **Onboarding.** Parent or student creates an account, picks grade band and subjects, picks a tutor (English or Spanish), and sets a name. Under-13 accounts require verified parent consent.
2. **The call.** Student taps "Call my tutor" or receives a scheduled call. Standard call UI: ringing, accept, decline. Camera is optional for the student (off by default for minors).
3. **In the call.** Left or top: the tutor's face, full-duplex, reacting while the student talks. Right or bottom: the **board**. The tutor asks what they're working on. Student can speak, type, or snap a photo of homework.
4. **Teaching loop.** The tutor does not just give answers. It diagnoses, asks a guiding question, lets the student try, and steps in with a demonstration on the board when the student is stuck. Demonstrations are step-by-step and animated (equation steps appear one at a time, a number line animates, a sentence gets diagrammed).
5. **Engagement popups.** Short, relevant cards appear at natural moments: a 10-second "why this matters" fact, a quick mini-quiz, a streak badge, a visual of the thing being discussed. Frequency adapts to age; a 7-year-old gets more, a college student gets almost none.
6. **Wrap-up.** Tutor summarizes what was covered, assigns one or two practice problems, and the call ends. Parent gets a short recap (what was studied, how long, how it went).
7. **Between calls.** Progress page, practice problems, and a "call me back" scheduler.

## 4. Phased roadmap

| Phase | Goal | Duration | Exit criteria |
|---|---|---|---|
| 0. Validate | Prove the call format beats chat for engagement | 3-4 weeks | 15+ student sessions on a hacked-together prototype; parents say they would pay |
| 1. Prototype | One subject (middle-school math), English only, one avatar vendor | 8-10 weeks | Sub-1.5s response, board demonstrations working, 20 min sessions without breaking |
| 2. Private beta | Both tutors, K-12 math + science + English/Spanish language arts, parent accounts, COPPA-compliant | 3-4 months | 200-500 families, 30%+ weekly retention, cost per session under target |
| 3. Public launch | App Store + Play + web, subscriptions, college subjects added | 2-3 months | 10k+ users, payback on paid acquisition under 6 months |
| 4. Mainstream | Schools and districts, more languages, homework photo scanning, group calls | Ongoing | District pilots, 100k+ MAU |

Rough total to public launch: 9-12 months with a small, strong team.

## 5. Architecture

### 5.1 The realtime loop (the hard part)

Every turn has to go: student speech → text → tutor reasoning → speech → face, in under about 1 second to feel alive. Budget:

| Stage | Target | Approach |
|---|---|---|
| Transport | <100 ms | WebRTC via LiveKit (Cloud or self-hosted). LiveKit Agents framework in Python handles turn-taking and interruptions. |
| Speech-to-text | <300 ms | Streaming STT with strong English + Spanish and code-switching (Deepgram Nova-3, Soniox, or AssemblyAI; benchmark all three on kids' voices). |
| Tutor brain | <600 ms to first token | Claude Opus 5.5 with adaptive thinking at low/medium effort for conversational turns; higher effort only for grading and solution checking. Streamed output. |
| Text-to-speech | <200 ms to first audio | Streaming TTS with a licensed, consistent voice per tutor (ElevenLabs, Cartesia, or the avatar vendor's built-in voice). |
| Face rendering | <300 ms to first frame | Real-time avatar API driven by the audio stream. Candidates: Tavus, Anam, HeyGen LiveAvatar, Simli, LemonSlice, and Nuance Labs' beta API. |

Two architecture options for the face:
- **Bundled** (Tavus, HeyGen LiveAvatar FULL, Nuance Labs): the vendor runs STT, LLM, and TTS inside their pipeline. Fastest to prototype, least control over the tutor brain, and you may not be able to use Claude as the brain. Fine for Phase 0 only.
- **Face-only** (Anam, Simli, LemonSlice, Tavus in "bring your own agent" mode): you run the brain and voice, stream audio to the vendor, get video frames back. This is the long-term architecture because the tutor brain is the product.

Decision: prototype with a bundled vendor in Phase 0 to test the format fast, then move to face-only with our own brain in Phase 1. Benchmark at least three vendors on latency, Spanish lip-sync quality, and per-minute cost before committing.

### 5.2 The tutor brain

- **Model.** Claude Opus 5.5 (`claude-opus-5-5`) for teaching turns. Server-side refusal fallbacks enabled. Prompt caching on the system prompt, curriculum context, and session history so each turn is cheap and fast.
- **Pedagogy prompt.** Socratic by default: diagnose, scaffold, let the student attempt, demonstrate only when stuck, check understanding. Never just hand over the answer on homework unless the parent setting allows it. Adjusts vocabulary and pace to grade band.
- **Correctness guards.** For math and science, the brain uses a code-execution tool to verify arithmetic and algebra before stating a result. For facts, it prefers curriculum-aligned knowledge packs over free recall and says "let me check" rather than guessing.
- **Curriculum alignment.** Knowledge packs per grade band and subject (Common Core, NGSS, AP, common college intro courses). Stored as retrievable documents so the tutor teaches the way the student's school does.
- **Student memory.** Per-student profile: grade, strengths, recurring mistakes, preferred explanations, what was covered last call. Loaded at call start.
- **Tool calls the brain can make.** `show_steps` (animated worked solution), `draw` (diagram or graph), `popup` (fact, mini-quiz, badge), `quiz`, `assign_practice`, `end_call_summary`. The board renders these; the brain never draws pixels itself.

### 5.3 The board (demonstrations and popups)

- A web canvas (React) that renders structured instructions from the brain: LaTeX equations revealed step by step, number lines, fraction bars, graphs (Plotly or D3), sentence diagrams, timelines, periodic table cards, maps.
- A library of **demonstration templates** per concept (long division, solving two-step equations, balancing equations, essay outline). Templates make demonstrations fast, consistent, and visually polished.
- **Popup engine** with rules per age band: max one popup per N minutes, never during a student attempt, always tied to the current topic.
- Everything on the board is also narrated by the tutor so audio and visuals stay in sync.

### 5.4 Two tutors, one brain

Do not train two separate models. Build **one tutor brain with two personas**:
- **English tutor**: name, face, voice, and personality.
- **Spanish tutor**: a native Spanish-speaking persona, with its own face and voice, teaching in Spanish and using US-Latino Spanish by default. Math and science terms follow what Spanish-speaking US schools use.
- Both can switch languages mid-call if a student code-switches, which is common.
- Same safety, pedagogy, and curriculum underneath, so quality is equal in both languages. Spanish evaluation sets are built from day one, not translated later.

### 5.5 Platform

- **Clients.** Web app first (works everywhere, fastest to iterate). iOS and Android via React Native or native wrappers in Phase 3. Call UI on mobile uses CallKit / ConnectionService so the "incoming call" feels real.
- **Backend.** Python services for the agent (LiveKit Agents), Postgres for accounts and progress, object storage for session recaps, a vector store for curriculum packs. Deploy on a cloud with GPU-free workloads (all heavy inference is via APIs).
- **Observability.** Per-stage latency tracing on every turn, session recordings (with consent) for quality review, and an eval harness that replays real sessions against prompt changes.

## 6. Trust, safety, and compliance (non-negotiable for kids)

- **COPPA.** The amended rule is in full effect (compliance deadline passed April 22, 2026). Voiceprints and facial templates now count as personal information. Separate parental consent is required for any disclosure not integral to the service, including AI training. Plan: verifiable parental consent for under-13, no student camera by default, no training on student data without separate consent, written data-handling agreements with every vendor (avatar, STT, TTS, LLM), and strict data minimization.
- **FERPA and state student privacy laws** (SOPIPA in California, New York Ed Law 2-d, etc.) once schools are customers. Build a data-processing addendum and student data privacy pledge early.
- **Age gating and content.** Hard safety layer on both input and output: no romantic or personal-relationship roleplay, no off-topic adult content, crisis-language detection with a safe handoff message and parent notification.
- **Transparency.** Students and parents are told clearly the tutor is an AI. EU AI Act Article 50 disclosure rules apply if ever sold in the EU.
- **Parent controls.** Session recaps, time limits, "answers vs. hints" homework policy, transcript access, one-tap data deletion.
- **Academic integrity.** Default to hints and teaching. Instructors and schools can lock to "guide only" mode.

## 7. Unit economics (to verify in Phase 1)

A 30-minute session, rough ranges, all to be measured:

| Component | Est. per 30 min | Note |
|---|---|---|
| Real-time avatar | $1.50 - $15.00 | The dominant cost. Vendor pricing is per-minute or credit based and varies widely. Must benchmark. |
| STT | $0.15 - $0.30 | Streaming, both languages |
| TTS | $0.50 - $2.00 | Depends on vendor and voice tier |
| Tutor brain (Claude Opus 5.5) | $0.30 - $0.80 | With prompt caching; roughly 60 turns |
| Transport + infra | $0.10 - $0.30 | LiveKit minutes, storage, compute |
| **Total** | **$2.50 - $18.00** | Target: under $4 per session by launch |

Levers to hit the target: negotiate avatar volume pricing, render the face only while the tutor is speaking and show a lightweight "listening" loop otherwise, offer a lower-cost "2D animated tutor" tier, cap free-tier minutes, and use cheaper models (Claude Haiku 5.5) for non-teaching tasks like recaps and classification.

## 8. Business model and go-to-market

**Pricing (hypothesis, to test):**
- Family plan: $29-49/month for a set number of call minutes, more for unlimited. Khanmigo at $4 sets a floor for chatbots, but live human tutoring runs $40-80/hour, which is the real comparison.
- College plan: $19-29/month, per student.
- Schools and districts: per-student annual license plus a teacher dashboard. Pilot free with 3-5 districts first.

**Launch sequence:**
1. **Parents of grades 4-9** in the US, English and Spanish. This group pays for tutoring, is reachable on TikTok, Instagram, YouTube, and parenting communities, and the kids are old enough to use a call independently.
2. **Spanish-speaking families** as a dedicated launch, with Spanish-language marketing and partnerships with Latino community organizations and bilingual schools.
3. **College students** through campus ambassadors and course-specific landing pages (Calc I, Chem 101, Stats, Spanish 1).
4. **Schools** after we have retention data and privacy paperwork.

**Growth loops:** shareable 15-second clips of the tutor explaining something cool (with permission, or synthetic demo sessions), a referral plan with free minutes, and a free "first call" that ends with a parent recap.

**Mainstreaming plays (Phase 4):** celebrity or well-known educator tutor personas under license, partnership with a textbook publisher or Khan-style content provider for curriculum, and a kids' device or TV app so the call shows up on the family screen.

## 9. Team and budget to public launch

Minimum team: a founder/product lead, a realtime/backend engineer (WebRTC, LiveKit, Python), a frontend/mobile engineer (board, call UI, apps), an AI/prompt engineer who owns the tutor brain and evals, a learning designer (ideally a former teacher, bilingual), and a part-time privacy counsel. Contract designers and voice talent as needed.

Rough spend to public launch: $600k - $1.2M over 9-12 months (salaries dominate, then avatar and API costs during beta, then legal and app-store compliance). Can be done leaner with founders coding and a smaller beta.

## 9b. Solo build budget (founder + Claude, no hires)

No salaries. What you pay for is tools, APIs, a little legal, and the cost of real calls once testers use it.

| Stage | Length | Est. total | What drives it |
|---|---|---|---|
| Prototype: one tutor, English, one subject, working board | 2-3 months | $500 - $2,500 | Claude plan, avatar and voice dev credits, hosting |
| Private beta: both tutors, 50-100 testers | 3 months | $3,000 - $15,000 | Cost of real tutoring calls, privacy policy and terms |
| Public launch | ongoing | Scales with users | Serving cost per call, offset by subscriptions |

Monthly costs while building:

| Item | Per month |
|---|---|
| Claude plan for building | $20 - $200 |
| Claude API for the tutor brain during testing | $50 - $300 |
| Real-time avatar vendor dev plan | $0 - $500 (most offer trial credits) |
| Speech-to-text and text-to-speech | $0 - $100 (free tiers) |
| LiveKit Cloud | $0 on the free tier during development |
| Hosting and database | $20 - $100 |

One-time costs: company formation $100 - $500, Apple developer $99/yr, Google Play $25, domain about $15.

Solo strategy changes:
- **Launch to ages 13+ first** (high school and college). Under-13 users trigger COPPA verifiable parental consent, which is the most expensive legal piece. Add K-8 once revenue can pay for a privacy lawyer ($5k - $25k). Privacy policy, terms, and state minor-privacy laws still apply to teens.
- **New recommended prototype subject:** high school Algebra 1, then college intro math. Same board demonstrations, fewer legal hurdles.
- **Cap free usage hard.** Beta calls are the one cost that can run away. Limit testers to a set number of minutes per week.
- **What Claude cannot do for you:** create vendor accounts and API keys, pay bills, test on your own phone and Wi-Fi, recruit testers, submit to app stores, and sign legal documents.

## 10. Metrics that matter

- Latency: p50 and p95 turn time, target p95 under 1.5s.
- Engagement: median session length, sessions per week, 4-week retention.
- Learning: pre/post quiz gain per topic, "got it" rate after a demonstration.
- Trust: parent recap open rate, safety incident rate (target zero), refund rate.
- Economics: cost per session, gross margin per subscriber, CAC payback.

## 11. Biggest risks and how we handle them

| Risk | Mitigation |
|---|---|
| Avatar cost makes margins impossible | Benchmark early, negotiate volume, build the 2D fallback tier, render face only while speaking |
| Latency makes the call feel dead | Streaming at every stage, strict per-stage budgets, test on real home Wi-Fi and phones |
| Tutor gives wrong answers | Code-execution verification for math, curriculum packs, an eval set that grows with every real session |
| Kids treat it as an answer machine | Socratic default, parent-controlled homework policy, "guide only" school mode |
| Safety incident with a minor | Dual-layer moderation, crisis handling, no camera by default, recorded sessions for review with consent |
| Vendor lock-in or vendor shutdown | Face-only architecture with a vendor adapter layer so the face can be swapped without touching the brain |
| Spanish quality lags English | Native Spanish persona, Spanish evals from day one, bilingual learning designer on the team |

## 12. Decisions needed from you

1. **First subject and grade band for the prototype.** Recommendation for a solo build: high school Algebra 1, ages 13+, to avoid under-13 COPPA consent at first. Add middle school after launch.
2. **Web first or mobile first?** Recommendation: web first, mobile in Phase 3.
3. **Avatar vendor shortlist to benchmark.** Recommendation: Anam, Tavus, Simli, plus apply for Nuance Labs' beta API.
4. **Tutor personas.** Names, ages, looks, and personalities for the English and Spanish tutors. Licensed real faces (as Nuance Labs does) or fully synthetic?
5. **Business model to start.** Recommendation: direct-to-parent subscription first, schools later.
6. **Budget and team.** Decided: solo build with Claude. See section 9b.

## 13. Immediate next steps (when you say go)

1. Scaffold the repo: LiveKit Agents backend, React web client with call UI and a stub board.
2. Build the Phase 0 prototype: one tutor, English, middle-school math, one avatar vendor, a working `show_steps` demonstration.
3. Write the tutor system prompt and a first eval set of 50 real middle-school math questions.
4. Run the vendor benchmark (latency, Spanish lip-sync, cost) and pick the face provider.
5. Draft the privacy architecture and parental consent flow before any kid uses it.

---

### Sources consulted
- Nuance Labs Emma coverage: [daily.dev](https://daily.dev/posts/nuance-labs-says-ai-avatars-finally-stopped-being-walkie-talkies-yzuobgpep), [bitesizeai](https://www.bitesizeai.com/nuance-labs-emma-nora/), [roborhythms](https://www.roborhythms.com/nuance-labs-emma/), [colombiaone](https://colombiaone.com/2026/12/02/ai-avatar-emma-nuance-labs-viral-glitch/)
- Real-time avatar vendor comparisons: [Medium: live avatar landscape](https://medium.com/@ggarciabernardo/the-live-avatar-landscape-apis-transport-and-subjective-evaluation-of-10-leading-providers-5b5b6e8a54dc), [Synthesia comparison](https://www.synthesia.io/post/synthesia-vs-heygen-vs-tavus-vs-anam), [Anam compare](https://anam.ai/compare), [LemonSlice](https://lemonslice.com/i/best-real-time-avatar), [Docket vendor choice](https://docket.io/blog/heygen-vs-tavus-vs-anam-vs-simli-how-we-chose-dockets-ai-avatar-provider), [Fora Soft](https://forasoft.com/blog/article/interactive-ai-avatar-development)
- Voice pipeline: [LiveKit Agents docs](https://docs.livekit.io/agents/llms.txt), [Speak voice platform](https://www.speak.com/blog/building-speaks-voice-agent-platform), [Soniox + LiveKit](https://soniox.com/blog/run-voice-agents-with-livekit-and-soniox), [Deepgram realtime stack](https://deepgram.com/blog/real-time-voice-ai-stack-agents-architecture-guide), [sub-second voice loop benchmarks](https://dev.to/cloudx/cracking-the-1-second-voice-loop-what-we-learned-after-30-stack-benchmarks-427)
- COPPA: [Federal Register 2025-05904](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule), [K-12 Dive](https://www.k12dive.com/news/new-coppa-rule-effective-date-2025-ftc/746406/), [Davis Polk](https://www.davispolk.com/index%2Ephp/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect), [Foley Hoag](https://foleyhoag.com/news-and-insights/blogs/security-privacy-and-the-law/2026/july/the-amended-children-s-online-privacy-protection-act-%28coppa%29-regulations-what-your-business-needs/)
- Market and competitors: [Best AI tutoring apps 2026](https://dev.to/b1fe7066aefjbingbong/best-ai-tutoring-apps-for-students-2026-3608), [Khanmigo analysis](https://dev.to/max_quimby/khanmigo-was-a-non-event-whats-next-for-ai-tutors-376k), [Taskade best AI tutors](https://www.taskade.com/blog/best-ai-tutors.md), [Outschool on AI tutoring for kids](https://learner.outschool.com/articles/ai-tutoring-for-kids), [Techpresso Khanmigo review](https://academy.techpresso.co/reviews/is-khanmigo-worth-it)
