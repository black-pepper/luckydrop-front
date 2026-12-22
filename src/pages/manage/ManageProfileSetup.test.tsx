import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "@/App";
import ProtectedRoute from "@/components/manage/ProtectedRoute";
import { currentUserKey } from "@/hooks/useManageProfile";
import { getManageDestination } from "@/lib/manageRedirect";
import ManageProfileSetup from "./ManageProfileSetup";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithOAuth: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabase: { auth }, isSupabaseConfigured: true }));
vi.mock("./ManageDashboard", () => ({ default: () => <h1>관리 홈</h1> }));
vi.mock("./ManageContent", () => ({ default: () => <h1>콘텐츠 관리</h1> }));

function sessionFor(userId: string) {
  return { user: { id: userId }, access_token: `token-${userId}` };
}

let session: ReturnType<typeof sessionFor> | null;
const listeners = new Set<(event: string, nextSession: typeof session) => void>();

function changeSession(next: typeof session, event = next ? "SIGNED_IN" : "SIGNED_OUT") {
  session = next;
  listeners.forEach((listener) => listener(event, session));
}

beforeEach(() => {
  session = sessionFor("one");
  auth.getSession.mockImplementation(async () => ({ data: { session }, error: null }));
  auth.onAuthStateChange.mockImplementation((listener) => {
    listeners.add(listener);
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
  });
  auth.signOut.mockImplementation(async () => {
    changeSession(null);
    return { error: null };
  });
  auth.signInWithOAuth.mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  sessionStorage.clear();
});

const profile = (name: string | null, profileCompleted: boolean) => ({
  name, profileCompleted, createdAt: "2026-12-12T00:00:00Z",
});
const success = (data: unknown) => Response.json({ success: true, data });
const failure = (status: number, errorCode: string, fieldErrors?: Record<string, string>) =>
  Response.json({ success: false, errorCode, fieldErrors }, { status });

const button = (name: string) => screen.getByRole("button", { name });
const nameInput = () => screen.getByRole("textbox", { name: "닉네임" });
const editName = (value: string) => fireEvent.change(nameInput(), { target: { value } });
const submitForm = () => fireEvent.submit(nameInput().closest("form")!);

function deferred<T>() {
  let resolve: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<App />);
}

it("preserves a protected URL through Google initiation, OAuth return, and an explicitly completed save", async () => {
  session = null;
  const get = deferred<Response>();
  const save = deferred<Response>();
  const fetch = vi.fn((_url: string, options: RequestInit) => options.method === "PUT" ? save.promise : get.promise);
  vi.stubGlobal("fetch", fetch);
  const destination = "/manage/CODE1234?view=results#history";
  const login = open(destination);
  fireEvent.click(await screen.findByRole("button", { name: "Google로 시작하기" }));
  expect(auth.signInWithOAuth).toHaveBeenCalledWith(expect.objectContaining({ provider: "google" }));
  expect(fetch).not.toHaveBeenCalled();
  login.unmount();

  session = sessionFor("one");
  open("/manage/login");
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("콘텐츠 관리")).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  await act(() => get.resolve(success(profile("기본 이름", false))));
  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("기본 이름");
  expect(window.location.pathname).toBe("/manage/profile-setup");

  fireEvent.compositionStart(nameInput());
  expect(fireEvent.keyDown(nameInput(), { key: "Enter", isComposing: true })).toBe(false);
  submitForm();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.compositionEnd(nameInput());
  fireEvent.click(button("닉네임 설정 완료"));
  submitForm();
  expect(button("저장 중")).toBeDisabled();
  expect(nameInput()).toBeDisabled();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch).toHaveBeenLastCalledWith("/user", expect.objectContaining({
    method: "PUT", body: JSON.stringify({ name: "기본 이름" }),
    headers: expect.objectContaining({ Authorization: "Bearer token-one" }),
  }));
  expect(window.location.pathname).toBe("/manage/profile-setup");
  await act(() => save.resolve(success(profile("기본 이름", true))));
  expect(await screen.findByRole("heading", { name: "콘텐츠 관리" })).toBeVisible();
  expect(location.pathname + location.search + location.hash).toBe(destination);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(["/manage/login", "/manage/profile-setup"])("routes a confirmed account at %s to the dashboard", async (path) => {
  const fetch = vi.fn().mockResolvedValue(success(profile("기존 이름", true)));
  vi.stubGlobal("fetch", fetch);
  open(path);
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  expect(location.pathname).toBe("/manage");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("distinguishes lookup errors and missing or invalid completion from a null name", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(failure(500, "INTERNAL_ERROR"))
    .mockResolvedValueOnce(success({ name: "다른 데이터" }))
    .mockResolvedValueOnce(success({ name: "다른 데이터", profileCompleted: "false" }))
    .mockResolvedValueOnce(success(profile(null, false)));
  vi.stubGlobal("fetch", fetch);
  open("/manage/settings?tab=profile#name");

  for (let attempt = 0; attempt < 3; attempt++) {
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(attempt + 1));
    expect(await screen.findByRole("alert")).toHaveTextContent("사용자 정보를 불러오지 못했습니다.");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText("계정 설정")).not.toBeInTheDocument();
    expect(location.pathname).toBe("/manage/settings");
    fireEvent.click(button("다시 시도"));
  }

  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("");
  expect(location.pathname).toBe("/manage/profile-setup");
  editName(" \t ");
  expect(button("닉네임 설정 완료")).toBeDisabled();
  submitForm();
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("preserves input on validation and server failures and retries confirmation without saving twice", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(success(profile(null, false)))
    .mockResolvedValueOnce(failure(400, "VALIDATION_FAILED", { name: "이름을 입력해 주세요." }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(success({ name: "고친 이름" }))
    .mockResolvedValueOnce(failure(500, "INTERNAL_ERROR"))
    .mockResolvedValueOnce(success(profile("고친 이름", false)))
    .mockResolvedValueOnce(success(profile("고친 이름", true)));
  vi.stubGlobal("fetch", fetch);
  open("/manage/history");
  await screen.findByRole("textbox", { name: "닉네임" });
  editName("  새 이름  ");
  fireEvent.click(button("닉네임 설정 완료"));
  expect(await screen.findByRole("alert")).toHaveTextContent("닉네임을 입력해 주세요.");
  expect(nameInput()).toHaveAccessibleDescription(/닉네임을 입력해 주세요/);
  expect(nameInput()).toHaveAttribute("aria-invalid", "true");

  editName("  고친 이름  ");
  fireEvent.click(button("닉네임 설정 완료"));
  expect(await screen.findByRole("alert")).toHaveTextContent("닉네임을 저장하지 못했습니다.");
  expect(nameInput()).toHaveValue("  고친 이름  ");
  fireEvent.click(button("닉네임 설정 완료"));
  for (let attempt = 0; attempt < 2; attempt++) {
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(attempt + 5));
    expect(await screen.findByRole("alert")).toHaveTextContent("설정 상태를 확인하지 못했습니다.");
    expect(nameInput()).toBeDisabled();
    expect(location.pathname).toBe("/manage/profile-setup");
    fireEvent.click(button("다시 시도"));
  }
  await waitFor(() => expect(location.pathname).toBe("/manage/history"));
  expect(fetch.mock.calls.filter(([, options]) => options.method === "PUT").map(([, options]) => options.body))
    .toEqual(["새 이름", "고친 이름", "고친 이름"].map((name) => JSON.stringify({ name })));
});

it("clears the draft and refetches after logout, incomplete relogin, and a simulated refresh after save", async () => {
  let stored = profile("기본 이름", false);
  const fetch = vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === "PUT") stored = profile(JSON.parse(options.body as string).name, true);
    return success(stored);
  });
  vi.stubGlobal("fetch", fetch);
  const view = open("/manage");
  await screen.findByRole("textbox", { name: "닉네임" });
  editName("저장하지 않은 편집");
  auth.signOut.mockResolvedValueOnce({ error: new Error("offline") });
  fireEvent.click(button("로그아웃"));
  expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다.");
  expect(nameInput()).toHaveValue("저장하지 않은 편집");
  fireEvent.click(button("로그아웃"));
  expect(await screen.findByRole("button", { name: "Google로 시작하기" })).toBeVisible();

  act(() => changeSession(sessionFor("one")));
  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("기본 이름");
  editName("저장된 이름");
  fireEvent.click(button("닉네임 설정 완료"));
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  act(() => changeSession(null));
  await screen.findByRole("button", { name: "Google로 시작하기" });
  act(() => changeSession(sessionFor("one")));
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  view.unmount();

  open("/manage/profile-setup");
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  expect(fetch.mock.calls.filter(([, options]) => options.method !== "PUT")).toHaveLength(4);
});

it("uses the existing TOKEN_EXPIRED sign-out before any protected content appears", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(failure(401, "TOKEN_EXPIRED")));
  open("/manage/settings");
  expect(await screen.findByRole("button", { name: "Google로 시작하기" })).toBeVisible();
  expect(location.pathname).toBe("/manage/login");
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("계정 설정")).not.toBeInTheDocument();
});

it("shares the confirmed profile with account settings and stores the updated name", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(success(profile("기존 이름", true)))
    .mockResolvedValueOnce(success(profile("수정한 이름", true)));
  vi.stubGlobal("fetch", fetch);
  open("/manage/settings");
  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("기존 이름");
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("textbox", { name: "닉네임" }), { target: { value: "수정한 이름" } });
  fireEvent.click(button("변경"));
  expect(await screen.findByText("닉네임이 변경되었습니다.")).toBeVisible();
  expect(button("변경")).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "닉네임" })).toHaveValue("수정한 이름");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("clears former accounts, cancels stale reads and writes, and preserves same-account edits", async () => {
  const client = new QueryClient();
  const formerGet = deferred<Response>();
  const formerPut = deferred<Response>();
  const staleGet = deferred<Response>();
  const fetch = vi.fn()
    .mockImplementationOnce(() => formerGet.promise)
    .mockResolvedValueOnce(success(profile("두 번째 이름", false)))
    .mockResolvedValueOnce(success(profile("다시 읽은 이름", false)))
    .mockImplementationOnce(() => formerPut.promise)
    .mockResolvedValueOnce(success(profile("세 번째 이름", false)))
    .mockImplementationOnce(() => staleGet.promise)
    .mockResolvedValueOnce(success(profile("완료된 이름", true)));
  vi.stubGlobal("fetch", fetch);
  window.history.replaceState(null, "", "/manage");
  render(
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/manage/profile-setup" element={<ManageProfileSetup />} />
            <Route path="/manage" element={<h1>관리 홈</h1>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  act(() => changeSession(sessionFor("two")));
  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("두 번째 이름");
  await act(() => formerGet.resolve(success(profile("첫 번째 이름", true))));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(client.getQueryState(currentUserKey("one"))).toBeUndefined();

  editName("편집 중");
  await act(async () => { await client.refetchQueries({ queryKey: currentUserKey("two") }); });
  expect(nameInput()).toHaveValue("편집 중");
  fireEvent.click(button("닉네임 설정 완료"));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  act(() => changeSession(sessionFor("three")));
  expect(await screen.findByRole("textbox", { name: "닉네임" })).toHaveValue("세 번째 이름");
  await act(() => formerPut.resolve(success(profile("편집 중", true))));
  expect(fetch.mock.calls[3][1].signal.aborted).toBe(true);
  expect(client.getQueryState(currentUserKey("two"))).toBeUndefined();

  void client.refetchQueries({ queryKey: currentUserKey("three") });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
  editName("완료된 이름");
  fireEvent.click(button("닉네임 설정 완료"));
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  await act(() => staleGet.resolve(success(profile("예전 이름", false))));
  expect(fetch.mock.calls[5][1].signal.aborted).toBe(true);
  expect(client.getQueryData(currentUserKey("three"))).toEqual(profile("완료된 이름", true));
  expect(screen.getByRole("heading", { name: "관리 홈" })).toBeVisible();
});

it.each([
  "https://elsewhere.test/manage",
  "//elsewhere.test/manage",
  "/manage/../draw/demo",
  "/manage/%6cogin?back=/manage",
  "/MANAGE/profile-setup/",
  "/manage/inquiries/one/more",
])("rejects unsafe or non-management return destination %s", (destination) => {
  expect(getManageDestination(destination)).toBeUndefined();
});
