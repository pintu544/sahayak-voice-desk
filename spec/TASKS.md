# TASKS — Sahayak Voice Desk

## Slice 1 — Local MVP (this run, delegated start)
- [x] Win research (`spec/research.md`) — done means judging map + risks written from official sources.
- [x] Spec pack (GRILL/SPEC/DESIGN/TASKS) — assumptions documented for the maintainer's review.
- [x] Agent brain: language + intent + clarifying flow + ticket + readback. Done means EN, Hindi, Hinglish flows reach a ticket in tests.
- [x] Conversation Relay handler + TwiML. Done means protocol unit tests pass (setup/prompt/dtmf/interrupt/end, multi-language TwiML).
- [x] Simulator web page + `/simulate`. Done means end-to-end scripted conversation creates a ticket.
- [x] Optional LLM classifier with deterministic fallback. Done means mock-fetch tests pass, no key required.
- [x] Verify: typecheck, lint, tests, simulator run. README with wiring steps.
- [x] Adversarial QA pass (fresh subagent): 6 criticals found and fixed (malformed-frame crash, /tickets PII, wrong-number trap, DTMF cap/language, session eviction/cross-channel, turn-cap tickets) + regression tests. 27/27 tests pass.

## Slice 2 — Live call (plan approved 8 Dec, implementing)
- [x] Fix wss signature validation (Twilio signs wss:// URL, not https) + regression test. 28/28 tests, typecheck + biome clean (1 info).
- [x] Deploy Phase A: Azure App Service **F1 Free** ($0), app https://sahayak-voice-desk.azurewebsites.net — NOTE: East US/US regions policy-blocked on Azure for Students subscription, deployed **Central India** instead (RG/plan `sahayak-voice-desk`/`sahayak-plan`). Verified live: /health 200, simulator 200, POST /twiml returns ConversationRelay `wss://sahayak-voice-desk.azurewebsites.net/relay`, WS upgrade 101. App settings: PUBLIC_BASE_URL, MAX_TURNS=20, ADMIN_TOKEN (generated, Azure-only). TWILIO_AUTH_TOKEN intentionally unset — signature validation off until the maintainer enters it.
- [ ] the maintainer: accept AI/ML Features Addendum (Console → Voice → Settings → Privacy & Security).
- [ ] the maintainer: enter `TWILIO_AUTH_TOKEN` directly into Azure app settings (portal → sahayak-voice-desk → Settings → Environment variables) — never chat/repo/logs. This turns signature validation ON.
- [x] Wire US number +1 934-884-4895 Voice webhook → `POST https://sahayak-voice-desk.azurewebsites.net/twiml` (verified saved 8 Dec 2026).
- [ ] Test real calls EN + Hindi + Hinglish, tune voices/hints; adversarial QA on live call.
- [ ] ~20 Jan: upgrade same app F1 → B1 + Always On through judging (check student credit first).

## Slice 3 — Submission (needs the maintainer)
- [x] Public GitHub repo https://github.com/pintu544/sahayak-voice-desk + MIT licence, README with live URL + number, description/homepage/topics verified.
- [x] Improvement backlog (`spec/IMPROVEMENTS.md`) — the maintainer: improve first, Devpost draft later. Nothing filed.
- [ ] <3 min YouTube demo (live call in first 15s) — pending the maintainer.
- [ ] Pre-submission review with the maintainer, then Devpost filing before 25 Jan 2027 5pm PT.
- [ ] Balance/availability check for judging window 4–16 Feb 2027.

## WIN slices A–E

- [x] A. Add Twilio speech hints and echo filtering, silence recovery, interruption acknowledgement, and latency handling.
- [x] B. Add LLM tool orchestration and deterministic order, tracking ID, and booking paths. Confirm before saving any write.
- [x] C. Store tickets and reservations in a JSON file and add the authenticated owner view and status API.
- [x] D. Match returning callers by phone and share the same English or Hindi greeting across TwiML and the simulator.
- [x] E. Add simulator samples and document the judge script, owner view, configuration, and F1 limits.
- [ ] Configure the live LLM and verify the full flow on a Twilio call from the maintainer's phone.
