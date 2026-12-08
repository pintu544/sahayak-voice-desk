import type { Intent } from "./intents.js";

export interface LlmClassification {
  intent: Intent;
  detail?: string;
  urgency?: "normal" | "high";
}

const VALID_INTENTS: Intent[] = [
  "order_status",
  "booking",
  "complaint",
  "pricing",
  "callback",
  "hours_location",
  "human_handoff",
  "other",
];

type FetchFn = typeof fetch;

/**
 * Optional LLM assist: classify intent/slots via an OpenAI-compatible
 * chat-completions endpoint. Returns null on ANY failure so the caller
 * falls back to deterministic logic. The API key is only sent as the
 * Authorization header to the configured base URL; never logged.
 */
export async function classifyWithLlm(
  text: string,
  cfg: { apiKey: string; baseUrl: string; model: string },
  fetchFn: FetchFn = fetch,
  timeoutMs = 2500,
): Promise<LlmClassification | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: 120,
        messages: [
          {
            role: "system",
            content:
              "Classify a phone caller utterance for a small-business front desk. " +
              'Reply with JSON only: {"intent": one of ' +
              VALID_INTENTS.join("|") +
              ', "detail": short summary in caller words, "urgency": "normal"|"high"}.',
          },
          { role: "user", content: text },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(
      content.replace(/^```(?:json)?|```$/g, "").trim(),
    ) as Partial<LlmClassification>;
    if (!parsed.intent || !VALID_INTENTS.includes(parsed.intent)) return null;
    return {
      intent: parsed.intent,
      detail: typeof parsed.detail === "string" ? parsed.detail : undefined,
      urgency: parsed.urgency === "high" ? "high" : "normal",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
