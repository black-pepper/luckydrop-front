import { ManagementListItem, ManagementStatus } from "@/components/manage/ManagementListItem";
import { useReducer, useRef, useState, type MouseEvent } from "react";
import { Inbox, MailOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { ContentInfoField } from "@/components/manage/ContentInfoField";
import { messagePhaseLabels } from "@/lib/messageDraw";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { deleteMessage, drawMessage, getMessageManagement } from "@/api/messageDraw";
import { useMessageOwner } from "@/hooks/useMessageOwner";
import { MessageCodes } from "./MessageCodes";
import { DeleteMessage } from "./DeleteMessage";

export function MessageManagement({ contentCode }: { contentCode: string }) {
  const owner = useMessageOwner();
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [selected, setSelected] = useState<number>();
  const [drawing, setDrawing] = useState(false);
  const drawInFlight = useRef(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const shareLink = window.location.origin + "/draw/" + contentCode;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopyError(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopyError(true);
    }
  }
  async function handleDraw(event: MouseEvent<HTMLButtonElement>) {
    if (drawInFlight.current || event.detail > 1) return;
    drawInFlight.current = true;
    setDrawing(true);
    try {
      setSelected(await drawMessage(contentCode, owner));
    } finally {
      drawInFlight.current = false;
      setDrawing(false);
      refresh();
    }
  }

  const box = getMessageManagement(contentCode, owner);
  if (!box)
    return <p>{owner ? "이 이벤트에 접근할 수 없어요." : "불러오는 중..."}</p>;
  const result = box.messages.find((item) => item.messageId === selected);
  return (
    <section className="[&_h2]:text-lg [&_h2]:font-bold">
      <ContentDetailHeader
        title={box.event.title}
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
      <Tabs defaultValue="info">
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
              <ContentInfoField label="콘텐츠 이름" value={box.event.title} />
              <ContentInfoField label="설명" value={box.event.question} />
              <div className="grid grid-cols-2 gap-3">
                <ContentInfoField label="시작일" value={new Date(box.event.start).toLocaleString("ko-KR")} />
                <ContentInfoField label="종료일" value={new Date(box.event.end).toLocaleString("ko-KR")} />
              </div>
              <ContentInfoField label="생성일" value={new Date(box.createdAt).toLocaleString("ko-KR")} muted />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="draw">
          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2">
              <Inbox /> 받은 편지함
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-manage-muted p-4">
                <dt className="text-sm">받은 메시지</dt>
                <dd className="mt-1 text-3xl font-bold">
                  {box.received}
                  <small className="ml-1 text-sm">통</small>
                </dd>
              </div>
              <div className="rounded-xl bg-manage-muted p-4">
                <dt className="text-sm">뽑을 수 있는 메시지</dt>
                <dd className="mt-1 text-3xl font-bold">
                  {box.undrawn}
                  <small className="ml-1 text-sm">통</small>
                </dd>
              </div>
            </dl>
            <p>
              {messagePhaseLabels[box.phase]}{" "}· 마감 {new Date(box.event.end).toLocaleString("ko-KR")}
            </p>
            {box.undrawn === 0 && (
              <p>
                {box.received === 0
                  ? "도착한 메시지가 없어요"
                  : "모두 뽑았어요"}
              </p>
            )}
            <Button
              className="bg-manage-accent hover:bg-manage-accent/90"
              disabled={drawing || !box.undrawn || box.phase === "scheduled"}
              onClick={handleDraw}
            >
              <MailOpen /> 메시지 한 장 뽑기
            </Button>
            {result?.body && (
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
              {box.messages.length === 0 && <p>도착한 메시지가 없어요.</p>}
              {box.messages.map((item) => (
                <ManagementListItem
                  key={item.messageId}
                  actions={item.drawnAt === null && (
                    <DeleteMessage onConfirm={() => {
                      deleteMessage(contentCode, owner, item.messageId);
                      refresh();
                    }} />
                  )}
                >
                  <div className="space-y-2">
                    {item.drawnAt !== null && <ManagementStatus drawn>뽑힘</ManagementStatus>}
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-foreground">{item.body}</p>
                  </div>
                </ManagementListItem>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent
          value="codes"
          forceMount
          className="space-y-3 data-[state=inactive]:hidden"
        >
          <MessageCodes box={box} contentCode={contentCode} refresh={refresh} />
          <p className="text-xs text-muted-foreground">
            예시 데이터의 변경 사항은 현재 브라우저 탭에서 확인할 수 있어요.
          </p>
        </TabsContent>
      </Tabs>
    </section>
  );
}
