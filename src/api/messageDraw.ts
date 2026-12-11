import { authRequest, manageContentPath, participantContentPath, request } from "./client";
import type { MessageSubmissionResponse, MessageSummary, ReceivedMessage } from "./types";

function accessMessage(
  contentCode: string,
  action: "message" | "message/reset",
  payload: { invitationCode: string; body?: string; messageId?: number },
) {
  return request<MessageSubmissionResponse>(
    `${participantContentPath(contentCode)}/${action}`,
    { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
  );
}

export function submitMessage(contentCode: string, invitationCode: string, body: string) {
  return accessMessage(contentCode, "message", { invitationCode, body });
}

export function resetMessageSubmission(contentCode: string, invitationCode: string, messageId: number) {
  return accessMessage(contentCode, "message/reset", { invitationCode, messageId });
}

function manageMessages<T>(contentCode: string, resource: string, method = "GET") {
  return authRequest<T>(`${manageContentPath(contentCode)}/${resource}`, {
    method,
    cache: "no-store",
  });
}

export function getMessageSummary(contentCode: string) {
  return manageMessages<MessageSummary>(contentCode, "message/summary");
}

export function getReceivedMessages(contentCode: string) {
  return manageMessages<ReceivedMessage[]>(contentCode, "message");
}

export function getReceivedMessage(contentCode: string, messageId: number) {
  return manageMessages<ReceivedMessage>(contentCode, `message/${messageId}`);
}

export function drawMessage(contentCode: string) {
  return manageMessages<ReceivedMessage>(contentCode, "message/draw", "POST");
}

export function deleteMessage(contentCode: string, messageId: number) {
  return manageMessages<void>(contentCode, `message/${messageId}`, "DELETE");
}
