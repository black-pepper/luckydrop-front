import { afterEach, expect, it, vi } from "vitest";
import {
  createManageContent, createManageInvitationCode, deleteManageInvitationCode, getManageInvitationCode,
  getManageInvitationCodesByContent, getParticipantContentDetail, updateManageInvitationCode, verifyInvitation,
} from "./client";
import {
  deleteMessage, drawMessage, getMessageSummary, getReceivedMessage, getReceivedMessages,
  resetMessageSubmission, submitMessage,
} from "./messageDraw";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-jwt" } } }) } },
}));
afterEach(() => vi.unstubAllGlobals());

it("reads public detail and sends the invitation only in the three public JSON POST bodies", async () => {
  const unused = { submitted: false, canRewrite: false, messageId: null };
  const verified = { type: "MESSAGE", detail: unused } as const;
  const used = { submitted: true, canRewrite: true, messageId: 42 };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { type: "MESSAGE", submissionStatus: "OPEN", endAt: null } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: verified }))
    .mockResolvedValueOnce(Response.json({ success: true, data: used }))
    .mockResolvedValueOnce(Response.json({ success: true, data: unused }));
  vi.stubGlobal("fetch", fetch);

  await expect(getParticipantContentDetail("A/B")).resolves.toMatchObject({ submissionStatus: "OPEN", endAt: null });
  await expect(verifyInvitation("A/B", "T-010_AB")).resolves.toEqual(verified);
  await expect(submitMessage("A/B", "T-010_AB", "한마디")).resolves.toEqual(used);
  await expect(resetMessageSubmission("A/B", "T-010_AB", 42)).resolves.toEqual(unused);
  const headers = new Headers({ "Content-Type": "application/json" });
  expect(fetch.mock.calls).toEqual([
    ["/api/contents/A%2FB", { cache: "no-store", signal: undefined, headers }],
    ["/api/contents/A%2FB/verify", {
      method: "POST", body: '{"invitationCode":"T-010_AB"}', cache: "no-store", signal: undefined, headers,
    }],
    ["/api/contents/A%2FB/message", {
      method: "POST", body: '{"invitationCode":"T-010_AB","body":"한마디"}', cache: "no-store", headers,
    }],
    ["/api/contents/A%2FB/message/reset", {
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
  const base = "/api/manage/contents/A%2FB/message";
  expect(fetch.mock.calls).toEqual([
    [base + "/summary", { method: "GET", cache: "no-store", headers }],
    [base + "/draw", { method: "POST", cache: "no-store", headers }],
    [base, { method: "GET", cache: "no-store", headers }],
    [base + "/42", { method: "GET", cache: "no-store", headers }],
    [base + "/42", { method: "DELETE", cache: "no-store", headers }],
  ]);
});

it("uses the content code for creation and the returned numeric ID for invitation management", async () => {
  const invitation = { id: 73, code: "T-010_AB", name: "동료", active: true, allowedDrawCount: 1 };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { code: "A/B" } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: invitation }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [invitation] }))
    .mockResolvedValueOnce(Response.json({ success: true, data: invitation }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { ...invitation, active: false } }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  const content = { type: "MESSAGE", title: "송별회", description: "질문", startAt: null, endAt: null } as const;
  const code = { code: "T-010_AB", name: invitation.name, expiresAt: null };
  const update = { name: invitation.name, active: false };

  await expect(createManageContent(content)).resolves.toMatchObject({ code: "A/B" });
  await expect(createManageInvitationCode("A/B", code)).resolves.toEqual(invitation);
  await getManageInvitationCodesByContent("A/B");
  await getManageInvitationCode("A/B", invitation.id);
  await updateManageInvitationCode("A/B", invitation.id, update);
  await expect(deleteManageInvitationCode("A/B", invitation.id)).resolves.toBeUndefined();

  const base = "/api/manage/contents/A%2FB/invitation-codes";
  const headers = { Authorization: "Bearer test-jwt", "Content-Type": "application/json" };
  expect(fetch.mock.calls).toEqual([
    ["/api/manage/contents", { method: "POST", body: JSON.stringify(content), headers }],
    [base, { method: "POST", body: JSON.stringify(code), headers }],
    [base, { cache: "no-store", headers }],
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
  [503, "RETRYABLE_ERROR", undefined, "1", 1],
] as const)("preserves HTTP %s and the error envelope", async (status, errorCode, fieldErrors, retryAfter, seconds) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    success: false, message: "요청 실패", errorCode, fieldErrors,
  }, { status, headers: retryAfter ? { "Retry-After": retryAfter } : undefined })));
  await expect(drawMessage("A")).rejects.toMatchObject({
    status, message: "요청 실패", errorCode, fieldErrors, retryAfterSeconds: seconds,
  });
});
