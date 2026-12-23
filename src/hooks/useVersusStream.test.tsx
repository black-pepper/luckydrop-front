import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ParticipantAccess, ParticipantState } from "@/api/versus";
import { useVersusStream } from "./useVersusStream";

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
    end: () => stream.close(),
    cancel,
  };
}

afterEach(() => vi.unstubAllGlobals());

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
