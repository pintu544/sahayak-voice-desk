import { type BusinessConfig, DEMO_BUSINESS } from "./config.js";
import {
  detectIntent,
  detectUrgency,
  detectYesNo,
  extractPhone,
  INTENT_TEAM,
  type Intent,
} from "./intents.js";
import { detectLanguage, type Language } from "./language.js";
import { classifyWithLlm } from "./llm.js";
import { InMemoryTicketStore, spellForSpeech, type Ticket, type TicketStore } from "./tickets.js";

export type Stage =
  | "greeting"
  | "await_intent"
  | "await_detail"
  | "await_callback"
  | "await_confirm"
  | "await_ticket_offer"
  | "done";

export interface Session {
  id: string;
  language: Language;
  stage: Stage;
  intent: Intent | null;
  detail: string | null;
  callbackNumber: string | null;
  urgency: "normal" | "high";
  turns: number;
  channel: "voice" | "simulator";
  callerNumber: string | null;
  ticket: Ticket | null;
  languageLockedHi: boolean;
  callbackRejected: boolean;
}

export interface AgentReply {
  text: string;
  language: Language;
  stage: Stage;
  ticket: Ticket | null;
  done: boolean;
}

export interface AgentOptions {
  business?: BusinessConfig;
  store?: TicketStore;
  llm?: { apiKey: string; baseUrl: string; model: string } | null;
  maxTurns?: number;
  fetchFn?: typeof fetch;
}

const T = {
  greeting: {
    en: (name: string) =>
      `Namaste, welcome to ${name}. I can help in English or Hindi. Press 1 for English, 2 for Hindi, or just tell me how I can help.`,
    hi: (name: string) =>
      `नमस्ते, ${name} में आपका स्वागत है। मैं हिंदी या English में मदद कर सकता हूँ। बताइए, मैं आपकी क्या मदद करूँ?`,
  },
  askIntent: {
    en: "Is this about an order, a booking, a complaint, prices, or a callback? Please tell me in a few words.",
    hi: "क्या यह ऑर्डर, बुकिंग, शिकायत, कीमत, या कॉल बैक के बारे में है? कृपया कुछ शब्दों में बताइए।",
  },
  askDetail: {
    en: (intent: Intent) =>
      ({
        order_status: "Sure. Which order is this about, and what is the problem?",
        booking: "Sure. What would you like to book, and for when?",
        complaint: "I am sorry about that. Please tell me what went wrong.",
        pricing: "Sure. Which item's price do you want to know?",
        callback: "Sure. What should we call you about?",
        human_handoff: "Of course. Briefly, what is this about, so the owner has context?",
        hours_location: "What else can I help with?",
        other: "Please tell me a little more about what you need.",
      })[intent],
    hi: (intent: Intent) =>
      ({
        order_status: "जी ज़रूर। कौन से ऑर्डर के बारे में है, और क्या समस्या है?",
        booking: "जी ज़रूर। आप क्या बुक करना चाहते हैं, और कब के लिए?",
        complaint: "माफ़ कीजिए। कृपया बताइए क्या गड़बड़ हुई।",
        pricing: "जी ज़रूर। किस सामान की कीमत जाननी है?",
        callback: "जी ज़रूर। हम आपको किस बारे में कॉल करें?",
        human_handoff: "जी बिल्कुल। संक्षेप में बताइए मामला क्या है, ताकि मालिक को जानकारी रहे?",
        hours_location: "और क्या मदद करूँ?",
        other: "कृपया थोड़ा और बताइए आपको क्या चाहिए।",
      })[intent],
  },
  askCallback: {
    en: "What is the best phone number for a callback? You can say the digits or press them on the keypad.",
    hi: "कॉल बैक के लिए सबसे अच्छा फोन नंबर क्या है? आप अंक बोल सकते हैं या कीपैड पर दबा सकते हैं।",
  },
  badCallback: {
    en: "That number seems incomplete. Please say the full number, digit by digit.",
    hi: "यह नंबर अधूरा लग रहा है। कृपया पूरा नंबर अंक-अंक करके बताइए।",
  },
  confirm: {
    en: (detail: string, number: string | null) =>
      `Let me confirm: ${detail}${number ? `. We will call back on ${number.split("").join(" ")}` : ""}. Is that correct?`,
    hi: (detail: string, number: string | null) =>
      `मैं पुष्टि कर लूँ: ${detail}${number ? `। हम ${number.split("").join(" ")} पर कॉल करेंगे` : ""}। क्या यह सही है?`,
  },
  reAskDetail: {
    en: "No problem. Please tell me the correct details.",
    hi: "कोई बात नहीं। कृपया सही जानकारी बताइए।",
  },
  ticketDone: {
    en: (t: Ticket) =>
      t.callbackNumber
        ? `Done. Your tracking ID is ${spellForSpeech(t.id)}. Our ${t.team} team will ${t.urgency === "high" ? "call you back urgently, within 30 minutes during opening hours" : "call you back within one working day"}. Please keep the tracking ID handy. Dhanyavaad!`
        : `Done. Your tracking ID is ${spellForSpeech(t.id)}. Our ${t.team} team will review it within one working day. Please keep the tracking ID handy. Dhanyavaad!`,
    hi: (t: Ticket) =>
      t.callbackNumber
        ? `हो गया। आपकी ट्रैकिंग आईडी है ${spellForSpeech(t.id)}। हमारी टीम ${t.urgency === "high" ? "जल्दी, खुलने के समय में 30 मिनट के अंदर" : "एक कार्य दिवस के अंदर"} आपको कॉल करेगी। कृपया ट्रैकिंग आईडी संभाल कर रखिए। धन्यवाद!`
        : `हो गया। आपकी ट्रैकिंग आईडी है ${spellForSpeech(t.id)}। हमारी टीम एक कार्य दिवस के अंदर इसे देखेगी। कृपया ट्रैकिंग आईडी संभाल कर रखिए। धन्यवाद!`,
  },
  offerTicket: {
    en: "Would you like me to create a ticket so the team calls you back?",
    hi: "क्या मैं टिकट बना दूँ ताकि टीम आपको कॉल करे?",
  },
  goodbye: {
    en: "Thank you for calling. Have a good day!",
    hi: "कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो!",
  },
  turnCap: {
    en: "I will create a ticket with what I have so the team can help you directly.",
    hi: "मैं अब तक की जानकारी से टिकट बना देता हूँ ताकि टीम सीधे आपकी मदद कर सके।",
  },
};

function isCancel(text: string): boolean {
  return (
    /\b(cancel|stop|never mind|nevermind|forget it|bye|goodbye)\b/i.test(text) ||
    text.includes("रद्द") ||
    /band karo|chhodo/i.test(text)
  );
}

export class Agent {
  private sessions = new Map<string, Session>();
  private business: BusinessConfig;
  readonly store: TicketStore;
  private llm: AgentOptions["llm"];
  private maxTurns: number;
  private fetchFn?: typeof fetch;

  constructor(opts: AgentOptions = {}) {
    this.business = opts.business ?? DEMO_BUSINESS;
    this.store = opts.store ?? new InMemoryTicketStore();
    this.llm = opts.llm ?? null;
    this.maxTurns = opts.maxTurns ?? 30;
    this.fetchFn = opts.fetchFn;
  }

  startSession(
    id: string,
    channel: "voice" | "simulator",
    callerNumber: string | null = null,
  ): Session {
    const session: Session = {
      id,
      language: "en",
      stage: "await_intent",
      intent: null,
      detail: null,
      callbackNumber: null,
      urgency: "normal",
      turns: 0,
      channel,
      callerNumber:
        typeof callerNumber === "string" && callerNumber && !/anonymous|unknown/i.test(callerNumber)
          ? callerNumber.replace(/[^\d+]/g, "")
          : null,
      ticket: null,
      languageLockedHi: false,
      callbackRejected: false,
    };
    if (this.sessions.size >= 1000) {
      for (const [key, value] of this.sessions) {
        if (value.stage === "done" || value.channel === "simulator") {
          this.sessions.delete(key);
          break;
        }
      }
    }
    this.sessions.set(id, session);
    return session;
  }

  greeting(session: Session): AgentReply {
    return this.reply(session, T.greeting[session.language](this.business.name));
  }

  getSession(id: string): Session | undefined {
    return this.sessions.get(id);
  }

  private reply(session: Session, text: string): AgentReply {
    return {
      text,
      language: session.language,
      stage: session.stage,
      ticket: session.ticket,
      done: session.stage === "done",
    };
  }

  /** DTMF digit from keypad. 1/2 at intent stage forces language. */
  async handleDtmf(session: Session, digit: string): Promise<AgentReply> {
    if (!/^[0-9*#]$/.test(digit)) {
      return this.reply(session, T.askIntent[session.language]);
    }
    session.turns += 1;
    if (session.turns > this.maxTurns && session.stage !== "done") {
      session.stage = "done";
      return this.reply(session, T.goodbye[session.language]);
    }
    if (session.stage === "await_callback") {
      if (digit === "*") {
        session.callbackNumber = null;
        return this.reply(session, T.askCallback[session.language]);
      }
      if (digit === "#") {
        if ((session.callbackNumber ?? "").length >= 7) return this.toConfirm(session);
        return this.reply(session, T.badCallback[session.language]);
      }
      session.callbackNumber = (session.callbackNumber ?? "") + digit;
      const buf = session.callbackNumber;
      const expected = buf.startsWith("91") ? 12 : buf.startsWith("1") ? 11 : 10;
      if (buf.length >= expected) return this.toConfirm(session);
      return this.reply(
        session,
        session.language === "hi" ? `${digit}। आगे के अंक दबाइए।` : `${digit}. Please continue.`,
      );
    }
    if (digit === "1" || digit === "2") {
      session.language = digit === "2" ? "hi" : "en";
      session.languageLockedHi = digit === "2";
      const prompt =
        session.stage === "await_detail"
          ? T.askDetail[session.language](session.intent ?? "other")
          : session.stage === "await_confirm"
            ? T.confirm[session.language](session.detail ?? "", session.callbackNumber)
            : T.askIntent[session.language];
      return this.reply(session, prompt);
    }
    return this.reply(session, T.askIntent[session.language]);
  }

  private queues = new Map<string, Promise<unknown>>();

  async handleTurn(session: Session, rawText: string, twilioLang?: string): Promise<AgentReply> {
    const prev = this.queues.get(session.id) ?? Promise.resolve();
    const run = prev.then(() => this.handleTurnInner(session, rawText, twilioLang));
    this.queues.set(
      session.id,
      run.catch(() => {}),
    );
    return run;
  }

  private async handleTurnInner(
    session: Session,
    rawText: string,
    twilioLang?: string,
  ): Promise<AgentReply> {
    const text = (typeof rawText === "string" ? rawText : "").trim().slice(0, 1000);
    session.turns += 1;

    // Language follows the caller. Hindi evidence always wins; a bare
    // English yes/no keeps the current language.
    if (text && /[a-zA-Z\u0900-\u097F]/.test(text)) {
      const detected = detectLanguage(text, twilioLang);
      if (detected === "hi") session.language = "hi";
      else if (detectYesNo(text) === null && !session.languageLockedHi) session.language = "en";
    }
    if (detectUrgency(text) === "high" && !/\b(not|no)\b[^.]*\b(urgent|emergency)\b/i.test(text))
      session.urgency = "high";

    if (session.turns > this.maxTurns && session.stage !== "done") {
      if (detectYesNo(text) === "no" || isCancel(text)) {
        session.stage = "done";
        return this.reply(session, T.goodbye[session.language]);
      }
      if (session.intent && session.detail) {
        if ((session.callbackNumber ?? "").length < 7) session.callbackNumber = null;
        const done = this.createTicket(session);
        return this.reply(session, `${T.turnCap[session.language]} ${done}`);
      }
      session.stage = "done";
      return this.reply(session, T.goodbye[session.language]);
    }
    if (isCancel(text) && session.stage !== "done") {
      session.stage = "done";
      return this.reply(session, T.goodbye[session.language]);
    }

    switch (session.stage) {
      case "await_intent":
        return this.onIntent(session, text);
      case "await_detail":
        return this.onDetail(session, text);
      case "await_callback":
        return this.onCallback(session, text);
      case "await_confirm":
        return this.onConfirm(session, text);
      case "await_ticket_offer":
        return this.onTicketOffer(session, text);
      case "done":
        return this.reply(session, T.goodbye[session.language]);
      default:
        return this.onIntent(session, text);
    }
  }

  private async classify(
    session: Session,
    text: string,
  ): Promise<{ intent: Intent; detail?: string }> {
    const det = detectIntent(text);
    if (det.confidence >= 0.75 || !this.llm) return { intent: det.intent };
    const llm = await classifyWithLlm(text, this.llm, this.fetchFn);
    if (llm) {
      if (llm.urgency === "high") session.urgency = "high";
      return { intent: llm.intent, detail: llm.detail };
    }
    return { intent: det.intent };
  }

  private async onIntent(session: Session, text: string): Promise<AgentReply> {
    if (!text) return this.reply(session, T.askIntent[session.language]);
    const { intent } = await this.classify(session, text);
    session.intent = intent;

    if (intent === "hours_location") {
      session.stage = "await_ticket_offer";
      const info =
        session.language === "hi"
          ? `${this.business.hoursHi} ${this.business.addressHi}`
          : `${this.business.hoursEn} ${this.business.addressEn}`;
      return this.reply(session, `${info} ${T.offerTicket[session.language]}`);
    }
    if (intent === "pricing" && text.split(/\s+/).length <= 6) {
      // Vague pricing ask: answer generally, then offer ticket.
      session.stage = "await_ticket_offer";
      const info = session.language === "hi" ? this.business.pricingHi : this.business.pricingEn;
      return this.reply(session, `${info} ${T.offerTicket[session.language]}`);
    }
    if (intent === "other" && text.split(/\s+/).length <= 4) {
      session.intent = null;
      return this.reply(session, T.askIntent[session.language]);
    }
    // If the caller already gave substance, treat the utterance as detail.
    if (text.split(/\s+/).length >= 6) {
      session.detail = text;
      return this.afterDetail(session);
    }
    session.stage = "await_detail";
    return this.reply(session, T.askDetail[session.language](intent));
  }

  private onDetail(session: Session, text: string): AgentReply {
    if (!text || (text.split(/\s+/).length <= 2 && detectYesNo(text) !== null)) {
      return this.reply(session, T.askDetail[session.language](session.intent ?? "other"));
    }
    session.detail = text;
    return this.afterDetail(session);
  }

  private afterDetail(session: Session): AgentReply {
    if (!session.callbackNumber && session.callerNumber && !session.callbackRejected) {
      const digits = session.callerNumber.replace(/^\+/, "");
      if (digits.length >= 7 && digits.length <= 15) session.callbackNumber = digits;
    }
    if (!session.callbackNumber) {
      session.stage = "await_callback";
      return this.reply(session, T.askCallback[session.language]);
    }
    return this.toConfirm(session);
  }

  private onCallback(session: Session, text: string): AgentReply {
    const phone = extractPhone(text);
    if (!phone) return this.reply(session, T.badCallback[session.language]);
    session.callbackNumber = phone;
    return this.toConfirm(session);
  }

  private toConfirm(session: Session): AgentReply {
    session.stage = "await_confirm";
    return this.reply(
      session,
      T.confirm[session.language](session.detail ?? "", session.callbackNumber),
    );
  }

  private onConfirm(session: Session, text: string): AgentReply {
    const corrected = extractPhone(text);
    if (corrected && corrected !== session.callbackNumber) {
      session.callbackNumber = corrected;
      return this.toConfirm(session);
    }
    const yn = detectYesNo(text);
    if (yn === "no") {
      session.detail = null;
      session.callbackNumber = null;
      session.callbackRejected = true;
      session.stage = "await_detail";
      return this.reply(session, T.reAskDetail[session.language]);
    }
    if (yn === "yes") {
      return this.reply(session, this.createTicket(session));
    }
    return this.toConfirm(session);
  }

  private async onTicketOffer(session: Session, text: string): Promise<AgentReply> {
    const yn = detectYesNo(text);
    if (yn === "yes") {
      if (!session.intent || session.intent === "hours_location") {
        session.intent = "callback";
      }
      session.stage = "await_detail";
      return this.reply(session, T.askDetail[session.language](session.intent));
    }
    if (yn === "no") {
      session.stage = "done";
      return this.reply(session, T.goodbye[session.language]);
    }
    // New request instead of yes/no: reclassify.
    session.stage = "await_intent";
    return this.onIntent(session, text);
  }

  private createTicket(session: Session): string {
    const intent = session.intent ?? "other";
    if (intent === "human_handoff") session.urgency = "high";
    const ticket = this.store.create({
      intent,
      team: INTENT_TEAM[intent],
      urgency: session.urgency,
      detail: session.detail ?? "",
      callbackNumber: session.callbackNumber,
      language: session.language,
      channel: session.channel,
    });
    session.ticket = ticket;
    session.stage = "done";
    return T.ticketDone[session.language](ticket);
  }
}
