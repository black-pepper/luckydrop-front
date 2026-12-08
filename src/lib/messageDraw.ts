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
