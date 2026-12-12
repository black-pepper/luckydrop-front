import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "@/App";
import ProtectedRoute from "@/components/manage/ProtectedRoute";
import ManageProfileSetup from "./ManageProfileSetup";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabase: { auth }, isSupabaseConfigured: false }));
vi.mock("./ManageDashboard", () => ({ default: () => <h1>관리 홈</h1> }));
vi.mock("./ManageContent", () => ({ default: () => <h1>콘텐츠 관리</h1> }));

let notifySignOut: () => void;

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "account-one" } } } });
  auth.onAuthStateChange.mockImplementation((onChange) => {
    notifySignOut = () => onChange("SIGNED_OUT", null);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});

type Model = NonNullable<ComponentProps<typeof ManageProfileSetup>["model"]>;
type ReadyModel = Extract<Model, { status: "ready" }>;

function ready(overrides: Partial<ReadyModel> = {}): ReadyModel {
  return {
    status: "ready",
    accountId: "account-one",
    initialName: "기본 이름",
    saveName: vi.fn().mockResolvedValue(undefined),
    confirmCompletion: vi.fn().mockResolvedValue(true),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function fixtureRoute(model: Model) {
  return (
    <MemoryRouter initialEntries={["/manage/profile-setup"]}>
      <Routes>
        <Route
          path="/manage/profile-setup"
          element={<ProtectedRoute><ManageProfileSetup model={model} /></ProtectedRoute>}
        />
        <Route path="/manage/login" element={<h1>관리 로그인</h1>} />
        <Route path="/manage" element={<h1>관리 홈</h1>} />
        <Route path="/manage/:contentCode" element={<h1>콘텐츠 관리</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const nameInput = () => screen.getByRole("textbox", { name: "이름" });
const editName = (value: string) => fireEvent.change(nameInput(), { target: { value } });
const submitForm = () => fireEvent.submit(nameInput().closest("form")!);

function deferred<T>() {
  let resolve: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

it("uses the reserved production address without loading a user profile or treating it as a content code", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  window.history.replaceState(null, "", "/manage/profile-setup");
  try {
    render(<App />);
    expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
    expect(window.location.pathname).toBe("/manage");
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it("keeps a direct unauthenticated visit in the existing login flow", async () => {
  auth.getSession.mockResolvedValue({ data: { session: null } });
  window.history.replaceState(null, "", "/manage/profile-setup");
  render(<App />);
  expect(await screen.findByRole("button", { name: "Google로 시작하기" })).toBeVisible();
  expect(window.location.pathname).toBe("/manage/login");
});

it("shows static loading and retrieval failure, then lets the user retry into the form", async () => {
  const logout = vi.fn();
  const retry = vi.fn(() => view.rerender(fixtureRoute(ready())));
  const view = render(fixtureRoute({ status: "loading", logout }));

  expect(await screen.findByText("불러오는 중")).toHaveAttribute("role", "status");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

  view.rerender(fixtureRoute({ status: "error", retry, logout }));
  expect(screen.getByRole("alert")).toHaveTextContent("사용자 정보를 불러오지 못했어요.");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(button("로그아웃")).toBeEnabled();
  fireEvent.click(button("다시 시도"));
  expect(nameInput()).toHaveValue("기본 이름");
});

it("retains edits when the same account refetches and resets the input for a different account", async () => {
  const model = ready();
  const view = render(fixtureRoute(model));
  expect(await screen.findByRole("textbox", { name: "이름" })).toHaveValue("기본 이름");
  editName("편집 중");

  view.rerender(fixtureRoute({ ...model, initialName: "다시 받은 이름" }));
  expect(nameInput()).toHaveValue("편집 중");

  view.rerender(fixtureRoute({ ...model, accountId: "account-two", initialName: null }));
  expect(nameInput()).toHaveValue("");
  expect(nameInput()).toHaveAttribute("placeholder", "이름을 입력해 주세요");
  expect(button("시작하기")).toBeDisabled();
  editName(" \t ");
  submitForm();
  expect(button("시작하기")).toBeDisabled();
  expect(model.saveName).not.toHaveBeenCalled();
});

it("saves an unchanged seed once, and navigates only after confirmation", async () => {
  const getResponse = {
    success: true,
    data: { name: "기본 이름", profileCompleted: false, createdAt: "2026-12-12T00:00:00Z" },
  };
  const save = deferred<typeof getResponse>();
  const confirmation = deferred<void>();
  let putResponse: typeof getResponse | undefined;
  const saveName = vi.fn(async () => { putResponse = await save.promise; });
  const confirmCompletion = vi.fn(async () => {
    await confirmation.promise;
    return putResponse?.data.profileCompleted === true;
  });
  render(fixtureRoute(ready({ initialName: getResponse.data.name, saveName, confirmCompletion })));
  const field = await screen.findByRole("textbox", { name: "이름" });

  fireEvent.click(button("시작하기"));
  submitForm();
  expect(saveName).toHaveBeenCalledExactlyOnceWith("기본 이름");
  expect(field).toBeDisabled();
  expect(button("저장 중")).toBeDisabled();

  await act(() => save.resolve({
    ...getResponse,
    data: { ...getResponse.data, profileCompleted: true },
  }));
  expect(button("설정 상태 확인 중")).toBeDisabled();
  expect(screen.queryByRole("heading", { name: "관리 홈" })).not.toBeInTheDocument();

  await act(() => confirmation.resolve());
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
});

it("blocks IME submission, announces name validation, and preserves edits through a save retry", async () => {
  const saveName = vi.fn()
    .mockResolvedValueOnce({ nameError: "이름을 입력해 주세요." })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(undefined);
  render(fixtureRoute(ready({ initialName: null, saveName })));
  const field = await screen.findByRole("textbox", { name: "이름" });
  fireEvent.compositionStart(field);
  editName("  새 이름  ");
  expect(fireEvent.keyDown(field, { key: "Enter", isComposing: true })).toBe(false);
  submitForm();
  expect(saveName).not.toHaveBeenCalled();
  fireEvent.compositionEnd(field);

  fireEvent.click(button("시작하기"));
  expect(await screen.findByRole("alert")).toHaveTextContent("이름을 입력해 주세요.");
  expect(field).toHaveAccessibleDescription(/이름을 입력해 주세요/);
  expect(field).toHaveAttribute("aria-invalid", "true");

  editName("  고친 이름  ");
  expect(field).toHaveAttribute("aria-invalid", "false");
  fireEvent.click(button("시작하기"));
  expect(await screen.findByRole("alert")).toHaveTextContent("이름을 저장하지 못했어요. 다시 시도해 주세요.");
  expect(field).toHaveValue("  고친 이름  ");
  fireEvent.click(button("시작하기"));
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  expect(saveName.mock.calls).toEqual([["새 이름"], ["고친 이름"], ["고친 이름"]]);
});

it("retries only confirmation when a successful save cannot be verified", async () => {
  const model = ready({
    confirmCompletion: vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true),
  });
  render(fixtureRoute(model));
  fireEvent.click(await screen.findByRole("button", { name: "시작하기" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("설정 상태를 확인하지 못했어요.");
  expect(nameInput()).toBeDisabled();
  fireEvent.click(button("다시 시도"));
  expect(await screen.findByRole("alert")).toHaveTextContent("설정 상태를 확인하지 못했어요.");
  fireEvent.click(button("다시 시도"));
  expect(await screen.findByRole("heading", { name: "관리 홈" })).toBeVisible();
  expect(model.saveName).toHaveBeenCalledTimes(1);
  expect(model.confirmCompletion).toHaveBeenCalledTimes(3);
});

it("keeps the form after sign-out failure and returns to login when sign-out succeeds", async () => {
  const logout = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockImplementationOnce(async () => notifySignOut());
  render(fixtureRoute(ready({ logout })));
  await screen.findByRole("textbox", { name: "이름" });
  editName("임시 입력");
  fireEvent.click(button("로그아웃"));
  expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했어요.");
  expect(nameInput()).toHaveValue("임시 입력");

  fireEvent.click(button("로그아웃"));
  expect(await screen.findByRole("heading", { name: "관리 로그인" })).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
