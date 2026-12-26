import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ExternalLink, Pause, Play } from "lucide-react";
import { ApiError } from "@/api/client";
import type { ManageContentDetailResponse } from "@/api/types";
import {
  controlVersus, getVersusConfig, hideVersusChat, isVersusAccessError, setVersusChatEnabled,
  updateVersusConfig, versusQueryScope, type HostAccess, type HostState, type SavedVersusConfig, type VersusAction, type VersusConfig,
} from "@/api/versus";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { ContentInfoCard } from "@/components/manage/ContentInfoCard";
import { InvitationCodes } from "@/components/manage/InvitationCodes";
import ManageLayout from "@/components/manage/ManageLayout";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ConfigFields, { ConfigError } from "@/components/vs/ConfigFields";
import ResultsView from "@/components/vs/ResultsView";
import { StreamNotice } from "@/components/vs/StreamNotice";
import { useManageProfile } from "@/hooks/useManageProfile";
import { useVersusCooldown } from "@/hooks/useVersusCooldown";
import { useVersusStream } from "@/hooks/useVersusStream";
import { getManageApiErrorMessage, isUncertainWrite } from "@/lib/apiError";
import { hostNextAction, matchProgress, matchTitle, modeLabel, normalizeVersusConfig, roundLabel, screenPath, statusLabel, validateVersusConfig, versusPath } from "@/lib/versus";

type Control = { action: VersusAction; version: number; matchCode?: string };
type ErrorHandler = (error: unknown) => void;

function GameConfig({ access, config, canEdit, controlVersion, onChanged, onAccessError, onRateLimit, coolingDown }: {
  config: UseQueryResult<SavedVersusConfig>;
  access: HostAccess; canEdit: boolean; controlVersion?: number; onChanged: () => void;
  onAccessError: ErrorHandler; onRateLimit: ErrorHandler; coolingDown: boolean;
}) {
  const [draft, setDraft] = useState<{ value: VersusConfig; version: number }>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const write = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const key = [...versusQueryScope(access), "config"] as const;
  useEffect(() => () => write.current?.abort(), []);
  const reload = config.refetch;

  async function save() {
    if (!draft || !canEdit || !config.data || write.current || draft.version !== config.data.controlVersion || draft.version !== controlVersion) return;
    const fieldErrors = validateVersusConfig(draft.value);
    setErrors(fieldErrors);
    setMessage("");
    if (Object.keys(fieldErrors).length) return;
    const controller = new AbortController();
    write.current = controller;
    setSaving(true);
    try {
      const saved = await updateVersusConfig(access, normalizeVersusConfig(draft.value), draft.version,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      controller.signal.throwIfAborted();
      await queryClient.cancelQueries({ queryKey: key });
      controller.signal.throwIfAborted();
      queryClient.setQueryData(key, saved);
      setDraft(undefined);
      setMessage("게임 구성을 저장했습니다.");
      onChanged();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) onAccessError(failure);
      else if (failure instanceof ApiError && failure.status === 409) {
        setMessage("다른 곳에서 게임을 변경했습니다. 최신 구성을 확인한 뒤 다시 저장해 주세요.");
        void reload();
        onChanged();
      } else if (isUncertainWrite(failure) && !(failure instanceof ApiError && failure.status === 429)) {
        setMessage("저장 요청의 결과를 확인하지 못했습니다. 최신 구성을 확인해 주세요.");
        void reload();
        onChanged();
      } else {
        onRateLimit(failure);
        if (failure instanceof ApiError && failure.fieldErrors) setErrors(failure.fieldErrors);
        setMessage(getManageApiErrorMessage(failure, "게임 구성을 저장하지 못했습니다."));
      }
    } finally {
      write.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const current = config.data;
  const conflict = Boolean(draft && current && draft.version !== current.controlVersion);
  return (
    <Card><CardContent className="space-y-5 p-5 sm:p-6">
      {!current && !config.error && <p role="status" className="text-sm text-muted-foreground">게임 구성 불러오는 중</p>}
      {config.error && <div className="space-y-3">
        <ConfigError message={getManageApiErrorMessage(config.error, "게임 구성을 불러오지 못했습니다.")} />
        <Button variant="outline" disabled={coolingDown || config.isFetching} onClick={() => void reload()}>다시 불러오기</Button>
      </div>}
      {current && <>
        {!canEdit && <p className="text-sm text-muted-foreground">게임 시작 전 대기실을 닫은 상태에서 구성을 수정할 수 있습니다.</p>}
        {canEdit && !draft && (current.mode === "BALANCE" ? current.questions.length === 0 : current.candidates.length < 2) &&
          <p className="text-sm text-muted-foreground">{current.mode === "BALANCE"
            ? "수정 버튼을 눌러 질문과 선택지를 추가해 주세요."
            : "수정 버튼을 눌러 후보를 2명 이상 추가해 주세요."}</p>}
        {conflict && <div className="space-y-3 rounded-xl border p-4">
          <h2 className="font-semibold">서버의 최신 구성</h2>
          <ConfigFields config={current} onChange={() => {}} locked />
        </div>}
        {conflict && <h2 className="font-semibold">편집 중인 구성</h2>}
        <ConfigFields config={draft?.value ?? current} errors={errors} locked={!draft || !canEdit || saving}
          onChange={(value) => { if (draft) setDraft({ ...draft, value }); setErrors({}); }} />
        <div className="flex flex-wrap justify-end gap-2">
          {draft ? <>
            <Button variant="outline" disabled={saving} onClick={() => { setDraft(undefined); setErrors({}); setMessage(""); }}>취소</Button>
            {conflict && <Button variant="outline" disabled={!canEdit || saving} onClick={() => {
              setDraft({ ...draft, version: current.controlVersion });
              setMessage("");
            }}>최신 버전에 초안 적용</Button>}
            <Button disabled={!canEdit || saving || conflict || draft.version !== controlVersion || Boolean(config.error)}
              onClick={() => void save()}>{saving ? "저장 중" : "저장"}</Button>
          </> : canEdit && <Button disabled={current.controlVersion !== controlVersion} onClick={() => {
            setDraft({ value: current, version: current.controlVersion });
            setMessage("");
          }}>수정</Button>}
        </div>
      </>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </CardContent></Card>
  );
}

function RunGame({ state, disabled, setup, onControl, onChat, onHide, error }: {
  setup?: ReactNode;
  state: HostState; disabled: boolean; onControl: (action: VersusAction, matchCode?: string) => void;
  onChat: () => void; onHide: (chatCode: string) => void; error: string;
}) {
  const match = state.schedule.find((item) => item.matchCode === state.currentMatchCode);
  const next = match ? hostNextAction(state, match) : null;
  return (
    <>
      <Card><CardContent className="space-y-5 p-5 sm:p-6">
        {state.status === "READY" && <>
          <h2 className="text-lg font-semibold">{state.lobbyOpen ? "입장 대기 중" : "게임 시작 전"}</h2>
          {setup ?? <p className="text-sm text-muted-foreground">
            {state.lobbyOpen ? "참여자가 1명 이상 입장하면 시작할 수 있습니다." : "대기실을 열면 초대 코드를 받은 참여자가 입장할 수 있습니다."}
          </p>}
          {(!setup || state.lobbyOpen) && <div className="flex flex-wrap gap-2">
            {state.lobbyOpen ? <>
              {!setup && <Button disabled={disabled} onClick={() => onControl("START")}><Play />게임 시작</Button>}
              <Button variant="outline" disabled={disabled} onClick={() => onControl("CANCEL_LOBBY")}>대기 취소</Button>
            </> : <Button disabled={disabled} onClick={() => onControl("OPEN_LOBBY")}>대기 열기</Button>}
          </div>}
        </>}
        {state.status === "COMPLETED" && <>
          <h2 className="text-lg font-semibold">게임 종료</h2>
          <p className="text-sm text-muted-foreground">결과 탭에서 확정된 대결을 확인할 수 있습니다.</p>
        </>}
        {(state.status === "IN_PROGRESS" || state.status === "PAUSED") && <>
          {match && <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{matchProgress(state.mode, match)}</Badge>
              <Badge variant="secondary">{state.status === "PAUSED" ? "중단" : match.phase === "CLOSED" ? "투표 마감" : "투표 진행 중"}</Badge>
            </div>
            <h2 className="break-words text-xl font-bold">{matchTitle(state.mode, match)}</h2>
            <div className="grid grid-cols-2 gap-3">
              <p className="break-words rounded-xl border p-4 text-center">A · {match.a}</p>
              <p className="break-words rounded-xl border p-4 text-center">B · {match.b}</p>
            </div>
          </>}
          <p className="text-xs text-muted-foreground">득표 결과는 메인 화면에서 확인합니다.{state.mode === "WORLD_CUP" && " 동점이면 투표를 마감할 수 없습니다."}</p>
          <div className="flex flex-wrap gap-2">
            {state.status === "PAUSED" ? <>
              <Button disabled={disabled} onClick={() => onControl("RESUME")}><Play />게임 재개</Button>
              <Button variant="destructive" disabled={disabled} onClick={() => onControl("COMPLETE")}>게임 종료</Button>
            </> : <>
              {next && <Button disabled={disabled} onClick={() => onControl(next, match?.matchCode)}>
                {next === "CLOSE" ? "투표 마감" : next === "NEXT" ? "다음 대결 진행" : "게임 종료"}
              </Button>}
              <Button variant="outline" disabled={disabled} onClick={() => onControl("PAUSE")}><Pause />게임 중단</Button>
            </>}
          </div>
          <p className="text-xs text-muted-foreground">마지막 진행 조작 후 24시간이 지나면 자동 중단됩니다. 중단 후 30일이 지나면 자동 종료됩니다.</p>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent></Card>
      {state.schedule.length > 0 && (
        <Card><CardContent className="p-5 sm:p-6">
          <details>
            <summary className="cursor-pointer text-sm font-semibold">진행 순서</summary>
            <ul className="mt-4 max-h-64 divide-y overflow-y-auto">
              {state.schedule.map((item) => <li key={item.matchCode} className="flex flex-wrap items-center gap-2 py-2 text-sm"
                aria-current={item.matchCode === state.currentMatchCode ? "step" : undefined}>
                <Badge variant="outline">{state.mode === "BALANCE" ? "질문" : roundLabel(item.roundNo)} {item.slotNumber} / {item.slotCount}</Badge>
                <span className="min-w-0 flex-1 break-words">{state.mode === "BALANCE" ? item.question : `${item.a ?? "미정"} · ${item.b ?? "미정"}`}</span>
                <span className="text-xs text-muted-foreground">{{ PENDING: "대기", OPEN: "현재 대결", CLOSED: "마감", BYE: "부전승", VOID: "무효" }[item.phase]}</span>
              </li>)}
            </ul>
          </details>
        </CardContent></Card>
      )}
      {(state.status === "IN_PROGRESS" || state.status === "PAUSED") && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle className="text-base">채팅 관리</CardTitle>
            <Button size="sm" variant="outline" disabled={disabled} onClick={onChat}>{state.chatEnabled ? "전체 채팅 중지" : "전체 채팅 재개"}</Button>
          </CardHeader>
          <CardContent>
            <div className="max-h-80 divide-y overflow-y-auto">
              {state.moderationChats.map((chat) => (
                <div key={chat.chatCode} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                      <span className="break-words">{chat.nickname}</span>
                      <time dateTime={chat.createdAt}>{new Date(chat.createdAt).toLocaleTimeString("ko-KR")}</time>
                    </div>
                    <p className="mt-1 break-words text-sm">{chat.body}</p>
                  </div>
                  <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onHide(chat.chatCode)}>숨김</Button>
                </div>
              ))}
              {!state.moderationChats.length && <p className="py-6 text-center text-sm text-muted-foreground">표시할 채팅이 없습니다.</p>}
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}

export default function ManageVs({ content, onUpdated }: {
  content: ManageContentDetailResponse; onUpdated: (content: ManageContentDetailResponse) => void;
}) {
  const { account } = useManageProfile();
  const access = useMemo<HostAccess>(() => ({ role: "host", contentCode: content.code, userId: account.userId }), [content.code, account.userId]);
  const { state, phase, error, retry, refresh, reportAccessError } = useVersusStream(access);
  const { seconds, onRateLimit } = useVersusCooldown();
  const [tab, setTab] = useState("run");
  const configTab = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [commandError, setCommandError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Control | null>(null);
  const operation = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const path = versusPath(content.code);
  const shareLink = `${location.origin}${path}`;
  const disabled = phase !== "connected" || busy || seconds > 0;
  const canEdit = !disabled && state?.status === "READY" && !state.lobbyOpen;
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
  useEffect(() => () => { operation.current?.abort(); clearQueries(); }, [clearQueries]);
  useEffect(() => {
    if (phase === "denied") {
      operation.current?.abort();
      clearQueries();
    }
  }, [phase, clearQueries]);

  const configurationChanged = useCallback(() => { void refresh(); }, [refresh]);

  async function run(task: (signal: AbortSignal) => Promise<{ revision: number } | void>) {
    if (disabled || operation.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, account.signal]);
    operation.current = controller;
    setBusy(true);
    setCommandError("");
    try {
      const result = await task(AbortSignal.any([signal, AbortSignal.timeout(15000)]));
      const current = await refresh(result ? result.revision : undefined, signal);
      if (!current && !signal.aborted) setCommandError("최신 게임 상태를 불러오지 못했습니다. 연결되면 진행 상태가 표시됩니다.");
    } catch (failure) {
      if (signal.aborted) return;
      if (isVersusAccessError(failure)) {
        reportAccessError(failure);
        return;
      }
      onRateLimit(failure);
      if (failure instanceof ApiError && failure.errorCode === "VERSUS_TIE") {
        setCommandError("동점입니다. 투표를 더 받은 뒤 마감해 주세요.");
      } else if (failure instanceof ApiError && failure.errorCode === "VERSUS_PARTICIPANT_REQUIRED") {
        setCommandError("참여자가 1명 이상 입장한 뒤 시작해 주세요.");
      } else if (failure instanceof ApiError && failure.status === 409) {
        await refresh(undefined, signal);
        if (!signal.aborted) setCommandError("다른 곳에서 게임을 변경했습니다. 현재 진행 상태를 확인해 주세요.");
      } else if (isUncertainWrite(failure) && !(failure instanceof ApiError && failure.status === 429)) {
        await refresh(undefined, signal);
        if (!signal.aborted) setCommandError("요청의 결과를 확인하지 못했습니다. 현재 상태를 확인해 주세요.");
      } else {
        setCommandError(getManageApiErrorMessage(failure, "요청을 처리하지 못했습니다."));
      }
    } finally {
      operation.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  function execute({ action, version, matchCode }: Control) {
    if (blockedBeforeStart && (action === "OPEN_LOBBY" || action === "START")) return;
    if (state?.controlVersion !== version) {
      setCommandError("게임 상태가 변경되었습니다. 진행 상태를 확인해 주세요.");
      return;
    }
    void run((signal) => controlVersus(access, action, version, matchCode, signal));
  }
  function choose(action: VersusAction, matchCode?: string) {
    if (!state || disabled) return;
    const command = { action, version: state.controlVersion, matchCode: action === "CLOSE" || action === "NEXT" ? matchCode : undefined };
    if (action === "START" || action === "COMPLETE") setConfirm(command);
    else execute(command);
  }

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
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4 h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="run">진행</TabsTrigger>
            <TabsTrigger value="basic">기본 정보</TabsTrigger>
            <TabsTrigger ref={configTab} value="config">게임 구성</TabsTrigger>
            <TabsTrigger value="codes">초대 코드</TabsTrigger>
            <TabsTrigger value="results">결과</TabsTrigger>
          </TabsList>
          <TabsContent value="run" className="space-y-5">
            {state && <RunGame state={state} disabled={disabled} setup={setup} onControl={choose} error={commandError}
              onChat={() => void run((signal) => setVersusChatEnabled(access, !state.chatEnabled, state.controlVersion, signal))}
              onHide={(chatCode) => void run((signal) => hideVersusChat(access, chatCode, signal))} />}
            {seconds > 0 && <p className="text-sm text-muted-foreground">{seconds}초 후 다시 시도해 주세요.</p>}
          </TabsContent>
          <TabsContent value="basic"><ContentInfoCard content={content} onUpdated={onUpdated} scope={account} editable={canEdit} /></TabsContent>
          <TabsContent value="config" forceMount hidden={tab !== "config"}>
            <GameConfig access={access} config={config} canEdit={canEdit} controlVersion={state?.controlVersion} onChanged={configurationChanged}
              onAccessError={reportAccessError} onRateLimit={onRateLimit} coolingDown={seconds > 0} />
          </TabsContent>
          <TabsContent value="codes">
            <InvitationCodes contentCode={content.code} type="VERSUS" active={tab === "codes"} onChanged={configurationChanged} />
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
