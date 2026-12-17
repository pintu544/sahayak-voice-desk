# GRILL — Sahayak Voice Desk (Slice 1)

The maintainer delegated the start while offline (8 Dec 2026). Assumptions below are locked for Slice 1 only; the maintainer can redirect at review. Approval gate is deferred by his delegation, not waived for later slices (number purchase, deploy, repo, submission all wait for him).

1. **What is the one demo that proves it works?** A caller (simulator now, phone later) states a request in English or Hindi, answers one clarifying question, confirms a summary, and hears a tracking ID read back digit-by-digit with next steps. A ticket exists afterwards.
2. **Who is it for?** Small Indian businesses whose customers code-switch Hindi/English; judges dial from the US, so English-first with instant Hindi switch.
3. **Stack?** Node 24 + TypeScript, no web framework (node:http), `ws` for Conversation Relay. Lean disk, fast cold start, Azure-deployable later.
4. **LLM or deterministic?** Deterministic state machine is the default and the fallback. Optional OpenAI-compatible LLM via env (`LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`) may assist intent/slot extraction with a hard timeout; any failure falls back silently. No key is hardcoded, printed, or required.
5. **Data/persistence?** In-memory ticket store for Slice 1 with a clean store interface; durable DB is a later slice decision. No caller data leaves the process.
6. **Language strategy?** Detect Devanagari, roman Hindi (Hinglish keywords), and Twilio's `lang` tag; reply in caller's language (Devanagari Hindi / Indian English). DTMF 1/2 forces English/Hindi.
7. **Failure modes?** Unknown intent → offer categories; missing callback number → ask (speech digits EN/HI or DTMF); "no" at confirmation → re-ask detail; human request → high-priority ticket + handoff; silence/error/interrupt events never crash the session.
8. **Ports/infra?** `PORT` env, default 8080. Endpoints: `/` simulator, `/simulate`, `/twiml`, `/relay` (wss in prod), `/health`, `/tickets` (local demo only; needs auth before any public deploy).
9. **Security?** Twilio signature validation enforced when `TWILIO_AUTH_TOKEN` is set; secrets only from env; no PCI/personal data in logs beyond ticket fields the caller gave.
10. **Explicitly deferred?** Number purchase, deploy, GitHub repo, Devpost filing, demo video, SMS/WhatsApp follow-up, payments, outbound calls, multi-business tenancy, durable DB, owner dashboard beyond ticket list.
