import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useMatch, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Clock, Loader2, Pause, Send, Trophy, type LucideIcon } from "lucide-react";
import { ApiError, getParticipantContentDetail, verifyInvitation } from "@/api/client";
import { getVersusChatReceipt, isVersusAccessError, sendVersusChat, versusQueryScope, voteVersus, type Match, type ParticipantAccess, type ParticipantState, type Side, type VersusInvitation } from "@/api/versus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BackAction, NewCodeAction, ParticipantCard, ParticipantHeader, ParticipantIcon, PrimaryAction, ResultIcon, ResultSurface, StateText } from "@/components/draw/ParticipantPresentation";
import ParticipantLayout from "@/components/participant/ParticipantLayout";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TallyCards } from "@/components/vs/Arena";
import CodeEntry from "@/components/vs/CodeEntry";
import ResultsView from "@/components/vs/ResultsView";
import { StreamNotice } from "@/components/vs/StreamNotice";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import { useVersusStream } from "@/hooks/useVersusStream";
import { getApiErrorMessage } from "@/lib/apiError";
import { CONTENT_TYPE_LABEL_MAP } from "@/lib/contentTypeConstants";
import { matchProgress, matchTitle, modeLabel, versusPath } from "@/lib/versus";
import { readVersusSession, writeVersusSession } from "@/lib/versusSession";

type Session = { id: string; code: string; detail: VersusInvitation; chatRequestId?: string };
type RefreshState = (revision?: number, signal?: AbortSignal) => Promise<ParticipantState | null>;
type ErrorHandler = (error: unknown) => void;
type PendingReceipt = { requestId: string; onAccepted?: () => void };

function PlayMatch({ access, match, state, active, refresh, onAccessError, onRateLimit, seconds,
  chatSeconds, chatPending, receiptNeedsCheck, receiptMessage, operationRef, onChat }: {
  access: ParticipantAccess; match: Match; state: ParticipantState; active: boolean; refresh: RefreshState;
  onAccessError: ErrorHandler; onRateLimit: ErrorHandler; seconds: number; chatSeconds: number;
  chatPending: boolean; receiptNeedsCheck: boolean; receiptMessage: string;
  operationRef: RefObject<AbortController | null>;
  onChat: (matchCode: string, body: string, onAccepted: () => void) => Promise<void>;
}) {
  const [draft, setDraft] = useState({ body: "" });
  const { body } = draft;
  const [error, setError] = useState("");
  const [voting, setVoting] = useState(false);
  const vote = useRef<AbortController | null>(null);
  useEffect(() => () => {
    const controller = vote.current;
    controller?.abort();
    if (operationRef.current === controller) operationRef.current = null;
  }, [operationRef]);
  const closed = match.phase === "CLOSED";
  const canVote = active && !seconds && !voting && !chatPending;
  const checkingChat = chatPending || receiptNeedsCheck;
  const canChat = active && state.side !== null && state.chatEnabled && !seconds && !chatSeconds && !checkingChat && !voting;

  async function choose(side: Side | null) {
    if (!canVote || operationRef.current || state.side === side) return;
    const controller = new AbortController();
    vote.current = controller;
    operationRef.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    const requestId = crypto.randomUUID();
    setVoting(true);
    setError("");
    try {
      const accepted = await voteVersus(access, match.matchCode, side, state.voteVersion, requestId, signal);
      const current = await refresh(accepted.revision, controller.signal);
      if (!current && !controller.signal.aborted) {
        setError("최신 선택을 불러오지 못했어요. 연결되면 선택이 표시돼요.");
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) onAccessError(failure);
      else if (failure instanceof ApiError && failure.status < 500 && failure.status !== 409) {
        onRateLimit(failure);
        setError(getApiErrorMessage(failure, "선택을 저장하지 못했어요."));
      } else {
        const current = await refresh(undefined, controller.signal);
        if (controller.signal.aborted) return;
        if (!current) {
          setError("선택을 확인하지 못했어요. 연결되면 최신 선택이 표시돼요.");
        } else if (current.currentMatchCode !== match.matchCode || current.match?.phase !== "OPEN") {
          setError("대결 상태가 바뀌었어요. 현재 화면을 확인해 주세요.");
        } else if (current.voteVersion > state.voteVersion && current.lastRequestId === requestId) {
          setError("");
        } else {
          setError("최신 선택을 확인했어요. 필요하면 다시 선택해 주세요.");
        }
      }
    } finally {
      vote.current = null;
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setVoting(false);
    }
  }

  function submitChat(event: React.FormEvent) {
    event.preventDefault();
    if (!canChat || operationRef.current || !body.trim()) return;
    void onChat(match.matchCode, body.trim(), () => {
      setDraft((current) => current === draft ? { body: "" } : current);
    });
  }

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-wrap justify-between gap-2">
          <Badge variant="outline">{matchProgress(state.mode, match)}</Badge>
          <Badge variant="secondary">{closed ? "투표 마감" : state.status === "PAUSED" ? "중단" : "투표 진행 중"}</Badge>
        </div>
        <h2 className="[overflow-wrap:anywhere] text-center text-xl font-extrabold leading-relaxed">{matchTitle(state.mode, match)}</h2>
        {closed && state.finalTally ? (
          <ResultSurface>
            <p className="text-sm font-semibold">이번 대결 결과</p>
            <TallyCards match={match} tally={state.finalTally} />
            <p className="mt-3 text-center text-xs text-muted-foreground">다음 대결이 시작되면 화면이 자동으로 바뀌어요.</p>
          </ResultSurface>
        ) : <>
          <div className="grid grid-cols-2 gap-3">
            {(["A", "B"] as const).map((side) => <button key={side} type="button" disabled={!canVote}
              aria-pressed={state.side === side} onClick={() => void choose(side)}
              className={`min-h-36 min-w-0 rounded-2xl border-2 p-4 text-left focus-visible:ring-2 focus-visible:ring-ring sm:p-5 ${state.side === side ? "border-primary" : "border-transparent"} ${side === "A" ? "bg-primary/10" : "bg-secondary/25"}`}>
              <span className="text-xs text-muted-foreground">선택 {side}</span>
              <p className="mt-3 [overflow-wrap:anywhere] font-bold">{side === "A" ? match.a : match.b}</p>
              <span className={`mt-4 flex items-center gap-1 text-xs font-semibold ${state.side === side ? "" : "invisible"}`}><Check className="h-3 w-3" /> 내 선택</span>
            </button>)}
          </div>
          <p role="status" className="mt-5 text-center text-sm">{voting ? "선택 확인 중" : state.side ? `지금은 ${state.side}를 선택했어요.` : "두 선택지 중 하나를 골라 주세요."}</p>
          <Button variant="ghost" disabled={state.side === null || !canVote} className="mt-2 w-full" onClick={() => void choose(null)}>선택 취소</Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">마감 전까지 선택을 바꿀 수 있어요.</p>
        </>}
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
      {match.phase === "OPEN" && (
        <form className="space-y-3 border-t pt-5" onSubmit={submitChat}>
          <Label htmlFor="vs-chat">내 선택에 한마디</Label>
          <Textarea id="vs-chat" className="min-h-24 resize-none rounded-2xl bg-card px-4 py-3 text-base" value={body} maxLength={80}
            disabled={!active || state.side === null || !state.chatEnabled || checkingChat || voting}
            onChange={(event) => setDraft({ body: event.target.value })}
            placeholder={!state.chatEnabled ? "주최자가 채팅을 잠시 멈췄어요" : state.side ? "이 선택을 고른 이유가 있나요?" : "먼저 선택해 주세요"} />
          <p className="text-right text-sm text-muted-foreground">{body.length} / 80자 · 3초 간격</p>
          <PrimaryAction className="flex items-center justify-center gap-2" disabled={!canChat || !body.trim()} type="submit">
            <Send aria-hidden="true" className="h-4 w-4" />
            {checkingChat ? "전송 확인 중" : Math.max(chatSeconds, seconds) ? `${Math.max(chatSeconds, seconds)}초 후 전송` : "전송"}
          </PrimaryAction>
        </form>
      )}
      {receiptMessage && <p role="status" className="mt-3 text-sm">{receiptMessage}</p>}
    </>
  );
}

function PlayState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <ParticipantIcon>
        <Icon aria-hidden="true" className="h-10 w-10 text-primary" />
      </ParticipantIcon>
      <StateText>
        <h2 className="text-xl font-extrabold text-foreground">{title}</h2>
        {children}
      </StateText>
    </div>
  );
}

function Joined({ access, nickname, title, mode, results, initialRequestId, onLeave, onRevoked }: {
  access: ParticipantAccess; nickname: string; title: string; mode: VersusInvitation["mode"];
  results: boolean; initialRequestId?: string;
  onLeave: () => void; onRevoked: ErrorHandler;
}) {
  const stream = useVersusStream(access, !results);
  const { state, phase, error, retry, refresh, reportAccessError } = stream;
  const { seconds, onRateLimit } = useVersusCooldown();
  const { seconds: chatSeconds, deferUntil, onRateLimit: onChatRateLimit } = useVersusCooldown();
  const [receiptMessage, setReceiptMessage] = useState("");
  const [chatPending, setChatPending] = useState(false);
  const [receiptNeedsCheck, setReceiptNeedsCheck] = useState(Boolean(initialRequestId));
  const pendingReceipt = useRef<PendingReceipt | undefined>(initialRequestId ? { requestId: initialRequestId } : undefined);
  const operationRef = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const contentCode = access.contentCode;
  const path = versusPath(contentCode);

  useEffect(() => () => {
    operationRef.current?.abort();
    const queryKey = versusQueryScope(access);
    void queryClient.cancelQueries({ queryKey });
    queryClient.removeQueries({ queryKey });
  }, [access, queryClient]);
  useEffect(() => {
    if (phase === "denied") onRevoked(error);
  }, [phase, error, onRevoked]);

  const storeRequest = useCallback((pending?: PendingReceipt) => {
    pendingReceipt.current = pending;
    writeVersusSession(contentCode, { code: access.invitationCode, chatRequestId: pending?.requestId });
    setReceiptNeedsCheck(Boolean(pending));
  }, [access.invitationCode, contentCode]);

  const checkReceipt = useCallback(async (pending: PendingReceipt, controller: AbortController) => {
    try {
      const receipt = await getVersusChatReceipt(access, pending.requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
      if (controller.signal.aborted) return;
      storeRequest(undefined);
      if (receipt.accepted) pending.onAccepted?.();
      setReceiptMessage(receipt.accepted ? "이야기를 보냈어요." : "전송을 확인하지 못했어요. 다시 보내려면 전송 버튼을 눌러 주세요.");
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) reportAccessError(failure);
      onRateLimit(failure);
      setReceiptNeedsCheck(true);
      setReceiptMessage("전송 여부를 확인하지 못했어요.");
    }
  }, [access, reportAccessError, onRateLimit, storeRequest]);

  const recoverReceipt = useCallback(async () => {
    const pending = pendingReceipt.current;
    if (!pending || operationRef.current || seconds) return;
    const controller = new AbortController();
    operationRef.current = controller;
    setChatPending(true);
    try {
      await checkReceipt(pending, controller);
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setChatPending(false);
    }
  }, [checkReceipt, seconds]);

  useEffect(() => {
    if (initialRequestId && (phase === "connected" || phase === "completed" || phase === "waiting" || phase === "idle")) void recoverReceipt();
  }, [initialRequestId, phase, recoverReceipt]);

  async function chat(matchCode: string, body: string, onAccepted: () => void) {
    if (operationRef.current || pendingReceipt.current || seconds || chatSeconds || phase !== "connected") return;
    const controller = new AbortController();
    operationRef.current = controller;
    const requestId = crypto.randomUUID();
    const pending = { requestId, onAccepted };
    storeRequest(pending);
    setChatPending(true);
    setReceiptMessage("");
    try {
      const accepted = await sendVersusChat(access, matchCode, body, requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted) return;
      storeRequest(undefined);
      deferUntil(Date.parse(accepted.acceptedAt) + 3000);
      setReceiptMessage("이야기를 보냈어요.");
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
        setReceiptMessage(failure.errorCode === "VERSUS_CHAT_RATE_LIMIT"
          ? "전송 간격이 지나면 다시 보내 주세요."
          : getApiErrorMessage(failure, "이야기를 보내지 못했어요."));
        return;
      }
      await checkReceipt(pending, controller);
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setChatPending(false);
    }
  }

  const leave = () => {
    operationRef.current?.abort();
    onLeave();
  };

  if (phase === "denied") return <ParticipantCard><StreamNotice phase={phase} error={error} onRetry={retry} participant /></ParticipantCard>;

  return (
    <section className="flex flex-col items-center gap-5 w-full">
      <ParticipantCard>
        <ParticipantHeader userName={state?.nickname ?? nickname} />
        <StateText>
          <p className="text-sm text-muted-foreground">{modeLabel[mode]}</p>
          {title && <h1 className="text-xl font-extrabold text-card-foreground [overflow-wrap:anywhere]">{title}</h1>}
        </StateText>
        {phase === "reconnecting" && (
          <PlayState icon={Loader2} title="다시 연결하는 중">
            <StreamNotice phase={phase} error={error} onRetry={retry} participant />
            <p className="text-sm text-muted-foreground">선택은 유지돼요. 연결되면 현재 대결로 돌아가요.</p>
          </PlayState>
        )}
        {phase === "connecting" && (
          <PlayState icon={Loader2} title="게임에 입장하는 중">
            <StreamNotice phase={phase} error={error} onRetry={retry} participant />
          </PlayState>
        )}
        {phase === "waiting" && !results && (
          <PlayState icon={Clock} title="대기실이 열리기를 기다려요">
            <StreamNotice phase={phase} error={error} onRetry={retry} participant />
          </PlayState>
        )}
        {phase === "completed" && !results && (
          <>
            <ResultSurface>
              <ResultIcon icon={Trophy} />
              <h2 className="text-xl font-extrabold text-card-foreground">게임이 끝났어요</h2>
              <p className="text-sm text-muted-foreground">확정된 대결 결과와 이야기를 확인해 보세요.</p>
            </ResultSurface>
            <PrimaryAction asChild className="flex items-center justify-center"><Link to={`${path}/results`}>결과 보기</Link></PrimaryAction>
          </>
        )}
        {results && state && state.status !== "COMPLETED" && <p className="text-sm text-muted-foreground">게임이 끝나면 결과를 볼 수 있어요.</p>}
        {!results && state?.status === "READY" && phase === "connected" && (
          <PlayState icon={Clock} title="게임 시작을 기다려요">
            <p className="text-sm text-muted-foreground">입장했어요. 주최자가 시작하면 대결이 표시돼요.</p>
          </PlayState>
        )}
        {!results && state?.status === "PAUSED" && (
          <div role="status" className="flex gap-3 rounded-2xl bg-muted/60 px-4 py-3">
            <Pause aria-hidden="true" className="h-5 w-5 shrink-0" />
            <StateText>
              <p className="text-sm font-semibold">게임이 잠시 중단되었어요</p>
              <p className="text-sm text-muted-foreground">선택은 유지돼요. 재개를 기다려 주세요.</p>
            </StateText>
          </div>
        )}
        {!results && state?.match && state.status !== "COMPLETED" && (
          <PlayMatch key={state.match.matchCode} access={access} match={state.match} state={state}
            active={phase === "connected" && state.status === "IN_PROGRESS" && state.match.phase === "OPEN"}
            refresh={refresh} onAccessError={reportAccessError} onRateLimit={onRateLimit} seconds={seconds} chatSeconds={chatSeconds}
            chatPending={chatPending} receiptNeedsCheck={receiptNeedsCheck} receiptMessage={receiptMessage}
            operationRef={operationRef} onChat={chat} />
        )}
        {receiptMessage && !state?.match && <p role="status" className="text-sm">{receiptMessage}</p>}
        {receiptNeedsCheck && !chatPending && <Button variant="outline" disabled={seconds > 0} onClick={() => void recoverReceipt()}>전송 여부 다시 확인</Button>}
      </ParticipantCard>
      {results && phase === "completed" && (
        <ResultsView access={access} onFailure={onRevoked} onRateLimit={onRateLimit} coolingDown={seconds > 0} />
      )}
      {results && (
        <BackAction asChild>
          <Link to={path}><ArrowLeft aria-hidden="true" className="h-4 w-4" /> 돌아가기</Link>
        </BackAction>
      )}
      <NewCodeAction onClick={leave} />
    </section>
  );
}

function ParticipantPage({ contentCode }: { contentCode: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const results = Boolean(useMatch("/vs/:contentCode/results"));
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get("code") ?? "");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [verifying, setVerifying] = useState(false);
  const verification = useRef<AbortController | null>(null);
  const { seconds, onRateLimit } = useVersusCooldown();
  const access = useMemo<ParticipantAccess | null>(() => session ? {
    role: "participant", contentCode, invitationCode: session.code, sessionId: session.id,
  } : null, [contentCode, session]);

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
    const controller = new AbortController();
    void getParticipantContentDetail(contentCode, controller.signal).then((content) => {
      if (!controller.signal.aborted && content.type === "VERSUS") setTitle(content.title);
    }, () => {});
    return () => controller.abort();
  }, [contentCode]);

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

  return (
    <ParticipantLayout wide={Boolean(access)}>
      {access && session
        ? <Joined key={access.sessionId} access={access} nickname={session.detail.nickname} title={title} mode={session.detail.mode} results={results}
            initialRequestId={session.chatRequestId} onLeave={leave} onRevoked={revoke} />
        : <CodeEntry key={invite} title={title} initialCode={invite} error={error} pending={verifying} seconds={seconds} onEnter={(code) => { if (!seconds) void verify(code); }} />}
    </ParticipantLayout>
  );
}

export default function Participant() {
  const { contentCode = "" } = useParams();
  return <ParticipantPage key={contentCode} contentCode={contentCode} />;
}
