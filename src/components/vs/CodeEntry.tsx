import { useState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function CodeEntry({ initialCode, error, pending, seconds, onEnter }: {
  initialCode: string;
  error: string;
  pending: boolean;
  seconds: number;
  onEnter: (value: string) => void;
}) {
  const [code, setCode] = useState(initialCode);
  return (
    <Card>
      <CardContent className="space-y-5 p-6">
        <KeyRound className="mx-auto h-9 w-9 text-primary" />
        <div className="text-center">
          <h2 className="text-xl font-bold">초대 코드로 입장해요</h2>
          <p className="mt-2 text-sm text-muted-foreground">주최자가 알려준 코드를 입력해 주세요.</p>
        </div>
        <div id="vs-disclosure" className="space-y-2 rounded-xl bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground">
          <p>주최자가 지정한 닉네임을 사용해요. 닉네임과 선택 진영은 진행 중 메인 화면에 공개돼요.</p>
          <p>채팅은 작성 당시 선택한 진영에 공개돼요. 확정된 결과와 채팅은 종료 후 2년간 보관돼요.</p>
          <p>채팅에 개인정보를 남기지 마세요.</p>
        </div>
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (!pending && !seconds && code.trim()) onEnter(code); }}>
          <Label htmlFor="vs-code">초대 코드</Label>
          <Input id="vs-code" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)}
            maxLength={100} placeholder="참여 코드 입력" className="h-14 text-center text-lg tracking-widest"
            aria-invalid={Boolean(error)} aria-describedby={error ? "vs-disclosure vs-code-error" : "vs-disclosure"} />
          {error && <p id="vs-code-error" role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="h-12 w-full rounded-xl" disabled={!code.trim() || pending || seconds > 0}>
            {pending ? "확인 중" : seconds ? `${seconds}초 후 확인` : "코드 확인"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
