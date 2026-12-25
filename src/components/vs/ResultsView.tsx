import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Trophy } from "lucide-react";
import { ApiError } from "@/api/client";
import { getVersusResultChats, getVersusResults, isVersusAccessError, versusQueryScope, type FinalMatch, type ResultsAccess, type Side, type VersusMode } from "@/api/versus";
import { ParticipantCard, ResultIcon, ResultSurface, StateText } from "@/components/draw/ParticipantPresentation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TallyCards } from "./Arena";
import { getApiErrorMessage } from "@/lib/apiError";
import { matchTitle, roundLabel } from "@/lib/versus";

type FailureHandler = (error: unknown) => void;
const isExpired = (error: unknown) => error instanceof ApiError && error.errorCode === "VERSUS_RESULTS_EXPIRED";

function ResultPanel({ participant, children }: { participant: boolean; children: ReactNode }) {
  return participant
    ? <ParticipantCard>{children}</ParticipantCard>
    : <Card><CardContent className="p-5">{children}</CardContent></Card>;
}

function ResultChats({ access, result, side, onFailure, onRateLimit, coolingDown }: {
  access: ResultsAccess; result: FinalMatch; side: Side;
  onFailure: FailureHandler; onRateLimit: FailureHandler; coolingDown: boolean;
}) {
  const { match } = result;
  const chats = useInfiniteQuery({
    queryKey: [...versusQueryScope(access), "result-chats", match.matchCode, side],
    queryFn: ({ signal, pageParam }) => getVersusResultChats(access, match.matchCode, side, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    enabled: !coolingDown,
  });
  useEffect(() => {
    if (chats.error) {
      onRateLimit(chats.error);
      if (isVersusAccessError(chats.error) || isExpired(chats.error)) onFailure(chats.error);
    }
  }, [chats.error, onFailure, onRateLimit]);
  const items = [...new Map(chats.data?.pages.flatMap((page) => page.items).map((item) => [item.chatCode, item])).values()];
  return (
    <section className="min-w-0 space-y-2">
      <h4 className="break-words text-xs font-medium">{side} · {side === "A" ? match.a : match.b}</h4>
      {items.map((item) => (
        <div key={item.chatCode} className="rounded-lg bg-muted/40 p-3 text-sm">
          <p className="mb-1 break-words text-xs text-muted-foreground">{item.nickname}</p>
          <p className="break-words">{item.body}</p>
        </div>
      ))}
      {chats.isFetching && <p role="status" className="text-xs text-muted-foreground">채팅 불러오는 중</p>}
      {chats.isSuccess && !items.length && <p className="text-xs text-muted-foreground">{access.role === "host" ? "채팅 기록이 없습니다." : "채팅 기록이 없어요."}</p>}
      {chats.isError && <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(chats.error, access.role === "participant" ? "채팅을 불러오지 못했어요." : "채팅을 불러오지 못했습니다.")}</p>}
      {chats.isError && !items.length && <Button size="sm" variant="outline" disabled={coolingDown || chats.isFetching} onClick={() => void chats.refetch()}>다시 불러오기</Button>}
      {chats.hasNextPage && <Button size="sm" variant="outline" disabled={coolingDown || chats.isFetching} onClick={() => void chats.fetchNextPage()}>이전 채팅 더 보기</Button>}
    </section>
  );
}

function MatchResult({ result, mode, access, onFailure, onRateLimit, coolingDown }: {
  result: FinalMatch; mode: VersusMode; access: ResultsAccess;
  onFailure: FailureHandler; onRateLimit: FailureHandler; coolingDown: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { match, tally } = result;
  return (
    <ResultPanel participant={access.role === "participant"}>
      <div className="mb-4 flex items-center gap-2">
        <h3 className={access.role === "participant" ? "min-w-0 flex-1 [overflow-wrap:anywhere] font-bold" : "flex-1 break-words font-semibold"}>{matchTitle(mode, match)}</h3><Badge variant="outline">확정</Badge>
      </div>
      {tally && <TallyCards match={match} tally={tally} />}
      <details className="mt-4" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm text-muted-foreground">채팅 기록</summary>
        {open && <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {(["A", "B"] as const).map((side) => <ResultChats key={side} access={access} result={result} side={side} onFailure={onFailure} onRateLimit={onRateLimit} coolingDown={coolingDown} />)}
        </div>}
      </details>
    </ResultPanel>
  );
}

export default function ResultsView({ access, onFailure, onRateLimit, coolingDown = false }: {
  access: ResultsAccess; onFailure: FailureHandler; onRateLimit: FailureHandler; coolingDown?: boolean;
}) {
  const queryClient = useQueryClient();
  const [expired, setExpired] = useState(false);
  const results = useQuery({
    queryKey: [...versusQueryScope(access), "results"],
    queryFn: ({ signal }) => getVersusResults(access, signal),
    retry: false,
    enabled: !expired && !coolingDown,
  });
  const fail = useCallback((error: unknown) => {
    if (isExpired(error)) setExpired(true);
    else onFailure(error);
  }, [onFailure]);
  useEffect(() => {
    if (!results.error) return;
    onRateLimit(results.error);
    if (isVersusAccessError(results.error)) onFailure(results.error);
    if (isExpired(results.error)) queueMicrotask(() => setExpired(true));
  }, [results.error, onFailure, onRateLimit]);
  const expiredResults = expired || isExpired(results.error);
  useEffect(() => {
    if (!expired) return;
    const queryKey = versusQueryScope(access);
    void queryClient.cancelQueries({ queryKey });
    queryClient.removeQueries({ queryKey });
  }, [expired, access, queryClient]);

  const participant = access.role === "participant";
  const result = results.data;
  if (expiredResults || results.isError || !result) {
    const feedback = expiredResults
      ? <p role="alert" className="text-sm text-muted-foreground">{participant ? "결과 보관 기간이 지났어요." : "결과 보관 기간이 지났습니다."}</p>
      : results.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(results.error, participant ? "결과를 불러오지 못했어요." : "결과를 불러오지 못했습니다.")}</p>
          <Button variant="outline" disabled={coolingDown || results.isFetching} onClick={() => void results.refetch()}>다시 불러오기</Button>
        </div>
      ) : <p role="status" className="text-sm text-muted-foreground">{coolingDown ? "잠시 후 다시 확인해 주세요." : "결과 불러오는 중"}</p>;

    return participant ? <div className="w-full"><ParticipantCard>{feedback}</ParticipantCard></div> : feedback;
  }
  const rounds = Array.from(new Set(result.matches.map(({ match }) => match.roundNo)));
  const closed = result.matches.filter(({ match }) => match.phase === "CLOSED");
  return (
    <div className={participant ? "w-full min-w-0 space-y-5" : "space-y-5"}>
      {participant ? (
        <ResultSurface>
          <ResultIcon icon={result.champion ? Trophy : ClipboardList} />
          <StateText>
            <h2 className="text-xl font-extrabold text-card-foreground">게임 결과</h2>
            <p className="text-sm text-muted-foreground">결과와 채팅은 종료 후 2년간 보관돼요.</p>
          </StateText>
          {result.champion && <StateText>
            <p className="text-sm text-muted-foreground">최종 우승자</p>
            <h3 className="text-2xl font-extrabold [overflow-wrap:anywhere]">{result.champion}</h3>
          </StateText>}
        </ResultSurface>
      ) : (
        <>
          <div>
            <h2 className="text-xl font-bold">게임 결과</h2>
            <p className="mt-2 text-sm text-muted-foreground">결과와 채팅은 종료 후 2년간 보관됩니다.</p>
          </div>
          {result.champion && <Card className="border-primary/30 bg-primary/5"><CardContent className="p-6 text-center">
            <Trophy className="mx-auto mb-2 h-8 w-8 text-primary" />
            <p className="text-sm text-muted-foreground">최종 우승자</p><h3 className="mt-2 break-words text-3xl font-bold">{result.champion}</h3>
          </CardContent></Card>}
        </>
      )}
      {result.mode === "WORLD_CUP" && rounds.length > 0 && <ResultPanel participant={participant}>
        <h3 className="mb-4 font-semibold">확정 대진표</h3>
        <div className="flex gap-4 overflow-x-auto pb-3"
          tabIndex={participant ? 0 : undefined} role={participant ? "region" : undefined} aria-label={participant ? "확정 대진표" : undefined}>
          {rounds.map((round) => (
            <div key={round} className="w-48 shrink-0 space-y-3">
              <p className="text-xs text-muted-foreground">{roundLabel(round)}</p>
              {result.matches.filter(({ match }) => match.roundNo === round).map(({ match, tally, winnerSide }) => (
                <div key={match.matchCode} className="rounded-lg border bg-muted/20 p-3 text-sm">
                  <p className="mb-2 text-xs text-muted-foreground">{match.slotNumber} / {match.slotCount}</p>
                  <p className={`break-words ${winnerSide === "A" ? "font-bold text-primary" : ""}`}>A · {match.a ?? "미정"}</p>
                  <p className={`break-words ${winnerSide === "B" ? "font-bold text-primary" : ""}`}>B · {match.b ?? "미정"}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {match.phase === "BYE" ? "부전승" : tally ? `${tally.aCount} : ${tally.bCount}` : match.phase === "VOID" ? "무효" : "미확정"}
                  </p>
                </div>
              ))}
            </div>
          ))}
        </div>
      </ResultPanel>}
      {closed.map((item) => <MatchResult key={item.match.matchCode} result={item} mode={result.mode} access={access}
        onFailure={fail} onRateLimit={onRateLimit} coolingDown={coolingDown} />)}
      {!closed.length && (participant
        ? <ParticipantCard><p className="text-center text-sm font-semibold text-muted-foreground">확정된 대결 결과가 없어요.</p></ParticipantCard>
        : <p className="rounded-xl border p-10 text-center text-muted-foreground">확정된 대결 결과가 없습니다.</p>)}
    </div>
  );
}
