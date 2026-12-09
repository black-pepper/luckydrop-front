import { ApiError, isRateLimitError } from "@/api/client";
import { getErrorMessage } from "@/lib/utils";

export function getApiErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  const message = Object.values(error.fieldErrors ?? {}).join(" ") || getErrorMessage(error, fallback);
  return error.retryAfterSeconds ? `${message} ${error.retryAfterSeconds}초 후 다시 시도해 주세요.` : message;
}

export function getManageApiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "로그인 세션을 확인한 뒤 다시 시도해 주세요.";
    if (error.status === 403 || error.status === 404) return "이 항목을 찾을 수 없거나 접근 권한이 없어요.";
  }
  return getApiErrorMessage(error, fallback);
}

export function isUncertainWrite(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500 || isRateLimitError(error);
}

export function getManageFormErrorMessage(error: unknown, fallback: string, showsField: (field: string) => boolean) {
  if (!(error instanceof ApiError) || error.status !== 400 || !error.fieldErrors) return getManageApiErrorMessage(error, fallback);

  const fields = Object.entries(error.fieldErrors);
  const inline = fields.filter(([field]) => showsField(field)).map(([, message]) => message);
  if (!inline.length) return getManageApiErrorMessage(error, fallback);

  const general = fields.filter(([field]) => !showsField(field)).map(([, message]) => message);
  if (general.length) return general.join(" ");
  return inline.includes(error.message) ? "" : error.message;
}
