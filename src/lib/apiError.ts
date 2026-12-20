import { ApiError, isRateLimitError } from "@/api/client";
import { getErrorMessage } from "@/lib/utils";

export function getApiErrorMessage(error: unknown, fallback: string, retrySuffix = "다시 시도해 주세요.") {
  if (!(error instanceof ApiError)) return fallback;
  const message = Object.values(error.fieldErrors ?? {}).join(" ") || getErrorMessage(error, fallback);
  return error.retryAfterSeconds ? `${message} ${error.retryAfterSeconds}초 후 ${retrySuffix}` : message;
}

export function getManageApiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "로그인 세션을 확인한 뒤 다시 시도해 주십시오.";
    if (error.status === 403 || error.status === 404) return "이 항목을 찾을 수 없거나 접근 권한이 없습니다.";
  }
  return getApiErrorMessage(error, fallback, "다시 시도해 주십시오.");
}

export function isUncertainWrite(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500 || isRateLimitError(error);
}

export function getManageFormErrorMessage(error: unknown, fallback: string, visibleFields: readonly string[]) {
  if (!(error instanceof ApiError) || error.status !== 400 || !error.fieldErrors) {
    return getManageApiErrorMessage(error, fallback);
  }

  const fields = Object.entries(error.fieldErrors);
  const messages = fields
    .filter(([field]) => !visibleFields.includes(field))
    .map(([, message]) => message);
  if (messages.length) return [...new Set(messages)].join(" ");
  return fields.some(([, message]) => message === error.message) ? "" : error.message;
}
