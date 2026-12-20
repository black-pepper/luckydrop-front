import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError, RATE_LIMIT_MESSAGE, RATE_LIMIT_STATUS, createManageInvitationCodesBatch, createManageReward,
  createManageRewards, deleteAllManageRewardsByContent, deleteManageReward, executeDraw, getManageDrawResults,
  getManageRewardsByContent, getResults, getRewards, isRateLimitError, parseRetryAfterSeconds,
  updateDeliveryStatus, updateManageReward, updateManageRewards, verifyInvitation,
} from "./client";
import { drawMessage, resetMessageSubmission, submitMessage } from "./messageDraw";

describe("rate limit helpers", () => {
  it("detects 429 ApiError as rate limited", () => {
    expect(isRateLimitError(new ApiError(RATE_LIMIT_STATUS, RATE_LIMIT_MESSAGE))).toBe(true);
  });

  it("does not treat non-429 errors as rate limited", () => {
    expect(isRateLimitError(new ApiError(400, "bad request"))).toBe(false);
    expect(isRateLimitError(new Error("network"))).toBe(false);
  });

  it("keeps retry-after seconds on ApiError", () => {
    const error = new ApiError(RATE_LIMIT_STATUS, RATE_LIMIT_MESSAGE, 37);

    expect(error.retryAfterSeconds).toBe(37);
  });

  it("parses valid retry-after seconds", () => {
    expect(parseRetryAfterSeconds("37")).toBe(37);
  });

  it("ignores missing or invalid retry-after values", () => {
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
    expect(parseRetryAfterSeconds("0")).toBeUndefined();
    expect(parseRetryAfterSeconds("-1")).toBeUndefined();
    expect(parseRetryAfterSeconds("1.5")).toBeUndefined();
    expect(parseRetryAfterSeconds("soon")).toBeUndefined();
  });
});

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth } }));

afterEach(() => {
  vi.unstubAllGlobals();
  auth.getSession.mockReset();
});

const ok = (data: unknown) => Response.json({ success: true, data });

it("keeps DRAW invitation access scoped, sends an optional JWT on POST, and bypasses caches", async () => {
  auth.getSession.mockResolvedValue({ data: { session: { access_token: "draw-jwt" } } });
  const verify = { type: "DRAW", detail: { name: "참가자", remainingCount: 1, canDraw: true, drawStatus: "DRAWABLE" } };
  const fetch = vi.fn(async (url: string) => ok(url.endsWith("/verify") ? verify : []));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const params = { contentCode: "한/글", invitationCode: "Mix +&" };
  const root = "/api/contents/%ED%95%9C%2F%EA%B8%80";
  const jwt = new Headers({ "Content-Type": "application/json", Authorization: "Bearer draw-jwt" });
  const noJwt = new Headers({ "Content-Type": "application/json" });
  const body = JSON.stringify({ invitationCode: "Mix +&" });

  await expect(verifyInvitation(params.contentCode, params.invitationCode, { includeAuth: true, signal })).resolves.toEqual(verify);
  auth.getSession.mockResolvedValue({ data: { session: null } });
  await executeDraw(params, signal);
  await getRewards(params, signal);
  await getResults(params, signal);
  expect(fetch.mock.calls).toEqual([
    [root + "/verify", { method: "POST", cache: "no-store", signal, headers: jwt, body }],
    [root + "/draw/execute", { method: "POST", cache: "no-store", signal, headers: noJwt, body }],
    [root + "/draw/rewards?invitationCode=Mix+%2B%26", { cache: "no-store", signal, headers: noJwt }],
    [root + "/draw/results?invitationCode=Mix+%2B%26", { cache: "no-store", signal, headers: noJwt }],
  ]);
  expect(auth.getSession).toHaveBeenCalledTimes(2);
});

it.each([
  ["verify", (signal: AbortSignal) => verifyInvitation("A", "Code", { includeAuth: true, signal })],
  ["execute", (signal: AbortSignal) => executeDraw({ contentCode: "A", invitationCode: "Code" }, signal)],
  ["submit", () => submitMessage("A", "Code", "본문")],
  ["reset", () => resetMessageSubmission("A", "Code", 42)],
  ["message draw", () => drawMessage("A")],
  ["invitation batch", () => createManageInvitationCodesBatch("A", { invitationCodes: [{ code: "Code", name: "이름" }] })],
] as const)("does not retry a failed %s POST", async (_name, action) => {
  auth.getSession.mockResolvedValue({ data: { session: null } });
  const fetch = vi.fn(async () => Response.json({
    success: false, errorCode: "RATE_LIMIT_EXCEEDED", message: "요청 제한",
  }, { status: 429, headers: { "Retry-After": "9" } }));
  vi.stubGlobal("fetch", fetch);
  await expect(action(new AbortController().signal)).rejects.toMatchObject({
    status: 429, errorCode: "RATE_LIMIT_EXCEEDED", retryAfterSeconds: 9,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("scopes reward and delivery management to encoded content paths and preserves paging and filter queries", async () => {
  auth.getSession.mockResolvedValue({ data: { session: { access_token: "manager-jwt" } } });
  const fetch = vi.fn(async (..._request: [string, RequestInit]) => ok([]));
  vi.stubGlobal("fetch", fetch);
  const scope = "A/B";
  const root = "/api/manage/contents/A%2FB/draw";
  const reward = { name: "보상", active: true, weight: 1 };
  const createBatch = { rewards: [reward] };
  const updateBatch = { rewards: [{ ...reward, rewardId: 13 }] };

  await getManageRewardsByContent(scope);
  await createManageReward(scope, reward);
  await updateManageReward(scope, 13, reward);
  await deleteManageReward(scope, 13);
  await createManageRewards(scope, createBatch);
  await updateManageRewards(scope, updateBatch);
  await deleteAllManageRewardsByContent(scope);
  await getManageDrawResults(scope, { page: 2, size: 5, delivered: false, invitationCode: "MiX +", rewardName: "상", drawnAtFrom: "2026-12-09T00:00:00Z" });
  await updateDeliveryStatus(scope, 14, { delivered: true });

  expect(fetch.mock.calls.map(([url, init]) => [
    url, init.method ?? "GET", init.body ? JSON.parse(String(init.body)) : null, new Headers(init.headers).get("Authorization"),
  ])).toEqual([
    [root + "/rewards", "GET", null, "Bearer manager-jwt"],
    [root + "/rewards", "POST", reward, "Bearer manager-jwt"],
    [root + "/rewards/13", "PUT", reward, "Bearer manager-jwt"],
    [root + "/rewards/13", "DELETE", null, "Bearer manager-jwt"],
    [root + "/rewards/batch", "POST", createBatch, "Bearer manager-jwt"],
    [root + "/rewards/batch", "PUT", updateBatch, "Bearer manager-jwt"],
    [root + "/rewards/batch", "DELETE", null, "Bearer manager-jwt"],
    [root + "/results?drawnAtFrom=2026-12-09T00%3A00%3A00Z&delivered=false&invitationCode=MiX+%2B&rewardName=%EC%83%81&page=2&size=5", "GET", null, "Bearer manager-jwt"],
    [root + "/results/14/delivery", "PUT", { delivered: true }, "Bearer manager-jwt"],
  ]);
});

it("keeps public inquiry anonymous and authenticates organizer reads and writes", async () => {
  const { createInquiry, createManageInquiry, getUserInquiries, getUserInquiry } = await import("./client");
  const fetch = vi.fn(async (..._args: [string, RequestInit]) => ok([]));
  const payload = { type: "GENERAL" as const, title: "제목", content: "내용" };
  const account = { userId: "user-a", signal: new AbortController().signal };
  vi.stubGlobal("fetch", fetch);
  auth.getSession.mockResolvedValue({ data: { session: null } });

  await createInquiry(payload);

  expect(new Headers(fetch.mock.calls[0][1].headers).has("Authorization")).toBe(false);
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-a" }, access_token: "fixture" } } });
  await createInquiry(payload);
  await createManageInquiry(payload, account);
  await getUserInquiries();
  await getUserInquiry(17);

  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/inquiries", "/inquiries", "/inquiries", "/user/inquiries", "/user/inquiries/17"]);
  for (const [, options] of fetch.mock.calls.slice(1)) {
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer fixture");
  }
});

it("preserves existing scoped account errors and token-optional behavior", async () => {
  const { getCurrentUser, updateCurrentUser, withdrawUser } = await import("./client");
  const controller = new AbortController();
  const scope = { userId: "user-a", signal: controller.signal };
  const failure = new Error("session lookup failed");
  const fetch = vi.fn(async (..._args: [string, RequestInit]) => ok({ name: "사용자", profileCompleted: true }));
  vi.stubGlobal("fetch", fetch);

  auth.getSession.mockRejectedValue(failure);
  await expect(getCurrentUser(scope)).rejects.toBe(failure);
  await expect(updateCurrentUser({ name: "사용자" }, scope)).rejects.toBe(failure);
  await expect(withdrawUser(scope)).rejects.toBe(failure);
  expect(fetch).not.toHaveBeenCalled();

  auth.getSession.mockResolvedValue({ data: { session: null }, error: failure });
  await expect(getCurrentUser(scope)).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).not.toHaveBeenCalled();

  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-a" } } }, error: null });
  await getCurrentUser(scope);
  expect(new Headers(fetch.mock.calls[0][1].headers).has("Authorization")).toBe(false);
});

it("preserves session lookup errors ahead of an aborted signal on existing calls", async () => {
  const { authRequest, getCurrentUser } = await import("./client");
  const controller = new AbortController();
  const failure = new Error("session lookup failed");
  controller.abort();
  auth.getSession.mockRejectedValue(failure);

  await expect(authRequest("/existing", { signal: controller.signal })).rejects.toBe(failure);
  await expect(getCurrentUser({ userId: "user-a", signal: controller.signal })).rejects.toBe(failure);
});
