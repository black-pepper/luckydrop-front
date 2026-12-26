import { ArrowLeft, Copy } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getContentTypeLabel } from "@/lib/contentTypeConstants";

interface Props {
  title: string;
  type: string;
  code: string;
  shareLink: string;
  sharePath?: string;
  copied: boolean;
  onCopy: () => void;
}

export function ContentDetailHeader({
  title,
  type,
  code,
  shareLink,
  sharePath = `/draw/${code}`,
  copied,
  onCopy,
}: Props) {
  return (
    <header className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <Button asChild size="icon" variant="ghost" className="shrink-0">
          <Link to="/manage" aria-label="내 콘텐츠로 돌아가기">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="break-words text-xl font-bold text-foreground">
            {title}
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <Badge variant="outline">{getContentTypeLabel(type)}</Badge>
            <span className="break-all font-mono text-xs text-muted-foreground">
              {code}
            </span>
          </div>
        </div>
      </div>
      <div className="flex max-w-full items-center gap-2 overflow-hidden rounded-md bg-muted px-3 py-1.5 text-xs">
        <Link
          to={sharePath}
          className="truncate text-muted-foreground"
          title={shareLink}
        >
          {shareLink}
        </Link>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 shrink-0 px-2"
          onClick={onCopy}
        >
          <Copy className="mr-1 h-3.5 w-3.5" />
          {copied ? "복사됨" : "복사"}
        </Button>
      </div>
    </header>
  );
}
