import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import {
  getVersusChatReceipt, isVersusAccessError, sendVersusChat, voteVersus,
  type Match, type ParticipantAccess, type Side,
} from "@/api/versus";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import type { useVersusStream } from "@/hooks/useVersusStream";
import { getApiErrorMessage } from "@/lib/apiError";

type ParticipantStream = ReturnType<typeof useVersusStream<ParticipantAccess>>;
type PendingReceipt = { requestId: string; matchCode?: string; onAccepted?: () => void };

export function useVersusPlay(
  access: ParticipantAccess,
  { state, phase, refresh, reportAccessError }: ParticipantStream,
  match: Match | undefined,
  initialRequestId: string | undefined,
  saveChatRequestId: (requestId?: string) => void,
) {
  const { seconds, onRateLimit } = useVersusCooldown();
  const { seconds: chatSeconds, deferUntil, onRateLimit: onChatRateLimit } = useVersusCooldown();
  const matchCode = match?.matchCode;
  const [receiptFeedback, setReceiptFeedback] = useState({ matchCode, message: "", pending: false });
  if (receiptFeedback.matchCode !== matchCode) setReceiptFeedback({ matchCode, message: "", pending: false });
  const { message: receiptMessage, pending: chatPending } = receiptFeedback;
  const [receiptNeedsCheck, setReceiptNeedsCheck] = useState(Boolean(initialRequestId));
  const pendingReceipt = useRef<PendingReceipt | undefined>(initialRequestId ? { requestId: initialRequestId } : undefined);
  const operationRef = useRef<AbortController | null>(null);
  const [voteState, setVoteState] = useState({ matchCode, voting: false, error: "" });
  if (voteState.matchCode !== matchCode) setVoteState({ matchCode, voting: false, error: "" });

  const abortPlay = useCallback(() => {
    const operation = operationRef.current;
    operationRef.current = null;
    operation?.abort();
  }, []);
  useLayoutEffect(() => abortPlay, [abortPlay, access]);
  // Abort match work on transition. Keep the request ID in the session until
  // its approval can be checked, even when the composer has been replaced.
  useLayoutEffect(() => abortPlay, [abortPlay, matchCode]);

  const { voting, error: voteError } = voteState;
  const active = phase === "connected" && state?.status === "IN_PROGRESS" && match?.phase === "OPEN";
  const canVote = active && !seconds && !voting && !chatPending;
  const checkingChat = chatPending || receiptNeedsCheck;
  const chatInputDisabled = !active || state?.side == null || !state.chatEnabled || checkingChat || voting;
  const canChat = !chatInputDisabled && !seconds && !chatSeconds;

  function setVoteError(error: string) {
    setVoteState((current) => ({ ...current, error }));
  }

  async function vote(side: Side | null) {
    if (!canVote || !state || !match || operationRef.current || state.side === side) return;
    const controller = new AbortController();
    operationRef.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    const requestId = crypto.randomUUID();
    setVoteState({ matchCode, voting: true, error: "" });
    try {
      const accepted = await voteVersus(access, match.matchCode, side, state.voteVersion, requestId, signal);
      if (controller.signal.aborted) return;
      const current = await refresh(accepted.revision, controller.signal);
      if (!current && !controller.signal.aborted) {
        setVoteError("최신 선택을 불러오지 못했어요. 연결되면 선택이 표시돼요.");
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) reportAccessError(failure);
      else if (failure instanceof ApiError && failure.status < 500 && failure.status !== 409) {
        onRateLimit(failure);
        setVoteError(getApiErrorMessage(failure, "선택을 저장하지 못했어요."));
      } else {
        const current = await refresh(undefined, controller.signal);
        if (controller.signal.aborted) return;
        if (!current) {
          setVoteError("선택을 확인하지 못했어요. 연결되면 최신 선택이 표시돼요.");
        } else if (current.currentMatchCode !== match.matchCode || current.match?.phase !== "OPEN") {
          setVoteError("대결 상태가 바뀌었어요. 현재 화면을 확인해 주세요.");
        } else if (current.voteVersion > state.voteVersion && current.lastRequestId === requestId) {
          setVoteError("");
        } else {
          setVoteError("최신 선택을 확인했어요. 필요하면 다시 선택해 주세요.");
        }
      }
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setVoteState((current) => ({ ...current, voting: false }));
    }
  }

  const storeRequest = useCallback((pending?: PendingReceipt) => {
    pendingReceipt.current = pending;
    saveChatRequestId(pending?.requestId);
    setReceiptNeedsCheck(Boolean(pending));
  }, [saveChatRequestId]);

  const checkReceipt = useCallback(async (pending: PendingReceipt, controller: AbortController) => {
    try {
      const receipt = await getVersusChatReceipt(access, pending.requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
      if (controller.signal.aborted) return;
      storeRequest(undefined);
      if (receipt.accepted) deferUntil(Date.now() + 3000);
      if (!pending.matchCode || pending.matchCode === matchCode) {
        if (receipt.accepted) pending.onAccepted?.();
        const message = receipt.accepted ? "이야기를 보냈어요." : "전송을 확인하지 못했어요. 다시 보내려면 전송 버튼을 눌러 주세요.";
        setReceiptFeedback((current) => ({ ...current, message }));
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) reportAccessError(failure);
      onRateLimit(failure);
      setReceiptNeedsCheck(true);
      setReceiptFeedback((current) => ({ ...current, message: "전송 여부를 확인하지 못했어요." }));
    }
  }, [access, matchCode, reportAccessError, onRateLimit, storeRequest, deferUntil]);

  const recoverReceipt = useCallback(async () => {
    const pending = pendingReceipt.current;
    if (!pending || operationRef.current || seconds) return;
    const controller = new AbortController();
    operationRef.current = controller;
    setReceiptFeedback((current) => ({ ...current, pending: true }));
    try {
      await checkReceipt(pending, controller);
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setReceiptFeedback((current) => ({ ...current, pending: false }));
    }
  }, [checkReceipt, seconds]);

  useEffect(() => {
    const pending = pendingReceipt.current;
    if ((initialRequestId || (pending && pending.matchCode !== matchCode))
      && (phase === "connected" || phase === "completed" || phase === "waiting" || phase === "idle")) void recoverReceipt();
  }, [initialRequestId, matchCode, phase, recoverReceipt]);

  async function chat(body: string, onAccepted: () => void) {
    if (!canChat || !match || operationRef.current || pendingReceipt.current) return;
    const controller = new AbortController();
    operationRef.current = controller;
    const requestId = crypto.randomUUID();
    const pending = { requestId, matchCode, onAccepted };
    storeRequest(pending);
    setReceiptFeedback({ matchCode, message: "", pending: true });
    try {
      const accepted = await sendVersusChat(access, match.matchCode, body, requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted) return;
      storeRequest(undefined);
      deferUntil(Date.parse(accepted.acceptedAt) + 3000);
      setReceiptFeedback((current) => ({ ...current, message: "이야기를 보냈어요." }));
      onAccepted();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status < 500) {
        storeRequest(undefined);
        if (isVersusAccessError(failure)) reportAccessError(failure);
        if (failure.errorCode === "VERSUS_CHAT_RATE_LIMIT") onChatRateLimit(failure);
        else onRateLimit(failure);
        if (failure.status === 409) await refresh(undefined, controller.signal);
        if (controller.signal.aborted) return;
        const message = failure.errorCode === "VERSUS_CHAT_RATE_LIMIT"
          ? "전송 간격이 지나면 다시 보내 주세요."
          : getApiErrorMessage(failure, "이야기를 보내지 못했어요.");
        setReceiptFeedback((current) => ({ ...current, message }));
        return;
      }
      await checkReceipt(pending, controller);
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setReceiptFeedback((current) => ({ ...current, pending: false }));
    }
  }

  return {
    abortPlay, canVote, voting, voteError, vote,
    canChat, checkingChat, chatInputDisabled, chatRetryIn: Math.max(chatSeconds, seconds), chat, chatPending,
    receiptMessage, receiptNeedsCheck, recoverReceipt, seconds, onRateLimit,
  };
}
