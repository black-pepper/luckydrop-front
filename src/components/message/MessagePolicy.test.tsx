import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError, getParticipantContentDetail } from "@/api/client";
import {
  deleteMessage, drawMessage, getMessageSummary, getReceivedMessages,
  resetMessageSubmission, submitMessage, verifyMessageInvitation,
} from "@/api/messageDraw";
import type { ParticipantContentDetailResponse } from "@/api/types";
import { MessageManagement } from "./MessageManagement";
import { MessageParticipant } from "./MessageParticipant";

vi.mock("@/api/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/client")>(),
  getParticipantContentDetail: vi.fn(),
}));
vi.mock("@/api/messageDraw", () => ({
  deleteMessage: vi.fn(),
  drawMessage: vi.fn(),
  getMessageSummary: vi.fn(),
  getReceivedMessage: vi.fn(),
  getReceivedMessages: vi.fn(),
  resetMessageSubmission: vi.fn(),
  submitMessage: vi.fn(),
  verifyMessageInvitation: vi.fn(),
}));

const content = {
  code: "CONTENT00001", type: "MESSAGEBOX", title: "우리의 우체통", description: "한마디",
  startAt: null, endAt: null, createdAt: "2026-11-30T04:00:00Z", submissionStatus: "OPEN",
} satisfies ParticipantContentDetailResponse;
const unused = { submitted: false, canRewrite: false, messageId: null } as const;
const submitted = { submitted: true, canRewrite: true, messageId: 42 } as const;

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
function showParticipant(initialContent: ParticipantContentDetailResponse = content) {
  return render(
    <MemoryRouter initialEntries={["/draw/CONTENT00001#code=T-010_AB"]}>
      <MessageParticipant content={initialContent} />
    </MemoryRouter>,
  );
}
function tab(name: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}
function verify() {
  fireEvent.click(button("코드 확인"));
}
function prepare(body: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "메시지 본문" }), { target: { value: body } });
  fireEvent.click(button("메시지 미리보기"));
}

it("restores a submission from the API on reentry without showing an earlier draft", async () => {
  vi.mocked(verifyMessageInvitation).mockResolvedValue(submitted);
  const page = showParticipant();
  verify();
  expect(await screen.findByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(verifyMessageInvitation).toHaveBeenCalledWith(content.code, "T-010_AB");
  page.unmount();
  showParticipant();
  verify();
  expect(await screen.findByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("recovers a lost submit response through code verification with a single write", async () => {
  vi.mocked(getParticipantContentDetail).mockResolvedValue(content);
  vi.mocked(verifyMessageInvitation).mockResolvedValueOnce(unused).mockResolvedValueOnce(submitted);
  vi.mocked(submitMessage).mockRejectedValueOnce(new TypeError("NetworkError"));
  showParticipant();
  verify();
  await screen.findByRole("textbox", { name: "메시지 본문" });
  const body = "🎁".repeat(300);
  prepare(body);
  const send = button("메시지 보내기");
  fireEvent.click(send);
  fireEvent.click(send);
  expect(await screen.findByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(submitMessage).toHaveBeenCalledExactlyOnceWith(content.code, "T-010_AB", body);
  expect(verifyMessageInvitation).toHaveBeenCalledTimes(2);
});

it("uses the original numeric reset ID and recovers from a stale reset without sending another one", async () => {
  vi.mocked(getParticipantContentDetail).mockResolvedValue(content);
  vi.mocked(verifyMessageInvitation)
    .mockResolvedValueOnce(submitted)
    .mockResolvedValueOnce({ ...submitted, messageId: 43 })
    .mockResolvedValueOnce(unused);
  vi.mocked(resetMessageSubmission)
    .mockRejectedValueOnce(new ApiError(404, "삭제할 수 없어요", undefined, "MESSAGE_NOT_FOUND"))
    .mockResolvedValueOnce(unused);
  showParticipant();
  verify();
  await screen.findByRole("heading", { name: "메시지를 보냈어요" });
  fireEvent.click(button("새로 작성하기"));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "새로 작성하기" }));
  await waitFor(() => expect(button("새로 작성하기")).toBeEnabled());
  expect(resetMessageSubmission).toHaveBeenCalledExactlyOnceWith(content.code, "T-010_AB", 42);
  fireEvent.click(button("새로 작성하기"));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "새로 작성하기" }));
  expect(await screen.findByRole("textbox", { name: "메시지 본문" })).toHaveValue("");
  expect(resetMessageSubmission).toHaveBeenLastCalledWith(content.code, "T-010_AB", 43);
});

it("checks a code during scheduled and closed periods and gates actions on server status", async () => {
  vi.mocked(verifyMessageInvitation).mockResolvedValue(unused);
  const page = showParticipant({ ...content, submissionStatus: "SCHEDULED" });
  verify();
  expect(await screen.findByRole("heading", { name: "아직 접수 전이에요" })).toBeVisible();
  page.unmount();
  showParticipant({ ...content, submissionStatus: "CLOSED" });
  verify();
  expect(await screen.findByRole("heading", { name: "메시지 접수가 마감됐어요" })).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("shows an invalid code error without offering to write", async () => {
  vi.mocked(verifyMessageInvitation).mockRejectedValueOnce(new ApiError(404, "없는 코드예요", undefined, "CODE_NOT_FOUND"));
  showParticipant();
  verify();
  expect(await screen.findByText("없는 코드예요")).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("keeps the typed draft and shows field errors when a submit fails validation", async () => {
  vi.mocked(verifyMessageInvitation).mockResolvedValue(unused);
  vi.mocked(submitMessage).mockRejectedValue(new ApiError(400, "입력을 확인해 주세요", undefined, "VALIDATION_FAILED", {
    body: "본문에 사용하지 못하는 문자가 있어요.",
  }));
  showParticipant();
  verify();
  await screen.findByRole("textbox", { name: "메시지 본문" });
  prepare("보낼 본문");
  fireEvent.click(button("메시지 보내기"));
  expect(await screen.findByRole("alert")).toHaveTextContent("본문에 사용하지 못하는 문자가 있어요.");
  fireEvent.click(button("다시 작성"));
  expect(screen.getByRole("textbox", { name: "메시지 본문" })).toHaveValue("보낼 본문");
  expect(verifyMessageInvitation).toHaveBeenCalledTimes(1);
});

it("reloads the period and current submission after a stale open screen rejects a submit", async () => {
  vi.mocked(verifyMessageInvitation).mockResolvedValue(unused);
  vi.mocked(submitMessage).mockRejectedValue(new ApiError(400, "접수 마감", undefined, "CONTENT_EXPIRED"));
  vi.mocked(getParticipantContentDetail).mockResolvedValue({ ...content, submissionStatus: "CLOSED" });
  showParticipant();
  verify();
  await screen.findByRole("textbox", { name: "메시지 본문" });
  prepare("보낼 본문");
  fireEvent.click(button("메시지 보내기"));
  expect(await screen.findByRole("heading", { name: "메시지 접수가 마감됐어요" })).toBeVisible();
  expect(submitMessage).toHaveBeenCalledTimes(1);
  expect(verifyMessageInvitation).toHaveBeenCalledTimes(2);
});

it("refreshes counts and received messages after a lost draw without showing a presumed result", async () => {
  const message = { messageId: 42, body: "<script>본문</script>", drawn: false, drawnAt: null };
  vi.mocked(getMessageSummary).mockResolvedValueOnce({
    receivedCount: 1, unopenedCount: 1, submissionStatus: "OPEN", endAt: null, drawState: "AVAILABLE",
  }).mockResolvedValue({
    receivedCount: 1, unopenedCount: 0, submissionStatus: "OPEN", endAt: null, drawState: "ALL_OPENED",
  });
  vi.mocked(getReceivedMessages).mockResolvedValueOnce([message]).mockResolvedValue([
    { ...message, drawn: true, drawnAt: "2026-11-30T05:00:00Z" },
  ]);
  vi.mocked(drawMessage).mockRejectedValueOnce(new TypeError("NetworkError"));
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} /></TooltipProvider></MemoryRouter>);
  tab("메시지 뽑기");
  const draw = button("메시지 한 장 뽑기");
  await waitFor(() => expect(draw).toBeEnabled());
  fireEvent.click(draw);
  fireEvent.click(draw);
  expect(await screen.findByText("모두 뽑았어요.")).toBeVisible();
  expect(drawMessage).toHaveBeenCalledExactlyOnceWith(content.code);
  expect(screen.queryByText("뽑은 메시지")).toBeNull();
  tab("받은 메시지");
  expect(await screen.findByText(message.body)).toBeVisible();
  expect(screen.getByText("뽑힘")).toBeVisible();
  expect(screen.queryByRole("button", { name: "메시지 삭제" })).toBeNull();
});

it("grants deletion only to an unopened message and reloads both resources", async () => {
  vi.mocked(getMessageSummary).mockResolvedValue({
    receivedCount: 2, unopenedCount: 1, submissionStatus: "CLOSED", endAt: null, drawState: "AVAILABLE",
  });
  const drawn = { messageId: 42, body: "뽑은 본문", drawn: true, drawnAt: "2026-11-30T05:00:00Z" };
  vi.mocked(getReceivedMessages)
    .mockResolvedValueOnce([{ messageId: 43, body: "삭제할 본문", drawn: false, drawnAt: null }, drawn])
    .mockResolvedValue([drawn]);
  vi.mocked(deleteMessage).mockResolvedValue(undefined);
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} /></TooltipProvider></MemoryRouter>);
  tab("받은 메시지");
  await screen.findByText("삭제할 본문");
  fireEvent.click(button("메시지 삭제"));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "삭제하기" }));
  await waitFor(() => expect(screen.queryByText("삭제할 본문")).toBeNull());
  expect(deleteMessage).toHaveBeenCalledExactlyOnceWith(content.code, 43);
  expect(getMessageSummary).toHaveBeenCalledTimes(2);
  expect(screen.getByText("뽑은 본문")).toBeVisible();
});

it("keeps participant guidance and preview actions in their cards without repeating event details", async () => {
  vi.mocked(verifyMessageInvitation).mockResolvedValue(unused);
  showParticipant();
  expect(screen.getByText(content.title)).toBeVisible();
  expect(screen.getByText(content.description)).toBeVisible();
  verify();
  const input = await screen.findByRole("textbox", { name: "메시지 본문" });
  expect(screen.queryByText(content.title)).toBeNull();
  expect(screen.queryByText(content.description)).toBeNull();
  expect(screen.getByRole("heading", { name: "메시지 작성" })).toHaveFocus();
  const composeCard = input.closest<HTMLElement>("div.bg-card");
  expect(composeCard).not.toBeNull();
  expect(within(composeCard!).getByText("환영합니다!")).toBeVisible();
  expect(within(composeCard!).getByRole("heading", { name: "메시지 작성" })).toBeVisible();
  expect(input).not.toHaveAttribute("placeholder");
  expect(within(composeCard!).getByText(/주최자가 메시지를 읽을 수 있어요/)).toBeVisible();
  expect(within(composeCard!).getByRole("button", { name: "메시지 미리보기" })).toBeDisabled();
  prepare("안녕하세요");
  expect(screen.getByRole("heading", { name: "메시지 미리보기" })).toHaveFocus();
  const previewCard = screen.getByText("안녕하세요").closest<HTMLElement>("div.bg-card");
  expect(previewCard).not.toBeNull();
  expect(within(previewCard!).getByRole("heading", { name: "메시지 미리보기" })).toBeVisible();
  expect(within(previewCard!).getByText("보낼 메시지를 확인해 주세요.")).toBeVisible();
  expect(screen.getByText("안녕하세요")).toHaveClass("bg-muted/60");
  expect(within(previewCard!).getByRole("button", { name: "다시 작성" })).toBeVisible();
  expect(within(previewCard!).getByRole("button", { name: "메시지 보내기" })).toBeVisible();
});
