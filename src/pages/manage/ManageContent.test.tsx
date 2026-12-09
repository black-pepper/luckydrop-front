import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { ContentType } from "@/lib/contentTypeConstants";
import ManageContent from "./ManageContent";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "test-jwt" } } }) } },
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const root = "/api/manage/contents/A%2FB";
const codes = root + "/invitation-codes";
const createdAt = "2026-12-09T00:00:00Z";
const elapsed = "2020-01-02T15:45:27.123+09:00";
const future = "2099-01-02T10:30";
const success = (data: unknown) => Response.json({ success: true, data });
const invalid = (fieldErrors: Record<string, string>) =>
  Response.json({ success: false, message: "입력을 확인해 주세요.", errorCode: "VALIDATION_FAILED", fieldErrors }, { status: 400 });

type Handler = (url: string, init: RequestInit, body: Record<string, unknown>) => Response | undefined;

async function open(type: ContentType, handle: Handler) {
  const content = { code: "A/B", type, title: "테스트 행사", description: null, startAt: null, endAt: elapsed, createdAt };
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? "{}"));
    const response = handle(url, init, body);
    if (response) return response;
    if (url === root && !init.method) return success(content);
    if (url === root + "/draw/rewards") return success([]);
    if (url.startsWith(root + "/draw/results?")) return success({ content: [], totalPages: 0 });
    if (url === codes && !init.method) return success([]);
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetch);
  render(<MemoryRouter initialEntries={["/manage/A%2FB"]}>
    <Routes>
      <Route path="/manage/:contentCode" element={<ManageContent />} />
      <Route path="/manage" element={<h1>콘텐츠 목록</h1>} />
    </Routes>
  </MemoryRouter>);
  await screen.findByRole("heading", { name: "테스트 행사" });
  return fetch;
}

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const nameField = (type: ContentType) => type === "DRAW" ? "참여자 이름" : "이름 (필수)";
function openCodes() {
  fireEvent.mouseDown(screen.getByRole("tab", { name: "코드" }), { button: 0 });
  return waitFor(() => expect(button("추가")).toBeEnabled());
}

it.each(["DRAW", "MESSAGE"] as const)("edits and deletes %s through the existing manage route", async (type) => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const saved: Record<string, unknown>[] = [];
  const fetch = await open(type, (url, init, body) => {
    if (url !== root) return;
    if (init.method === "PUT") {
      saved.push(body);
      if (saved.length === 1) return invalid({ description: "설명을 확인해 주세요." });
      return success({ ...body, type, code: "A/B", createdAt });
    }
    if (init.method === "DELETE") return success({ code: "A/B", deleted: true });
  });

  click("수정");
  change(screen.getByLabelText("콘텐츠 이름"), "  ");
  click("저장");
  expect(screen.getByLabelText("콘텐츠 이름")).toHaveAttribute("aria-invalid", "true");
  change(screen.getByLabelText("콘텐츠 이름"), "바뀐 행사");
  change(screen.getByLabelText("시작일"), future);
  change(screen.getByLabelText("종료일"), future);
  click("저장");
  expect(screen.getByLabelText("종료일")).toHaveAttribute("aria-invalid", "true");
  expect(saved).toHaveLength(0);
  change(screen.getByLabelText("종료일"), "");
  click("저장");
  expect(await screen.findByText("설명을 확인해 주세요.", { selector: "[role=alert]", exact: true })).toBeVisible();
  expect(screen.getByLabelText("설명")).toHaveAttribute("aria-invalid", "true");
  expect(saved).toEqual([{ title: "바뀐 행사", description: null, startAt: new Date(future).toISOString(), endAt: null }]);
  change(screen.getByLabelText("설명"), "설명 추가");
  click("저장");
  expect(await screen.findByRole("heading", { name: "바뀐 행사" })).toBeVisible();
  click("콘텐츠 삭제");
  expect(await screen.findByRole("heading", { name: "콘텐츠 목록" })).toBeVisible();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(root, expect.objectContaining({
    method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer test-jwt" }),
  }));
});

it.each(["DRAW", "MESSAGE"] as const)("creates single and batch %s invitations with per-row validation", async (type) => {
  const sent: Record<string, unknown>[] = [];
  let index = 0;
  const rows: Record<string, unknown>[] = [];
  const invite = (body: Record<string, unknown>) => ({ ...body, id: ++index, active: true, usedDrawCount: 0,
    allowedDrawCount: body.allowedDrawCount ?? 1, remainingCount: body.allowedDrawCount ?? 1 });
  await open(type, (url, init, body) => {
    if (url === codes && !init.method) return success(rows);
    if (url === codes && init.method === "POST") {
      sent.push(body);
      const row = invite(body);
      rows.push(row);
      return success(row);
    }
    if (url === codes + "/batch" && init.method === "POST") {
      sent.push(body);
      if (sent.length === 2) return invalid({ "invitationCodes[1].name": "두 번째 이름을 확인해 주세요." });
      const added = (body.invitationCodes as Record<string, unknown>[]).map(invite);
      rows.push(...added);
      return success(added);
    }
  });
  await openCodes();
  click("추가");
  change(screen.getByLabelText("코드", { selector: "input" }), "MiX-01");
  change(screen.getByLabelText(nameField(type)), "  ");
  if (type === "DRAW") change(screen.getByLabelText("허용 횟수"), "0");
  click("저장");
  expect(screen.getByLabelText(nameField(type))).toHaveAttribute("aria-invalid", "true");
  expect(sent).toHaveLength(0);
  change(screen.getByLabelText(nameField(type)), "첫 번째");
  change(screen.getByLabelText("만료일 (선택)"), "2020-02-01T10:30");
  click("저장");
  expect(screen.getByLabelText("만료일 (선택)")).toHaveAttribute("aria-invalid", "true");
  change(screen.getByLabelText("만료일 (선택)"), future);
  click("저장");
  const count = type === "DRAW" ? { allowedDrawCount: 0 } : {};
  expect(await screen.findByRole("cell", { name: "첫 번째" })).toBeVisible();
  expect(sent[0]).toEqual({ code: type === "DRAW" ? "MiX-01" : "MIX-01",
    name: "첫 번째", expiresAt: new Date(future).toISOString(), ...count });

  await waitFor(() => expect(button("일괄 추가")).toBeEnabled());
  click("일괄 추가");
  const names = screen.getAllByLabelText(nameField(type));
  const inputs = screen.getAllByLabelText("코드", { selector: "input" });
  change(inputs[0], "Batch-a");
  change(inputs[1], "Batch-b");
  change(names[0], "일괄 첫 번째");
  if (type === "DRAW") screen.getAllByLabelText("허용 횟수").forEach((field) => change(field, "0"));
  click("저장");
  expect(names[1]).toHaveAttribute("aria-invalid", "true");
  expect(sent).toHaveLength(1);
  change(names[1], "일괄 두 번째");
  click("저장");
  await waitFor(() => expect(names[1]).toHaveAttribute("aria-invalid", "true"));
  expect(names[0]).toHaveAttribute("aria-invalid", "false");
  expect(screen.getByText("두 번째 이름을 확인해 주세요.")).toBeVisible();
  change(names[1], "일괄 두 번째 수정");
  click("저장");
  expect(await screen.findByRole("cell", { name: "일괄 두 번째 수정" })).toBeVisible();
  expect(sent[2]).toEqual({ invitationCodes: [
    { code: type === "DRAW" ? "Batch-a" : "BATCH-A", name: "일괄 첫 번째", expiresAt: null, ...count },
    { code: type === "DRAW" ? "Batch-b" : "BATCH-B", name: "일괄 두 번째 수정", expiresAt: null, ...count },
  ] });
});

it.each(["DRAW", "MESSAGE"] as const)("preserves an unchanged elapsed %s expiry and lets the host clear it", async (type) => {
  const updateBodies: Record<string, unknown>[] = [];
  let row = { id: 17, code: "EXISTING", name: "참가자", active: true, expiresAt: elapsed as string | null,
    allowedDrawCount: type === "DRAW" ? 3 : 1, usedDrawCount: 1, remainingCount: type === "DRAW" ? 2 : 0 };
  await open(type, (url, init, body) => {
    if (url === codes && !init.method) return success([row]);
    if (url === codes + "/17" && !init.method) return success(row);
    if (url === codes + "/17" && init.method === "PUT") {
      updateBodies.push(body);
      if (type === "DRAW" && updateBodies.length === 1) return invalid({ allowedDrawCount: "이미 사용한 횟수를 확인해 주세요." });
      row = { ...row, ...body };
      return success(row);
    }
  });

  await openCodes();
  click("EXISTING 수정");
  const name = await screen.findByLabelText(nameField(type));
  change(name, "");
  click("저장");
  expect(name).toHaveAttribute("aria-invalid", "true");
  change(name, "바뀐 참가자");
  if (type === "DRAW") {
    const count = screen.getByLabelText("허용 횟수");
    change(count, "0");
    click("저장");
    expect(count).toHaveAttribute("aria-invalid", "true");
    expect(updateBodies).toHaveLength(0);
    change(count, "2");
    click("저장");
    expect(await screen.findByText("이미 사용한 횟수를 확인해 주세요.")).toBeVisible();
    expect(count).toHaveAttribute("aria-invalid", "true");
  }

  click("저장");
  expect(await screen.findByRole("cell", { name: "바뀐 참가자" })).toBeVisible();
  const count = type === "DRAW" ? { allowedDrawCount: 2 } : {};
  expect(updateBodies[updateBodies.length - 1]).toEqual({ name: "바뀐 참가자", active: true, expiresAt: elapsed, ...count });
  await waitFor(() => expect(button("EXISTING 수정")).toBeEnabled());
  click("EXISTING 수정");
  const expiry = await screen.findByLabelText("만료일 (선택)");
  change(expiry, "");
  click("저장");
  await waitFor(() => expect(screen.queryByLabelText("만료일 (선택)")).toBeNull());
  expect(updateBodies[updateBodies.length - 1]).toEqual({ name: "바뀐 참가자", active: true, expiresAt: null, ...count });
});
