import { useState, type FormEvent } from "react";
import { Check, Send } from "lucide-react";
import type { Match, ParticipantState, Side } from "@/api/versus";
import { PrimaryAction, ResultSurface } from "@/components/draw/ParticipantPresentation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TallyCards } from "@/components/vs/Arena";
import { matchProgress, matchTitle } from "@/lib/versus";

export default function PlayMatch({
  match, state, canVote, voting, onVote, error,
  canChat, checkingChat, chatInputDisabled, chatRetryIn, receiptMessage, onChat,
}: {
  match: Match; state: ParticipantState;
  canVote: boolean; voting: boolean; onVote: (side: Side | null) => void; error: string;
  canChat: boolean; checkingChat: boolean; chatInputDisabled: boolean; chatRetryIn: number; receiptMessage: string;
  onChat: (body: string, onAccepted: () => void) => void;
}) {
  const [draft, setDraft] = useState({ body: "" });
  const { body } = draft;
  const closed = match.phase === "CLOSED";

  function submitChat(event: FormEvent) {
    event.preventDefault();
    if (!canChat || !body.trim()) return;
    onChat(body.trim(), () => {
      setDraft((current) => current === draft ? { body: "" } : current);
    });
  }

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-wrap justify-between gap-2">
          <Badge variant="outline">{matchProgress(state.mode, match)}</Badge>
          <Badge variant="secondary">{closed ? "투표 마감" : state.status === "PAUSED" ? "중단" : "투표 진행 중"}</Badge>
        </div>
        <h2 className="[overflow-wrap:anywhere] text-center text-xl font-extrabold leading-relaxed">{matchTitle(state.mode, match)}</h2>
        {closed && state.finalTally ? (
          <ResultSurface>
            <p className="text-sm font-semibold">이번 대결 결과</p>
            <TallyCards match={match} tally={state.finalTally} />
            <p className="mt-3 text-center text-xs text-muted-foreground">다음 대결이 시작되면 화면이 자동으로 바뀌어요.</p>
          </ResultSurface>
        ) : <>
          <div className="grid grid-cols-2 gap-3">
            {(["A", "B"] as const).map((side) => <button key={side} type="button" disabled={!canVote}
              aria-pressed={state.side === side} onClick={() => onVote(side)}
              className={`min-h-36 min-w-0 rounded-2xl border-2 p-4 text-left focus-visible:ring-2 focus-visible:ring-ring sm:p-5 ${state.side === side ? "border-primary" : "border-transparent"} ${side === "A" ? "bg-primary/10" : "bg-secondary/25"}`}>
              <span className="text-xs text-muted-foreground">선택 {side}</span>
              <p className="mt-3 [overflow-wrap:anywhere] font-bold">{side === "A" ? match.a : match.b}</p>
              <span className={`mt-4 flex items-center gap-1 text-xs font-semibold ${state.side === side ? "" : "invisible"}`}><Check className="h-3 w-3" /> 내 선택</span>
            </button>)}
          </div>
          <p role="status" className="mt-5 text-center text-sm">{voting ? "선택 확인 중" : state.side ? `지금은 ${state.side}를 선택했어요.` : "두 선택지 중 하나를 골라 주세요."}</p>
          <Button variant="ghost" disabled={state.side === null || !canVote} className="mt-2 w-full" onClick={() => onVote(null)}>선택 취소</Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">마감 전까지 선택을 바꿀 수 있어요.</p>
        </>}
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
      {match.phase === "OPEN" && (
        <form className="space-y-3 border-t pt-5" onSubmit={submitChat}>
          <Label htmlFor="vs-chat">내 선택에 한마디</Label>
          <Textarea id="vs-chat" className="min-h-24 resize-none rounded-2xl bg-card px-4 py-3 text-base" value={body} maxLength={80}
            disabled={chatInputDisabled}
            onChange={(event) => setDraft({ body: event.target.value })}
            placeholder={!state.chatEnabled ? "주최자가 채팅을 잠시 멈췄어요" : state.side ? "이 선택을 고른 이유가 있나요?" : "먼저 선택해 주세요"} />
          <p className="text-right text-sm text-muted-foreground">{body.length} / 80자 · 3초 간격</p>
          <PrimaryAction className="flex items-center justify-center gap-2" disabled={!canChat || !body.trim()} type="submit">
            <Send aria-hidden="true" className="h-4 w-4" />
            {checkingChat ? "전송 확인 중" : chatRetryIn ? `${chatRetryIn}초 후 전송` : "전송"}
          </PrimaryAction>
        </form>
      )}
      {receiptMessage && <p role="status" className="mt-3 text-sm">{receiptMessage}</p>}
    </>
  );
}
