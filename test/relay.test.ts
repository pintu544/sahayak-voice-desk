import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { Agent } from "../src/agent.js";
import { classifyWithLlm } from "../src/llm.js";
import { RelayHandler, sentenceTokens } from "../src/relay.js";
import { InMemoryTicketStore } from "../src/tickets.js";
import { buildTwiml, signedRelayUrl, validateTwilioSignature } from "../src/twiml.js";

test("TwiML pins multi-mode providers and both languages", () => {
  const twiml = buildTwiml({ websocketUrl: "wss://example.com/relay" });
  assert.match(twiml, /<ConversationRelay url="wss:\/\/example\.com\/relay"/);
  assert.match(twiml, /transcriptionLanguage="multi" transcriptionProvider="Deepgram"/);
  assert.match(twiml, /ttsLanguage="multi" ttsProvider="ElevenLabs"/);
  assert.match(twiml, /<Language code="en-IN"/);
  assert.match(twiml, /<Language code="hi-IN"/);
  assert.match(twiml, /dtmfDetection="true"/);
});

test("relay protocol: setup -> prompt -> text tokens -> end with ticket", async () => {
  const agent = new Agent({ store: new InMemoryTicketStore(() => "SV-RELAY1") });
  const relay = new RelayHandler(agent);
  assert.deepEqual(await relay.handle({ type: "setup", callSid: "CA1", from: "+14155550123" }), []);
  // Partial prompts are ignored.
  assert.deepEqual(await relay.handle({ type: "prompt", voicePrompt: "my ord", last: false }), []);
  let out = await relay.handle({
    type: "prompt",
    voicePrompt: "My order has not arrived yet, it was due yesterday",
    lang: "en",
    last: true,
  });
  assert.ok(out.some((m) => m.type === "text"));
  out = await relay.handle({ type: "prompt", voicePrompt: "yes", last: true });
  const texts = out.filter((m) => m.type === "text");
  assert.ok(texts.length >= 1);
  assert.equal(texts[texts.length - 1]?.type === "text" && texts[texts.length - 1].last, true);
  const end = out.find((m) => m.type === "end");
  assert.ok(end && end.type === "end");
  assert.match(end.handoffData, /SV-RELAY1/);
});

test("relay handles interrupt/error/info without crashing", async () => {
  const relay = new RelayHandler(new Agent());
  await relay.handle({ type: "setup", callSid: "CA2", from: "+14155550123" });
  assert.deepEqual(await relay.handle({ type: "interrupt", utteranceUntilInterrupt: "hi" }), []);
  assert.deepEqual(await relay.handle({ type: "error", description: "x" }), []);
  assert.deepEqual(await relay.handle({ type: "info", name: "configUpdated" }), []);
  assert.deepEqual(await relay.handle(null), []);
  assert.deepEqual(await relay.handle("garbage"), []);
});

test("sentence tokens split for streaming", () => {
  assert.deepEqual(sentenceTokens("One. Two? Three"), ["One.", "Two?", "Three"]);
  assert.deepEqual(sentenceTokens("ठीक है। धन्यवाद!"), ["ठीक है।", "धन्यवाद!"]);
});

test("Twilio signature validation", () => {
  const url = "https://example.com/twiml";
  const params = { CallSid: "CA1", From: "+14155550123" };
  const data = url + "CallSidCA1" + "From+14155550123";
  const sig = createHmac("sha1", "test-token").update(data).digest("base64");
  assert.equal(validateTwilioSignature(url, params, sig, "test-token"), true);
  assert.equal(validateTwilioSignature(url, params, sig, "wrong"), false);
  assert.equal(validateTwilioSignature(url, params, undefined, "test-token"), false);
});

test("relay upgrade signature is over wss URL, not https (regression)", () => {
  const signed = signedRelayUrl("https://example.azurewebsites.net", "/relay");
  assert.equal(signed, "wss://example.azurewebsites.net/relay");
  const sig = createHmac("sha1", "test-token").update(signed).digest("base64");
  assert.equal(validateTwilioSignature(signed, {}, sig, "test-token"), true);
  // The old https validation would reject Twilio's real signature.
  assert.equal(
    validateTwilioSignature("https://example.azurewebsites.net/relay", {}, sig, "test-token"),
    false,
  );
});

test("LLM classifier parses JSON and falls back on failure", async () => {
  const cfg = { apiKey: "k", baseUrl: "https://llm.example/v1", model: "m" };
  const okFetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"intent":"booking","urgency":"high"}' } }],
      }),
      { status: 200 },
    )) as typeof fetch;
  const got = await classifyWithLlm("table please", cfg, okFetch);
  assert.equal(got?.intent, "booking");
  assert.equal(got?.urgency, "high");

  const failFetch = (async () => {
    throw new Error("network");
  }) as typeof fetch;
  assert.equal(await classifyWithLlm("table please", cfg, failFetch), null);

  const badFetch = (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "nope" } }] }), {
      status: 200,
    })) as typeof fetch;
  assert.equal(await classifyWithLlm("table please", cfg, badFetch), null);
});

import { loadConfig } from "../src/config.js";
test("Gnani key becomes primary LLM with x-api-key-id, LLM_* stays fallback", async () => {
  const cfg = loadConfig({ GNANI_API_KEY: "g-key", LLM_API_KEY: "o-key" } as NodeJS.ProcessEnv);
  assert.equal(cfg.llm?.baseUrl, "https://api.vachana.ai/v1");
  assert.equal(cfg.llm?.model, "evon-v3.5");
  assert.equal(cfg.llm?.authHeader, "x-api-key-id");
  assert.equal(cfg.llmFallback?.apiKey, "o-key");
  let seen: Record<string, string> = {};
  const fake = (async (_url: string, init: { headers: Record<string, string> }) => {
    seen = init.headers;
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{"intent":"other"}' } }] }) };
  }) as unknown as typeof fetch;
  await classifyWithLlm("hello", cfg.llm!, fake);
  assert.equal(seen["x-api-key-id"], "g-key");
  assert.equal(seen.authorization, undefined);
});
