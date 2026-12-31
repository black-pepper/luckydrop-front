import { useRef, useState, type FormEvent } from "react";
import { Check, Send, Users } from "lucide-react";
import type { Match, ParticipantAccess, ParticipantState, Side } from "@/api/versus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import PlayChatLog from "@/components/vs/PlayChatLog";
import { useVersusChatHistory } from "@/hooks/useVersusChatHistory";
import { matchProgress, matchTitle, percent } from "@/lib/versus";

export default function PlayMatch({
  access, stream, reconnecting, match, state, canVote, voting, onVote, error,
  canChat, checkingChat, chatInputDisabled, chatRetryIn, receiptMessage, onChat,
}: {
  access: ParticipantAccess; stream: Parameters<typeof useVersusChatHistory>[3]; reconnecting: boolean;
  match: Match; state: ParticipantState;
  canVote: boolean; voting: boolean; onVote: (side: Side | null) => void; error: string;
  canChat: boolean; checkingChat: boolean; chatInputDisabled: boolean; chatRetryIn: number; receiptMessage: string;
  onChat: (body: string, onAccepted: () => void) => void;
}) {
  const [draft, setDraft] = useState({ body: "" });
  const [listSide, setListSide] = useState<Side | null>(null);
  const listTrigger = useRef<HTMLButtonElement>(null);
  const { body } = draft;
  const closed = match.phase === "CLOSED";
  const tally = closed ? state.finalTally : state.liveTally;
  const aPercent = percent(tally?.aRatio ?? null);
  const bPercent = percent(tally?.bRatio ?? null);
  const counts = [tally?.aCount ?? 0, tally?.bCount ?? 0];
  const winner = closed && counts[0] !== counts[1] ? (counts[0] > counts[1] ? "A" : "B") : null;
  const roster = closed ? undefined : listSide === "A" ? state.aLive : listSide === "B" ? state.bLive : undefined;
  const history = useVersusChatHistory(access, match.matchCode, state, stream);
  const placeholder = reconnecting ? "연결되면 작성할 수 있어요"
    : state.status === "PAUSED" ? "게임이 잠시 중단되었어요"
    : !state.chatEnabled ? "주최자가 채팅을 잠시 멈췄어요"
    : state.side ? "이 선택을 고른 이유가 있나요?" : "먼저 선택해 주세요";

  if (closed && listSide) setListSide(null);

  function submitChat(event: FormEvent) {
    event.preventDefault();
    if (!canChat || !body.trim()) return;
    onChat(body.trim(), () => {
      setDraft((current) => current === draft ? { body: "" } : current);
    });
  }

  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap justify-between gap-2">
          <Badge variant="outline">{matchProgress(state.mode, match)}</Badge>
          <Badge variant="secondary">{closed ? "투표 마감" : state.status === "PAUSED" ? "중단" : "투표 진행 중"}</Badge>
        </div>
        <h2 className="text-center text-xl font-extrabold leading-relaxed [overflow-wrap:anywhere]">{matchTitle(state.mode, match)}</h2>
        <div className="grid grid-cols-2 gap-3">
          {(["A", "B"] as const).map((side, index) => {
            const isA = side === "A";
            const label = isA ? match.a : match.b;
            const selected = state.side === side;
            const sideRoster = isA ? state.aLive : state.bLive;
            const figures = tally && (
              <>
                <span className="flex items-center gap-1 tabular-nums">
                  <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <strong>{counts[index]}</strong>표
                </span>
                <span className="font-bold tabular-nums">{isA ? aPercent : bPercent}</span>
              </>
            );
            const voteLabel = (
              <>
                <span className="flex items-center justify-between gap-1 text-xs font-semibold">
                  선택 {side}
                  {!closed && selected && <Check aria-label="내 선택" className="h-4 w-4 shrink-0" />}
                </span>
                <span className="mt-2 block font-bold [overflow-wrap:anywhere]">{label}</span>
              </>
            );
            return (
              <section key={side} aria-label={`선택 ${side} 현황`}
                className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border-2 ${selected || winner === side ? "border-primary" : "border-transparent"} ${isA ? "bg-primary/10" : "bg-secondary/25"}`}>
                {closed ? <div className="flex-1 p-3 sm:p-4">{voteLabel}</div> : (
                  <button type="button" disabled={!canVote} aria-label={`선택 ${side} ${label}`} aria-pressed={selected} onClick={() => onVote(side)}
                    className="min-h-24 flex-1 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-4">
                    {voteLabel}
                  </button>
                )}
                {!closed && sideRoster && figures ? (
                  <Button variant="ghost" className="min-h-11 w-full flex-wrap justify-between gap-x-1 gap-y-0 rounded-none border-t bg-card/40 px-2 sm:px-3"
                    aria-label={`선택 ${side} 참여자 ${sideRoster.count}명 보기, 득표율 ${isA ? aPercent : bPercent}`}
                    aria-haspopup="dialog"
                    onClick={(event) => { listTrigger.current = event.currentTarget; setListSide(side); }}>
                    {figures}
                  </Button>
                ) : figures && (
                  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-1 border-t px-2 text-sm sm:px-3">{figures}</div>
                )}
              </section>
            );
          })}
        </div>
        {tally && (
          <div role="img" aria-label={`득표율 A ${aPercent}, B ${bPercent}`} className="flex h-2.5 overflow-hidden rounded-full bg-muted">
            <div className="bg-primary" style={{ width: aPercent }} />
            <div className="bg-secondary" style={{ width: bPercent }} />
          </div>
        )}
        {closed ? (
          <>
            <p role="status" className="text-center text-sm">
              {tally?.noResponses ? "투표 없이 마감됐어요." : winner ? `선택 ${winner}가 더 많은 표를 받았어요.`
                : tally ? "동점으로 마감됐어요." : "투표가 마감됐어요."}
            </p>
            <p className="text-center text-xs text-muted-foreground">다음 대결이 시작되면 화면이 자동으로 바뀌어요.</p>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <p role="status" className="text-xs text-muted-foreground">
              {voting ? "선택 확인 중" : state.side ? `${state.side} 선택 중 · 마감 전 변경 가능` : "두 선택지 중 하나를 골라 주세요."}
            </p>
            <Button variant="ghost" size="sm" disabled={state.side === null || !canVote} onClick={() => onVote(null)}>선택 취소</Button>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <PlayChatLog {...history} />
      {match.phase === "OPEN" && (
        <form className="space-y-2" onSubmit={submitChat}>
          <Label htmlFor="vs-chat">내 선택에 한마디</Label>
          <div className="flex items-end gap-2">
            <Textarea id="vs-chat" className="min-h-11 resize-none bg-card text-base" value={body} maxLength={80} rows={1}
              disabled={chatInputDisabled} onChange={(event) => setDraft({ body: event.target.value })} placeholder={placeholder} />
            <Button className="h-11 shrink-0 px-3" aria-label={checkingChat ? "전송 확인 중" : chatRetryIn ? `${chatRetryIn}초 후 전송` : "전송"}
              disabled={!canChat || !body.trim()} type="submit">
              {chatRetryIn ? `${chatRetryIn}초` : <Send aria-hidden="true" className="h-4 w-4" />}
            </Button>
          </div>
          <p className="text-right text-xs text-muted-foreground">{body.length} / 80자 · 3초 간격</p>
        </form>
      )}
      {receiptMessage && <p role="status" className="text-sm">{receiptMessage}</p>}
      <Sheet open={Boolean(roster)} onOpenChange={(open) => { if (!open) setListSide(null); }}>
        <SheetContent side="bottom" className="mx-auto flex max-h-[70dvh] max-w-lg flex-col rounded-t-3xl pb-8"
          onCloseAutoFocus={(event) => { event.preventDefault(); listTrigger.current?.focus(); }}>
          <SheetHeader className="pr-4">
            <SheetTitle>선택 {listSide} 참여자</SheetTitle>
            <SheetDescription className="[overflow-wrap:anywhere]">{listSide === "A" ? match.a : match.b} · {roster?.count}명</SheetDescription>
          </SheetHeader>
          {roster?.nicknames.length ? (
            <ul className="flex min-h-0 flex-wrap gap-2 overflow-y-auto overscroll-contain">
              {roster.nicknames.map((nickname, index) => (
                <li key={`${nickname}-${index}`} className="max-w-full rounded-full border bg-card px-3 py-2 text-sm [overflow-wrap:anywhere]">{nickname}</li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">아직 이 선택을 고른 사람이 없어요.</p>}
        </SheetContent>
      </Sheet>
    </>
  );
}
