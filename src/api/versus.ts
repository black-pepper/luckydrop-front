import { ApiError, authRequest, manageContentPath, openEventStream, participantContentPath, request } from "./client";
import type { InvitationAccessRequest, InvitationVerifyResponse } from "./types";

export type VersusMode = "BALANCE" | "WORLD_CUP";
export type VersusStatus = "READY" | "IN_PROGRESS" | "PAUSED" | "COMPLETED";
export type Side = "A" | "B";
export type VersusAction = "OPEN_LOBBY" | "CANCEL_LOBBY" | "START" | "CLOSE" | "NEXT" | "PAUSE" | "RESUME" | "COMPLETE";

export type VersusQuestion = { question: string; a: string; b: string };
export type VersusConfig =
  | { mode: "BALANCE"; questions: VersusQuestion[] }
  | { mode: "WORLD_CUP"; candidates: string[] };
export type VersusCreateConfig = { mode: VersusMode };
export type SavedVersusConfig = VersusConfig & { controlVersion: number };
export type VersusInvitation = { mode: VersusMode; status: VersusStatus; lobbyOpen: boolean; nickname: string };

export function verifyVersusInvitation(contentCode: string, invitationCode: string, signal: AbortSignal) {
  return request<Extract<InvitationVerifyResponse, { type: "VERSUS" }>>(`${participantContentPath(contentCode)}/versus/verify`, {
    cache: "no-store",
    method: "POST",
    body: JSON.stringify({ invitationCode } satisfies InvitationAccessRequest),
    signal,
  });
}

export type Match = {
  matchCode: string;
  roundNo: number;
  slotNumber: number;
  slotCount: number;
  voteNumber?: number;
  voteMatchCount: number;
  phase: "PENDING" | "OPEN" | "CLOSED" | "BYE" | "VOID";
  question?: string;
  a?: string;
  b?: string;
};

export type Tally = { aCount: number; bCount: number; aRatio: number | null; bRatio: number | null; noResponses: boolean };
export type ModerationChat = { chatCode: string; nickname: string; body: string; createdAt: string };
export type Chat = ModerationChat & { side: Side };
type LiveSide = { count: number; nicknames: string[] };

type BaseState = {
  mode: VersusMode;
  status: VersusStatus;
  lobbyOpen: boolean;
  chatEnabled: boolean;
  revision: number;
  currentMatchCode?: string;
  finalTally?: Tally;
};
export type HostState = BaseState & {
  controlVersion: number;
  schedule: Match[];
  moderationChats: ModerationChat[];
  lastActionAt?: string;
  pausedAt?: string;
  completedAt?: string;
};
export type MainState = BaseState & {
  match?: Match;
  aLive?: LiveSide;
  bLive?: LiveSide;
  aRecentChats?: Chat[];
  bRecentChats?: Chat[];
};
export type ParticipantState = BaseState & {
  match?: Match;
  liveTally?: Tally;
  aLive?: LiveSide;
  bLive?: LiveSide;
  chatWindow?: ChatPage & { totalCount: number };
  nickname: string;
  side: Side | null;
  voteVersion: number;
  lastRequestId: string | null;
};

type ControlResponse = { controlVersion: number; revision: number; status: VersusStatus; currentMatchCode: string | null };
type VoteResponse = { side: Side | null; voteVersion: number; requestId: string; revision: number };
type ChatAccepted = { chatCode: string; acceptedAt: string; revision: number };
export type FinalMatch = { match: Match; tally?: Tally; winnerSide?: Side };
export type VersusResults = {
  mode: VersusMode;
  completedAt: string;
  expiresAt: string;
  matches: FinalMatch[];
  bracketSize: number | null;
  champion: string | null;
};
type ChatPage = { items: Chat[]; nextCursor: string | null };
export type ParticipantChatPage = ChatPage & { revision: number };

export type HostAccess = { role: "host"; contentCode: string; userId: string };
export type MainAccess = { role: "main"; contentCode: string; userId: string };
export type ParticipantAccess = { role: "participant"; contentCode: string; invitationCode: string; sessionId: string };
export type VersusAccess = HostAccess | MainAccess | ParticipantAccess;
export type ResultsAccess = HostAccess | ParticipantAccess;
export type StateForRole = { host: HostState; main: MainState; participant: ParticipantState };

export function versusQueryScope(access: ResultsAccess) {
  return ["versus", access.contentCode, access.role, access.role === "host" ? access.userId : access.sessionId] as const;
}

function versusPath(access: VersusAccess) {
  const base = access.role === "participant" ? participantContentPath : manageContentPath;
  return `${base(access.contentCode)}/versus`;
}

function versusRequest<T>(access: VersusAccess, resource: string, options?: RequestInit) {
  const path = `${versusPath(access)}${resource}`;
  const init = { cache: "no-store", ...options } satisfies RequestInit;
  return access.role === "participant"
    ? request<T>(path, { ...init, headers: { "X-Invitation-Code": access.invitationCode } })
    : authRequest<T>(path, init, access.userId, { requireSession: true });
}

function write(method: string, body: object, signal: AbortSignal) {
  return { method, body: JSON.stringify(body), signal };
}

const STATE_REQUEST_TIMEOUT_MS = 10000;

async function withinStateDeadline<T>(signal: AbortSignal, task: (signal: AbortSignal) => Promise<T>) {
  signal.throwIfAborted();
  const deadline = new AbortController();
  const requestSignal = AbortSignal.any([signal, deadline.signal]);
  const timer = setTimeout(() => {
    deadline.abort(new DOMException("게임 상태 응답 시간이 초과되었습니다.", "TimeoutError"));
  }, STATE_REQUEST_TIMEOUT_MS);
  let rejectOnAbort: () => void = () => {};
  // Auth session lookup, unlike fetch, cannot be interrupted by an AbortSignal.
  const aborted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(requestSignal.reason);
    requestSignal.addEventListener("abort", rejectOnAbort, { once: true });
  });
  try {
    const result = await Promise.race([aborted, task(requestSignal)]);
    requestSignal.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    requestSignal.removeEventListener("abort", rejectOnAbort);
  }
}

export function getVersusState<A extends VersusAccess>(access: A, signal: AbortSignal) {
  return withinStateDeadline(signal, (requestSignal) =>
    versusRequest<StateForRole[A["role"]]>(access, access.role === "main" ? "/main" : "/state", { signal: requestSignal }));
}

export function openVersusEvents(access: VersusAccess, signal: AbortSignal) {
  const resource = access.role === "main" ? "/main/events" : "/events";
  return withinStateDeadline(signal, async (requestSignal) => {
    const response = await openEventStream(`${versusPath(access)}${resource}`, requestSignal, access);
    if (requestSignal.aborted) {
      void response.body?.cancel().catch(() => {});
      requestSignal.throwIfAborted();
    }
    return response;
  });
}

export const getVersusConfig = (access: HostAccess, signal: AbortSignal) =>
  versusRequest<SavedVersusConfig>(access, "/config", { signal });

export const updateVersusConfig = (access: HostAccess, config: VersusConfig, expectedControlVersion: number, signal: AbortSignal) =>
  versusRequest<SavedVersusConfig>(access, "/config", write("PUT", { ...config, expectedControlVersion }, signal));

export const controlVersus = (access: HostAccess, action: VersusAction, expectedControlVersion: number, matchCode: string | undefined, signal: AbortSignal) =>
  versusRequest<ControlResponse>(access, "/actions", write("POST", { action, expectedControlVersion, matchCode }, signal));

export const setVersusChatEnabled = (access: HostAccess, enabled: boolean, expectedControlVersion: number, signal: AbortSignal) =>
  versusRequest<ControlResponse>(access, "/chat-settings", write("PUT", { enabled, expectedControlVersion }, signal));

export const hideVersusChat = (access: HostAccess, chatCode: string, signal: AbortSignal) =>
  versusRequest<void>(access, `/chats/${encodeURIComponent(chatCode)}`, write("PATCH", { hidden: true }, signal));

export const voteVersus = (access: ParticipantAccess, matchCode: string, side: Side | null, expectedVoteVersion: number, requestId: string, signal: AbortSignal) =>
  versusRequest<VoteResponse>(access, `/matches/${encodeURIComponent(matchCode)}/vote`, write("PUT", { side, expectedVoteVersion, requestId }, signal));

export const sendVersusChat = (access: ParticipantAccess, matchCode: string, body: string, requestId: string, signal: AbortSignal) =>
  versusRequest<ChatAccepted>(access, `/matches/${encodeURIComponent(matchCode)}/chats`, write("POST", { body, requestId }, signal));

export const getVersusChatReceipt = (access: ParticipantAccess, requestId: string, signal: AbortSignal) =>
  versusRequest<{ accepted: boolean }>(access, `/chats/receipts/${encodeURIComponent(requestId)}`, { signal });

export const getVersusResults = (access: ResultsAccess, signal: AbortSignal) =>
  versusRequest<VersusResults>(access, "/results", { signal });

export function getVersusResultChats(access: ResultsAccess, matchCode: string, side: Side, cursor: string | null, signal: AbortSignal) {
  const query = new URLSearchParams({ side });
  if (cursor) query.set("cursor", cursor);
  return versusRequest<ChatPage>(access, `/matches/${encodeURIComponent(matchCode)}/chats?${query}`, { signal });
}

export function getVersusLiveChats(access: ParticipantAccess, matchCode: string, cursor: string, signal: AbortSignal) {
  const query = new URLSearchParams({ cursor });
  return withinStateDeadline(signal, (requestSignal) =>
    versusRequest<ParticipantChatPage>(access, `/matches/${encodeURIComponent(matchCode)}/chats?${query}`, { signal: requestSignal }));
}

export function isVersusAccessError(error: unknown) {
  return error instanceof ApiError && (
    error.status === 401 || error.status === 403 ||
    ["CONTENT_NOT_FOUND", "CONTENT_ALREADY_DELETED", "CONTENT_TYPE_INVALID", "CODE_NOT_FOUND",
      "CODE_INACTIVE", "CODE_EXPIRED", "PARTICIPANT_INACTIVE"].includes(error.errorCode ?? "")
  );
}
