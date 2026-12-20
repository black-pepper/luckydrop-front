import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import InquiryNew from "./InquiryNew";
import InquiriesList from "./InquiriesList";
import InquiryDetail from "./InquiryDetail";

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth } }));
vi.mock("@/components/manage/ManageLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); auth.getSession.mockReset(); });
const show = () => render(<MemoryRouter initialEntries={["/manage/inquiries/new"]}><Routes><Route path="/manage/inquiries/new" element={<InquiryNew />} /><Route path="/manage/inquiries" element={<InquiriesList />} /><Route path="/manage/inquiries/:id" element={<InquiryDetail />} /></Routes></MemoryRouter>);
const fill = () => { fireEvent.change(screen.getByLabelText(/제목/), { target: { value: " 제목 " } }); fireEvent.change(screen.getByLabelText(/내용/), { target: { value: " 내용 " } }); };
const submit = () => fireEvent.click(screen.getByRole("button", { name: "등록하기" }));
const session = () => auth.getSession.mockResolvedValue({ data: { session: { access_token: "fixture" } }, error: null });

it("blocks blank values and absent session without a request", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); auth.getSession.mockResolvedValue({ data: { session: null }, error: null }); show(); submit();
  expect(screen.getByText("제목을 입력해 주세요.")).toBeInTheDocument(); fill(); submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("로그인 세션"); expect(fetch).not.toHaveBeenCalled();
});

it("sends one authenticated trimmed request despite repeated submits and shows list", async () => {
  session(); let resolve!: (value: Response) => void;
  const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>((r) => { resolve = r; })).mockResolvedValueOnce(Response.json({ success: true, data: [] }));
  vi.stubGlobal("fetch", fetch); show(); fill(); submit(); fireEvent.submit(screen.getByLabelText(/제목/).closest("form")!);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch.mock.calls[0][0]).toBe("/inquiries"); expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST", headers: { Authorization: "Bearer fixture" }, body: JSON.stringify({ type: "GENERAL", title: "제목", content: "내용" }) });
  resolve(Response.json({ success: true, data: null })); expect(await screen.findByText("아직 작성한 문의가 없습니다.")).toBeInTheDocument(); expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(["rejected", "lost"])("keeps input on %s without navigating or retrying", async (kind) => {
  session(); const fetch = vi.fn().mockImplementation(() => kind === "lost" ? Promise.reject(new TypeError("network")) : Promise.resolve(Response.json({ success: false, message: "요청이 거절되었습니다." }, { status: 400 })));
  vi.stubGlobal("fetch", fetch); show(); fill(); submit(); const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(kind === "lost" ? "문의 등록 여부를 확인하지 못했습니다." : "요청이 거절되었습니다."); expect(screen.getByLabelText(/제목/)).toHaveValue(" 제목 "); expect(screen.getByLabelText(/내용/)).toHaveValue(" 내용 "); expect(fetch).toHaveBeenCalledTimes(1); expect(screen.getByRole("button", { name: "등록하기" })).toBeEnabled();
});

it("opens the created inquiry from the refreshed list", async () => {
  session();
  const item = { id: 17, type: "GENERAL", title: "제목", content: "내용", status: "WAITING", createdAt: "2026-12-20T10:00:00", answer: null, answeredAt: null };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ success: true, data: null })).mockResolvedValueOnce(Response.json({ success: true, data: [item] })).mockResolvedValueOnce(Response.json({ success: true, data: item }));
  vi.stubGlobal("fetch", fetch); show(); fill(); submit(); fireEvent.click(await screen.findByRole("link", { name: /제목/ }));
  expect(await screen.findByText("내용")).toBeInTheDocument(); expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/inquiries", "/user/inquiries", "/user/inquiries/17"]);
});

it("shows only the list error when loading the list after successful registration fails", async () => {
  session(); const fetch = vi.fn().mockResolvedValueOnce(Response.json({ success: true, data: null })).mockResolvedValueOnce(Response.json({ success: false, message: "목록 조회 실패" }, { status: 500 }));
  vi.stubGlobal("fetch", fetch); show(); fill(); submit(); expect(await screen.findByText("목록 조회 실패")).toBeInTheDocument(); expect(fetch).toHaveBeenCalledTimes(2);
});
