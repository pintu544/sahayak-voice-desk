import { createHmac, timingSafeEqual } from "node:crypto";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Default ElevenLabs voices from Twilio's Conversation Relay voice docs
// (checked 8 Dec 2026). Override via env if Twilio rotates defaults.
export const DEFAULT_VOICES = {
  "en-IN": "mCQMfsqGDT6IDkEKR20a",
  "hi-IN": "IvLWq57RKibBrqZGpQrC",
} as const;

export interface TwimlOptions {
  websocketUrl: string; // wss://…/relay
  businessName?: string;
  welcomeGreeting?: string;
  welcomeLanguage?: "hi-IN";
  voices?: Partial<Record<"en-IN" | "hi-IN", string>>;
}

/**
 * TwiML connecting the call to Conversation Relay.
 * `multi` STT/TTS (automatic language detection) requires Deepgram +
 * ElevenLabs per current Twilio docs — pinned here, unit-tested.
 */
export function buildTwiml(opts: TwimlOptions): string {
  const name = opts.businessName ?? "Sharma General Store";
  const enVoice = opts.voices?.["en-IN"] ?? DEFAULT_VOICES["en-IN"];
  const hiVoice = opts.voices?.["hi-IN"] ?? DEFAULT_VOICES["hi-IN"];
  const greeting =
    opts.welcomeGreeting ??
    `Namaste, welcome to ${name}. I can help in English or Hindi. ` +
      "Press 1 for English, 2 for Hindi, or just tell me how I can help.";
  const hints = [
    name,
    "Sahayak",
    "tracking ID",
    "order",
    "booking",
    "complaint",
    "callback",
    "namaste",
    "dhanyavaad",
    "haan",
    "nahi",
    "kal subah",
    "yes",
    "no",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "zero",
    "नमस्ते",
    "धन्यवाद",
    "हाँ",
    "नहीं",
    "कल सुबह",
    "ऑर्डर",
    "बुकिंग",
    "शिकायत",
    "कॉल बैक",
    "ट्रैकिंग आईडी",
  ].join(",");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    "<Connect>",
    `<ConversationRelay url="${esc(opts.websocketUrl)}"` +
      ` welcomeGreeting="${esc(greeting)}"` +
      ' welcomeGreetingInterruptible="any"' +
      ' transcriptionLanguage="multi" transcriptionProvider="Deepgram"' +
      ' speechModel="nova-3-general"' +
      ` ttsLanguage="${opts.welcomeLanguage ?? "multi"}" ttsProvider="ElevenLabs"` +
      ' dtmfDetection="true" interruptible="any" partialPrompts="true"' +
      ` echoPromptFiltering="true" hints="${esc(hints)}"` +
      ' turnDetection="true" applicationReconnect="true">',
    `<Language code="en-IN" ttsProvider="ElevenLabs" voice="${esc(enVoice)}" transcriptionProvider="Deepgram" speechModel="nova-3-general"/>`,
    `<Language code="hi-IN" ttsProvider="ElevenLabs" voice="${esc(hiVoice)}" transcriptionProvider="Deepgram" speechModel="nova-3-general"/>`,
    "</ConversationRelay>",
    "</Connect>",
    "</Response>",
  ].join("\n");
}

/**
 * URL Twilio signs on the Conversation Relay WebSocket upgrade: the
 * wss:// URL exactly as written in TwiML, NOT the https public base.
 * Validating against https disconnects live calls (Slice 2 critical fix).
 */
export function signedRelayUrl(publicBaseUrl: string, pathAndSearch: string): string {
  return `${publicBaseUrl.replace(/^http/, "ws")}${pathAndSearch}`;
}

/**
 * Twilio request signature validation (HMAC-SHA1, base64) over
 * url + sorted POST params. For WebSocket upgrades params is {}.
 */
export function validateTwilioSignature(
  url: string,
  params: Record<string, string>,
  signature: string | undefined,
  authToken: string,
): boolean {
  if (!signature) return false;
  let data = url;
  for (const key of Object.keys(params).sort()) data += key + params[key];
  const expected = createHmac("sha1", authToken).update(data).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
