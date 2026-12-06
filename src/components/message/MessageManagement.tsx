import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Inbox, MailOpen } from "lucide-react";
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
import { isUncertainWrite, manageMessageError, messagePhase, messagePhaseLabels } from "@/lib/messageDraw";
import { useMessagePeriod } from "@/hooks/useMessagePeriod";
import { MessageCodes } from "./MessageCodes";
import { DeleteMessage } from "./DeleteMessage";

const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString("ko-KR") : "미지정";
const drawLabels = {
  NOT_STARTED: "메시지 접수가 시작되면 뽑을 수 있어요.",
  EMPTY: "도착한 메시지가 없어요.",
  ALL_OPENED: "모두 뽑았어요.",
  AVAILABLE: "",
};

export function MessageManagement({ content }: { content: ManageContentDetailResponse }) {
  const contentCode = content.code;
  const [tab, setTab] = useState("info");
  const [codesVisited, setCodesVisited] = useState(false);
  const [summary, setSummary] = useState<MessageSummary>();
  const [messages, setMessages] = useState<ReceivedMessage[]>([]);
  const [result, setResult] = useState<ReceivedMessage>();
  const [messageDetail, setMessageDetail] = useState<ReceivedMessage>();
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const inFlight = useRef(false);
  const selectedTab = useRef("info");
  const readVersion = useRef(0);
  const detailVersion = useRef(0);
  const mounted = useRef(false);
  const shareLink = new URL(`/draw/${encodeURIComponent(contentCode)}`, window.location.origin).href;

  const refresh = useCallback(async () => {
    if (!mounted.current) return;
    const version = ++readVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const [currentSummary, currentMessages] = await Promise.all([
        getMessageSummary(contentCode), getReceivedMessages(contentCode),
      ]);
      if (version !== readVersion.current) return;
      setSummary(currentSummary);
      setMessages(currentMessages);
    } catch (error) {
      if (version !== readVersion.current) return;
      detailVersion.current += 1;
      setSummary(undefined);
      setMessages([]);
      setResult(undefined);
      setMessageDetail(undefined);
      setLoadError(manageMessageError(error, "받은 메시지를 불러오지 못했어요."));
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  }, [contentCode]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      readVersion.current += 1;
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
  const refreshAtBoundary = useCallback(() => {
    if (summary) void refresh();
  }, [summary, refresh]);
  useMessagePeriod(nextBoundary, refreshAtBoundary);

  function changeTab(next: string) {
    if (selectedTab.current === next) return;
    selectedTab.current = next;
    detailVersion.current += 1;
    setMessageDetail(undefined);
    setTab(next);
    setActionError("");
    if (next === "codes") setCodesVisited(true);
    if (next === "draw" || next === "history") void refresh();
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

  async function handleAction(action: () => Promise<void>, fallback: string, reloadAfterAction: boolean) {
    if (inFlight.current || !mounted.current) return;
    inFlight.current = true;
    setPending(true);
    setActionError("");
    let resourceMissing = false;
    try {
      await action();
    } catch (error) {
      setActionError(manageMessageError(error, fallback));
      resourceMissing = error instanceof ApiError && error.status === 404;
    } finally {
      if (reloadAfterAction || resourceMissing) await refresh();
      inFlight.current = false;
      setPending(false);
    }
  }

  function handleDraw(event: MouseEvent<HTMLButtonElement>) {
    if (loading || summary?.drawState !== "AVAILABLE" || event.detail > 1) return;
    void handleAction(async () => {
      setResult(undefined);
      try {
        setResult(await drawMessage(contentCode));
      } catch (error) {
        if (isUncertainWrite(error)) {
          const message = manageMessageError(error, "추첨 결과를 확인하지 못했어요.");
          setActionError(`${message} 갱신된 받은 메시지를 확인해 주세요.`);
          return;
        }
        throw error;
      }
    }, "메시지를 뽑지 못했어요.", true);
  }

  const feedback = (
    <>
      {loading && <p role="status" className="text-center text-muted-foreground py-6 text-sm">불러오는 중...</p>}
      {loadError && (
        <div className="space-y-2">
          <p role="alert" className="text-destructive">{loadError}</p>
          <Button variant="outline" disabled={pending} onClick={refresh}>다시 불러오기</Button>
        </div>
      )}
      {actionError && <p role="alert" className="text-destructive">{actionError}</p>}
    </>
  );

  return (
    <section className="[&_h2]:text-lg [&_h2]:font-bold">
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
        <TabsContent value="draw">
          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2"><Inbox /> 받은 편지함</h2>
            {feedback}
            {summary && (
              <>
                <dl className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-manage-muted p-4">
                    <dt className="text-sm">받은 메시지</dt>
                    <dd className="mt-1 text-3xl font-bold">
                      {summary.receivedCount}<small className="ml-1 text-sm">통</small>
                    </dd>
                  </div>
                  <div className="rounded-xl bg-manage-muted p-4">
                    <dt className="text-sm">뽑을 수 있는 메시지</dt>
                    <dd className="mt-1 text-3xl font-bold">
                      {summary.unopenedCount}<small className="ml-1 text-sm">통</small>
                    </dd>
                  </div>
                </dl>
                <p>{messagePhaseLabels[messagePhase(summary.submissionStatus)]} · {summary.endAt ? `마감 ${formatDate(summary.endAt)}` : "마감 시각 미지정"}</p>
                {drawLabels[summary.drawState] && <p>{drawLabels[summary.drawState]}</p>}
              </>
            )}
            <Button
              className="bg-manage-accent hover:bg-manage-accent/90"
              disabled={pending || loading || summary?.drawState !== "AVAILABLE"}
              onClick={handleDraw}
            >
              <MailOpen /> 메시지 한 장 뽑기
            </Button>
            {result && (
              <section aria-live="polite">
                <h3>뽑은 메시지</h3>
                <blockquote className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-4 [overflow-wrap:anywhere]">
                  {result.body}
                </blockquote>
              </section>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="history">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">받은 메시지</CardTitle></CardHeader>
            <CardContent className="space-y-3 pt-2">
              {feedback}
              {summary && !loading && messages.length === 0 && <p>도착한 메시지가 없어요.</p>}
              {!loading && messages.map((item) => (
                <ManagementListItem
                  key={item.messageId}
                  actions={!item.drawn && (
                    <DeleteMessage disabled={pending || loading} onConfirm={() => {
                      void handleAction(() => deleteMessage(contentCode, item.messageId), "메시지를 삭제하지 못했어요.", true);
                    }} />
                  )}
                >
                  <div className="space-y-2">
                    {item.drawn && <ManagementStatus drawn>뽑힘</ManagementStatus>}
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-foreground">{item.body}</p>
                    <Button size="sm" variant="outline" disabled={pending || loading} onClick={() => {
                      const version = ++detailVersion.current;
                      void handleAction(async () => {
                        const detail = await getReceivedMessage(contentCode, item.messageId);
                        if (version === detailVersion.current) setMessageDetail(detail);
                      }, "메시지를 불러오지 못했어요.", false);
                    }}>메시지 상세</Button>
                  </div>
                </ManagementListItem>
              ))}
            </CardContent>
          </Card>
          <Dialog open={Boolean(messageDetail)} onOpenChange={(open) => { if (!open) setMessageDetail(undefined); }}>
            <DialogContent>
              <DialogTitle>메시지 상세</DialogTitle>
              {messageDetail && (
                <>
                  <DialogDescription>{messageDetail.drawn ? `뽑힘 · ${formatDate(messageDetail.drawnAt)}` : "미추첨"}</DialogDescription>
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{messageDetail.body}</p>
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
