import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  createMessageEvent,
  deleteMessage,
  drawMessage,
  getMessageManagement,
  resetMessageSubmission,
  submitMessage,
} from "@/api/messageDraw";
import { MessageManagement } from "./MessageManagement";
import { MessageParticipant } from "./MessageParticipant";

vi.mock("@/hooks/useMessageOwner", () => ({ useMessageOwner: () => "host" }));

function mailbox(start = "2000-01-01", end = "2099-01-01") {
  const code = createMessageEvent("host", {
    title: "우체통", question: "한 줄 인사", start, end,
  });
  const host = () => getMessageManagement(code, "host")!;
  const [first, second] = host().codeRows;
  return { code, host, first: first.code, second: second.code };
}

function participant(contentCode: string, invitation: string) {
  const rendered = render(
    <MemoryRouter initialEntries={["/?code=" + invitation]}>
      <MessageParticipant contentCode={contentCode} />
    </MemoryRouter>,
  );
  click("코드 확인");
  return rendered;
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function rewrite() {
  click("새로 작성하기");
  return within(screen.getByRole("alertdialog", { name: "메시지를 새로 작성할까요?" }));
}

function submit(body: string) {
  expect(screen.queryByRole("button", { name: "메시지 보내기" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "메시지 본문" }), { target: { value: body } });
  click("메시지 미리보기");
  expect(screen.getByRole("heading", { name: "보낼 메시지 미리보기" })).toBeVisible();
  expect(screen.getByText(body)).toBeVisible();
  click("메시지 보내기");
  expect(screen.getByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(screen.queryByText(body)).toBeNull();
}

it("requires preview and leaves an empty composer after confirmation and abandonment", () => {
  const { code, host, first } = mailbox();
  const renderResult = participant(code, first);
  submit("기존 본문");
  const original = host().messages[0].messageId;

  const dialog = rewrite();
  expect(dialog.getByText("새로 작성하면 기존에 보낸 메시지는 삭제되며 복구할 수 없습니다.")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "취소" }));
  expect(host().messages[0].messageId).toBe(original);
  expect(screen.getByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();

  fireEvent.click(rewrite().getByRole("button", { name: "새로 작성하기" }));
  expect(screen.getByRole("textbox", { name: "메시지 본문" })).toHaveValue("");
  expect(host().messages).toHaveLength(0);
  renderResult.unmount();
  participant(code, first);
  expect(screen.getByRole("textbox", { name: "메시지 본문" })).toHaveValue("");
  submit("새 본문");
  expect(host().messages).toHaveLength(1);
  expect(host().messages[0].messageId).not.toBe(original);
});

it("renders the exact same completion UI after host deletion and allows a reset", () => {
  const { code, host, first } = mailbox();
  submitMessage(code, first, "주최자가 삭제할 본문");
  const initial = participant(code, first);
  const completion = initial.container.innerHTML;
  deleteMessage(code, "host", host().messages[0].messageId);
  initial.unmount();
  const afterDelete = participant(code, first);
  expect(afterDelete.container.innerHTML).toBe(completion);

  fireEvent.click(rewrite().getByRole("button", { name: "새로 작성하기" }));
  expect(screen.getByRole("textbox", { name: "메시지 본문" })).toHaveValue("");
  expect(host().codeRows[0].usedDrawCount).toBe(0);
});

it("revalidates a stale confirmation without deleting the newer submission", () => {
  const { code, host, first } = mailbox();
  submitMessage(code, first, "첫 본문");
  participant(code, first);
  const confirm = rewrite().getByRole("button", { name: "새로 작성하기" });

  resetMessageSubmission(code, first, host().messages[0].messageId);
  submitMessage(code, first, "나중 본문");
  fireEvent.click(confirm);
  expect(host().messages[0].body).toBe("나중 본문");
  expect(screen.getByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
});

it("removes the rewrite action if a pending confirmation is overtaken by the draw", () => {
  const { code, host, first } = mailbox();
  submitMessage(code, first, "뽑을 본문");
  participant(code, first);
  const confirm = rewrite().getByRole("button", { name: "새로 작성하기" });
  drawMessage(code, "host");
  fireEvent.click(confirm);

  expect(screen.getByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "새로 작성하기" })).toBeNull();
  expect(screen.queryByText("뽑을 본문")).toBeNull();
  expect(host().undrawn).toBe(0);
});

it.each([
  ["message-scheduled", "NEWYEAR", "아직 접수 전이에요"],
  ["message-closed", "MEMORY", "메시지 접수가 마감됐어요"],
  ["message-letter", "EXPIRED", "만료된 초대 코드예요."],
  ["message-letter", "ABSENT", "이 이벤트의 초대 코드를 확인해 주세요."],
])("gates participant actions for %s with %s", (code, invitation, notice) => {
  participant(code, invitation);
  expect(screen.getByText(notice)).toBeVisible();
  expect(screen.queryByRole("button", { name: "새로 작성하기" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: "메시지 본문" })).toBeNull();
});

it("removes a pending rewrite confirmation when intake closes", () => {
  vi.useFakeTimers();
  try {
    const { code, host, first } = mailbox("2000-01-01", new Date(Date.now() + 1000).toISOString());
    submitMessage(code, first, "접수 중 본문");
    participant(code, first);
    rewrite();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("heading", { name: "메시지를 보냈어요" })).toBeVisible();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "새로 작성하기" })).toBeNull();
    expect(host().received).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it("returns to the code error if the invite is deactivated while confirmation is open", () => {
  const { code, host, first } = mailbox();
  submitMessage(code, first, "본문");
  participant(code, first);
  const confirm = rewrite().getByRole("button", { name: "새로 작성하기" });
  host().updateCode(first, "", false);
  fireEvent.click(confirm);

  expect(screen.getByText("이 이벤트의 초대 코드를 확인해 주세요.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "새로 작성하기" })).toBeNull();
  expect(host().received).toBe(1);
});

it("shows both counts, displays bodies read-only and guards in-flight and double draw clicks", async () => {
  const { code, host, first, second } = mailbox();
  host().updateCode(first, "숨겨질 이름", true);
  submitMessage(code, first, "첫 본문");
  submitMessage(code, second, "두 번째 본문");
  render(<MemoryRouter><TooltipProvider><MessageManagement contentCode={code} /></TooltipProvider></MemoryRouter>);
  const tab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

  tab("받은 메시지");
  const received = within(screen.getByRole("tabpanel", { name: "받은 메시지" }));
  expect(received.getByText("첫 본문")).toBeVisible();
  expect(received.getByText("두 번째 본문")).toBeVisible();
  expect(received.queryByText("숨겨질 이름")).toBeNull();
  expect(received.queryByText(first)).toBeNull();
  expect(received.queryByText("뽑힘")).toBeNull();
  expect(host().undrawn).toBe(2);

  tab("메시지 뽑기");
  const button = screen.getByRole("button", { name: "메시지 한 장 뽑기" });
  act(() => {
    fireEvent.click(button, { detail: 1 });
    fireEvent.click(button, { detail: 1 });
  });
  expect(button).toBeDisabled();
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button, { detail: 2 });
  expect(host().undrawn).toBe(1);
  expect(screen.getByText("받은 메시지", { selector: "dt" }).nextElementSibling).toHaveTextContent("2통");
  expect(screen.getByText("뽑을 수 있는 메시지").nextElementSibling).toHaveTextContent("1통");

  tab("받은 메시지");
  const drawn = screen.getByText("뽑힘").closest("article")!;
  expect(within(drawn).queryByRole("button", { name: "메시지 삭제" })).toBeNull();
  click("메시지 삭제");
  const dialog = within(screen.getByRole("alertdialog", { name: "메시지를 삭제할까요?" }));
  fireEvent.click(dialog.getByRole("button", { name: "삭제하기" }));
  expect(host()).toMatchObject({ received: 1, undrawn: 0 });
  expect(screen.getAllByRole("article")).toHaveLength(1);
});
