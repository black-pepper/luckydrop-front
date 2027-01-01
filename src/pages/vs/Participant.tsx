import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useMatch, useParams } from "react-router-dom";
import { ArrowLeft, Clock, Loader2, Pause, Trophy, type LucideIcon } from "lucide-react";
import { getParticipantContentDetail } from "@/api/client";
import type { ParticipantAccess, VersusInvitation } from "@/api/versus";
import { BackAction, NewCodeAction, ParticipantCard, ParticipantHeader, ParticipantIcon, PrimaryAction, ResultIcon, ResultSurface, StateText } from "@/components/draw/ParticipantPresentation";
import ParticipantLayout from "@/components/participant/ParticipantLayout";
import { Button } from "@/components/ui/button";
import CodeEntry from "@/components/vs/CodeEntry";
import PlayMatch from "@/components/vs/PlayMatch";
import ResultsView from "@/components/vs/ResultsView";
import { StreamNotice } from "@/components/vs/StreamNotice";
import { useVersusPlay } from "@/hooks/useVersusPlay";
import { useVersusSession } from "@/hooks/useVersusSession";
import { useVersusStream } from "@/hooks/useVersusStream";
import { modeLabel, versusPath } from "@/lib/versus";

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

function Joined({ access, nickname, title, mode, results, initialRequestId, saveChatRequestId, onLeave, onRevoked }: {
  access: ParticipantAccess; nickname: string; title: string; mode: VersusInvitation["mode"];
  results: boolean; initialRequestId?: string;
  saveChatRequestId: (requestId?: string) => void;
  onLeave: () => void; onRevoked: (error: unknown) => void;
}) {
  const stream = useVersusStream(access, !results);
  const { state, phase, error, retry } = stream;
  const match = !results && phase !== "denied" && state?.status !== "COMPLETED" ? state?.match : undefined;
  const {
    abortPlay, canVote, voting, voteError, vote, canChat, checkingChat, chatInputDisabled, chatRetryIn, chat, chatPending,
    receiptMessage, receiptNeedsCheck, recoverReceipt, seconds, onRateLimit,
  } = useVersusPlay(access, stream, match, initialRequestId, saveChatRequestId);
  const path = versusPath(access.contentCode);

  useEffect(() => {
    if (phase === "denied") {
      abortPlay();
      onRevoked(error);
    }
  }, [phase, error, abortPlay, onRevoked]);

  const leave = () => {
    abortPlay();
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
        {state && match && (
          <PlayMatch key={match.matchCode} access={access} stream={stream} reconnecting={phase === "reconnecting"} match={match} state={state}
            canVote={canVote} voting={voting} onVote={vote} error={voteError}
            canChat={canChat} checkingChat={checkingChat} chatInputDisabled={chatInputDisabled}
            chatRetryIn={chatRetryIn} receiptMessage={receiptMessage} onChat={chat} />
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
  const results = Boolean(useMatch("/vs/:contentCode/results"));
  const { state } = useLocation();
  const [initialTitle] = useState<string | undefined>(() => typeof state?.versusTitle === "string" ? state.versusTitle : undefined);
  const [title, setTitle] = useState(initialTitle ?? "");
  const { access, session, invite, error, verifying, seconds, enter, changeCode, leave, revoke, saveChatRequestId } =
    useVersusSession(contentCode);

  useEffect(() => {
    if (initialTitle !== undefined) return;
    const controller = new AbortController();
    void getParticipantContentDetail(contentCode, controller.signal).then((content) => {
      if (!controller.signal.aborted && content.type === "VERSUS") setTitle(content.title);
    }, () => {});
    return () => controller.abort();
  }, [contentCode, initialTitle]);

  return (
    <ParticipantLayout wide={Boolean(access)}>
      {access && session
        ? <Joined key={access.sessionId} access={access} nickname={session.detail.nickname} title={title} mode={session.detail.mode} results={results}
            initialRequestId={session.chatRequestId} saveChatRequestId={saveChatRequestId} onLeave={leave} onRevoked={revoke} />
        : <CodeEntry key={invite} title={title} initialCode={invite} error={error} pending={verifying} seconds={seconds} onEnter={enter} onCodeChange={changeCode} />}
    </ParticipantLayout>
  );
}

export default function Participant() {
  const { contentCode = "" } = useParams();
  return <ParticipantPage key={contentCode} contentCode={contentCode} />;
}
