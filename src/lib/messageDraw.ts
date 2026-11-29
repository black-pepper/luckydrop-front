export const MESSAGE_MAX_LENGTH = 300;

export const messagePhaseLabels = {
  open: "접수 중",
  closed: "접수 마감",
  scheduled: "접수 전",
} as const;

export type MessagePhase = keyof typeof messagePhaseLabels;

export function validateMessage(body: string) {
  const length = Array.from(body).length;
  return { length, valid: Boolean(body.trim()) && length <= MESSAGE_MAX_LENGTH };
}
