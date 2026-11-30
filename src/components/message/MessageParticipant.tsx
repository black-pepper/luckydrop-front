import { useNavigate, useSearchParams } from "react-router-dom";
import ContentStateCard from "@/components/draw/ContentStateCard";
import { MESSAGE_MAX_LENGTH, messagePhaseLabels, validateMessage } from "@/lib/messageDraw";
import { useEffect, useReducer, useState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
  getMessageEntry,
  resetMessageSubmission,
  submitMessage,
  verifyMessageInvitation,
} from "@/api/messageDraw";

function invitationError(result: "invalid" | "expired") {
  return result === "expired"
    ? "만료된 초대 코드예요."
    : "이 이벤트의 초대 코드를 확인해 주세요.";
}

export function MessageParticipant({ contentCode }: { contentCode: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState("");
  const [, refresh] = useReducer((revision) => revision + 1, 0);
  const { length, valid, hasInvalidCharacter } = validateMessage(draft);
  const box = getMessageEntry(contentCode);
  const nextPhaseAt = box?.phase === "scheduled" ? box.event.start
    : box?.phase === "open" ? box.event.end : undefined;

  useEffect(() => {
    if (!nextPhaseAt) return;
    const deadline = Date.parse(nextPhaseAt);
    if (!Number.isFinite(deadline)) return;
    let timer: number;
    function checkPhase() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) refresh();
      else timer = window.setTimeout(checkPhase, Math.min(remaining, 2_147_483_647));
    }
    checkPhase();
    return () => window.clearTimeout(timer);
  }, [nextPhaseAt]);

  if (!box) return <ContentStateCard type="notFound" onHome={() => navigate("/")} />;
  const submission = code ? verifyMessageInvitation(contentCode, code) : null;
  if (!submission || typeof submission === "string") {
    const hint = box.sampleCode
      ? "체험용 초대 코드 " + box.sampleCode
      : "주최자가 공유한 초대 코드를 입력해 주세요.";
    return (
      <>
        <p className="mb-4 text-center text-sm font-bold text-primary">
          메시지 뽑기 ·{" "}
          {messagePhaseLabels[box.phase]}
        </p>
        <CodeInputCard
          title={box.event.title}
          description={box.event.question}
          startAt={box.event.start}
          endAt={box.event.end}
          loading={false}
          error={error || (typeof submission === "string" ? invitationError(submission) : "")}
          initialValue={code || params.get("code") || ""}
          messageHint={hint}
          onSubmit={(raw) => {
            const invitation = raw.toUpperCase();
            const result = verifyMessageInvitation(contentCode, invitation);
            if (typeof result === "string") {
              setError(invitationError(result));
              return;
            }
            setCode(invitation);
            setError("");
            setDraft("");
            setPreview(false);
            refresh();
          }}
        />
      </>
    );
  }
  return (
    <section className="space-y-4">
      <header className="text-center">
        <h1 className="text-2xl font-extrabold">{box.event.title}</h1>
        <p className="mt-2 text-muted-foreground">{box.event.question}</p>
      </header>
      <Card className="space-y-4 p-5 [&_h2]:text-xl [&_h2]:font-bold">
        {box.phase === "scheduled" ? (
          <h2>아직 접수 전이에요</h2>
        ) : submission.submitted ? (
          <>
            <MailCheck className="size-9 text-primary" />
            <h2>메시지를 보냈어요</h2>
            {submission.canRewrite && (
              <AlertDialog key={submission.messageId}>
                <AlertDialogTrigger asChild>
                  <Button>새로 작성하기</Button>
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
                    <AlertDialogAction onClick={() => {
                      if (resetMessageSubmission(contentCode, code, submission.messageId)) {
                        setDraft("");
                        setPreview(false);
                      }
                      refresh();
                    }}>
                      새로 작성하기
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </>
        ) : box.phase === "closed" ? (
          <h2>메시지 접수가 마감됐어요</h2>
        ) : preview ? (
          <>
            <h2>보낼 메시지 미리보기</h2>
            <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-muted p-4 [overflow-wrap:anywhere]">
              {draft}
            </blockquote>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setPreview(false)}>
                다시 작성
              </Button>
              <Button onClick={() => {
                if (submitMessage(contentCode, code, draft)) setDraft("");
                setPreview(false);
              }}>
                메시지 보내기
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2>메시지 작성</h2>
            <p>주최자가 메시지를 읽을 수 있어요. 연락처 등 개인정보는 적지 마세요.</p>
            <label htmlFor="letter">메시지 본문</label>
            <Textarea
              id="letter"
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="기억에 남는 순간을 들려주세요"
            />
            <p className="text-right text-sm" aria-live="polite">
              {length} / {MESSAGE_MAX_LENGTH}자
            </p>
            {!valid && draft && (
              <p role="alert">
                {length > MESSAGE_MAX_LENGTH
                  ? `${MESSAGE_MAX_LENGTH}자 이하로 작성해 주세요.`
                  : hasInvalidCharacter
                    ? "입력할 수 없는 문자가 있어요."
                    : "공백 외에 한 글자 이상 입력해 주세요."}
              </p>
            )}
            <Button disabled={!valid} onClick={() => setPreview(true)}>
              메시지 미리보기
            </Button>
          </>
        )}
      </Card>
    </section>
  );
}
