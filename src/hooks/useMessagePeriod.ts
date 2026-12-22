import { useEffect } from "react";

export function useMessagePeriod(nextBoundary: string | null | undefined, onBoundary: () => void) {
  useEffect(() => {
    if (!nextBoundary) return;
    const deadline = Date.parse(nextBoundary);
    if (!Number.isFinite(deadline)) return;
    let timer: number;

    function schedule() {
      const remaining = deadline - Date.now();
      const maxDelay = 2_147_483_647;
      timer = window.setTimeout(
        remaining > maxDelay ? schedule : onBoundary,
        remaining <= 0 ? 1000 : Math.min(remaining, maxDelay),
      );
    }

    schedule();
    return () => window.clearTimeout(timer);
  }, [nextBoundary, onBoundary]);
}
