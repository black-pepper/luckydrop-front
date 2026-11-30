import { ApiError } from "@/api/client";
import type { MessageSubmissionStatus } from "@/api/types";

export const MESSAGE_MAX_LENGTH = 300;

export const messagePhaseLabels = {
  open: "접수 중",
  closed: "접수 마감",
  scheduled: "접수 전",
} as const;

export type MessagePhase = keyof typeof messagePhaseLabels;

export function validateMessage(body: string) {
  const length = Array.from(body).length;
  // A Unicode-mode match detects NUL and unpaired surrogates without rejecting emoji.
  const hasInvalidCharacter = body.includes("\0") || /[\uD800-\uDFFF]/u.test(body);
  return {
    length,
    hasInvalidCharacter,
    valid: Boolean(body.trim()) && length <= MESSAGE_MAX_LENGTH && !hasInvalidCharacter,
  };
}

export function messagePhase(status: MessageSubmissionStatus): MessagePhase {
  const phases = { SCHEDULED: "scheduled", OPEN: "open", CLOSED: "closed" } as const;
  return phases[status];
}

export function messageError(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  const message = Object.values(error.fieldErrors ?? {}).join(" ") || error.message;
  return error.retryAfterSeconds ? `${message} ${error.retryAfterSeconds}초 후 다시 시도해 주세요.` : message;
}

export function manageMessageError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "로그인 세션을 확인한 뒤 다시 시도해 주세요.";
    if (error.status === 403 || error.status === 404) return "이 항목을 찾을 수 없거나 접근 권한이 없어요.";
  }
  return messageError(error, fallback);
}

export function isUncertainWrite(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 429;
}
