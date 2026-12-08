# Sahayak Voice Desk

A Hindi + English voice AI front desk for small businesses, built for the
[Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

Callers speak English, Hindi, or Hinglish — and can switch mid-call. The agent
understands the request, asks clarifying questions, routes it to the right team
by urgency, creates a tracked ticket, and reads back the tracking ID and next
steps in the caller's language. Outside callback number entry, press **1** for
English or **2** for Hindi.

## Judge call script

1. Once this revision is deployed, dial the Twilio number below and say **“Where is order 1001?”**. The agent reads the demo delivery status.
2. Say **“Hi, I want to book a service visit tomorrow morning.”**. The agent offers the 10 AM slot if it is free. If it was already booked, choose one of the times the agent offers.
3. Give a callback number if asked. Once the agent reads back the booking, press **2** to hear the confirmation in Hindi. Say **“हाँ, सही है।”** to book and note the tracking ID. The owner can see the open ticket at `/owner`.
4. Call back from the same phone before marking the ticket done. The agent greets you in Hindi with the spelled tracking ID, team, and status. You can also ask **“What is the status of ticket S V …?”** using the ID you heard.
5. Start speaking while the greeting or a reply plays. The agent acknowledges the interruption in its next reply. Then stay quiet for about **12 seconds** to hear the first reprompt. A second pause brings a short keypad reminder, and a third ends the call.

For the browser version, open the simulator at `/`, enter a test phone number under **Caller number (optional)**, and select **Start new call**. Use the same number when starting the return call. The browser exercises the ticket, language, and memory flows. Use the phone for speech, barge-in, and silence timing.

## Architecture

```mermaid
flowchart LR
    Phone[Phone caller] --> Twilio[Twilio Conversation Relay]
    Twilio -->|Signed webhook| TwiML["POST /twiml"]
    TwiML -->|Welcome greeting and relay configuration| Twilio
    Twilio <-->|"wss /relay · prompts and speech tokens"| Relay[Relay handler]
    Relay <--> Agent[Agent state machine]
    Simulator["POST /simulate"] <--> Agent
    Agent -->|Low confidence or off-script question| LLM[Optional OpenAI-compatible model]
    Agent --> Tools[Order, ticket and slot tools]
    Agent -->|Confirmed writes| Store[JSON tickets and reservations]
    Tools -->|Reads| Store
    Store --> TwiML
    Owner["Owner view and admin API"] <--> Store
```

- **Voice** uses Deepgram multilingual STT and ElevenLabs TTS. Speech hints and two echo filters help keep the agent from hearing itself. The relay handles DTMF, interrupt acknowledgement, reconnects, and silence recovery. It sends a short filler after 700 ms if a reply is still pending and logs turn latency in milliseconds.
- **Agent** shares one state machine across calls and the simulator. It can look up demo orders (`ORD-1001` through `ORD-1004`), check ticket status, and propose a service slot. Service times are in India Standard Time. The optional model has a 3.5-second deadline and can propose tool actions. A ticket and its reservation are saved together after the caller confirms. Built-in flows cover those actions when the model is unavailable.
- **Returning callers** match by the last 10 digits of their caller or callback number. Their greeting shares the tracking ID, team, and status. Caller ID helps find the ticket and provides no identity verification.

## Run locally

Use Node.js 20 or later and Biome on your `PATH` for linting.

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
PORT=8080 npm start
```

Open `http://localhost:8080` for the simulator or `http://localhost:8080/owner` for the owner view. `GET /health` is the health probe.

## Owner view

Set `ADMIN_TOKEN` in the server environment and enter it on `/owner`. The page keeps it in session storage and sends it as a Bearer token. It polls every five seconds and shows the last four digits of caller and callback numbers. **Mark done** closes the ticket and removes it from future welcome-back greetings. Both `GET /tickets` and `PATCH /tickets/:id` require the admin token.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port. Defaults to 8080. |
| `PUBLIC_BASE_URL` | Public HTTPS base used to derive the relay URL and validate signatures. |
| `TWILIO_AUTH_TOKEN` | Enables signature validation for the TwiML webhook and relay WebSocket. |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | Optional credentials, base URL, and model for a Chat Completions endpoint with tool calling. |
| `MAX_TURNS` | Per-call turn cap. Defaults to 30. |
| `ADMIN_TOKEN` | Bearer token for ticket reads and status changes. The API is disabled when unset. |
| `TICKET_STORE_PATH` | JSON file path. Defaults to `$HOME/data/tickets.json`, or `./data/tickets.json` when `HOME` is unset. |

Keep the ticket file in a writable persistent directory outside version control. On Azure App Service F1, use a persistent path under `/home`. The file store is designed for a single app instance, retains up to 10,000 tickets and 10,000 reservations, and has no automated backup. A corrupt file is quarantined before the app starts with an empty store. F1 may cold-start after idle. Orders and service availability are demo data, and any callback described by the agent is represented by a ticket for the owner.

## Deployed (Slice 2 Phase A, 8 Dec 2026)

The deployment below covers Phase A. Use the local simulator to rehearse the new judge script until the updated revision is deployed.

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
`spec/DESIGN.md`, `spec/TASKS.md`, and `spec/WIN-TASKS.md`.

## Licence

MIT — see `LICENSE`.
