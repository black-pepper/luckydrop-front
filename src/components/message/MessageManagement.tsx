import { useReducer, useState } from "react";
import { Inbox, MailOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { getMessageManagement } from "@/api/messageDraw";
import { useMessageOwner } from "@/hooks/useMessageOwner";
import { MessageCodes } from "./MessageCodes";
import { DeleteMessage } from "./DeleteMessage";

export function MessageManagement({ contentCode }: { contentCode: string }) {
  const owner = useMessageOwner();
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [selected, setSelected] = useState<string>();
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
  const box = getMessageManagement(contentCode, owner);
  if (!box)
    return <p>{owner ? "이 이벤트에 접근할 수 없어요." : "불러오는 중..."}</p>;
  const result = box.history.find((item) => item.code === selected);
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
              {[
                ["콘텐츠 이름", box.event.title],
                ["설명", box.event.question],
              ].map(([label, value]) => (
                <div key={label} className="space-y-1.5">
                  <Label className="pl-1 text-sm">{label}</Label>
                  <p className="rounded-md bg-muted/30 px-3 py-2 text-sm text-foreground">
                    {value}
                  </p>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-3">
                {[
                  ["시작일", box.event.start],
                  ["종료일", box.event.end],
                ].map(([label, value]) => (
                  <div key={label} className="space-y-1.5">
                    <Label className="pl-1 text-sm">{label}</Label>
                    <p className="rounded-md bg-muted/30 px-3 py-2 text-sm text-foreground">
                      {new Date(value).toLocaleString("ko-KR")}
                    </p>
                  </div>
                ))}
              </div>
              <div className="space-y-1.5">
                <Label className="pl-1 text-sm">생성일</Label>
                <p className="rounded-md bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                  {new Date(box.createdAt).toLocaleString("ko-KR")}
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="draw">
          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2">
              <Inbox /> 받은 편지함
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              {[["받은 메시지", box.received]].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-manage-muted p-4">
                  <dt className="text-sm">{label}</dt>
                  <dd className="mt-1 text-3xl font-bold">
                    {value}
                    <small className="ml-1 text-sm">통</small>
                  </dd>
                </div>
              ))}
            </dl>
            <p>
              {box.phase === "scheduled"
                ? "접수 전"
                : box.phase === "closed"
                  ? "접수 마감"
                  : "접수 중"}{" "}
              · 마감 {new Date(box.event.end).toLocaleString("ko-KR")}
            </p>
            {box.unread === 0 && (
              <p>
                {box.received === 0
                  ? "도착한 메시지가 없어요"
                  : "모두 읽었어요"}
              </p>
            )}
            <Button
              className="bg-manage-accent hover:bg-manage-accent/90"
              disabled={!box.unread || box.phase === "scheduled"}
              onClick={() => {
                setSelected(box.openNext());
                refresh();
              }}
            >
              <MailOpen /> 메시지 한 장 뽑기
            </Button>
            {result?.body && (
              <section aria-live="polite">
                <h3>열어 본 메시지</h3>
                <blockquote className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-4">
                  {result.body}
                </blockquote>
              </section>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="history">
          <Card className="space-y-4 p-5">
            <h2>받은 메시지</h2>
            {box.messages.length === 0 && <p>도착한 메시지가 없어요.</p>}
            {box.messages.map((item) => (
              <article key={item.code} className="space-y-3 border-t pt-4">
                {item.opened && (
                  <span className="text-sm font-semibold text-manage-accent">
                    뽑힘
                  </span>
                )}
                <p className="whitespace-pre-wrap break-words">
                  {item.body ?? "숨긴 메시지예요."}
                </p>
                <div className="flex flex-wrap gap-2">
                  {item.opened && item.body && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        box.hide(item.code);
                        refresh();
                      }}
                    >
                      숨기기
                    </Button>
                  )}
                  <DeleteMessage
                    onConfirm={() => {
                      box.remove(item.code);
                      refresh();
                    }}
                  />
                </div>
              </article>
            ))}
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
