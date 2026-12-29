type SessionRecord = { code: string; chatRequestId?: string };
const key = (contentCode: string) => `luckydrop:versus:${contentCode}`;

export function readVersusSession(contentCode: string): SessionRecord | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key(contentCode)) ?? "null");
    if (!value || typeof value !== "object" || !("code" in value) || typeof value.code !== "string") return null;
    const chatRequestId = "chatRequestId" in value && typeof value.chatRequestId === "string" ? value.chatRequestId : undefined;
    return { code: value.code, chatRequestId };
  } catch {
    return null;
  }
}

export function writeVersusSession(contentCode: string, session: SessionRecord | null) {
  try {
    if (session) sessionStorage.setItem(key(contentCode), JSON.stringify(session));
    else sessionStorage.removeItem(key(contentCode));
  } catch {
    // The current page still works in memory when storage is unavailable.
  }
}
