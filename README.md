# Sahayak Voice Desk

A Hindi + English voice AI front desk for small businesses, built for the
[Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

Callers speak English, Hindi, or Hinglish — and can switch mid-call. The agent
understands the request, asks clarifying questions, routes it to the right team
by urgency, creates a tracked ticket, and reads back the tracking ID and next
steps in the caller's language. Pressing **1** forces English, **2** forces Hindi.

## How it works

```
Caller → Twilio number → POST /twiml → <Connect><ConversationRelay>
       → Twilio STT (Deepgram, multi-language) → wss /relay (this service)
       → agent brain (deterministic state machine, optional LLM assist)
       → text tokens → Twilio TTS (ElevenLabs, en-IN / hi-IN voices)
```

- **Brain first, LLM optional.** The conversation is a deterministic state
  machine (`src/agent.ts`): language detection (Devanagari / roman Hindi /
  Twilio `lang`), intent classification, clarifying questions, confirmation,
  ticket creation with character-by-character ID readback. If `LLM_API_KEY` is
  set, an OpenAI-compatible model may assist classification with a hard
  timeout; any failure falls back to deterministic logic. No key is required.
- **Conversation Relay protocol** (`src/relay.ts`): handles `setup`, `prompt`
  (final only), `dtmf`, `interrupt`, `info`, `error`; streams sentence tokens
  with per-reply `lang`; sends `end` with ticket handoff data.
- **Simulator** (`/`): the identical brain in a web page, for demos and tests
  without a phone call. Demo business data is illustrative.

## Run locally

```bash
npm install
npm test          # typecheck is separate: npm run typecheck
npm run build
PORT=8080 npm start
# open http://localhost:8080  (simulator)
curl localhost:8080/health
curl -X POST localhost:8080/twiml   # TwiML Twilio would receive
```

## Configuration (env only, never commit secrets)

| Var | Purpose |
| --- | --- |
| `PORT` | Listen port (default 8080) |
| `PUBLIC_BASE_URL` | Public https base, e.g. `https://app.example.com` (derives `wss://…/relay`) |
| `TWILIO_AUTH_TOKEN` | Enables `X-Twilio-Signature` validation on `/twiml` and `/relay` |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | Optional LLM classifier (OpenAI-compatible) |
| `MAX_TURNS` | Per-call turn cap (default 30, cost/abuse bound) |
| `ADMIN_TOKEN` | Bearer token for `GET /tickets`; endpoint disabled when unset |

## Deployed (Slice 2 Phase A, 8 Dec 2026)

**https://sahayak-voice-desk.azurewebsites.net** — Azure App Service F1 Free,
Central India (US regions are policy-blocked on the student subscription;
plan was East US). Simulator at `/`, health at `/health`, TwiML at
`POST /twiml`, relay at `wss://sahayak-voice-desk.azurewebsites.net/relay`.
F1 cold-starts after idle; upgrade to B1 + Always On before judging (~20 Jan).

**Call it: +1 934-884-4895** — US number, Voice webhook wired to
`POST https://sahayak-voice-desk.azurewebsites.net/twiml` (verified saved
8 Dec 2026).

## Wiring a Twilio number (remaining owner steps)

1. In Twilio Console, accept the Predictive/Generative AI/ML Features
   Addendum (Voice → Settings → Privacy & Security). Relay will not run
   without it.
2. Enter `TWILIO_AUTH_TOKEN` directly into Azure app settings (portal →
   sahayak-voice-desk → Settings → Environment variables). Never in chat,
   repo, or logs. Until then signature validation is OFF; once set, both
   `/twiml` (https URL) and `/relay` (wss URL — Twilio signs the wss form)
   are validated.
3. Set the US number's Voice webhook to
   `POST https://sahayak-voice-desk.azurewebsites.net/twiml`.
4. Call it: speak English, then switch to Hindi (or press 2), create a ticket,
   hear the tracking ID read back.

## Spec & research

`spec/research.md` (win research), `spec/GRILL.md`, `spec/SPEC.md`,
`spec/DESIGN.md`, `spec/TASKS.md` (slices; Slice 1 = local MVP).

## Licence

MIT — see `LICENSE`.
