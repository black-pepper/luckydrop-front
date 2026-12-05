import { afterEach, expect, it, vi } from "vitest";
import {
  createManageContent, createManageInvitationCode, deleteManageInvitationCode, getManageInvitationCode,
  getManageInvitationCodesByContent, getParticipantContentDetail, updateManageInvitationCode,
} from "./client";
import {
  deleteMessage, drawMessage, getMessageSummary, getReceivedMessage, getReceivedMessages,
  resetMessageSubmission, submitMessage, verifyMessageInvitation,
} from "./messageDraw";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-jwt" } } }) } },
}));
afterEach(() => vi.unstubAllGlobals());

it("reads public detail and sends the invitation only in the three public JSON POST bodies", async () => {
  const unused = { submitted: false, canRewrite: false, messageId: null };
  const used = { submitted: true, canRewrite: true, messageId: 42 };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { type: "MESSAGEBOX", submissionStatus: "OPEN", endAt: null } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: unused }))
    .mockResolvedValueOnce(Response.json({ success: true, data: used }))
    .mockResolvedValueOnce(Response.json({ success: true, data: unused }));
  vi.stubGlobal("fetch", fetch);

  await expect(getParticipantContentDetail("A/B")).resolves.toMatchObject({ submissionStatus: "OPEN", endAt: null });
  await expect(verifyMessageInvitation("A/B", "T-010_AB")).resolves.toEqual(unused);
  await expect(submitMessage("A/B", "T-010_AB", "한마디")).resolves.toEqual(used);
  await expect(resetMessageSubmission("A/B", "T-010_AB", 42)).resolves.toEqual(unused);
  const headers = new Headers({ "Content-Type": "application/json" });
  expect(fetch.mock.calls).toEqual([
    ["/api/draw/contents/A%2FB", { cache: "no-store", headers }],
    ["/api/draw/contents/A%2FB/message-access", {
      method: "POST", body: '{"invitationCode":"T-010_AB"}', cache: "no-store", headers,
    }],
    ["/api/draw/contents/A%2FB/my-message", {
      method: "POST", body: '{"invitationCode":"T-010_AB","body":"한마디"}', cache: "no-store", headers,
    }],
    ["/api/draw/contents/A%2FB/my-message/reset", {
      method: "POST", body: '{"invitationCode":"T-010_AB","messageId":42}', cache: "no-store", headers,
    }],
  ]);
});

it("uses authenticated summary, draw, list, detail and deletion routes", async () => {
  const summary = { receivedCount: 2, unopenedCount: 1, submissionStatus: "CLOSED", endAt: null, drawState: "AVAILABLE" };
  const message = { messageId: 42, body: "본문", drawn: false, drawnAt: null };
  const drawn = { ...message, drawn: true, drawnAt: "2026-11-30T04:24:00Z" };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: summary }))
    .mockResolvedValueOnce(Response.json({ success: true, data: drawn }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [message, drawn] }))
    .mockResolvedValueOnce(Response.json({ success: true, data: message }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);

  await expect(getMessageSummary("A/B")).resolves.toEqual(summary);
  await expect(drawMessage("A/B")).resolves.toEqual(drawn);
  await expect(getReceivedMessages("A/B")).resolves.toEqual([message, drawn]);
  await expect(getReceivedMessage("A/B", 42)).resolves.toEqual(message);
  await expect(deleteMessage("A/B", 42)).resolves.toBeUndefined();

  const headers = { Authorization: "Bearer test-jwt", "Content-Type": "application/json" };
  const base = "/api/manage/contents/A%2FB/messages";
  expect(fetch.mock.calls).toEqual([
    ["/api/manage/contents/A%2FB/message-summary", { method: "GET", cache: "no-store", headers }],
    ["/api/manage/contents/A%2FB/message-draws", { method: "POST", cache: "no-store", headers }],
    [base, { method: "GET", cache: "no-store", headers }],
    [base + "/42", { method: "GET", cache: "no-store", headers }],
    [base + "/42", { method: "DELETE", cache: "no-store", headers }],
  ]);
});

it("uses the content code for creation and the returned numeric ID for invitation management", async () => {
  const invitation = { id: 73, code: "T-010_AB", name: "", active: true, allowedDrawCount: 1 };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { code: "A/B" } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: invitation }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [invitation] }))
    .mockResolvedValueOnce(Response.json({ success: true, data: invitation }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { ...invitation, active: false } }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  const content = { type: "MESSAGEBOX", title: "송별회", description: "질문", startAt: null, endAt: null };
  const code = { contentCode: "A/B", code: "t-010_ab", allowedDrawCount: 1, expiresAt: null };
  const update = { name: invitation.name, active: false };

  await expect(createManageContent(content)).resolves.toMatchObject({ code: "A/B" });
  await expect(createManageInvitationCode(code)).resolves.toEqual(invitation);
  await getManageInvitationCodesByContent("A/B");
  await getManageInvitationCode(invitation.id);
  await updateManageInvitationCode(invitation.id, update);
  await expect(deleteManageInvitationCode(invitation.id)).resolves.toBeUndefined();

  const base = "/api/manage/invitation-codes";
  const headers = { Authorization: "Bearer test-jwt", "Content-Type": "application/json" };
  expect(fetch.mock.calls).toEqual([
    ["/api/manage/contents", { method: "POST", body: JSON.stringify(content), headers }],
    [base, { method: "POST", body: JSON.stringify(code), headers }],
    [base + "?contentCode=A%2FB", { cache: "no-store", headers }],
    [base + "/73", { cache: "no-store", headers }],
    [base + "/73", { method: "PUT", body: JSON.stringify(update), headers }],
    [base + "/73", { method: "DELETE", headers }],
  ]);
});

it.each([
  [400, "VALIDATION_FAILED", { body: "본문 확인" }, null, undefined],
  [401, "UNAUTHORIZED", undefined, null, undefined],
  [403, undefined, undefined, null, undefined],
  [404, "MESSAGE_NOT_FOUND", undefined, null, undefined],
  [409, "MESSAGE_ALREADY_DRAWN", undefined, null, undefined],
  [429, "RATE_LIMIT_EXCEEDED", undefined, "30", 30],
  [503, "MESSAGE_RETRYABLE", undefined, "1", 1],
] as const)("preserves HTTP %s and the error envelope", async (status, errorCode, fieldErrors, retryAfter, seconds) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    success: false, message: "요청 실패", errorCode, fieldErrors,
  }, { status, headers: retryAfter ? { "Retry-After": retryAfter } : undefined })));
  await expect(drawMessage("A")).rejects.toMatchObject({
    status, message: "요청 실패", errorCode, fieldErrors, retryAfterSeconds: seconds,
  });
});
