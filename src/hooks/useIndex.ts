import { getErrorMessage } from "@/lib/utils";
import { useState, useCallback, useEffect, useRef } from "react";
import { verifyInvitation, executeDraw, getResults, getParticipantContentDetail, isRateLimitError, ApiError, RATE_LIMIT_MESSAGE } from "@/api/client";
import type { DrawParticipantParams, DrawResponse, DrawResultResponse, DrawStatus, ParticipantContentDetailResponse } from "@/api/types";
import { toast } from "@/hooks/use-toast";

type AppState = "code" | "user" | "drawing" | "result" | "history";
type ContentLoadState = "loading" | "ready" | "notFound" | "error";
type HistoryReturnState = "code" | "user" | "result";
const RATE_LIMIT_COOLDOWN_MS = 30_000;

function checkExpired(endAt: string | null): boolean {
  const now = new Date();
  return endAt ? now >= new Date(endAt) : false;
}

export function useIndex(contentCode: string) {
  const [state, setState] = useState<AppState>("code");
  const [invitationCode, setInvitationCode] = useState("");
  const [userName, setUserName] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [canDraw, setCanDraw] = useState(false);
  const [drawStatus, setDrawStatus] = useState<DrawStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownRemainingSeconds, setCooldownRemainingSeconds] = useState(0);
  const [contentLoadState, setContentLoadState] = useState<ContentLoadState>(() => contentCode ? "loading" : "notFound");
  const [contentLoadError, setContentLoadError] = useState<string | null>(null);

  const [content, setContent] = useState<ParticipantContentDetailResponse | null>(null);
  const [isExpired, setIsExpired] = useState(false);

  const [drawResult, setDrawResult] = useState<DrawResponse | null>(null);

  const [history, setHistory] = useState<DrawResultResponse[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReturnState, setHistoryReturnState] = useState<HistoryReturnState>("user");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const verifyingRef = useRef(false);
  const executingDrawRef = useRef(false);

  const startRateLimitCooldown = useCallback((retryAfterSeconds?: number) => {
    const cooldownSeconds = retryAfterSeconds ?? Math.ceil(RATE_LIMIT_COOLDOWN_MS / 1000);
    const cooldownMs = cooldownSeconds * 1000;
    const nextCooldownUntil = Date.now() + cooldownMs;
    setCooldownUntil(nextCooldownUntil);
    setCooldownRemainingSeconds(cooldownSeconds);
    toast({
      description: `${cooldownSeconds}초 후 다시 시도해 주세요.`,
      variant: "destructive",
    });
  }, []);

  const handleRateLimitError = useCallback((error: unknown) => {
    if (!isRateLimitError(error)) {
      return false;
    }

    startRateLimitCooldown(error.retryAfterSeconds);
    return true;
  }, [startRateLimitCooldown]);

  const isCoolingDown = cooldownRemainingSeconds > 0;

  useEffect(() => {
    if (!cooldownUntil) return;

    const updateRemaining = () => {
      const remainingMs = cooldownUntil - Date.now();
      const nextRemainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setCooldownRemainingSeconds(nextRemainingSeconds);
      if (nextRemainingSeconds === 0) {
        setCooldownUntil(null);
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    if (!contentCode) return;

    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;
      setContentLoadState("loading");
      setContentLoadError(null);
      setContent(null);
      setIsExpired(false);
    });

    const controller = new AbortController();
    getParticipantContentDetail(contentCode, controller.signal)
      .then((data) => {
        if (cancelled) return;
        setContent(data);
        setIsExpired(checkExpired(data.endAt ?? null));
        setContentLoadState("ready");
      })
      .catch((error) => {
        if (cancelled) return;
        if (handleRateLimitError(error)) {
          setContentLoadState("error");
          setContentLoadError(RATE_LIMIT_MESSAGE);
          return;
        }

        if (error instanceof ApiError && error.status === 404) {
          setContentLoadState("notFound");
          setContentLoadError(null);
          return;
        }

        setContentLoadState("error");
        setContentLoadError(getErrorMessage(error, "콘텐츠 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [contentCode, handleRateLimitError]);

  const getDrawParams = useCallback(
    (nextInvitationCode?: string): DrawParticipantParams => ({
      contentCode,
      invitationCode: nextInvitationCode ?? invitationCode,
    }),
    [contentCode, invitationCode],
  );

  useEffect(() => () => historyRequest.current?.abort(), []);

  const loadHistory = useCallback(async (params: DrawParticipantParams, returnState: HistoryReturnState) => {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryReturnState(returnState);
    setHistoryLoading(true);
    setHistoryError(null);
    setHistory([]);
    setState("history");
    try {
      const results = await getResults(params, controller.signal);
      if (!controller.signal.aborted) setHistory(results);
    } catch (error) {
      if (controller.signal.aborted) return;
      const rateLimited = handleRateLimitError(error);
      setHistoryError(rateLimited ? RATE_LIMIT_MESSAGE : getErrorMessage(error, "결과를 불러오지 못했어요."));
    } finally {
      if (!controller.signal.aborted) setHistoryLoading(false);
    }
  }, [handleRateLimitError]);

  async function handleCodeSubmit(inputCode: string) {
    if (isCoolingDown || verifyingRef.current) return;
    setError(null);
    if (!contentCode) {
      setError("콘텐츠 정보가 없어요. 올바른 참여 링크로 접속해 주세요.");
      return;
    }
    if (contentLoadState !== "ready" || content?.type !== "DRAW") return;
    verifyingRef.current = true;
    setLoading(true);
    const params = getDrawParams(inputCode);
    try {
      const response = await verifyInvitation(contentCode, inputCode, { includeAuth: true });
      if (response.type !== "DRAW") {
        setError("추첨 코드 정보를 확인하지 못했어요.");
        return;
      }
      const data = response.detail;
      setInvitationCode(inputCode);
      setUserName(data.name ?? "사용자");
      setRemaining(data.remainingCount ?? 0);
      setCanDraw(data.canDraw ?? false);
      setDrawStatus(data.drawStatus);
      setState("user");
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 &&
          (error.errorCode === "CODE_EXPIRED" || error.errorCode === "CODE_INACTIVE")) {
        setCanDraw(false);
        setRemaining(0);
        setInvitationCode(inputCode);
        await loadHistory(params, "code");
      } else if (!handleRateLimitError(error)) {
        const fieldError = error instanceof ApiError ? error.fieldErrors?.invitationCode : undefined;
        setError(fieldError || getErrorMessage(error, "사용할 수 없는 코드예요. 코드를 다시 확인해 주세요 🙏"));
      }
    } finally {
      verifyingRef.current = false;
      setLoading(false);
    }
  }

  const handleStartDraw = () => {
    if (isCoolingDown || !canDraw || remaining <= 0) return;
    setState("drawing");
  };

  const handleDrawComplete = useCallback(async () => {
    if (isCoolingDown || !canDraw || remaining <= 0 || state !== "drawing" || executingDrawRef.current) return;
    executingDrawRef.current = true;
    try {
      const result = await executeDraw(getDrawParams());
      setDrawResult(result);
      setRemaining(result.remainingCount ?? 0);
      setState("result");
    } catch (error) {
      if (!handleRateLimitError(error)) {
        setError(getErrorMessage(error, "뽑기 처리 중 오류가 발생했어요"));
      }
      setState("user");
    } finally {
      executingDrawRef.current = false;
    }
  }, [canDraw, getDrawParams, handleRateLimitError, isCoolingDown, remaining, state]);

  const handleDrawAgain = handleStartDraw;

  const handleReset = () => {
    historyRequest.current?.abort();
    setState("code");
    setInvitationCode("");
    setUserName("");
    setError(null);
    setDrawResult(null);
    setRemaining(0);
    setCanDraw(false);
    setDrawStatus(null);
    setCooldownUntil(null);
    setCooldownRemainingSeconds(0);
    setHistory([]);
    setHistoryReturnState("user");
  };

  const handleViewHistory = () => {
    if (!isCoolingDown) void loadHistory(getDrawParams(), state === "result" ? "result" : "user");
  };

  const handleHistoryBack = () => {
    historyRequest.current?.abort();
    if (historyReturnState === "code") handleReset();
    else setState(historyReturnState);
  };

  return {
    state,
    contentLoadState,
    contentLoadError,
    error,
    loading,
    invitationCode,
    userName,
    remaining,
    drawStatus,
    canDraw,
    content,
    isExpired,
    drawResult,
    history,
    historyLoading,
    historyError,
    historyOnly: historyReturnState === "code",
    cooldownRemainingSeconds,
    isCoolingDown,
    handleRateLimitError,
    handleCodeSubmit,
    handleStartDraw,
    handleDrawComplete,
    handleDrawAgain,
    handleReset,
    handleViewHistory,
    handleHistoryBack,
  };
}
