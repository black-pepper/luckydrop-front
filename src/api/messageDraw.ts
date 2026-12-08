import { authRequest, request } from "./client";
import type { MessageAccessResponse, MessageSummary, ReceivedMessage } from "./types";

function accessMessage(
  contentCode: string,
  action: "messages/verify" | "messages" | "messages/reset",
  payload: { invitationCode: string; body?: string; messageId?: number },
) {
  return request<MessageAccessResponse>(
    `/api/draw/contents/${encodeURIComponent(contentCode)}/${action}`,
    { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
  );
}

export function verifyMessageInvitation(contentCode: string, invitationCode: string) {
  return accessMessage(contentCode, "messages/verify", { invitationCode });
}

export function submitMessage(contentCode: string, invitationCode: string, body: string) {
  return accessMessage(contentCode, "messages", { invitationCode, body });
}

export function resetMessageSubmission(contentCode: string, invitationCode: string, messageId: number) {
  return accessMessage(contentCode, "messages/reset", { invitationCode, messageId });
}

function manageMessages<T>(contentCode: string, resource: string, method = "GET") {
  return authRequest<T>(`/api/manage/contents/${encodeURIComponent(contentCode)}/${resource}`, {
    method,
    cache: "no-store",
  });
}

export function getMessageSummary(contentCode: string) {
  return manageMessages<MessageSummary>(contentCode, "messages/summary");
}

export function getReceivedMessages(contentCode: string) {
  return manageMessages<ReceivedMessage[]>(contentCode, "messages");
}

export function getReceivedMessage(contentCode: string, messageId: number) {
  return manageMessages<ReceivedMessage>(contentCode, `messages/${messageId}`);
}

export function drawMessage(contentCode: string) {
  return manageMessages<ReceivedMessage>(contentCode, "messages/draw", "POST");
}

export function deleteMessage(contentCode: string, messageId: number) {
  return manageMessages<void>(contentCode, `messages/${messageId}`, "DELETE");
}
