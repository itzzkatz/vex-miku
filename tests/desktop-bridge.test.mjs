import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeReaction } from "../desktop/reactions.mjs";
import { dataDir, endpointPath } from "../desktop/paths.mjs";
import { desktopRequest, isLoopbackRequest } from "../src/lib/desktop-bridge.js";

test("normalizeReaction cleans and defaults", () => {
  assert.equal(normalizeReaction(null), null);
  assert.equal(normalizeReaction({ text: "   " }), null);
  const r = normalizeReaction({ text: "Enemy spotted\u0007 upper left", source: "minimap", seconds: 99 });
  assert.equal(r.text, "Enemy spotted upper left");
  assert.equal(r.emote, "alert");
  assert.equal(r.seconds, 30);
  const bad = normalizeReaction({ text: "hi", source: "nope", emote: "dance", seconds: 0 });
  assert.equal(bad.source, "manual");
  assert.equal(bad.emote, "happy");
  assert.equal(bad.seconds, 2);
  assert.equal(normalizeReaction({ text: "x".repeat(1000) }).text.length, 400);
});

test("desktop endpoint is per user and local", () => {
  assert.equal(endpointPath({ platform: "win32", env: { USERNAME: "Katz" } }), "\\\\.\\pipe\\miku-help-Katz");
  const dir = dataDir({ platform: "linux", env: {}, home: "/home/k" });
  assert.equal(dir, "/home/k/.config/miku-help-desktop");
  assert.equal(dataDir({ platform: "win32", env: { APPDATA: "C:\\Users\\k\\AppData\\Roaming" }, home: "C:\\Users\\k" }).endsWith("miku-help-desktop"), true);
  assert.equal(dataDir({ env: { MIKU_DESKTOP_HOME: "/tmp/x" } }), "/tmp/x");
});

test("bridge only accepts loopback hosts", () => {
  const req = (host, origin) => new Request("http://example/", { headers: { host, ...(origin ? { origin } : {}) } });
  assert.equal(isLoopbackRequest(req("localhost:3000")), true);
  assert.equal(isLoopbackRequest(req("127.0.0.1:3000", "http://127.0.0.1:3000")), true);
  assert.equal(isLoopbackRequest(req("[::1]:3000")), true);
  assert.equal(isLoopbackRequest(req("192.168.1.5:3000")), false);
  assert.equal(isLoopbackRequest(req("localhost:3000", "http://evil.example")), false);
});

test("bridge forwards over the local socket with the token", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "miku-bridge-"));
  const sock = path.join(dir, "control.sock");
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(req.url === "/v1/health" ? { ok: true, ready: true } : { ok: true }));
    });
  });
  await new Promise((r) => server.listen(sock, r));
  const prev = process.env.MIKU_DESKTOP_HOME;
  process.env.MIKU_DESKTOP_HOME = dir;
  try {
    const missing = await desktopRequest("GET", "/v1/health");
    assert.equal(missing.ok, false); // no token yet
    writeFileSync(path.join(dir, "bridge.json"), JSON.stringify({ endpoint: sock, tokenFile: path.join(dir, "auth.token") }));
    writeFileSync(path.join(dir, "auth.token"), "test-token\n");
    const health = await desktopRequest("GET", "/v1/health");
    assert.equal(health.ok, true);
    assert.equal(health.data.ready, true);
    const sent = await desktopRequest("POST", "/v1/command", { reaction: normalizeReaction({ text: "Nice!", source: "killfeed" }) });
    assert.equal(sent.ok, true);
    assert.equal(seen.at(-1).auth, "Bearer test-token");
    assert.equal(JSON.parse(seen.at(-1).body).reaction.source, "killfeed");
  } finally {
    if (prev === undefined) delete process.env.MIKU_DESKTOP_HOME; else process.env.MIKU_DESKTOP_HOME = prev;
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
