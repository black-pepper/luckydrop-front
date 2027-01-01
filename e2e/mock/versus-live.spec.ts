import { createServer, type ServerResponse } from "node:http";
import { expect, test, devices } from "@playwright/test";
import type { Chat, ParticipantState, VersusMode } from "../../src/api/versus";

const base = "/api/contents/game";
const matchCode = "dab09086-a603-48a4-a879-4f115f2889b2";

async function fixture(mode: VersusMode, retryAfter?: number) {
  const streams = new Set<ServerResponse>();
  const verificationRequests: string[] = [];
  const chats: Chat[] = Array.from({ length: 24 }, (_, index) => ({
    chatCode: `opaque-${index}`,
    side: "A",
    nickname: "작성자",
    body: `이야기 ${24 - index}`,
    createdAt: "2026-12-31T01:00:00Z",
  }));
  let revision = 1;

  function page(cursor: string | null) {
    const start = cursor ? chats.findIndex(({ chatCode }) => chatCode === cursor) + 1 : 0;
    const items = chats.slice(start, start + 20);
    return { items, nextCursor: start + items.length < chats.length ? items[items.length - 1].chatCode : null };
  }

  function state(): ParticipantState {
    return {
      mode, status: "IN_PROGRESS", lobbyOpen: false, chatEnabled: true, revision, currentMatchCode: matchCode,
      match: { matchCode, roundNo: mode === "BALANCE" ? 1 : 2, slotNumber: 1, slotCount: 1,
        voteNumber: 1, voteMatchCount: 1, phase: "OPEN", question: "오늘의 선택", a: "김밥", b: "국수" },
      liveTally: { aCount: 1, bCount: 0, aRatio: 1, bRatio: 0, noResponses: false },
      aLive: { count: 1, nicknames: ["작성자"] }, bLive: { count: 0, nicknames: [] },
      chatWindow: { ...page(null), totalCount: chats.length }, nickname: "참여자", side: null, voteVersion: 0, lastRequestId: null,
    };
  }

  function emit(response: ServerResponse, event: "snapshot" | "state") {
    response.write(`event:${event}\nid:${revision}\ndata:${JSON.stringify(state())}\n\n`);
  }

  const server = createServer(async (request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "http://[::1]:4173");
    response.setHeader("Access-Control-Allow-Headers", "content-type, x-invitation-code");
    response.setHeader("Access-Control-Expose-Headers", "Retry-After");
    if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
    const url = new URL(request.url!, "http://localhost");
    const { pathname } = url;
    if (pathname.endsWith("/verify")) {
      verificationRequests.push(pathname);
      let body = "";
      for await (const chunk of request) body += chunk;
      if (pathname !== `${base}/versus/verify` || request.method !== "POST" ||
          request.headers["x-invitation-code"] || body !== JSON.stringify({ invitationCode: "READER" })) {
        response.writeHead(400).end(); return;
      }
      response.setHeader("Content-Type", "application/json");
      if (retryAfter && verificationRequests.length === 1) {
        response.writeHead(429, { "Retry-After": retryAfter }).end(JSON.stringify({
          success: false, errorCode: "RATE_LIMIT_EXCEEDED", message: "요청이 많아요.",
        }));
        return;
      }
      const { status, lobbyOpen, nickname } = state();
      response.end(JSON.stringify({ success: true, data: { type: "VERSUS", detail: { mode, status, lobbyOpen, nickname } } }));
      return;
    }
    if (pathname.startsWith(`${base}/versus/`) && request.headers["x-invitation-code"] !== "READER") {
      response.writeHead(403).end(); return;
    }
    if (pathname === `${base}/versus/events`) {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      emit(response, "snapshot");
      streams.add(response);
      response.on("close", () => streams.delete(response));
      return;
    }
    let data: unknown;
    if (pathname === base) data = { type: "VERSUS", code: "game", title: "라이브 테스트" };
    else if (pathname === `${base}/versus/state`) data = state();
    else if (pathname === `${base}/versus/matches/${matchCode}/chats` && !url.searchParams.has("side")) {
      data = { ...page(url.searchParams.get("cursor")), revision };
    } else { response.writeHead(404).end(); return; }
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data, success: true }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture server did not bind");
  return {
    url: `http://127.0.0.1:${address.port}`,
    verificationRequests,
    publish: (body: string) => {
      chats.unshift({ ...chats[0], chatCode: `new-${++revision}`, body });
      for (const stream of streams) emit(stream, "state");
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

for (const [mode, device] of [["BALANCE", "Desktop Chrome"], ["WORLD_CUP", "iPhone 13"]] as const) {
  test(`live participant sheet, paging and scroll on ${device}`, async ({ browser }) => {
    const api = await fixture(mode);
    const context = await browser.newContext({ ...devices[device], baseURL: "http://[::1]:4173" });
    try {
      await context.addInitScript((url) => {
        const fetchRequest = window.fetch.bind(window);
        window.fetch = (input, options) => fetchRequest(
          typeof input === "string" ? input.replace("https://api.mock.invalid", url) : input,
          options,
        );
      }, api.url);
      await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "", contentType: "text/css" }));
      const page = await context.newPage();
      await page.goto("/vs/game#code=READER");
      await expect(page.getByRole("textbox", { name: "초대 코드", exact: true })).toHaveValue("READER");
      await expect(page).toHaveURL(/\/vs\/game$/);
      expect(api.verificationRequests).toEqual([]);
      await page.getByRole("button", { name: "코드 확인" }).click();
      await expect(page.getByRole("button", { name: "선택 A 김밥" })).toBeEnabled();
      expect(api.verificationRequests).toEqual([`${base}/versus/verify`]);
      await expect(page.getByRole("textbox", { name: "내 선택에 한마디" })).toBeDisabled();
      const roster = page.getByRole("button", { name: /선택 A 참여자 1명 보기/ });
      await roster.click();
      await expect(page.getByRole("dialog")).toContainText("작성자");
      await page.keyboard.press("Escape");
      await expect(roster).toBeFocused();

      const log = page.getByRole("log");
      const rows = log.getByRole("article");
      await expect(rows).toHaveCount(20);
      await expect(rows.first()).toContainText("이야기 5");
      await page.getByRole("button", { name: "이전 이야기 보기" }).click();
      await expect(rows).toHaveCount(24);
      await expect(rows.first()).toContainText("이야기 1");
      await log.evaluate((element) => { element.scrollTop = 65; });
      await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(65);
      api.publish("열람 중 새 이야기");
      await expect(rows.last()).toContainText("열람 중 새 이야기");
      await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBe(65);

      await log.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      api.publish("최신 새 이야기");
      await expect(rows.last()).toContainText("최신 새 이야기");
      await expect.poll(() => log.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => window.innerWidth));
    } finally {
      await context.close();
      api.close();
    }
  });
}

test("reads cross-origin Retry-After and verifies again only on explicit submission", async ({ browser }) => {
  const api = await fixture("BALANCE", 2);
  const context = await browser.newContext({ baseURL: "http://[::1]:4173" });
  try {
    await context.addInitScript((url) => {
      const fetchRequest = window.fetch.bind(window);
      window.fetch = (input, options) => fetchRequest(
        typeof input === "string" ? input.replace("https://api.mock.invalid", url) : input,
        options,
      );
    }, api.url);
    await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "", contentType: "text/css" }));
    const page = await context.newPage();
    await page.goto("/vs/game#code=reader");
    await page.getByRole("button", { name: "코드 확인" }).click();
    await expect(page.getByRole("alert")).toContainText("2초 후 다시 시도해 주세요.");
    await expect(page.getByRole("button", { name: /초 후 다시 시도/ })).toBeDisabled();
    const retry = page.getByRole("button", { name: "코드 확인" });
    await expect(retry).toBeEnabled();
    expect(api.verificationRequests).toEqual([`${base}/versus/verify`]);
    await retry.click();
    await expect(page.getByRole("button", { name: "선택 A 김밥" })).toBeEnabled();
    expect(api.verificationRequests).toEqual([`${base}/versus/verify`, `${base}/versus/verify`]);
  } finally {
    await context.close();
    api.close();
  }
});
