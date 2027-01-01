import { matchPath } from "react-router-dom";

const LOGIN_DESTINATION_KEY = "luckydrop:manage-login-destination";

export function getManageDestination(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/")) return undefined;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return undefined;
    const pathname = decodeURI(url.pathname);
    if (matchPath("/manage/login", pathname) || matchPath("/manage/profile-setup", pathname)) return undefined;
    if (!["/manage", "/manage/:contentCode", "/manage/:contentCode/screen", "/manage/inquiries/:id"].some((path) => matchPath(path, pathname))) {
      return undefined;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return undefined;
  }
}

export function getLoginDestination(state: unknown) {
  const destination = getManageDestination((state as { redirectTo?: unknown } | null)?.redirectTo);
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(LOGIN_DESTINATION_KEY);
  } catch {
    // Browser storage can be unavailable.
  }
  return destination ?? getManageDestination(stored)
    ?? getManageDestination(import.meta.env.VITE_MANAGE_LOGIN_REDIRECT_PATH) ?? "/manage";
}

export function storeLoginDestination(destination?: string) {
  try {
    if (destination) sessionStorage.setItem(LOGIN_DESTINATION_KEY, destination);
    else sessionStorage.removeItem(LOGIN_DESTINATION_KEY);
  } catch {
    // Location state remains available until the OAuth navigation.
  }
}
