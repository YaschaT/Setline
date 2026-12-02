import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

// The meal scan's server half: what Gemini is asked, and what is kept of its
// answer. SetlineCore decodes the same answer shape in MealScanServiceTests.

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({
  appType: "custom",
  configFile: false,
  root,
  resolve: { alias: { "@": root } },
  server: { middlewareMode: true },
});
after(async () => {
  await vite.close();
});

const scan = await vite.ssrLoadModule("/lib/meal-scan.ts");

/** A pretend Gemini; `statuses` answers each call in turn, the last one repeating. */
function gemini(answer, ...statuses) {
  if (statuses.length === 0) statuses = [200];
  const calls = [];
  const fetchImpl = async (url, init) => {
    const status = statuses[Math.min(calls.length, statuses.length - 1)];
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () =>
        status >= 200 && status < 300
          ? { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }
          : { error: { status: "UNAVAILABLE", message: "This model is currently experiencing high demand." } },
    };
  };
  return { fetchImpl, calls };
}

const modelOf = (call) => call.url.match(/models\/([^:]+):/)[1];

const stoofvlees = {
  say: "Stoofvlees with fries and mayo, a Belgian classic!",
  items: [
    { name: "Stoofvlees", grams: 250, calories: 420, protein: 38, carbs: 12, fat: 22, confidence: "high" },
    { name: "Fries", grams: 180, calories: 560, protein: 6, carbs: 70, fat: 28, confidence: "medium" },
    { name: "", grams: 10, calories: 1, protein: 0, carbs: 0, fat: 0, confidence: "high" },
  ],
  question: { text: "Was there mayonnaise with the fries?", options: ["Yes, a spoon", "Yes, a lot", "No"] },
};

test("the photo goes first, the conversation after, and the key stays in a header", async () => {
  const { fetchImpl, calls } = gemini(stoofvlees);
  await scan.scanMeal(
    { image: "aGVsbG8=", text: "lunch", turns: [{ role: "assistant", text: "Mayo?" }, { role: "user", text: "No" }] },
    { kind: "google", apiKey: "secret-key", model: "gemini-flash-latest" },
    fetchImpl,
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /models\/gemini-flash-latest:generateContent$/);
  assert.doesNotMatch(calls[0].url, /secret-key/);
  assert.equal(calls[0].init.headers["x-goog-api-key"], "secret-key");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.contents[0].parts[0].inline_data.data, "aGVsbG8=");
  assert.match(body.contents[0].parts[1].text, /Tally: Mayo\?\nUser: No\nUser: lunch/);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
});

test("nameless rows are dropped and the question is kept", async () => {
  const { fetchImpl } = gemini(stoofvlees);
  const outcome = await scan.scanMeal({ image: "aGVsbG8=" }, { kind: "google", apiKey: "k", model: "m" }, fetchImpl);
  assert.equal(outcome.status, 200);
  assert.deepEqual(outcome.body.items.map((item) => item.name), ["Stoofvlees", "Fries"]);
  assert.equal(outcome.body.question.options.length, 3);
});

test("a question with one option is no question", () => {
  const answer = scan.parseAnswer({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ say: "x", items: [], question: { text: "Oil?", options: ["Yes"] } }) }] } }],
  });
  assert.equal(answer.question, null);
});

test("without a key it says so instead of guessing", async () => {
  const outcome = await scan.scanMeal({ text: "pizza" }, null);
  assert.equal(outcome.status, 503);
  assert.equal(outcome.body.error, "SCAN_NOT_CONFIGURED");
});

test("the free tier running out reads as busy", async () => {
  const { fetchImpl } = gemini({}, 429);
  const outcome = await scan.scanMeal({ text: "pizza" }, { kind: "google", apiKey: "k", model: "m" }, fetchImpl);
  assert.equal(outcome.status, 429);
});

test("Flash-Lite busy, Flash answers; both busy, Tally is busy", async () => {
  const provider = scan.providerFor({ GEMINI_API_KEY: "k" });
  const once = gemini(stoofvlees, 503, 200);
  const outcome = await scan.scanMeal({ text: "stoofvlees" }, provider, once.fetchImpl);
  assert.equal(outcome.status, 200);
  assert.deepEqual(once.calls.map(modelOf), ["gemini-3.5-flash-lite", "gemini-3.8-flash"]);

  const both = gemini(stoofvlees, 503, 429);
  assert.equal((await scan.scanMeal({ text: "stoofvlees" }, provider, both.fetchImpl)).status, 429);
  assert.equal(both.calls.length, 2);

  const fine = gemini(stoofvlees);
  await scan.scanMeal({ text: "stoofvlees" }, provider, fine.fetchImpl);
  assert.equal(fine.calls.length, 1, "a good first answer is the only call");
});

test("Flash thinks low, Flash-Lite keeps its own minimal default", () => {
  assert.deepEqual(scan.geminiBody({ text: "x" }, "gemini-3.8-flash").generationConfig.thinkingConfig, { thinkingLevel: "low" });
  assert.equal(scan.geminiBody({ text: "x" }, "gemini-3.5-flash-lite").generationConfig.thinkingConfig, undefined);
  assert.equal(scan.geminiBody({ text: "x" }).generationConfig.thinkingConfig, undefined);
});

test("a first model that never answers leaves the second time, all within Vercel's 25 s", async () => {
  const timeouts = [];
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push(url);
    if (calls.length === 1) {
      // Hangs until its own deadline, as a stuck model would; the clock moves on by that much.
      return new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => {
          skipped += timeouts[0];
          reject(init.signal.reason);
        }),
      );
    }
    return gemini(stoofvlees).fetchImpl(url, init);
  };
  let skipped = 0;
  const realTimeout = AbortSignal.timeout;
  const realNow = Date.now;
  AbortSignal.timeout = (ms) => {
    timeouts.push(ms);
    return realTimeout.call(AbortSignal, 20);
  };
  Date.now = () => realNow() + skipped;
  try {
    const outcome = await scan.scanMeal({ text: "x" }, scan.providerFor({ GEMINI_API_KEY: "k" }), fetchImpl);
    assert.equal(outcome.status, 200);
  } finally {
    AbortSignal.timeout = realTimeout;
    Date.now = realNow;
  }
  assert.equal(timeouts[0], 13_000);
  assert.ok(timeouts[1] > 7_000 && timeouts[0] + timeouts[1] <= 21_000, `budget ${timeouts}`);
});

test("a request needs a photo or words", () => {
  assert.equal(scan.validRequest({}), null);
  assert.equal(scan.validRequest({ text: " " }), null);
  assert.ok(scan.validRequest({ text: "2 eggs" }));
  assert.equal(scan.validRequest({ image: "data:image/jpeg;base64,aGVsbG8=" }).image, "aGVsbG8=");
});

test("only Google's free key is used: no key, no scan, whatever else is set", async () => {
  const provider = scan.providerFor({ GEMINI_API_KEY: " g " });
  assert.deepEqual(provider, { kind: "google", apiKey: "g", model: "gemini-3.5-flash-lite", fallback: "gemini-3.8-flash" });
  assert.deepEqual(scan.providerFor({ GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-3.8-flash" }), {
    kind: "google",
    apiKey: "g",
    model: "gemini-3.8-flash",
  });
  assert.equal(scan.providerFor({}), null);
  assert.equal(scan.providerFor({ GEMINI_API_KEY: "  " }), null);
  assert.equal(scan.providerFor({ AI_GATEWAY_API_KEY: "a", VERCEL_OIDC_TOKEN: "o" }), null);

  const { fetchImpl, calls } = gemini(stoofvlees);
  await scan.scanMeal({ text: "dinner" }, provider, fetchImpl);
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
});

test("thinking and fences around the answer don't hide it", () => {
  const json = JSON.stringify({ say: "Eggs!", items: [{ name: "Boiled egg", grams: 100, calories: 155, protein: 13, carbs: 1, fat: 11, confidence: "high" }] });
  const answer = scan.parseAnswer({
    candidates: [{ content: { parts: [{ text: "Counting eggs {maybe}", thought: true }, { text: "Here you go:\n```json\n" + json + "\n```" }] } }],
  });
  assert.equal(answer.items[0].name, "Boiled egg");
  assert.equal(scan.parseAnswer({ candidates: [{ content: { parts: [{ text: "no json" }] } }] }), null);
});
