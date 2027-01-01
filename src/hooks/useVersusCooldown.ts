import { useCallback, useEffect, useRef, useState } from "react";
import { isRateLimitError } from "@/api/client";

export function useVersusCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const deadline = useRef(0);
  const deferUntil = useCallback((next: number) => {
    deadline.current = Math.max(deadline.current, next);
    setNow(Date.now());
    setUntil(deadline.current);
  }, []);
  const isCoolingDown = useCallback(() => deadline.current > Date.now(), []);
  const onRateLimit = useCallback((error: unknown) => {
    if (!isRateLimitError(error)) return;
    const header = Date.now() + (error.retryAfterSeconds ?? 0) * 1000;
    const retryAt = Date.parse(error.fieldErrors?.retryAt ?? "");
    deferUntil(Math.max(header, Number.isFinite(retryAt) ? retryAt : 0));
  }, [deferUntil]);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(1000, Math.max(1, until - Date.now())));
    return () => clearTimeout(timer);
  }, [now, seconds, until]);
  return { seconds, onRateLimit, deferUntil, isCoolingDown };
}
