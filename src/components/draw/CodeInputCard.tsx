import { filterCodeInput } from "@/lib/formValidation";
import { useId, useState } from "react";
import { Gift, AlertCircle, Mail } from "lucide-react";

interface CodeInputCardProps {
  onSubmit: (code: string) => void;
  error: string | null;
  loading: boolean;
  title?: string | null;
  description?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  initialValue?: string;
  messageHint?: string;
  messageStatus?: string;
  cooldownRemainingSeconds?: number;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

const CodeInputCard = ({ onSubmit, error, loading, title, description, startAt, endAt, initialValue = "", messageHint, messageStatus, cooldownRemainingSeconds = 0 }: CodeInputCardProps) => {
  const Icon = messageHint ? Mail : Gift;
  const [code, setCode] = useState(initialValue);
  const messageErrorId = useId();
  const isCoolingDown = cooldownRemainingSeconds > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim() && !loading && !isCoolingDown) onSubmit(code.trim());
  };

  return (
    <div className="animate-bounce-in flex flex-col items-center gap-6 w-full max-w-sm mx-auto">
      <div className="animate-float">
        <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Icon className="w-10 h-10 text-primary" />
        </div>
      </div>

      <div className="text-center space-y-2">
        <h1 className="text-2xl font-extrabold text-foreground">{title ?? "🎉 럭키 드로우"}</h1>
        <p className="text-muted-foreground text-sm">
          {description ?? "발급받은 코드를 입력하고 행운을 뽑아보세요!"}
        </p>
        {messageStatus && <p className="text-sm font-semibold text-foreground">{messageStatus}</p>}
      </div>

      <form onSubmit={handleSubmit} className="w-full space-y-3">
        <div className="relative">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(messageHint ? e.target.value : filterCodeInput(e.target.value))}
            placeholder="참여 코드 입력"
            maxLength={messageHint ? undefined : 10}
            autoComplete={messageHint ? "off" : undefined}
            aria-invalid={messageHint && error ? true : undefined}
            aria-describedby={messageHint && error ? messageErrorId : undefined}
            className={`w-full h-14 px-4 text-center text-lg font-bold tracking-widest rounded-2xl border-2 bg-card text-card-foreground placeholder:text-muted-foreground/50 placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-4 transition-all ${
              error
                ? "border-destructive focus:border-destructive focus:ring-destructive/10"
                : "border-border focus:border-primary focus:ring-primary/10"
            }`}
            disabled={loading || isCoolingDown}
          />
        </div>

        {error && (
          <div id={messageHint ? messageErrorId : undefined} role={messageHint ? "alert" : undefined} className="flex items-start gap-2 rounded-xl bg-destructive/5 border border-destructive/15 px-3 py-2.5 animate-pop">
            <AlertCircle className="w-4 h-4 text-destructive flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-destructive text-sm font-semibold">{error}</p>
              <p className="text-destructive/60 text-xs mt-0.5">코드를 다시 확인한 후 입력해 주세요</p>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={!code.trim() || loading || isCoolingDown}
          className="w-full h-14 rounded-2xl bg-primary text-primary-foreground font-bold text-lg shadow-[var(--shadow-soft)] hover:brightness-105 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition-all"
        >
          {isCoolingDown ? `${cooldownRemainingSeconds}초 후 다시 시도` : loading ? "확인 중..." : "코드 확인"}
        </button>
      </form>

      <p className="text-xs text-muted-foreground text-center leading-relaxed">
        이벤트 기간: {startAt || endAt
          ? `${startAt ? formatDateTime(startAt) : ""} ~ ${endAt ? formatDateTime(endAt) : ""}`
          : "무기한"}<br />
        {messageHint ?? "코드는 요청 시 발급됩니다"}
      </p>
    </div>
  );
};

export default CodeInputCard;
