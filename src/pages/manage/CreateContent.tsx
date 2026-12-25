import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Gift, MessageSquare, Swords } from "lucide-react";
import { ApiError, createManageContent, getManageContents } from "@/api/client";
import type { ManageContentCreateRequest, ManageContentResponse } from "@/api/types";
import type { VersusCreateConfig } from "@/api/versus";
import ManageLayout from "@/components/manage/ManageLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import ConfigFields, { ModeFields } from "@/components/vs/ConfigFields";
import { useManageProfile } from "@/hooks/useManageProfile";
import { normalizeVersusConfig, validateVersusConfig } from "@/lib/versus";
import { getManageApiErrorMessage, getManageFormErrorMessage, isUncertainWrite } from "@/lib/apiError";
import { CONTENT_TYPE_LABEL_MAP, type ContentType } from "@/lib/contentTypeConstants";
import { dateTimeInputValue, isInvalidPeriod } from "@/lib/dateTimeInput";
import { getErrorMessage } from "@/lib/utils";

const typeOptions: { value: ContentType; label: string; icon: ReactNode; desc: string }[] = [
  { value: "DRAW", label: "뽑기", icon: <Gift className="h-7 w-7" />, desc: "보상을 설정하고 참여자가 뽑기" },
  { value: "MESSAGE", label: "메시지 뽑기", icon: <MessageSquare className="h-7 w-7" />, desc: "참여자가 보낸 메시지를 한 장씩 뽑기" },
  { value: "VERSUS", label: CONTENT_TYPE_LABEL_MAP.VERSUS, icon: <Swords className="h-7 w-7" />, desc: "밸런스 게임과 이상형 월드컵 진행" },
];

type CreationAttempt = { payload: ManageContentCreateRequest; attemptedAt: number };

const CreateContent = () => {
  const navigate = useNavigate();
  const profile = useManageProfile();
  const [contentType, setContentType] = useState<ContentType>("DRAW");
  const [versusConfig, setVersusConfig] = useState<VersusCreateConfig>({ mode: "BALANCE" });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [recovery, setRecovery] = useState<{
    attempt: CreationAttempt;
    candidates: ManageContentResponse[] | null;
  }>();
  const pending = useRef(false);
  const mounted = useRef(false);
  const isMessage = contentType === "MESSAGE";
  const isVersus = contentType === "VERSUS";
  const scope = isVersus ? profile?.account : undefined;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const clearFieldErrors = (...fields: string[]) => {
    setValidationErrors((previous) => {
      const next = { ...previous };
      fields.forEach((field) => delete next[field]);
      return next;
    });
  };

  const checkCreation = async (attempt: CreationAttempt) => {
    const { payload, attemptedAt } = attempt;
    try {
      const contents = await getManageContents(scope);
      const candidates = contents.filter((item) =>
        item.type === payload.type && item.title === payload.title &&
        (payload.type === "VERSUS" || (
          (item.description ?? null) === (payload.description ?? null) &&
          (item.startAt ? Date.parse(item.startAt) : null) === (payload.startAt ? Date.parse(payload.startAt) : null) &&
          (item.endAt ? Date.parse(item.endAt) : null) === (payload.endAt ? Date.parse(payload.endAt) : null)
        )) &&
        Date.parse(item.createdAt) >= attemptedAt - 60_000);
      if (mounted.current && !scope?.signal.aborted) setRecovery({ attempt, candidates });
    } catch {
      if (mounted.current && !scope?.signal.aborted) setRecovery({ attempt, candidates: null });
    }
  };

  const recheckCreation = async () => {
    if (!recovery || pending.current) return;
    pending.current = true;
    setSubmitting(true);
    try {
      await checkCreation(recovery.attempt);
    } finally {
      pending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current || recovery || scope?.signal.aborted) return;

    const errors = isVersus && versusConfig.mode === "WORLD_CUP" ? validateVersusConfig(versusConfig) : {};
    const name = title.trim();
    if (!name) errors.title = "콘텐츠 이름을 입력해 주세요.";
    else if (isVersus && name.length > 60) errors.title = "콘텐츠 이름을 최대 60자로 입력해 주세요.";
    const start = isVersus ? null : dateTimeInputValue(startAt);
    const end = isVersus ? null : dateTimeInputValue(endAt);
    if (isInvalidPeriod(start, end)) {
      errors.endAt = "시작일보다 늦은 종료일을 입력해 주세요.";
    }

    setSubmitError(null);
    setValidationErrors(errors);
    if (Object.keys(errors).length) return;

    pending.current = true;
    setSubmitting(true);
    let attempt: CreationAttempt | undefined;
    try {
      const payload: ManageContentCreateRequest = contentType === "VERSUS"
        ? { type: contentType, title: name, detail: versusConfig.mode === "BALANCE"
            ? { mode: "BALANCE" }
            : normalizeVersusConfig(versusConfig) }
        : { type: contentType, title: name, description: description.trim() || null, startAt: start, endAt: end };
      if (isMessage || isVersus) attempt = { payload, attemptedAt: Date.now() };
      const created = await createManageContent(payload, scope);
      if (mounted.current && !scope?.signal.aborted) navigate(`/manage/${encodeURIComponent(created.code)}`);
    } catch (error) {
      if (!mounted.current || scope?.signal.aborted) return;
      if (error instanceof ApiError && error.fieldErrors) {
        setValidationErrors(isVersus
          ? Object.fromEntries(Object.entries(error.fieldErrors).map(([field, message]) => [field.replace(/^detail\./, ""), message]))
          : error.fieldErrors);
      }
      if (attempt && isUncertainWrite(error)) {
        setSubmitError(getManageApiErrorMessage(error, "생성 요청의 결과를 확인하지 못했습니다."));
        await checkCreation(attempt);
      } else {
        const fallback = isMessage || isVersus ? "콘텐츠를 생성하지 못했습니다." : "콘텐츠 생성에 실패했습니다.";
        setSubmitError(error instanceof ApiError
          ? getManageFormErrorMessage(error, fallback, ["type", "title", "description", "startAt", "endAt"])
          : isMessage || isVersus ? fallback : getErrorMessage(error, fallback));
      }
    } finally {
      pending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  };

  return (
    <ManageLayout>
      <header className="mb-6 flex items-center gap-3">
        <Button type="button" size="icon" variant="ghost" className="shrink-0"
          aria-label="내 콘텐츠로 돌아가기" disabled={submitting} onClick={() => navigate("/manage")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-2xl font-bold text-foreground">콘텐츠 생성</h1>
      </header>

      <form className="space-y-4" onSubmit={handleSubmit}>
        <fieldset className="space-y-4" disabled={submitting || Boolean(recovery)}>
          <Card>
            <CardHeader><CardTitle className="text-lg">콘텐츠 유형</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              {typeOptions.map(({ value, label, icon, desc }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={contentType === value}
                  aria-labelledby={`create-type-${value}`}
                  aria-describedby={`create-type-help-${value}`}
                  className={`rounded-lg border bg-card shadow-sm transition-shadow enabled:cursor-pointer enabled:hover:shadow-md disabled:opacity-50 ${contentType === value ? "ring-2 ring-primary" : ""}`}
                  onClick={() => {
                    setContentType(value);
                    if (isVersus || value === "VERSUS") setValidationErrors({});
                    else clearFieldErrors("description", "type");
                    setSubmitError(null);
                  }}
                >
                  <span className="flex items-center gap-3 p-3 text-left sm:flex-col sm:gap-2 sm:p-6 sm:text-center">
                    <span className="text-primary">{icon}</span>
                    <span className="flex flex-col gap-1 sm:gap-2">
                      <span id={`create-type-${value}`} className="font-semibold text-foreground">{label}</span>
                      <span id={`create-type-help-${value}`} className="text-xs text-muted-foreground">{desc}</span>
                    </span>
                  </span>
                </button>
              ))}
              {validationErrors.type && <p role="alert" className="text-sm text-destructive sm:col-span-2">{validationErrors.type}</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-lg">기본 정보</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="create-title">콘텐츠 이름 (필수)</Label>
                <Input
                  id="create-title"
                  maxLength={isVersus ? 60 : undefined}
                  aria-required="true"
                  aria-invalid={Boolean(validationErrors.title)}
                  value={title}
                  onChange={(event) => { setTitle(event.target.value); clearFieldErrors("title"); }}
                  placeholder="콘텐츠 이름을 입력해 주세요"
                  className={validationErrors.title ? "border-destructive focus-visible:ring-destructive" : ""}
                />
                {validationErrors.title && <p role="alert" className="text-sm text-destructive">{validationErrors.title}</p>}
              </div>
              {isVersus ? (
                <>
                  <ModeFields mode={versusConfig.mode} onChange={(mode) => {
                    if (mode === versusConfig.mode) return;
                    setVersusConfig(mode === "BALANCE"
                      ? { mode }
                      : { mode, candidates: ["", ""] });
                    setValidationErrors(({ title }) => title ? { title } : {});
                    setSubmitError(null);
                  }} />
                  {versusConfig.mode === "BALANCE"
                    ? <p className="text-sm text-muted-foreground">질문과 선택지는 생성 후 관리 화면에서 설정할 수 있습니다.</p>
                    : <ConfigFields config={versusConfig} errors={validationErrors} onChange={(config) => {
                        setVersusConfig(config);
                        setValidationErrors(({ title }) => title ? { title } : {});
                        setSubmitError(null);
                      }} />}
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="create-description">{isMessage ? "참여 질문 (선택)" : "설명 (선택)"}</Label>
                    <Textarea
                      id="create-description"
                      aria-invalid={Boolean(validationErrors.description)}
                      aria-describedby={isMessage ? "create-question-help" : undefined}
                      value={description}
                      onChange={(event) => { setDescription(event.target.value); clearFieldErrors("description"); }}
                      placeholder={isMessage ? "참여자에게 묻고 싶은 질문을 입력해 주세요" : "간단한 설명을 입력해 주세요"}
                    />
                    {isMessage && <p id="create-question-help" className="text-xs text-muted-foreground">참여자에게 보여줄 질문을 입력해 주세요.</p>}
                    {validationErrors.description && <p role="alert" className="text-sm text-destructive">{validationErrors.description}</p>}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="startAt">시작일 (선택)</Label>
                      <Input
                        id="startAt"
                        type="datetime-local"
                        aria-invalid={Boolean(validationErrors.startAt)}
                        value={startAt}
                        onChange={(event) => { setStartAt(event.target.value); clearFieldErrors("startAt", "endAt"); }}
                      />
                      {validationErrors.startAt && <p role="alert" className="text-sm text-destructive">{validationErrors.startAt}</p>}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="endAt">종료일 (선택)</Label>
                      <Input
                        id="endAt"
                        type="datetime-local"
                        aria-invalid={Boolean(validationErrors.endAt)}
                        value={endAt}
                        onChange={(event) => { setEndAt(event.target.value); clearFieldErrors("endAt"); }}
                      />
                      {validationErrors.endAt && <p role="alert" className="text-sm text-destructive">{validationErrors.endAt}</p>}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </fieldset>

        <p className="text-sm text-muted-foreground">
          {isMessage || isVersus
            ? "초대 코드는 생성 후 관리 화면에서 설정할 수 있습니다."
            : "보상과 초대 코드는 생성 후 관리 화면에서 설정할 수 있습니다."}
        </p>
        {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}
        {recovery && (
          <div className="space-y-2 py-3 text-sm">
            <p>{recovery.candidates === null
              ? "목록을 갱신하지 못했습니다. 내 콘텐츠에서 생성 여부를 확인해 주세요."
              : recovery.candidates.length
                ? isVersus
                  ? `최근 생성된 같은 제목의 ${CONTENT_TYPE_LABEL_MAP.VERSUS}이 있습니다. 상세에서 확인해 주세요.`
                  : "최근 생성된 동일한 내용의 이벤트가 있습니다. 상세에서 확인해 주세요."
                : isVersus
                  ? `최근 생성된 같은 제목의 ${CONTENT_TYPE_LABEL_MAP.VERSUS}을 찾지 못했습니다. 내 콘텐츠에서 다시 확인해 주세요.`
                  : "갱신된 목록에서 최근 생성된 동일한 이벤트를 찾지 못했습니다. 내 콘텐츠에서 다시 확인해 주세요."}</p>
            {recovery.candidates?.map((item) => (
              <Link className="block underline" key={item.code} to={`/manage/${encodeURIComponent(item.code)}`}>
                {item.title} ({item.code})
              </Link>
            ))}
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={recheckCreation}>목록 다시 확인</Button>
              <Link className="underline" to="/manage">내 콘텐츠 확인</Link>
            </div>
          </div>
        )}
        <div className="mt-6 flex justify-between">
          <Button type="button" variant="ghost" disabled={submitting} onClick={() => navigate("/manage")}>취소</Button>
          <Button type="submit" disabled={submitting || Boolean(recovery)}>{submitting ? "생성 중..." : "생성하기"}</Button>
        </div>
      </form>
    </ManageLayout>
  );
};

export default CreateContent;
