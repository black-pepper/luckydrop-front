import { afterEach, expect, it, vi } from "vitest";
import {
  createMessageEvent,
  deleteMessage,
  drawMessage,
  getMessageManagement,
  resetMessageSubmission,
  submitMessage,
  verifyMessageInvitation,
} from "./messageDraw";
import { sampleContentCode } from "@/data/messageDrawFixtures";

const event = {
  title: "우체통",
  question: "안부를 전해주세요",
  start: "2000-01-01",
  end: "2099-01-01",
};

function mailbox(details = event) {
  const code = createMessageEvent("host", details);
  const host = () => getMessageManagement(code, "host")!;
  const [first, second, third] = host().codeRows.map((row) => row.code);
  return { code, host, first, second, third };
}

function submittedId(code: string, invite: string) {
  const status = verifyMessageInvitation(code, invite);
  expect(status).toStrictEqual({ submitted: true, canRewrite: true, messageId: expect.any(Number) });
  if (typeof status === "string" || !status.submitted) throw new Error("Missing submission");
  return status.messageId;
}

const unused = { submitted: false, canRewrite: false, messageId: null };

afterEach(() => {
  vi.restoreAllMocks();
});

it("submits once, resets usage, and rejects a delayed reset after a fresh submission", () => {
  const { code, host, first, second } = mailbox();
  const other = mailbox();
  expect(verifyMessageInvitation(code, first)).toStrictEqual(unused);
  expect(submitMessage(code, first, "첫 메시지")).toBe(true);
  const original = submittedId(code, first);
  expect(submitMessage(code, first, "중복")).toBe(false);
  expect(resetMessageSubmission(code, second, original)).toBe(false);
  expect(resetMessageSubmission(other.code, other.first, original)).toBe(false);
  expect(host().codeRows[0]).toMatchObject({
    usedDrawCount: 1, remainingCount: 0, lastUsedAt: expect.any(String),
  });
  expect(resetMessageSubmission(code, first, original)).toBe(true);
  expect(verifyMessageInvitation(code, first)).toStrictEqual(unused);
  expect(host()).toMatchObject({ received: 0, undrawn: 0, messages: [] });
  expect(host().codeRows[0]).toMatchObject({
    usedDrawCount: 0, remainingCount: 1, lastUsedAt: undefined,
  });
  expect(resetMessageSubmission(code, first, original)).toBe(false);
  expect(submitMessage(code, first, "새 메시지")).toBe(true);
  const fresh = submittedId(code, first);
  expect(fresh).not.toBe(original);
  expect(resetMessageSubmission(code, first, original)).toBe(false);
  expect(host().messages).toStrictEqual([{ messageId: fresh, body: "새 메시지", drawnAt: null }]);
});

it("hides host-deleted bodies and preserves the identical submission and use until reset", () => {
  const { code, host, first, second } = mailbox();
  submitMessage(code, first, "삭제할 메시지");
  submitMessage(code, second, "뽑을 메시지");
  const submission = verifyMessageInvitation(code, first);
  const usage = host().codeRows[0];
  const target = submittedId(code, first);
  const remaining = submittedId(code, second);

  expect(deleteMessage(code, "other", target)).toBe(false);
  expect(deleteMessage(code, "host", target)).toBe(true);
  expect(deleteMessage(code, "host", target)).toBe(false);
  expect(verifyMessageInvitation(code, first)).toStrictEqual(submission);
  expect(host().codeRows[0]).toStrictEqual(usage);
  expect(submitMessage(code, first, "중복")).toBe(false);
  expect(host()).toMatchObject({
    received: 1, undrawn: 1, messages: [{ messageId: remaining, body: "뽑을 메시지" }],
  });
  expect(drawMessage(code, "host")).toBe(remaining);
  expect(drawMessage(code, "host")).toBeUndefined();
  expect(host()).toMatchObject({ received: 1, undrawn: 0 });
  expect(verifyMessageInvitation(code, second)).toStrictEqual({
    submitted: true, canRewrite: false, messageId: remaining,
  });
  expect(deleteMessage(code, "host", remaining)).toBe(false);
  expect(resetMessageSubmission(code, second, remaining)).toBe(false);
  expect(resetMessageSubmission(code, first, target)).toBe(true);
  expect(verifyMessageInvitation(code, first)).toStrictEqual(unused);
  expect(host().codeRows[0]).toMatchObject({ usedDrawCount: 0, lastUsedAt: undefined });
});

it("keeps received reads side-effect-free and uses equal-sized random intervals for live candidates", () => {
  const random = vi.spyOn(Math, "random");
  for (const [value, expectedIndex] of [[0, 0], [0.333, 0], [1 / 3, 1], [0.666, 1], [2 / 3, 2], [0.999, 2]]) {
    const { code, host, first, second, third } = mailbox();
    const invitations = [first, second, third];
    for (const [index, invitation] of invitations.entries()) {
      submitMessage(code, invitation, `메시지 ${index}`);
    }
    const ids = invitations.map((invitation) => submittedId(code, invitation));
    random.mockClear();
    const before = host().messages;
    expect(getMessageManagement(code, "other")).toBeNull();
    expect(host().messages).toStrictEqual(before);
    expect(host().undrawn).toBe(3);
    expect(before).toStrictEqual(ids.map((messageId, index) => ({
      messageId, body: `메시지 ${index}`, drawnAt: null,
    })));
    expect(drawMessage(code, "other")).toBeUndefined();
    expect(random).not.toHaveBeenCalled();
    random.mockReturnValueOnce(value);
    expect(drawMessage(code, "host")).toBe(ids[expectedIndex]);
    expect(random).toHaveBeenCalledTimes(1);
    expect(host().undrawn).toBe(2);
    expect(host().messages.find(({ messageId }) => messageId === ids[expectedIndex])?.drawnAt)
      .toEqual(expect.any(String));
  }
});

it("checks intake and invitation validity again at mutation time and allows host deletion after closing", () => {
  const clock = vi.spyOn(Date, "now");
  clock.mockReturnValue(Date.parse("2026-11-30T00:00:00Z"));
  const { code, host, first, second } = mailbox({
    ...event, start: "2026-12-01T00:00:00Z", end: "2026-12-02T00:00:00Z",
  });
  expect(submitMessage(code, first, "접수 전")).toBe(false);
  expect(drawMessage(code, "host")).toBeUndefined();
  clock.mockReturnValue(Date.parse("2026-12-01T00:00:00Z"));
  expect(submitMessage(code, first, "접수 중")).toBe(true);
  const id = submittedId(code, first);
  host().updateCode(first, "", false);
  expect(verifyMessageInvitation(code, first)).toBe("invalid");
  expect(resetMessageSubmission(code, first, id)).toBe(false);
  expect(submitMessage(code, first, "비활성")).toBe(false);
  host().updateCode(first, "", true);
  expect(verifyMessageInvitation(code, "ABSENT")).toBe("invalid");
  expect(verifyMessageInvitation(sampleContentCode, "EXPIRED")).toBe("expired");
  expect(submitMessage(sampleContentCode, "EXPIRED", "만료")).toBe(false);
  expect(resetMessageSubmission(sampleContentCode, "EXPIRED", id)).toBe(false);
  clock.mockReturnValue(Date.parse("2026-12-02T00:00:00Z"));
  expect(verifyMessageInvitation(code, first)).toStrictEqual({
    submitted: true, canRewrite: false, messageId: id,
  });
  expect(resetMessageSubmission(code, first, id)).toBe(false);
  expect(submitMessage(code, second, "접수 마감")).toBe(false);
  expect(deleteMessage(code, "host", id)).toBe(true);
  expect(host()).toMatchObject({ received: 0, undrawn: 0 });
});

it("retains a message when an invitation is removed and treats the reissued code as a new invite", () => {
  const { code, host, first, second } = mailbox();
  submitMessage(code, second, "원래 글");
  const id = submittedId(code, second);
  host().deleteCode(first);
  expect(submittedId(code, second)).toBe(id);
  host().deleteCode(second);
  host().addCode(second, "새 손님");
  expect(verifyMessageInvitation(code, second)).toStrictEqual(unused);
  expect(resetMessageSubmission(code, second, id)).toBe(false);
  expect(host().received).toBe(1);
  expect(() => host().addCode(second.toLowerCase(), "중복")).toThrow();
});

it("limits submissions to 1–300 usable Unicode code points", () => {
  const { code, first } = mailbox();
  for (const invalid of ["", " \n\t", "🎁".repeat(301), "a\0b", "a\uD800b"]) {
    expect(submitMessage(code, first, invalid)).toBe(false);
  }
  expect(submitMessage(code, first, "🎁".repeat(300))).toBe(true);
});
