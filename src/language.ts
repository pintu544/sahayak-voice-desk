export type Language = "en" | "hi";

const DEVANAGARI = /[\u0900-\u097F]/;

// Roman-Hindi (Hinglish) markers. Kept deliberately specific to avoid
// misclassifying English sentences that share a word.
const ROMAN_HINDI = [
  "mera",
  "meri",
  "mujhe",
  "chahiye",
  "kripya",
  "dhanyavaad",
  "dhanyavad",
  "namaste",
  "namaskar",
  "samasya",
  "shikayat",
  "kahan",
  "kab",
  "kaise",
  "nahi",
  "nahin",
  "haan",
  "theek hai",
  "thik hai",
  "bhaiya",
  "didi",
  "order nahi",
  "aaya nahi",
  "aya nahi",
  "paisa",
  "paise",
  "dukaan",
  "seva",
  "madad",
  "baat karni",
  "baat karna",
  "kharab",
  "band hai",
  "chalu",
  "kal",
  "aaj",
  "subah",
  "shaam",
  "raat ko",
  "jaldi",
];

export function detectLanguage(text: string, twilioLang?: string): Language {
  if (DEVANAGARI.test(text)) return "hi";
  const lower = ` ${text.toLowerCase()} `;
  const hits = ROMAN_HINDI.filter((w) => new RegExp(`\\b${w}\\b`).test(lower)).length;
  if (hits >= 1 && /[a-z]/.test(lower)) {
    // One strong marker is enough for short caller utterances; English
    // sentences rarely contain these words.
    if (hits >= 2 || text.trim().split(/\s+/).length <= 8) return "hi";
  }
  if (twilioLang) {
    const primary = twilioLang.toLowerCase().split("-")[0];
    if (primary === "hi") return "hi";
    if (primary === "en") return "en";
  }
  return "en";
}

export function twilioLangCode(lang: Language): string {
  return lang === "hi" ? "hi-IN" : "en-IN";
}
