import assert from "node:assert/strict";
import { test } from "node:test";
import { PREVIEW_BASE_URL, isLocalHost, resolveCoachBackend } from "../src/lib/coach-backend.js";

test("uses an explicit backend, a direct key, or the preview only for local development", () => {
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development" }, host: "localhost:3000" }), PREVIEW_BASE_URL);
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development", THESYS_API_KEY: "test-key" }, host: "localhost:3000" }), "");
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development", COACH_API_BASE_URL: "https://example.com/" }, host: "localhost:3000" }), "https://example.com");
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "production" }, host: "localhost:3000" }), "");
  assert.equal(resolveCoachBackend({ env: { NODE_ENV: "development" }, host: "192.168.1.20:3000" }), "");
  assert.equal(isLocalHost("[::1]:3000"), true);
  assert.equal(isLocalHost("127.0.0.1:3000"), true);
});
