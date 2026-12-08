export type Intent =
  | "order_status"
  | "booking"
  | "complaint"
  | "pricing"
  | "callback"
  | "hours_location"
  | "human_handoff"
  | "other";

export const INTENT_TEAM: Record<Intent, string> = {
  order_status: "orders",
  booking: "bookings",
  complaint: "support",
  pricing: "sales",
  callback: "front-desk",
  hours_location: "front-desk",
  human_handoff: "owner",
  other: "front-desk",
};

const KEYWORDS: Record<Exclude<Intent, "other">, string[]> = {
  human_handoff: [
    "human",
    "real person",
    "agent se baat",
    "insaan",
    "manager",
    "owner se",
    "malik",
    "representative",
    "talk to someone",
    "किसी इंसान",
    "मालिक",
    "मैनेजर",
  ],
  order_status: [
    "order",
    "delivery",
    "delivered",
    "parcel",
    "package",
    "tracking",
    "shipped",
    "dispatch",
    "ऑर्डर",
    "डिलीवरी",
    "पार्सल",
  ],
  booking: [
    "book",
    "booking",
    "appointment",
    "reserve",
    "reservation",
    "slot",
    "table",
    "बुकिंग",
    "अपॉइंटमेंट",
    "आरक्षण",
  ],
  complaint: [
    "complaint",
    "complain",
    "broken",
    "not working",
    "damaged",
    "wrong",
    "refund",
    "problem",
    "issue",
    "kharab",
    "samasya",
    "shikayat",
    "शिकायत",
    "खराब",
    "समस्या",
    "रिफंड",
    "काम नहीं",
  ],
  pricing: [
    "price",
    "pricing",
    "cost",
    "rate",
    "charge",
    "fees",
    "how much",
    "kitna",
    "daam",
    "कीमत",
    "दाम",
    "कितना",
  ],
  callback: [
    "call back",
    "callback",
    "call me",
    "phone kar",
    "call kar",
    "कॉल बैक",
    "फोन कर",
    "कॉल कर",
  ],
  hours_location: [
    "timing",
    "timings",
    "open",
    "close",
    "closing",
    "hours",
    "address",
    "location",
    "where are you",
    "kahan hai",
    "पता",
    "कहाँ",
    "समय",
    "खुलता",
    "बंद होता",
  ],
};

export interface IntentResult {
  intent: Intent;
  confidence: number; // 0..1, keyword-score based
}

export function detectIntent(text: string): IntentResult {
  const lower = text.toLowerCase();
  let best: Intent = "other";
  let bestScore = 0;
  for (const [intent, words] of Object.entries(KEYWORDS) as [
    Exclude<Intent, "other">,
    string[],
  ][]) {
    let score = 0;
    for (const w of words) {
      const hit = /[\u0900-\u097F]/.test(w)
        ? lower.includes(w)
        : new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower);
      if (hit) score += w.includes(" ") ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = intent;
    }
  }
  return {
    intent: best,
    confidence: bestScore === 0 ? 0 : Math.min(1, 0.35 + bestScore * 0.25),
  };
}

const URGENT = [
  "urgent",
  "emergency",
  "immediately",
  "asap",
  "right now",
  "jaldi",
  "turant",
  "तुरंत",
  "जल्दी",
  "आपातकाल",
];

export function detectUrgency(text: string): "normal" | "high" {
  const lower = text.toLowerCase();
  return URGENT.some((w) => lower.includes(w)) ? "high" : "normal";
}

const YES = [
  "yes",
  "yeah",
  "yep",
  "correct",
  "right",
  "confirm",
  "ok",
  "okay",
  "haan",
  "ha",
  "theek hai",
  "thik hai",
  "sahi hai",
  "bilkul",
  "हाँ",
  "हां",
  "ठीक है",
  "सही है",
];
const NO = ["no", "nope", "wrong", "incorrect", "nahi", "nahin", "galat", "नहीं", "गलत"];

function containsPhrase(lower: string, phrase: string): boolean {
  if (/[\u0900-\u097F]/.test(phrase)) return lower.includes(phrase);
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(lower);
}

export function detectYesNo(text: string): "yes" | "no" | null {
  let lower = text.toLowerCase().trim();
  // "no problem" / "koi problem nahi" are affirmations, not negations.
  lower = lower.replace(/no problem/g, "").replace(/koi problem nahi( hai)?/g, "");
  if (/\b(not|don't|dont|change|wrong|incorrect|galat)\b/.test(lower)) return "no";
  if (lower.includes("गलत")) return "no";
  if (NO.some((w) => containsPhrase(lower, w))) return "no";
  if (YES.some((w) => containsPhrase(lower, w))) return "yes";
  return null;
}

/** Require a direct affirmation before committing a ticket or reservation. */
export function isExplicitConfirmation(text: string): boolean {
  if (detectYesNo(text) !== "yes" || /\?|\bbut\b/i.test(text)) return false;
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[.!।]+$/, "")
    .trim();
  return (
    /^(?:yes|yeah|yep|haan|ha|ok|okay|bilkul|हाँ|हां|ठीक है|सही है)(?:$|[\s,.!।])/.test(clean) ||
    /^(?:correct|right|confirm(?: it)?|that(?:'s| is) (?:right|correct)|theek hai|thik hai|sahi hai)$/.test(
      clean,
    )
  );
}

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  shunya: "0",
  ek: "1",
  do: "2",
  teen: "3",
  char: "4",
  chaar: "4",
  paanch: "5",
  panch: "5",
  chhe: "6",
  chhah: "6",
  saat: "7",
  aath: "8",
  nau: "9",
  शून्य: "0",
  एक: "1",
  दो: "2",
  तीन: "3",
  चार: "4",
  पाँच: "5",
  पांच: "5",
  छह: "6",
  सात: "7",
  आठ: "8",
  नौ: "9",
};

/** Extract a phone-number-like digit string from speech text. */
export function extractPhone(text: string): string | null {
  const devanagariDigits = text.replace(/[\u0966-\u096F]/g, (c) =>
    String(c.charCodeAt(0) - 0x0966),
  );
  const runs = devanagariDigits.match(/\+?\d[\d\s-]{5,}\d/g) ?? [];
  const bestRun = runs
    .map((r) => r.replace(/[^\d]/g, ""))
    .filter((d) => d.length >= 7 && d.length <= 15)
    .sort((a, b) => b.length - a.length)[0];
  if (bestRun) return bestRun;
  let digits = "";
  for (const token of devanagariDigits.toLowerCase().split(/[\s,-]+/)) {
    const clean = token.replace(/[^a-z0-9\u0900-\u097F+]/g, "");
    if (!clean) continue;
    if (/^\+?\d+$/.test(clean)) digits += clean.replace("+", "");
    else if (DIGIT_WORDS[clean]) digits += DIGIT_WORDS[clean];
  }
  if (digits.length >= 7 && digits.length <= 15) return digits;
  return null;
}

/** Normalize caller IDs and stored numbers, including Devanagari keypad digits. */
export function normalizeDigits(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\D/g, "");
}

/** Normalize continuous groups of spoken digits for short order/tracking IDs. */
export function normalizeSpokenDigits(text: string): string {
  return text
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/[\p{L}\p{M}]+/gu, (word) => DIGIT_WORDS[word.toLowerCase()] ?? word);
}

const SPOKEN_PHONE = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${Object.keys(DIGIT_WORDS).join("|")}|\\p{Nd})(?:[\\s,.\\p{Pd}]+(?:${Object.keys(DIGIT_WORDS).join("|")}|\\p{Nd})){6,}(?![\\p{L}\\p{M}\\p{N}])`,
  "giu",
);

export function stripPhoneNumbers(text: string): string {
  return text
    .replace(/\+?\(?\p{Nd}(?:[\s().\p{Pd}]*\p{Nd}){6,}\)?/gu, "")
    .replace(SPOKEN_PHONE, "");
}
