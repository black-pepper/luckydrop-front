import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import type { ManageContentDetailResponse } from "@/api/types";
import { getVersusConfig, isVersusAccessError, versusQueryScope, type HostAccess } from "@/api/versus";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { ContentInfoCard } from "@/components/manage/ContentInfoCard";
import { InvitationCodes } from "@/components/manage/InvitationCodes";
import ManageLayout from "@/components/manage/ManageLayout";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfigError } from "@/components/vs/ConfigFields";
import GameConfig from "@/components/vs/GameConfig";
import RunGame from "@/components/vs/RunGame";
import ResultsView from "@/components/vs/ResultsView";
import { StreamNotice } from "@/components/vs/StreamNotice";
import { useManageProfile } from "@/hooks/useManageProfile";
import { useVersusControl } from "@/hooks/useVersusControl";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import { useVersusStream } from "@/hooks/useVersusStream";
import { getManageApiErrorMessage } from "@/lib/apiError";
import { modeLabel, screenPath, statusLabel, versusPath } from "@/lib/versus";

export default function ManageVs({ content, onUpdated }: {
  content: ManageContentDetailResponse; onUpdated: (content: ManageContentDetailResponse) => void;
}) {
  const { account } = useManageProfile();
  const access = useMemo<HostAccess>(() => ({ role: "host", contentCode: content.code, userId: account.userId }), [content.code, account.userId]);
  const stream = useVersusStream(access);
  const { state, phase, error, retry, refresh, reportAccessError } = stream;
  const { seconds, onRateLimit } = useVersusCooldown();
  const [tab, setTab] = useState("run");
  const [codesVisited, setCodesVisited] = useState(false);
  const configTab = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const queryClient = useQueryClient();
  const path = versusPath(content.code);
  const shareLink = `${location.origin}${path}`;
  const readyWorldCup = state?.mode === "WORLD_CUP" && state.status === "READY";
  // World Cup matches are seeded at start. In READY, only the saved config has the candidates.
  const readConfig = phase !== "denied" && seconds === 0 && (tab === "config" || readyWorldCup);
  const config = useQuery({
    queryKey: [...versusQueryScope(access), "config"],
    queryFn: ({ signal }) => getVersusConfig(access, signal),
    retry: false,
    enabled: readConfig,
  });
  const configVersion = config.data?.controlVersion;
  const controlVersion = state?.controlVersion;
  const reloadConfig = config.refetch;
  useEffect(() => {
    if (readConfig && controlVersion !== undefined && configVersion !== undefined && controlVersion > configVersion) {
      void reloadConfig();
    }
  }, [readConfig, controlVersion, configVersion, reloadConfig]);
  useEffect(() => {
    if (!config.error) return;
    onRateLimit(config.error);
    if (isVersusAccessError(config.error)) reportAccessError(config.error);
  }, [config.error, onRateLimit, reportAccessError]);

  const checkingCandidates = readyWorldCup && (
    config.isError || config.data?.mode !== "WORLD_CUP" || configVersion !== controlVersion
  );
  const needsQuestions = state?.mode === "BALANCE" && state.status === "READY" && state.schedule.length === 0;
  const needsCandidates = readyWorldCup && config.data?.mode === "WORLD_CUP" && config.data.candidates.length < 2;
  const blockedBeforeStart = checkingCandidates || needsQuestions || needsCandidates;
  const { commandError, disabled, confirm, setConfirm, execute, choose, toggleChat, hideChat } =
    useVersusControl(access, account.signal, stream, seconds > 0, blockedBeforeStart, onRateLimit);
  const canEdit = !disabled && state?.status === "READY" && !state.lobbyOpen;
  let setup: ReactNode;
  if (checkingCandidates) {
    setup = config.isError ? (
      <div className="space-y-3">
        <ConfigError message={getManageApiErrorMessage(config.error, "게임 구성을 불러오지 못했습니다.")} />
        <Button variant="outline" disabled={seconds > 0 || config.isFetching} onClick={() => void reloadConfig()}>다시 불러오기</Button>
      </div>
    ) : <p role="status" className="text-sm text-muted-foreground">게임 구성 확인 중</p>;
  } else if (needsQuestions || needsCandidates) {
    setup = <>
      <p className="text-sm text-muted-foreground">{needsQuestions
        ? "대기실을 열려면 먼저 질문과 선택지를 저장해 주세요."
        : "대기실을 열려면 먼저 후보를 2명 이상 저장해 주세요."}</p>
      <Button onClick={() => { setTab("config"); configTab.current?.focus(); }}>게임 구성으로 이동</Button>
    </>;
  }

  const clearQueries = useCallback(() => {
    const queryKey = versusQueryScope(access);
    void queryClient.cancelQueries({ queryKey });
    queryClient.removeQueries({ queryKey });
  }, [access, queryClient]);
  useEffect(() => clearQueries, [clearQueries]);
  useEffect(() => {
    if (phase === "denied") clearQueries();
  }, [phase, clearQueries]);

  const configurationChanged = useCallback(() => { void refresh(); }, [refresh]);

  return (
    <ManageLayout>
      {phase === "denied" ? <StreamNotice phase={phase} error={error} onRetry={retry} /> : <>
        <ContentDetailHeader title={content.title} type={content.type} code={content.code} sharePath={path} shareLink={shareLink}
          copied={copied} onCopy={() => {
            void navigator.clipboard.writeText(shareLink).then(() => { setCopied(true); setCopyError(""); }, () => {
              setCopyError("링크를 복사하지 못했습니다.");
            });
          }} />
        <ConfigError message={copyError} />
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {state && <><Badge variant="outline">{modeLabel[state.mode]}</Badge><Badge variant="secondary">{statusLabel[state.status]}</Badge></>}
          </div>
          <Button variant="outline" asChild><Link to={screenPath(content.code)} target="_blank" rel="noopener"><ExternalLink /> 메인 화면 열기</Link></Button>
        </div>
        <div className="mb-3"><StreamNotice phase={phase} error={error} onRetry={retry} /></div>
        <Tabs value={tab} onValueChange={(next) => {
          setTab(next);
          if (next === "codes") setCodesVisited(true);
        }}>
          <TabsList className="mb-4 h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="run">진행</TabsTrigger>
            <TabsTrigger value="basic">기본 정보</TabsTrigger>
            <TabsTrigger ref={configTab} value="config">게임 구성</TabsTrigger>
            <TabsTrigger value="codes">초대 코드</TabsTrigger>
            <TabsTrigger value="results">결과</TabsTrigger>
          </TabsList>
          <TabsContent value="run" className="space-y-5">
            {state && <RunGame state={state} disabled={disabled} setup={setup} onControl={choose} error={commandError}
              onChat={toggleChat} onHide={hideChat} />}
            {seconds > 0 && <p className="text-sm text-muted-foreground">{seconds}초 후 다시 시도해 주세요.</p>}
          </TabsContent>
          <TabsContent value="basic"><ContentInfoCard content={content} onUpdated={onUpdated} scope={account} editable={canEdit} /></TabsContent>
          <TabsContent value="config" forceMount hidden={tab !== "config"}>
            <GameConfig access={access} config={config} canEdit={canEdit} controlVersion={state?.controlVersion} onChanged={configurationChanged}
              onAccessError={reportAccessError} onRateLimit={onRateLimit} coolingDown={seconds > 0} />
          </TabsContent>
          <TabsContent value="codes" forceMount hidden={tab !== "codes"}>
            {codesVisited && <InvitationCodes contentCode={content.code} type="VERSUS" active={tab === "codes"} onChanged={configurationChanged} />}
          </TabsContent>
          <TabsContent value="results">
            {state?.status === "COMPLETED"
              ? <ResultsView access={access} onFailure={reportAccessError} onRateLimit={onRateLimit} coolingDown={seconds > 0} />
              : <Card><CardContent className="p-10 text-center text-muted-foreground">게임 종료 후 결과를 조회할 수 있습니다.</CardContent></Card>}
          </TabsContent>
        </Tabs>
        <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => { if (!open) setConfirm(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm?.action === "START" ? "게임을 시작하시겠습니까?" : "게임을 종료하시겠습니까?"}</AlertDialogTitle>
              <AlertDialogDescription>{confirm?.action === "START"
                ? "시작 후에는 게임 구성을 수정할 수 없습니다."
                : "확정된 대결만 결과에 남습니다. 종료한 게임은 다시 시작할 수 없습니다."}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction disabled={disabled} onClick={() => { if (confirm) execute(confirm); }}>{confirm?.action === "START" ? "시작" : "종료"}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>}
    </ManageLayout>
  );
}
