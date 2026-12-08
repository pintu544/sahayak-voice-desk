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

export interface RelayOptions {
  silenceMs?: number;
  scheduler?: (callback: () => void, ms: number) => () => void;
  emit?: (message: RelayOutbound) => void;
}

function schedule(callback: () => void, ms: number): () => void {
  const timer = setTimeout(callback, ms).unref();
  return () => clearTimeout(timer);
}

function isEcho(prompt: string, reply: string): boolean {
  const words = (text: string) =>
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const incoming = words(prompt);
  if (incoming.length < 4) return false;
  const previous = words(reply);
  const counts = new Map<string, number>();
  for (const word of previous) counts.set(word, (counts.get(word) ?? 0) + 1);
  let matches = 0;
  for (const word of incoming) {
    const count = counts.get(word) ?? 0;
    if (count > 0) {
      matches++;
      counts.set(word, count - 1);
    }
  }
  return matches / Math.max(previous.length, incoming.length) >= 0.8;
}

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
  private lastReply = "";
  private silenceCount = 0;
  private interrupted = false;
  private cancelSilence?: () => void;
  private activeTurn?: AbortController;
  private disposed = false;
  private readonly schedule: NonNullable<RelayOptions["scheduler"]>;
  private readonly log: (msg: string) => void;
  private readonly options: RelayOptions;

  constructor(
    private agent: Agent,
    logOrOptions: ((msg: string) => void) | RelayOptions = () => {},
    options: RelayOptions = {},
  ) {
    this.log = typeof logOrOptions === "function" ? logOrOptions : () => {};
    this.options = typeof logOrOptions === "function" ? options : logOrOptions;
    this.schedule = this.options.scheduler ?? schedule;
  }

  dispose(): void {
    this.disposed = true;
    this.resetInput();
  }

  private resetInput(): void {
    this.cancelSilence?.();
    this.cancelSilence = undefined;
    this.silenceCount = 0;
    this.activeTurn?.abort();
    this.activeTurn = undefined;
  }

  private armSilence(): void {
    this.cancelSilence?.();
    if (!this.options.emit || this.disposed || !this.session || this.session.stage === "done")
      return;
    const emit = this.options.emit;
    this.cancelSilence = this.schedule(() => {
      this.cancelSilence = undefined;
      if (!this.session || this.disposed) return;
      const reply = this.agent.silenceReply(this.session, ++this.silenceCount);
      for (const message of this.outboundReply(reply)) emit(message);
    }, this.options.silenceMs ?? 12_000);
  }

  private async turn(run: (signal: AbortSignal) => Promise<AgentReply>): Promise<RelayOutbound[]> {
    const started = performance.now();
    const controller = new AbortController();
    this.activeTurn = controller;
    const emit = this.options.emit;
    const cancelFiller =
      emit &&
      this.schedule(() => {
        if (controller.signal.aborted || !this.session) return;
        const language = this.session.language;
        emit({
          type: "text",
          token: language === "hi" ? "कृपया एक क्षण रुकिए। " : "One moment please. ",
          last: false,
          lang: twilioLangCode(language),
        });
      }, 700);
    if (cancelFiller) controller.signal.addEventListener("abort", cancelFiller, { once: true });
    try {
      const reply = await run(controller.signal);
      return controller.signal.aborted ? [] : this.outboundReply(reply);
    } finally {
      cancelFiller?.();
      if (this.activeTurn === controller) this.activeTurn = undefined;
      this.log(`relay turn latency_ms=${Math.round(performance.now() - started)}`);
    }
  }

  async handle(raw: unknown): Promise<RelayOutbound[]> {
    if (this.disposed || !raw || typeof raw !== "object") return [];
    const msg = raw as RelayInbound;
    switch (msg.type) {
      case "setup": {
        this.resetInput();
        const id =
          [msg.callSid, msg.sessionId].find((value) => typeof value === "string" && value) ??
          `call-${Date.now()}`;
        const existing = this.agent.getSession(id);
        this.session = existing ?? this.agent.startSession(id, "voice", msg.from ?? null);
        this.lastReply = existing ? "" : this.agent.greeting(this.session).text;
        this.log("relay setup");
        if (existing?.stage === "done")
          return this.outboundReply(this.agent.silenceReply(existing, 3));
        this.armSilence();
        return []; // welcomeGreeting is spoken by Twilio from TwiML
      }
      case "prompt": {
        const session = this.session;
        if (!session || session.stage === "done") return [];
        const text = typeof msg.voicePrompt === "string" ? msg.voicePrompt.slice(0, 1000) : "";
        if (msg.last !== false && isEcho(text, this.lastReply)) {
          // Keep the current silence sequence going when there is no caller input.
          if (!this.cancelSilence && !this.activeTurn) this.armSilence();
          return [];
        }
        this.resetInput();
        if (msg.last === false) {
          this.armSilence(); // Refresh while speech continues, recover if there is no final.
          return [];
        }
        return this.turn((signal) =>
          this.agent.handleTurn(
            session,
            text,
            typeof msg.lang === "string" ? msg.lang : undefined,
            signal,
          ),
        );
      }
      case "dtmf": {
        const session = this.session;
        if (!session || session.stage === "done" || typeof msg.digit !== "string") return [];
        const digit = msg.digit;
        const languageShortcut = this.silenceCount > 0 && !session.callbackNumber;
        this.resetInput();
        return this.turn(() => this.agent.handleDtmf(session, digit, languageShortcut));
      }
      case "interrupt":
        this.resetInput();
        this.interrupted = true;
        this.armSilence();
        this.log(
          `relay interrupt chars=${typeof msg.utteranceUntilInterrupt === "string" ? msg.utteranceUntilInterrupt.length : 0}`,
        );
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

  private outboundReply(reply: AgentReply): RelayOutbound[] {
    if (this.interrupted) {
      reply = {
        ...reply,
        text: (reply.language === "hi" ? "माफ़ कीजिए। " : "Sorry about that. ") + reply.text,
      };
      this.interrupted = false;
    }
    this.lastReply = reply.text;
    this.armSilence();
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
