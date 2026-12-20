export async function streamCoach(body, { onDelta, signal } = {}) {
  const result = await fetch("/api/coach", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!result.ok) {
    const data = await result.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${result.status}).`);
  }
  if (!result.body) throw new Error("OpenUI Gateway returned an empty response.");

  const reader = result.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let generated = "";
  let completed = false;

  function handleEvent(block) {
    const line = block.split(/\r?\n/).find((part) => part.startsWith("data:"));
    if (!line) return;
    let event;
    try {
      event = JSON.parse(line.slice(5).trim());
    } catch {
      return;
    }
    if (event.type === "delta" && typeof event.text === "string") {
      generated += event.text;
      onDelta?.(generated);
    } else if (event.type === "error") {
      throw new Error(event.message || "OpenUI Gateway reported an error.");
    } else if (event.type === "done") {
      completed = true;
    }
  }

  try {
    while (!completed) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        handleEvent(block);
        if (completed) break;
      }
    }
    if (!completed && buffer.trim()) handleEvent(buffer);
    if (!generated.trim()) throw new Error("OpenUI returned no renderable content. Try a shorter round question.");
    return generated;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function captureVideoFrame(video) {
  if (!video || video.readyState < 2 || video.seeking || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1280 / video.videoWidth, 720 / video.videoHeight, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.62);
}
