import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CreateContent from "./CreateContent";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "fixture-session" } } }) } },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Detail() {
  return <h1>{useParams().contentCode}</h1>;
}

function showCreateContent() {
  render(
    <MemoryRouter initialEntries={["/manage/create"]}>
      <Routes>
        <Route path="/manage/create" element={<CreateContent />} />
        <Route path="/manage/:contentCode" element={<Detail />} />
      </Routes>
    </MemoryRouter>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const input = (name: string) => screen.getByLabelText(name);
const fill = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const submit = () => fireEvent.click(button("생성하기"));
const created = () => Response.json({ success: true, data: { code: "NEW/CODE" } });

it("keeps the shared form values when the type changes and requires a message question", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  showCreateContent();
  expect(button("뽑기")).toHaveAttribute("aria-pressed", "true");
  expect(button("퀴즈")).toBeDisabled();

  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("콘텐츠 이름을 입력해주세요.");
  fill("콘텐츠 이름 (필수)", "테스트");
  fill("설명 (선택)", "  ");
  fill("시작일 (선택)", "2027-01-01T08:00");
  fill("종료일 (선택)", "2027-01-02T08:00");
  fireEvent.click(button("메시지 뽑기"));
  expect(input("콘텐츠 이름 (필수)")).toHaveValue("테스트");
  expect(input("참여 질문 (필수)")).toHaveValue("  ");
  expect(input("시작일 (선택)")).toHaveValue("2027-01-01T08:00");
  expect(input("종료일 (선택)")).toHaveValue("2027-01-02T08:00");
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("참여 질문을 입력해주세요.");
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
  expect(screen.getByRole("alert")).toHaveTextContent("시작일보다 늦은 종료일을 입력해주세요.");
  expect(fetch).not.toHaveBeenCalled();
});

const localDate = "2027-01-02T08:00";
const isoDate = new Date(localDate).toISOString();

it.each([
  ["DRAW", "", "", {}],
  ["DRAW", localDate, "", { startAt: isoDate }],
  ["DRAW", "", localDate, { endAt: isoDate }],
  ["MESSAGEBOX", "", "", { startAt: null, endAt: null }],
  ["MESSAGEBOX", localDate, "", { startAt: isoDate, endAt: null }],
  ["MESSAGEBOX", "", localDate, { startAt: null, endAt: isoDate }],
] as const)("%s with start %s and end %s posts once and opens the returned content code", async (type, start, end, dates) => {
  const fetch = vi.fn().mockResolvedValue(created());
  vi.stubGlobal("fetch", fetch);
  showCreateContent();

  const isMessage = type === "MESSAGEBOX";
  if (isMessage) fireEvent.click(button("메시지 뽑기"));
  fill("콘텐츠 이름 (필수)", "  테스트  ");
  if (isMessage) fill("참여 질문 (필수)", "  오늘 어땠나요?  ");
  fill("시작일 (선택)", start);
  fill("종료일 (선택)", end);
  submit();

  expect(await screen.findByRole("heading", { name: "NEW/CODE" })).toBeVisible();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/manage/contents", expect.objectContaining({
    method: "POST",
    headers: expect.objectContaining({ Authorization: "Bearer fixture-session" }),
    body: JSON.stringify({ type, title: "테스트", description: isMessage ? "오늘 어땠나요?" : "", ...dates }),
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
  fill("참여 질문 (필수)", "오늘 어땠나요?");
  fill("시작일 (선택)", localDate);
  submit();

  const pending = button("생성 중...");
  expect(pending).toBeDisabled();
  expect(button("뽑기")).toBeDisabled();
  expect(input("콘텐츠 이름 (필수)")).toBeDisabled();
  expect(input("참여 질문 (필수)")).toBeDisabled();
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
  expect(input("참여 질문 (필수)")).toHaveValue("오늘 어땠나요?");
  expect(input("시작일 (선택)")).toHaveValue(localDate);
});
