# WIN TASKS — implement today (8 Dec 2026), the maintainer tests live today

Source: `spec/WIN-PLAN.md` slices A–E (F presentation later; no Devpost
draft/file, no outbound call — the maintainer tests himself). Deadline
26 Jan 2027 06:30 IST. Deploy target: existing Azure F1
`sahayak-voice-desk` (Central India) — no B1 yet, no new spend.

## Decisions locked for today
- LLM: FastRouter key 2 (key 1 out of credit) from Doppler `muse/dev`,
  piped to Azure app settings without printing/logging values.
  Deterministic shell stays authoritative: LLM never commits a write.
- Durable store: JSON file on App Service persistent `/home`
  (`TICKET_STORE_PATH`, default under `$HOME/data/`), atomic
  tmp+rename writes. Honest limit: single-instance F1, no backup,
  not multi-instance safe. $0, no new service.
- Returning-caller greeting is customised at `/twiml` time from the
  Twilio `From` parameter (welcomeGreeting), so no double greeting.
- Interrupt acknowledgement is prefixed to the next reply, never
  spoken over the caller.

## Slice A — Call robustness
- [x] TwiML: `echoPromptFiltering="true"`, STT `hints` (business name,
      Hindi/Hinglish keywords, digit/confirm words).
- [x] App-side echo filter: prompt that near-duplicates the agent's
      last reply is ignored.
- [x] Silence timer in relay transport: ~12s reprompt (stage-aware) →
      second reprompt offers DTMF 1/2 → third closes gracefully (`end`).
      Cancelled by prompt/DTMF/interrupt; disposed on socket close.
- [x] Interrupt: flag set; next reply prefixed with brief apology in
      caller language. `utteranceUntilInterrupt` logged length-only.
- [x] Latency guardrails: deterministic fast path unchanged; LLM hard
      timeout ≤3.5s (raised from 1.8s after live FastRouter probes timed out; filler covers the wait); filler token ("One moment please." / Hindi) if a
      turn exceeds ~700ms; per-turn latency logged (ms only, no content).
- Verify: unit tests for TwiML attrs, echo filter, silence sequence
  (injected scheduler), interrupt prefix, filler with delayed mock.

## Slice B — LLM orchestrator with tools, guardrailed
- [x] `src/tools.ts`: seeded business data + allowlisted tools
      `lookup_order`, `check_ticket_status` (read-only, execute
      immediately), `reserve_slot`, `create_ticket`, `escalate_human`
      (write tools only stage intent/detail → existing confirm flow;
      nothing commits without caller "yes").
- [x] LLM path (OpenAI-compatible tool calling) for low-confidence /
      off-script turns; structured, validated output; sanitised reply
      (length cap, no URLs); any error/timeout → deterministic fallback.
- [x] Deterministic tool equivalents where cheap (spoken order ID,
      spoken tracking ID, slot words) so tools work with LLM down.
- [x] Wire FastRouter key 2 + base URL + model into Azure app settings
      (`LLM_API_KEY`/`LLM_BASE_URL`/`LLM_MODEL`) via script that never
      prints values; verify live simulator off-script answer + fallback
      drill locally with mock/bad key.
- Verify: mock-fetch tool-call tests (read executes, write stages to
      confirm, malformed tool call falls back), live `/simulate` probe.

## Slice C — Durable tickets + owner live view
- [x] `FileTicketStore`: load/save JSON (tickets + reservations),
      atomic writes, corrupt-file quarantine, cap; ticket gains
      `callerNumber`, status `open|in_progress|done`.
- [x] `GET /owner`: token entered in page (never in URL), polls
      `GET /tickets` (Bearer ADMIN_TOKEN), masked callback numbers,
      language/urgency/team/status, mark-done via
      `PATCH /tickets/:id` (admin only).
- Verify: create → restart process → ticket still listed (local +
      Azure restart check if safe); unauthenticated /tickets still 401.

## Slice D — Call-back memory
- [x] Lookup latest open ticket by caller number (caller or callback
      number match). `/twiml` welcomeGreeting: "Welcome back…" with
      tracking ID + status, in remembered language. Session language
      preset from last ticket. Privacy: status/team only, no detail.
- [x] Simulator parity: optional caller-number field; greeting shows
      returning-caller message.
- Verify: two simulator sessions same number (EN + Hindi), voice
      `/twiml` with `From` of known caller (signed request locally).

## Slice E — Judge script + simulator parity
- [x] README: judge-call script (EN → Hindi switch → confirm → ID →
      call back → interrupt/silence), architecture note, owner view,
      env vars, honest limits. No Devpost drafting.
- [x] Simulator sample buttons for new flows (order lookup, slot
      reserve, ticket status, Hindi switch).
- Verify: scripted simulator run of every README phrase.

## Risks
1. LLM latency/hallucination on judged call → timeout, allowlist,
   confirm-before-commit, deterministic fallback, filler token.
2. Silence timer talking over a slow caller → 12s gaps, max 2
   reprompts, any input cancels.
3. File store loss on F1 redeploy/restart → `/home` persistence,
   atomic writes; verified by restart test; limit stated honestly.
4. Returning-caller privacy → status only, masked numbers in owner UI,
   admin token never in URL/logs.
5. Secret leakage → values only in Doppler→Azure pipe script memory;
   names/status printed only. TWILIO_AUTH_TOKEN/ADMIN_TOKEN untouched.

## Verification gate before report
`npm run typecheck`, `npm run lint`, `npm test` all green; adversarial
QA pass; deploy zip to Azure F1; live `/health`, signed-path `/twiml`
shape (unsigned must 403 now that auth token is set), simulator EN +
Hindi + returning-caller flows; push to
`pintu544/sahayak-voice-desk` with the maintainer's git identity.

## Done 8 Dec 2026 (live-verified)
- 53/53 tests, typecheck clean, biome 1 pre-existing info.
- LLM: FastRouter key 2 + gemini-2.5-flash in Azure app settings
  (Doppler model id was invalid; live A/B picked flash). Off-script
  answer verified live on Azure simulator.
- Deployed prebuilt zip (SCM build is off on this app — include
  dist/ + node_modules/ in deploy zip). /health 200, /owner 200,
  unsigned /twiml 403, /tickets unauth 401.
- Durability proven: ticket SV-MN7K46 (simulator probe) survived an
  Azure app restart; returning-caller Hindi greeting still served.
- Remaining: the maintainer's live phone call (EN/Hindi/Hinglish, interrupt,
  silence) — STT/TTS quality still unverified until then.
