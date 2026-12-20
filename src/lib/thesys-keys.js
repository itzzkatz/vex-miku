// Thesys / OpenUI Gateway keys: the main key, plus optional backup and third keys that are used
// when an earlier key is missing or rejected (bad key, no credit, quota, rate limit).
// Key values are never put into errors or logs.

export const THESYS_URL = "https://api.thesys.dev/v1/chat/completions";
export const THESYS_KEY_NAMES = ["THESYS_API_KEY", "THESYS_API_KEY_BACKUP", "THESYS_API_KEY_THIRD"];

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Ordered list of distinct keys to try: primary, then backup, then third.
// Missing keys and keys identical to an earlier one are skipped.
export function thesysKeys(env = process.env) {
  const keys = [];
  for (const name of THESYS_KEY_NAMES) {
    const key = clean(env[name]);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

const KEY_FAILURE_STATUSES = new Set([401, 402, 403, 429]);
const KEY_FAILURE_TEXT = /quota|credit|billing|payment|insufficient|balance|unauthori[sz]ed|authenticat|invalid[ _-]?(api[ _-]?)?key|api[ _-]?key|forbidden|rate[ _-]?limit|too many requests|exceeded|free-model requests/i;

// True when an upstream failure means the key itself is bad or unusable.
export function isKeyFailure(status, bodyText = "") {
  if (KEY_FAILURE_STATUSES.has(status)) return true;
  return typeof bodyText === "string" && KEY_FAILURE_TEXT.test(bodyText);
}

// Removes any configured key value from text that may be shown or logged.
export function redactKeys(text, env = process.env) {
  let out = typeof text === "string" ? text : "";
  for (const key of thesysKeys(env)) {
    if (key.length >= 4) out = out.split(key).join("[redacted]");
  }
  return out;
}

function streamFromChunks(chunks, reader) {
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i++]);
        return;
      }
      if (!reader) {
        controller.close();
        return;
      }
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader?.cancel(reason);
    },
  });
}

// Thesys can answer a streaming request with HTTP 200 and put a quota/credit error in the
// first stream event. Look at the start of the stream (until the first text delta, an error,
// or [DONE]) and, if it is such an error, report it. The returned response replays every byte
// that was read, so callers see the stream unchanged.
async function inspectStream(response) {
  if (!response.body) return { response, errorText: "" };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let text = "";
  let errorText = "";
  let finished = false;
  for (let reads = 0; reads < 20; reads++) {
    const { done, value } = await reader.read();
    if (done) { finished = true; break; }
    chunks.push(value);
    text += decoder.decode(value, { stream: true });
    let stop = false;
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") { stop = true; break; }
      let chunk;
      try { chunk = JSON.parse(data); } catch { continue; }
      if (chunk?.error?.message) { errorText = String(chunk.error.message); stop = true; break; }
      if (typeof chunk?.choices?.[0]?.delta?.content === "string" && chunk.choices[0].delta.content) { stop = true; break; }
    }
    if (stop || text.length > 16_000) break;
  }
  const replay = new Response(streamFromChunks(chunks, finished ? null : reader), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  return { response: replay, errorText };
}

// Calls Thesys with the first configured key, moving to the next key when the current one is
// rejected as a key failure (HTTP 401/402/403/429, a quota/credit/auth error body, or a
// quota/credit error carried in the first event of a 200 stream). A network error on the first
// attempt is rethrown (the caller keeps its existing error). If a later key cannot be reached,
// the previous key's failure is reported. Returns { response, bodyText, streamError }.
export async function fetchThesys(init, { env = process.env, fetchImpl = fetch, url = THESYS_URL } = {}) {
  const keys = thesysKeys(env);
  if (!keys.length) return { response: null, bodyText: "", noKey: true };
  const streaming = (() => { try { return JSON.parse(init?.body)?.stream === true; } catch { return false; } })();

  const call = (key) => fetchImpl(url, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: `Bearer ${key}` },
  });

  // result: { response, bodyText, streamError, keyFailure }
  async function attempt(key) {
    const response = await call(key);
    if (!response.ok) {
      const bodyText = await response.clone().text().catch(() => "");
      return { response, bodyText, streamError: "", keyFailure: isKeyFailure(response.status, bodyText) };
    }
    if (streaming) {
      const seen = await inspectStream(response);
      if (seen.errorText && KEY_FAILURE_TEXT.test(seen.errorText)) {
        return { response: seen.response, bodyText: null, streamError: seen.errorText, keyFailure: true };
      }
      return { response: seen.response, bodyText: null, streamError: "", keyFailure: false };
    }
    return { response, bodyText: null, streamError: "", keyFailure: false };
  }

  let current = await attempt(keys[0]);
  for (let i = 1; i < keys.length && current.keyFailure; i++) {
    try {
      current = await attempt(keys[i]);
    } catch {
      break;
    }
  }
  return { response: current.response, bodyText: current.response.ok ? null : current.bodyText, streamError: current.streamError, noKey: false };
}
