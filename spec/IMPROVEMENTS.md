# Improvements backlog — Sahayak Voice Desk

Prioritised 8 Dec 2026. We have time before the 25 Jan 2027 deadline —
improve first, draft the submission later. Mapped to judging criteria:
Technological Implementation, Design, Potential Impact, Innovation,
Presentation. Effort: S (<2h), M (half day), L (1–2 days).

## P0 — must do before anything is judged

| # | Improvement | Criteria | Effort | Impact | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | Live-call verification EN + Hindi + Hinglish end-to-end (addendum + auth token first) | Implementation, Design | S | Critical | Everything else is unverified until a real call completes a ticket. Record latency, STT errors, voice quality. |
| 2 | Hindi STT/TTS tuning from live-call evidence: hints, voice choice, reply length, roman-Hindi coverage | Design, Innovation | M | High | The hook only scores if the switch feels instant and natural. Fix what the real call shows, not guesses. |
| 3 | Always-on hosting before judging (F1 → B1 + Always On ~20 Jan, check student credit) | Implementation, Presentation | S | High | F1 cold start = judge hears silence/dead air. No URL/webhook change. |
| 4 | Balance guardrails: check 25 Jan / 3 Feb / 10 Feb, ≤60 min dev calls, ≥100 min judging reserve, auto-recharge stays off | Implementation | S | High | $25 ≈ 274 call-minutes after number renewals. A dead balance during judging scores zero. |

## P1 — score movers

| # | Improvement | Criteria | Effort | Impact | Notes |
| --- | --- | --- | --- | --- | --- |
| 5 | LLM assist ON safely: best authorised key, hard timeout, allowlisted output, deterministic fallback proven by tests + live A/B | Implementation, Innovation | M | High | Judges reward real AI integration; fallback keeps the call unbreakable. Decide only after live-call baseline. |
| 6 | Latency pass: first-token timing, sentence streaming, Azure region/cold-start measurement | Implementation, Design | M | Medium | Deterministic brain is ms-fast; measure Relay round-trip on real calls before optimising blind. |
| 7 | Interrupt/barge-in polish: caller talks over agent → stop, acknowledge, continue | Design | M | Medium | Natural turn-taking is an explicit design signal. Test on live call. |
| 8 | Silence / no-input recovery: reprompt once, offer DTMF, graceful close | Design | S | Medium | Judges pause, mis-speak, go quiet. Never dead-end a call. |
| 9 | Owner ticket view: simple protected page listing tickets created from calls | Impact, Presentation | M | Medium | Proves the workflow completes beyond the call; great demo shot. ADMIN_TOKEN already exists. |
| 10 | Per-business config (name, hours, services, routing) via env/JSON, no code change | Impact | M | Medium | Turns a demo into a product story for SMBs. |

## P2 — nice to have

| # | Improvement | Criteria | Effort | Impact | Notes |
| --- | --- | --- | --- | --- | --- |
| 11 | SMS/WhatsApp follow-up with tracking ID after call | Impact, Innovation | L | Medium | SMS needs A2P 10DLC registration + fees; WhatsApp needs Meta business verification. Only if budget/approval allow. |
| 12 | Call summary + transcript stored per ticket | Impact | M | Low | Useful, not judge-visible unless shown in owner view. |
| 13 | More intents/languages (e.g. Marathi) | Innovation | L | Low | Dilutes the Hindi-switch hook; only after P0/P1 are flawless. |
| 14 | Simulator polish for demo path (guided Hinglish sample, ticket card) | Presentation | S | Low | Helps judges who won't dial. Keep minimal. |

## Demo path (prepare late, after P0/P1)

- <3 min video, live call in first 15s: dial → English request → Hindi
  switch mid-call → ticket ID read back in Hindi → owner ticket view.
- Rehearse the exact phrases that STT handles best; keep a fallback take.
- Submission draft + pre-submission review with the maintainer only after live-call
  quality is proven — not before.
