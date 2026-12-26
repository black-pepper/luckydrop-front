import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { controlVersus, hideVersusChat, isVersusAccessError, setVersusChatEnabled, type HostAccess, type VersusAction } from "@/api/versus";
import type { useVersusStream } from "@/hooks/useVersusStream";
import { getManageApiErrorMessage, isUncertainWrite } from "@/lib/apiError";

type Control = { action: VersusAction; version: number; matchCode?: string };
type HostStream = ReturnType<typeof useVersusStream<HostAccess>>;

export function useVersusControl(
  access: HostAccess,
  accountSignal: AbortSignal,
  { state, phase, refresh, reportAccessError }: HostStream,
  coolingDown: boolean,
  blockedBeforeStart: boolean,
  onRateLimit: (error: unknown) => void,
) {
  const [commandError, setCommandError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Control | null>(null);
  const operation = useRef<AbortController | null>(null);
  const disabled = phase !== "connected" || busy || coolingDown;

  useEffect(() => () => operation.current?.abort(), [access, accountSignal]);
  useEffect(() => {
    if (phase === "denied") operation.current?.abort();
  }, [phase]);

  async function run(task: (signal: AbortSignal) => Promise<{ revision: number } | void>) {
    if (disabled || operation.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    operation.current = controller;
    setBusy(true);
    setCommandError("");
    try {
      const result = await task(AbortSignal.any([signal, AbortSignal.timeout(15000)]));
      const current = await refresh(result ? result.revision : undefined, signal);
      if (!current && !signal.aborted) setCommandError("최신 게임 상태를 불러오지 못했습니다. 연결되면 진행 상태가 표시됩니다.");
    } catch (failure) {
      if (signal.aborted) return;
      if (isVersusAccessError(failure)) {
        reportAccessError(failure);
        return;
      }
      onRateLimit(failure);
      if (failure instanceof ApiError && failure.errorCode === "VERSUS_TIE") {
        setCommandError("동점입니다. 투표를 더 받은 뒤 마감해 주세요.");
      } else if (failure instanceof ApiError && failure.errorCode === "VERSUS_PARTICIPANT_REQUIRED") {
        setCommandError("참여자가 1명 이상 입장한 뒤 시작해 주세요.");
      } else if (failure instanceof ApiError && failure.status === 409) {
        await refresh(undefined, signal);
        if (!signal.aborted) setCommandError("다른 곳에서 게임을 변경했습니다. 현재 진행 상태를 확인해 주세요.");
      } else if (isUncertainWrite(failure) && !(failure instanceof ApiError && failure.status === 429)) {
        await refresh(undefined, signal);
        if (!signal.aborted) setCommandError("요청의 결과를 확인하지 못했습니다. 현재 상태를 확인해 주세요.");
      } else {
        setCommandError(getManageApiErrorMessage(failure, "요청을 처리하지 못했습니다."));
      }
    } finally {
      operation.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  function execute({ action, version, matchCode }: Control) {
    if (blockedBeforeStart && (action === "OPEN_LOBBY" || action === "START")) return;
    if (state?.controlVersion !== version) {
      setCommandError("게임 상태가 변경되었습니다. 진행 상태를 확인해 주세요.");
      return;
    }
    void run((signal) => controlVersus(access, action, version, matchCode, signal));
  }
  function toggleChat() {
    if (state) void run((signal) => setVersusChatEnabled(access, !state.chatEnabled, state.controlVersion, signal));
  }

  function hideChat(chatCode: string) {
    void run((signal) => hideVersusChat(access, chatCode, signal));
  }

  function choose(action: VersusAction, matchCode?: string) {
    if (!state || disabled) return;
    const command = { action, version: state.controlVersion, matchCode: action === "CLOSE" || action === "NEXT" ? matchCode : undefined };
    if (action === "START" || action === "COMPLETE") setConfirm(command);
    else execute(command);
  }

  return { commandError, disabled, confirm, setConfirm, execute, choose, toggleChat, hideChat };
}
