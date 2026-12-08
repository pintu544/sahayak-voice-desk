# SPEC — Sahayak Voice Desk

## Problem
Small businesses miss customer calls when the owner is busy, and callers who speak Hindi or Hinglish are poorly served by English-only IVR/chatbots. Every missed or misunderstood call is a lost order or an untracked complaint.

## Users
- Caller: SMB customer speaking English, Hindi, or Hinglish.
- Owner: SMB operator who needs a tracked ticket per call, not a transcript dump.
- Judge: dials the number from the US and must succeed in English, then see the Hindi switch.

## Functional requirements
- FR1 The system SHALL answer via Twilio Conversation Relay (TwiML + WebSocket `setup`/`prompt`/`dtmf`/`interrupt` handling, `text` token replies).
- FR2 The system SHALL detect caller language (English/Hindi, incl. roman Hindi and Twilio `lang`) and reply in that language; DTMF 1/2 SHALL force English/Hindi.
- FR3 The system SHALL classify intent: order status, booking, complaint/service, pricing, callback, hours/location, human handoff, other.
- FR4 The system SHALL ask clarifying questions for missing detail and callback number, one question per turn.
- FR5 The system SHALL summarise and confirm before creating a ticket; "no" SHALL re-ask the detail.
- FR6 The system SHALL create a ticket with tracking ID, team routing, and urgency, then read the ID back character-by-character with next steps.
- FR7 The system SHALL work fully with no LLM key (deterministic); an env-configured LLM MAY assist classification and SHALL fall back on any error/timeout.
- FR8 The system SHALL provide a local simulator running the identical conversation logic without a phone call.
- FR9 Info intents (hours/location/pricing) SHALL be answered from business config, then offer a ticket/callback.

## Non-functional
- Brain turn latency < 200ms deterministic (excl. Twilio STT/TTS).
- No secrets in code/logs; signature validation when auth token configured.
- Session turn cap (default 30) to bound cost/abuse.
- Typecheck + tests green; simulator verified end-to-end.

## Judging map
Implementation→FR1/FR7 · Design→FR4/FR5/FR6 · Impact→FR3/FR6 · Innovation→FR2 · Presentation→FR8 + live-call script.

## Out of scope (Slice 1)
Number purchase, deploy, repo/submission, SMS, payments, outbound calls, tenancy, durable DB, auth'd dashboard.
