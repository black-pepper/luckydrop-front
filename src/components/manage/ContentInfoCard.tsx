import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Pencil, Save, X } from "lucide-react";
import { ApiError, deleteManageContent, updateManageContent } from "@/api/client";
import type { ManageContentDetailResponse } from "@/api/types";
import { ContentInfoField } from "@/components/manage/ContentInfoField";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getManageApiErrorMessage, getManageFormErrorMessage } from "@/lib/apiError";
import { dateTimeInputValue, isInvalidPeriod, toLocalDateTimeInput } from "@/lib/dateTimeInput";

type ContentForm = { title: string; description: string; startAt: string; endAt: string };

export function ContentInfoCard({ content, onUpdated, editable = true, scope }: {
  content: ManageContentDetailResponse;
  onUpdated: (content: ManageContentDetailResponse) => void;
  editable?: boolean;
  scope?: { userId: string; signal: AbortSignal };
}) {
  const navigate = useNavigate();
  const versus = content.type === "VERSUS";
  const [form, setForm] = useState<ContentForm | null>(null);
  const [action, setAction] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const pending = useRef(false);

  function startEdit() {
    setError("");
    setFields({});
    setForm({
      title: content.title,
      description: content.description ?? "",
      startAt: toLocalDateTimeInput(content.startAt),
      endAt: toLocalDateTimeInput(content.endAt),
    });
  }

  function changeField(field: keyof ContentForm, value: string) {
    setForm((current) => current && { ...current, [field]: value });
    setFields((current) => ({ ...current, [field]: "", ...(field === "startAt" && { endAt: "" }) }));
  }

  async function save() {
    if (!form || pending.current || !editable) return;
    const startAt = dateTimeInputValue(form.startAt, content.startAt);
    const endAt = dateTimeInputValue(form.endAt, content.endAt);
    const validation: Record<string, string> = {};
    if (!form.title.trim()) validation.title = "콘텐츠 이름을 입력해 주세요.";
    if (versus && form.title.trim().length > 60) validation.title = "제목을 최대 60자로 입력해 주세요.";
    if (!versus && isInvalidPeriod(startAt, endAt)) validation.endAt = "시작일보다 늦은 종료일을 입력해 주세요.";
    setFields(validation);
    setError("");
    if (Object.keys(validation).length) return;

    pending.current = true;
    setAction("save");
    try {
      const updated = await updateManageContent(content.code, {
        title: form.title.trim(),
        description: form.description.trim() || null,
        startAt,
        endAt,
      }, scope);
      scope?.signal.throwIfAborted();
      onUpdated({ ...updated, createdAt: content.createdAt });
      setForm(null);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setFields(error.fieldErrors);
      setError(getManageFormErrorMessage(error, "저장에 실패했습니다", Object.keys(form)));
    } finally {
      pending.current = false;
      setAction(null);
    }
  }

  async function remove() {
    if (pending.current || !window.confirm("정말 삭제하시겠습니까?")) return;
    pending.current = true;
    setError("");
    setAction("delete");
    try {
      await deleteManageContent(content.code, scope);
      scope?.signal.throwIfAborted();
      navigate("/manage");
    } catch (error) {
      setError(getManageApiErrorMessage(error, "삭제에 실패했습니다"));
    } finally {
      pending.current = false;
      setAction(null);
    }
  }

  const fieldError = (field: keyof ContentForm) => fields[field] &&
    <p role="alert" className="text-sm text-destructive">{fields[field]}</p>;
  const renderDate = (field: "startAt" | "endAt", label: string) => (
    <ContentInfoField label={<>{label} <span className="text-muted-foreground text-xs">(선택)</span></>}
      value={content[field] ? new Date(content[field]).toLocaleString("ko-KR") : "—"}
      editor={form ? (
        <>
          <Input type="datetime-local" aria-label={label} aria-invalid={Boolean(fields[field])}
            value={form[field]} disabled={Boolean(action)} onChange={(event) => changeField(field, event.target.value)} />
          {fieldError(field)}
        </>
      ) : undefined}
    />
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-base">기본정보</CardTitle>
        {!form && (
          <Button size="sm" variant="outline" className="gap-1" onClick={startEdit} disabled={Boolean(action) || !editable}>
            <Pencil className="h-3.5 w-3.5" /> 수정
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <ContentInfoField label="콘텐츠 이름" value={content.title} editor={form ? (
          <>
            <Input aria-label="콘텐츠 이름" aria-required="true" aria-invalid={Boolean(fields.title)}
              value={form.title} maxLength={versus ? 60 : undefined} disabled={Boolean(action) || !editable} onChange={(event) => changeField("title", event.target.value)} placeholder="콘텐츠 이름" />
            {fieldError("title")}
          </>
        ) : undefined} />
        {!versus && <>
        <ContentInfoField label="설명" value={content.description || "—"} editor={form ? (
          <>
            <Textarea aria-label="설명" aria-invalid={Boolean(fields.description)} className="min-h-[80px]"
              value={form.description} disabled={Boolean(action)} onChange={(event) => changeField("description", event.target.value)}
              placeholder="콘텐츠 설명" />
            {fieldError("description")}
          </>
        ) : undefined} />
        <div className="grid grid-cols-2 gap-3">
          {renderDate("startAt", "시작일")}
          {renderDate("endAt", "종료일")}
        </div>
        </>}
        <ContentInfoField label="생성일" value={new Date(content.createdAt).toLocaleString("ko-KR")} muted />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {form ? (
          <div className="flex gap-2 pt-2 justify-end">
            <Button size="sm" className="gap-1" onClick={save} disabled={Boolean(action) || !editable}>
              <Save className="h-3.5 w-3.5" /> {action === "save" ? "저장 중..." : "저장"}
            </Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => { setForm(null); setError(""); }} disabled={Boolean(action)}>
              <X className="h-3.5 w-3.5" /> 취소
            </Button>
          </div>
        ) : (
          <div className="pt-2 border-t border-border flex justify-end">
            <Button size="sm" variant="destructive" onClick={remove} disabled={Boolean(action)}>
              {action === "delete" ? "삭제 중..." : "콘텐츠 삭제"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
