import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CodeInputCard from "./CodeInputCard";

describe("CodeInputCard", () => {
  it.each(["DRAW", "MESSAGE", "VERSUS"] as const)("applies the %s input policy independently of the notice", (type) => {
    const versus = type === "VERSUS";
    const onSubmit = vi.fn();
    const props = { type, onSubmit, error: "코드를 확인해 주세요.", initialValue: " " };
    const { rerender } = render(<CodeInputCard {...props} loading={false} />);
    const input = screen.getByRole("textbox");
    const button = screen.getByRole("button", { name: "코드 확인" });
    if (versus) {
      expect(input).toHaveAccessibleName("초대 코드");
      expect(input).toHaveAttribute("maxlength", "100");
      expect(button).toBeDisabled();
    } else {
      expect(input).not.toHaveAttribute("maxlength");
      expect(button).toBeEnabled();
      expect(screen.getByText(/이벤트 기간: 무기한/)).toBeVisible();
    }
    fireEvent.submit(button.closest("form")!);
    if (versus) expect(onSubmit).not.toHaveBeenCalled();
    else expect(onSubmit).toHaveBeenCalledWith(" ");

    if (type === "DRAW") {
      expect(input).not.toHaveAttribute("autocomplete");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByText(/코드는 요청 시 발급돼요/)).toBeVisible();
    } else {
      expect(input).toHaveAttribute("autocomplete", "off");
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input).toHaveAccessibleDescription(/코드를 확인해 주세요/);
      expect(screen.getByRole("alert")).toBeVisible();
    }
    if (type === "MESSAGE") expect(screen.getByText(/주최자가 공유한 초대 코드/)).toBeVisible();

    rerender(<CodeInputCard {...props} loading notice={<p>참여 도움말</p>} />);
    expect(input).toHaveAccessibleDescription(/참여 도움말/);
    expect(screen.getByRole("button", { name: "확인 중..." })).toBeDisabled();
    if (versus) expect(input).toBeEnabled();
    else expect(input).toBeDisabled();
  });

  it("disables submit and shows countdown while cooling down", () => {
    const onSubmit = vi.fn();

    render(
      <CodeInputCard
        type="DRAW"
        onSubmit={onSubmit}
        error={null}
        loading={false}
        initialValue="ABC123"
        cooldownRemainingSeconds={30}
      />,
    );

    const button = screen.getByRole("button", { name: "30초 후 다시 시도" });
    expect(button).toBeDisabled();

    fireEvent.submit(button.closest("form")!);

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps normal error copy for non-rate-limit errors", () => {
    render(
      <CodeInputCard
        type="DRAW"
        onSubmit={vi.fn()}
        error="사용할 수 없는 코드예요."
        loading={false}
      />,
    );

    expect(screen.getByText("사용할 수 없는 코드예요.")).toBeInTheDocument();
    expect(screen.getByText("코드를 다시 확인한 후 입력해 주세요")).toBeInTheDocument();
  });
});
