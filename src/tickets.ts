import { randomInt, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { INTENT_TEAM, type Intent, normalizeDigits } from "./intents.js";
import type { Language } from "./language.js";

export const TICKET_STATUSES = ["open", "in_progress", "done"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export interface Ticket {
  id: string;
  createdAt: string;
  intent: Intent;
  team: string;
  urgency: "normal" | "high";
  detail: string;
  callbackNumber: string | null;
  callerNumber: string | null;
  language: Language;
  status: TicketStatus;
  channel: "voice" | "simulator";
}

export interface Reservation {
  slotId: string;
  ticketId: string;
}

export type TicketInput = Omit<Ticket, "id" | "createdAt" | "status" | "callerNumber"> &
  Partial<Pick<Ticket, "callerNumber">>;

export interface TicketStore {
  create(input: TicketInput, slotId?: string): Ticket;
  list(): Ticket[];
  get(id: string): Ticket | undefined;
  findLatestOpenByCaller(digits: string): Ticket | undefined;
  updateStatus(id: string, status: TicketStatus): Ticket | undefined;
  listReservations(): Reservation[];
  addReservation(reservation: Reservation): boolean;
}

export class SlotUnavailableError extends Error {}
export class TicketStorageError extends Error {}

export function isTicketStatus(value: unknown): value is TicketStatus {
  return (TICKET_STATUSES as readonly unknown[]).includes(value);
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

const MAX_RECORDS = 10_000;

interface TicketState {
  tickets: Ticket[];
  reservations: Reservation[];
}

function latest<T>(records: T[]): T[] {
  return records.slice(-MAX_RECORDS);
}

export class InMemoryTicketStore implements TicketStore {
  constructor(
    private idGen: () => string = () => makeTicketId(),
    private state: TicketState = { tickets: [], reservations: [] },
  ) {}

  protected commit(next: TicketState): void {
    this.state = next;
  }

  create(input: TicketInput, slotId?: string): Ticket {
    const { tickets, reservations } = this.state;
    if (slotId && reservations.some((entry) => entry.slotId === slotId)) {
      throw new SlotUnavailableError();
    }
    const ids = new Set([
      ...tickets.map((ticket) => ticket.id),
      ...reservations.map((reservation) => reservation.ticketId),
    ]);
    let id = this.idGen();
    while (ids.has(id)) id = makeTicketId();
    const ticket: Ticket = {
      ...input,
      callerNumber: input.callerNumber ?? null,
      id,
      createdAt: new Date().toISOString(),
      status: "open",
    };
    this.commit({
      tickets: latest([...tickets, ticket]),
      reservations: slotId ? latest([...reservations, { slotId, ticketId: id }]) : reservations,
    });
    return { ...ticket };
  }

  list(): Ticket[] {
    return this.state.tickets.map((ticket) => ({ ...ticket }));
  }

  get(id: string): Ticket | undefined {
    const ticket = this.state.tickets.find((entry) => entry.id === id);
    return ticket && { ...ticket };
  }

  findLatestOpenByCaller(number: string): Ticket | undefined {
    const digits = normalizeDigits(number);
    if (digits.length < 7 || digits.length > 15) return undefined;
    const suffix = digits.slice(-10);
    const found = this.state.tickets.reduce<Ticket | undefined>((latest, ticket) => {
      if (
        ticket.status === "done" ||
        (latest && Date.parse(ticket.createdAt) < Date.parse(latest.createdAt))
      )
        return latest;
      const matches = [ticket.callerNumber, ticket.callbackNumber].some(
        (number) => normalizeDigits(number).slice(-10) === suffix,
      );
      return matches ? ticket : latest;
    }, undefined);
    return found && { ...found };
  }

  updateStatus(id: string, status: TicketStatus): Ticket | undefined {
    const existing = this.get(id);
    if (!existing || existing.status === status) return existing;
    const ticket = { ...existing, status };
    this.commit({
      ...this.state,
      tickets: this.state.tickets.map((entry) => (entry.id === id ? ticket : entry)),
    });
    return { ...ticket };
  }

  listReservations(): Reservation[] {
    return this.state.reservations.map((reservation) => ({ ...reservation }));
  }

  addReservation(reservation: Reservation): boolean {
    const { reservations } = this.state;
    if (reservations.some((entry) => entry.slotId === reservation.slotId)) return false;
    this.commit({ ...this.state, reservations: latest([...reservations, { ...reservation }]) });
    return true;
  }
}

export function defaultTicketStorePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.TICKET_STORE_PATH?.trim() || join(env.HOME || ".", "data", "tickets.json");
}

function readTicketState(path: string): TicketState {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { tickets: [], reservations: [] };
    throw error;
  }
  try {
    const data = JSON.parse(content) as { tickets?: Ticket[]; reservations?: Reservation[] };
    if (
      !Array.isArray(data?.tickets) ||
      (data.reservations !== undefined && !Array.isArray(data.reservations))
    ) {
      throw new Error("Invalid ticket store");
    }
    const tickets = data.tickets.map((ticket) => {
      if (
        !ticket ||
        typeof ticket.id !== "string" ||
        typeof ticket.createdAt !== "string" ||
        !Number.isFinite(Date.parse(ticket.createdAt)) ||
        !Object.hasOwn(INTENT_TEAM, ticket.intent) ||
        typeof ticket.team !== "string" ||
        (ticket.urgency !== "normal" && ticket.urgency !== "high") ||
        typeof ticket.detail !== "string" ||
        (ticket.callbackNumber != null && typeof ticket.callbackNumber !== "string") ||
        (ticket.callerNumber != null && typeof ticket.callerNumber !== "string") ||
        !isTicketStatus(ticket.status ?? "open") ||
        (ticket.language !== "en" && ticket.language !== "hi") ||
        (ticket.channel !== "voice" && ticket.channel !== "simulator")
      ) {
        throw new Error("Invalid ticket record");
      }
      return {
        ...ticket,
        callerNumber: ticket.callerNumber ?? null,
        callbackNumber: ticket.callbackNumber ?? null,
        status: ticket.status ?? "open",
      };
    });
    const reservations = data.reservations ?? [];
    if (
      reservations.some(
        (entry) => !entry || typeof entry.slotId !== "string" || typeof entry.ticketId !== "string",
      )
    ) {
      throw new Error("Invalid reservation record");
    }
    return { tickets: latest(tickets), reservations: latest(reservations) };
  } catch {
    renameSync(path, `${path}.corrupt-${Date.now()}`);
    return { tickets: [], reservations: [] };
  }
}

/** Single-process store. Publish the new in-memory state after the file replacement succeeds. */
export class FileTicketStore extends InMemoryTicketStore {
  constructor(
    private path = defaultTicketStorePath(),
    idGen?: () => string,
  ) {
    super(idGen, readTicketState(path));
  }

  protected override commit(next: TicketState): void {
    const tmp = `${this.path}.${randomUUID()}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      renameSync(tmp, this.path);
    } catch (error) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // Preserve the original write error.
      }
      throw new TicketStorageError("Could not save tickets", { cause: error });
    }
    super.commit(next);
  }
}

/** "SV-AB12CD" -> "S V, A B 1 2 C D" for TTS readback. */
export function spellForSpeech(id: string): string {
  const [prefix, suffix] = id.split("-");
  const spell = (s: string) => s.split("").join(" ");
  return suffix ? `${spell(prefix ?? "")}, ${spell(suffix)}` : spell(id);
}
