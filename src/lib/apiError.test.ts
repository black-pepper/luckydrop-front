import { expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { getApiErrorMessage, getManageApiErrorMessage, isUncertainWrite } from "./apiError";

it("uses the fallback for non-API errors and preserves server messages for API errors", () => {
  expect(getApiErrorMessage(new TypeError("NetworkError"), "다시 시도")).toBe("다시 시도");
  expect(getApiErrorMessage(new ApiError(400, "서버 오류"), "다시 시도")).toBe("서버 오류");
  expect(getApiErrorMessage(new ApiError(429, "서버 오류", 12, undefined, {
    title: "제목을 확인해 주세요.",
    description: "설명을 확인해 주세요.",
  }), "다시 시도")).toBe("제목을 확인해 주세요. 설명을 확인해 주세요. 12초 후 다시 시도해 주세요.");
});

it("uses the formal retry suffix for management API errors", () => {
  expect(getManageApiErrorMessage(new ApiError(429, "제한됨", 12), "")).toBe("제한됨 12초 후 다시 시도해 주십시오.");
});

it("preserves management-specific authentication and access messages", () => {
  expect(getManageApiErrorMessage(new ApiError(401, "서버 오류", 12), "")).toBe("로그인 세션을 확인한 뒤 다시 시도해 주십시오.");
  for (const status of [403, 404]) {
    expect(getManageApiErrorMessage(new ApiError(status, "서버 오류"), "")).toBe("이 항목을 찾을 수 없거나 접근 권한이 없습니다.");
  }
  expect(getManageApiErrorMessage(new ApiError(409, "서버 충돌"), "")).toBe("서버 충돌");
});

it("treats transport errors, rate limits, and server failures as uncertain writes", () => {
  expect(isUncertainWrite(new TypeError("NetworkError"))).toBe(true);
  for (const status of [429, 500, 503]) {
    expect(isUncertainWrite(new ApiError(status, ""))).toBe(true);
  }
  for (const status of [400, 401, 403, 404, 409]) {
    expect(isUncertainWrite(new ApiError(status, ""))).toBe(false);
  }
});
