import type { Agent, AgentReply, Session } from "./agent.js";
import { twilioLangCode } from "./language.js";

/** Inbound Conversation Relay messages (subset we handle). */
export type RelayInbound =
  | {
      type: "setup";
      sessionId?: string;
      callSid?: string;
      from?: string;
      to?: string;
      customParameters?: Record<string, string>;
      connectionType?: string;
    }
  | { type: "prompt"; voicePrompt?: string; lang?: string; last?: boolean }
  | { type: "dtmf"; digit?: string }
  | { type: "interrupt"; utteranceUntilInterrupt?: string }
  | { type: "info"; name?: string; value?: unknown }
  | { type: "error"; description?: string };

export type RelayOutbound =
  | { type: "text"; token: string; last: boolean; lang: string }
  | { type: "language"; ttsLanguage: string; transcriptionLanguage?: string }
  | { type: "end"; handoffData: string };

/** Split a reply into sentence tokens for lower-latency TTS streaming. */
export function sentenceTokens(text: string): string[] {
  const parts = text.match(/[^.!?।]+[.!?।]+\s*|[^.!?।]+$/g) ?? [text];
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function replyToOutbound(reply: AgentReply): RelayOutbound[] {
  const lang = twilioLangCode(reply.language);
  const tokens = sentenceTokens(reply.text);
  const out: RelayOutbound[] = tokens.map((token, i) => ({
    type: "text" as const,
    token: i < tokens.length - 1 ? `${token} ` : token,
    last: i === tokens.length - 1,
    lang,
  }));
  if (reply.done) {
    out.push({
      type: "end",
      handoffData: JSON.stringify({
        ticketId: reply.ticket?.id ?? null,
        team: reply.ticket?.team ?? null,
        urgency: reply.ticket?.urgency ?? null,
      }),
    });
  }
  return out;
}

/**
 * Protocol handler: feed parsed JSON messages, get outbound messages.
 * Transport-agnostic so it is unit-testable without a socket.
 */
export class RelayHandler {
  private session: Session | null = null;
  private lastLang: string | null = null;

  constructor(
    private agent: Agent,
    private log: (msg: string) => void = () => {},
  ) {}

  async handle(raw: unknown): Promise<RelayOutbound[]> {
    if (!raw || typeof raw !== "object") return [];
    const msg = raw as RelayInbound;
    switch (msg.type) {
      case "setup": {
        const id = msg.callSid ?? msg.sessionId ?? `call-${Date.now()}`;
        const existing = this.agent.getSession(id);
        this.session = existing ?? this.agent.startSession(id, "voice", msg.from ?? null);
        this.log("relay setup");
        return []; // welcomeGreeting is spoken by Twilio from TwiML
      }
      case "prompt": {
        if (!this.session) return [];
        if (msg.last === false) return []; // partial transcript
        const reply = await this.agent.handleTurn(this.session, msg.voicePrompt ?? "", msg.lang);
        return this.withLanguageSwitch(reply);
      }
      case "dtmf": {
        if (!this.session || typeof msg.digit !== "string") return [];
        const reply = await this.agent.handleDtmf(this.session, msg.digit);
        return this.withLanguageSwitch(reply);
      }
      case "interrupt":
        this.log("relay interrupt");
        return [];
      case "error":
        this.log("relay error received");
        return [];
      case "info":
        return [];
      default:
        return [];
    }
  }

  private withLanguageSwitch(reply: AgentReply): RelayOutbound[] {
    const lang = twilioLangCode(reply.language);
    const out: RelayOutbound[] = [];
    if (this.lastLang !== lang) {
      // Switch TTS to the caller's language; STT stays in `multi`
      // auto-detection so code-switching keeps working. Text tokens
      // also carry `lang` for this reply.
      out.push({ type: "language", ttsLanguage: lang });
      this.lastLang = lang;
    }
    out.push(...replyToOutbound(reply));
    return out;
  }
}
