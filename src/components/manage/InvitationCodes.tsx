import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ApiError, createManageInvitationCode, createManageInvitationCodesBatch, deleteManageInvitationCode,
  getManageInvitationCode, getManageInvitationCodesByContent, updateManageInvitationCode,
} from "@/api/client";
import type { InvitationCodeCreateRequest, ManageInvitationCodeResponse } from "@/api/types";
import { InvitationCodeFields, InvitationCodeFormCard, InvitationCodeList, type InvitationCodeFormState } from "./InvitationCodeList";
import { Button } from "@/components/ui/button";
import { getManageApiErrorMessage, getManageFormErrorMessage, isUncertainWrite } from "@/lib/apiError";
import type { ContentType } from "@/lib/contentTypeConstants";
import { dateTimeInputValue, toLocalDateTimeInput } from "@/lib/dateTimeInput";
import { parseNonNegativeInteger } from "@/lib/formValidation";
import { versusPath } from "@/lib/versus";
import { generateCode } from "@/lib/utils";

function validateCode(
  form: InvitationCodeFormState,
  type: ContentType,
  original?: ManageInvitationCodeResponse,
) {
  const errors: Record<string, string> = {};
  const name = type === "VERSUS" || (type === "MESSAGE" && !original) ? form.name.trim() : form.name;
  const count = parseNonNegativeInteger(form.allowedDrawCount);
  const expiresAt = dateTimeInputValue(form.expiresAt, original?.expiresAt);
  if (!name.trim()) errors.name = type === "VERSUS" ? "닉네임을 입력해 주세요." : "이름을 입력해 주세요.";
  if (type === "DRAW") {
    if (count.kind === "empty") errors.allowedDrawCount = "허용 횟수를 입력해 주세요.";
    if (count.kind === "invalid" || (count.kind === "valid" && count.value > 2_147_483_647)) {
      errors.allowedDrawCount = "허용 횟수는 0 이상의 정수여야 합니다.";
    }
  }
  return { errors, name, allowedDrawCount: type === "DRAW" && count.kind === "valid" ? count.value : undefined, expiresAt };
}

interface NewCode { key: number; form: InvitationCodeFormState }
type Editor = { batch: boolean; rows: NewCode[] }
  | { original: ManageInvitationCodeResponse; form: InvitationCodeFormState };
type Feedback = { error?: string; fields?: Record<string, string>; success?: string };
type Write = { success: string; fields?: string[]; closeForm?: boolean };

const createFields = ["code", "name", "allowedDrawCount", "expiresAt"];
const editFields = ["name", "allowedDrawCount", "expiresAt", "active"];

export function InvitationCodes({ contentCode, type, active = true, onChanged }: {
  contentCode: string;
  type: ContentType;
  active?: boolean;
  onChanged?: () => void;
}) {
  const singleUse = type === "MESSAGE";
  const versus = type === "VERSUS";
  const codeLabel = versus ? "초대 코드" : "추첨 코드";
  const [{ rows, loadError }, setList] = useState<{ rows?: ManageInvitationCodeResponse[]; loadError?: string }>({});
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState<"list" | "action" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>({});
  const [copied, setCopied] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const add = editor && "rows" in editor ? editor : null;
  const edit = editor && "original" in editor ? editor : null;
  const fieldErrors = feedback.fields ?? {};

  const loadList = useCallback(async (signal: AbortSignal) => {
    try {
      const rows = await getManageInvitationCodesByContent(contentCode, signal);
      if (!signal.aborted) setList({ rows });
    } catch (error) {
      if (!signal.aborted) {
        setList((list) => ({ ...list, loadError: getManageApiErrorMessage(error, `${codeLabel}를 불러오지 못했습니다.`) }));
      }
    }
  }, [contentCode, codeLabel]);

  const startRequest = useCallback(async (kind: "list" | "action", task: (signal: AbortSignal) => Promise<void>) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(kind);
    try {
      await task(controller.signal);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(null);
      }
    }
  }, []);

  const refresh = useCallback(() => startRequest("list", loadList), [startRequest, loadList]);

  // The management route is keyed by content code. Cancel reads and suppress late write feedback on exit.
  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function run(
    action: (signal: AbortSignal) => Promise<unknown>,
    fallback: string,
    write?: Write,
  ) {
    if (!rows || loadError) return;
    return startRequest("action", async (signal) => {
      setFeedback({});
      try {
        await action(signal);
        if (!write || signal.aborted) return;
        if (write.closeForm) setEditor(null);
        setFeedback({ success: write.success });
      } catch (error) {
        if (signal.aborted) return;
        if (!write || !isUncertainWrite(error)) {
          const visibleFields = write?.fields ?? [];
          setFeedback({
            fields: visibleFields.length && error instanceof ApiError && error.status === 400 ? error.fieldErrors : undefined,
            error: getManageFormErrorMessage(error, fallback, visibleFields),
          });
          return;
        }
        const reason = getManageApiErrorMessage(error, "");
        setFeedback({
          error: [`${codeLabel} 요청의 결과를 확인하지 못했습니다.`, reason, `${codeLabel} 목록에서 반영 여부를 확인해 주세요.`]
            .filter(Boolean).join(" "),
        });
      }
      await loadList(signal);
      if (write && !signal.aborted) onChanged?.();
    });
  }

  function newRow(key: number): NewCode {
    return { key, form: {
      code: generateCode(), name: "", allowedDrawCount: singleUse ? "1" : "", active: true, expiresAt: "",
    } };
  }

  function changeEditor(editor: Editor | null) {
    setEditor(editor);
    setFeedback({});
  }

  function openAdd(batch: boolean) {
    changeEditor({ batch, rows: batch ? [newRow(0), newRow(1)] : [newRow(0)] });
  }

  function addCodes() {
    if (!add || request.current) return;
    const validation: Record<string, string> = {};
    const invitationCodes: InvitationCodeCreateRequest[] = add.rows.map(({ form }, index) => {
      const { errors, name, allowedDrawCount, expiresAt } = validateCode(form, type);
      for (const [field, message] of Object.entries(errors)) {
        validation[add.batch ? `invitationCodes[${index}].${field}` : field] = message;
      }
      return { code: form.code, name, allowedDrawCount, expiresAt };
    });
    if (Object.keys(validation).length) {
      setFeedback({ fields: validation });
      return;
    }
    void run(() => add.batch
      ? createManageInvitationCodesBatch(contentCode, { invitationCodes })
      : createManageInvitationCode(contentCode, invitationCodes[0]), `${codeLabel}를 추가하지 못했습니다.`, {
      success: `${codeLabel}를 추가했습니다.`,
      closeForm: true,
      fields: add.batch ? add.rows.flatMap((_, index) => createFields.map((field) => `invitationCodes[${index}].${field}`)) : createFields,
    });
  }

  function saveEdit() {
    if (!edit || request.current) return;
    const { original, form } = edit;
    const { errors, name, allowedDrawCount, expiresAt } = validateCode(form, type, original);
    if (Object.keys(errors).length) {
      setFeedback({ fields: errors });
      return;
    }
    const payload = { name, active: form.active, allowedDrawCount, expiresAt };
    void run(() => updateManageInvitationCode(contentCode, original.id, payload), `${codeLabel}를 수정하지 못했습니다.`, {
      success: `${codeLabel}를 수정했습니다.`, closeForm: true, fields: editFields,
    });
  }

  const pending = busy === "action";
  const disabled = !rows || busy === "list" || Boolean(loadError);
  const editingCodeId = rows?.some((row) => row.id === edit?.original.id) ? edit?.original.id : undefined;
  return (
    <InvitationCodeList
      versus={versus}
      inviteCodes={rows ?? []}
      inviteCodesLoading={!rows && !loadError}
      inviteCodesError={loadError && (rows ? `${loadError} 마지막으로 불러온 코드를 표시하고 있습니다.` : loadError)}
      showStaleRows={Boolean(rows)}
      actionError={!add && editingCodeId === undefined ? feedback.error : undefined}
      actionSuccess={feedback.success}
      onRetry={refresh}
      retrying={Boolean(busy)}
      editingCodeId={editingCodeId}
      copiedCodeId={copied}
      disabled={pending || disabled}
      onAdd={() => openAdd(false)}
      onBatchAdd={() => openAdd(true)}
      onEdit={(row) => void run(async (signal) => {
        const current = await getManageInvitationCode(contentCode, row.id, signal);
        if (signal.aborted) return;
        setEditor({
          original: current,
          form: {
            code: current.code, name: current.name ?? "", allowedDrawCount: String(current.allowedDrawCount),
            active: current.active, expiresAt: toLocalDateTimeInput(current.expiresAt),
          },
        });
      }, `${codeLabel}를 불러오지 못했습니다.`)}
      onDelete={(row) => {
        const confirm = singleUse ? "추첨 코드를 폐기하시겠습니까? 이 코드는 다시 발급할 수 없습니다." : `${codeLabel}를 삭제하시겠습니까?`;
        if (request.current || !window.confirm(confirm)) return;
        void run(() => deleteManageInvitationCode(contentCode, row.id), `${codeLabel}를 폐기하지 못했습니다.`, {
          success: singleUse ? "추첨 코드를 폐기했습니다." : `${codeLabel}를 삭제했습니다.`,
        });
      }}
      onCopy={async (row) => {
        const url = new URL(versus ? versusPath(contentCode) : `/draw/${encodeURIComponent(contentCode)}`, window.location.origin);
        if (singleUse || versus) url.hash = new URLSearchParams({ code: row.code }).toString();
        else url.searchParams.set("code", row.code);
        try {
          await navigator.clipboard.writeText(url.href);
          setFeedback({});
          setCopied(row.id);
        } catch {
          setFeedback({ error: "링크를 복사하지 못했습니다." });
        }
      }}
      addForm={add && (
        <InvitationCodeFormCard title={add.batch ? `${codeLabel} 일괄 추가` : `새 ${codeLabel} 추가`}
          onSave={addCodes} onCancel={() => changeEditor(null)}
          saving={pending} disabled={disabled} error={feedback.error}>
          {add.rows.map(({ key, form }, index) => {
            const prefix = `invitationCodes[${index}].`;
            const errors = add.batch
              ? Object.fromEntries(Object.entries(fieldErrors)
                .filter(([field]) => field.startsWith(prefix)).map(([field, message]) => [field.slice(prefix.length), message]))
              : fieldErrors;
            return (
              <div key={key} className="space-y-3">
                <InvitationCodeFields form={form} singleUse={singleUse} versus={versus} disabled={pending || disabled} errors={errors}
                  onChange={(next) => {
                    changeEditor({ ...add, rows: add.rows.map((row) => row.key === key ? { key, form: next } : row) });
                  }} />
                {add.batch && add.rows.length > 1 && (
                  <Button size="sm" variant="ghost" disabled={pending || disabled} onClick={() => {
                    changeEditor({ ...add, rows: add.rows.filter((row) => row.key !== key) });
                  }}>항목 제거</Button>
                )}
              </div>
            );
          })}
          {add.batch && <Button size="sm" variant="outline" disabled={pending || disabled}
            onClick={() => changeEditor({ ...add, rows: [...add.rows, newRow(add.rows[add.rows.length - 1].key + 1)] })}>항목 추가</Button>}
        </InvitationCodeFormCard>
      )}
      editForm={edit && (
        <InvitationCodeFormCard title={`${codeLabel} 수정`} onSave={saveEdit}
          onCancel={() => changeEditor(null)} saving={pending} disabled={disabled} error={feedback.error}
          active={{ checked: edit.form.active, onChange: (active) => {
            changeEditor({ ...edit, form: { ...edit.form, active } });
          }, error: fieldErrors.active }}>
          <InvitationCodeFields form={edit.form} singleUse={singleUse} versus={versus} disabled={pending || disabled} errors={fieldErrors} isEdit
            onChange={(form) => changeEditor({ ...edit, form })} />
        </InvitationCodeFormCard>
      )}
    />
  );
}
