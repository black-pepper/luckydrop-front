import { expect, it } from "vitest";
import { createMessageEvent, getMessageManagement, getOwnMessage, saveOwnMessage } from "./messageDraw";

it("keeps submissions separate by code and exposes only opened bodies to the owner", () => {
  const code = createMessageEvent("host", { title: "우체통", question: "안부를 전해주세요", start: "2000-01-01", end: "2099-01-01" });
  expect(getMessageManagement(code, "other")).toBeNull();
  const host = () => getMessageManagement(code, "host")!;
  const [first, second] = host().invitations;
  expect(saveOwnMessage(code, first, "첫 메시지")).toBe(true);
  expect(saveOwnMessage(code, first, "고친 메시지")).toBe(true);
  expect(getOwnMessage(code, second)?.body).toBeNull();
  expect(host()).toMatchObject({ received: 1, unread: 1, history: [] });
  host().openNext();
  expect(host()).toMatchObject({ received: 1, unread: 0, history: [{ body: "고친 메시지" }] });
});

it("keeps code usage and message ownership stable when other codes are removed or reissued", () => {
  const code = createMessageEvent("owner", { title: "우체통", question: "안부", start: "2000-01-01", end: "2099-01-01" });
  const host = () => getMessageManagement(code, "owner")!;
  const [first, second] = host().invitations;
  expect(saveOwnMessage(code, second, "원래 글")).toBe(true);
  host().deleteCode(first);
  expect(getOwnMessage(code, second)?.body).toBe("원래 글");
  host().updateCode(second, "초대 손님", false);
  expect(getOwnMessage(code, second)).toBeNull();
  host().updateCode(second, "초대 손님", true);
  expect(host().codeRows.find(row => row.code === second)).toMatchObject({ usedDrawCount: 1, remainingCount: 0, name: "초대 손님" });
  host().deleteCode(second);
  host().addCode(second, "새 손님");
  expect(getOwnMessage(code, second)?.body).toBeNull();
  expect(host().received).toBe(1);
  expect(() => host().addCode(second.toLowerCase(), "중복")).toThrow();
});
