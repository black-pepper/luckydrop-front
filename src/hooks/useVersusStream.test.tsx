import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { HostAccess, HostState, ParticipantAccess, ParticipantState } from "@/api/versus";
import { useVersusStream } from "./useVersusStream";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession } } }));

const access: ParticipantAccess = { role: "participant", contentCode: "game", invitationCode: "A", sessionId: "one" };
const state: ParticipantState = { mode: "BALANCE", status: "IN_PROGRESS", lobbyOpen: false, chatEnabled: true, revision: 1,
  nickname: "기존 참여자", side: null, voteVersion: 0, lastRequestId: null };

function fixtureStream() {
  let stream: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  return {
    response: new Response(new ReadableStream<Uint8Array>({ start(controller) { stream = controller; }, cancel }),
      { headers: { "Content-Type": "text/event-stream" } }),
    send: (name: string, payload: ParticipantState) => stream.enqueue(new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`)),
    heartbeat: () => stream.enqueue(new TextEncoder().encode(": heartbeat\n\n")),
    end: () => stream.close(),
    cancel,
  };
}

afterEach(() => {
  getSession.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps newer SSE state over a slower refresh and ignores the response of a previous invitation session", async () => {
  const first = fixtureStream();
  const second = fixtureStream();
  let slowRead: (response: Response) => void;
  let retiredRead: (response: Response) => void;
  const oldRequest = new Promise<Response>((resolve) => { slowRead = resolve; });
  const retiredRequest = new Promise<Response>((resolve) => { retiredRead = resolve; });
  let read = 0;
  const next = { ...state, nickname: "새 참여자" };
  const ok = (data: ParticipantState) => Response.json({ success: true, data });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const old = new Headers(init.headers).get("X-Invitation-Code") === "A";
    if (url.endsWith("/events")) return old ? first.response : second.response;
    if (!old) return ok(next);
    read += 1;
    return read === 1 ? ok(state) : read === 2 ? oldRequest : retiredRequest;
  }));
  const { result, rerender, unmount } = renderHook((value: ParticipantAccess) => useVersusStream(value), { initialProps: access });
  await waitFor(() => expect(result.current.state?.revision).toBe(1));
  await act(async () => first.send("snapshot", state));
  const delayed = result.current.refresh();
  await act(async () => first.send("state", { ...state, revision: 7, side: "B" }));
  await act(async () => { slowRead(ok({ ...state, revision: 2, side: "A" })); await delayed; });
  expect(result.current.state).toMatchObject({ revision: 7, side: "B" });

  const retired = result.current.refresh();
  rerender({ ...access, invitationCode: "B", sessionId: "two" });
  await waitFor(() => expect(result.current.state?.nickname).toBe("새 참여자"));
  await act(async () => second.send("snapshot", next));
  await act(async () => { retiredRead(ok({ ...state, revision: 100 })); await retired; });
  expect(result.current.state).toMatchObject({ revision: 1, nickname: "새 참여자" });
  expect(first.cancel).toHaveBeenCalledOnce();
  unmount();
  expect(second.cancel).toHaveBeenCalledOnce();
});

it("accepts an equal-revision snapshot after EOF to re-enable play", async () => {
  const previous = fixtureStream();
  const reconnected = fixtureStream();
  let connected = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/events")) {
      const response = connected ? reconnected.response : previous.response;
      connected = true;
      return response;
    }
    return Response.json({ success: true, data: state });
  }));
  const { result } = renderHook(() => useVersusStream(access));
  await waitFor(() => expect(connected).toBe(true));
  await act(async () => previous.send("snapshot", state));
  expect(result.current.phase).toBe("connected");
  await act(async () => previous.end());
  expect(result.current.phase).toBe("reconnecting");
  await waitFor(() => act(async () => reconnected.send("snapshot", state)), { timeout: 2500 });
  await waitFor(() => expect(result.current.phase).toBe("connected"), { timeout: 2500 });
  expect(result.current.state?.revision).toBe(1);
});

it("keeps input locked for an older snapshot and connects when the participant stream catches up", async () => {
  const events = fixtureStream();
  const latest = { ...state, revision: 3, side: "B" } satisfies ParticipantState;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/events") ? events.response : Response.json({ success: true, data: latest })));
  const { result } = renderHook(() => useVersusStream(access));
  await waitFor(() => expect(result.current.state).toEqual(latest));
  await act(async () => events.send("snapshot", state));
  expect(result.current.phase).toBe("connecting");
  expect(result.current.state).toEqual(latest);
  await act(async () => events.send("state", latest));
  expect(result.current.phase).toBe("connected");
});

it("times out a stalled initial state read and retries with backoff", async () => {
  vi.useFakeTimers();
  const live = fixtureStream();
  let initialSignal: AbortSignal | undefined;
  let reads = 0;
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/events")) return live.response;
    if (++reads === 1) {
      initialSignal = init.signal!;
      return new Promise<Response>(() => {});
    }
    return Response.json({ success: true, data: state });
  });
  vi.stubGlobal("fetch", fetcher);
  const { result, unmount } = renderHook(() => useVersusStream(access));
  expect(result.current.phase).toBe("connecting");
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(initialSignal?.reason).toMatchObject({ name: "TimeoutError" });
  expect(result.current).toMatchObject({ phase: "reconnecting", error: { name: "TimeoutError" } });
  await act(async () => vi.advanceTimersByTimeAsync(999));
  expect(reads).toBe(1);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(reads).toBe(2);
  await act(async () => live.send("snapshot", state));
  expect(result.current.phase).toBe("connected");
  unmount();
  await act(async () => {});
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds SSE setup and gives the established stream its own heartbeat deadline", async () => {
  vi.useFakeTimers();
  const live = fixtureStream();
  const late = fixtureStream();
  let finishSetup!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { finishSetup = resolve; });
  const eventSignals: AbortSignal[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/events")) {
      eventSignals.push(init.signal!);
      return eventSignals.length === 1 ? pending : live.response;
    }
    return Response.json({ success: true, data: state });
  }));
  const { result, unmount } = renderHook(() => useVersusStream(access));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(eventSignals[0].reason).toMatchObject({ name: "TimeoutError" });
  expect(result.current).toMatchObject({ phase: "reconnecting", error: { name: "TimeoutError" } });
  await act(async () => finishSetup(late.response));
  expect(late.cancel).toHaveBeenCalledOnce();
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  await act(async () => live.send("snapshot", state));
  expect(result.current.phase).toBe("connected");
  await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(result.current.phase).toBe("connected");
  expect(eventSignals[1].aborted).toBe(false);
  await act(async () => live.heartbeat());
  await act(async () => vi.advanceTimersByTimeAsync(19999));
  expect(result.current.phase).toBe("connected");
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(result.current.phase).toBe("reconnecting");
  expect(live.cancel).toHaveBeenCalledOnce();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("returns null after a stalled refresh and discards its late response", async () => {
  vi.useFakeTimers();
  const first = fixtureStream();
  const reconnected = fixtureStream();
  let resolveRead!: (response: Response) => void;
  const stalled = new Promise<Response>((resolve) => { resolveRead = resolve; });
  let reads = 0;
  let events = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/events")) return ++events === 1 ? first.response : reconnected.response;
    return ++reads === 2 ? stalled : Response.json({ success: true, data: state });
  }));
  const { result } = renderHook(() => useVersusStream(access));
  await act(async () => vi.advanceTimersByTimeAsync(0));
  await act(async () => first.send("snapshot", state));
  const refresh = result.current.refresh();
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  await expect(refresh).resolves.toBeNull();
  expect(first.cancel).toHaveBeenCalledOnce();
  expect(reads).toBe(3);
  await act(async () => {
    resolveRead(Response.json({ success: true, data: { ...state, revision: 99 } }));
    reconnected.send("snapshot", state);
  });
  expect(result.current).toMatchObject({ phase: "connected", state: { revision: 1 } });
});

it("cancels pending SSE setup and refresh immediately on unmount without retrying", async () => {
  vi.useFakeTimers();
  const late = fixtureStream();
  let resolveSetup!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { resolveSetup = resolve; });
  const signals: AbortSignal[] = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    signals.push(init.signal!);
    if (url.endsWith("/events")) return pending;
    if (signals.length === 1) return Response.json({ success: true, data: state });
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal("fetch", fetcher);
  const { result, unmount } = renderHook(() => useVersusStream(access));
  await act(async () => vi.advanceTimersByTimeAsync(0));
  const refresh = result.current.refresh();
  unmount();
  expect(signals.map((signal) => signal.reason?.name)).toEqual(["AbortError", "AbortError", "AbortError"]);
  await expect(refresh).resolves.toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  await act(async () => resolveSetup(late.response));
  expect(late.cancel).toHaveBeenCalledOnce();
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("times out a stalled host session lookup without sending the late request", async () => {
  vi.useFakeTimers();
  const hostAccess: HostAccess = { role: "host", contentCode: "game", userId: "host" };
  const host: HostState = { mode: "BALANCE", status: "READY", lobbyOpen: false, revision: 1,
    controlVersion: 0, chatEnabled: true, schedule: [], moderationChats: [] };
  const session = { data: { session: { user: { id: "host" }, access_token: "fixture-token" } } };
  let resolveSession!: (value: typeof session) => void;
  getSession.mockReturnValueOnce(new Promise<typeof session>((resolve) => { resolveSession = resolve; }));
  getSession.mockResolvedValue(session);
  const fetcher = vi.fn(async () => Response.json({ success: true, data: host }));
  vi.stubGlobal("fetch", fetcher);
  const { result } = renderHook(() => useVersusStream(hostAccess, false));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(result.current).toMatchObject({ phase: "reconnecting", error: { name: "TimeoutError" } });
  expect(fetcher).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(result.current).toMatchObject({ phase: "idle", state: { revision: 1 } });
  await act(async () => resolveSession(session));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
