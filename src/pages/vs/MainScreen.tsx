import { Eye, Pause, Target } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { getParticipantContentDetail } from "@/api/client";
import type { MainAccess } from "@/api/versus";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import Arena from "@/components/vs/Arena";
import { StreamNotice } from "@/components/vs/StreamNotice";
import { useManageProfile } from "@/hooks/useManageProfile";
import { useVersusStream } from "@/hooks/useVersusStream";
import { modeLabel, statusLabel } from "@/lib/versus";

function Screen({ contentCode }: { contentCode: string }) {
  const { account } = useManageProfile();
  const access = useMemo<MainAccess>(() => ({ role: "main", contentCode, userId: account.userId }), [contentCode, account.userId]);
  const { state, phase, error, retry } = useVersusStream(access);
  const [title, setTitle] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void getParticipantContentDetail(contentCode, controller.signal).then((content) => {
      if (!controller.signal.aborted) setTitle(content.title);
    }, () => {});
    return () => controller.abort();
  }, [contentCode]);
  const match = state?.match;
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <span className="inline-flex items-center gap-1.5 font-bold tracking-tight"><Target className="h-4 w-4 text-primary" aria-hidden="true" /> LuckyDrop <span className="ml-2 font-normal text-muted-foreground">VS</span></span>
          <Badge variant="outline" className="gap-1"><Eye className="h-3 w-3" /> 읽기 전용</Badge>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8 sm:py-10">
        <StreamNotice phase={phase} error={error} onRetry={retry} />
        {state && <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">{modeLabel[state.mode]}</p>
              {title && <h1 className="mt-2 break-words text-2xl font-bold sm:text-3xl">{title}</h1>}
            </div>
            <Badge variant="outline">{statusLabel[state.status]}</Badge>
          </div>
          {state.status === "PAUSED" && <p role="status" className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm"><Pause className="h-4 w-4" /> 게임이 중단되었습니다.</p>}
          {state.status === "COMPLETED"
            ? <Card><CardContent className="p-10 text-center">게임이 종료되었습니다.</CardContent></Card>
            : match ? <Arena key={match.matchCode} state={state} match={match} />
            : <Card><CardContent className="p-10 text-center">{state.lobbyOpen ? "참여자가 입장하고 있습니다." : "게임 시작을 기다리고 있습니다."}</CardContent></Card>}
        </>}
      </main>
    </div>
  );
}

export default function MainScreen() {
  const { contentCode = "" } = useParams();
  return <Screen key={contentCode} contentCode={contentCode} />;
}
