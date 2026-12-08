# Devpost submission pack — DRAFT (not filed)

> Status: draft prepared 8 Dec 2026. **Demo video pending. Final filing
> pending Pintu's pre-submission review** (projected score vs qualification
> bar + materials clarity check) before submitting. Deadline:
> 25 Jan 2027 5pm PT / 26 Jan 2027 06:30 IST. Track 1: The Voice AI Agent.

## Fields

- **Title:** Sahayak Voice Desk
- **Tagline:** A Hindi + English voice front desk that switches language mid-call and turns every call into a tracked ticket.
- **Live app / simulator:** https://sahayak-voice-desk.azurewebsites.net
- **Call the agent:** +1 934-884-4895
- **Code:** https://github.com/pintu544/sahayak-voice-desk (MIT)
- **Video:** PENDING (<3 min, live call in first 15 seconds — script below)

## Description (what it does)

Small businesses in India lose customers because the person who answers the
phone is busy, absent, or doesn't speak the caller's language. Sahayak Voice
Desk answers every call in English, Hindi, or Hinglish — and follows the
caller when they switch mid-sentence, the way real callers do.

The agent identifies why they're calling (order, booking, complaint, pricing,
callback, hours, or "talk to a human"), asks the clarifying question a good
receptionist would ask, captures a callback number by voice or keypad,
confirms before committing, routes by urgency, creates a tracked ticket, and
reads back the tracking ID character by character in the caller's own
language. Pressing 1 forces English, 2 forces Hindi, at any point.

Try it: call +1 934-884-4895, start in English, then switch to Hindi
mid-call — the agent switches with you and still completes the ticket. No
phone handy? The web simulator at the live URL runs the identical brain.

## How we built it

- Twilio Conversation Relay over a WebSocket: Deepgram multi-language STT
  and ElevenLabs en-IN / hi-IN TTS pinned in TwiML, so one call can carry
  both languages.
- A deterministic conversation state machine (TypeScript, no framework,
  `ws` only) for language detection (Devanagari / roman Hindi / Twilio
  language hints), intent classification, clarifying questions,
  confirmation, correction paths, and ticket creation — so behaviour is
  testable and predictable on a live call. An optional OpenAI-compatible
  LLM may assist classification with a hard timeout and allowlisted output;
  any failure falls back to the deterministic path. No key is required.
- Twilio signature validation on both the TwiML webhook (https URL) and the
  relay upgrade (wss URL — Twilio signs the wss form; getting this wrong
  disconnects live calls, and we have a regression test proving it).
- Deployed on Azure App Service; the same brain powers a browser simulator
  for demos and automated tests. 28/28 tests pass, including adversarial
  QA regressions (malformed frames, wrong-number correction, DTMF caps,
  session isolation).

## Challenges

- Hindi/Hinglish is not a translation problem, it's a switching problem:
  callers mix scripts and languages in one sentence. Language had to be
  detected per turn from three signals, and every reply — including the
  tracking-ID readback — had to follow the caller's current language.
- Conversation Relay signature validation signs the `wss://` URL, not the
  `https://` one; validating the wrong form silently breaks live calls.
- Keeping the agent honest: confirm before creating a ticket, let callers
  correct a wrong callback number, never invent a ticket at the turn cap.

## Accomplishments

- Mid-call Hindi↔English code-switching with a complete ticket workflow,
  demonstrable in under a minute on a real phone call.
- Deterministic, fully tested core (28/28) with optional LLM assist —
  predictable where it matters, flexible where it helps.
- Live number, live deployment, public MIT-licensed code.

## What's next

- Real-call tuning of Hindi STT/TTS voices and hints with live callers.
- WhatsApp/SMS follow-up with the tracking ID after the call.
- Per-business configuration (hours, services, routing) without code changes.
- Always-on hosting through the judging window.

## Built with

twilio, conversation-relay, typescript, node.js, websockets, deepgram,
elevenlabs, azure

## Demo video script (<3 min, live call first)

- **0:00–0:15** — On camera, one line: "This is Sahayak — call it, switch
  language mid-call, it still gets your ticket done." Dial +1 934-884-4895
  on speaker. Agent greets.
- **0:15–0:50** — Live call in English: place an order/booking, answer the
  clarifying question, give callback number.
- **0:50–1:20** — Switch to Hindi mid-call ("aur haan, kal subah chahiye").
  Agent replies in Hindi, confirms, creates ticket, reads tracking ID back
  in Hindi.
- **1:20–1:50** — Show the ticket (simulator/admin view) + architecture
  diagram: Relay → brain → ticket. Mention deterministic core + optional LLM.
- **1:50–2:20** — Simulator quick pass (Hinglish sample) for anyone without
  a phone; tests 28/28 on screen.
- **2:20–2:45** — Close: who it's for, number + live URL + repo on screen.

## Pre-submission checklist (Pintu review gate)

- [ ] AI/ML Features Addendum accepted; auth token in Azure; live EN/Hindi/
      Hinglish calls verified end-to-end.
- [ ] Demo video recorded/uploaded (<3 min, live call in first 15s), link tested incognito.
- [ ] Projected score vs qualification bar reviewed with Pintu.
- [ ] Balance check for judging window 4–16 Feb 2027; B1 Always On upgrade ~20 Jan.
- [ ] File on Devpost before 25 Jan 2027 5pm PT.
