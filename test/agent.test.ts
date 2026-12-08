import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent } from "../src/agent.js";
import { detectIntent, extractPhone } from "../src/intents.js";
import { detectLanguage } from "../src/language.js";
import { InMemoryTicketStore, spellForSpeech } from "../src/tickets.js";

function freshAgent() {
  return new Agent({ store: new InMemoryTicketStore(() => "SV-TEST42") });
}

test("language detection: English, Devanagari Hindi, Hinglish", () => {
  assert.equal(detectLanguage("My order has not arrived"), "en");
  assert.equal(detectLanguage("मेरा ऑर्डर नहीं आया"), "hi");
  assert.equal(detectLanguage("Mujhe booking chahiye kal ke liye"), "hi");
  assert.equal(detectLanguage("hello", "hi"), "hi");
  assert.equal(detectLanguage("hello", "en-US"), "en");
});

test("intent detection across languages", () => {
  assert.equal(detectIntent("where is my delivery").intent, "order_status");
  assert.equal(detectIntent("मुझे शिकायत करनी है").intent, "complaint");
  assert.equal(detectIntent("table book karna hai").intent, "booking");
  assert.equal(detectIntent("talk to a human please").intent, "human_handoff");
  assert.equal(detectIntent("xyzzy").intent, "other");
});

test("phone extraction from digits and spoken words", () => {
  assert.equal(extractPhone("98765 43210"), "9876543210");
  assert.equal(extractPhone("nine eight seven six five four three two one zero"), "9876543210");
  assert.equal(extractPhone("नौ आठ सात छह पाँच चार तीन दो एक शून्य"), "9876543210");
  assert.equal(extractPhone("call me later"), null);
});

test("English flow: intent -> callback -> confirm -> ticket + readback", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s1", "simulator");
  let r = await agent.handleTurn(s, "My order has not arrived yet, it was due yesterday");
  assert.equal(r.stage, "await_callback");
  r = await agent.handleTurn(s, "98765 43210");
  assert.equal(r.stage, "await_confirm");
  assert.match(r.text, /9 8 7 6 5 4 3 2 1 0/);
  r = await agent.handleTurn(s, "yes correct");
  assert.equal(r.done, true);
  assert.equal(r.ticket?.id, "SV-TEST42");
  assert.equal(r.ticket?.team, "orders");
  assert.match(r.text, /S V, T E S T 4 2/);
  assert.equal(agent.store.list().length, 1);
});

test("Hindi flow replies in Hindi and creates ticket", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s2", "simulator");
  let r = await agent.handleTurn(s, "मेरा ऑर्डर अभी तक नहीं आया, कल आना था");
  assert.equal(r.language, "hi");
  assert.equal(r.stage, "await_callback");
  r = await agent.handleTurn(s, "9876543210");
  assert.equal(r.stage, "await_confirm");
  assert.equal(r.language, "hi"); // digit-only turn must not flip language
  assert.match(r.text, /पुष्टि/);
  r = await agent.handleTurn(s, "हाँ ठीक है");
  assert.equal(r.done, true);
  assert.equal(r.language, "hi");
  assert.match(r.text, /ट्रैकिंग आईडी/);
});

test("Hinglish booking with clarifying question", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s3", "simulator");
  let r = await agent.handleTurn(s, "booking chahiye");
  assert.equal(r.language, "hi");
  assert.equal(r.stage, "await_detail");
  r = await agent.handleTurn(s, "kal subah 10 baje, 4 logon ke liye table");
  assert.equal(r.stage, "await_callback");
  r = await agent.handleTurn(s, "9812345678");
  r = await agent.handleTurn(s, "haan");
  assert.equal(r.ticket?.intent, "booking");
  assert.equal(r.ticket?.team, "bookings");
});

test("confirmation 'no' re-asks detail, no ticket created", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s4", "simulator", "+919876543210");
  let r = await agent.handleTurn(s, "the product I bought is broken and not working");
  assert.equal(r.stage, "await_confirm"); // caller number reused
  r = await agent.handleTurn(s, "no, that is wrong");
  assert.equal(r.stage, "await_detail");
  assert.equal(agent.store.list().length, 0);
});

test("hours question answered, ticket declined, polite close", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s5", "simulator");
  let r = await agent.handleTurn(s, "What are your timings and address?");
  assert.equal(r.stage, "await_ticket_offer");
  assert.match(r.text, /9 in the morning/);
  r = await agent.handleTurn(s, "no thanks");
  assert.equal(r.done, true);
  assert.equal(agent.store.list().length, 0);
});

test("human handoff creates high-urgency owner ticket", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s6", "simulator", "+919812345678");
  let r = await agent.handleTurn(s, "I want to talk to a human, this is urgent");
  r = await agent.handleTurn(s, "billing dispute about yesterday");
  if (r.stage === "await_confirm") r = await agent.handleTurn(s, "yes");
  assert.equal(r.ticket?.team, "owner");
  assert.equal(r.ticket?.urgency, "high");
});

test("DTMF 2 forces Hindi; DTMF digits collect callback number", async () => {
  const agent = freshAgent();
  const s = agent.startSession("s7", "voice");
  let r = await agent.handleDtmf(s, "2");
  assert.equal(r.language, "hi");
  r = await agent.handleTurn(s, "मुझे कॉल बैक चाहिए, ऑर्डर के बारे में");
  assert.equal(r.stage, "await_callback");
  for (const d of "9876543210") r = await agent.handleDtmf(s, d);
  assert.equal(r.stage, "await_confirm");
  assert.equal(s.callbackNumber, "9876543210");
});

test("spellForSpeech separates characters", () => {
  assert.equal(spellForSpeech("SV-AB12CD"), "S V, A B 1 2 C D");
});
