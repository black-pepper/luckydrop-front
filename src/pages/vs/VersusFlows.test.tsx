import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import type { ManageContentResponse } from "@/api/types";
import type { Chat, HostState, MainState, Match, ParticipantState } from "@/api/versus";
import { writeVersusSession } from "@/lib/versusSession";
import Index from "@/pages/Index";
import CreateContent from "@/pages/manage/CreateContent";
import ManageContent from "@/pages/manage/ManageContent";
import MainScreen from "./MainScreen";
import ManageVs from "./ManageVs";
import Participant from "./Participant";

const supabaseAuth = vi.hoisted(() => ({
  getSession: vi.fn(async () => ({ data: { session: { user: { id: "host" }, access_token: "fixture-bearer" } } })),
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: supabaseAuth } }));

const content: ManageContentResponse = { code: "game", title: "게임 제목", type: "VERSUS", createdAt: "2026-12-23T00:00:00Z" };
const match: Match = { matchCode: "match-one", phase: "OPEN", roundNo: 1, slotNumber: 1, slotCount: 1, voteNumber: 1,
  voteMatchCount: 1, question: "점심 메뉴", a: "김밥", b: "국수" };
const base = { mode: "BALANCE", status: "IN_PROGRESS", lobbyOpen: false, chatEnabled: true, revision: 1, currentMatchCode: match.matchCode } as const;
const participant: ParticipantState = { ...base, match, nickname: "참여자", side: null, voteVersion: 0, lastRequestId: null };
const host: HostState = { ...base, schedule: [match], controlVersion: 4, moderationChats: [] };
const aChat = { chatCode: "chat-one", nickname: "참여자", side: "A", body: "채팅입니다", createdAt: "2026-12-23T00:00:00Z" } as const;
const main: MainState = { ...base, match, aLive: { count: 1, nicknames: ["참여자"] }, bLive: { count: 0, nicknames: [] }, aRecentChats: [aChat], bRecentChats: [] };
const noResponses = { aCount: 0, bCount: 0, aRatio: null, bRatio: null, noResponses: true };
const verifyPath = "/api/contents/game/versus/verify";
const ok = (data: unknown) => Response.json({ success: true, data });

function stream() {
  let source: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller; }, cancel });
  return {
    response: new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
    events: <T extends { revision: number }>(type: "snapshot" | "state", value: T) => source.enqueue(new TextEncoder().encode(`event:${type}\nid:${value.revision}\ndata:${JSON.stringify(value)}\n\n`)),
    end: () => source.close(),
    cancel,
  };
}

function renderRoute(path: string, page: "participant" | "main" | "host" | "create" | "manage") {
  const account = { userId: "host", signal: new AbortController().signal, version: 0 };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        {page === "manage" && <Link to="/manage/other">다른 콘텐츠 관리</Link>}
        {page === "participant" && <>
          <Link to="/away">다른 페이지</Link>
          <Link to="#code=restored">초대 링크 열기</Link>
          <CurrentFragment />
        </>}
        <Routes>
          {page === "participant" && <Route path="/draw/:contentCode" element={<Index />} />}
          {page === "participant" && <Route path="/away" element={<h1>다른 페이지</h1>} />}
          {page === "participant" && <Route path="/vs/:contentCode" element={<Participant />}><Route path="results" element={null} /></Route>}
          <Route element={<Outlet context={{ account }} />}>
            {page === "main" && <Route path="/manage/:contentCode/screen" element={<MainScreen />} />}
            {page === "host" && <Route path="/manage/:contentCode" element={<ManageVs content={content} onUpdated={() => {}} />} />}
            {page === "manage" && <Route path="/manage/:contentCode" element={<ManageContent />} />}
            {page === "create" && <>
              <Route path="/manage/create" element={<CreateContent />} />
              <Route path="/manage/:contentCode" element={<ManageContent />} />
            </>}
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function CurrentFragment() {
  return <output aria-label="현재 링크 조각">{useLocation().hash}</output>;
}

async function enter() {
  fireEvent.change(await screen.findByLabelText("초대 코드", { exact: true }), { target: { value: "fixture-code" } });
  fireEvent.click(screen.getByRole("button", { name: "코드 확인" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("VS 참여", () => {
  it("requires the first snapshot, takes a same-code vote from the server, and locks input upon closure", async () => {
    const live = stream();
    const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
      if (path.endsWith("/state")) {
        expect(new Headers(options?.headers).get("X-Invitation-Code")).toBe("FIXTURE-CODE");
        return ok(participant);
      }
      if (path.endsWith("/events")) return live.response;
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    const view = renderRoute("/vs/game", "participant");
    await enter();
    const button = await screen.findByRole("button", { name: /선택 A 김밥/ });
    expect(button).toBeDisabled();

    await act(async () => live.events("snapshot", participant));
    expect(button).toBeEnabled();
    await act(async () => live.events("state", { ...participant, revision: 2, side: "A", voteVersion: 1, lastRequestId: "other-tab" }));
    expect(button).toHaveAttribute("aria-pressed", "true");
    await act(async () => live.events("state", { ...participant, revision: 1 }));
    expect(button).toHaveAttribute("aria-pressed", "true");
    await act(async () => live.events("state", { ...participant, revision: 3, match: { ...match, phase: "CLOSED" }, finalTally: noResponses }));
    expect(screen.queryByLabelText("내 선택에 한마디")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /선택 A/ })).not.toBeInTheDocument();
    expect(screen.getByText("투표 없이 마감됐어요.")).toBeVisible();
    view.unmount();
    expect(live.cancel).toHaveBeenCalledTimes(1);
  });

  it.each(["BALANCE", "WORLD_CUP"] as const)("shows public live information independently of personal voting (%s)", async (mode) => {
    const live = stream();
    const state = {
      ...participant, mode, liveTally: noResponses,
      aLive: { count: 0, nicknames: [] }, bLive: { count: 0, nicknames: [] },
      chatWindow: { items: [aChat], nextCursor: null, totalCount: 1 },
    };
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: state });
      if (path.endsWith("/state")) return ok(state);
      if (path.endsWith("/events")) return live.response;
      return ok(content);
    }));
    renderRoute("/vs/game", "participant");
    await enter();
    await screen.findByText(aChat.body);
    expect(screen.getByRole("img", { name: "득표율 A 0%, B 0%" })).toBeVisible();
    const composer = screen.getByLabelText("내 선택에 한마디");
    expect(composer).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /선택 A 참여자 0명/ }));
    expect(within(screen.getByRole("dialog")).getByText("아직 이 선택을 고른 사람이 없어요.")).toBeVisible();

    const tied = { aCount: 1, bCount: 1, aRatio: 0.5, bRatio: 0.5, noResponses: false };
    const voting = {
      ...state, revision: 2, side: "B" as const, voteVersion: 1, liveTally: tied,
      aLive: { count: 1, nicknames: ["작성자"] }, bLive: { count: 1, nicknames: [state.nickname] },
    };
    await act(async () => live.events("snapshot", voting));
    expect(within(screen.getByRole("dialog")).getByText("작성자")).toBeVisible();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(composer).toBeEnabled();
    expect(screen.getByRole("img", { name: "득표율 A 50%, B 50%" })).toBeVisible();
    expect(within(screen.getByRole("article")).getByText("A")).toBeVisible();
    await act(async () => live.events("state", { ...voting, revision: 3, chatEnabled: false }));
    expect(composer).toBeDisabled();
    await act(async () => live.events("state", { ...voting, revision: 4, status: "PAUSED" }));
    expect(composer).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /선택 B 참여자 1명/ }));
    await act(async () => live.events("state", {
      ...state, revision: 5, match: { ...match, phase: "CLOSED" }, finalTally: tied,
      liveTally: undefined, aLive: undefined, bLive: undefined,
    }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /참여자 .*보기/ })).not.toBeInTheDocument();
    expect(screen.getByText("동점으로 마감됐어요.")).toBeVisible();
    expect(screen.getByText(aChat.body)).toBeVisible();
    await act(async () => live.events("state", {
      ...state, revision: 6, match: { ...match, matchCode: "second" }, currentMatchCode: "second",
      chatWindow: { items: [], nextCursor: null, totalCount: 0 },
    }));
    expect(screen.queryByText(aChat.body)).not.toBeInTheDocument();
    expect(screen.getByLabelText("내 선택에 한마디")).toBeDisabled();
  });

  it("discards invalid pages and restores the previously read depth across a reconnect gap", async () => {
    const live = stream();
    const reconnected = stream();
    const messages = Array.from({ length: 85 }, (_, index): Chat => ({
      ...aChat, chatCode: `opaque-${100 - index}`, body: `메시지 ${index + 1}`,
      // Same approval instant deliberately reverses the lexical code order.
    }));
    const history = (items: Chat[], cursor: string | null = null) => {
      const offset = cursor ? items.findIndex(({ chatCode }) => chatCode === cursor) + 1 : 0;
      const page = items.slice(offset, offset + 20);
      return { items: page, nextCursor: items.length > offset + 20 ? page[19].chatCode : null };
    };
    const initialRows = messages.slice(0, 45).reverse();
    const latestRows = [...messages].reverse()
      .filter(({ body }) => body !== "메시지 6" && body !== "메시지 10")
      .map((chat) => chat.body === "메시지 11" ? { ...chat, nickname: "새 닉네임" } : chat);
    const makeState = (rows: Chat[], revision: number) => ({
      ...participant, revision, chatWindow: { ...history(rows), totalCount: rows.length },
    });
    let current = makeState(initialRows, 10);
    let connecting = 0;
    let finishStale!: (response: Response) => void;
    const staleResponse = new Promise<Response>((resolve) => { finishStale = resolve; });
    const cursors: string[] = [];
    let staleSignal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn(async (path: string, options?: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: current });
      if (path.endsWith("/state")) return ok(current);
      if (path.endsWith("/events")) return ++connecting === 1 ? live.response : reconnected.response;
      if (path.includes("/chats?")) {
        expect(new Headers(options?.headers).get("X-Invitation-Code")).toBe("FIXTURE-CODE");
        const params = new URL(path, "https://fixture.invalid").searchParams;
        expect(params.has("side")).toBe(false);
        const cursor = params.get("cursor")!;
        cursors.push(cursor);
        if (cursors.length === 2) {
          staleSignal = options?.signal;
          return staleResponse;
        }
        return ok({ ...history(current.revision === 10 ? initialRows : latestRows, cursor), revision: current.revision });
      }
      return ok(content);
    }));
    renderRoute("/vs/game", "participant");
    await enter();
    const log = await screen.findByRole("log");
    const older = () => screen.getByRole("button", { name: "이전 이야기 보기" });
    await act(async () => live.events("snapshot", current));
    fireEvent.click(older());
    await within(log).findByText("메시지 6", { exact: true });
    expect(within(log).getAllByRole("article")).toHaveLength(40);
    fireEvent.click(older());
    expect(staleSignal?.aborted).toBe(false);

    current = makeState(latestRows, 11);
    await act(async () => live.end());
    expect(screen.getByText("다시 연결하는 중")).toBeVisible();
    expect(screen.getByLabelText("내 선택에 한마디")).toBeDisabled();
    await waitFor(() => expect(connecting).toBe(2), { timeout: 2500 });
    await act(async () => reconnected.events("snapshot", current));
    expect(staleSignal?.aborted).toBe(true);
    await act(async () => finishStale(ok({ ...history(initialRows, cursors[1]), revision: 10 })));
    await within(log).findByText("새 닉네임");
    expect(within(log).queryByText("메시지 6", { exact: true })).not.toBeInTheDocument();
    expect(within(log).queryByText("메시지 10", { exact: true })).not.toBeInTheDocument();
    expect(within(log).getAllByRole("article").map((row) => row.querySelector("p")?.textContent))
      .toEqual([...latestRows].reverse().map(({ body }) => body));
    expect(cursors[2]).toBe(current.chatWindow.nextCursor);
    expect(screen.queryByRole("button", { name: "이전 이야기 보기" })).not.toBeInTheDocument();
  });

  it("restarts from fresh state on a page revision mismatch and drops all data on a denied history request", async () => {
    const live = stream();
    const state = { ...participant, chatWindow: { items: [aChat], nextCursor: "first", totalCount: 3 } };
    const newer = { ...state, revision: 2, chatWindow: { ...state.chatWindow, nextCursor: "second" } };
    const stale = { ...aChat, chatCode: "stale", body: "숨긴 이야기" };
    const updated = { ...aChat, chatCode: "older", body: "다시 받은 이야기" };
    let stateReads = 0;
    const fetcher = vi.fn(async (path: string) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: state });
      if (path.endsWith("/state")) return ok(++stateReads === 1 ? state : newer);
      if (path.endsWith("/events")) return live.response;
      if (path.endsWith("cursor=first")) return ok({ items: [stale], revision: 2, nextCursor: null });
      if (path.endsWith("cursor=second")) return ok({ items: [updated], revision: 2, nextCursor: "last" });
      if (path.endsWith("cursor=last")) return Response.json({ success: false, errorCode: "CODE_INACTIVE" }, { status: 403 });
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    await screen.findByRole("log");
    await act(async () => live.events("snapshot", state));
    fireEvent.click(screen.getByRole("button", { name: "이전 이야기 보기" }));
    expect(await screen.findByText(updated.body)).toBeVisible();
    expect(screen.queryByText(stale.body)).not.toBeInTheDocument();
    expect(stateReads).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "이전 이야기 보기" }));
    await screen.findByLabelText("초대 코드", { exact: true });
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toBeNull();
  });

  it("looks up an approval receipt when the chat POST response is lost and sends only one POST", async () => {
    const live = stream();
    const voted = { ...participant, side: "A", voteVersion: 1 };
    let requestId = "";
    const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
      if (path.endsWith("/state")) return ok(voted);
      if (path.endsWith("/events")) return live.response;
      if (path.endsWith("/chats")) {
        const payload = JSON.parse(String(options?.body));
        expect(payload.body).toBe("국수도 좋아요");
        requestId = payload.requestId;
        expect(sessionStorage.getItem("luckydrop:versus:game")).not.toContain(payload.body);
        throw new TypeError("response lost");
      }
      if (path.includes("/receipts/")) {
        expect(path).toMatch(new RegExp(`${requestId}$`));
        return ok({ accepted: true });
      }
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    await screen.findByRole("button", { name: /선택 A 김밥/ });
    await act(async () => live.events("snapshot", voted));
    fireEvent.change(screen.getByLabelText("내 선택에 한마디"), { target: { value: "국수도 좋아요" } });
    fireEvent.click(screen.getByRole("button", { name: "전송" }));
    expect(await screen.findByText("이야기를 보냈어요.")).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([path]) => path.includes("/receipts/"))).toHaveLength(1);
    expect(sessionStorage.getItem("luckydrop:versus:game")).not.toContain(requestId);
  });

  it("keeps a closed lobby waiting on the same revision and opens the stream after a newer open lobby", async () => {
    const live = stream();
    let latest = { ...participant, status: "READY", match: undefined } satisfies ParticipantState;
    const fetcher = vi.fn(async (path: string) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: latest });
      if (path.endsWith("/state")) return ok(latest);
      if (path.endsWith("/events")) return latest.lobbyOpen
        ? live.response
        : Response.json({ success: false, errorCode: "VERSUS_CONFLICT" }, { status: 409 });
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    const retry = await screen.findByRole("button", { name: "다시 확인" });
    await act(async () => { fireEvent.click(retry); });
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/state"))).toHaveLength(2);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/events"))).toHaveLength(0);
    expect(screen.getByRole("button", { name: "다시 확인" })).toBeEnabled();

    latest = { ...latest, lobbyOpen: true, revision: 2 };
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "다시 확인" })); });
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/events"))).toHaveLength(1);
    await act(async () => live.events("snapshot", latest));
    expect(screen.queryByRole("button", { name: "다시 확인" })).toBeNull();
  });

  it.each(["change", "cancel"] as const)("blocks same-tick chat during vote %s and releases it after a rejected or lost vote", async (action) => {
    const live = stream();
    const voted = { ...participant, side: "A", voteVersion: 1 };
    let finishVote!: (response: Response) => void;
    let loseVote!: (error: Error) => void;
    let finishState!: (response: Response) => void;
    let stateReads = 0;
    const pending = new Promise<Response>((resolve, reject) => { finishVote = resolve; loseVote = reject; });
    const stateResponse = new Promise<Response>((resolve) => { finishState = resolve; });
    const fetcher = vi.fn(async (path: string) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: voted });
      if (path.endsWith("/state")) return ++stateReads === 1 ? ok(voted) : stateResponse;
      if (path.endsWith("/events")) return live.response;
      if (path.endsWith("/vote")) return pending;
      if (path.endsWith("/chats")) return ok({ acceptedAt: new Date().toISOString() });
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    await screen.findByRole("button", { name: /선택 B 국수/ });
    await act(async () => live.events("snapshot", voted));
    const chat = screen.getByLabelText("내 선택에 한마디");
    const form = chat.closest("form")!;
    const vote = screen.getByRole("button", { name: action === "change" ? /선택 B 국수/ : "선택 취소" });
    fireEvent.change(chat, { target: { value: "국수도 좋아요" } });
    act(() => { fireEvent.click(vote); fireEvent.click(vote); fireEvent.submit(form); });
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/vote"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(0);
    expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();

    if (action === "cancel") {
      await act(async () => loseVote(new TypeError("response lost")));
      expect(stateReads).toBe(2);
      expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
      await act(async () => finishState(ok(voted)));
    } else {
      await act(async () => finishVote(Response.json({ success: false, message: "선택 오류" }, { status: 400 })));
    }
    fireEvent.click(screen.getByRole("button", { name: "전송" }));
    expect(await screen.findByText("이야기를 보냈어요.")).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(1);
  });

  it.each([true, false])("excludes vote and chat operations and preserves the draft until receipt acceptance (%s)", async (accepted) => {
    const live = stream();
    const voted = { ...participant, side: "A", voteVersion: 1 };
    let loseChat!: (error: Error) => void;
    let finishReceipt!: (response: Response) => void;
    const chatResponse = new Promise<Response>((_, reject) => { loseChat = reject; });
    const receipt = new Promise<Response>((resolve) => { finishReceipt = resolve; });
    let receiptReads = 0;
    let requestId = "";
    let chatPosts = 0;
    const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: voted });
      if (path.endsWith("/state")) return ok(voted);
      if (path.endsWith("/events")) return live.response;
      if (path.endsWith("/chats")) {
        const payload = JSON.parse(String(options?.body));
        if (++chatPosts > 1) {
          expect(payload).toMatchObject({ body: "다시 보내는 이야기" });
          expect(payload.requestId).not.toBe(requestId);
          return ok({ acceptedAt: new Date().toISOString() });
        }
        requestId = payload.requestId;
        return chatResponse;
      }
      if (path.includes("/receipts/")) {
        expect(path.endsWith(requestId)).toBe(true);
        if (++receiptReads === 1) return receipt;
        if (receiptReads === 2) return Response.json({ success: false }, { status: 503 });
        return ok({ accepted });
      }
      if (path.endsWith("/vote")) return ok({ revision: voted.revision });
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    const change = await screen.findByRole("button", { name: /선택 B 국수/ });
    await act(async () => live.events("snapshot", voted));
    const chat = screen.getByLabelText("내 선택에 한마디");
    const form = chat.closest("form")!;
    const cancel = screen.getByRole("button", { name: "선택 취소" });
    fireEvent.change(chat, { target: { value: "국수도 좋아요" } });
    act(() => { fireEvent.submit(form); fireEvent.submit(form); fireEvent.click(change); fireEvent.click(cancel); });
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/vote"))).toHaveLength(0);
    await act(async () => loseChat(new TypeError("response lost")));
    expect(fetcher.mock.calls.filter(([path]) => path.includes("/receipts/"))).toHaveLength(1);
    expect(change).toBeDisabled();
    expect(cancel).toBeDisabled();

    await act(async () => finishReceipt(Response.json({ success: false }, { status: 503 })));
    expect(cancel).toBeEnabled();
    expect(chat).toHaveValue("국수도 좋아요");
    await act(async () => { fireEvent.click(cancel); });
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/vote"))).toHaveLength(1);
    const check = () => fireEvent.click(screen.getByRole("button", { name: "전송 여부 다시 확인" }));
    await act(async () => check());
    expect(screen.getByText("전송 여부를 확인하지 못했어요.")).toBeVisible();
    expect(chat).toHaveValue("국수도 좋아요");
    await act(async () => check());
    expect(receiptReads).toBe(3);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(1);
    if (accepted) {
      expect(screen.getByText("이야기를 보냈어요.")).toBeVisible();
      expect(chat).toHaveValue("");
    } else {
      expect(screen.getByText(/다시 보내려면 전송 버튼/)).toBeVisible();
      expect(chat).toHaveValue("국수도 좋아요");
      fireEvent.change(chat, { target: { value: "다시 보내는 이야기" } });
      await act(async () => fireEvent.submit(form));
      expect(chatPosts).toBe(2);
      expect(chat).toHaveValue("");
      expect(screen.getByRole("button", { name: /초 후 전송/ })).toBeDisabled();
    }
  });

  it("releases an accepted vote's confirmation lock after a stalled refresh and shows the new selection on reconnect", async () => {
    const live = stream();
    const reconnected = stream();
    const voted: ParticipantState = { ...participant, side: "B", voteVersion: 1, revision: 2 };
    let reads = 0;
    let events = 0;
    const fetcher = vi.fn(async (path: string) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
      if (path.endsWith("/state")) {
        if (++reads === 2) return new Promise<Response>(() => {});
        return ok(reads === 1 ? participant : voted);
      }
      if (path.endsWith("/events")) return ++events === 1 ? live.response : reconnected.response;
      if (path.endsWith("/vote")) return ok({ revision: voted.revision });
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    const choose = await screen.findByRole("button", { name: /선택 B 국수/ });
    await act(async () => live.events("snapshot", participant));
    vi.useFakeTimers();
    await act(async () => fireEvent.click(choose));
    expect(screen.getByText("선택 확인 중")).toBeVisible();
    expect(choose).toBeDisabled();
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(screen.queryByText("선택 확인 중")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("최신 선택을 불러오지 못했어요.");
    expect(choose).toBeDisabled();
    await act(async () => reconnected.events("snapshot", voted));
    expect(choose).toBeEnabled();
    expect(choose).toHaveAttribute("aria-pressed", "true");
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/vote"))).toHaveLength(1);
  });

  it("aborts old match operations, resets the draft and checks the session receipt before sending again", async () => {
    const live = stream();
    const first = { ...participant, side: "A", voteVersion: 1 } satisfies ParticipantState;
    const secondMatch = { ...match, matchCode: "match-two", a: "커피" };
    const second = { ...first, revision: 2, match: secondMatch, currentMatchCode: secondMatch.matchCode };
    const thirdMatch = { ...match, matchCode: "match-three", a: "차" };
    const third = { ...first, revision: 3, match: thirdMatch, currentMatchCode: thirdMatch.matchCode };
    let finishVote!: (response: Response) => void;
    let finishChat!: (response: Response) => void;
    let finishReceipt!: (response: Response) => void;
    const voteResponse = new Promise<Response>((resolve) => { finishVote = resolve; });
    const chatResponse = new Promise<Response>((resolve) => { finishChat = resolve; });
    const receiptResponse = new Promise<Response>((resolve) => { finishReceipt = resolve; });
    const fetcher = vi.fn(async (path: string, _options?: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: first });
      if (path.endsWith("/state")) return ok(first);
      if (path.endsWith("/events")) return live.response;
      if (path.endsWith("/vote")) return voteResponse;
      if (path.endsWith("/chats")) return chatResponse;
      if (path.includes("/receipts/")) return receiptResponse;
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    const chooseB = await screen.findByRole("button", { name: /선택 B 국수/ });
    await act(async () => live.events("snapshot", first));
    fireEvent.change(screen.getByRole("textbox", { name: "내 선택에 한마디" }), { target: { value: "첫 초안" } });
    await act(async () => fireEvent.click(chooseB));
    const voteSignal = fetcher.mock.calls.find(([path]) => path.endsWith("/vote"))?.[1]?.signal;
    expect(voteSignal?.aborted).toBe(false);
    await act(async () => live.events("state", second));
    expect(voteSignal?.aborted).toBe(true);
    await act(async () => finishVote(ok({ revision: 2 })));
    expect(chooseB).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /선택 B 국수/ })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const draft = screen.getByRole("textbox", { name: "내 선택에 한마디" });
    expect(draft).toHaveValue("");

    fireEvent.change(draft, { target: { value: "두 번째 대결 이야기" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "전송" })));
    const chatSignal = fetcher.mock.calls.find(([path]) => path.endsWith("/chats"))?.[1]?.signal;
    await act(async () => live.events("state", third));
    expect(chatSignal?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: /선택 B 국수/ })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "내 선택에 한마디" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "전송 확인 중" })).toBeDisabled();
    await act(async () => finishChat(ok({ acceptedAt: new Date().toISOString() })));
    expect(screen.queryByText("이야기를 보냈어요.")).not.toBeInTheDocument();
    await act(async () => finishReceipt(ok({ accepted: true })));
    expect(screen.getByRole("button", { name: /선택 B 국수/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /초 후 전송/ })).toBeDisabled();
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/chats"))).toHaveLength(1);
  });

  it("keeps an identical draft in a new invitation session when the old receipt arrives late", async () => {
    const oldStream = stream();
    const newStream = stream();
    const voted = { ...participant, side: "A", voteVersion: 1 } satisfies ParticipantState;
    let resolveReceipt!: (response: Response) => void;
    const receipt = new Promise<Response>((resolve) => { resolveReceipt = resolve; });
    let receiptSignal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn(async (path: string, options: RequestInit) => {
      if (path === verifyPath) return ok({ type: "VERSUS", detail: voted });
      if (path.endsWith("/state")) return ok(voted);
      if (path.endsWith("/events")) {
        return new Headers(options.headers).get("X-Invitation-Code") === "FIXTURE-CODE"
          ? oldStream.response : newStream.response;
      }
      if (path.endsWith("/chats")) throw new TypeError("response lost");
      if (path.includes("/receipts/")) {
        receiptSignal = options.signal;
        return receipt;
      }
      return ok(content);
    }));
    renderRoute("/vs/game", "participant");
    await enter();
    await screen.findByRole("button", { name: /선택 A 김밥/ });
    await act(async () => oldStream.events("snapshot", voted));
    const body = "같은 내용";
    fireEvent.change(screen.getByLabelText("내 선택에 한마디"), { target: { value: body } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "전송" })));
    expect(receiptSignal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "새 코드 입력" }));
    expect(receiptSignal?.aborted).toBe(true);
    fireEvent.change(await screen.findByLabelText("초대 코드", { exact: true }), { target: { value: "new-code" } });
    fireEvent.click(screen.getByRole("button", { name: "코드 확인" }));
    await screen.findByRole("button", { name: /선택 A 김밥/ });
    await act(async () => newStream.events("snapshot", voted));
    const draft = screen.getByLabelText("내 선택에 한마디");
    fireEvent.change(draft, { target: { value: body } });
    await act(async () => resolveReceipt(ok({ accepted: true })));
    expect(draft).toHaveValue(body);
    expect(screen.queryByText("이야기를 보냈어요.")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toContain("NEW-CODE");
  });

  it.each([
    "/vs/game#code=from-link",
    "/draw/game#code=from-link",
    "/draw/game?code=from-link",
  ])("strips the invite fragment and waits for explicit submission after disclosure from %s", async (path) => {
    writeVersusSession(content.code, { code: "FROM-LINK", chatRequestId: "old-request" });
    const ready = { ...participant, status: "READY", lobbyOpen: false };
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
      if (url === "/api/contents/game") return ok(content);
      if (url === verifyPath) {
        expect(options?.method).toBe("POST");
        expect(JSON.parse(String(options?.body))).toEqual({ invitationCode: "FROM-LINK" });
        const headers = new Headers(options?.headers);
        expect(headers.has("Authorization")).toBe(false);
        expect(headers.has("X-Invitation-Code")).toBe(false);
        return ok({ type: "VERSUS", detail: ready });
      }
      if (url === "/api/contents/game/versus/state") {
        expect(new Headers(options?.headers).get("X-Invitation-Code")).toBe("FROM-LINK");
        return ok(ready);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute(path, "participant");
    expect(await screen.findByLabelText("초대 코드", { exact: true })).toHaveValue("from-link");
    await waitFor(() => expect(screen.getByLabelText("현재 링크 조각")).toBeEmptyDOMElement());
    expect(screen.getByText(/주최자가 지정한 닉네임을 사용해요/)).toBeVisible();
    expect(screen.getByText(/참여자는 채팅을 볼 수 있어요/)).toBeVisible();
    expect(screen.getByText("채팅에 개인정보를 남기지 마세요.")).toBeVisible();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toBeNull();
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/contents/game"]);

    fireEvent.click(screen.getByRole("button", { name: "코드 확인" }));
    expect(await screen.findByText("대기실이 열리기를 기다려요")).toBeVisible();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toContain("FROM-LINK");
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/api/contents/game", verifyPath, "/api/contents/game/versus/state",
    ]);
  });

  it("cancels an in-flight restoration when an invite link supplies the same code", async () => {
    writeVersusSession(content.code, { code: "RESTORED" });
    let finishRestore!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finishRestore = resolve; });
    const fetcher = vi.fn(async (path: string, _options?: RequestInit) => path === verifyPath ? pending : ok(content));
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await screen.findByRole("button", { name: "확인 중..." });
    const request = fetcher.mock.calls.find(([path]) => path === verifyPath);
    expect(request?.[1]?.signal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole("link", { name: "초대 링크 열기" }));
    await waitFor(() => expect(screen.getByLabelText("초대 코드", { exact: true })).toHaveValue("restored"));
    expect(request?.[1]?.signal?.aborted).toBe(true);
    await act(async () => finishRestore(ok({ type: "VERSUS", detail: participant })));
    expect(screen.getByRole("button", { name: "코드 확인" })).toBeEnabled();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toBeNull();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/contents/game", verifyPath]);
  });

  it("deduplicates normalized submissions and ignores the previous response after editing the code", async () => {
    let finishPrevious!: (response: Response) => void;
    let previousSignal: AbortSignal | undefined;
    const previous = new Promise<Response>((resolve) => { finishPrevious = resolve; });
    const ready = { ...participant, nickname: "새 이름", status: "READY", lobbyOpen: false };
    const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
      if (path === verifyPath) {
        if (JSON.parse(String(options?.body)).invitationCode === "FIXTURE-CODE") {
          previousSignal = options?.signal;
          return previous;
        }
        return ok({ type: "VERSUS", detail: ready });
      }
      if (path.endsWith("/state")) return ok(ready);
      return ok(content);
    });
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    const input = await screen.findByLabelText("초대 코드", { exact: true });
    fireEvent.change(input, { target: { value: "fixture-code" } });
    const form = input.closest("form")!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    fireEvent.change(input, { target: { value: " FIXTURE-code " } });
    fireEvent.submit(form);
    expect(previousSignal?.aborted).toBe(false);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/verify"))).toHaveLength(1);
    fireEvent.change(input, { target: { value: " other_code " } });
    expect(previousSignal?.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "코드 확인" }));
    expect(await screen.findByText("새 이름 님")).toBeVisible();
    await act(async () => finishPrevious(ok({ type: "VERSUS", detail: participant })));
    expect(screen.queryByText("참여자 님")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("luckydrop:versus:game")).toContain("OTHER_CODE");
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/verify")).map(([path, options]) => [
      path, JSON.parse(String(options?.body)),
    ])).toEqual([
      [verifyPath, { invitationCode: "FIXTURE-CODE" }],
      [verifyPath, { invitationCode: "OTHER_CODE" }],
    ]);
  });

  it("aborts verification on navigation and discards a response even if fetch resolves", async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    const fetcher = vi.fn(async (path: string, _options?: RequestInit) => path === verifyPath ? pending : ok(content));
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/vs/game", "participant");
    await enter();
    const request = fetcher.mock.calls.find(([path]) => path === verifyPath);
    expect(request?.[1]?.signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "다른 페이지" }));
    expect(await screen.findByRole("heading", { name: "다른 페이지" })).toBeVisible();
    expect(request?.[1]?.signal?.aborted).toBe(true);
    await act(async () => finish(ok({ type: "VERSUS", detail: participant })));
    expect(sessionStorage.getItem("luckydrop:versus:game")).toBeNull();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/contents/game", verifyPath]);
  });

  it("honors Retry-After on restore and retries only on explicit submission", async () => {
    writeVersusSession(content.code, { code: "RESTORED" });
    const fetcher = vi.fn(async (path: string) => path === verifyPath
      ? Response.json({ success: false, errorCode: "RATE_LIMIT_EXCEEDED", message: "요청이 많아요." },
          { status: 429, headers: { "Retry-After": "3" } })
      : ok(content));
    vi.stubGlobal("fetch", fetcher);
    vi.useFakeTimers();
    renderRoute("/vs/game", "participant");
    await act(async () => {});
    expect(screen.getByRole("alert")).toHaveTextContent("3초 후 다시 시도해 주세요.");
    const input = screen.getByLabelText("초대 코드", { exact: true });
    fireEvent.change(input, { target: { value: "next" } });
    fireEvent.submit(input.closest("form")!);
    expect(screen.getByRole("button", { name: "3초 후 다시 시도" })).toBeDisabled();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/contents/game", verifyPath]);
    fireEvent.click(screen.getByRole("button", { name: "코드 확인" }));
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/contents/game", verifyPath, verifyPath]);
    await act(async () => {});
  });

  it.each([[404, "CODE_NOT_FOUND"], [400, "CODE_INACTIVE"], [400, "CODE_EXPIRED"], [404, "CONTENT_NOT_FOUND"], [403, "PARTICIPANT_INACTIVE"], [0, "NETWORK"]])(
    "handles verification failure %s %s with one request",
    async (status, errorCode) => {
      writeVersusSession(content.code, { code: "RESTORED" });
      const fetcher = vi.fn(async (path: string) => {
        if (path !== verifyPath) return ok(content);
        if (!status) throw new TypeError("Failed to fetch");
        return Response.json({ success: false, errorCode, message: "초대 코드 오류" }, { status });
      });
      vi.stubGlobal("fetch", fetcher);
      renderRoute("/vs/game/results", "participant");
      expect(await screen.findByRole("alert")).toHaveTextContent(status ? "초대 코드 오류" : "초대 코드를 확인하지 못했어요.");
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/api/contents/game", verifyPath]);
      expect(Boolean(sessionStorage.getItem("luckydrop:versus:game"))).toBe(!status);
    },
  );

  it("uses the shared detail error UX on the common route before verifying a link", async () => {
    const fetcher = vi.fn(async () => Response.json({ success: false, errorCode: "RATE_LIMIT_EXCEEDED" },
      { status: 429, headers: { "Retry-After": "4" } }));
    vi.stubGlobal("fetch", fetcher);
    renderRoute("/draw/game#code=from-link", "participant");
    expect(await screen.findByText("요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.")).toBeVisible();
    expect(fetcher.mock.calls).toEqual([["/api/contents/game", expect.anything()]]);
  });
});

it("drops live names on close and highlights the winning side even when candidate names match", async () => {
  const live = stream();
  const tiedNames = { ...match, roundNo: 2, a: "공통 이름", b: "공통 이름" };
  const liveState = { ...main, mode: "WORLD_CUP", match: tiedNames } satisfies MainState;
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.endsWith("/events")) {
      expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer fixture-bearer");
      return live.response;
    }
    return ok(path.endsWith("/main") ? liveState : content);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/manage/game/screen", "main");
  expect(await screen.findAllByText("공통 이름")).toHaveLength(2);
  expect(screen.queryByRole("banner")).not.toBeInTheDocument();
  expect(screen.getByRole("main")).toContainElement(await screen.findByRole("heading", { name: "게임 제목" }));
  expect(screen.getByRole("main")).toContainElement(screen.getByText("진행 중", { exact: true }));
  await act(async () => live.events("snapshot", liveState));
  expect(screen.getAllByText("참여자")).toHaveLength(2);
  await act(async () => live.events("state", { ...base, mode: "WORLD_CUP", revision: 2, match: { ...tiedNames, phase: "CLOSED" },
    finalTally: { aCount: 1, bCount: 3, aRatio: 0.25, bRatio: 0.75, noResponses: false }, aRecentChats: [], bRecentChats: [] }));
  expect(screen.queryByText("참여자")).not.toBeInTheDocument();
  expect(screen.getByLabelText("B 진영")).toHaveTextContent("75%");
  expect(screen.getByLabelText("B 진영")).toHaveTextContent("우승");
  expect(screen.getByLabelText("A 진영")).not.toHaveTextContent("우승");
  await act(async () => live.events("state", { ...liveState, revision: 3, status: "COMPLETED" }));
  expect(screen.getByText("게임이 종료되었습니다.")).toBeVisible();
  expect(live.cancel).toHaveBeenCalledOnce();
});

it("confirms the final match and sends COMPLETE without a NEXT request", async () => {
  const live = stream();
  const closed = { ...host, schedule: [{ ...match, phase: "CLOSED" }] } satisfies HostState;
  let current = closed;
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/state")) return ok(current);
    if (path.endsWith("/actions")) {
      expect(JSON.parse(String(options?.body))).toEqual({ action: "COMPLETE", expectedControlVersion: 4 });
      current = { ...closed, revision: 2, status: "COMPLETED" };
      return ok({ revision: 2, status: "COMPLETED" });
    }
    if (path.endsWith("/results")) return ok({ mode: "BALANCE", matches: [], bracketSize: null, champion: null });
    throw new Error(path);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/manage/game", "host");
  const end = await screen.findByRole("button", { name: "게임 종료" });
  expect(end).toBeDisabled();
  await act(async () => live.events("snapshot", closed));
  fireEvent.click(end);
  fireEvent.click(await screen.findByRole("button", { name: "종료" }));
  expect(await screen.findByRole("heading", { name: "게임 종료" })).toBeVisible();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "결과" }), { button: 0 });
  expect(await screen.findByRole("heading", { name: "게임 결과" })).toBeVisible();
  expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/actions"))).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/events"))).toHaveLength(1);
});

it("creates an unconfigured balance game and opens the lobby only after saving its first question", async () => {
  const live = stream();
  let ready: HostState = { ...host, status: "READY", schedule: [], currentMatchCode: undefined, controlVersion: 0 };
  let questions: { question: string; a: string; b: string }[] = [];
  const issued = { id: 1, code: "PLAYER", name: "참여자", active: true };
  let invitations: typeof issued[] = [];
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    const method = options?.method ?? "GET";
    if (path === "/api/manage/contents" && method === "POST") {
      expect(JSON.parse(String(options?.body))).toEqual({ type: "VERSUS", title: "경기", detail: { mode: "BALANCE" } });
      return ok(content);
    }
    if (path === "/api/manage/contents/game") return ok(content);
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/state")) return ok(ready);
    if (path.endsWith("/config")) {
      if (method === "PUT") {
        expect(JSON.parse(String(options?.body))).toEqual({
          mode: "BALANCE", expectedControlVersion: 0, questions: [{ question: "메뉴", a: "김밥", b: "국수" }],
        });
        questions = [{ question: "메뉴", a: "김밥", b: "국수" }];
        ready = { ...ready, controlVersion: 1, revision: 2, schedule: [{ ...match, phase: "PENDING" }] };
      }
      return ok({ mode: "BALANCE", controlVersion: ready.controlVersion, questions });
    }
    if (path.endsWith("/actions")) {
      expect(JSON.parse(String(options?.body))).toEqual({ action: "OPEN_LOBBY", expectedControlVersion: 1 });
      ready = { ...ready, lobbyOpen: true, controlVersion: 2, revision: 3 };
      return ok({ revision: ready.revision });
    }
    if (path.endsWith("/invitation-codes")) {
      if (method === "POST") {
        expect(JSON.parse(String(options?.body))).toMatchObject({ code: "PLAYER", name: "참여자" });
        expect(JSON.parse(String(options?.body))).not.toHaveProperty("allowedDrawCount");
        invitations = [issued];
        return ok(issued);
      }
      return ok(invitations);
    }
    throw new Error(path);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/manage/create", "create");
  fireEvent.click(screen.getByRole("button", { name: "라이브 게임" }));
  fireEvent.change(screen.getByLabelText("콘텐츠 이름 (필수)"), { target: { value: "경기" } });
  expect(screen.queryByLabelText(/질문 내용|선택지 [AB]/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "생성하기" }));

  expect(await screen.findByRole("heading", { name: "게임 제목" })).toBeVisible();
  await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(true));
  await act(async () => live.events("snapshot", ready));
  expect(await screen.findByText("대기실을 열려면 먼저 질문과 선택지를 저장해 주세요.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "대기 열기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "게임 시작" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.some(([path]) => path.endsWith("/actions"))).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "게임 구성으로 이동" }));
  expect(await screen.findByRole("heading", { name: "질문 0개" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "수정" }));
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  expect(screen.getByText("질문을 1개 이상 추가해 주세요.")).toBeVisible();
  expect(fetcher.mock.calls.some(([, options]) => options?.method === "PUT")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "질문 추가" }));
  fireEvent.change(screen.getByLabelText("질문 내용"), { target: { value: "메뉴" } });
  fireEvent.change(screen.getByLabelText("선택지 A"), { target: { value: "김밥" } });
  fireEvent.change(screen.getByLabelText("선택지 B"), { target: { value: "국수" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  expect(await screen.findByText("게임 구성을 저장했습니다.")).toBeVisible();

  fireEvent.mouseDown(screen.getByRole("tab", { name: "진행" }), { button: 0 });
  const openLobby = await screen.findByRole("button", { name: "대기 열기" });
  await waitFor(() => expect(openLobby).toBeEnabled());
  fireEvent.click(openLobby);
  expect(await screen.findByRole("button", { name: "게임 시작" })).toBeVisible();
  expect(fetcher.mock.calls.some(([path]) => path.includes("/invitation-codes"))).toBe(false);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "초대 코드" }), { button: 0 });
  await waitFor(() => expect(screen.getByRole("button", { name: "추가" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "추가" }));
  fireEvent.change(screen.getByLabelText("코드", { exact: true }), { target: { value: "PLAYER" } });
  fireEvent.change(screen.getByLabelText("닉네임 (필수)"), { target: { value: "참여자" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  expect(await screen.findByText("초대 코드를 추가했습니다.")).toBeVisible();
  expect(screen.getByText("PLAYER", { exact: true })).toBeVisible();
  const writes = fetcher.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(writes.map(([path]) => path)).toEqual(["/api/manage/contents", "/api/manage/contents/game/versus/actions", "/api/manage/contents/game/invitation-codes"]);
});

it.each(["new", "existing"] as const)("opens a %s World Cup lobby only with saved candidates", async (kind) => {
  const live = stream();
  const existing = kind === "existing";
  const version = existing ? 4 : 0;
  let ready: HostState = { ...host, mode: "WORLD_CUP", status: "READY", schedule: [], currentMatchCode: undefined, controlVersion: version };
  let candidates = existing ? ["산책", "독서"] : [];
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === "/api/manage/contents" && options?.method === "POST") {
      expect(JSON.parse(String(options.body))).toEqual({ type: "VERSUS", title: "경기", detail: { mode: "WORLD_CUP" } });
      return ok(content);
    }
    if (path === "/api/manage/contents/game") return ok(content);
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/state")) return ok(ready);
    if (path.endsWith("/config")) {
      if (options?.method === "PUT") {
        expect(JSON.parse(String(options.body))).toEqual({
          mode: "WORLD_CUP", expectedControlVersion: 0, candidates: ["산책", "독서"],
        });
        candidates = ["산책", "독서"];
        ready = { ...ready, controlVersion: 1, revision: 2 };
      }
      return ok({ mode: "WORLD_CUP", controlVersion: ready.controlVersion, candidates });
    }
    if (path.endsWith("/actions")) {
      expect(JSON.parse(String(options?.body))).toEqual({ action: "OPEN_LOBBY", expectedControlVersion: existing ? 4 : 1 });
      ready = { ...ready, lobbyOpen: true, controlVersion: ready.controlVersion + 1, revision: ready.revision + 1 };
      return ok({ revision: ready.revision });
    }
    throw new Error(path);
  });

  vi.stubGlobal("fetch", fetcher);
  if (existing) {
    renderRoute("/manage/game", "host");
  } else {
    renderRoute("/manage/create", "create");
    fireEvent.click(screen.getByRole("button", { name: "라이브 게임" }));
    fireEvent.click(screen.getByRole("button", { name: "이상형 월드컵" }));
    fireEvent.change(screen.getByLabelText("콘텐츠 이름 (필수)"), { target: { value: "경기" } });
    expect(screen.queryByLabelText(/^후보 \d/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "생성하기" }));
  }

  await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(true));
  await act(async () => live.events("snapshot", ready));
  if (!existing) {
    const openSetup = await screen.findByRole("button", { name: "게임 구성으로 이동" });
    expect(screen.queryByRole("button", { name: "대기 열기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "게임 시작" })).toBeNull();
    fireEvent.click(openSetup);
    expect(await screen.findByRole("heading", { name: "후보 0명" })).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/config"))).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    fireEvent.click(screen.getByRole("button", { name: "후보 추가" }));
    fireEvent.change(screen.getByLabelText("후보 1", { exact: true }), { target: { value: " 산책 " } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByText("후보를 2명 이상 추가해 주세요.")).toBeVisible();
    expect(fetcher.mock.calls.some(([path, options]) => path.endsWith("/actions") || options?.method === "PUT")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "후보 추가" }));
    fireEvent.change(screen.getByLabelText("후보 2", { exact: true }), { target: { value: " 독서 " } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("게임 구성을 저장했습니다.")).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "진행" }), { button: 0 });
  }

  const openLobby = await screen.findByRole("button", { name: "대기 열기" });
  await waitFor(() => expect(openLobby).toBeEnabled());
  fireEvent.click(openLobby);
  await waitFor(() => expect(screen.getByRole("button", { name: "게임 시작" })).toBeEnabled());
});

it.each(["BALANCE", "WORLD_CUP"] as const)("keeps the %s draft when switching host tabs and clears it on cancel", async (mode) => {
  const live = stream();
  const ready = { ...host, mode, status: "READY", schedule: [], currentMatchCode: undefined } satisfies HostState;
  let config = mode === "BALANCE"
    ? { mode, controlVersion: ready.controlVersion, questions: [{ question: "기존", a: "김밥", b: "국수" }] }
    : { mode, controlVersion: ready.controlVersion, candidates: ["기존", "국수"] };
  const fetcher = vi.fn(async (path: string) => {
    if (path.endsWith("/state")) return ok(ready);
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/config")) return ok(config);
    throw new Error(path);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/manage/game", "host");
  await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(true));
  await act(async () => live.events("snapshot", ready));

  const selectTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
  const field = mode === "BALANCE" ? "질문 내용" : "후보 1";
  selectTab("게임 구성");
  fireEvent.click(await screen.findByRole("button", { name: "수정" }));
  fireEvent.change(screen.getByLabelText(field, { exact: true }), { target: { value: "저장하지 않은 편집" } });
  selectTab("진행");
  expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
  selectTab("게임 구성");
  expect(screen.getByLabelText(field, { exact: true })).toHaveValue("저장하지 않은 편집");
  if (config.mode === "BALANCE") {
    selectTab("진행");
    config = { ...config, controlVersion: ready.controlVersion + 1, questions: [{ question: "변경된 서버 질문", a: "김밥", b: "국수" }] };
    await act(async () => live.events("state", { ...ready, revision: ready.revision + 1, controlVersion: config.controlVersion }));
    selectTab("게임 구성");
    expect(await screen.findByRole("heading", { name: "서버의 최신 구성" })).toBeVisible();
    expect(screen.getAllByLabelText(field, { exact: true }).map((input) => (input as HTMLTextAreaElement).value))
      .toEqual(["변경된 서버 질문", "저장하지 않은 편집"]);
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  }
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(screen.getByLabelText(field, { exact: true })).toHaveValue(config.mode === "BALANCE" ? "변경된 서버 질문" : "기존");
});

it.each(["추가", "일괄 추가", "수정"] as const)("preserves the VS invitation %s draft through management tab changes", async (action) => {
  const live = stream();
  const issued = { id: 1, code: "PLAYER", name: "기존 참여자", active: true };
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === "/api/manage/contents/game") return ok(content);
    if (path === "/api/manage/contents/other") return ok({ ...content, code: "other", title: "다른 게임" });
    if (path.endsWith("/state")) return ok(host);
    if (path.endsWith("/events")) return path.includes("/other/") ? stream().response : live.response;
    if (path.endsWith("/invitation-codes/1")) return ok(issued);
    if (path.endsWith("/invitation-codes/batch")) return ok([issued]);
    if (path.endsWith("/invitation-codes")) return ok(options?.method === "POST" ? issued : [issued]);
    throw new Error(path);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/manage/game", "manage");
  await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(true));
  await act(async () => live.events("snapshot", host));
  expect(fetcher.mock.calls.some(([path]) => path.includes("/invitation-codes") || path.endsWith("/config"))).toBe(false);

  const selectTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
  const open = async () => {
    const button = await screen.findByRole("button", { name: action === "수정" ? "PLAYER 수정" : action });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    return screen.findAllByRole("textbox", { name: "닉네임 (필수)" });
  };
  const names = () => screen.getAllByRole("textbox", { name: "닉네임 (필수)" });
  const fill = (fields: HTMLElement[]) => fields.forEach((input, index) => {
    fireEvent.change(input, { target: { value: `초안 ${index + 1}` } });
  });

  selectTab("초대 코드");
  fill(await open());
  expect(screen.queryByRole("spinbutton", { name: "허용 횟수" })).not.toBeInTheDocument();
  selectTab("진행");
  expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tabpanel", { name: "초대 코드" })).not.toBeInTheDocument();
  selectTab("초대 코드");
  const drafts = await screen.findAllByRole("textbox", { name: "닉네임 (필수)" });
  expect(drafts.map((field) => (field as HTMLInputElement).value))
    .toEqual(action === "일괄 추가" ? ["초안 1", "초안 2"] : ["초안 1"]);

  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(screen.queryByRole("textbox", { name: "닉네임 (필수)" })).not.toBeInTheDocument();
  const reopened = await open();
  expect(reopened[0]).toHaveValue(action === "수정" ? issued.name : "");
  fill(reopened);
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  expect(await screen.findByText(action === "수정" ? "초대 코드를 수정했습니다." : "초대 코드를 추가했습니다.")).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "닉네임 (필수)" })).not.toBeInTheDocument();

  fill(await open());
  fireEvent.click(screen.getByRole("link", { name: "다른 콘텐츠 관리" }));
  await screen.findByRole("heading", { name: "다른 게임" });
  expect(fetcher.mock.calls.some(([path]) => path.includes("/other/invitation-codes"))).toBe(false);
  selectTab("초대 코드");
  fireEvent.click(await screen.findByRole("button", { name: "추가" }));
  expect(names()[0]).toHaveValue("");
});

it("locks on EOF and clears the participant snapshot when the state recheck confirms revocation", async () => {
  const live = stream();
  let revoked = false;
  const fetcher = vi.fn(async (path: string) => {
    if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/state")) return revoked
      ? Response.json({ success: false, errorCode: "CODE_INACTIVE" }, { status: 403 })
      : ok(participant);
    return ok(content);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/vs/game", "participant");
  await enter();
  const choice = await screen.findByRole("button", { name: /선택 A 김밥/ });
  await act(async () => live.events("snapshot", participant));
  expect(choice).toBeEnabled();
  revoked = true;
  await act(async () => live.end());
  expect(choice).toBeDisabled();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("이 초대 코드로 접근할 수 없어요."), { timeout: 2500 });
  expect(screen.queryByText("점심 메뉴")).not.toBeInTheDocument();
  expect(sessionStorage.getItem("luckydrop:versus:game")).toBeNull();
});


it("keeps results after the participant route revalidates the completed revision", async () => {
  const live = stream();
  const completed = { ...participant, status: "COMPLETED", revision: 2 } satisfies ParticipantState;
  let stateReads = 0;
  let finishRevalidation!: (response: Response) => void;
  const revalidation = new Promise<Response>((resolve) => { finishRevalidation = resolve; });
  const fetcher = vi.fn(async (path: string) => {
    if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
    if (path.endsWith("/state")) {
      stateReads += 1;
      if (stateReads === 2) return revalidation;
      return ok(stateReads === 1 ? participant : completed);
    }
    if (path.endsWith("/events")) return live.response;
    if (path.endsWith("/results")) return ok({ mode: "BALANCE", matches: [], bracketSize: null, champion: null });
    return ok(content);
  });
  vi.stubGlobal("fetch", fetcher);
  const previousPath = window.location.pathname;
  window.history.replaceState(null, "", "/vs/game");
  const view = render(<App />);
  try {
    await enter();
    await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(true));
    await act(async () => {
      live.events("snapshot", participant);
      live.events("state", completed);
    });
    fireEvent.click(await screen.findByRole("link", { name: "결과 보기" }));
    expect(window.location.pathname).toBe("/vs/game/results");
    await waitFor(() => expect(stateReads).toBe(2));
    await act(async () => { finishRevalidation(ok(completed)); });
    expect(await screen.findByRole("heading", { name: "게임 결과" })).toBeVisible();

    const backLink = screen.getByRole("link", { name: "돌아가기" });
    expect(backLink).toHaveAttribute("href", "/vs/game");
    await act(async () => { window.history.back(); });
    await waitFor(() => expect(stateReads).toBe(3));
    expect(window.location.pathname).toBe("/vs/game");
    await screen.findByRole("link", { name: "결과 보기" });
    fireEvent.click(screen.getByRole("link", { name: "결과 보기" }));
    expect(await screen.findByRole("heading", { name: "게임 결과" })).toBeVisible();
    expect(stateReads).toBe(4);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/events"))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/verify")).map(([path]) => path)).toEqual([verifyPath]);
    expect(live.cancel).toHaveBeenCalledOnce();
  } finally {
    view.unmount();
    window.history.replaceState(null, "", previousPath);
  }
});

it("restores a verified code by re-verifying before showing the participant's results", async () => {
  const done = { ...participant, status: "COMPLETED" };
  writeVersusSession(content.code, { code: "RESTORED" });
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === verifyPath) {
      expect(JSON.parse(String(options?.body))).toEqual({ invitationCode: "RESTORED" });
      return ok({ type: "VERSUS", detail: done });
    }
    if (path.endsWith("/state")) return ok(done);
    if (path.endsWith("/results")) {
      expect(new Headers(options?.headers).get("X-Invitation-Code")).toBe("RESTORED");
      return ok({
        mode: "BALANCE", completedAt: content.createdAt, expiresAt: "2028-12-23T00:00:00Z",
        matches: [{ match: { ...match, phase: "CLOSED" }, tally: noResponses }],
        bracketSize: null, champion: null,
      });
    }
    if (path.includes("/chats?")) return ok({ items: [], nextCursor: null });
    if (path.endsWith("/events")) throw new Error("Results must not open a stream");
    return ok(content);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/vs/game/results", "participant");
  expect(await screen.findByRole("heading", { name: "게임 결과" })).toBeVisible();
  expect(fetcher.mock.calls.filter(([path]) => path.endsWith("/verify")).map(([path]) => path)).toEqual([verifyPath]);
  expect(fetcher.mock.calls.some(([path]) => path.includes("/chats?"))).toBe(false);
  expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events"))).toBe(false);
});

it("does not register a participant stream when a verified code opens results before completion", async () => {
  writeVersusSession(content.code, { code: "RESTORED" });
  const fetcher = vi.fn(async (path: string) => {
    if (path === verifyPath) return ok({ type: "VERSUS", detail: participant });
    if (path.endsWith("/state")) return ok(participant);
    if (path.endsWith("/events") || path.endsWith("/results")) throw new Error(path);
    return ok(content);
  });
  vi.stubGlobal("fetch", fetcher);
  renderRoute("/vs/game/results", "participant");
  expect(await screen.findByText("게임이 끝나면 결과를 볼 수 있어요.")).toBeVisible();
  expect(fetcher.mock.calls.some(([path]) => path.endsWith("/events") || path.endsWith("/results"))).toBe(false);
});
