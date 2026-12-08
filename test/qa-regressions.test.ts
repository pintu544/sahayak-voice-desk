import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent, type AgentReply } from "../src/agent.js";
import { detectIntent, detectYesNo, extractPhone } from "../src/intents.js";
import { RelayHandler } from "../src/relay.js";
import { InMemoryTicketStore } from "../src/tickets.js";

function freshAgent(maxTurns?: number) {
  return new Agent({
    store: new InMemoryTicketStore(() => "SV-QA0001"),
    maxTurns,
  });
}

test("malformed relay frames do not crash", async () => {
  const relay = new RelayHandler(freshAgent());
  await relay.handle({ type: "setup", callSid: 123, from: 456 });
  const out = await relay.handle({ type: "prompt", voicePrompt: 123, lang: 9, last: true });
  assert.ok(Array.isArray(out));
  assert.deepEqual(await relay.handle({ type: "dtmf", digit: 5 }), []);
});

test("wrong callback number can be corrected at confirm", async () => {
  const agent = freshAgent();
  const s = agent.startSession("q1", "simulator");
  await agent.handleTurn(s, "My order has not arrived yet, it was due yesterday");
  await agent.handleTurn(s, "1112223334");
  let r = await agent.handleTurn(s, "my correct number is 9876543210");
  assert.equal(r.stage, "await_confirm");
  assert.equal(s.callbackNumber, "9876543210");
  assert.equal(agent.store.list().length, 0);
  r = await agent.handleTurn(s, "yes");
  assert.equal(r.ticket?.callbackNumber, "9876543210");
});

test("confirm 'no' clears callback and does not reuse caller number", async () => {
  const agent = freshAgent();
  const s = agent.startSession("q2", "simulator", "+911112223334");
  await agent.handleTurn(s, "the product I bought is broken and not working");
  let r = await agent.handleTurn(s, "no");
  assert.equal(r.stage, "await_detail");
  r = await agent.handleTurn(s, "the mixer stopped working yesterday");
  assert.equal(r.stage, "await_callback");
});

test("DTMF counts toward turn cap and validates digits", async () => {
  const agent = freshAgent(3);
  const s = agent.startSession("q3", "voice");
  await agent.handleDtmf(s, "abcdefghij1");
  assert.equal(s.callbackNumber, null);
  let r = await agent.handleDtmf(s, "2");
  assert.equal(r.language, "hi");
  await agent.handleDtmf(s, "1");
  await agent.handleDtmf(s, "2");
  r = await agent.handleDtmf(s, "1");
  assert.equal(r.done, true);
});

test("DTMF 91-prefixed callback collects 12 digits; * clears", async () => {
  const agent = freshAgent();
  const s = agent.startSession("q4", "voice");
  await agent.handleTurn(s, "मुझे कॉल बैक चाहिए, ऑर्डर के बारे में");
  let r: AgentReply | undefined;
  for (const d of "9198765") r = await agent.handleDtmf(s, d);
  r = await agent.handleDtmf(s, "*");
  assert.equal(s.callbackNumber, null);
  for (const d of "919876543210") r = await agent.handleDtmf(s, d);
  assert.equal(r?.stage, "await_confirm");
  assert.equal(s.callbackNumber, "919876543210");
});

test("turn cap respects 'no' and creates no ticket", async () => {
  const agent = freshAgent(2);
  const s = agent.startSession("q5", "simulator", "+919876543210");
  await agent.handleTurn(s, "My order has not arrived yet, it was due yesterday");
  await agent.handleTurn(s, "still waiting for it");
  const r = await agent.handleTurn(s, "no");
  assert.equal(r.done, true);
  assert.equal(agent.store.list().length, 0);
});

test("keyword matching uses word boundaries", () => {
  assert.equal(detectIntent("I am frustrated").intent, "other");
  assert.equal(detectIntent("comfortable notebook").intent, "other");
  assert.equal(detectIntent("on the border").intent, "other");
});

test("yes/no negation handling", () => {
  assert.equal(detectYesNo("ok wait, that is not my number"), "no");
  assert.equal(detectYesNo("don't confirm yet"), "no");
  assert.equal(detectYesNo("no problem, yes that is correct"), "yes");
  assert.equal(detectYesNo("haan, koi problem nahi hai"), "yes");
});

test("phone parser prefers the real number run", () => {
  assert.equal(extractPhone("call at 5, my number is 9876543210"), "9876543210");
  assert.equal(extractPhone("wait one moment 9876543210"), "9876543210");
});

test("cancel exits without a ticket", async () => {
  const agent = freshAgent();
  const s = agent.startSession("q6", "simulator");
  const r = await agent.handleTurn(s, "please cancel this I do not need anything anymore thanks");
  assert.equal(r.done, true);
  assert.equal(agent.store.list().length, 0);
});
