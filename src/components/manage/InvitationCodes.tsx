import { useCallback, useEffect, useRef, useState } from "react";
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
import { generateCode } from "@/lib/utils";

function validateCode(
  form: InvitationCodeFormState,
  singleUse: boolean,
  original?: ManageInvitationCodeResponse,
) {
  const errors: Record<string, string> = {};
  const code = singleUse ? form.code.trim().toUpperCase() : form.code;
  const name = singleUse && !original ? form.name.trim() : form.name;
  const count = parseNonNegativeInteger(form.allowedDrawCount);
  const expiresAt = dateTimeInputValue(form.expiresAt, original?.expiresAt);
  if (!original && (!code.trim() || code.length > 100)) errors.code = "코드를 1~100자로 입력해 주세요.";
  if (!name.trim()) errors.name = "이름을 입력해 주세요.";
  if (!singleUse) {
    if (count.kind === "empty") errors.allowedDrawCount = "허용 횟수를 입력해주세요.";
    if (count.kind === "invalid" || (count.kind === "valid" && count.value > 2_147_483_647)) {
      errors.allowedDrawCount = "허용 횟수는 0 이상의 정수여야 합니다.";
    }
    if (count.kind === "valid" && count.value < (original?.usedDrawCount ?? 0)) {
      errors.allowedDrawCount = "허용 횟수는 이미 사용한 횟수 이상이어야 합니다.";
    }
  }
  if (expiresAt && expiresAt !== original?.expiresAt && Date.parse(expiresAt) <= Date.now()) {
    errors.expiresAt = "만료 시각은 현재 시각보다 늦어야 합니다.";
  }
  return { errors, code, name, allowedDrawCount: !singleUse && count.kind === "valid" ? count.value : undefined, expiresAt };
}

interface NewCode { key: number; form: InvitationCodeFormState }

export function InvitationCodes({ contentCode, type, active = true }: {
  contentCode: string;
  type: ContentType;
  active?: boolean;
}) {
  const singleUse = type === "MESSAGE";
  const [rows, setRows] = useState<ManageInvitationCodeResponse[]>();
  const [add, setAdd] = useState<{ batch: boolean; rows: NewCode[] } | null>(null);
  const [edit, setEdit] = useState<{ original: ManageInvitationCodeResponse; form: InvitationCodeFormState } | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<number | null>(null);
  const nextRow = useRef(0);
  const inFlight = useRef(false);
  const readVersion = useRef(0);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    if (!mounted.current) return;
    const version = ++readVersion.current;
    setLoading(true);
    try {
      const list = await getManageInvitationCodesByContent(contentCode);
      if (version !== readVersion.current) return;
      setRows(list);
      setLoadError("");
      setEdit((current) => current && list.some((row) => row.id === current.original.id) ? current : null);
      return list;
    } catch (error) {
      if (version !== readVersion.current) return;
      setLoadError(getManageApiErrorMessage(error, "추첨 코드를 불러오지 못했어요."));
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  }, [contentCode]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      readVersion.current += 1;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let ignore = false;
    queueMicrotask(() => { if (!ignore && !inFlight.current) void refresh(); });
    return () => { ignore = true; };
  }, [active, refresh]);
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function clearFeedback() {
    setError("");
    setFieldErrors({});
  }

  async function run(
    action: () => Promise<void>,
    fallback: string,
    write?: { reconcile?: (list: ManageInvitationCodeResponse[]) => void },
  ) {
    if (!mounted.current || inFlight.current || loading || loadError) return;
    inFlight.current = true;
    setPending(true);
    clearFeedback();
    try {
      await action();
      if (write) await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setFieldErrors(error.fieldErrors);
      const message = getManageFormErrorMessage(error, fallback, (field) => {
        if (add?.batch) return field === "invitationCodes" || /^invitationCodes\[\d+\]\.(code|name|allowedDrawCount|expiresAt)$/.test(field);
        if (add) return field in add.rows[0].form;
        return Boolean(edit && field !== "code" && field in edit.form);
      });
      if (write && isUncertainWrite(error)) {
        setError(message + " 갱신된 코드 목록에서 반영 여부를 확인해 주세요.");
        const current = await refresh();
        if (current && mounted.current) write.reconcile?.(current);
      } else {
        setError(message);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  function newRow(): NewCode {
    return { key: nextRow.current++, form: {
      code: generateCode(), name: "", allowedDrawCount: singleUse ? "1" : "", active: true, expiresAt: "",
    } };
  }

  function openAdd(batch: boolean) {
    clearFeedback();
    setEdit(null);
    setAdd({ batch, rows: batch ? [newRow(), newRow()] : [newRow()] });
  }

  function addCodes() {
    if (!add) return;
    const validation: Record<string, string> = {};
    const codes = new Set<string>();
    const invitationCodes: InvitationCodeCreateRequest[] = add.rows.map(({ form }, index) => {
      const { errors, code, name, allowedDrawCount, expiresAt } = validateCode(form, singleUse);
      if (add.batch && codes.has(code)) errors.code = "같은 코드를 두 번 추가할 수 없어요.";
      codes.add(code);
      for (const [field, message] of Object.entries(errors)) {
        validation[add.batch ? `invitationCodes[${index}].${field}` : field] = message;
      }
      return { code, name, allowedDrawCount, expiresAt };
    });
    setError("");
    setFieldErrors(validation);
    if (Object.keys(validation).length) return;
    void run(async () => {
      const created = add.batch
        ? await createManageInvitationCodesBatch(contentCode, { invitationCodes })
        : [await createManageInvitationCode(contentCode, invitationCodes[0])];
      setRows((current) => [...(current ?? []), ...created]);
      setAdd(null);
    }, "추첨 코드를 추가하지 못했어요.", {
      reconcile: (list) => {
        const existingIds = new Set(rows?.map((row) => row.id));
        if (invitationCodes.every((item) => list.some((row) => !existingIds.has(row.id) && row.code === item.code && row.name === item.name))) {
          setAdd(null);
        }
      },
    });
  }

  function saveEdit() {
    if (!edit) return;
    const { original, form } = edit;
    const { errors, name, allowedDrawCount, expiresAt } = validateCode(form, singleUse, original);
    setError("");
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    const payload = { name, active: form.active, allowedDrawCount, expiresAt };
    void run(async () => {
      const updated = await updateManageInvitationCode(contentCode, original.id, payload);
      setRows((current) => current?.map((row) => row.id === updated.id ? updated : row));
      setEdit(null);
    }, "추첨 코드를 수정하지 못했어요.", {
      reconcile: (list) => {
        if (list.some((row) => row.id === original.id && row.name === name && row.active === payload.active &&
          (singleUse || row.allowedDrawCount === allowedDrawCount) &&
          (row.expiresAt ? Date.parse(row.expiresAt) : null) === (expiresAt ? Date.parse(expiresAt) : null))) setEdit(null);
      },
    });
  }

  const disabled = loading || Boolean(loadError);
  return (
    <InvitationCodeList
      inviteCodes={rows ?? []}
      inviteCodesLoading={!rows && loading && !loadError}
      inviteCodesError={loadError && (rows ? `${loadError} 마지막으로 불러온 코드를 표시하고 있어요.` : loadError)}
      showStaleRows={Boolean(rows)}
      actionError={!add && !edit ? error : undefined}
      onRetry={refresh}
      retrying={loading || pending}
      editingCodeId={edit?.original.id}
      copiedCodeId={copied}
      disabled={pending || disabled}
      onAdd={() => openAdd(false)}
      onBatchAdd={() => openAdd(true)}
      onEdit={(row) => void run(async () => {
        const current = await getManageInvitationCode(contentCode, row.id);
        setAdd(null);
        setEdit({
          original: current,
          form: {
            code: current.code, name: current.name ?? "", allowedDrawCount: String(current.allowedDrawCount),
            active: current.active, expiresAt: toLocalDateTimeInput(current.expiresAt),
          },
        });
      }, "추첨 코드를 불러오지 못했어요.")}
      onDelete={(row) => {
        const confirm = singleUse ? "추첨 코드를 폐기할까요? 이 코드는 다시 발급할 수 없어요." : "추첨 코드를 삭제하시겠습니까?";
        if (!window.confirm(confirm)) return;
        void run(async () => {
          await deleteManageInvitationCode(contentCode, row.id);
          setRows((current) => current?.filter((item) => item.id !== row.id));
        }, "추첨 코드를 폐기하지 못했어요.", {});
      }}
      onCopy={async (row) => {
        const url = new URL(`/draw/${encodeURIComponent(contentCode)}`, window.location.origin);
        if (singleUse) url.hash = new URLSearchParams({ code: row.code }).toString();
        else url.searchParams.set("code", row.code);
        try {
          await navigator.clipboard.writeText(url.href);
          setError("");
          setCopied(row.id);
        } catch {
          setError("링크를 복사하지 못했어요.");
        }
      }}
      addForm={add && (
        <InvitationCodeFormCard title={add.batch ? "추첨 코드 일괄 추가" : "새 추첨 코드 추가"}
          onSave={addCodes} onCancel={() => { setAdd(null); clearFeedback(); }}
          saving={pending} disabled={disabled} error={error}>
          {fieldErrors.invitationCodes && <p role="alert" className="text-sm text-destructive">{fieldErrors.invitationCodes}</p>}
          {add.rows.map(({ key, form }, index) => {
            const prefix = `invitationCodes[${index}].`;
            const errors = add.batch
              ? Object.fromEntries(Object.entries(fieldErrors)
                .filter(([field]) => field.startsWith(prefix)).map(([field, message]) => [field.slice(prefix.length), message]))
              : fieldErrors;
            return (
              <div key={key} className="space-y-3">
                <InvitationCodeFields form={form} singleUse={singleUse} disabled={pending || disabled} errors={errors}
                  onChange={(next) => {
                    setAdd({ ...add, rows: add.rows.map((row) => row.key === key ? { key, form: next } : row) });
                    clearFeedback();
                  }} />
                {add.batch && add.rows.length > 1 && (
                  <Button size="sm" variant="ghost" disabled={pending || disabled} onClick={() => {
                    setAdd({ ...add, rows: add.rows.filter((row) => row.key !== key) });
                    clearFeedback();
                  }}>항목 제거</Button>
                )}
              </div>
            );
          })}
          {add.batch && <Button size="sm" variant="outline" disabled={pending || disabled}
            onClick={() => setAdd({ ...add, rows: [...add.rows, newRow()] })}>항목 추가</Button>}
        </InvitationCodeFormCard>
      )}
      editForm={edit && (
        <InvitationCodeFormCard title="추첨 코드 수정" onSave={saveEdit}
          onCancel={() => { setEdit(null); clearFeedback(); }} saving={pending} disabled={disabled} error={error}
          active={{ checked: edit.form.active, onChange: (active) => {
            setEdit({ ...edit, form: { ...edit.form, active } });
            clearFeedback();
          }, error: fieldErrors.active }}>
          <InvitationCodeFields form={edit.form} singleUse={singleUse} disabled={pending || disabled} errors={fieldErrors} isEdit
            onChange={(form) => { setEdit({ ...edit, form }); clearFeedback(); }} />
        </InvitationCodeFormCard>
      )}
    />
  );
}
