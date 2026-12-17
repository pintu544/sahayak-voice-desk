# Win research — Twilio Voice AI Hackathon (Track 1)

Researched 8 Dec 2026 IST from official sources. Latest docs override memory.

## Sources
- Devpost hackathon page: https://twilio.devpost.com/
- Official Rules: https://twilio.devpost.com/rules
- Conversation Relay WebSocket messages: https://www.twilio.com/docs/voice/conversationrelay/websocket-messages (updated 2026-11-18)
- `<ConversationRelay>` TwiML reference: https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
- Voice configuration / default voices: https://www.twilio.com/docs/voice/conversationrelay/voice-configuration
- Multilingual agents: https://www.twilio.com/en-us/blog/insights/multilingual-ai-agents
- US Voice pricing (current as of Oct 2026): https://www.twilio.com/en-us/voice/pricing/us
- Form pack (concept draft): `~/workspace/goals/twilio-voice-ai-hackathon-credit-form/files/FORM-PACK.md`

## Verified facts
- Period 1 Dec 2026 9am PT – **25 Jan 2027 5pm PT**; judging 4–16 Feb 2027; winners 19 Feb 2027.
- $30,000 pool. Track 1 (Voice AI Agent) 1st $7,500, 2nd $3,000; six $1,500 honourable mentions.
- Must use Conversation Relay or Agent Connect (recommended), or Media Streams / Elastic SIP.
- Submission: working agent, text description, **public OSS repo with licence visible at top**, **public YouTube demo <3 min** (live call in first 10–15s), **phone number judges can dial** (or outbound trigger). Project must stay available free through judging.
- Conversation Relay is **not on trial accounts**; the $25 promo upgrades the account (done 8 Dec: balance $25, pay-as-you-go, auto-recharge off, no payment method).
- Before using Conversation Relay, account must complete onboarding + agree to Twilio's Predictive/Generative AI/ML Features Addendum (the maintainer step, unverified yet).
- Protocol: TwiML `<Connect><ConversationRelay url="wss://…">`; Twilio sends JSON `setup` / `prompt` (`voicePrompt`, `lang`, `last`) / `dtmf` / `interrupt` / `info` / `error`; app replies `text` tokens (`token`, `last`, optional `lang`), `language`/`config` switches, `end` with `handoffData`. Validate `X-Twilio-Signature`.
- Languages: declare one `<Language>` per language. Automatic detection (`transcriptionLanguage="multi"`, `ttsLanguage="multi"`) requires Deepgram STT + ElevenLabs TTS; detected `lang` is a primary tag (`hi`, `en`). Default voices exist for `en-IN` and `hi-IN` (ElevenLabs, Deepgram `nova-3-general`). Language can switch mid-call via `language` message or per-reply `lang` on text tokens.
- Pricing (US list): local number $1.15/mo, inbound voice $0.0085/min, Conversation Relay $0.07/min → **$0.0785/min all-in Twilio side** (LLM/hosting extra). $25 ≈ number + ~300 inbound minutes.

## Judging criteria → what wins Track 1
1. **Technological Implementation** — real Conversation Relay use, interruptions, latency, non-trivial code, AI model integration. → Working relay handler + interrupt/DTMF handling + optional LLM with deterministic fallback; fast first token.
2. **Design** — natural call, turn-taking, fitting voice, graceful errors. → Short turns, one question at a time, confirm-before-ticket, digit-by-digit ID readback, silence/error recovery, DTMF fallback.
3. **Potential Impact** — real problem, specific audience, demo delivers. → Indian SMBs lose orders/support calls when owner is busy and caller speaks Hindi/Hinglish; agent never misses, always leaves a tracked ticket.
4. **Innovation** — beyond a standard support bot. → **Mid-call Hindi↔English code-switching** is the hook: caller starts English, switches to Hindi, agent follows instantly; Hinglish intent handling; tracking-ID readback in caller's language.
5. **Presentation** — live call end-to-end in video, clear who/why/Twilio. → Script: dial → English request → Hindi switch → ticket ID read back → owner ticket view. Under 3 min, live call first 15s.

## Differentiation angle (locked for Slice 1)
**Sahayak Voice Desk** — a Hindi+English front desk for small businesses. Not a generic chatbot on a phone line: it does one job completely (understand → clarify → route by urgency/team → create tracked ticket → read back ID + next steps in the caller's language), and the language switch is demonstrable in 20 seconds by a US judge (say a Hindi phrase or press 2).

## Risks & mitigations
- **Judge dialling from US** → buy a **US local number** ($1.15/mo), not an India number (regulatory friction, outbound-to-India restrictions). English-first greeting with Hindi option so a US judge is never lost.
- **Hindi STT/TTS quality, Hinglish misclassification** → `multi` detection + explicit DTMF language choice (1 English / 2 Hindi) as deterministic override; roman-Hindi keyword detection in the brain; short, simple Hindi replies; verify on a real call before submission (unverified until then).
- **Latency** → deterministic brain answers in ms; LLM (optional, env-keyed) only assists classification with timeout + fallback, never blocks the turn. Stream text tokens sentence-by-sentence.
- **$25 budget** → ~300 minutes is plenty for dev + judging if calls stay short; auto-recharge stays OFF (hard cap, no surprise charge); add max-turns/session cap; monitor balance before judging window (4–16 Feb) — may need the maintainer top-up decision if depleted.
- **Availability through judging** → deploy target must be always-on wss (Azure preferred per the maintainer's standing preference); `applicationReconnect="true"`; health endpoint.
- **Abuse / prank calls draining balance** → per-session turn cap, ticket rate sanity, no outbound calling in Slice 1.
- **Addendum/onboarding not yet agreed** → the maintainer completes in Console before first real Conversation Relay call.
- **Number purchase compliance (learned 8 Dec)** → Twilio requires an approved compliance profile with Persona biometric/ID verification before buying the US number; owner-only step, pending. Devpost registration is verified.

## Verdict
Winnable angle is language-switching + complete ticket workflow, not feature count. Slice 1 proves the brain + relay protocol locally; the live-call slice (number + deploy) is where design/implementation points are actually earned, so it must happen early enough to test Hindi on a real call.

## WIN implementation references (8 Dec 2026)

- Twilio documents comma-separated hints, provider echo filtering, and partial prompts with `last=false`. Partial prompts let the relay reset its silence timer during caller speech. https://www.twilio.com/docs/voice/twiml/connect/conversationrelay#conversationrelay-attributes
- Conversation Relay uses the first text token's `lang` for the whole reply, so the filler uses the language of the active turn. https://www.twilio.com/docs/voice/conversationrelay/websocket-messages#text-tokens-message
- Chat Completions uses function schemas in `tools` and returns JSON-encoded arguments in `message.tool_calls`. The app validates those arguments before dispatch. https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
