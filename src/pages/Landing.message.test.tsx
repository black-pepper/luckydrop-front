import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { it, expect } from "vitest";
import Landing from "./Landing";

it("keeps the message introduction and host entry without a sample participation link", () => {
  render(<MemoryRouter><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/manage/login" element={<h1>주최자 로그인</h1>} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "메시지 뽑기" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "메시지 뽑기 참여하기" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /주최자로 시작하기/ }));
  expect(screen.getByRole("heading", { name: "주최자 로그인" })).toBeTruthy();
});
