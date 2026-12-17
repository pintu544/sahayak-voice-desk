# SLICE 2 PLAN — Sahayak Voice Desk live call

Researched + planned 8 Dec 2026 IST. **Research/plan only — nothing implemented, deployed, purchased, or credentialed in this pass.** the maintainer approval required before implementing (list at end).

## Where Slice 1 stands
Local MVP complete: Conversation Relay handler, Hindi↔English brain, ticket + readback, simulator, 27/27 tests, QA criticals fixed. Unverified: any real phone call, Hindi STT/TTS quality, addendum state, live signature validation. Twilio: $25 balance, pay-as-you-go, auto-recharge off, Devpost registered; US number purchase blocked on compliance profile (Persona ID verification — the maintainer reported done 8 Dec, purchase retry in progress at plan time).

## ⚠️ Critical finding from code review (fix before first live call)
`src/server.ts` validates the WebSocket upgrade signature against the **https** public URL. Twilio signs the upgrade request over the **wss:// URL exactly as written in TwiML** — validating against https fails, and calls disconnect (error 64102 class). Slice 2 must: build the signed URL as `wss://<host>/relay`, add a regression test with a known-answer signature, and only then enable `TWILIO_AUTH_TOKEN`. (Receipts: Twilio changelog — signature header in WS handshake; field report of exactly this https/wss mismatch breaking calls.)

## Research receipts (current official docs, checked 8 Dec 2026)
- **Addendum**: Conversation Relay will not run until the account accepts the Predictive/Generative AI/ML Features Addendum: Console → Communications → Voice → Settings → Privacy & Security → accept → Save. Console-only, no API. Missing it = call connects, silence, drop.
- **Number wiring**: Phone Numbers → Manage → Active Numbers → number → Voice Configuration → "A Call Comes In" = Webhook, URL `https://<host>/twiml`, HTTP POST → Save. TwiML returns `<Connect><ConversationRelay url="wss://…/relay">`; wss with valid TLS is mandatory.
- **Voices/languages**: `multi` auto-detection requires Deepgram STT + ElevenLabs TTS (already pinned). Default ElevenLabs voices exist for en-IN/hi-IN (already in code). Twilio now recommends ElevenLabs **v4** (append `-v4` to voice ID; ~100ms median inference, 90+ languages) — A/B test against current defaults on a live call. Deepgram **flux** adds turn detection + `eotThreshold`; current `nova-3-general` is the safe baseline, flux is an experiment, not a switch-by-default.
- **Reconnect**: `applicationReconnect="true"` (already set) buffers ≤500 events/10s, ≤3 attempts/drop, ≤5 reconnects/call, new `setup` with `connectionType: reconnect`. Our handler reuses session by callSid — correct shape; verify live.
- **Signature validation**: `X-Twilio-Signature`, HMAC-SHA1 over exact URL + sorted POST params, keyed by Auth Token. Newer option: shared-key HMAC-SHA256 via Webhooks configuration API (preferred for production, rotatable) — future hardening; Slice 2 uses Auth Token (code already supports it, after the wss fix). Twilio recommends SDK validator over hand-rolled — ours is hand-rolled but unit-tested; note as accepted risk or swap to SDK in Slice 2 (adds dependency).
- **Pricing**: US local number $1.15/mo; inbound voice $0.0085/min; Conversation Relay $0.07/min → **$0.0785/min all-in** Twilio-side. Median relay latency <0.5s (Twilio benchmark).
- **Azure App Service**: Linux websockets always enabled; **F1 Free** supports ≤5 WS connections but 60 CPU-min/day, no Always On (cold start after idle), no SLA. **B1 Basic Linux** ~$12–13/mo (East US list), Always On available, 1.75GB RAM. Subscription confirmed read-only: **Azure for Students** (Enabled) — $100/12mo credit model, remaining balance unknown, must check before committing B1.
- **Azure Container Apps**: Consumption, free grant 180k vCPU-s + 360k GiB-s + 2M requests/mo; min-replicas=1 (0.25 vCPU/0.5GiB) idle ≈ $5.91/mo before grant, ~$3–4 after. Needs container image + registry path and request-timeout raised from 240s default for long calls.
- **Submission**: deadline 25 Jan 2027 5pm PT (26 Jan 06:30 IST); judging 4–16 Feb; working agent + description + public OSS repo (licence at top) + public YouTube demo <3min (live call in first 10–15s) + diallable number; project must stay available free through judging. Five criteria: implementation, design, impact, innovation, presentation.

## Options compared — hosting
| Option | Cost Dec→16Feb | Cold start | WS | Verdict |
|---|---|---|---|---|
| App Service F1 Free | $0 | Yes (idle unload) + 60 CPU-min/day quota | ≤5 conns, Linux OK | Dev/live-test only; a judge's first call could cold-start or hit quota |
| **App Service B1 Linux + Always On** | ~$12–13/mo | No | Yes | **Recommended for submission+judging window** |
| Container Apps min=1 | ~$3–6/mo | No | Yes (raise timeout) | Cheaper, but container/registry work + timeout config for a Node app that zip-deploys cleanly |
| Render/Railway free | $0–5 | Sleeps (Render free) | Yes | Rejected: sleep/credit history, Azure is the maintainer's standing preference |

**Recommendation (decisive): phased Azure App Service, Linux, East US** (judges + Twilio media are US-side; deterministic brain is ms-fast, so network RTT is the latency that matters — East US beats Central India for judged calls).
- **Phase A (live test, now): F1 Free.** $0, proves real EN/Hindi/Hinglish calls, voice quality, signature fix. Cold starts acceptable while testing.
- **Phase B (from ~20 Jan through 16 Feb judging): upgrade same app to B1 + Always On** (~1 month, ~$13 from student credits). No cold start, no CPU quota, no URL change → number webhook untouched.
- Zip deploy must include `node_modules` (standing Azure lesson: zip deploy runs no install step). Startup: `node dist/src/server.js`, `PORT=8080`, `PUBLIC_BASE_URL=https://<app>.azurewebsites.net` exact (signature depends on it).

## Cost + balance protection through judging
- Number: $1.15/mo × ~3 renewals (Dec/Jan/Feb) = **$3.45**. Calls: $25 − $3.45 = $21.55 ≈ **274 minutes** at $0.0785/min.
- Budget caps: dev/live-test ≤60 min (~$4.71), demo recording ≤20 min, reserve ≥100 min for judging. Expected total spend ≈ $10–12; buffer stays >$10.
- Protections: auto-recharge stays OFF (hard cap, no payment method = no surprise charge); `MAX_TURNS` 30→consider 20; add per-call duration guard in Slice 2 code; check balance 25 Jan (submission), 3 Feb (pre-judging), 10 Feb (mid-judging). Top-up only on the maintainer's explicit decision if balance < $5 before judging.
- Azure: F1 $0 now; B1 ~$13 one month from student credits (verify remaining credit first — if exhausted, F1 + external keepalive ping is the fallback, accepting cold-start risk).

## Implementation plan (after approval)
1. **Code fixes first (local, tested)**: wss signature URL + regression test; structured logs without caller PII; optional per-call duration cap; evaluate `echoPromptFiltering`. Re-run typecheck/lint/tests + adversarial QA.
2. **the maintainer (Console, ~5 min)**: accept AI/ML Addendum (Voice → Settings → Privacy & Security); confirm compliance profile approved; buy US local voice number $1.15/mo from balance (if not already bought).
3. **Deploy Phase A**: Azure App Service F1 Linux East US, zip with node_modules, app settings `PUBLIC_BASE_URL`, `MAX_TURNS`, `ADMIN_TOKEN` (or leave /tickets disabled), `TWILIO_AUTH_TOKEN` entered by the maintainer directly in Azure app settings (never chat/repo/logs).
4. **Wire number**: Voice webhook → `POST https://<app>.azurewebsites.net/twiml`. Verify TwiML + signature acceptance in Twilio debugger/logs.
5. **Live-call verification** (checklist below), tune voices (default vs `-v4`), hints, greeting; only then consider LLM classifier ON (best authorised key via env, timeout+fallback) and flux STT experiment — one variable at a time, re-test Hindi after each.
6. **Phase B**: ~20 Jan upgrade to B1 + Always On; re-verify call + balance; freeze changes during judging except break-fix.

## Verification checklist (real calls)
- [ ] EN order flow → clarifying Q → confirm → ticket ID read back; ticket visible via /tickets (admin) 
- [ ] Hindi (Devanagari speech) flow end-to-end; agent replies in Hindi, ID read back correctly
- [ ] Hinglish mid-call switch EN→Hindi and Hindi→EN without DTMF; DTMF 2 forces Hindi, 1 forces English
- [ ] Interrupt/barge-in mid-greeting and mid-reply; silence 10s; wrong callback digits → correction path; "no" at confirm → re-ask
- [ ] Human-handoff intent → high-priority ticket; info intents (hours/pricing) answered
- [ ] Cold-start call on F1 (measure seconds to greeting) — evidence for Phase B timing
- [ ] Signature rejection: unsigned POST /twiml and WS upgrade both 403; signed Twilio call succeeds
- [ ] Balance before/after a timed 3-min call matches ~$0.24 expected
- [ ] Reconnect: restart app mid-call, call survives or fails gracefully (document actual behaviour)

## Risks + mitigations
- **Hindi STT quality** (biggest unknown) → test in Phase A within days, not January; DTMF override; short Hindi replies; voice A/B; if `multi` detection lags, consider explicit language-first flow.
- **Addendum/compliance blockers** → the maintainer steps sequenced first; nothing else proceeds without them.
- **Signature wss bug** → fix + test before deploy (above).
- **Cold start / F1 quota during judging** → Phase B B1 Always On before submission deadline.
- **Balance drain (abuse/pranks)** → turn cap, duration cap, auto-recharge off, balance checkpoints.
- **In-memory tickets lost on restart** → acceptable for judging demo (ticket readback is the proof); durable store only if time after live call works.
- **LLM latency/cost** → deterministic default; LLM only as classifier assist with timeout, measured before enabling for judging.
- **Deterministic-only vs "integrates an AI model" criterion** → Conversation Relay STT/TTS is AI, but enabling the LLM classifier (even assist-only) strengthens implementation score; decide after baseline live test.

## Projected score (estimate, not a result)
Mapped to criteria, assuming live Hindi works and demo is clean: Implementation 7.5/10, Design 7, Impact 8, Innovation 8, Presentation 7.5 → **~7.6/10**. Honest odds: honourable mention plausible (~15–20%), cash place (top-2 Track 1) unlikely without exceptional polish (~5–10%); 10 cash winners total, field size unknown. Biggest score levers: flawless Hindi switch on the judged call, demo video first-15-seconds, LLM assist enabled safely.

## Exact decisions the maintainer must approve before implementing
1. **Deploy target/cost**: phased Azure App Service East US — F1 Free now, B1 (~$13/mo, student credits) from ~20 Jan through judging. (Check remaining student credit at approval.)
2. **Addendum agreement**: the maintainer accepts Predictive/Generative AI/ML Features Addendum in Twilio Console himself.
3. **Auth-token handling**: the maintainer enters `TWILIO_AUTH_TOKEN` (and `ADMIN_TOKEN` if used) directly into Azure app settings via secure route — never in chat, repo, or logs; agent never sees/prints it.
4. **Number webhook change**: point the purchased US number's Voice webhook to `POST https://<app>.azurewebsites.net/twiml` (and number purchase itself if not yet completed, $1.15/mo from $25 balance).
5. Optional, can defer: LLM classifier ON for judging (key via env/Doppler secure route) vs deterministic-only.
