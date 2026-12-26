import type { ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import type { HostState, VersusAction } from "@/api/versus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hostNextAction, matchProgress, matchTitle, roundLabel } from "@/lib/versus";

export default function RunGame({ state, disabled, setup, onControl, onChat, onHide, error }: {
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
