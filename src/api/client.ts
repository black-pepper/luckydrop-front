import type {
  ApiResponse,
  InvitationVerifyResponse,
  InvitationAccessRequest,
  DrawResponse,
  DrawParticipantParams,
  RewardResponse,
  DrawResultResponse,
  ParticipantContentDetailResponse,
  ManageContentResponse,
  ManageContentDetailResponse,
  ManageContentCreateRequest,
  ManageContentUpdateRequest,
  ManageContentDeleteResponse,
  UserInfo,
  ManageRewardResponse,
  RewardUpdateRequest,
  RewardBatchCreateRequest,
  RewardBatchUpdateRequest,
  ManageInvitationCodeResponse,
  InvitationCodeCreateRequest,
  InvitationCodeBatchCreateRequest,
  InvitationCodeUpdateRequest,
  ManageDrawResultResponse,
  ManageDrawResultsParams,
  PageResponse,
  DrawResultDeliveryUpdateRequest,
  InquiryRequest,
  UserInquiry,
  ParticipationHistory,
  ParticipationHistorySearchParams,
} from "./types";
import { supabase } from "@/lib/supabase";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
export const RATE_LIMIT_STATUS = 429;
export const RATE_LIMIT_MESSAGE = "요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
    public errorCode?: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isRateLimitError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === RATE_LIMIT_STATUS;
}

export function parseRetryAfterSeconds(retryAfter: string | null): number | undefined {
  if (!retryAfter) return undefined;

  const seconds = Number(retryAfter);
  if (!Number.isInteger(seconds) || seconds <= 0) {
    const delay = Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
    return delay > 0 ? delay : undefined;
  }

  return seconds;
}

// ── Base request helpers ────────────────────────────────────────────────────

function responseError<T>(status: number, body: Partial<ApiResponse<T>> | null, retryAfter: string | null) {
  return new ApiError(
    status,
    body?.message ?? `요청 실패 (${status})`,
    parseRetryAfterSeconds(retryAfter),
    body?.errorCode ?? body?.code,
    body?.fieldErrors,
  );
}

export async function request<T>(
  url: string,
  options?: RequestInit,
  config?: { includeAuth?: boolean }
): Promise<T> {
  const headers = new Headers(options?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (config?.includeAuth) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const res = await fetch(`${API_BASE_URL}${url}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw responseError(res.status, body, res.headers.get("Retry-After"));
  }

  const json: ApiResponse<T> = await res.json();

  if (!json.success) {
    throw responseError(400, json, res.headers.get("Retry-After"));
  }

  return json.data;
}

export const participantContentPath = (contentCode: string) =>
  `/api/contents/${encodeURIComponent(contentCode)}`;

export const manageContentPath = (contentCode: string) =>
  `/api/manage/contents/${encodeURIComponent(contentCode)}`;

export function verifyInvitation(
  contentCode: string,
  invitationCode: string,
  options?: { includeAuth?: boolean; signal?: AbortSignal },
): Promise<InvitationVerifyResponse> {
  return request<InvitationVerifyResponse>(`${participantContentPath(contentCode)}/verify`, {
    method: "POST",
    body: JSON.stringify({ invitationCode } satisfies InvitationAccessRequest),
    cache: "no-store",
    signal: options?.signal,
  }, { includeAuth: options?.includeAuth });
}

export function executeDraw(
  { contentCode, invitationCode }: DrawParticipantParams,
  signal?: AbortSignal,
): Promise<DrawResponse> {
  return request<DrawResponse>(`${participantContentPath(contentCode)}/draw/execute`, {
    method: "POST",
    body: JSON.stringify({ invitationCode } satisfies InvitationAccessRequest),
    cache: "no-store",
    signal,
  }, { includeAuth: true });
}

function getDrawData<T>(
  resource: "rewards" | "results",
  { contentCode, invitationCode }: DrawParticipantParams,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ invitationCode });
  return request<T>(`${participantContentPath(contentCode)}/draw/${resource}?${query}`, { cache: "no-store", signal });
}

export function getRewards(params: DrawParticipantParams, signal?: AbortSignal) {
  return getDrawData<RewardResponse[]>("rewards", params, signal);
}

export function getResults(params: DrawParticipantParams, signal?: AbortSignal) {
  return getDrawData<DrawResultResponse[]>("results", params, signal);
}

async function authFetch(
  url: string,
  options?: RequestInit,
  expectedUserId?: string,
  config?: { requireSession?: boolean },
): Promise<Response> {
  let sessionResult;
  try {
    sessionResult = await supabase.auth.getSession();
  } catch (error) {
    if (config?.requireSession) {
      options?.signal?.throwIfAborted();
      throw new ApiError(401, "로그인 세션을 확인한 뒤 다시 시도해 주세요.");
    }
    throw error;
  }
  const { data, error } = sessionResult;
  options?.signal?.throwIfAborted();
  if (config?.requireSession && (error || !data.session?.access_token)) {
    throw new ApiError(401, "로그인 세션을 확인한 뒤 다시 시도해 주세요.");
  }
  if (expectedUserId !== undefined && data.session?.user.id !== expectedUserId) {
    throw new DOMException("The authenticated account changed.", "AbortError");
  }
  const token = data.session?.access_token;

  const headers = {
    "Content-Type": "application/json",
    ...Object.fromEntries(new Headers(options?.headers)),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(`${API_BASE_URL}${url}`, { ...options, headers });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (res.status === 401 && (body?.errorCode ?? body?.code) === "TOKEN_EXPIRED" &&
        token && (await supabase.auth.getSession()).data.session?.access_token === token && !options?.signal?.aborted) {
      // 토큰 만료 시에만 signOut. SIGNED_OUT 이벤트 → ProtectedRoute가 /manage/login으로 리다이렉트.
      await supabase.auth.signOut();
    }
    throw responseError(res.status, body, res.headers.get("Retry-After"));
  }

  return res;
}

export async function openEventStream(
  url: string,
  signal: AbortSignal,
  credentials: { userId: string } | { invitationCode: string },
) {
  const headers = new Headers({ Accept: "text/event-stream" });
  const options: RequestInit = { signal, headers, cache: "no-store" };
  if ("userId" in credentials) return authFetch(url, options, credentials.userId, { requireSession: true });
  headers.set("X-Invitation-Code", credentials.invitationCode);
  const res = await fetch(`${API_BASE_URL}${url}`, options);
  if (!res.ok) throw responseError(res.status, await res.json().catch(() => null), res.headers.get("Retry-After"));
  return res;
}

export async function authRequest<T>(
  url: string,
  options?: RequestInit,
  expectedUserId?: string,
  config?: { requireSession?: boolean },
): Promise<T> {
  const res = await authFetch(url, options, expectedUserId, config);
  const json: ApiResponse<T> = await res.json();

  if (!json.success) {
    throw responseError(400, json, res.headers.get("Retry-After"));
  }

  return json.data;
}

// ── Participant content detail ──────────────────────────────────────────────

export async function getParticipantContentDetail(
  contentCode: string,
  signal?: AbortSignal,
): Promise<ParticipantContentDetailResponse> {
  return request<ParticipantContentDetailResponse>(
    participantContentPath(contentCode),
    { cache: "no-store", signal },
  );
}

// ── Manage Content API ─────────────────────────────────────────────────────

export async function getManageContents(scope?: UserRequestScope): Promise<ManageContentResponse[]> {
  return authRequest<ManageContentResponse[]>("/api/manage/contents", { cache: "no-store", ...(scope && { signal: scope.signal }) }, scope?.userId);
}

export async function createManageContent(
  payload: ManageContentCreateRequest,
  scope?: UserRequestScope,
): Promise<ManageContentResponse> {
  return authRequest<ManageContentResponse>("/api/manage/contents", {
    method: "POST",
    body: JSON.stringify(payload),
    ...(scope && { signal: scope.signal }),
  }, scope?.userId);
}

export async function getManageContentDetail(
  contentCode: string,
  scope?: UserRequestScope,
): Promise<ManageContentDetailResponse> {
  return authRequest<ManageContentDetailResponse>(
    manageContentPath(contentCode),
    { cache: "no-store", ...(scope && { signal: scope.signal }) },
    scope?.userId,
  );
}

export async function updateManageContent(
  contentCode: string,
  payload: ManageContentUpdateRequest,
  scope?: UserRequestScope,
): Promise<ManageContentResponse> {
  return authRequest<ManageContentResponse>(
    manageContentPath(contentCode),
    {
      method: "PUT",
      body: JSON.stringify(payload),
      ...(scope && { signal: scope.signal }),
    },
    scope?.userId
  );
}

export async function deleteManageContent(
  contentCode: string,
  scope?: UserRequestScope,
): Promise<ManageContentDeleteResponse> {
  return authRequest<ManageContentDeleteResponse>(
    manageContentPath(contentCode),
    { method: "DELETE", ...(scope && { signal: scope.signal }) },
    scope?.userId,
  );
}

// ── User API ────────────────────────────────────────────────────────────────

type UserRequestScope = { userId: string; signal: AbortSignal };

export function isUserInfo(value: unknown): value is UserInfo {
  if (typeof value !== "object" || value === null) return false;
  const user = value as Partial<UserInfo>;
  return typeof user.profileCompleted === "boolean"
    && (typeof user.name === "string" || user.name === null)
    && (user.createdAt === undefined || typeof user.createdAt === "string");
}

export async function getCurrentUser({ userId, signal }: UserRequestScope): Promise<UserInfo> {
  const user = await authRequest<UserInfo>("/user", { signal, cache: "no-store" }, userId);
  signal.throwIfAborted();
  if (!isUserInfo(user)) throw new Error("Unexpected current user response.");
  return user;
}

export async function updateCurrentUser(payload: { name: string }, { userId, signal }: UserRequestScope): Promise<UserInfo> {
  return authRequest<UserInfo>("/user", {
    method: "PUT",
    body: JSON.stringify(payload),
    signal,
  }, userId);
}

export async function withdrawUser({ userId, signal }: UserRequestScope): Promise<void> {
  return authRequest<void>("/user", {
    method: "DELETE",
    signal,
  }, userId);
}

// ── My Participation History API ───────────────────────────────────────────

export async function getMyParticipationHistories(
  params: ParticipationHistorySearchParams = {}
): Promise<PageResponse<ParticipationHistory>> {
  const sp = new URLSearchParams();
  if (params.keyword?.trim()) sp.set("keyword", params.keyword.trim());
  if (params.status) sp.set("status", params.status);
  sp.set("page", String(params.page ?? 0));
  sp.set("size", String(params.size ?? 20));

  return authRequest<PageResponse<ParticipationHistory>>(
    `/api/me/participation-histories?${sp.toString()}`
  );
}

// ── Manage Reward API ──────────────────────────────────────────────────────

export async function getManageRewardsByContent(contentCode: string): Promise<ManageRewardResponse[]> {
  return authRequest<ManageRewardResponse[]>(
    `${manageContentPath(contentCode)}/draw/rewards`
  );
}

export async function createManageReward(contentCode: string, payload: RewardUpdateRequest): Promise<ManageRewardResponse> {
  return authRequest<ManageRewardResponse>(`${manageContentPath(contentCode)}/draw/rewards`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateManageReward(
  contentCode: string,
  rewardId: number,
  payload: RewardUpdateRequest
): Promise<ManageRewardResponse> {
  return authRequest<ManageRewardResponse>(`${manageContentPath(contentCode)}/draw/rewards/${rewardId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteManageReward(contentCode: string, rewardId: number): Promise<void> {
  return authRequest<void>(`${manageContentPath(contentCode)}/draw/rewards/${rewardId}`, { method: "DELETE" });
}

export async function createManageRewards(
  contentCode: string,
  payload: RewardBatchCreateRequest
): Promise<ManageRewardResponse[]> {
  return authRequest<ManageRewardResponse[]>(`${manageContentPath(contentCode)}/draw/rewards/batch`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateManageRewards(
  contentCode: string,
  payload: RewardBatchUpdateRequest
): Promise<ManageRewardResponse[]> {
  return authRequest<ManageRewardResponse[]>(`${manageContentPath(contentCode)}/draw/rewards/batch`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteAllManageRewardsByContent(contentCode: string): Promise<void> {
  return authRequest<void>(
    `${manageContentPath(contentCode)}/draw/rewards/batch`,
    { method: "DELETE" }
  );
}

// ── Manage Invitation Code API (추첨 코드) ─────────────────────────────────

export async function getManageInvitationCodesByContent(contentCode: string, signal?: AbortSignal, expectedUserId?: string): Promise<ManageInvitationCodeResponse[]> {
  return authRequest<ManageInvitationCodeResponse[]>(
    `${manageContentPath(contentCode)}/invitation-codes`,
    { cache: "no-store", signal },
    expectedUserId,
  );
}

export function getManageInvitationCode(contentCode: string, invitationCodeId: number, signal?: AbortSignal): Promise<ManageInvitationCodeResponse> {
  return authRequest<ManageInvitationCodeResponse>(`${manageContentPath(contentCode)}/invitation-codes/${invitationCodeId}`, { cache: "no-store", signal });
}

export async function createManageInvitationCode(contentCode: string, payload: InvitationCodeCreateRequest): Promise<ManageInvitationCodeResponse> {
  return authRequest<ManageInvitationCodeResponse>(`${manageContentPath(contentCode)}/invitation-codes`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createManageInvitationCodesBatch(
  contentCode: string,
  payload: InvitationCodeBatchCreateRequest,
  scope?: UserRequestScope,
): Promise<ManageInvitationCodeResponse[]> {
  return authRequest<ManageInvitationCodeResponse[]>(`${manageContentPath(contentCode)}/invitation-codes/batch`, {
    method: "POST",
    body: JSON.stringify(payload),
    ...(scope && { signal: scope.signal }),
  }, scope?.userId);
}

export async function updateManageInvitationCode(
  contentCode: string,
  invitationCodeId: number,
  payload: InvitationCodeUpdateRequest
): Promise<ManageInvitationCodeResponse> {
  return authRequest<ManageInvitationCodeResponse>(`${manageContentPath(contentCode)}/invitation-codes/${invitationCodeId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteManageInvitationCode(contentCode: string, invitationCodeId: number): Promise<void> {
  return authRequest<void>(`${manageContentPath(contentCode)}/invitation-codes/${invitationCodeId}`, { method: "DELETE" });
}

// ── Manage Draw Results API ─────────────────────────────────────────────────

export async function getManageDrawResults(
  contentCode: string,
  params: ManageDrawResultsParams
): Promise<PageResponse<ManageDrawResultResponse>> {
  const sp = new URLSearchParams();
  if (params.drawnAtFrom) sp.set("drawnAtFrom", params.drawnAtFrom);
  if (params.drawnAtTo) sp.set("drawnAtTo", params.drawnAtTo);
  if (params.delivered !== undefined) sp.set("delivered", String(params.delivered));
  if (params.invitationCode) sp.set("invitationCode", params.invitationCode);
  if (params.rewardName) sp.set("rewardName", params.rewardName);
  sp.set("page", String(params.page ?? 0));
  sp.set("size", String(params.size ?? 20));
  return authRequest<PageResponse<ManageDrawResultResponse>>(
    `${manageContentPath(contentCode)}/draw/results?${sp}`
  );
}

// ── Inquiry API ────────────────────────────────────────────────────────────

export async function getUserInquiries(): Promise<UserInquiry[]> {
  return authRequest<UserInquiry[]>("/user/inquiries");
}

export async function getUserInquiry(inquiryId: number): Promise<UserInquiry> {
  return authRequest<UserInquiry>(`/user/inquiries/${inquiryId}`);
}

export async function createInquiry(payload: InquiryRequest): Promise<void> {
  return request<void>("/inquiries", {
    method: "POST",
    body: JSON.stringify(payload),
  }, { includeAuth: true });
}

export async function createManageInquiry(payload: InquiryRequest, account: { userId: string; signal: AbortSignal }): Promise<void> {
  return authRequest<void>("/inquiries", {
    method: "POST",
    body: JSON.stringify(payload),
    signal: account.signal,
  }, account.userId, { requireSession: true });
}

export async function updateDeliveryStatus(
  contentCode: string,
  drawResultId: number,
  payload: DrawResultDeliveryUpdateRequest
): Promise<ManageDrawResultResponse> {
  return authRequest<ManageDrawResultResponse>(
    `${manageContentPath(contentCode)}/draw/results/${drawResultId}/delivery`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}
