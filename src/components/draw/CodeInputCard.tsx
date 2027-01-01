import { ParticipantIcon } from "./ParticipantPresentation";
import { type ReactNode, useId, useState } from "react";
import { Gift, AlertCircle, Mail, KeyRound } from "lucide-react";
import type { ContentType } from "@/lib/contentTypeConstants";

interface CodeInputCardProps {
  type: ContentType;
  onSubmit: (code: string) => void;
  onCodeChange?: (code: string) => void;
  error: string | null;
  loading: boolean;
  title?: string | null;
  description?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  initialValue?: string;
  status?: string;
  cooldownRemainingSeconds?: number;
  notice?: ReactNode;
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

const CodeInputCard = ({ type, onSubmit, onCodeChange, error, loading, title, description, startAt, endAt, initialValue = "", status, cooldownRemainingSeconds = 0, notice }: CodeInputCardProps) => {
  const versus = type === "VERSUS";
  const Icon = versus ? KeyRound : type === "MESSAGE" ? Mail : Gift;
  const [code, setCode] = useState(initialValue);
  const fieldId = useId();
  const errorId = useId();
  const noticeId = useId();
  const accessibleError = type !== "DRAW" && Boolean(error);
  const describedBy = [notice && noticeId, accessibleError && errorId].filter(Boolean).join(" ") || undefined;
  const hasCode = Boolean(versus ? code.trim() : code);
  const isCoolingDown = cooldownRemainingSeconds > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasCode && !loading && !isCoolingDown) onSubmit(code);
  };

  return (
    <div className="flex flex-col items-center gap-6 w-full max-w-sm mx-auto">
      <ParticipantIcon>
        <Icon className="w-10 h-10 text-primary" />
      </ParticipantIcon>

      <div className={versus ? "w-full text-center space-y-2 [overflow-wrap:anywhere]" : "text-center space-y-2"}>
        <h1 className="text-2xl font-extrabold text-foreground">{title ?? "🎉 럭키 드로우"}</h1>
        <p className="text-muted-foreground text-sm">
          {description ?? "발급받은 코드를 입력하고 행운을 뽑아보세요!"}
        </p>
        {status && <p className="text-sm font-semibold text-foreground">{status}</p>}
      </div>

      {notice && <div id={noticeId} className="w-full space-y-2 rounded-xl bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground">{notice}</div>}

      <form onSubmit={handleSubmit} className="w-full space-y-3">
        <div className="relative">
          {versus && <label htmlFor={fieldId} className="sr-only">초대 코드</label>}
          <input
            id={versus ? fieldId : undefined}
            type="text"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              onCodeChange?.(e.target.value);
            }}
            placeholder="참여 코드 입력"
            maxLength={versus ? 100 : undefined}
            autoComplete={type !== "DRAW" ? "off" : undefined}
            aria-invalid={accessibleError || undefined}
            aria-describedby={describedBy}
            className={`w-full h-14 px-4 text-center text-lg font-bold tracking-widest rounded-2xl border-2 bg-card text-card-foreground placeholder:text-muted-foreground/50 placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:ring-4 transition-[border-color,box-shadow] ${
              error
                ? "border-destructive focus:border-destructive focus:ring-destructive/10"
                : "border-border focus:border-primary focus:ring-primary/10"
            }`}
            disabled={!versus && (loading || isCoolingDown)}
          />
        </div>

        {error && (
          <div id={accessibleError ? errorId : undefined} role={type !== "DRAW" ? "alert" : undefined} className="flex items-start gap-2 rounded-xl bg-destructive/5 border border-destructive/15 px-3 py-2.5">
            <AlertCircle className="w-4 h-4 text-destructive flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-destructive text-sm font-semibold">{error}</p>
              <p className="text-destructive/60 text-xs mt-0.5">코드를 다시 확인한 후 입력해 주세요{versus ? "." : ""}</p>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={!hasCode || loading || isCoolingDown}
          className="w-full h-14 rounded-2xl bg-primary text-primary-foreground font-bold text-lg shadow-[var(--shadow-soft)] hover:brightness-105 disabled:opacity-40 disabled:pointer-events-none transition-[background-color,border-color,color,filter]"
        >
          {isCoolingDown ? `${cooldownRemainingSeconds}초 후 다시 시도` : loading ? "확인 중..." : "코드 확인"}
        </button>
      </form>

      {!versus && <p className="text-xs text-muted-foreground text-center leading-relaxed">
        이벤트 기간: {startAt || endAt
          ? `${startAt ? formatDateTime(startAt) : ""} ~ ${endAt ? formatDateTime(endAt) : ""}`
          : "무기한"}<br />
        {type === "MESSAGE" ? "주최자가 공유한 초대 코드를 입력해 주세요." : "코드는 요청 시 발급돼요."}
      </p>}
    </div>
  );
};

export default CodeInputCard;
