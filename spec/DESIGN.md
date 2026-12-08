# DESIGN — Sahayak Voice Desk

## Architecture
Caller → Twilio number → `POST /twiml` returns `<Connect><ConversationRelay>` (Deepgram `multi` STT, ElevenLabs `multi` TTS, `<Language en-IN>` + `<Language hi-IN>`, DTMF on, interruptible, reconnect on) → Twilio opens `wss /relay` → relay handler maps protocol messages to agent turns → agent brain (state machine) → reply text tokens streamed sentence-by-sentence with `lang`. Simulator (`/` + `POST /simulate`) calls the same brain. Tickets in an in-memory store behind an interface.

Components: `src/agent.ts` (brain), `src/language.ts`, `src/intents.ts`, `src/tickets.ts`, `src/llm.ts` (optional classifier), `src/twiml.ts`, `src/relay.ts` (protocol), `src/server.ts` (http+ws), `src/config.ts` (business fixture), `public/index.html` (simulator).

## Data model
Ticket: id (`SV-XXXXXX`), createdAt, intent, team, urgency (normal/high), detail, callbackNumber, language, status (`open`), channel (`voice`|`simulator`).
Session: id, language, stage (greeting→intent→detail→callback→confirm→done / info), intent, detail, callbackNumber, turns, dtmfBuffer.

## API contracts
- `GET /health` → `{ok:true}`
- `POST /simulate {sessionId?, message, lang?}` → `{sessionId, reply, language, stage, ticket?}`
- `POST /twiml` (Twilio webhook) → TwiML XML
- `WS /relay` → Conversation Relay JSON protocol
- `GET /tickets` → `{tickets:[…]}` (local demo; auth required before public deploy)

## Key decisions
- Conversation Relay over Media Streams: Twilio handles STT/TTS/turn-taking/barge-in; we own logic. Rejected Media Streams (raw audio burden) and Agent Connect (less control for Slice 1, revisit later).
- Deterministic-first brain: predictable demo, zero marginal cost, LLM optional. Rejected LLM-only (latency/cost/failure modes on a judged call).
- No framework: node:http + ws only. Rejected Express (unneeded weight).
- US number later for judges; English-first greeting, Hindi one phrase/press away.

## Risks
1. Hindi/Hinglish STT accuracy on real call → DTMF override + short replies; must test live early (Slice 2).
2. `multi` mode provider constraints (Deepgram+ElevenLabs only) → TwiML pinned accordingly; error ends session if wrong, so config is unit-tested.
3. Balance drain during judging → turn cap, auto-recharge off, balance check before 4 Feb.
