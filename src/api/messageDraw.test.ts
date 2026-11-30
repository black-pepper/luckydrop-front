import { afterEach, expect, it, vi } from "vitest";
import { drawMessage, deleteMessage, resetMessageSubmission, verifyMessageInvitation } from "./messageDraw";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-jwt" } } }) } },
}));
afterEach(() => vi.unstubAllGlobals());

it("uses public JSON POST bodies and numeric reset IDs without sending the invite in the URL", async () => {
  const fetch = vi.fn(async () => Response.json({ success: true, data: { submitted: false, canRewrite: false, messageId: null } }));
  vi.stubGlobal("fetch", fetch);
  await verifyMessageInvitation("A/B", "T-010_AB");
  await resetMessageSubmission("A/B", "T-010_AB", 42);
  expect(fetch).toHaveBeenNthCalledWith(1, "/api/draw/contents/A%2FB/message-access", expect.objectContaining({
    method: "POST", body: '{"invitationCode":"T-010_AB"}', cache: "no-store",
  }));
  expect(fetch).toHaveBeenNthCalledWith(2, "/api/draw/contents/A%2FB/my-message/reset", expect.objectContaining({
    method: "POST", body: '{"invitationCode":"T-010_AB","messageId":42}', cache: "no-store",
  }));
});

it("uses an authenticated bodyless draw and accepts an envelope without data on delete", async () => {
  const fetch = vi.fn(async () => Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  await drawMessage("A");
  await expect(deleteMessage("A", 42)).resolves.toBeUndefined();
  expect(fetch).toHaveBeenNthCalledWith(1, "/api/manage/contents/A/message-draws", {
    method: "POST", cache: "no-store", headers: { Authorization: "Bearer test-jwt", "Content-Type": "application/json" },
  });
  expect(fetch).toHaveBeenNthCalledWith(2, "/api/manage/contents/A/messages/42", expect.objectContaining({ method: "DELETE" }));
});

it("preserves status, error code, field messages and Retry-After", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    success: false, message: "다시 시도", errorCode: "MESSAGE_RETRYABLE", fieldErrors: { body: "본문 확인" },
  }, { status: 503, headers: { "Retry-After": "3" } })));
  await expect(drawMessage("A")).rejects.toMatchObject({
    status: 503, errorCode: "MESSAGE_RETRYABLE", fieldErrors: { body: "본문 확인" }, retryAfterSeconds: 3,
  });
});
