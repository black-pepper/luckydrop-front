import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Index from "./Index";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-jwt" } } }) } },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const content = { code: "A/B", title: "테스트 행사", description: null, createdAt: "2026-12-09T00:00:00Z" };
const base = "/api/contents/A%2FB";
const success = (data: unknown) => Response.json({ success: true, data });
const failure = (errorCode: string) => Response.json({ success: false, message: "코드 오류", errorCode }, { status: 400 });

function open(path: string) {
  render(<MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/draw/:contentCode" element={<Index />} /></Routes>
  </MemoryRouter>);
}

async function verify() {
  fireEvent.click(await screen.findByRole("button", { name: "코드 확인" }));
}

it.each([
  ["CODE_EXPIRED", [], "아직 뽑기 결과가 없어요."],
  ["CODE_INACTIVE", [{ drawResultId: 7, rewardName: "지난 보상", drawNo: 1, drawnAt: content.createdAt, delivered: true }], "지난 보상"],
] as const)("opens prior results for %s and keeps the reward lookup available", async (errorCode, history, resultText) => {
  const fetch = vi.fn(async (url: string) => {
    if (url === base) return success({ ...content, type: "DRAW" });
    if (url === base + "/verify") return failure(errorCode);
    if (url === base + "/draw/results?invitationCode=Mix-01") return success(history);
    if (url === base + "/draw/rewards?invitationCode=Mix-01") return success([]);
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetch);
  open("/draw/A%2FB?code=Mix-01");
  await verify();

  expect(await screen.findByRole("heading", { name: "내 뽑기 결과" })).toBeVisible();
  expect(await screen.findByText(resultText)).toBeVisible();
  expect(screen.queryByRole("button", { name: /뽑기 시작|다시 뽑기/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "보상 목록 보기" }));
  expect(await screen.findByText("보상 정보가 없어요.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "돌아가기" }));
  expect(await screen.findByRole("button", { name: "코드 확인" })).toBeVisible();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    base, base + "/verify", base + "/draw/results?invitationCode=Mix-01", base + "/draw/rewards?invitationCode=Mix-01",
  ]);
});

it.each(["DRAW", "MESSAGE"] as const)("keeps the %s code screen if verification returns the other type", async (type) => {
  const draw = { type: "DRAW", detail: { name: "참여자", canDraw: true, remainingCount: 1, drawStatus: "DRAWABLE" } };
  const message = { type: "MESSAGE", detail: { submitted: false, canRewrite: false, messageId: null } };
  const fetch = vi.fn(async (url: string) => url === base
    ? success({ ...content, type, ...(type === "MESSAGE" && { submissionStatus: "OPEN" }) })
    : success(type === "DRAW" ? message : draw));
  vi.stubGlobal("fetch", fetch);
  open(type === "DRAW" ? "/draw/A%2FB?code=Mix-01" : "/draw/A%2FB#code=Mix-01");
  await verify();
  expect(await screen.findByText(type === "DRAW" ? "추첨 코드 정보를 확인하지 못했어요." : /초대 코드를 확인하지 못했어요/)).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([base, base + "/verify"]);
});

it("reads the DRAW verify detail and preserves ordinary errors and out-of-period lookups", async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url === base) return success({ ...content, type: "DRAW", endAt: content.createdAt });
    if (url === base + "/verify") return success({ type: "DRAW", detail: {
      name: "이전 참가자", canDraw: false, remainingCount: 1, drawStatus: "CONTENT_EXPIRED",
    } });
    if (url === base + "/draw/rewards?invitationCode=Mix-01") return success([]);
    if (url === base + "/draw/results?invitationCode=Mix-01") return failure("CODE_NOT_FOUND");
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetch);
  open("/draw/A%2FB?code=Mix-01");
  await verify();
  expect(await screen.findByText(/이전 참가자/)).toBeVisible();
  expect(screen.getByRole("button", { name: "종료됐어요" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "보상 목록 보기" }));
  expect(await screen.findByText("보상 정보가 없어요.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "내 결과 보기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("코드 오류");
  expect(screen.queryByText("아직 뽑기 결과가 없어요.")).toBeNull();
});

it("completes a reduced-motion DRAW once at the existing timing without cycling the gift", async () => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  vi.stubGlobal("matchMedia", () => ({ ...reducedMotion, matches: true }));
  const fetch = vi.fn(async (url: string) => {
    if (url === base) return success({ ...content, type: "DRAW" });
    if (url === base + "/verify") return success({ type: "DRAW", detail: {
      name: "참가자", canDraw: true, remainingCount: 1, drawStatus: "DRAWABLE",
    } });
    if (url === base + "/draw/execute") return success({ drawNo: 1, remainingCount: 0, rewardName: "테스트 보상" });
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetch);
  open("/draw/A%2FB?code=Mix-01");
  await verify();
  const start = await screen.findByRole("button", { name: /뽑기 시작/ });

  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.useFakeTimers();
  try {
    fireEvent.click(start);
    fireEvent.click(screen.getByRole("button", { name: "🎁" }));
    act(() => vi.advanceTimersByTime(1799));
    expect(screen.getByRole("button", { name: "🎁" })).toBeDisabled();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText("결과를 확인하세요!")).toBeVisible();
    act(() => vi.advanceTimersByTime(499));
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByRole("heading", { name: "테스트 보상" })).toBeVisible();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([base, base + "/verify", base + "/draw/execute"]);
  } finally {
    vi.useRealTimers();
    random.mockRestore();
  }
});


it.each(["DRAW", "MESSAGE"] as const)("passes typed %s codes, including 100 characters with surrounding spaces, to the API unmodified", async (type) => {
  const payloads: unknown[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === base) return success({ ...content, type, ...(type === "MESSAGE" && { submissionStatus: "OPEN" }) });
    if (url === base + "/verify") {
      payloads.push(JSON.parse(String(init?.body)));
      return Response.json({
        success: false, message: "코드 오류", errorCode: "VALIDATION_FAILED",
        fieldErrors: { invitationCode: "서버에서 참여 코드를 확인해 주세요." },
      }, { status: 400 });
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetch);
  open("/draw/A%2FB");
  const input = await screen.findByPlaceholderText("참여 코드 입력");
  expect(input).not.toHaveAttribute("maxlength");
  const validAfterStrip = " " + "aB_-".repeat(25) + " ";
  for (const code of [validAfterStrip, " aB! 한\u00A0 ", "X".repeat(101)]) {
    fireEvent.change(input, { target: { value: code } });
    expect(input).toHaveValue(code);
    await verify();
    expect(await screen.findByText("서버에서 참여 코드를 확인해 주세요.")).toBeVisible();
    expect(await screen.findByRole("button", { name: "코드 확인" })).toBeEnabled();
  }
  expect(payloads).toEqual([validAfterStrip, " aB! 한\u00A0 ", "X".repeat(101)].map(invitationCode => ({ invitationCode })));
});

it.each([["DRAW", "?"], ["MESSAGE", "#"]] as const)("passes the original %s share link code to verification", async (type, separator) => {
  const code = " MiX_01+ ";
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === base) return success({ ...content, type, ...(type === "MESSAGE" && { submissionStatus: "OPEN" }) });
    if (url === base + "/verify") {
      expect(JSON.parse(String(init?.body))).toEqual({ invitationCode: code });
      return failure("VALIDATION_FAILED");
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetch);
  open(`/draw/A%2FB${separator}${new URLSearchParams({ code })}`);
  await verify();
  expect(await screen.findByText("코드 오류")).toBeVisible();
});
