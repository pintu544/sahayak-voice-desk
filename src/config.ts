export interface BusinessConfig {
  name: string;
  hoursEn: string;
  hoursHi: string;
  addressEn: string;
  addressHi: string;
  pricingEn: string;
  pricingHi: string;
}

// Demo business fixture. Replace per-business in a later slice; values are
// illustrative and labelled as such in the README/simulator.
export const DEMO_BUSINESS: BusinessConfig = {
  name: "Sharma General Store",
  hoursEn: "We are open every day from 9 in the morning to 9 at night.",
  hoursHi: "हम हर दिन सुबह 9 बजे से रात 9 बजे तक खुले हैं।",
  addressEn: "We are at Shop 12, Main Market Road.",
  addressHi: "हमारी दुकान मेन मार्केट रोड पर, दुकान नंबर 12 है।",
  pricingEn:
    "Prices depend on the item. Tell me what you need and I will create a ticket so the team can confirm the exact price on a callback.",
  pricingHi:
    "कीमत सामान पर निर्भर करती है। आप बताइए क्या चाहिए, मैं टिकट बना देता हूँ ताकि टीम कॉल करके सही कीमत बता सके।",
};

export interface AppConfig {
  port: number;
  publicBaseUrl: string | null; // e.g. https://example.azurewebsites.net
  twilioAuthToken: string | null;
  llm: { apiKey: string; baseUrl: string; model: string; authHeader?: "bearer" | "x-api-key-id" } | null;
  llmFallback: AppConfig["llm"];
  maxTurns: number;
  adminToken: string | null;
  ticketStorePath?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const llmKey = env.LLM_API_KEY?.trim();
  const gnaniKey = env.GNANI_API_KEY?.trim();
  const fallbackLlm = llmKey
    ? {
        apiKey: llmKey,
        baseUrl: (env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
        model: env.LLM_MODEL ?? "gpt-4o-mini",
      }
    : null;
  // Gnani Evon (Indian-language LLM) is primary when its key is set; the
  // existing LLM_* provider stays as fallback if Gnani errors or times out.
  const gnaniLlm = gnaniKey
    ? {
        apiKey: gnaniKey,
        baseUrl: (env.GNANI_BASE_URL ?? "https://api.vachana.ai/v1").replace(/\/$/, ""),
        model: env.GNANI_MODEL ?? "evon-v3.5",
        authHeader: "x-api-key-id" as const,
      }
    : null;
  const port = Number(env.PORT ?? 8080);
  const maxTurns = Number(env.MAX_TURNS ?? 30);
  return {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 8080,
    publicBaseUrl: env.PUBLIC_BASE_URL?.replace(/\/$/, "") ?? null,
    twilioAuthToken: env.TWILIO_AUTH_TOKEN?.trim() || null,
    llm: gnaniLlm ?? fallbackLlm,
    llmFallback: gnaniLlm ? fallbackLlm : null,
    maxTurns: Number.isFinite(maxTurns) && maxTurns > 0 ? Math.floor(maxTurns) : 30,
    adminToken: env.ADMIN_TOKEN?.trim() || null,
    ticketStorePath: defaultTicketStorePath(env),
  };
}

import { defaultTicketStorePath } from "./tickets.js";
