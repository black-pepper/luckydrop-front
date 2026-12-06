import { useLocation, useNavigate } from "react-router-dom";
import ContentStateCard from "@/components/draw/ContentStateCard";
import { isUncertainWrite, MESSAGE_MAX_LENGTH, messageError, messagePhase, messagePhaseLabels, validateMessage } from "@/lib/messageDraw";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getParticipantContentDetail } from "@/api/client";
import type { MessageAccessResponse, ParticipantContentDetailResponse } from "@/api/types";
import { useMessagePeriod } from "@/hooks/useMessagePeriod";
import { Archive, Clock, Mail, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import CodeInputCard from "@/components/draw/CodeInputCard";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  resetMessageSubmission,
  submitMessage,
  verifyMessageInvitation,
} from "@/api/messageDraw";

export function MessageParticipant({ content: initialContent }: {
  content: ParticipantContentDetailResponse;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [sharedCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get("code")
    ?? new URLSearchParams(location.search).get("code") ?? "");
  const [content, setContent] = useState(initialContent);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [contentError, setContentError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState("");
  const [submission, setSubmission] = useState<MessageAccessResponse | null>(null);
  const inFlight = useRef(false);
  const refreshVersion = useRef(0);
  const stageRef = useRef<HTMLElement>(null);
  const { length, valid, hasInvalidCharacter } = validateMessage(draft);
  useEffect(() => {
    if (submission) stageRef.current?.querySelector<HTMLElement>("[data-stage-heading]")?.focus();
  }, [submission, preview, content.submissionStatus]);

  const contentCode = content.code;
  const status = content.submissionStatus;

  useEffect(() => {
    if (!sharedCode) return;
    const search = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    const hasCode = search.has("code") || hash.has("code");
    if (!hasCode) return;
    search.delete("code");
    hash.delete("code");
    navigate({ pathname: location.pathname, search: search.toString(), hash: hash.toString() }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate, sharedCode]);

  const refreshContent = useCallback(async () => {
    const version = ++refreshVersion.current;
    setRefreshing(true);
    try {
      const next = await getParticipantContentDetail(contentCode);
      if (version !== refreshVersion.current) return;
      setContent(next);
      setContentError("");
    } catch (error) {
      if (version === refreshVersion.current) {
        setContentError(messageError(error, "접수 상태를 불러오지 못했어요."));
      }
    } finally {
      if (version === refreshVersion.current) setRefreshing(false);
    }
  }, [contentCode]);

  const refreshAtBoundary = useCallback(() => {
    if (content.submissionStatus === "SCHEDULED" || content.submissionStatus === "OPEN") void refreshContent();
  }, [content, refreshContent]);
  useMessagePeriod(status === "SCHEDULED" ? content.startAt : status === "OPEN" ? content.endAt : null, refreshAtBoundary);

  async function verify(invitation: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await verifyMessageInvitation(contentCode, invitation);
      if (invitation !== code) {
        setDraft("");
        setPreview(false);
      }
      setCode(invitation);
      setSubmission(result);
    } catch (error) {
      setError(messageError(error, "초대 코드를 확인하지 못했어요. 다시 시도해 주세요."));
      if (error instanceof ApiError && error.status === 400) await refreshContent();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save(messageId?: number) {
    if (inFlight.current || status !== "OPEN" || refreshing || contentError) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = messageId === undefined
        ? await submitMessage(contentCode, code, draft)
        : await resetMessageSubmission(contentCode, code, messageId);
      setSubmission(result);
      setDraft("");
      setPreview(false);
    } catch (error) {
      const uncertain = isUncertainWrite(error);
      setError(messageError(error, uncertain ? "요청 결과를 확인하지 못했어요." : "메시지 요청을 처리하지 못했어요."));
      // Validation failures leave the current draft and submission state intact.
      if (error instanceof ApiError && error.errorCode === "VALIDATION_FAILED") return;
      const refresh = refreshContent();
      try {
        const current = await verifyMessageInvitation(contentCode, code);
        setSubmission(current);
        if (current.submitted || messageId !== undefined) {
          setDraft("");
          setPreview(false);
        }
      } catch (recoveryError) {
        setSubmission(null);
        setError(messageError(recoveryError, "제출 상태를 확인하려면 초대 코드를 다시 확인해 주세요."));
      }
      await refresh;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!status) return <ContentStateCard type="error" onHome={() => navigate("/")} />;
  const phase = messagePhase(status);
  const pending = busy || refreshing;
  const actionsDisabled = pending || Boolean(contentError);
  const statusFeedback = contentError && (
    <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">{contentError}</p>
      <Button variant="outline" disabled={pending} onClick={refreshContent}>접수 상태 다시 확인</Button>
    </div>
  );

  if (!submission) {
    return (
      <>
        {status !== "OPEN" && (
          <p className="mb-4 text-center text-sm font-bold text-primary">
            메시지 뽑기 · {messagePhaseLabels[phase]}
          </p>
        )}
        <CodeInputCard
          title={content.title}
          description={content.description}
          startAt={content.startAt}
          endAt={content.endAt}
          loading={busy}
          error={error}
          initialValue={code || sharedCode}
          messageHint={"주최자가 공유한 초대 코드를 입력해 주세요."}
          onSubmit={verify}
        />
        {statusFeedback}
      </>
    );
  }
  const isScheduled = status === "SCHEDULED";
  const StateIcon = isScheduled ? Clock : Archive;
  const primaryActionClass = "w-full h-14 rounded-2xl bg-primary text-primary-foreground font-bold text-lg shadow-[var(--shadow-soft)] hover:brightness-105 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none transition-all";

  return (
    <section ref={stageRef} className="animate-bounce-in flex flex-col items-center gap-5 w-full max-w-sm mx-auto">
      <header className="w-full text-center space-y-2 [overflow-wrap:anywhere]">
        {status !== "OPEN" && (
          <p className="text-sm font-bold text-primary">메시지 뽑기 · {messagePhaseLabels[phase]}</p>
        )}
        <h1 className="text-2xl font-extrabold text-foreground">{content.title}</h1>
        {content.description && <p className="text-muted-foreground text-sm">{content.description}</p>}
      </header>

      {submission.submitted ? (
        <>
          <div className="animate-bounce-in w-full rounded-2xl bg-gradient-to-br from-mint/30 to-sky/30 p-6 shadow-[var(--shadow-card)] text-center space-y-4">
            <div className="animate-pop text-6xl py-2" aria-hidden="true">🎊</div>
            <h2 tabIndex={-1} data-stage-heading className="animate-pop text-xl font-extrabold text-card-foreground">
              메시지를 보냈어요
            </h2>
            <p className="text-sm text-muted-foreground">작성한 메시지는 주최자가 읽을 수 있어요.</p>
          </div>
          {submission.canRewrite && status === "OPEN" && !refreshing && !contentError && (
            <AlertDialog key={submission.messageId}>
              <AlertDialogTrigger asChild>
                <button type="button" className={primaryActionClass} disabled={actionsDisabled}>새로 작성하기</button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>메시지를 새로 작성할까요?</AlertDialogTitle>
                  <AlertDialogDescription>
                    새로 작성하면 기존에 보낸 메시지는 삭제되며 복구할 수 없습니다.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>취소</AlertDialogCancel>
                  <AlertDialogAction disabled={actionsDisabled} onClick={() => void save(submission.messageId)}>
                    새로 작성하기
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </>
      ) : status === "SCHEDULED" || status === "CLOSED" ? (
        <div className="animate-bounce-in flex flex-col items-center gap-6 w-full max-w-sm mx-auto text-center">
          <div className="animate-float" aria-hidden="true">
            <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
              <StateIcon className="w-10 h-10 text-primary" />
            </div>
          </div>
          <div className="space-y-2">
            <h2 tabIndex={-1} data-stage-heading className="text-2xl font-extrabold text-foreground">
              {isScheduled ? "아직 접수 전이에요" : "메시지 접수가 마감됐어요"}
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {isScheduled ? "접수가 시작되면 이 링크에서 메시지를 작성할 수 있어요." : "이 이벤트에는 더 이상 메시지를 보낼 수 없어요."}
            </p>
          </div>
        </div>
      ) : preview ? (
        <>
          <div className="animate-bounce-in w-full rounded-2xl bg-gradient-to-br from-mint/30 to-sky/30 p-6 shadow-[var(--shadow-card)] text-center space-y-4">
            <div className="flex justify-center" aria-hidden="true">
              <div className="animate-pop w-14 h-14 rounded-2xl bg-card/80 flex items-center justify-center">
                <Sparkles className="w-7 h-7 text-primary" />
              </div>
            </div>
            <h2 tabIndex={-1} data-stage-heading className="animate-pop text-xl font-extrabold text-card-foreground">
              보낼 메시지 미리보기
            </h2>
            <blockquote className="min-h-32 whitespace-pre-wrap rounded-2xl bg-card/80 p-4 text-start text-sm leading-relaxed [overflow-wrap:anywhere]">
              {draft}
            </blockquote>
          </div>
          <div className="w-full space-y-2">
            <button type="button" className="w-full h-12 rounded-2xl bg-primary/10 text-primary font-semibold hover:bg-primary/20 disabled:opacity-50 disabled:pointer-events-none transition-all" disabled={pending} onClick={() => setPreview(false)}>
              다시 작성
            </button>
            <button type="button" className={primaryActionClass} disabled={actionsDisabled || !valid} onClick={() => void save()}>
              메시지 보내기
            </button>
          </div>
        </>
      ) : (
        <div className="animate-bounce-in w-full rounded-2xl bg-card p-6 shadow-[var(--shadow-card)] space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-lemon/60 flex items-center justify-center text-2xl" aria-hidden="true">🎀</div>
            <h2 tabIndex={-1} data-stage-heading className="text-xl font-extrabold text-card-foreground">메시지 작성</h2>
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-peach/40 px-4 py-3">
            <Mail className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
            <p id="letter-guidance" className="text-sm font-semibold leading-relaxed text-card-foreground">
              주최자가 메시지를 읽을 수 있어요. 연락처 등 개인정보는 적지 마세요.
            </p>
          </div>
          <div className="space-y-2 rounded-2xl bg-lavender/30 p-3">
            <label htmlFor="letter" className="block text-sm font-bold">메시지 본문</label>
            <Textarea
              id="letter"
              aria-describedby="letter-guidance"
              className="min-h-40 resize-y rounded-2xl bg-card p-4 text-base leading-relaxed"
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="기억에 남는 순간을 들려주세요"
            />
            <p className="text-right text-sm text-muted-foreground" aria-live="polite">
              {length} / {MESSAGE_MAX_LENGTH}자
            </p>
          </div>
          {!valid && draft && (
            <p role="alert" className="text-sm text-destructive">
              {length > MESSAGE_MAX_LENGTH
                ? `${MESSAGE_MAX_LENGTH}자 이하로 작성해 주세요.`
                : hasInvalidCharacter
                  ? "입력할 수 없는 문자가 있어요."
                  : "공백 외에 한 글자 이상 입력해 주세요."}
            </p>
          )}
          <button type="button" className={primaryActionClass} disabled={!valid || actionsDisabled} onClick={() => setPreview(true)}>
            메시지 미리보기
          </button>
        </div>
      )}

      {(error || contentError) && (
        <div className="w-full space-y-2">
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {statusFeedback}
        </div>
      )}
    </section>
  );
}
