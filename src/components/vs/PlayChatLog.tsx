import { Component, createRef } from "react";
import { MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { useVersusChatHistory } from "@/hooks/useVersusChatHistory";

const timeFormat = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default class PlayChatLog extends Component<ReturnType<typeof useVersusChatHistory>> {
  private list = createRef<HTMLDivElement>();
  private followLatest = true;
  private anchors = new Map<string, number>();
  private restoredTop: number | null = null;

  componentDidMount() {
    this.restorePosition();
  }

  getSnapshotBeforeUpdate() {
    // Read the previous DOM before React replaces rows. An incoming SSE frame
    // can be rendered before the browser delivers a pending scroll event.
    this.rememberPosition();
    return null;
  }

  componentDidUpdate() {
    this.restorePosition();
  }

  private rememberPosition() {
    const el = this.list.current;
    if (!el || this.restoredTop === el.scrollTop) return;
    this.followLatest = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    this.anchors.clear();
    if (this.followLatest) return;
    const top = el.getBoundingClientRect().top;
    for (const row of el.querySelectorAll<HTMLElement>("[data-chat-code]")) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > top && rect.top < top + el.clientHeight) {
        this.anchors.set(row.dataset.chatCode!, rect.top - top);
      }
    }
  }

  private restorePosition() {
    const el = this.list.current;
    if (!el) return;
    if (this.followLatest) {
      el.scrollTop = el.scrollHeight;
    } else {
      const top = el.getBoundingClientRect().top;
      const rows = el.querySelectorAll<HTMLElement>("[data-chat-code]");
      for (const row of rows) {
        const offset = this.anchors.get(row.dataset.chatCode!);
        if (offset === undefined) continue;
        el.scrollTop += row.getBoundingClientRect().top - top - offset;
        break;
      }
    }
    // A shorter provisional window can also clamp scrollTop during a revision change.
    this.restoredTop = el.scrollTop;
  }

  render() {
    const { items, totalCount, hasOlder, pending, error, loadOlder } = this.props;
    return (
      <section aria-labelledby="vs-live-chat" className="overflow-hidden rounded-2xl border bg-card">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h3 id="vs-live-chat" className="flex items-center gap-2 text-sm font-bold">
            <MessageCircle aria-hidden="true" className="h-4 w-4" /> 실시간 이야기
          </h3>
          <span className="text-xs text-muted-foreground">{totalCount}개</span>
        </div>
        {(hasOlder || pending || error) && (
          <div className="border-b px-3 py-1 text-center">
            <Button variant="ghost" size="sm" disabled={pending} onClick={loadOlder}>
              {pending ? "이전 이야기 불러오는 중" : error ? "이전 이야기 다시 불러오기" : "이전 이야기 보기"}
            </Button>
            {error && <p role="status" className="text-xs text-muted-foreground">이전 이야기를 불러오지 못했어요.</p>}
          </div>
        )}
        <div ref={this.list} role="log" aria-label="실시간 채팅" aria-relevant="additions" tabIndex={0}
          className="h-48 space-y-2 overflow-y-auto overscroll-contain px-3 py-3 [overflow-anchor:none] sm:h-56">
          {!items.length && <p className="flex h-full items-center justify-center text-sm text-muted-foreground">아직 이야기가 없어요.</p>}
          {[...items].reverse().map((chat) => (
            <article key={chat.chatCode} data-chat-code={chat.chatCode}
              className={`rounded-xl border p-2.5 ${chat.side === "A" ? "border-primary/20 bg-primary/5" : "border-secondary bg-secondary/15"}`}>
              <div className="mb-1 flex items-start gap-2">
                <Badge variant={chat.side === "A" ? "default" : "secondary"} className="shrink-0 px-1.5 py-0">{chat.side}</Badge>
                <span className="min-w-0 text-xs font-semibold [overflow-wrap:anywhere]">{chat.nickname}</span>
                <time className="ml-auto shrink-0 text-xs text-muted-foreground" dateTime={chat.createdAt}>
                  {timeFormat.format(new Date(chat.createdAt))}
                </time>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{chat.body}</p>
            </article>
          ))}
        </div>
      </section>
    );
  }
}
