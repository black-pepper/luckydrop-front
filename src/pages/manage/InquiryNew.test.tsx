import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import InquiryNew from "./InquiryNew";
import InquiriesList from "./InquiriesList";
import InquiryDetail from "./InquiryDetail";

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { auth } }));
vi.mock("@/components/manage/ManageLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/hooks/use-toast", () => ({ toast: notify }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.getSession.mockReset();
  notify.mockReset();
});

function show(controller = new AbortController()) {
  const account = { userId: "user-a", signal: controller.signal };
  return render(
    <MemoryRouter initialEntries={["/manage/inquiries/new"]}>
      <Routes>
        <Route element={<Outlet context={{ account }} />}>
          <Route path="/manage/inquiries/new" element={<InquiryNew />} />
          <Route path="/manage/inquiries" element={<InquiriesList />} />
          <Route path="/manage/inquiries/:id" element={<InquiryDetail />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function fill() {
  fireEvent.change(screen.getByLabelText(/제목/), { target: { value: " 제목 " } });
  fireEvent.change(screen.getByLabelText(/내용/), { target: { value: " 내용 " } });
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: "등록하기" }));
const session = () => auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-a" }, access_token: "fixture" } }, error: null });

it("blocks blank values and absent session without a request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  show();

  submit();
  expect(screen.getByText("제목을 입력해 주세요.")).toBeInTheDocument();
  fill();
  submit();

  expect(await screen.findByRole("alert")).toHaveTextContent("로그인 세션");
  expect(fetch).not.toHaveBeenCalled();
});

it("sends one authenticated trimmed request despite repeated submits and shows list", async () => {
  session();
  let resolve!: (value: Response) => void;
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise<Response>((r) => { resolve = r; }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [] }));
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();
  fireEvent.submit(screen.getByLabelText(/제목/).closest("form")!);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

  expect(fetch.mock.calls[0][0]).toBe("/inquiries");
  expect(fetch.mock.calls[0][1]).toMatchObject({
    method: "POST",
    headers: { Authorization: "Bearer fixture" },
    body: JSON.stringify({ type: "GENERAL", title: "제목", content: "내용" }),
  });
  resolve(Response.json({ success: true, data: null }));
  expect(await screen.findByText("아직 작성한 문의가 없습니다.")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(["rejected", "lost"])("keeps input on %s without navigating or retrying", async (kind) => {
  session();
  const fetch = vi.fn().mockImplementation(() => kind === "lost"
    ? Promise.reject(new TypeError("network"))
    : Promise.resolve(Response.json({ success: false, message: "요청이 거절되었습니다." }, { status: 400 })));
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();
  const alert = await screen.findByRole("alert");

  expect(alert).toHaveTextContent(kind === "lost" ? "문의 등록 여부를 확인하지 못했습니다." : "요청이 거절되었습니다.");
  expect(screen.getByLabelText(/제목/)).toHaveValue(" 제목 ");
  expect(screen.getByLabelText(/내용/)).toHaveValue(" 내용 ");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "등록하기" })).toBeEnabled();
});

it("opens the created inquiry from the refreshed list", async () => {
  session();
  const item = { id: 17, type: "GENERAL", title: "제목", content: "내용", status: "PENDING", createdAt: "2026-12-20T10:00:00", answer: null, answeredAt: null };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: null }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [item] }))
    .mockResolvedValueOnce(Response.json({ success: true, data: item }));
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();
  fireEvent.click(await screen.findByRole("link", { name: /제목/ }));

  expect(await screen.findByText("내용")).toBeInTheDocument();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/inquiries", "/user/inquiries", "/user/inquiries/17"]);
});

it("shows only the list error when loading the list after successful registration fails", async () => {
  session();
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: null }))
    .mockResolvedValueOnce(Response.json({ success: false, message: "목록 조회 실패" }, { status: 500 }));
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();

  expect(await screen.findByText("목록 조회 실패")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("disables fields, cancel and navigation while pending and restores them on failure", async () => {
  session();
  let resolve!: (value: Response) => void;
  const fetch = vi.fn().mockImplementation(() => new Promise<Response>((r) => { resolve = r; }));
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const back = screen.getByText("내 문의로");
  expect(back).toHaveAttribute("aria-disabled", "true");
  expect(back.closest("a")).toBeNull();
  fireEvent.click(back);
  fireEvent.keyDown(back, { key: "Enter" });
  expect(screen.getByLabelText("문의 유형")).toBeDisabled();
  expect(screen.getByLabelText(/제목/)).toBeDisabled();
  expect(screen.getByLabelText(/내용/)).toBeDisabled();
  expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "등록 중" })).toBeDisabled();
  expect(screen.getByRole("heading", { name: "문의 작성" })).toBeInTheDocument();

  resolve(Response.json({ success: false, message: "거절" }, { status: 400 }));
  expect(await screen.findByRole("alert")).toHaveTextContent("거절");
  expect(screen.getByLabelText("문의 유형")).toBeEnabled();
  expect(screen.getByLabelText(/제목/)).toBeEnabled();
  expect(screen.getByLabelText(/내용/)).toBeEnabled();
  expect(screen.getByRole("button", { name: "취소" })).toBeEnabled();
  expect(screen.getByRole("link", { name: "내 문의로" })).toBeInTheDocument();
});

it.each([
  ["session lookup fails", () => auth.getSession.mockRejectedValue(new Error("offline"))],
  ["session lookup returns an error", () => auth.getSession.mockResolvedValue({ data: { session: null }, error: new Error("offline") })],
  ["access token is absent", () => auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-a" } } }, error: null })],
  ["session belongs to another account", () => auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-b" }, access_token: "fixture" } }, error: null })],
])("does not post when %s", async (_label, setup) => {
  setup();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  show();
  fill();

  submit();

  expect(await screen.findByRole("alert")).toHaveTextContent("로그인 세션");
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/제목/)).toHaveValue(" 제목 ");
});

it("ignores a late success after the account signal aborts", async () => {
  session();
  const controller = new AbortController();
  let resolve!: (value: Response) => void;
  const fetch = vi.fn().mockImplementation(() => new Promise<Response>((r) => { resolve = r; }));
  vi.stubGlobal("fetch", fetch);
  show(controller);
  fill();

  submit();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch.mock.calls[0][1].signal).toBe(controller.signal);
  controller.abort();
  await act(async () => { resolve(Response.json({ success: true, data: null })); });

  expect(notify).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "문의 작성" })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("discards the previous account draft after the protected route changes accounts", async () => {
  session();
  const first = new AbortController();
  const second = new AbortController();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const route = (userId: string, signal: AbortSignal) => (
    <MemoryRouter initialEntries={["/manage/inquiries/new"]}>
      <Routes>
        <Route element={<Outlet key={userId} context={{ account: { userId, signal } }} />}>
          <Route path="/manage/inquiries/new" element={<InquiryNew />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  const view = render(route("user-a", first.signal));
  fill();

  first.abort();
  view.rerender(route("user-b", second.signal));

  expect(screen.getByLabelText(/제목/)).toHaveValue("");
  expect(screen.getByLabelText(/내용/)).toHaveValue("");
  submit();
  expect(fetch).not.toHaveBeenCalled();
});
