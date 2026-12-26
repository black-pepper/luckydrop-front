export type VersusEvent = { type: "snapshot" | "state"; data: string };

export async function readVersusEvents(
  response: Response,
  signal: AbortSignal,
  onEvent: (event: VersusEvent) => void,
) {
  if (!response.body || !response.headers.get("Content-Type")?.includes("text/event-stream")) {
    throw new Error("게임 상태 스트림을 열지 못했습니다.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let type = "";
  let data: string[] = [];
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  // DEV sends heartbeats every five seconds, including when game state is unchanged.
  const heartbeatTimeout = 20000;
  let timer = setTimeout(cancel, heartbeatTimeout);
  try {
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      clearTimeout(timer);
      timer = setTimeout(cancel, heartbeatTimeout);
      buffer += decoder.decode(chunk.value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0 && !signal.aborted) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        if (!line) {
          if (data.length && (type === "snapshot" || type === "state")) onEvent({ type, data: data.join("\n") });
          type = "";
          data = [];
        } else if (!line.startsWith(":")) {
          const separator = line.indexOf(":");
          const field = separator < 0 ? line : line.slice(0, separator);
          const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /, "");
          if (field === "event") type = value;
          if (field === "data") data.push(value);
        }
        newline = buffer.indexOf("\n");
      }
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function acceptVersusRevision(current: { revision: number } | null, next: { revision: number }, snapshot: boolean) {
  return current === null || next.revision > current.revision || (snapshot && next.revision === current.revision);
}
