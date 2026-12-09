import { type Intent, stripPhoneNumbers } from "./intents.js";
import { parseToolCall, TOOL_DEFINITIONS } from "./tools.js";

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

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  // Gnani (api.vachana.ai) reads the key from X-API-Key-ID; OpenAI-style
  // providers use Bearer. Defaults to bearer.
  authHeader?: "bearer" | "x-api-key-id";
}

const DEFAULT_TIMEOUT_MS = 3500;

interface CompletionMessage {
  content?: unknown;
  tool_calls?: unknown;
}

async function requestCompletion(
  cfg: LlmConfig,
  body: object,
  fetchFn: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<CompletionMessage | null> {
  if (signal?.aborted) return null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  const canceled = new Promise<null>((resolve) => {
    controller.signal.addEventListener("abort", () => resolve(null), { once: true });
  });
  const request = async () => {
    const res = await fetchFn(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        ...(cfg.authHeader === "x-api-key-id"
          ? { "x-api-key-id": cfg.apiKey }
          : { authorization: `Bearer ${cfg.apiKey}` }),
      },
      body: JSON.stringify({ model: cfg.model, temperature: 0, ...body }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: CompletionMessage }[] };
    return data?.choices?.[0]?.message ?? null;
  };
  try {
    return await Promise.race([request(), canceled]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** Optional classifier retained for existing callers. */
export async function classifyWithLlm(
  text: string,
  cfg: LlmConfig,
  fetchFn: typeof fetch = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<LlmClassification | null> {
  const message = await requestCompletion(
    cfg,
    {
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
    },
    fetchFn,
    timeoutMs,
    signal,
  );
  if (typeof message?.content !== "string") return null;
  try {
    const parsed = JSON.parse(
      message.content.replace(/^```(?:json)?|```$/g, "").trim(),
    ) as Partial<LlmClassification>;
    if (!parsed.intent || !VALID_INTENTS.includes(parsed.intent)) return null;
    return {
      intent: parsed.intent,
      detail: typeof parsed.detail === "string" ? parsed.detail : undefined,
      urgency: parsed.urgency === "high" ? "high" : "normal",
    };
  } catch {
    return null;
  }
}

export type Orchestration =
  | { kind: "tool"; call: NonNullable<ReturnType<typeof parseToolCall>> }
  | { kind: "answer"; text: string };

function sanitizeAnswer(text: string): string {
  const withoutLinks = text
    .normalize("NFKC")
    .replace(/(?:[a-z][a-z\d+.-]*:\s*\/\s*\/\s*|mailto:\s*|tel:\s*|www\.)[^\s<>]+/gi, "")
    .replace(/\b(?:[a-z\d-]+\.)+[a-z]{2,63}(?:[^\s<>.,!?;]*)?/gi, "");
  return stripPhoneNumbers(withoutLinks).replace(/\s+/g, " ").trim().slice(0, 280).trimEnd();
}

export async function orchestrateWithLlm(
  text: string,
  context: string,
  cfg: LlmConfig,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Orchestration | null> {
  const message = await requestCompletion(
    cfg,
    {
      max_tokens: 160,
      tools: TOOL_DEFINITIONS,
      tool_choice: "auto",
      messages: [
        {
          role: "system",
          content:
            "You assist a small-business phone agent. Use at most one tool for orders, ticket status, slot requests, or callback requests. " +
            "Never say a ticket, callback, transfer, or reservation has been completed. The caller must confirm all writes separately. " +
            "Use only a tracking ID supplied by the caller. For an information question, give one short spoken answer using only the business facts below. " +
            "If a fact is missing, say you don't have that information. Omit URLs, phone numbers, and markup. " +
            context,
        },
        { role: "user", content: text },
      ],
    },
    fetchFn,
    timeoutMs,
    signal,
  );
  if (!message) return null;
  if (
    message.tool_calls != null &&
    (!Array.isArray(message.tool_calls) || message.tool_calls.length > 0)
  ) {
    if (!Array.isArray(message.tool_calls) || message.tool_calls.length !== 1) return null;
    const [entry] = message.tool_calls;
    if (entry?.type !== "function") return null;
    const call = parseToolCall(entry.function?.name, entry.function?.arguments);
    return call ? { kind: "tool", call } : null;
  }
  if (typeof message.content !== "string" || /^\s*[`{[]/.test(message.content)) return null;
  const answer = sanitizeAnswer(message.content);
  return answer ? { kind: "answer", text: answer } : null;
}
