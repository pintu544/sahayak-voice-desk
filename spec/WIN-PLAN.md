# WIN PLAN — Sahayak Voice Desk (Twilio Voice AI Hackathon, Track 1)

Researched 8 Dec 2026 IST. Research only — no code changed in this pass.
Deadline **25 Jan 2027 5pm PT (26 Jan 06:30 IST)**; judging 4–16 Feb 2027;
winners 19 Feb. Prizes: Track 1 1st $7,500, 2nd $3,000; six $1,500
honourable mentions across tracks. Field already ~1,200–2,100 registrants
(Devpost participant counts seen 8 Dec) for 10 cash prizes — this is a
large-field, top-1% game. Honourable mention is a real result; 1st needs
the full plan below executed, not one more feature.

## Sources (checked 8 Dec 2026)
- Official Devpost page + criteria: https://twilio.devpost.com/
- Conversation Relay best practices (updated 2026-11-05):
  https://www.twilio.com/docs/voice/conversationrelay/best-practices
- Dynamic mid-call configuration:
  https://www.twilio.com/docs/voice/conversationrelay/dynamic-configuration
- Relay GA changelog (reconnect, echo filtering, ElevenLabs v4):
  https://www.twilio.com/en-us/changelog/conversation-relay--dynamic-configuration--application-reconnect
- Agent Connect overview:
  https://www.twilio.com/docs/conversations/agent-connect/overview
- Local: spec/research.md, IMPROVEMENTS.md, SLICE2-PLAN.md, src/*

## What the judges actually score (official wording, condensed)
1. **Technological Implementation** — Relay/Agent Connect/Media Streams use;
   real-time speech, **interruptions, latency**; non-trivial working code;
   **integrates an AI model** to power voice interactions.
2. **Design** — call feels natural; complete/coherent voice experience;
   turn-taking, fitting voice, graceful errors; not a proof of concept.
3. **Potential Impact** — real problem, specific audience, demo delivers.
4. **Innovation** — beyond a standard support bot / chatbot on a phone line.
5. **Presentation** — live call end-to-end in video; who/why/Twilio clear.
Judges are mostly Twilio developer evangelists + Voice product leadership:
they will dial the number, interrupt it, go silent, switch language, and
read the repo. The hackathon tagline is the rubric in disguise:
**"Make a voice agent people want to call back."**

## Current honest score (estimate, if judged today)
| Criterion | Score /10 | Evidence |
|---|---|---|
| Implementation | 6.0 | Real Relay handler, wss signature validation, DTMF/interrupt/reconnect, 28/28 tests, deployed. BUT: LLM assist exists in code and is **off** — criterion explicitly asks for AI-model integration; deterministic keyword brain reads as IVR-with-better-manners to a Twilio judge. No live call has ever completed. |
| Design | 5.5 | Short turns, confirm-before-ticket, ID readback, DTMF override — good bones. Unproven voice quality/latency; no silence timer (Relay sends no prompt for a silent caller — documented trap we have not handled); interrupt event is logged, not acknowledged; no echo filtering, no STT hints. |
| Impact | 6.5 | Real audience (Hindi/Hinglish SMB callers), complete ticket workflow. But business is a fixture ("Sharma General Store"), tickets are in-memory and vanish on restart, owner never sees anything. "Does real work" is asserted, not shown. |
| Innovation | 7.0 | Mid-call Hindi↔English code-switching is a genuine, 20-second-demonstrable hook most of the field won't have. Alone it is one trick; a support-ticket flow around it is exactly what "beyond a standard support bot" warns against. |
| Presentation | 4.0 | Public repo + MIT + simulator exist. No demo video, no architecture write-up, no judge script. Video is a scored criterion, currently zero-ish. |
| **Average** | **~5.8** | Honourable-mention *potential*, not yet an honourable-mention entry. Prior 7.6 estimate assumed live Hindi works + clean demo — neither exists yet. |

## Winner profile (what 1st place likely looks like)
- An **LLM orchestrator with tools** that completes a real transaction on
  the call (books, looks up, dispatches, pays, escalates) against visible
  state — not a scripted flow. Streaming first token, barge-in handled,
  silence recovered, errors graceful.
- One memorable, specific audience + one demonstrable superpower in the
  first 15 seconds of video.
- Judge dials, tries to break it (interrupt, silence, off-script question,
  language switch), and it stays coherent.
- Repo reads like a product: architecture diagram/write-up, tests, README
  with judge script, licence at top.
- Rock-solid through judging: always-on hosting, balance headroom, no
  cold start, no dead number.
Competitor pattern already visible in gallery (e.g. Signal 47): live
cockpit/inspector pages for judges, DTMF as gameplay, handoff TwiML,
multiple endings — presentation + interactivity polish is the field's
baseline, not its ceiling. Healthcare/dispatch/booking agents with
LangGraph-style orchestration dominate Track-1-style entries.

## Gap analysis (ranked by score impact)
1. **No completed live call.** Everything is unverified where it counts.
   One bad judged call zeroes Design + Implementation regardless of code.
2. **AI model not actually integrated in the live path.** Direct criterion
   miss; deterministic-only caps Implementation ~6 and Innovation ~7.
3. **No visible completed work.** In-memory ticket + no owner view =
   Impact claim without proof; demo has no payoff shot.
4. **No memory / no reason to call back.** Tagline is literally call-back;
   a returning caller recognised by number, told their ticket status in
   their language, is the differentiator that turns hook into product.
5. **Naturalness gaps judges will probe:** silence, barge-in ack, echo
   self-interruption, STT errors on names/numbers (no hints), latency.
6. **Presentation assets absent:** video, architecture write-up, judge
   script in README/Devpost.
7. **Judging-window fragility:** F1 cold start + 60 CPU-min/day, balance
   unknown after dev calls, Central India region latency to US judges.

## Improvement slices (in order)
Costs: Twilio $0.0785/min inbound all-in; number $1.15/mo; $25 credit
≈274 call-min after renewals. Azure F1 $0, B1 ~$13/mo student credits.

### Slice A — Prove the call (P0, do first, days not weeks)
- Change: live EN/Hindi/Hinglish calls (outbound-to-the maintainer trigger avoids
  his ISD balance problem); tune from evidence: `echoPromptFiltering=true`,
  STT `hints` (business name, Hindi keywords, digit words), ElevenLabs
  `-v4` voice A/B, silence timer in relay handler (reprompt once → DTMF
  offer → graceful close), interrupt acknowledgement ("Sorry, go ahead"
  / Hindi equivalent) using `utteranceUntilInterrupt`.
- Moves: Implementation, Design (the two criteria a bad call destroys).
- Effort M. Risk: Hindi STT quality — mitigated by hints/DTMF/short replies.
- Verify: scripted call matrix (EN, Hindi, switch both ways, interrupt,
  10s silence, wrong digits, "no" at confirm); log latency per turn.
- Cost: ≤30 dev minutes ≈ $2.36 of credit. Projected avg → **6.6**.

### Slice B — LLM orchestrator with tools, guardrailed (the winner slice)
- Change: LLM (best authorised key) becomes primary understander with
  **tool calls** — `lookup_order`, `check_ticket_status`,
  `reserve_slot`, `create_ticket`, `escalate_human` — against seeded
  business data; deterministic state machine remains the safety shell
  (confirm-before-commit, callback capture, turn cap, fallback on
  timeout/error). Stream tokens to Relay as they arrive (official best
  practice); filler phrase if first token >800ms.
- Moves: Implementation (+AI integration, latency), Innovation, Design.
- Effort L (1–2 days + tuning). Risk: LLM cost/latency/hallucinated
  commitments — allowlisted tools, no commit without caller confirm,
  hard timeout, deterministic fallback proven by tests + live A/B.
- Verify: off-script questions answered; tool actions visible in owner
  view; fallback drill with key removed mid-test.
- Cost: LLM cents/call on existing keys; Twilio unchanged.
  Projected avg → **7.5**.

### Slice C — Proof of work: durable tickets + owner live view
- Change: persist tickets (App Service file/SQLite or Azure Table —
  smallest durable option), owner page (ADMIN_TOKEN) listing tickets
  live with transcript summary, language, urgency; judge-safe read-only
  demo view link for video/Devpost.
- Moves: Impact, Presentation (payoff shot), Implementation.
- Effort M. Risk: PII exposure — token-gated, masked callback numbers
  in demo view. Verify: call → ticket appears on page within seconds,
  survives app restart. Cost $0. Projected avg → **7.9**.

### Slice D — Call-back memory (the tagline slice)
- Change: recognise returning caller by number; greet by context
  ("Welcome back — your ticket SV-… is with the service team"), status
  lookup by spoken ID, language preference remembered. This is the
  "want to call back" story and deepens the Hindi hook: it remembers
  *your* language.
- Moves: Innovation, Impact, Design. Effort M (needs Slice C store).
- Risk: wrong-caller privacy — status only, no detail readback without ID.
- Verify: second call from same number, EN and Hindi. Cost $0.
  Projected avg → **8.2**.

### Slice E — Judging-proof reliability
- Change: B1 + Always On from ~20 Jan; balance checks 25 Jan/3 Feb/10 Feb
  (≥100 min reserve, auto-recharge stays off); health monitor + alert;
  freeze changes in judging window except break-fix; README judge script
  + architecture write-up (optional submission item — do it, evangelist
  judges read it).
- Moves: protects all criteria. Effort S. Cost ~$13 Azure credits.
  Projected avg → **8.3** (mostly downside removed).

### Slice F — Presentation (last, after A–D are real)
- Demo video per structure below; Devpost description led by the
  code-switch + call-back memory; screenshots of owner view.
- Moves: Presentation 4→8. Effort M. Projected avg → **8.5**.

## Demo video winning structure (<3 min, live call first 15s)
- 0:00–0:15 Dial on camera; agent answers; caller English order request.
- 0:15–0:40 Mid-sentence switch to Hindi; agent follows instantly,
  confirms in Hindi. (The hook, before any explanation.)
- 0:40–1:20 Complete the work: slot reserved / ticket created, ID read
  back digit-by-digit in Hindi; cut to owner view, ticket appears live.
- 1:20–1:50 Call back from same number: recognised, greeted in Hindi,
  ticket status given. ("People want to call back.")
- 1:50–2:30 Barge-in + silence recovery in one beat; architecture
  diagram 10s; who it's for (Indian SMBs, Hindi/Hinglish callers).
- 2:30–2:50 Number on screen, repo link, close. No setup, no dead air.

## Judge-call script (put in README + Devpost)
Say exactly:
1. "Hi, I want to book a service visit tomorrow morning."
2. Then switch: "Aur haan, mera order bhi check kar dijiye." (agent
   should continue in Hindi) — or press 2 for Hindi, 1 for English.
3. Give any 10-digit callback number; say "yes" to confirm; note the
   tracking ID read back.
4. Call again from the same phone: agent recognises you and gives
   ticket status. Interrupt it mid-sentence; go silent 10 seconds —
   it recovers both times.

## Failure-proofing for judging (4–16 Feb)
- B1 Always On before deadline; no deploys during judging.
- Balance ≥$8 (≈100 min) on 3 Feb; auto-recharge OFF (hard cap).
- Silence/interrupt/echo handling tested; DTMF path always works even
  if STT fails; English-first greeting so no judge is ever lost.
- Fallback: if LLM key dies, deterministic brain still completes ticket.
- Monitor /health daily in window; number + webhook unchanged after freeze.

## What NOT to build
- SMS/WhatsApp follow-up (A2P/Meta fees + verification eat budget/time;
  owner view proves completion cheaper).
- More languages (Marathi etc.) — dilutes the Hindi-switch hook.
- Agent Connect migration — recommended by Twilio, but re-platforming
  risks the working Relay path; mention as roadmap instead. (Revisit
  only if Slice B finishes early with weeks spare.)
- Payments, multi-tenancy, outbound campaigns, fancy simulator —
  none move a criterion for a dialling judge.
- Media Streams rewrite — raw-audio burden, no score gain over Relay.

## Projected scores & win chances (estimates, not results)
| Stage | Avg /10 | Honourable mention | Track 1 top-2 |
|---|---|---|---|
| Today | ~5.8 | ~5% | ~1% |
| After A (live proof) | ~6.6 | ~15% | ~3% |
| After B (LLM+tools) | ~7.5 | ~30% | ~8% |
| After C+D (proof+memory) | ~8.2 | ~45% | ~15% |
| After E+F (reliable+presented) | ~8.5 | ~50–55% | ~18–22% |
Field size and rival quality are unknowns; percentages are planning
estimates to rank effort, not predictions. The jump that matters is
A→B: verified call + real AI doing real work.

## Recommended sequence (decisive)
1. **9–13 Dec:** Slice A live-call proof + tuning. Nothing else until a
   Hindi call completes a ticket.
2. **15–22 Dec:** Slice B LLM orchestrator + tools, guardrailed.
3. **27 Dec–6 Jan:** Slice C durable tickets + owner view; Slice D
   call-back memory.
4. **8–15 Jan:** Hardening: adversarial call matrix, latency pass,
   README judge script + architecture write-up.
5. **~20 Jan:** B1 Always On; balance check; freeze feature work.
6. **21–24 Jan:** Demo video (structure above), pre-submission review
   with the maintainer, file by 24 Jan — never deadline day.
7. **4–16 Feb:** Monitor only. No changes.
