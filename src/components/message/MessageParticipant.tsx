import { ParticipantCard, ParticipantHeader, ParticipantIcon, PrimaryAction, ResultIcon, ResultSurface, StateText } from "@/components/draw/ParticipantPresentation";
import { useLocation, useNavigate } from "react-router-dom";
import ContentStateCard from "@/components/draw/ContentStateCard";
import { isUncertainWrite, getApiErrorMessage } from "@/lib/apiError";
import { MESSAGE_MAX_LENGTH, messagePhase, messagePhaseLabels, validateMessage } from "@/lib/messageDraw";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getParticipantContentDetail, verifyInvitation } from "@/api/client";
import type { MessageSubmissionResponse, ParticipantContentDetailResponse } from "@/api/types";
import { useMessagePeriod } from "@/hooks/useMessagePeriod";
import { Archive, Check, Clock, Mail, MailCheck, Sparkles } from "lucide-react";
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
} from "@/api/messageDraw";

async function verifyMessage(contentCode: string, invitationCode: string) {
  const response = await verifyInvitation(contentCode, invitationCode);
  if (response.type !== "MESSAGE") throw new Error("Unexpected invitation type");
  return response.detail;
}

const stageDetails = {
  compose: {
    Icon: Mail,
    title: "메시지 작성",
    description: "주최자가 메시지를 읽을 수 있어요. 연락처 등 개인정보는 적지 마세요.",
  },
  preview: { Icon: Sparkles, title: "메시지 미리보기" },
  complete: { Icon: Check, title: "메시지를 보냈어요", description: "작성한 메시지는 주최자가 읽을 수 있어요." },
  scheduled: {
    Icon: Clock,
    title: "아직 접수 전이에요",
    description: "접수가 시작되면 이 링크에서 메시지를 작성할 수 있어요.",
  },
  closed: {
    Icon: Archive,
    title: "메시지 접수가 마감됐어요",
    description: "이 이벤트에는 더 이상 메시지를 보낼 수 없어요.",
  },
} as const;


export function MessageParticipant({ content: initialContent }: {
  content: Extract<ParticipantContentDetailResponse, { type: "MESSAGE" }>;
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
  const [submission, setSubmission] = useState<MessageSubmissionResponse | null>(null);
  const inFlight = useRef(false);
  const refreshVersion = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { length, valid, hasInvalidCharacter } = validateMessage(draft);

  const contentCode = content.code;
  const status = content.submissionStatus;
  let stage: keyof typeof stageDetails | null = null;
  if (submission && status) {
    if (submission.submitted) stage = "complete";
    else if (status === "SCHEDULED") stage = "scheduled";
    else if (status === "CLOSED") stage = "closed";
    else stage = preview ? "preview" : "compose";
  }

  useEffect(() => {
    if (stage) headingRef.current?.focus({ preventScroll: true });
  }, [stage]);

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
      if (next.type !== "MESSAGE") throw new Error("Unexpected content type");
      setContent(next);
      setContentError("");
    } catch (error) {
      if (version === refreshVersion.current) {
        setContentError(getApiErrorMessage(error, "접수 상태를 불러오지 못했어요."));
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
      const result = await verifyMessage(contentCode, invitation);
      if (invitation !== code) {
        setDraft("");
        setPreview(false);
      }
      setCode(invitation);
      setSubmission(result);
    } catch (error) {
      setError(getApiErrorMessage(error, "초대 코드를 확인하지 못했어요. 다시 시도해 주세요."));
      if (error instanceof ApiError && error.status === 400) await refreshContent();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save(messageId?: number) {
    if (inFlight.current || status !== "OPEN" || refreshing || contentError) return;
    if (messageId === undefined ? !valid : !Number.isSafeInteger(messageId) || messageId <= 0) return;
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
      setError(getApiErrorMessage(error, uncertain ? "요청 결과를 확인하지 못했어요." : "메시지 요청을 처리하지 못했어요."));
      // Validation failures leave the current draft and submission state intact.
      if (error instanceof ApiError && error.errorCode === "VALIDATION_FAILED") return;
      const refresh = refreshContent();
      try {
        const current = await verifyMessage(contentCode, code);
        setSubmission(current);
        if (current.submitted || messageId !== undefined) {
          setDraft("");
          setPreview(false);
        }
      } catch (recoveryError) {
        setSubmission(null);
        setError(getApiErrorMessage(recoveryError, "제출 상태를 확인하려면 초대 코드를 다시 확인해 주세요."));
      }
      await refresh;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!status) return <ContentStateCard type="error" onHome={() => navigate("/")} />;
  const pending = busy || refreshing;
  const actionsDisabled = pending || Boolean(contentError);
  const messageStatus = status === "OPEN" ? undefined : messagePhaseLabels[messagePhase(status)];
  const statusFeedback = contentError && (
    <div className="space-y-2">
      <p id="message-status-error" role="alert" className="text-sm text-destructive">{contentError}</p>
      <Button variant="outline" disabled={pending} onClick={refreshContent}>접수 상태 다시 확인</Button>
    </div>
  );

  if (!submission || !stage) {
    return (
      <>
        <CodeInputCard
          title={content.title}
          description={content.description}
          startAt={content.startAt}
          endAt={content.endAt}
          loading={busy}
          error={error}
          initialValue={code || sharedCode}
          messageHint="주최자가 공유한 초대 코드를 입력해 주세요."
          messageStatus={messageStatus}
          onSubmit={verify}
        />
        {statusFeedback && <div className="mt-3">{statusFeedback}</div>}
      </>
    );
  }

  const details = stageDetails[stage];
  const { Icon, title } = details;
  const canRewrite = submission.canRewrite && status === "OPEN" && !refreshing && !contentError;
  const draftError = !valid && Boolean(draft);
  const actionFeedback = (error || contentError) && (
    <div className="space-y-2">
      {error && <p id="message-action-error" role="alert" className="text-sm text-destructive">{error}</p>}
      {statusFeedback}
    </div>
  );
  const actionErrorIds = [error && "message-action-error", contentError && "message-status-error"].filter(Boolean).join(" ") || undefined;

  return (
    <section className="animate-bounce-in max-sm:animate-none! motion-reduce:animate-none! flex flex-col items-center gap-6 w-full">
      {(stage === "scheduled" || stage === "closed") && (
        <>
          <ParticipantIcon reduceMotion>
            <Icon aria-hidden="true" className="w-10 h-10 text-primary" />
          </ParticipantIcon>
          <div className="w-full text-center">
            <StateText>
              <h2 ref={headingRef} tabIndex={-1} className="text-xl font-extrabold text-foreground focus:outline-none">
                {title}
              </h2>
              <p className="text-sm text-muted-foreground">{stageDetails[stage].description}</p>
            </StateText>
          </div>
        </>
      )}

      {stage === "complete" && (
        <ResultSurface>
          <ResultIcon reduceMotion icon={MailCheck} />
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-xl font-extrabold text-card-foreground animate-pop motion-reduce:animate-none! focus:outline-none"
            style={{ animationDelay: "0.35s", animationFillMode: "backwards" }}
          >
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{stageDetails.complete.description}</p>
          {messageStatus && <p className="text-sm font-semibold text-foreground">{messageStatus}</p>}
        </ResultSurface>
      )}

      {stage === "complete" ? (
        (actionFeedback || canRewrite) && (
          <div className="w-full space-y-3">
            {actionFeedback}
            {canRewrite && (
              <AlertDialog key={submission.messageId}>
                <AlertDialogTrigger asChild>
                  <PrimaryAction type="button" disabled={actionsDisabled} aria-describedby={actionErrorIds}>
                    새로 작성하기
                  </PrimaryAction>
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
          </div>
        )
      ) : stage === "preview" ? (
        <ParticipantCard>
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-extrabold text-card-foreground focus:outline-none">{title}</h2>
          <p className="text-sm text-muted-foreground">보낼 메시지를 확인해 주세요.</p>
          <blockquote className="min-h-32 whitespace-pre-wrap rounded-2xl border border-border bg-muted/60 px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {draft}
          </blockquote>
          <button type="button" className="w-full h-12 rounded-2xl border border-primary/30 bg-primary/10 text-foreground font-semibold hover:bg-primary/20 disabled:opacity-50 disabled:pointer-events-none transition-all" disabled={pending} onClick={() => setPreview(false)}>
            다시 작성
          </button>
          {actionFeedback}
          <PrimaryAction type="button" disabled={actionsDisabled || !valid} aria-describedby={actionErrorIds} onClick={() => void save()}>
            메시지 보내기
          </PrimaryAction>
        </ParticipantCard>
      ) : stage === "compose" ? (
        <ParticipantCard>
          <ParticipantHeader />
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-extrabold text-card-foreground focus:outline-none">{title}</h2>
          <p id="letter-guidance" className="text-sm text-muted-foreground">{stageDetails.compose.description}</p>
          <div className="space-y-2">
            <label htmlFor="letter" className="block text-sm font-bold">메시지 본문</label>
            <Textarea
              id="letter"
              aria-invalid={draftError || undefined}
              aria-describedby={draftError ? "letter-guidance letter-error" : "letter-guidance"}
              className="min-h-40 resize-y rounded-2xl bg-card px-4 py-3 text-base leading-relaxed"
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <p className="text-right text-sm text-muted-foreground" aria-live="polite">
              {length} / {MESSAGE_MAX_LENGTH}자
            </p>
            {draftError && (
              <p id="letter-error" role="alert" className="text-sm text-destructive">
                {length > MESSAGE_MAX_LENGTH
                  ? `${MESSAGE_MAX_LENGTH}자 이하로 작성해 주세요.`
                  : hasInvalidCharacter
                    ? "입력할 수 없는 문자가 있어요."
                    : "공백 외에 한 글자 이상 입력해 주세요."}
              </p>
            )}
          </div>
          {actionFeedback}
          <PrimaryAction type="button" disabled={!valid || actionsDisabled} aria-describedby={actionErrorIds} onClick={() => setPreview(true)}>
            메시지 미리보기
          </PrimaryAction>
        </ParticipantCard>
      ) : actionFeedback && <div className="w-full">{actionFeedback}</div>}
    </section>
  );
}
