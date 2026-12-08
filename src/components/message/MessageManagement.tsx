import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  deleteMessage, drawMessage, getMessageSummary, getReceivedMessage, getReceivedMessages,
} from "@/api/messageDraw";
import type { ManageContentDetailResponse, MessageSummary, ReceivedMessage } from "@/api/types";
import { ApiError } from "@/api/client";
import { ManagementListItem, ManagementStatus } from "@/components/manage/ManagementListItem";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { ContentInfoField } from "@/components/manage/ContentInfoField";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { isUncertainWrite, getManageApiErrorMessage } from "@/lib/apiError";
import { messagePhase, messagePhaseLabels } from "@/lib/messageDraw";
import { useMessagePeriod } from "@/hooks/useMessagePeriod";
import { MessageCodes } from "./MessageCodes";
import { DeleteMessage } from "./DeleteMessage";

const listStatusClass = "text-center text-muted-foreground py-6 text-sm";
const messageBodyClass = "whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-foreground";

function dateOrder(value?: string | null) {
  const timestamp = Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? timestamp : -Infinity;
}

function formatDate(value?: string | null) {
  const timestamp = dateOrder(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString("ko-KR") : "미지정";
}

function compareDrawnMessages(first: ReceivedMessage, second: ReceivedMessage) {
  const firstTime = dateOrder(first.drawnAt);
  const secondTime = dateOrder(second.drawnAt);
  if (firstTime !== secondTime) return secondTime - firstTime;
  if (Number.isFinite(firstTime)) {
    // OffsetDateTime can contain sub-millisecond precision that Date.parse discards.
    const firstFraction = (first.drawnAt?.match(/\.\d{3}(\d+)/)?.[1] ?? "").padEnd(6, "0");
    const secondFraction = (second.drawnAt?.match(/\.\d{3}(\d+)/)?.[1] ?? "").padEnd(6, "0");
    if (firstFraction !== secondFraction) return Number(secondFraction) - Number(firstFraction);
  }
  return second.messageId - first.messageId;
}

const drawLabels: Record<MessageSummary["drawState"], string> = {
  NOT_STARTED: "아직 접수가 시작되지 않았습니다",
  EMPTY: "도착한 메시지가 없습니다",
  ALL_OPENED: "받은 메시지를 모두 뽑았습니다",
  AVAILABLE: "메시지 한 장 뽑기",
};

type MessageAction = "draw" | "delete" | "detail";

export function MessageManagement({ content }: { content: ManageContentDetailResponse }) {
  const contentCode = content.code;
  const [tab, setTab] = useState("info");
  const [codesVisited, setCodesVisited] = useState(false);
  const [snapshot, setSnapshot] = useState<{ summary: MessageSummary; messages: ReceivedMessage[] }>();
  const [messageDetail, setMessageDetail] = useState<ReceivedMessage>();
  const [action, setAction] = useState<MessageAction>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState<{ action: MessageAction; message: string }>();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const inFlight = useRef<MessageAction | undefined>(undefined);
  const readInFlight = useRef<Promise<void> | null>(null);
  const selectedTab = useRef("info");
  const detailVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const mounted = useRef(false);
  const shareLink = new URL(`/draw/${encodeURIComponent(contentCode)}`, window.location.origin).href;
  const summary = snapshot?.summary;
  const drawnMessages = snapshot?.messages.filter((message) => message.drawn === true).sort(compareDrawnMessages);
  const disabled = Boolean(action || loading || loadError);

  const refresh = useCallback(() => {
    if (!mounted.current) return;
    if (readInFlight.current) return readInFlight.current;
    setLoading(true);
    const request = Promise.allSettled([
      getMessageSummary(contentCode), getReceivedMessages(contentCode),
    ]).then(([summaryResult, messagesResult]) => {
      if (!mounted.current || readInFlight.current !== request) return;
      if (summaryResult.status === "rejected") throw summaryResult.reason;
      if (messagesResult.status === "rejected") throw messagesResult.reason;
      setSnapshot({ summary: summaryResult.value, messages: messagesResult.value });
      setLoadError("");
    }).catch((error) => {
      if (mounted.current && readInFlight.current === request) {
        setLoadError(getManageApiErrorMessage(error, "받은 메시지를 불러오지 못했어요."));
      }
    }).finally(() => {
      if (readInFlight.current === request) {
        readInFlight.current = null;
        if (mounted.current) setLoading(false);
      }
    });
    readInFlight.current = request;
    return request;
  }, [contentCode]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      readInFlight.current = null;
      detailVersion.current += 1;
    };
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const nextBoundary = summary?.submissionStatus === "SCHEDULED" ? content.startAt
    : summary?.submissionStatus === "OPEN" ? summary.endAt : null;
  const refreshAtBoundary = useCallback(async () => {
    // A read already in progress may have sampled the period before the boundary.
    await readInFlight.current;
    if (!inFlight.current || inFlight.current === "detail") void refresh();
  }, [refresh]);
  useMessagePeriod(nextBoundary, refreshAtBoundary);

  function changeTab(next: string) {
    if (selectedTab.current === next) return;
    selectedTab.current = next;
    detailVersion.current += 1;
    setMessageDetail(undefined);
    setTab(next);
    if (next === "codes") setCodesVisited(true);
    if ((next === "draw" || next === "history") && (!inFlight.current || inFlight.current === "detail")) {
      void refresh();
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopyError(false);
      setCopied(true);
    } catch {
      setCopyError(true);
    }
  }

  async function handleAction(kind: MessageAction, run: () => Promise<void>, fallback: string) {
    if (inFlight.current || readInFlight.current || loadError || !mounted.current) return;
    inFlight.current = kind;
    setAction(kind);
    setActionError(undefined);
    let shouldRefresh = kind !== "detail";
    const version = detailVersion.current;
    try {
      await run();
    } catch (error) {
      const message = getManageApiErrorMessage(error, fallback);
      const uncertain = kind === "draw" && isUncertainWrite(error);
      if (mounted.current && (kind !== "detail" || version === detailVersion.current)) {
        setActionError({
          action: kind,
          message: uncertain ? `${message} 갱신된 뽑은 메시지에서 결과를 확인해 주세요.` : message,
        });
      }
      shouldRefresh ||= error instanceof ApiError && error.status === 404;
    } finally {
      if (mounted.current) {
        setAction(undefined);
        if (shouldRefresh) await refresh();
      }
      inFlight.current = undefined;
    }
  }

  function handleDraw(event: MouseEvent<HTMLButtonElement>) {
    if (disabled || summary?.drawState !== "AVAILABLE" || event.detail > 1) return;
    void handleAction("draw", async () => { await drawMessage(contentCode); }, "메시지를 뽑지 못했어요.");
  }

  function openDetail(item: ReceivedMessage, trigger: HTMLButtonElement) {
    const version = ++detailVersion.current;
    void handleAction("detail", async () => {
      const detail = await getReceivedMessage(contentCode, item.messageId);
      if (version === detailVersion.current) {
        detailTrigger.current = trigger;
        setMessageDetail(detail);
      }
    }, "메시지를 불러오지 못했어요.");
  }

  const readFeedback = loadError && (
    <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">
        {loadError} {snapshot && "마지막으로 불러온 정보를 표시하고 있어요."}
      </p>
      <Button variant="outline" size="sm" disabled={Boolean(action || loading)} onClick={refresh}>
        다시 불러오기
      </Button>
    </div>
  );
  const initialFeedback = !snapshot && !loadError && (
    <p role="status" className={listStatusClass}>불러오는 중...</p>
  );

  return (
    <section>
      <ContentDetailHeader
        title={content.title}
        type="MESSAGEBOX"
        code={contentCode}
        shareLink={shareLink}
        copied={copied}
        onCopy={copyLink}
      />
      {copyError && (
        <p role="status" className="mb-3 text-sm">
          참여 링크를 선택해서 직접 복사해 주세요.
        </p>
      )}
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList
          aria-label="메시지 뽑기 관리"
          className="mb-4 h-auto max-w-full flex-wrap justify-start"
        >
          <TabsTrigger value="info">기본정보</TabsTrigger>
          <TabsTrigger value="draw">메시지 뽑기</TabsTrigger>
          <TabsTrigger value="history">받은 메시지</TabsTrigger>
          <TabsTrigger value="codes">코드</TabsTrigger>
        </TabsList>
        <TabsContent value="info">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">기본정보</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ContentInfoField label="콘텐츠 이름" value={content.title} />
              <ContentInfoField label="설명" value={content.description} />
              <div className="grid grid-cols-2 gap-3">
                <ContentInfoField label="시작일" value={formatDate(content.startAt)} />
                <ContentInfoField label="종료일" value={formatDate(content.endAt)} />
              </div>
              <ContentInfoField label="생성일" value={formatDate(content.createdAt)} muted />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="draw" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle className="text-base">메시지 뽑기</CardTitle>
              {summary && !loadError && (
                <Button variant="outline" size="sm" disabled={disabled} onClick={refresh}>
                  새로고침
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              {initialFeedback}
              {summary && (
                <>
                  <dl className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-muted/60 p-4 space-y-2">
                      <dt className="text-sm font-medium text-muted-foreground">받은 메시지</dt>
                      <dd className="text-3xl font-bold text-foreground">
                        {summary.receivedCount}<span className="ml-1 text-sm font-normal text-muted-foreground">통</span>
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted/60 p-4 space-y-2">
                      <dt className="text-sm font-medium text-muted-foreground">뽑을 수 있는 메시지</dt>
                      <dd className="text-3xl font-bold text-foreground">
                        {summary.unopenedCount}<span className="ml-1 text-sm font-normal text-muted-foreground">통</span>
                      </dd>
                    </div>
                  </dl>
                  <p className="text-sm text-muted-foreground">
                    {messagePhaseLabels[messagePhase(summary.submissionStatus)]} · {Number.isFinite(dateOrder(summary.endAt))
                      ? `마감 ${new Date(summary.endAt).toLocaleString("ko-KR", {
                        year: "numeric", month: "numeric", day: "numeric",
                        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
                      })}`
                      : "마감 시각 미지정"}
                  </p>
                  <Button
                    variant={summary.drawState === "AVAILABLE" ? "default" : "secondary"}
                    className={`w-full h-11 font-semibold${summary.drawState === "AVAILABLE" ? "" : " bg-muted text-muted-foreground"}`}
                    disabled={disabled || summary.drawState !== "AVAILABLE"}
                    onClick={handleDraw}
                  >
                    {action === "draw" ? "메시지를 뽑는 중..." : drawLabels[summary.drawState]}
                  </Button>
                </>
              )}
              {readFeedback}
              {actionError?.action === "draw" && (
                <p role="alert" className="text-sm text-destructive">{actionError.message}</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-base">뽑은 메시지</CardTitle>
              {drawnMessages && (
                <span className="text-sm text-muted-foreground" aria-live="polite">총 {drawnMessages.length}통</span>
              )}
            </CardHeader>
            <CardContent className="space-y-3 pt-2">
              {!snapshot && !loadError && <p className={listStatusClass}>불러오는 중...</p>}
              {drawnMessages && (
                <>
                  {drawnMessages.length === 0 && <p className={listStatusClass}>뽑은 메시지가 없습니다</p>}
                  {drawnMessages.map((item, index) => (
                    <article key={item.messageId} className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{drawnMessages.length - index}번째</span>
                        <span className="ml-auto text-right">뽑은 시각 {formatDate(item.drawnAt)}</span>
                      </div>
                      <p className={messageBodyClass}>{item.body}</p>
                    </article>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="history">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">받은 메시지</CardTitle></CardHeader>
            <CardContent className="space-y-3 pt-2">
              {initialFeedback}
              {readFeedback}
              {actionError && actionError.action !== "draw" && (
                <p role="alert" className="text-sm text-destructive">{actionError.message}</p>
              )}
              {snapshot?.messages.length === 0 && <p className={listStatusClass}>받은 메시지가 없습니다</p>}
              {snapshot?.messages.map((item) => (
                <ManagementListItem
                  key={item.messageId}
                  actions={!item.drawn && (
                    <DeleteMessage disabled={disabled} onConfirm={() => {
                      void handleAction("delete", () => deleteMessage(contentCode, item.messageId), "메시지를 삭제하지 못했어요.");
                    }} />
                  )}
                >
                  <div className="space-y-2">
                    {item.drawn && <ManagementStatus drawn>뽑힘</ManagementStatus>}
                    <p className={messageBodyClass}>{item.body}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={disabled}
                      onClick={(event) => openDetail(item, event.currentTarget)}
                    >
                      메시지 상세
                    </Button>
                  </div>
                </ManagementListItem>
              ))}
            </CardContent>
          </Card>
          <Dialog open={Boolean(messageDetail)} onOpenChange={(open) => { if (!open) setMessageDetail(undefined); }}>
            <DialogContent
              className="w-[calc(100%_-_2rem)] max-h-[calc(100dvh_-_2rem)] grid-rows-[auto_auto_minmax(0,1fr)] rounded-lg"
              onCloseAutoFocus={(event) => {
                if (detailTrigger.current?.isConnected) {
                  event.preventDefault();
                  detailTrigger.current.focus();
                }
              }}
            >
              <DialogTitle className="pr-6">메시지 상세</DialogTitle>
              {messageDetail && (
                <>
                  <DialogDescription>{messageDetail.drawn ? `뽑힘 · ${formatDate(messageDetail.drawnAt)}` : "미추첨"}</DialogDescription>
                  <p tabIndex={0} className={`${messageBodyClass} min-w-0 overflow-y-auto`}>{messageDetail.body}</p>
                </>
              )}
            </DialogContent>
          </Dialog>
        </TabsContent>
        <TabsContent value="codes" forceMount className="data-[state=inactive]:hidden">
          {codesVisited && <MessageCodes contentCode={contentCode} active={tab === "codes"} />}
        </TabsContent>
      </Tabs>
    </section>
  );
}
