import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes, useParams } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CreateContent from "./CreateContent";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "fixture-session", user: { id: "host" } } } }) } },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Detail() {
  return <h1>{useParams().contentCode}</h1>;
}

function showCreateContent() {
  const account = { userId: "host", signal: new AbortController().signal, version: 0 };
  render(
    <MemoryRouter initialEntries={["/manage/create"]}>
      <Routes>
        <Route element={<Outlet context={{ account }} />}>
          <Route path="/manage/create" element={<CreateContent />} />
          <Route path="/manage/:contentCode" element={<Detail />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const input = (name: string) => screen.getByLabelText(name);
const fill = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const submit = () => fireEvent.click(button("생성하기"));
const created = () => Response.json({ success: true, data: { code: "NEW/CODE" } });

it("keeps the shared form values when the type changes and lets the host omit the message question", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  expect(screen.getAllByRole("button", { name: /^(뽑기|메시지 뽑기|라이브 게임)$/ })).toEqual([
    screen.getByRole("button", { name: /^뽑기$/ }),
    button("메시지 뽑기"),
    button("라이브 게임"),
  ]);
  expect(button("뽑기")).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByRole("button", { name: "퀴즈" })).toBeNull();

  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("콘텐츠 이름을 입력해 주세요.");
  fill("콘텐츠 이름 (필수)", "테스트");
  fill("설명 (선택)", "  ");
  fill("시작일 (선택)", "2027-01-01T08:00");
  fill("종료일 (선택)", "2027-01-02T08:00");
  fireEvent.click(button("메시지 뽑기"));
  expect(input("콘텐츠 이름 (필수)")).toHaveValue("테스트");
  expect(input("참여 질문 (선택)")).toHaveValue("  ");
  expect(input("시작일 (선택)")).toHaveValue("2027-01-01T08:00");
  expect(input("종료일 (선택)")).toHaveValue("2027-01-02T08:00");
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(button("뽑기"));
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["2027-01-02T08:00", "2027-01-01T08:00"])("blocks an end date equal to or earlier than the start (%s)", (end) => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fill("콘텐츠 이름 (필수)", "테스트");
  fill("시작일 (선택)", "2027-01-02T08:00");
  fill("종료일 (선택)", end);
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("시작일보다 늦은 종료일을 입력해 주세요.");
  expect(fetch).not.toHaveBeenCalled();
});

const localDate = "2027-01-02T08:00";
const isoDate = new Date(localDate).toISOString();

it.each([
  ["DRAW", "", "", { startAt: null, endAt: null }],
  ["DRAW", localDate, "", { startAt: isoDate, endAt: null }],
  ["DRAW", "", localDate, { startAt: null, endAt: isoDate }],
  ["MESSAGE", "", "", { startAt: null, endAt: null }],
  ["MESSAGE", localDate, "", { startAt: isoDate, endAt: null }],
  ["MESSAGE", "", localDate, { startAt: null, endAt: isoDate }],
] as const)("%s with start %s and end %s posts once and opens the returned content code", async (type, start, end, dates) => {
  const fetch = vi.fn().mockResolvedValue(created());
  vi.stubGlobal("fetch", fetch);
  showCreateContent();

  const isMessage = type === "MESSAGE";
  if (isMessage) fireEvent.click(button("메시지 뽑기"));
  fill("콘텐츠 이름 (필수)", "  테스트  ");
  fill("시작일 (선택)", start);
  fill("종료일 (선택)", end);
  submit();

  expect(await screen.findByRole("heading", { name: "NEW/CODE" })).toBeVisible();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/manage/contents", expect.objectContaining({
    method: "POST",
    headers: expect.objectContaining({ Authorization: "Bearer fixture-session" }),
    body: JSON.stringify({ type, title: "테스트", description: null, ...dates }),
  }));
});

it("locks edits and re-submission while the request is pending and keeps values on failure", async () => {
  let resolveRequest: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { resolveRequest = resolve; });
  const fetch = vi.fn().mockReturnValue(response);
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fireEvent.click(button("메시지 뽑기"));
  fill("콘텐츠 이름 (필수)", "테스트");
  fill("참여 질문 (선택)", "오늘 어땠나요?");
  fill("시작일 (선택)", localDate);
  submit();

  const pending = button("생성 중...");
  expect(pending).toBeDisabled();
  expect(button("뽑기")).toBeDisabled();
  expect(input("콘텐츠 이름 (필수)")).toBeDisabled();
  expect(input("참여 질문 (선택)")).toBeDisabled();
  expect(input("시작일 (선택)")).toBeDisabled();
  expect(input("종료일 (선택)")).toBeDisabled();
  fireEvent.submit(pending.closest("form"));

  resolveRequest(Response.json({
    success: false,
    message: "요청을 처리하지 못했습니다.",
    fieldErrors: { description: "질문을 확인해 주세요." },
  }, { status: 400 }));
  await waitFor(() => expect(button("생성하기")).toBeEnabled());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  expect(input("콘텐츠 이름 (필수)")).toHaveValue("테스트");
  expect(input("참여 질문 (선택)")).toHaveValue("오늘 어땠나요?");
  expect(input("시작일 (선택)")).toHaveValue(localDate);
});

it("locks the submitted values during MESSAGE recovery and finds candidates without resubmitting", async () => {
  const list = (data: unknown[]) => Response.json({ success: true, data });
  const localEndDate = "2027-01-03T08:00";
  const recent = {
    code: "FOUND/CODE",
    type: "MESSAGE",
    title: "테스트",
    description: "오늘 어땠나요?",
    startAt: isoDate,
    endAt: new Date(localEndDate).toISOString(),
    createdAt: new Date().toISOString(),
  };
  let resolveList: (response: Response) => void;
  const pendingList = new Promise<Response>((resolve) => { resolveList = resolve; });
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError("Connection lost"))
    .mockResolvedValueOnce(Response.json({ success: false }, { status: 503 }))
    .mockReturnValueOnce(pendingList)
    .mockResolvedValueOnce(list([
      { ...recent, code: "OLDER", createdAt: new Date(Date.now() - 120_000).toISOString() },
      { ...recent, code: "OTHER-TYPE", type: "DRAW" },
      { ...recent, code: "OTHER-DATE", startAt: null },
      recent,
    ]));
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fireEvent.click(button("메시지 뽑기"));
  fill("콘텐츠 이름 (필수)", "테스트");
  fill("참여 질문 (선택)", "오늘 어땠나요?");
  fill("시작일 (선택)", localDate);
  fill("종료일 (선택)", localEndDate);
  submit();

  expect(await screen.findByText(/목록을 갱신하지 못했습니다/)).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("생성 요청의 결과를 확인하지 못했습니다.");
  expect(screen.getByRole("link", { name: "내 콘텐츠 확인" })).toHaveAttribute("href", "/manage");
  for (const name of ["뽑기", "메시지 뽑기"]) expect(button(name)).toBeDisabled();
  expect(button("메시지 뽑기")).toHaveAttribute("aria-pressed", "true");
  for (const [label, value] of [
    ["콘텐츠 이름 (필수)", "테스트"],
    ["참여 질문 (선택)", "오늘 어땠나요?"],
    ["시작일 (선택)", localDate],
    ["종료일 (선택)", localEndDate],
  ]) {
    expect(input(label)).toBeDisabled();
    expect(input(label)).toHaveValue(value);
  }
  expect(button("취소")).toBeEnabled();
  expect(button("생성하기")).toBeDisabled();
  fireEvent.submit(button("생성하기").closest("form"));

  const recheck = button("목록 다시 확인");
  fireEvent.click(recheck);
  expect(recheck).toBeDisabled();
  fireEvent.click(recheck);
  resolveList(list([]));
  expect(await screen.findByText(/최근 생성된 동일한 이벤트를 찾지 못했습니다/)).toBeVisible();
  expect(button("생성하기")).toBeDisabled();
  fireEvent.click(recheck);

  const candidate = await screen.findByRole("link", { name: "테스트 (FOUND/CODE)" });
  expect(candidate).toHaveAttribute("href", "/manage/FOUND%2FCODE");
  expect(screen.queryByRole("link", { name: /OLDER|OTHER/ })).toBeNull();
  expect(button("생성하기")).toBeDisabled();
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    type: recent.type,
    title: recent.title,
    description: recent.description,
    startAt: recent.startAt,
    endAt: recent.endAt,
  });
  expect(fetch.mock.calls.map(([url, options]) => [url, options.method ?? "GET"])).toEqual([
    ["/api/manage/contents", "POST"],
    ["/api/manage/contents", "GET"],
    ["/api/manage/contents", "GET"],
    ["/api/manage/contents", "GET"],
  ]);
  fireEvent.click(candidate);
  expect(await screen.findByRole("heading", { name: "FOUND/CODE" })).toBeVisible();
});

it("leaves a failed DRAW request available for retry without a recovery lookup", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Connection lost"));
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fill("콘텐츠 이름 (필수)", "테스트");
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("Connection lost");
  expect(button("생성하기")).toBeEnabled();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/manage/contents", expect.objectContaining({ method: "POST" }));
});

function fillBalance() {
  fireEvent.click(button("라이브 게임"));
  fill("콘텐츠 이름 (필수)", "  게임  ");
}

it("shares the content form across DRAW, MESSAGE, and VERSUS without showing wizard or invitation fields", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fill("콘텐츠 이름 (필수)", "같은 제목");
  fill("설명 (선택)", "기존 설명");
  const title = input("콘텐츠 이름 (필수)");
  fireEvent.click(button("라이브 게임"));

  expect(screen.getByRole("heading", { name: "콘텐츠 생성" })).toBeVisible();
  expect(button("라이브 게임")).toHaveAttribute("aria-pressed", "true");
  expect(input("콘텐츠 이름 (필수)")).toBe(title);
  expect(button("밸런스 게임")).toBeVisible();
  expect(button("이상형 월드컵")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "게임 구성" })).not.toBeInTheDocument();
  const basicInfoCard = screen.getByRole("heading", { name: "기본 정보" }).parentElement?.parentElement;
  expect(basicInfoCard).toContainElement(screen.getByText("질문과 선택지는 생성 후 관리 화면에서 설정할 수 있습니다."));
  expect(screen.queryByLabelText(/질문 내용|선택지 [AB]/)).toBeNull();
  fireEvent.click(button("이상형 월드컵"));
  expect(basicInfoCard).toContainElement(input("후보 1"));
  fireEvent.click(button("밸런스 게임"));
  expect(button("생성하기")).toBeVisible();
  expect(screen.queryByRole("button", { name: /이전|다음/ })).toBeNull();
  expect(screen.queryByLabelText(/초대 코드|닉네임|설명|시작일|종료일/)).toBeNull();
  expect(screen.queryByRole("button", { name: "질문 추가" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();

  fireEvent.click(button("메시지 뽑기"));
  expect(input("콘텐츠 이름 (필수)")).toBe(title);
  expect(input("참여 질문 (선택)")).toHaveValue("기존 설명");
  expect(screen.queryByLabelText("질문 내용")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["BALANCE", "WORLD_CUP"] as const)("validates and creates %s in the same form without invitation issuance", async (mode) => {
  const fetch = vi.fn().mockResolvedValue(created());
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fillBalance();
  if (mode === "BALANCE") {
    fill("콘텐츠 이름 (필수)", " ");
    submit();
    expect(input("콘텐츠 이름 (필수)")).toHaveAttribute("aria-invalid", "true");
    fill("콘텐츠 이름 (필수)", "  게임  ");
    expect(screen.queryByLabelText(/질문 내용|선택지 [AB]/)).toBeNull();
  } else {
    fireEvent.click(button("이상형 월드컵"));
    expect(screen.queryByLabelText("질문 내용")).toBeNull();
    fireEvent.click(button("후보 2 삭제"));
    submit();
    expect(screen.getByText("후보를 2명 이상 추가해 주세요.")).toBeVisible();
    fireEvent.click(button("후보 추가"));
    fill("후보 1", " 게임 ");
    fill("후보 2", " 영화 ");
  }
  expect(fetch).not.toHaveBeenCalled();
  submit();

  expect(await screen.findByRole("heading", { name: "NEW/CODE" })).toBeVisible();
  const detail = mode === "BALANCE"
    ? { mode }
    : { mode, candidates: ["게임", "영화"] };
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/manage/contents", expect.objectContaining({
    method: "POST",
    headers: expect.objectContaining({ Authorization: "Bearer fixture-session" }),
    body: JSON.stringify({ type: "VERSUS", title: "게임", detail }),
  }));
});

it("prevents duplicate VS creation while pending and keeps API field errors in the same form", async () => {
  let resolve: (response: Response) => void;
  const pending = new Promise<Response>((finish) => { resolve = finish; });
  const fetch = vi.fn().mockReturnValue(pending);
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fillBalance();
  fireEvent.click(button("이상형 월드컵"));
  fill("후보 1", " 게임 ");
  fill("후보 2", " 영화 ");
  submit();
  expect(input("후보 2")).toBeDisabled();
  fireEvent.submit(button("생성 중...").closest("form"));

  resolve(Response.json({
    success: false,
    message: "후보를 확인해 주세요.",
    fieldErrors: { "detail.candidates[1]": "후보를 확인해 주세요." },
  }, { status: 400 }));
  await waitFor(() => expect(button("생성하기")).toBeEnabled());
  expect(input("후보 2")).toHaveAttribute("aria-invalid", "true");
  expect(input("후보 2")).toHaveValue(" 영화 ");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rechecks the contents list after a lost VS response and keeps the POST locked", async () => {
  const recent = { code: "FOUND/CODE", title: "게임", type: "VERSUS", createdAt: new Date().toISOString() };
  const ok = (data: unknown) => Response.json({ success: true, data });
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError("Connection lost"))
    .mockResolvedValueOnce(ok([{ ...recent, code: "WRONG-TYPE", type: "MESSAGE" }]))
    .mockResolvedValueOnce(ok([recent]));
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  fillBalance();
  submit();

  expect(await screen.findByText(/같은 제목의 라이브 게임을 찾지 못했습니다/)).toBeVisible();
  expect(button("생성하기")).toBeDisabled();
  expect(input("콘텐츠 이름 (필수)")).toHaveValue("  게임  ");
  fireEvent.submit(button("생성하기").closest("form"));
  fireEvent.click(button("목록 다시 확인"));
  const candidate = await screen.findByRole("link", { name: "게임 (FOUND/CODE)" });
  expect(candidate).toHaveAttribute("href", "/manage/FOUND%2FCODE");
  fireEvent.click(candidate);
  expect(await screen.findByRole("heading", { name: "FOUND/CODE" })).toBeVisible();
  expect(fetch.mock.calls.map(([url, options]) => [url, options.method ?? "GET"])).toEqual([
    ["/api/manage/contents", "POST"], ["/api/manage/contents", "GET"], ["/api/manage/contents", "GET"],
  ]);
});
