import type { HostState, Match, VersusAction, VersusConfig, VersusMode } from "@/api/versus";

export const modeLabel: Record<VersusMode, string> = { BALANCE: "밸런스 게임", WORLD_CUP: "이상형 월드컵" };
export const statusLabel = { READY: "시작 전", IN_PROGRESS: "진행 중", PAUSED: "중단", COMPLETED: "종료" };

export const versusPath = (code: string) => `/vs/${encodeURIComponent(code)}`;
export const screenPath = (code: string) => `/manage/${encodeURIComponent(code)}/screen`;

export function roundLabel(roundNo: number) {
  return roundNo === 2 ? "결승" : `${roundNo}강`;
}

export function matchTitle(mode: VersusMode, match: Match) {
  return mode === "BALANCE" ? match.question : roundLabel(match.roundNo);
}

export function matchProgress(mode: VersusMode, match: Match) {
  if (match.voteNumber == null) return null;
  const label = mode === "BALANCE" ? "질문" : roundLabel(match.roundNo);
  return `${label} ${match.voteNumber} / ${match.voteMatchCount}`;
}

export function hostNextAction(state: HostState, match: Match): VersusAction {
  if (match.phase === "OPEN") return "CLOSE";
  return state.schedule.some((item) => item.phase === "PENDING") ? "NEXT" : "COMPLETE";
}

export const percent = (ratio: number | null) => `${Math.round((ratio ?? 0) * 100)}%`;

export function normalizeVersusConfig(config: VersusConfig): VersusConfig {
  return config.mode === "BALANCE"
    ? { mode: config.mode, questions: config.questions.map(({ question, a, b }) => ({ question: question.trim(), a: a.trim(), b: b.trim() })) }
    : { mode: config.mode, candidates: config.candidates.map((candidate) => candidate.trim()) };
}

export function validateVersusConfig(config: VersusConfig) {
  const normalized = normalizeVersusConfig(config);
  const errors: Record<string, string> = {};
  if (normalized.mode === "WORLD_CUP") {
    if (normalized.candidates.length < 2) errors.candidates = "후보를 2명 이상 추가해 주세요.";
    normalized.candidates.forEach((name, index) => {
      if (!name || name.length > 40) errors[`candidates[${index}]`] = "후보명을 1~40자로 입력해 주세요.";
    });
  } else {
    if (!normalized.questions.length) errors.questions = "질문을 1개 이상 추가해 주세요.";
    normalized.questions.forEach(({ question, a, b }, index) => {
      if (!question || question.length > 80) errors[`questions[${index}].question`] = "질문을 1~80자로 입력해 주세요.";
      if (!a || a.length > 40) errors[`questions[${index}].a`] = "선택지를 1~40자로 입력해 주세요.";
      if (!b || b.length > 40) errors[`questions[${index}].b`] = "선택지를 1~40자로 입력해 주세요.";
      else if (a === b) errors[`questions[${index}].b`] = "서로 다른 두 선택지를 입력해 주세요.";
    });
  }
  return errors;
}
