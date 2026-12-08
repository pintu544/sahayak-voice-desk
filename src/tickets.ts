import { randomInt } from "node:crypto";
import type { Intent } from "./intents.js";
import type { Language } from "./language.js";

export interface Ticket {
  id: string;
  createdAt: string;
  intent: Intent;
  team: string;
  urgency: "normal" | "high";
  detail: string;
  callbackNumber: string | null;
  language: Language;
  status: "open";
  channel: "voice" | "simulator";
}

export interface TicketStore {
  create(input: Omit<Ticket, "id" | "createdAt" | "status">): Ticket;
  list(): Ticket[];
  get(id: string): Ticket | undefined;
}

const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L

export function makeTicketId(
  random: () => number = () => randomInt(1_000_000) / 1_000_000,
): string {
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)];
  }
  return `SV-${suffix}`;
}

export class InMemoryTicketStore implements TicketStore {
  private tickets: Ticket[] = [];
  constructor(private idGen: () => string = () => makeTicketId()) {}

  create(input: Omit<Ticket, "id" | "createdAt" | "status">): Ticket {
    if (this.tickets.length >= 10_000) this.tickets.splice(0, 1000);
    let id = this.idGen();
    while (this.tickets.some((t) => t.id === id)) id = this.idGen();
    const ticket: Ticket = {
      ...input,
      id,
      createdAt: new Date().toISOString(),
      status: "open",
    };
    this.tickets.push(ticket);
    return ticket;
  }

  list(): Ticket[] {
    return this.tickets.map((t) => ({ ...t }));
  }

  get(id: string): Ticket | undefined {
    return this.tickets.find((t) => t.id === id);
  }
}

/** "SV-AB12CD" -> "S V, A B 1 2 C D" for TTS readback. */
export function spellForSpeech(id: string): string {
  const [prefix, suffix] = id.split("-");
  const spell = (s: string) => s.split("").join(" ");
  return suffix ? `${spell(prefix ?? "")}, ${spell(suffix)}` : spell(id);
}
