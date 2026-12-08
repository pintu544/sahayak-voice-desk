import { INTENT_TEAM, type Intent, normalizeSpokenDigits } from "./intents.js";
import type { Language } from "./language.js";
import { spellForSpeech, type Ticket, type TicketStatus, type TicketStore } from "./tickets.js";

const ORDERS = {
  "ORD-1001": {
    en: "is out for delivery and is expected today",
    hi: "डिलीवरी के लिए निकल चुका है और आज पहुँचने की उम्मीद है",
  },
  "ORD-1002": {
    en: "has shipped and is expected tomorrow",
    hi: "भेज दिया गया है और कल पहुँचने की उम्मीद है",
  },
  "ORD-1003": {
    en: "is being packed and is expected in two working days",
    hi: "पैक हो रहा है और दो कार्य दिवसों में पहुँचने की उम्मीद है",
  },
  "ORD-1004": { en: "has been delivered", hi: "पहुँच चुका है" },
};

export const STATUS_LABELS: Record<Language, Record<TicketStatus, string>> = {
  en: { open: "open", in_progress: "in progress", done: "done" },
  hi: { open: "खुला", in_progress: "कार्रवाई जारी", done: "पूरा" },
};

const TEAM_HI: Record<string, string> = {
  orders: "ऑर्डर",
  bookings: "बुकिंग",
  support: "सहायता",
  sales: "बिक्री",
  "front-desk": "फ्रंट डेस्क",
  owner: "मालिक की",
};

export function ticketStatusText(ticket: Ticket, language: Language): string {
  const id = spellForSpeech(ticket.id);
  const status = STATUS_LABELS[language][ticket.status];
  return language === "hi"
    ? `टिकट ${id} की स्थिति ${status} है। इसे ${TEAM_HI[ticket.team] ?? "फ्रंट डेस्क"} टीम देख रही है।`
    : `Ticket ${id} is ${status} with our ${ticket.team} team.`;
}

const toolSpecs = {
  lookup_order: {
    description: "Look up a demo order by its ORD identifier.",
    fields: { orderId: { minLength: 4, maxLength: 32 } },
  },
  check_ticket_status: {
    description:
      "Read the status and team for a ticket when the caller provided its SV tracking ID.",
    fields: { ticketId: { minLength: 6, maxLength: 40 } },
  },
  reserve_slot: {
    description: "Propose a service visit at a requested slot. Confirmation is still required.",
    fields: { slotLabel: { minLength: 3, maxLength: 80 } },
  },
  create_ticket: {
    description: "Stage a support ticket when the caller requests help that requires a callback.",
    fields: {
      intent: { enum: Object.keys(INTENT_TEAM) },
      detail: { minLength: 1, maxLength: 240 },
      urgency: { enum: ["normal", "high"] },
    },
  },
  escalate_human: {
    description: "Stage an urgent owner callback when the caller asks to speak to a person.",
    fields: { detail: { minLength: 1, maxLength: 240 } },
  },
} as const;

type ToolCall =
  | { name: "lookup_order"; args: { orderId: string } }
  | { name: "check_ticket_status"; args: { ticketId: string } }
  | { name: "reserve_slot"; args: { slotLabel: string } }
  | { name: "create_ticket"; args: { intent: Intent; detail: string; urgency: "normal" | "high" } }
  | { name: "escalate_human"; args: { detail: string } };

export const TOOL_DEFINITIONS = Object.entries(toolSpecs).map(
  ([name, { description, fields }]) => ({
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(fields).map(([key, rules]) => [key, { type: "string", ...rules }]),
        ),
        required: Object.keys(fields),
        additionalProperties: false,
      },
    },
  }),
);

/** Validate the tool and every supplied argument before dispatch. */
export function parseToolCall(name: unknown, rawArgs: unknown): ToolCall | null {
  if (typeof name !== "string" || !Object.hasOwn(toolSpecs, name)) return null;
  if (typeof rawArgs !== "string" || rawArgs.length > 2000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const fields = Object.entries(toolSpecs[name as ToolCall["name"]].fields);
  if (Object.keys(parsed).length !== fields.length) return null;
  const args: Record<string, string> = {};
  for (const [key, rules] of fields) {
    const raw = (parsed as Record<string, unknown>)[key];
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if ("enum" in rules) {
      if (!(rules.enum as readonly string[]).includes(value)) return null;
    } else if (value.length < rules.minLength || value.length > rules.maxLength) {
      return null;
    }
    args[key] = value;
  }
  return { name, args } as ToolCall;
}

const ORDER_ID =
  /(?:\bord(?:er)?\b|ऑर्डर)\s*(?:(?:number|नंबर)\s*|#\s*)?[-–:]?\s*(\d(?:[ -]*\d){3})(?![ -]*\d|[a-z])/i;
const TICKET_ID = /\bs[\s,.–-]*v[\s,.–-]*([a-z0-9](?:[\s,.–-]*[a-z0-9]){5})(?![a-z0-9])/i;

function orderId(text: string): string | null {
  const spoken = normalizeSpokenDigits(text).replace(/\b1 thousand(?: and)? ([1-9])\b/gi, "100$1");
  const digits = (spoken.match(ORDER_ID)?.[1] ?? spoken.match(/^\s*(\d{4})\s*$/)?.[1])?.replace(
    /\D/g,
    "",
  );
  return digits ? `ORD-${digits}` : null;
}

function trackingSpeech(text: string): string {
  const hindiLetters: Record<string, string> = {
    ए: "A",
    बी: "B",
    सी: "C",
    डी: "D",
    ई: "E",
    एफ: "F",
    जी: "G",
    एच: "H",
    जे: "J",
    के: "K",
    एम: "M",
    एन: "N",
    पी: "P",
    क्यू: "Q",
    आर: "R",
    एस: "S",
    टी: "T",
    यू: "U",
    वी: "V",
    डब्ल्यू: "W",
    एक्स: "X",
    वाई: "Y",
    ज़ेड: "Z",
    जेड: "Z",
  };
  return normalizeSpokenDigits(text)
    .replace(/[\p{L}\p{M}]+/gu, (word) => hindiLetters[word] ?? word)
    .replace(/\bs[\s,.–-]*v\s*(?:dash|hyphen|डैश)\s*/gi, "SV-");
}

export function isBareTrackingId(text: string): boolean {
  const spoken = trackingSpeech(text)
    .trim()
    .replace(/[.?!।]+$/, "")
    .trimEnd();
  return spoken.match(TICKET_ID)?.[0] === spoken;
}

function ticketId(text: string): string | null {
  const spoken = trackingSpeech(text);
  const suffix = spoken.match(TICKET_ID)?.[1]?.replace(/[^a-z0-9]/gi, "");
  return suffix ? `SV-${suffix.toUpperCase()}` : null;
}

export interface ServiceSlot {
  id: string;
  label: Record<Language, string>;
}

export function slotSummary(slot: ServiceSlot, language: Language): string {
  return language === "hi" ? `सेवा का समय ${slot.label.hi}` : `Service visit ${slot.label.en}`;
}

const INDIA_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const SLOT_HOURS = [10, 12, 16] as const;
const HOUR_LABELS = { 10: "10 AM", 12: "12 PM", 16: "4 PM" };
const HOUR_HI = { 10: "सुबह 10 बजे", 12: "दोपहर 12 बजे", 16: "शाम 4 बजे" };

export function serviceSlots(now = Date.now()): ServiceSlot[] {
  return [1, 2].flatMap((day) => {
    const date = new Date(now + INDIA_OFFSET_MS + day * DAY_MS).toISOString().slice(0, 10);
    return SLOT_HOURS.map((hour) => ({
      id: `${date}T${hour}:00:00+05:30`,
      label: {
        en: `${day === 1 ? "tomorrow" : "day after tomorrow"} at ${HOUR_LABELS[hour]}`,
        hi: `${day === 1 ? "कल" : "परसों"} ${HOUR_HI[hour]}`,
      },
    }));
  });
}

function requestedSlot(
  text: string,
  offered: readonly ServiceSlot[] = [],
): ServiceSlot | undefined {
  const slots = serviceSlots();
  const exact = slots.find((slot) => slot.id === text);
  if (exact) return exact;
  const spoken = normalizeSpokenDigits(text).toLowerCase();
  const explicitDate = spoken.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const day = /day after tomorrow|\bparso[nm]?\b|परसों/.test(spoken)
    ? 1
    : /\btomorrow\b|\bkal\b|कल/.test(spoken)
      ? 0
      : -1;
  const time =
    spoken.match(/\b(\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?|baje|बजे)/) ??
    spoken.match(/\bat\s+(\d{1,2})(?::(\d\d))?\b/);
  if (time?.[2] && time[2] !== "00") return undefined;
  let hour = time ? Number(time[1]) : undefined;
  if (
    hour !== undefined &&
    (time?.[3]?.startsWith("p") || /afternoon|evening|shaam|दोपहर|शाम/.test(spoken)) &&
    hour < 12
  )
    hour += 12;
  if (hour === undefined) {
    if (/morning|subah|सुबह/.test(spoken)) hour = 10;
    else if (/afternoon|noon|dopahar|दोपहर/.test(spoken)) hour = 12;
    else if (/evening|shaam|शाम/.test(spoken)) hour = 16;
  }
  const daySlots = explicitDate
    ? slots.filter((slot) => slot.id.startsWith(explicitDate))
    : day >= 0
      ? slots.slice(day * 3, day * 3 + 3)
      : offered;
  return daySlots.find((slot) => Number(slot.id.slice(11, 13)) === hour);
}

export function deterministicTool(
  text: string,
  booking: boolean,
  offered: readonly ServiceSlot[] = [],
): ToolCall | null {
  const ticket = ticketId(text);
  if (ticket) return { name: "check_ticket_status", args: { ticketId: ticket } };
  const order = orderId(text);
  if (order && !/^\s*\d{4}\s*$/.test(text))
    return { name: "lookup_order", args: { orderId: order } };
  const slot = booking && requestedSlot(text, offered);
  if (slot) return { name: "reserve_slot", args: { slotLabel: slot.id } };
  return null;
}

export function availableSlots(store: TicketStore): ServiceSlot[] {
  const reserved = new Set(store.listReservations().map((entry) => entry.slotId));
  return serviceSlots().filter((slot) => !reserved.has(slot.id));
}

export type ToolResult =
  | { kind: "read"; intent: Intent; text: string }
  | { kind: "unavailable"; text: string }
  | {
      kind: "stage";
      intent: Intent;
      detail: string;
      urgency: "normal" | "high";
      slot?: ServiceSlot;
    };

/** Read business state or return a proposed write. Only the agent may confirm and commit it. */
export function executeTool(
  call: ToolCall,
  store: TicketStore,
  language: Language,
  callerText: string,
): ToolResult | null {
  const hindi = language === "hi";
  switch (call.name) {
    case "lookup_order": {
      const id = orderId(call.args.orderId);
      if (!id) return null;
      const order = ORDERS[id as keyof typeof ORDERS];
      return {
        kind: "read",
        intent: "order_status",
        text: order
          ? hindi
            ? `ऑर्डर ${id} ${order.hi}।`
            : `Order ${id} ${order.en}.`
          : hindi
            ? `मुझे ऑर्डर ${id} नहीं मिला।`
            : `I couldn't find order ${id}.`,
      };
    }
    case "check_ticket_status": {
      const id = ticketId(call.args.ticketId);
      if (!id || ticketId(callerText) !== id) return null;
      const ticket = store.get(id);
      return {
        kind: "read",
        intent: "callback",
        text: ticket
          ? ticketStatusText(ticket, language)
          : hindi
            ? "इस ट्रैकिंग आईडी का टिकट नहीं मिला।"
            : "I couldn't find a ticket with that tracking ID.",
      };
    }
    case "reserve_slot": {
      const slot = requestedSlot(call.args.slotLabel);
      if (!slot) return null;
      if (store.listReservations().some((entry) => entry.slotId === slot.id)) {
        return {
          kind: "unavailable",
          text: hindi ? "यह समय पहले से बुक है।" : "That slot is already taken.",
        };
      }
      return {
        kind: "stage",
        intent: "booking",
        urgency: "normal",
        slot,
        detail: `${slotSummary(slot, language)} — ${callerText}`,
      };
    }
    case "create_ticket":
      return { kind: "stage", ...call.args };
    case "escalate_human":
      return { kind: "stage", intent: "human_handoff", urgency: "high", detail: call.args.detail };
  }
}
