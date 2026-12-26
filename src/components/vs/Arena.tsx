import { useState } from "react";
import { MessageCircle, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MainState, Match, Tally } from "@/api/versus";
import { matchProgress, matchTitle, percent } from "@/lib/versus";

export function TallyCards({ match, tally }: { match: Match; tally: Tally }) {
  return (
    <div>
      {tally.noResponses && <p className="mb-3 text-center text-sm text-muted-foreground">응답 없음</p>}
      <div className="grid grid-cols-2 gap-3">
        {([["A", match.a, tally.aCount, tally.aRatio], ["B", match.b, tally.bCount, tally.bRatio]] as const).map(([side, label, count, ratio]) => (
          <div key={side} className={`min-w-0 rounded-xl p-4 ${side === "A" ? "bg-primary/10" : "bg-secondary/30"}`}>
            <p className="break-words font-semibold">{side} · {label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{count}<span className="ml-1 text-xs font-normal">표 · {percent(ratio)}</span></p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Arena({ state, match }: { state: MainState; match: Match }) {
  const [expanded, setExpanded] = useState<"A" | "B" | null>(null);
  const closed = match.phase === "CLOSED";
  const final = closed ? state.finalTally : undefined;
  const aCount = final?.aCount ?? state.aLive?.count ?? 0;
  const bCount = final?.bCount ?? state.bLive?.count ?? 0;
  const total = aCount + bCount;
  const tie = state.mode === "WORLD_CUP" && !closed && aCount === bCount;
  const winner = final && state.mode === "WORLD_CUP" && aCount !== bCount ? (aCount > bCount ? "A" : "B") : null;

  return (
    <div>
      <div className="mb-8 text-center">
        <div className="mb-4 flex flex-wrap justify-center gap-2">
          <Badge variant="outline">{matchProgress(state.mode, match)}</Badge>
          <Badge variant={closed ? "secondary" : "default"}>{closed ? "투표 마감" : state.status === "PAUSED" ? "중단" : "투표 진행 중"}</Badge>
        </div>
        <h2 className="break-words text-2xl font-bold leading-snug sm:text-4xl">{matchTitle(state.mode, match)}</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          {closed ? (final?.noResponses ? "응답 없음" : "이번 대결의 결과를 확정했습니다.")
            : state.status === "PAUSED" ? "게임이 중단되었습니다."
            : tie ? "동점입니다. 투표가 계속 진행됩니다." : "선택과 이야기가 모이고 있습니다."}
        </p>
      </div>
      <div className="relative grid gap-4 md:grid-cols-2 md:gap-6">
        <span aria-hidden="true" className="absolute left-1/2 top-14 z-10 hidden h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full border-4 border-background bg-card font-extrabold text-muted-foreground md:flex">VS</span>
        {(["A", "B"] as const).map((side) => {
          const isA = side === "A";
          const count = isA ? aCount : bCount;
          const summary = isA ? state.aLive : state.bLive;
          const names = closed ? undefined : summary?.nicknames;
          const chats = (isA ? state.aRecentChats : state.bRecentChats)?.slice(0, 3) ?? [];
          const ratio = final ? (isA ? final.aRatio : final.bRatio) : (total ? count / total : null);
          return (
            <section key={side} aria-label={`${side} 진영`} className={`min-w-0 overflow-hidden rounded-3xl border ${isA ? "border-primary/25 bg-primary/5" : "border-secondary bg-secondary/15"}`}>
              <div className="p-5 sm:p-7">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={isA ? "default" : "secondary"}>선택 {side}</Badge>
                  <span className="text-xs text-muted-foreground">{percent(ratio)}</span>
                </div>
                <h3 className="mb-4 mt-5 break-words text-2xl font-extrabold sm:text-3xl">{isA ? match.a : match.b}</h3>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-5xl font-extrabold tabular-nums sm:text-6xl">{count}</span>
                  <span className="text-sm text-muted-foreground">표</span>
                  {winner === side && <Badge className="ml-auto" variant="outline">{match.roundNo === 2 ? "우승" : "다음 단계 진출"}</Badge>}
                </div>
                {names && (
                  <div className="mt-6 rounded-2xl bg-card/70 p-4">
                    <p className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
                      <Users className="h-3.5 w-3.5" /> 이 선택에 함께한 사람들 <span className="ml-auto">{names.length}명</span>
                    </p>
                    <div className={`flex flex-wrap gap-2 ${expanded === side ? "max-h-48 overflow-y-auto" : ""}`}>
                      {(expanded === side ? names : names.slice(0, 12)).map((name, index) => (
                        <span key={`${name}-${index}`} className="max-w-full break-words rounded-full border bg-card px-3 py-1 text-xs">{name}</span>
                      ))}
                      {!names.length && <p className="text-xs text-muted-foreground">첫 선택을 기다리고 있습니다.</p>}
                    </div>
                    {names.length > 12 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setExpanded(expanded === side ? null : side)}>
                      {expanded === side ? "접기" : `+${names.length - 12}명 더 보기`}
                    </Button>}
                  </div>
                )}
              </div>
              <div className="space-y-3 border-t bg-card/40 px-5 py-5 sm:px-7">
                <p className="mb-4 flex items-center gap-2 text-xs text-muted-foreground"><MessageCircle className="h-4 w-4" /> 이 진영의 최근 이야기</p>
                {chats.map((chat) => (
                  <div key={chat.chatCode} className="rounded-2xl rounded-tl-sm border bg-card p-4 shadow-sm">
                    <p className="mb-1.5 break-words text-xs font-semibold">{chat.nickname}</p>
                    <p className="break-words text-sm leading-relaxed">{chat.body}</p>
                  </div>
                ))}
                {!chats.length && <p className="py-8 text-center text-sm text-muted-foreground">아직 이야기가 없습니다.</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
