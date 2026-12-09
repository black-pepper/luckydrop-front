import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError, getParticipantContentDetail, verifyInvitation } from "@/api/client";
import {
  deleteMessage, drawMessage, getMessageSummary, getReceivedMessages,
  resetMessageSubmission, submitMessage,
} from "@/api/messageDraw";
import type { ParticipantContentDetailResponse, ReceivedMessage } from "@/api/types";
import { MessageManagement } from "./MessageManagement";
import { MessageParticipant } from "./MessageParticipant";

vi.mock("@/api/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/client")>(),
  getParticipantContentDetail: vi.fn(),
  verifyInvitation: vi.fn(),
}));
vi.mock("@/api/messageDraw", () => ({
  deleteMessage: vi.fn(),
  drawMessage: vi.fn(),
  getMessageSummary: vi.fn(),
  getReceivedMessage: vi.fn(),
  getReceivedMessages: vi.fn(),
  resetMessageSubmission: vi.fn(),
  submitMessage: vi.fn(),
}));

const content = {
  code: "CONTENT00001", type: "MESSAGE", title: "우리의 우체통", description: "한마디",
  startAt: null, endAt: null, createdAt: "2026-11-30T04:00:00Z", submissionStatus: "OPEN",
} satisfies Extract<ParticipantContentDetailResponse, { type: "MESSAGE" }>;
const unused = { submitted: false, canRewrite: false, messageId: null } as const;
const submitted = { submitted: true, canRewrite: true, messageId: 42 } as const;
const messageVerify = (detail: import("@/api/types").MessageSubmissionResponse) => ({ type: "MESSAGE" as const, detail });

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });

function deferredFailure<T>() {
  let reject: (reason: Error) => void;
  const promise = new Promise<T>((_, rejectPromise) => { reject = rejectPromise; });
  return { promise, reject };
}
function showParticipant(initialContent: Extract<ParticipantContentDetailResponse, { type: "MESSAGE" }> = content) {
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
  vi.mocked(verifyInvitation).mockResolvedValue(messageVerify(submitted));
  const page = showParticipant();
  verify();
  expect(await screen.findByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(verifyInvitation).toHaveBeenCalledWith(content.code, "T-010_AB");
  page.unmount();
  showParticipant();
  verify();
  expect(await screen.findByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("recovers a lost submit response through code verification with a single write", async () => {
  vi.mocked(getParticipantContentDetail).mockResolvedValue(content);
  vi.mocked(verifyInvitation).mockResolvedValueOnce(messageVerify(unused)).mockResolvedValueOnce(messageVerify(submitted));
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
  expect(verifyInvitation).toHaveBeenCalledTimes(2);
});

it("uses the original numeric reset ID and recovers from a stale reset without sending another one", async () => {
  vi.mocked(getParticipantContentDetail).mockResolvedValue(content);
  vi.mocked(verifyInvitation)
    .mockResolvedValueOnce(messageVerify(submitted))
    .mockResolvedValueOnce(messageVerify({ ...submitted, messageId: 43 }));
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
  vi.mocked(verifyInvitation).mockResolvedValue(messageVerify(unused));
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
  vi.mocked(verifyInvitation).mockRejectedValueOnce(new ApiError(404, "없는 코드예요", undefined, "CODE_NOT_FOUND"));
  showParticipant();
  verify();
  expect(await screen.findByText("없는 코드예요")).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("keeps the typed draft and shows field errors when a submit fails validation", async () => {
  vi.mocked(verifyInvitation).mockResolvedValue(messageVerify(unused));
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
  expect(verifyInvitation).toHaveBeenCalledTimes(1);
});

it("reloads the period and current submission after a stale open screen rejects a submit", async () => {
  vi.mocked(verifyInvitation).mockResolvedValue(messageVerify(unused));
  vi.mocked(submitMessage).mockRejectedValue(new ApiError(400, "접수 마감", undefined, "CONTENT_EXPIRED"));
  vi.mocked(getParticipantContentDetail).mockResolvedValue({ ...content, submissionStatus: "CLOSED" });
  showParticipant();
  verify();
  await screen.findByRole("textbox", { name: "메시지 본문" });
  prepare("보낼 본문");
  fireEvent.click(button("메시지 보내기"));
  expect(await screen.findByRole("heading", { name: "메시지 접수가 마감됐어요" })).toBeVisible();
  expect(submitMessage).toHaveBeenCalledTimes(1);
  expect(verifyInvitation).toHaveBeenCalledTimes(2);
});

it("shows history from the refreshed list after a lost draw response without another write", async () => {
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
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} onUpdated={vi.fn()} /></TooltipProvider></MemoryRouter>);
  tab("메시지 뽑기");
  const draw = await screen.findByRole("button", { name: "메시지 한 장 뽑기" });
  expect(draw).toBeEnabled();
  fireEvent.click(draw);
  fireEvent.click(draw);
  expect(await screen.findByRole("button", { name: "받은 메시지를 모두 뽑았습니다" })).toBeDisabled();
  expect(drawMessage).toHaveBeenCalledExactlyOnceWith(content.code);
  expect(screen.getByText("총 1통")).toBeVisible();
  expect(screen.getAllByText(message.body)).toHaveLength(1);
  tab("받은 메시지");
  expect(await screen.findByText(message.body)).toBeVisible();
  expect(screen.getByText("뽑힘")).toBeVisible();
  expect(screen.queryByRole("button", { name: "메시지 삭제" })).toBeNull();
});

it("coalesces tab refreshes and retains sorted history through a failed revalidation", async () => {
  const drawnAt = "2026-11-30T05:00:00Z";
  const messages: ReceivedMessage[] = [
    { messageId: 1, body: "동률 첫 번째", drawn: true, drawnAt },
    { messageId: 6, body: "시각 없음", drawn: true, drawnAt: null },
    { messageId: 7, body: "잘못된 시각", drawn: true, drawnAt: "invalid" },
    { messageId: 3, body: "가장 최근", drawn: true, drawnAt: "2026-11-30T06:00:00.000000001Z" },
    { messageId: 8, body: "가장 최근 직전", drawn: true, drawnAt: "2026-11-30T15:00:00+09:00" },
    { messageId: 2, body: "동률 두 번째", drawn: true, drawnAt },
    { messageId: 5, body: "미추첨", drawn: false, drawnAt: null },
  ];
  const summary = {
    receivedCount: 7, unopenedCount: 1, submissionStatus: "OPEN", endAt: null, drawState: "AVAILABLE",
  } as const;
  const response = deferredFailure<ReceivedMessage[]>();
  vi.mocked(getMessageSummary).mockResolvedValue(summary);
  vi.mocked(getReceivedMessages).mockResolvedValueOnce(messages)
    .mockReturnValueOnce(response.promise)
    .mockResolvedValue([...messages].reverse());
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} onUpdated={vi.fn()} /></TooltipProvider></MemoryRouter>);
  tab("메시지 뽑기");
  await screen.findByText("총 6통");
  const expectHistory = () => {
    expect(screen.getAllByRole("article").map((row) => row.querySelector("p")?.textContent))
      .toEqual(["가장 최근", "가장 최근 직전", "동률 두 번째", "동률 첫 번째", "잘못된 시각", "시각 없음"]);
  };
  expectHistory();
  expect(screen.getAllByRole("article").map((row) => row.querySelector("span")?.textContent))
    .toEqual(["6번째", "5번째", "4번째", "3번째", "2번째", "1번째"]);
  expect(screen.queryByRole("button", { name: "다시 불러오기" })).toBeNull();
  fireEvent.click(button("새로고침"));
  tab("받은 메시지");
  expect(screen.getByText("미추첨")).toBeVisible();
  tab("메시지 뽑기");
  expectHistory();
  expect(screen.queryByText("불러오는 중...")).toBeNull();
  expect(getReceivedMessages).toHaveBeenCalledTimes(2);
  await act(async () => response.reject(new TypeError("NetworkError")));
  expect(screen.getByRole("alert")).toHaveTextContent("마지막으로 불러온 정보");
  expect(button("메시지 한 장 뽑기")).toBeDisabled();
  expectHistory();
  fireEvent.click(button("다시 불러오기"));
  await waitFor(() => expect(button("메시지 한 장 뽑기")).toBeEnabled());
  expectHistory();
  expect(screen.queryByRole("button", { name: "다시 불러오기" })).toBeNull();
});

it("keeps an ambiguous draw locked until the list has been refreshed successfully", async () => {
  const pending = deferredFailure<ReceivedMessage>();
  const message = { messageId: 42, body: "본문", drawn: false, drawnAt: null };
  const summary = {
    receivedCount: 1, unopenedCount: 1, submissionStatus: "OPEN", endAt: null, drawState: "AVAILABLE",
  } as const;
  vi.mocked(getMessageSummary).mockResolvedValue(summary);
  vi.mocked(getReceivedMessages).mockResolvedValueOnce([message])
    .mockRejectedValueOnce(new TypeError("NetworkError"))
    .mockResolvedValue([message]);
  vi.mocked(drawMessage).mockReturnValueOnce(pending.promise);
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} onUpdated={vi.fn()} /></TooltipProvider></MemoryRouter>);
  tab("메시지 뽑기");
  await waitFor(() => expect(button("메시지 한 장 뽑기")).toBeEnabled());
  fireEvent.click(button("메시지 한 장 뽑기"));
  expect(button("메시지를 뽑는 중...")).toBeDisabled();
  tab("받은 메시지");
  tab("메시지 뽑기");
  expect(getReceivedMessages).toHaveBeenCalledTimes(1);
  await act(async () => pending.reject(new TypeError("NetworkError")));
  expect(await screen.findByRole("button", { name: "다시 불러오기" })).toBeEnabled();
  fireEvent.click(button("메시지 한 장 뽑기"));
  expect(drawMessage).toHaveBeenCalledTimes(1);
  fireEvent.click(button("다시 불러오기"));
  await waitFor(() => expect(button("메시지 한 장 뽑기")).toBeEnabled());
  expect(drawMessage).toHaveBeenCalledTimes(1);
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
  render(<MemoryRouter><TooltipProvider><MessageManagement content={content} onUpdated={vi.fn()} /></TooltipProvider></MemoryRouter>);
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
  vi.mocked(verifyInvitation).mockResolvedValue(messageVerify(unused));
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
