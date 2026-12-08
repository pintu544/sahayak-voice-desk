import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Agent } from "../src/agent.js";
import { loadConfig } from "../src/config.js";
import { orchestrateWithLlm } from "../src/llm.js";
import { RelayHandler, type RelayOutbound } from "../src/relay.js";
import { createApp } from "../src/server.js";
import {
  FileTicketStore,
  InMemoryTicketStore,
  type TicketInput,
  type TicketStore,
} from "../src/tickets.js";
import { serviceSlots } from "../src/tools.js";
import { buildTwiml } from "../src/twiml.js";

function fakeScheduler() {
  const pending = new Map<() => void, number>();
  return {
    schedule(fn: () => void, ms: number) {
      pending.set(fn, ms);
      return () => {
        pending.delete(fn);
      };
    },
    fire(ms: number) {
      const entry = [...pending].find(([, delay]) => delay === ms);
      assert.ok(entry, `expected a timer for ${ms}ms`);
      pending.delete(entry[0]);
      entry[0]();
    },
    pending,
  };
}

function spoken(out: RelayOutbound[]) {
  return out.flatMap((msg) => (msg.type === "text" ? [msg.token] : [])).join("");
}

test("TwiML enables echo filtering and speech hints and escapes a welcome override", () => {
  const xml = buildTwiml({
    websocketUrl: "wss://example.com/relay",
    businessName: "A & B",
    welcomeGreeting: 'Welcome back, "friend".',
  });
  assert.match(xml, /echoPromptFiltering="true"/);
  assert.match(
    xml,
    /hints="A &amp; B,Sahayak,tracking ID,order,booking,complaint,callback,[^"]*कल सुबह/,
  );
  assert.match(xml, /welcomeGreeting="Welcome back, &quot;friend&quot;."/);
});

test("relay ignores normalized echo without consuming a caller turn", async () => {
  const agent = new Agent();
  const relay = new RelayHandler(agent);
  await relay.handle({ type: "setup", callSid: "echo" });
  const reply = await relay.handle({ type: "prompt", voicePrompt: "booking" });
  const echo = spoken(reply).toUpperCase().replace(/[?.,]/g, "");
  assert.deepEqual(await relay.handle({ type: "prompt", voicePrompt: echo, last: true }), []);
  assert.equal(agent.getSession("echo")?.turns, 1);
  assert.ok(spoken(await relay.handle({ type: "prompt", voicePrompt: "Friday at noon" })));
  relay.dispose();
});

test("silence reprompts twice at the same stage then ends with no ticket", async () => {
  const clock = fakeScheduler();
  const out: RelayOutbound[] = [];
  const agent = new Agent();
  const relay = new RelayHandler(agent, undefined, {
    scheduler: clock.schedule,
    emit: (msg) => out.push(msg),
  });
  await relay.handle({ type: "setup", callSid: "silence" });
  await relay.handle({
    type: "prompt",
    voicePrompt: "My order has not arrived yet, it was due yesterday",
  });
  clock.fire(12_000);
  assert.match(
    spoken(out),
    /Are you still there\?.*callback number.*Press 1 for English or 2 for Hindi/,
  );
  assert.equal(agent.getSession("silence")?.stage, "await_callback");
  const first = spoken(out);
  out.length = 0;
  clock.fire(12_000);
  assert.ok(spoken(out).length < first.length);
  assert.match(spoken(out), /Press 1 for English or 2 for Hindi/);
  assert.equal(agent.getSession("silence")?.stage, "await_callback");
  out.length = 0;
  clock.fire(12_000);
  assert.match(spoken(out), /Thank you for calling/);
  assert.equal(out.at(-1)?.type, "end");
  assert.equal(agent.store.list().length, 0);
  assert.equal(clock.pending.size, 0);
});

test("input resets silence, keypad shortcut works during callback, and interrupt prefixes only the next reply", async () => {
  const clock = fakeScheduler();
  const out: RelayOutbound[] = [];
  const agent = new Agent();
  const relay = new RelayHandler(agent, undefined, {
    silenceMs: 5000,
    scheduler: clock.schedule,
    emit: (msg) => out.push(msg),
  });
  await relay.handle({ type: "setup", callSid: "barge" });
  await relay.handle({
    type: "prompt",
    voicePrompt: "My order has not arrived yet, it was due yesterday",
  });
  clock.fire(5000);
  assert.match(spoken(await relay.handle({ type: "dtmf", digit: "2" })), /फोन नंबर/);
  assert.equal(agent.getSession("barge")?.callbackNumber, null);
  out.length = 0;
  clock.fire(5000);
  assert.match(spoken(out), /कॉल बैक नंबर बोलें/);
  await relay.handle({ type: "interrupt", utteranceUntilInterrupt: "private text" });
  assert.deepEqual([...clock.pending.values()], [5000]);
  assert.match(
    spoken(await relay.handle({ type: "prompt", voicePrompt: "९८७६५४३२१०" })),
    /^माफ़ कीजिए।/,
  );
  assert.doesNotMatch(
    spoken(await relay.handle({ type: "prompt", voicePrompt: "क्या?" })),
    /माफ़ कीजिए/,
  );
  relay.dispose();
  assert.equal(clock.pending.size, 0);
});

test("slow LLM turn emits one filler in the caller's language before final tokens", async () => {
  const clock = fakeScheduler();
  const out: RelayOutbound[] = [];
  const logs: string[] = [];
  let finish!: (response: Response) => void;
  const agent = new Agent({
    llm: { apiKey: "test", baseUrl: "https://llm.example/v1", model: "demo" },
    fetchFn: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const relay = new RelayHandler(agent, (msg) => logs.push(msg), {
    scheduler: clock.schedule,
    emit: (msg) => out.push(msg),
  });
  await relay.handle({ type: "setup", callSid: "filler" });
  const turn = relay.handle({ type: "prompt", voicePrompt: "कुछ मदद कीजिए" });
  await Promise.resolve();
  clock.fire(700);
  assert.deepEqual(out, [
    { type: "text", token: "कृपया एक क्षण रुकिए। ", last: false, lang: "hi-IN" },
  ]);
  finish(Response.json({ choices: [{ message: { content: '{"intent":"other"}' } }] }));
  assert.ok((await turn).some((msg) => msg.type === "text" && msg.last));
  assert.match(logs.at(-1) ?? "", /^relay turn latency_ms=\d+$/);
  relay.dispose();
});

test("an interrupt aborts a pending fetch and a replacement Hindi turn can reply", async () => {
  const clock = fakeScheduler();
  let abandoned!: AbortSignal;
  const out: RelayOutbound[] = [];
  const agent = new Agent({
    llm: { apiKey: "test", baseUrl: "https://llm.example/v1", model: "demo" },
    fetchFn: async (_url, init) => {
      abandoned = init?.signal as AbortSignal;
      return new Promise(() => {});
    },
  });
  const relay = new RelayHandler(agent, undefined, {
    scheduler: clock.schedule,
    emit: (msg) => out.push(msg),
  });
  await relay.handle({ type: "setup", callSid: "abandoned" });
  const pending = relay.handle({ type: "prompt", voicePrompt: "Help please" });
  await Promise.resolve();
  clock.fire(700);
  await relay.handle({ type: "interrupt" });
  assert.equal(abandoned.aborted, true);
  assert.deepEqual(await pending, []);
  const next = await relay.handle({ type: "prompt", voicePrompt: "दुकान का समय और पता बताइए" });
  assert.match(spoken(next), /^माफ़ कीजिए।/);
  assert.equal(out.length, 1);
  relay.dispose();
});

test("reconnection replays the terminal handoff without making another ticket", async () => {
  const agent = new Agent();
  const original = new RelayHandler(agent);
  const setup = { type: "setup", callSid: "reconnect", from: "+919876543210" };
  await original.handle(setup);
  await original.handle({
    type: "prompt",
    voicePrompt: "The product I bought is broken and not working",
  });
  const final = await original.handle({ type: "prompt", voicePrompt: "yes" });
  original.dispose();
  const recovered = new RelayHandler(agent);
  const replayed = await recovered.handle(setup);
  assert.deepEqual(replayed.at(-1), final.at(-1));
  assert.match(spoken(replayed), /tracking ID/);
  assert.equal(agent.store.list().length, 1);
  recovered.dispose();
});

const llm = { apiKey: "test", baseUrl: "https://llm.example/v1", model: "demo" };

function llmReply(message: object) {
  return Response.json({ choices: [{ message }] });
}

function toolReply(name: string, args: unknown) {
  return llmReply({
    tool_calls: [{ type: "function", function: { name, arguments: JSON.stringify(args) } }],
  });
}

test("LLM sends five tool definitions and executes a read in the caller's language", async () => {
  const agent = new Agent({
    llm,
    fetchFn: async (_url, init) => {
      const body = JSON.parse(init?.body as string);
      assert.equal(body.tool_choice, "auto");
      assert.equal(body.tools.length, 5);
      assert.match(body.messages[0].content, /Hindi/);
      return toolReply("lookup_order", { orderId: "ORD-1002" });
    },
  });
  const session = agent.startSession("llm-read", "voice");
  const reply = await agent.handleTurn(session, "मेरा पार्सल देखिए");
  assert.match(reply.text, /ऑर्डर ORD-1002.*कल पहुँचने.*टिकट/);
  assert.equal(reply.stage, "await_ticket_offer");
  assert.equal(agent.store.list().length, 0);
});

test("LLM staged escalation has no side effect until callback and explicit confirmation", async () => {
  const agent = new Agent({
    llm,
    fetchFn: async () => toolReply("escalate_human", { detail: "Needs help with a damaged item" }),
  });
  const session = agent.startSession("llm-write", "simulator");
  assert.equal((await agent.handleTurn(session, "Someone should help me")).stage, "await_callback");
  assert.equal((await agent.handleTurn(session, "9876543210")).stage, "await_confirm");
  assert.equal(agent.store.list().length, 0);
  assert.equal(agent.store.listReservations().length, 0);
  const reply = await agent.handleTurn(session, "yes");
  assert.equal(reply.ticket?.intent, "human_handoff");
  assert.equal(reply.ticket?.team, "owner");
  assert.equal(reply.ticket?.urgency, "high");
});

test("LLM reservation stages its actual slot label and saves only on confirmation", async () => {
  const agent = new Agent({
    llm,
    fetchFn: async () => toolReply("reserve_slot", { slotLabel: "tomorrow at 12 PM" }),
  });
  const session = agent.startSession("llm-slot", "voice", "+14155550123");
  assert.equal((await agent.handleTurn(session, "Can you fit me in?")).stage, "await_confirm");
  assert.match(session.detail ?? "", /tomorrow at 12 PM/);
  assert.equal(agent.store.listReservations().length, 0);
  assert.equal(agent.store.list().length, 0);
  assert.match((await agent.handleTurn(session, "yes")).ticket?.detail ?? "", /tomorrow at 12 PM/);
  assert.equal(agent.store.listReservations().length, 1);
});

test("unexpected tool names, invalid arguments, and HTTP errors use the deterministic path", async () => {
  const invalid = [
    () => toolReply("toString", {}),
    () => toolReply("create_ticket", { intent: "complaint", detail: 12, urgency: "normal" }),
    () =>
      toolReply("create_ticket", {
        intent: "complaint",
        detail: "x".repeat(241),
        urgency: "normal",
      }),
    () => new Response(null, { status: 429 }),
  ];
  const text = "My package needs a signature from someone";
  const baseline = new Agent();
  const expected = await baseline.handleTurn(baseline.startSession("baseline", "voice"), text);
  for (const response of invalid) {
    const agent = new Agent({ llm, fetchFn: async () => response() });
    const session = agent.startSession("malformed-tool", "voice");
    assert.deepEqual(await agent.handleTurn(session, text), expected);
    assert.equal(agent.store.list().length, 0);
  }
});

test("off-script text strips URLs and phone numbers, stays short, and offers a ticket", async () => {
  const agent = new Agent({
    llm,
    fetchFn: async () =>
      llmReply({
        content: `I can check. https://example.com/catalog or example.org. Call +91 (987) 654-3210 or nine eight seven six five four three two one zero. ${"A longer answer. ".repeat(30)}`,
      }),
  });
  const reply = await agent.handleTurn(
    agent.startSession("info", "voice"),
    "Do you stock ceramic pots?",
  );
  assert.equal(reply.stage, "await_ticket_offer");
  assert.doesNotMatch(reply.text, /example|987|3210|nine eight/);
  assert.ok(reply.text.split(" Would you like")[0].length <= 280);
  assert.match(reply.text, /Would you like me to create a ticket/);
});

test("LLM deadline also bounds a fetch implementation that ignores abort", async () => {
  let signal: AbortSignal | null | undefined;
  const action = await orchestrateWithLlm(
    "Help",
    "",
    llm,
    async (_url, init) => {
      signal = init?.signal;
      return new Promise(() => {});
    },
    undefined,
    10,
  );
  assert.equal(action, null);
  assert.equal(signal?.aborted, true);
});

test("spoken order and ticket IDs work without an LLM key and return only status information", async () => {
  const store = new InMemoryTicketStore(() => "SV-AB23CD");
  store.create({
    intent: "complaint",
    team: "support",
    urgency: "normal",
    detail: "Private repair notes",
    callbackNumber: "9876543210",
    language: "en",
    channel: "voice",
  });
  const agent = new Agent({ store });
  const session = agent.startSession("lookup", "simulator");
  assert.match(
    (await agent.handleTurn(session, "order one zero zero one")).text,
    /ORD-1001.*out for delivery/,
  );
  assert.match((await agent.handleTurn(session, "ORD-1004")).text, /has been delivered/);
  const reply = await agent.handleTurn(session, "ticket S V A B two three C D");
  assert.match(reply.text, /S V, A B 2 3 C D is open with our support team/);
  assert.doesNotMatch(reply.text, /Private repair notes|9876543210/);
  assert.match((await agent.handleTurn(session, "मेरा टिकट SV-AB23CD")).text, /खुला.*सहायता/);
});

test("two staged bookings cannot double-book and an alternate slot can be confirmed", async () => {
  const agent = new Agent();
  const first = agent.startSession("book-a", "voice", "+919876543210");
  const second = agent.startSession("book-b", "voice", "+919876543211");
  const request = "I want to book a service visit tomorrow morning.";
  for (const session of [first, second]) {
    const staged = await agent.handleTurn(session, request);
    assert.equal(staged.stage, "await_confirm");
    assert.match(staged.text, /tomorrow at 10 AM/);
  }
  assert.equal(agent.store.listReservations().length, 0);
  assert.equal(agent.store.list().length, 0);
  assert.match((await agent.handleTurn(first, "yes")).text, /reserved for tomorrow at 10 AM/);
  const collision = await agent.handleTurn(second, "yes");
  assert.equal(collision.stage, "await_detail");
  assert.match(collision.text, /no longer available.*12 PM/);
  assert.equal(agent.store.list().length, 1);
  const alternate = await agent.handleTurn(second, "12 PM");
  assert.equal(alternate.stage, "await_confirm");
  assert.match(alternate.text, /12 PM/);
  await agent.handleTurn(second, "yes");
  assert.equal(agent.store.list().length, 2);
  assert.equal(agent.store.listReservations().length, 2);
  assert.ok(serviceSlots().every((slot) => Date.parse(slot.id) > Date.now()));
});

test("turn cap on a staged write without a yes ends without a ticket or reservation", async () => {
  const agent = new Agent({ maxTurns: 1 });
  const session = agent.startSession("capped-slot", "voice", "+919876543210");
  assert.equal(
    (await agent.handleTurn(session, "Book a service visit tomorrow morning")).stage,
    "await_confirm",
  );
  assert.equal((await agent.handleTurn(session, "maybe")).done, true);
  assert.equal(agent.store.list().length, 0);
  assert.equal(agent.store.listReservations().length, 0);
});

test("asking to repeat the confirmation does not commit a slot", async () => {
  const agent = new Agent();
  const session = agent.startSession("repeat", "voice", "+919876543210");
  await agent.handleTurn(session, "Book a service visit tomorrow afternoon");
  const reply = await agent.handleTurn(session, "Can you confirm the time again?");
  assert.equal(reply.stage, "await_confirm");
  assert.equal(agent.store.list().length, 0);
  assert.equal(agent.store.listReservations().length, 0);
});

test("an order reference does not interrupt an active complaint", async () => {
  const agent = new Agent();
  const session = agent.startSession("complaint", "voice", "+919876543210");
  await agent.handleTurn(session, "Complaint");
  assert.equal(
    (await agent.handleTurn(session, "My blender from order 1001 was broken when it arrived"))
      .stage,
    "await_confirm",
  );
  assert.equal((await agent.handleTurn(session, "yes")).ticket?.intent, "complaint");
});

test("an LLM plain reply cannot claim a requested slot was booked", async () => {
  const agent = new Agent({
    llm,
    fetchFn: async () =>
      llmReply({ content: "Your appointment is booked and a callback is confirmed." }),
  });
  const session = agent.startSession("plain-action", "voice");
  const reply = await agent.handleTurn(
    session,
    "Could you book me a service visit at seven tomorrow?",
  );
  assert.doesNotMatch(reply.text, /appointment is booked/);
  assert.equal(reply.stage, "await_callback");
  assert.equal(agent.store.list().length, 0);
});

const ticketInput: TicketInput = {
  intent: "complaint",
  team: "support",
  urgency: "normal",
  detail: "Private repair notes",
  callbackNumber: "9876543210",
  callerNumber: "+14155550123",
  language: "en",
  channel: "voice",
};

async function tempStorePath(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "sahayak-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "tickets.json");
}

test("file store preserves tickets, status and reservations across instances", async (t) => {
  const path = await tempStorePath(t);
  const slotId = serviceSlots()[0].id;
  const store = new FileTicketStore(path);
  const ticket = store.create(ticketInput, slotId);
  const second = new FileTicketStore(path);
  assert.deepEqual(second.get(ticket.id), ticket);
  assert.deepEqual(second.listReservations(), [{ slotId, ticketId: ticket.id }]);
  assert.equal(second.addReservation({ slotId, ticketId: ticket.id }), false);
  assert.equal(second.updateStatus(ticket.id, "in_progress")?.status, "in_progress");
  assert.equal(new FileTicketStore(path).get(ticket.id)?.status, "in_progress");
});

test("file store reads a legacy record and quarantines corrupt JSON", async (t) => {
  const path = await tempStorePath(t);
  await writeFile(
    path,
    JSON.stringify({
      tickets: [
        {
          ...ticketInput,
          callerNumber: undefined,
          id: "SV-LEGACY",
          createdAt: new Date().toISOString(),
          status: "open",
        },
      ],
    }),
  );
  const legacy = new FileTicketStore(path);
  assert.equal(legacy.get("SV-LEGACY")?.callerNumber, null);
  assert.deepEqual(legacy.listReservations(), []);
  await writeFile(path, "{truncated");
  const repaired = new FileTicketStore(path);
  assert.deepEqual(repaired.list(), []);
  const files = await readdir(join(path, ".."));
  const quarantine = files.find((file) => /^tickets\.json\.corrupt-\d+$/.test(file));
  assert.ok(quarantine);
  assert.equal(await readFile(join(path, "..", quarantine), "utf8"), "{truncated");
  assert.equal(repaired.create(ticketInput).status, "open");
  assert.equal(new FileTicketStore(path).list().length, 1);
});

test("a failed atomic write never publishes a ticket or a reservation and can be retried", async (t) => {
  const path = await tempStorePath(t);
  const store = new FileTicketStore(path);
  const agent = new Agent({ store });
  const session = agent.startSession("disk-failure", "voice", ticketInput.callerNumber);
  await agent.handleTurn(session, "Book a service visit tomorrow morning");
  await mkdir(path);
  const failure = await agent.handleTurn(session, "yes");
  assert.equal(failure.stage, "await_confirm");
  assert.match(failure.text, /couldn't save/);
  assert.equal(store.list().length, 0);
  assert.equal(store.listReservations().length, 0);
  await rm(path, { recursive: true });
  assert.ok((await agent.handleTurn(session, "yes")).ticket);
  assert.equal(new FileTicketStore(path).listReservations().length, 1);
});

async function appUrl(t: TestContext, store: TicketStore, env: NodeJS.ProcessEnv = {}) {
  const { server } = createApp(loadConfig(env), store);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  );
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("owner page loads and both the ticket list and status changes require admin auth", async (t) => {
  const store = new InMemoryTicketStore();
  const ticket = store.create({
    ...ticketInput,
    detail: "Callback is nine eight seven six five four three two one zero.",
  });
  const base = await appUrl(t, store, { ADMIN_TOKEN: "owner-test-token" });
  assert.match(await (await fetch(`${base}/owner`)).text(), /type="password"/);
  assert.equal((await fetch(`${base}/tickets`)).status, 401);
  const auth = { Authorization: "Bearer owner-test-token", "content-type": "application/json" };
  const patch = (id: string, body: string, headers?: Record<string, string>) =>
    fetch(`${base}/tickets/${id}`, { method: "PATCH", headers, body });
  assert.equal((await patch(ticket.id, '{"status":"done"}')).status, 401);
  assert.equal(store.get(ticket.id)?.status, "open");
  for (const invalid of [
    '{"status":"invalid"}',
    "[]",
    "null",
    '{"status":"done","detail":"edited"}',
    "{",
  ]) {
    assert.equal((await patch(ticket.id, invalid, auth)).status, 400);
  }
  assert.equal((await patch("missing", '{"status":"done"}', auth)).status, 404);
  const res = await patch(ticket.id, '{"status":"done"}', auth);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(store.get(ticket.id)?.status, "done");
  assert.deepEqual(await res.json(), { ticket: store.get(ticket.id) });
  const listed = await fetch(`${base}/tickets`, { headers: auth });
  assert.deepEqual(await listed.json(), { tickets: store.list() });
  const masked = await fetch(`${base}/tickets?view=owner`, { headers: auth });
  const ownerData = await masked.text();
  assert.match(ownerData, /•••• 3210/);
  assert.match(ownerData, /•••• 0123/);
  assert.doesNotMatch(ownerData, /9876543210|nine eight seven|4155550123/);
});

test("English and Hindi returning sessions remember language and greet with only tracking status", async () => {
  const store = new InMemoryTicketStore();
  const english = store.create(ticketInput);
  const hindi = store.create({
    ...ticketInput,
    language: "hi",
    team: "bookings",
    intent: "booking",
    callbackNumber: "9812345678",
    callerNumber: "+919999999999",
  });
  store.updateStatus(hindi.id, "in_progress");
  const agent = new Agent({ store });
  const en = agent.startSession("en-return", "voice", "415 555 0123");
  assert.equal(en.returningTicket?.id, english.id);
  assert.match(agent.greeting(en).text, /^Welcome back.*open with our support team/);
  const hi = agent.startSession("hi-return", "simulator", "+91 ९८१२३४५६७८");
  const greeting = agent.greeting(hi);
  assert.equal(hi.returningTicket?.id, hindi.id);
  assert.equal(greeting.language, "hi");
  assert.equal(greeting.stage, "await_intent");
  assert.equal(greeting.ticket, null);
  assert.match(greeting.text, /^फिर से स्वागत है।.*S V,.*कार्रवाई जारी.*बुकिंग/);
  assert.doesNotMatch(greeting.text, /Private repair notes|9812345678|urgent/);
  assert.equal((await agent.handleTurn(hi, hindi.id)).language, "hi");
  assert.match((await agent.handleTurn(hi, "मेरा ऑर्डर 1001 देखिए")).text, /ऑर्डर ORD-1001/);
  const newer = store.create({ ...ticketInput, team: "orders" });
  assert.equal(store.findLatestOpenByCaller("919876543210")?.id, newer.id);
  store.updateStatus(newer.id, "done");
  assert.equal(store.findLatestOpenByCaller("919876543210")?.id, english.id);
  store.updateStatus(english.id, "done");
  assert.equal(
    agent.startSession("closed-return", "voice", "9876543210").returningTicket,
    undefined,
  );
});

test("signed TwiML and simulator use the same returning greeting in both languages", async (t) => {
  const store = new InMemoryTicketStore();
  const english = store.create(ticketInput);
  const hindi = store.create({
    ...ticketInput,
    language: "hi",
    callerNumber: "+919812345678",
    callbackNumber: null,
  });
  const token = "signature-test-token";
  const base = await appUrl(t, store, { TWILIO_AUTH_TOKEN: token });
  const url = `${base}/twiml`;
  const unsigned = await fetch(url, { method: "POST", body: "From=4155550123" });
  assert.equal(unsigned.status, 403);
  for (const [number, ticket, greetingPrefix] of [
    ["4155550123", english, "Welcome back."],
    ["9812345678", hindi, "फिर से स्वागत है।"],
  ] as const) {
    const signature = createHmac("sha1", token).update(`${url}From${number}`).digest("base64");
    const xml = await (
      await fetch(url, {
        method: "POST",
        headers: { "x-twilio-signature": signature },
        body: new URLSearchParams({ From: number }),
      })
    ).text();
    const response = await fetch(`${base}/simulate`, {
      method: "POST",
      body: JSON.stringify({ callerNumber: number }),
    });
    assert.equal(response.status, 200);
    const sim = (await response.json()) as { text: string; language: string; ticket: unknown };
    assert.ok(sim.text.startsWith(greetingPrefix));
    assert.ok(xml.includes(`welcomeGreeting="${sim.text}"`));
    assert.ok(
      xml.includes(ticket.language === "hi" ? 'ttsLanguage="hi-IN"' : 'ttsLanguage="multi"'),
    );
    assert.equal(sim.language, ticket.language);
    assert.equal(sim.ticket, null);
    assert.doesNotMatch(xml, /Private repair notes|9876543210/);
  }
  const invalid = await fetch(`${base}/simulate`, {
    method: "POST",
    body: '{"callerNumber":123}',
  });
  assert.equal(invalid.status, 400);
});
