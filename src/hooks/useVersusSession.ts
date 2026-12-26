import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { verifyInvitation } from "@/api/client";
import { isVersusAccessError, versusQueryScope, type ParticipantAccess, type VersusInvitation } from "@/api/versus";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import { getApiErrorMessage } from "@/lib/apiError";
import { CONTENT_TYPE_LABEL_MAP } from "@/lib/contentTypeConstants";
import { readVersusSession, writeVersusSession } from "@/lib/versusSession";

type Session = { id: string; code: string; detail: VersusInvitation; chatRequestId?: string };

export function useVersusSession(contentCode: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get("code") ?? "");
  const [error, setError] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [verifying, setVerifying] = useState(false);
  const queryClient = useQueryClient();
  const verification = useRef<AbortController | null>(null);
  const { seconds, onRateLimit } = useVersusCooldown();
  const access = useMemo<ParticipantAccess | null>(() => session ? {
    role: "participant", contentCode, invitationCode: session.code, sessionId: session.id,
  } : null, [contentCode, session]);

  useEffect(() => {
    if (!access) return;
    return () => {
      const queryKey = versusQueryScope(access);
      void queryClient.cancelQueries({ queryKey });
      queryClient.removeQueries({ queryKey });
    };
  }, [access, queryClient]);

  const saveChatRequestId = useCallback((chatRequestId?: string) => {
    if (access) writeVersusSession(contentCode, { code: access.invitationCode, chatRequestId });
  }, [access, contentCode]);

  const verify = useCallback(async (input: string, restore = false) => {
    if (verification.current) return;
    const code = input.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,100}$/.test(code)) {
      setError("초대 코드의 형식을 확인해 주세요.");
      return;
    }
    const controller = new AbortController();
    verification.current = controller;
    setVerifying(true);
    setError("");
    if (!restore) writeVersusSession(contentCode, null);
    try {
      const verified = await verifyInvitation(contentCode, code, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (verified.type !== "VERSUS") {
        setError(`${CONTENT_TYPE_LABEL_MAP.VERSUS} 초대 코드를 입력해 주세요.`);
        return;
      }
      const chatRequestId = restore ? readVersusSession(contentCode)?.chatRequestId : undefined;
      writeVersusSession(contentCode, { code, chatRequestId });
      setSession({ id: crypto.randomUUID(), code, detail: verified.detail, chatRequestId });
    } catch (failure) {
      if (controller.signal.aborted) return;
      onRateLimit(failure);
      if (isVersusAccessError(failure)) writeVersusSession(contentCode, null);
      setError(getApiErrorMessage(failure, "초대 코드를 확인하지 못했어요. 다시 입력해 주세요."));
    } finally {
      if (verification.current === controller) verification.current = null;
      if (!controller.signal.aborted) setVerifying(false);
    }
  }, [contentCode, onRateLimit]);

  useEffect(() => {
    if (!location.hash) return;
    const incoming = new URLSearchParams(location.hash.slice(1)).get("code");
    if (incoming === null) return;
    writeVersusSession(contentCode, null);
    verification.current?.abort();
    verification.current = null;
    navigate(location.pathname + location.search, { replace: true });
    queueMicrotask(() => {
      setVerifying(false);
      setError("");
      setSession(null);
      setInvite(incoming);
    });
  }, [contentCode, location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    const stored = invite ? null : readVersusSession(contentCode);
    let cancelled = false;
    if (stored) queueMicrotask(() => { if (!cancelled) void verify(stored.code, true); });
    return () => {
      cancelled = true;
      verification.current?.abort();
      verification.current = null;
    };
  }, [contentCode, invite, verify]);

  const leave = useCallback(() => {
    writeVersusSession(contentCode, null);
    setSession(null);
    setInvite("");
    setError("");
  }, [contentCode]);

  const revoke = useCallback((failure: unknown) => {
    leave();
    onRateLimit(failure);
    setError("이 초대 코드로 접근할 수 없어요. 주최자에게 확인해 주세요.");
  }, [leave, onRateLimit]);

  function enter(code: string) {
    if (!seconds) void verify(code);
  }

  return { access, session, invite, error, verifying, seconds, enter, leave, revoke, saveChatRequestId };
}
