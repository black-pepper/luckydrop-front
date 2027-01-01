import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { isVersusAccessError, verifyVersusInvitation, versusQueryScope, type ParticipantAccess, type VersusInvitation } from "@/api/versus";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import { getApiErrorMessage } from "@/lib/apiError";
import { CONTENT_TYPE_LABEL_MAP } from "@/lib/contentTypeConstants";
import { readVersusSession, writeVersusSession } from "@/lib/versusSession";

type Session = { id: string; code: string; detail: VersusInvitation; chatRequestId?: string };
const normalizeCode = (code: string) => code.trim().toUpperCase();

export function useVersusSession(contentCode: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get("code") ?? "");
  const [error, setError] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [verifying, setVerifying] = useState(false);
  const queryClient = useQueryClient();
  const verification = useRef<{ code: string; controller: AbortController } | null>(null);
  const restorationStarted = useRef(false);
  const { seconds, onRateLimit, isCoolingDown } = useVersusCooldown();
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

  const abortVerification = useCallback(() => {
    verification.current?.controller.abort();
    verification.current = null;
  }, []);

  const verify = useCallback(async (input: string, restore = false) => {
    const code = normalizeCode(input);
    if (isCoolingDown() || verification.current?.code === code) return;
    abortVerification();
    if (!/^[A-Z0-9_-]{1,100}$/.test(code)) {
      setVerifying(false);
      setError("초대 코드의 형식을 확인해 주세요.");
      return;
    }
    const controller = new AbortController();
    verification.current = { code, controller };
    setVerifying(true);
    setError("");
    if (!restore) writeVersusSession(contentCode, null);
    try {
      const verified = await verifyVersusInvitation(contentCode, code, controller.signal);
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
      if (verification.current?.controller === controller) {
        verification.current = null;
        setVerifying(false);
      }
    }
  }, [abortVerification, contentCode, isCoolingDown, onRateLimit]);

  useEffect(() => () => {
    if (!verification.current) return;
    abortVerification();
    queueMicrotask(() => {
      if (!verification.current) setVerifying(false);
    });
  }, [abortVerification, contentCode, location.pathname]);

  useEffect(() => {
    const incoming = new URLSearchParams(location.hash.slice(1)).get("code");
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (incoming !== null) {
        restorationStarted.current = true;
        setInvite(incoming);
        if (verification.current?.code !== normalizeCode(incoming)) {
          abortVerification();
          writeVersusSession(contentCode, null);
          setSession(null);
          setVerifying(false);
          if (!isCoolingDown()) setError("");
          void verify(incoming);
        }
        navigate(location.pathname + location.search, { replace: true });
      } else if (!restorationStarted.current) {
        restorationStarted.current = true;
        const stored = readVersusSession(contentCode);
        if (stored) void verify(stored.code, true);
      }
    });
    return () => { cancelled = true; };
  }, [abortVerification, contentCode, isCoolingDown, location.hash, location.pathname, location.search, navigate, verify]);

  const changeCode = (input: string) => {
    if (!verification.current || verification.current.code === normalizeCode(input)) return;
    abortVerification();
    setVerifying(false);
  };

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

  return { access, session, invite, error, verifying, seconds, enter: verify, changeCode, leave, revoke, saveChatRequestId };
}
