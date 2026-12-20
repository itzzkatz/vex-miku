import test from "node:test";
import assert from "node:assert/strict";
import { fetchThesys, isKeyFailure, redactKeys, thesysKeys } from "../src/lib/thesys-keys.js";
import { resolveCoachBackend, PREVIEW_BASE_URL } from "../src/lib/coach-backend.js";

const PRIMARY = "fake-primary-key-111";
const BACKUP = "fake-backup-key-222";
const env = { THESYS_API_KEY: PRIMARY, THESYS_API_KEY_BACKUP: BACKUP };
const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };

function fakeFetch(handler) {
  const used = [];
  const impl = async (url, opts) => {
    const key = opts.headers.Authorization.replace("Bearer ", "");
    used.push(key === PRIMARY ? "primary" : key === BACKUP ? "backup" : "other");
    return handler(key, url, opts);
  };
  return { impl, used };
}
const ok = () => new Response("ok", { status: 200 });
const fail = (status, body = "") => new Response(body, { status });

test("key order: primary first, backup only when primary is missing", () => {
  assert.deepEqual(thesysKeys(env), [PRIMARY, BACKUP]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY_BACKUP: BACKUP }), [BACKUP]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY: "  ", THESYS_API_KEY_BACKUP: BACKUP }), [BACKUP]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY: PRIMARY, THESYS_API_KEY_BACKUP: PRIMARY }), [PRIMARY]);
  assert.deepEqual(thesysKeys({}), []);
});

test("uses the primary when it works and never calls the backup", async () => {
  const f = fakeFetch(() => ok());
  const r = await fetchThesys(init, { env, fetchImpl: f.impl });
  assert.equal(r.response.status, 200);
  assert.deepEqual(f.used, ["primary"]);
});

test("uses the backup directly when the primary is missing", async () => {
  const f = fakeFetch(() => ok());
  const r = await fetchThesys(init, { env: { THESYS_API_KEY_BACKUP: BACKUP }, fetchImpl: f.impl });
  assert.equal(r.response.status, 200);
  assert.deepEqual(f.used, ["backup"]);
});

test("reports no key when neither is configured", async () => {
  const f = fakeFetch(() => ok());
  const r = await fetchThesys(init, { env: {}, fetchImpl: f.impl });
  assert.equal(r.noKey, true);
  assert.deepEqual(f.used, []);
});

for (const status of [401, 402, 403, 429]) {
  test(`retries once with the backup after HTTP ${status}`, async () => {
    const f = fakeFetch((key) => (key === PRIMARY ? fail(status, "nope") : ok()));
    const r = await fetchThesys(init, { env, fetchImpl: f.impl });
    assert.equal(r.response.status, 200);
    assert.deepEqual(f.used, ["primary", "backup"]);
  });
}

test("retries with the backup on a quota/credit/auth error with another status", async () => {
  for (const [status, body] of [[400, '{"error":{"message":"Insufficient credits"}}'], [500, "Quota exceeded for this key"], [400, "Invalid API key"]]) {
    const f = fakeFetch((key) => (key === PRIMARY ? fail(status, body) : ok()));
    const r = await fetchThesys(init, { env, fetchImpl: f.impl });
    assert.equal(r.response.status, 200);
    assert.deepEqual(f.used, ["primary", "backup"]);
  }
});

test("does not retry with the backup for ordinary upstream errors", async () => {
  const f = fakeFetch(() => fail(500, "internal server error"));
  const r = await fetchThesys(init, { env, fetchImpl: f.impl });
  assert.equal(r.response.status, 500);
  assert.equal(await r.response.text(), "internal server error");
  assert.equal(r.bodyText, "internal server error");
  assert.deepEqual(f.used, ["primary"]);
  const g = fakeFetch(() => fail(400, "bad request"));
  const r2 = await fetchThesys(init, { env, fetchImpl: g.impl });
  assert.equal(r2.response.status, 400);
  assert.deepEqual(g.used, ["primary"]);
});

test("does not retry with the backup on a network error while the primary exists", async () => {
  const f = fakeFetch(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(fetchThesys(init, { env, fetchImpl: f.impl }), /fetch failed/);
  assert.deepEqual(f.used, ["primary"]);
});

test("if both keys fail, returns the backup's failure for the existing error handling", async () => {
  const f = fakeFetch((key) => (key === PRIMARY ? fail(401, "bad primary") : fail(429, "backup limited")));
  const r = await fetchThesys(init, { env, fetchImpl: f.impl });
  assert.equal(r.response.status, 429);
  assert.equal(await r.response.text(), "backup limited");
  assert.deepEqual(f.used, ["primary", "backup"]);
});

test("if the backup cannot be reached, keeps the primary's failure", async () => {
  const f = fakeFetch((key) => { if (key === PRIMARY) return fail(401, "bad primary"); throw new TypeError("fetch failed"); });
  const r = await fetchThesys(init, { env, fetchImpl: f.impl });
  assert.equal(r.response.status, 401);
  assert.equal(await r.response.text(), "bad primary");
  assert.deepEqual(f.used, ["primary", "backup"]);
});

test("no backup configured: primary failure is returned unchanged", async () => {
  const f = fakeFetch(() => fail(401, "bad primary"));
  const r = await fetchThesys(init, { env: { THESYS_API_KEY: PRIMARY }, fetchImpl: f.impl });
  assert.equal(r.response.status, 401);
  assert.equal(await r.response.text(), "bad primary");
  assert.deepEqual(f.used, ["primary"]);
});

test("key failure detection and redaction", () => {
  assert.equal(isKeyFailure(401), true);
  assert.equal(isKeyFailure(500, "credit balance too low"), true);
  assert.equal(isKeyFailure(500, "internal"), false);
  assert.equal(isKeyFailure(400, "image too large"), false);
  const msg = redactKeys(`Key ${PRIMARY} or ${BACKUP} rejected`, env);
  assert.ok(!msg.includes(PRIMARY) && !msg.includes(BACKUP));
  assert.match(msg, /\[redacted\]/);
});

test("backup-only setups are treated as having a local key", () => {
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development", THESYS_API_KEY_BACKUP: BACKUP }, host: "localhost:3000" }), "");
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development" }, host: "localhost:3000" }), PREVIEW_BASE_URL);
});

const THIRD = "fake-third-key-333";
const env3 = { THESYS_API_KEY: PRIMARY, THESYS_API_KEY_BACKUP: BACKUP, THESYS_API_KEY_THIRD: THIRD };

function fakeFetch3(handler) {
  const used = [];
  const name = (k) => (k === PRIMARY ? "primary" : k === BACKUP ? "backup" : k === THIRD ? "third" : "other");
  const impl = async (url, opts) => {
    const key = opts.headers.Authorization.replace("Bearer ", "");
    used.push(name(key));
    return handler(key, url, opts);
  };
  return { impl, used };
}

test("third key: order and skipping missing or duplicate keys", () => {
  assert.deepEqual(thesysKeys(env3), [PRIMARY, BACKUP, THIRD]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY: PRIMARY, THESYS_API_KEY_THIRD: THIRD }), [PRIMARY, THIRD]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY_BACKUP: BACKUP, THESYS_API_KEY_THIRD: THIRD }), [BACKUP, THIRD]);
  assert.deepEqual(thesysKeys({ THESYS_API_KEY_THIRD: THIRD }), [THIRD]);
  assert.deepEqual(thesysKeys({ ...env3, THESYS_API_KEY_BACKUP: PRIMARY }), [PRIMARY, THIRD]);
  assert.deepEqual(thesysKeys({ ...env3, THESYS_API_KEY_THIRD: BACKUP }), [PRIMARY, BACKUP]);
});

test("falls through to the third key when primary and backup are rejected", async () => {
  for (const status of [401, 402, 403, 429]) {
    const f = fakeFetch3((key) => (key === THIRD ? ok() : fail(status, "rejected")));
    const r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
    assert.equal(r.response.status, 200);
    assert.deepEqual(f.used, ["primary", "backup", "third"]);
  }
});

test("falls through to the third key on quota/credit errors", async () => {
  const f = fakeFetch3((key) => (key === THIRD ? ok() : fail(400, '{"error":{"message":"Insufficient credits"}}')));
  const r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
  assert.equal(r.response.status, 200);
  assert.deepEqual(f.used, ["primary", "backup", "third"]);
});

test("uses the third key when the primary and backup are missing, and skips a duplicate backup", async () => {
  let f = fakeFetch3(() => ok());
  await fetchThesys(init, { env: { THESYS_API_KEY_THIRD: THIRD }, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["third"]);
  f = fakeFetch3((key) => (key === PRIMARY ? fail(401) : ok()));
  await fetchThesys(init, { env: { ...env3, THESYS_API_KEY_BACKUP: PRIMARY }, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["primary", "third"]);
});

test("stops at the backup when it works, without calling the third key", async () => {
  const f = fakeFetch3((key) => (key === PRIMARY ? fail(401) : ok()));
  const r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
  assert.equal(r.response.status, 200);
  assert.deepEqual(f.used, ["primary", "backup"]);
});

test("does not move on to the third key for ordinary errors or first-attempt network errors", async () => {
  let f = fakeFetch3((key) => (key === PRIMARY ? fail(401) : fail(503, "unavailable")));
  let r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
  assert.equal(r.response.status, 503);
  assert.deepEqual(f.used, ["primary", "backup"]);
  f = fakeFetch3(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(fetchThesys(init, { env: env3, fetchImpl: f.impl }), /fetch failed/);
  assert.deepEqual(f.used, ["primary"]);
});

test("if all three keys fail, returns the last key's failure", async () => {
  const f = fakeFetch3((key) => (key === THIRD ? fail(402, "third out of credit") : fail(401, "rejected")));
  const r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
  assert.equal(r.response.status, 402);
  assert.equal(await r.response.text(), "third out of credit");
  assert.deepEqual(f.used, ["primary", "backup", "third"]);
});

test("if the third key cannot be reached, keeps the backup's failure", async () => {
  const f = fakeFetch3((key) => { if (key === THIRD) throw new TypeError("fetch failed"); return fail(403, key === BACKUP ? "backup forbidden" : "rejected"); });
  const r = await fetchThesys(init, { env: env3, fetchImpl: f.impl });
  assert.equal(r.response.status, 403);
  assert.equal(await r.response.text(), "backup forbidden");
});

test("redacts the third key and treats a third-only setup as having a local key", () => {
  const msg = redactKeys(`bad ${THIRD}`, env3);
  assert.ok(!msg.includes(THIRD));
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development", THESYS_API_KEY_THIRD: THIRD }, host: "localhost:3000" }), "");
});

const streamInit = { ...init, body: JSON.stringify({ stream: true }) };
const sse = (parts) => new Response(new ReadableStream({
  start(c) { const e = new TextEncoder(); for (const p of parts) c.enqueue(e.encode(p)); c.close(); },
}), { status: 200, headers: { "Content-Type": "text/event-stream" } });
const quotaStream = () => sse(['data: {"error":{"message":"You\'ve used today\'s free-model requests. They reset at 00:00 UTC"}}\n\n', "data: [DONE]\n\n"]);
const goodParts = ['data: {"choices":[{"delta":{"content":"root = "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"VexReply(\"hi\")"}}]}\n\n', "data: [DONE]\n\n"];

test("streaming: a quota error inside a 200 stream falls through to the next keys", async () => {
  const f = fakeFetch3((key) => (key === THIRD ? sse(goodParts) : quotaStream()));
  const r = await fetchThesys(streamInit, { env: env3, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["primary", "backup", "third"]);
  assert.equal(await r.response.text(), goodParts.join(""));
});

test("streaming: a good stream is replayed unchanged and does not call later keys", async () => {
  const f = fakeFetch3(() => sse(goodParts));
  const r = await fetchThesys(streamInit, { env: env3, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["primary"]);
  assert.equal(await r.response.text(), goodParts.join(""));
});

test("streaming: a non-quota stream error does not fall through", async () => {
  const parts = ['data: {"error":{"message":"model overloaded"}}\n\n'];
  const f = fakeFetch3(() => sse(parts));
  const r = await fetchThesys(streamInit, { env: env3, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["primary"]);
  assert.equal(await r.response.text(), parts.join(""));
});

test("streaming: if every key is out of quota, the last stream error is passed through unchanged", async () => {
  const f = fakeFetch3(() => quotaStream());
  const r = await fetchThesys(streamInit, { env: env3, fetchImpl: f.impl });
  assert.deepEqual(f.used, ["primary", "backup", "third"]);
  assert.match(await r.response.text(), /free-model requests/);
});
