// Server-side half of the desktop bridge: finds the running Miku Help desktop app through
// its bridge.json and talks to its local control endpoint (per-user Unix socket, or a named
// pipe on Windows) with the bearer token from auth.token. The browser never sees the token,
// and nothing leaves this machine.
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bridgeInfoPath, dataDir, endpointPath } from "../../desktop/paths.mjs";

export function locateDesktop() {
  const dir = dataDir();
  let info = {};
  try { info = JSON.parse(readFileSync(bridgeInfoPath(), "utf8")); } catch { /* desktop not started */ }
  const endpoint = typeof info.endpoint === "string" && info.endpoint ? info.endpoint : endpointPath();
  const tokenFile = typeof info.tokenFile === "string" && info.tokenFile ? info.tokenFile : path.join(dir, "auth.token");
  let token = "";
  try { token = readFileSync(tokenFile, "utf8").trim(); } catch { /* no token yet */ }
  return { endpoint, token, started: Boolean(info.endpoint) };
}

export function desktopRequest(method, route, body, { timeoutMs = 2500 } = {}) {
  const { endpoint, token } = locateDesktop();
  return new Promise((resolve) => {
    if (!token) { resolve({ ok: false, status: 0, error: "desktop Miku is not running" }); return; }
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      socketPath: endpoint,
      method,
      path: route,
      headers: {
        authorization: `Bearer ${token}`,
        ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => {
        let data = null;
        try { data = JSON.parse(text); } catch { data = null; }
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data });
      });
    });
    req.on("timeout", () => { req.destroy(new Error("timeout")); });
    req.on("error", (error) => resolve({ ok: false, status: 0, error: error.code === "ENOENT" || error.code === "ECONNREFUSED" ? "desktop Miku is not running" : error.message }));
    if (payload) req.write(payload);
    req.end();
  });
}

// Only requests that reach this server through a loopback host are allowed to drive the desktop.
export function isLoopbackRequest(request) {
  const host = (request.headers.get("host") || "").toLowerCase();
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  if (!["localhost", "127.0.0.1", "[::1]"].includes(name)) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const o = new URL(origin).hostname.toLowerCase();
      if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(o)) return false;
    } catch { return false; }
  }
  return true;
}
