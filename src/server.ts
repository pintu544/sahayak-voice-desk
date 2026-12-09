import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { Agent, welcomeBackGreeting } from "./agent.js";
import { type AppConfig, loadConfig } from "./config.js";
import { normalizeDigits, stripPhoneNumbers } from "./intents.js";
import { RelayHandler } from "./relay.js";
import { FileTicketStore, isTicketStatus, type Ticket, type TicketStore } from "./tickets.js";
import { buildTwiml, signedRelayUrl, validateTwilioSignature } from "./twiml.js";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "..", "public");

function maskedNumber(number: string | null): string | null {
  const digits = normalizeDigits(number);
  return digits ? `•••• ${digits.slice(-4)}` : null;
}

function ownerTicket(ticket: Ticket): Ticket {
  return {
    ...ticket,
    detail: stripPhoneNumbers(ticket.detail),
    callbackNumber: maskedNumber(ticket.callbackNumber),
    callerNumber: maskedNumber(ticket.callerNumber),
  };
}

export function createApp(
  config: AppConfig = loadConfig(),
  store: TicketStore = new FileTicketStore(config.ticketStorePath),
) {
  const agent = new Agent({ llm: config.llm, llmFallback: config.llmFallback, maxTurns: config.maxTurns, store });
  const adminAuth = Buffer.from(config.adminToken ? `Bearer ${config.adminToken}` : "");
  const hits = new Map<string, { count: number; reset: number }>();
  function rateLimit(ip: string): boolean {
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now > entry.reset) {
      hits.set(ip, { count: 1, reset: now + 60_000 });
      return true;
    }
    entry.count += 1;
    return entry.count <= 120;
  }

  function sendJson(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  }

  async function readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > 65_536) throw new Error("body too large");
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  function publicBase(req: IncomingMessage): string {
    if (config.publicBaseUrl) return config.publicBaseUrl;
    const proto = String(req.headers["x-forwarded-proto"] ?? "http").toLowerCase();
    return `${proto}://${req.headers.host ?? `localhost:${config.port}`}`;
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, { ok: true, service: "sahayak-voice-desk" });
      }
      if (req.method === "GET" && ["/", "/simulator", "/owner"].includes(url.pathname)) {
        const html = await readFile(
          join(publicDir, url.pathname === "/owner" ? "owner.html" : "index.html"),
          "utf8",
        );
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(html);
      }
      const ticketPath = req.method === "PATCH" && url.pathname.match(/^\/tickets\/([^/]+)$/);
      const listTickets = req.method === "GET" && url.pathname === "/tickets";
      if (listTickets || ticketPath) {
        res.setHeader("cache-control", "no-store");
        if (!adminAuth.length) return sendJson(res, 403, { error: "disabled" });
        const auth = Buffer.from(req.headers.authorization ?? "");
        if (auth.length !== adminAuth.length || !timingSafeEqual(auth, adminAuth))
          return sendJson(res, 401, { error: "unauthorized" });
        const forOwner = url.searchParams.get("view") === "owner";
        if (!ticketPath) {
          const tickets = store.list();
          return sendJson(res, 200, { tickets: forOwner ? tickets.map(ownerTicket) : tickets });
        }
        const raw = await readBody(req);
        let body: unknown;
        let id: string;
        try {
          body = JSON.parse(raw);
          id = decodeURIComponent(ticketPath[1]);
        } catch {
          return sendJson(res, 400, { error: "bad request" });
        }
        if (
          !body ||
          typeof body !== "object" ||
          !("status" in body) ||
          Object.keys(body).length !== 1 ||
          !isTicketStatus(body.status)
        ) {
          return sendJson(res, 400, { error: "bad status" });
        }
        const ticket = store.updateStatus(id, body.status);
        return ticket
          ? sendJson(res, 200, { ticket: forOwner ? ownerTicket(ticket) : ticket })
          : sendJson(res, 404, { error: "ticket not found" });
      }
      if (req.method === "POST" && url.pathname === "/simulate") {
        res.setHeader("cache-control", "no-store");
        if (!rateLimit(req.socket.remoteAddress ?? "?"))
          return sendJson(res, 429, { error: "rate limited" });
        const raw = await readBody(req);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw || "{}");
        } catch {
          return sendJson(res, 400, { error: "bad body" });
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          return sendJson(res, 400, { error: "bad body" });
        const body = parsed as Record<string, unknown>;
        for (const k of ["sessionId", "message", "lang", "dtmf", "callerNumber"]) {
          if (body[k] !== undefined && typeof body[k] !== "string")
            return sendJson(res, 400, { error: `bad ${k}` });
        }
        const sessionId = body.sessionId as string | undefined;
        const existing = sessionId ? agent.getSession(sessionId) : undefined;
        let session = existing && existing.channel === "simulator" ? existing : undefined;
        if (!session) {
          session = agent.startSession(
            `sim-${randomUUID()}`,
            "simulator",
            body.callerNumber as string | undefined,
          );
          if (!body.message && !body.dtmf) {
            const greet = agent.greeting(session);
            return sendJson(res, 200, { sessionId: session.id, ...greet });
          }
        }
        const reply = body.dtmf
          ? await agent.handleDtmf(session, body.dtmf as string)
          : await agent.handleTurn(
              session,
              (body.message as string) ?? "",
              body.lang as string | undefined,
            );
        return sendJson(res, 200, { sessionId: session.id, ...reply });
      }
      if (url.pathname === "/twiml" && (req.method === "POST" || req.method === "GET")) {
        const raw = req.method === "POST" ? await readBody(req) : "";
        const params = Object.fromEntries(new URLSearchParams(raw));
        if (config.twilioAuthToken) {
          const signature = req.headers["x-twilio-signature"] as string | undefined;
          const fullUrl = `${publicBase(req)}${url.pathname}${url.search}`;
          if (!validateTwilioSignature(fullUrl, params, signature, config.twilioAuthToken)) {
            res.writeHead(403, { "content-type": "text/plain" });
            return res.end("Invalid signature");
          }
        }
        const base = publicBase(req);
        const wsUrl = `${base.replace(/^http/, "ws")}/relay`;
        const returningTicket = store.findLatestOpenByCaller(normalizeDigits(params.From));
        res.writeHead(200, { "content-type": "text/xml", "cache-control": "no-store" });
        return res.end(
          buildTwiml({
            websocketUrl: wsUrl,
            welcomeGreeting: returningTicket ? welcomeBackGreeting(returningTicket) : undefined,
            welcomeLanguage: returningTicket?.language === "hi" ? "hi-IN" : undefined,
          }),
        );
      }
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("Not found");
    } catch (err) {
      console.error("request error", err instanceof Error ? err.message : err);
      return sendJson(res, 500, { error: "internal" });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/relay") {
      socket.destroy();
      return;
    }
    if (config.twilioAuthToken) {
      const signature = req.headers["x-twilio-signature"] as string | undefined;
      // Twilio signs the wss:// URL from TwiML, not the https base.
      const fullUrl = signedRelayUrl(publicBase(req), `${url.pathname}${url.search}`);
      if (!validateTwilioSignature(fullUrl, {}, signature, config.twilioAuthToken)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const send = (msg: unknown) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
      };
      const handler = new RelayHandler(agent, (m) => console.log(m), { emit: send });
      ws.on("close", () => handler.dispose());
      ws.on("message", async (data) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(data.toString());
        } catch {
          return;
        }
        try {
          const outbound = await handler.handle(parsed);
          for (const msg of outbound) send(msg);
        } catch (err) {
          console.error("relay handler error", err instanceof Error ? err.message : err);
        }
      });
    });
  });

  return { server, agent, config };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadConfig();
  const { server } = createApp(config);
  server.listen(config.port, () => {
    console.log(
      `sahayak-voice-desk listening on :${config.port} ` +
        `(llm=${config.llm ? "on" : "off"}, signature=${config.twilioAuthToken ? "on" : "off"})`,
    );
  });
}
