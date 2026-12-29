import { Button } from "@/components/ui/button";
import { ApiError } from "@/api/client";

export function StreamNotice({ phase, error, onRetry, participant = false }: {
  phase: string;
  error?: unknown;
  onRetry: () => void;
  participant?: boolean;
}) {
  if (phase === "denied") {
    return <p role="alert" className="text-sm text-destructive">
      {participant ? "초대 코드의 접근 권한을 확인해 주세요." : "게임을 열 수 없거나 접근 권한이 없습니다."}
    </p>;
  }
  if (phase === "waiting") {
    return <div className="space-y-3">
      <p role="status" className="text-sm text-muted-foreground">주최자가 아직 대기실을 열지 않았어요.</p>
      <Button variant="outline" onClick={onRetry}>다시 확인</Button>
    </div>;
  }
  if (phase === "connecting" || phase === "reconnecting") {
    if (participant && error instanceof ApiError && error.errorCode === "VERSUS_CONFLICT") {
      return <p role="status" className="text-sm text-muted-foreground">지금은 입장할 수 없어요. 주최자가 게임을 열면 다시 연결해요.</p>;
    }
    return <p role="status" className="text-sm text-muted-foreground">{phase === "connecting"
      ? "게임 상태를 불러오는 중"
      : participant ? "연결을 다시 확인하고 있어요." : "게임 상태를 다시 연결하고 있습니다."}
      {error instanceof ApiError && error.retryAfterSeconds ? ` (${error.retryAfterSeconds}초 후 재시도)` : ""}
    </p>;
  }
  return null;
}
