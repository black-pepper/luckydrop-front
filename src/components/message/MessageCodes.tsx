import { useCallback, useEffect, useRef, useState } from "react";
import {
  createManageInvitationCode, deleteManageInvitationCode, getManageInvitationCode,
  getManageInvitationCodesByContent, updateManageInvitationCode,
} from "@/api/client";
import type { ManageInvitationCodeResponse } from "@/api/types";
import {
  InvitationCodeFormCard, InvitationCodeList, type InvitationCodeFormState,
} from "@/components/manage/InvitationCodeList";
import { Button } from "@/components/ui/button";
import { isUncertainWrite, manageMessageError } from "@/lib/messageDraw";
import { generateCode } from "@/lib/utils";

export function MessageCodes({ contentCode, active }: { contentCode: string; active: boolean }) {
  const [rows, setRows] = useState<ManageInvitationCodeResponse[]>([]);
  const [add, setAdd] = useState<InvitationCodeFormState | null>(null);
  const [edit, setEdit] = useState<{ id: number; form: InvitationCodeFormState } | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const inFlight = useRef(false);
  const readVersion = useRef(0);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    if (!mounted.current) return;
    const version = ++readVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const list = await getManageInvitationCodesByContent(contentCode);
      if (version !== readVersion.current) return;
      setRows(list);
      setEdit((current) => current && list.some((row) => row.id === current.id) ? current : null);
      return list;
    } catch (error) {
      if (version !== readVersion.current) return;
      setRows([]);
      setEdit(null);
      setLoadError(manageMessageError(error, "추첨 코드를 불러오지 못했어요."));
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

  async function run(
    action: () => Promise<void>,
    fallback: string,
    write = false,
    reconcile?: (list: ManageInvitationCodeResponse[]) => void,
  ) {
    if (inFlight.current || loading) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    let uncertain = false;
    try {
      await action();
    } catch (error) {
      uncertain = write && isUncertainWrite(error);
      const message = manageMessageError(error, fallback);
      setError(uncertain ? `${message} 갱신된 코드 목록에서 반영 여부를 확인해 주세요.` : message);
    } finally {
      if (write) {
        const current = await refresh();
        if (uncertain && current && mounted.current) reconcile?.(current);
      }
      inFlight.current = false;
      setPending(false);
    }
  }

  function addCode() {
    if (!add) return;
    const code = add.code.trim().toUpperCase();
    if (!code || Array.from(code).length > 100) {
      setError("코드를 1~100자로 입력해 주세요.");
      return;
    }
    void run(async () => {
      await createManageInvitationCode({
        contentCode,
        code,
        name: add.name.trim(),
        allowedDrawCount: 1,
        expiresAt: add.expiresAt ? new Date(add.expiresAt).toISOString() : null,
      });
      setAdd(null);
    }, "추첨 코드를 추가하지 못했어요.", true, (list) => {
      if (list.some((row) => row.code === code)) setAdd(null);
    });
  }

  return (
    <>
      <InvitationCodeList
        inviteCodes={rows}
        inviteCodesLoading={loading}
        inviteCodesError={loadError}
        editingCodeId={edit?.id}
        copiedCodeId={copied}
        disabled={pending || loading || Boolean(loadError)}
        onAdd={() => {
          setError("");
          setEdit(null);
          setAdd({ code: generateCode(), name: "", allowedDrawCount: "1", active: true });
        }}
        onEdit={(row) => void run(async () => {
          const current = await getManageInvitationCode(row.id);
          setAdd(null);
          setEdit({
            id: current.id,
            form: {
              code: current.code, name: current.name ?? "",
              allowedDrawCount: String(current.allowedDrawCount), active: current.active,
            },
          });
        }, "추첨 코드를 불러오지 못했어요.")}
        onDelete={(row) => {
          if (!window.confirm("추첨 코드를 폐기할까요? 이 코드는 다시 발급할 수 없어요.")) return;
          void run(() => deleteManageInvitationCode(row.id), "추첨 코드를 폐기하지 못했어요.", true);
        }}
        onCopy={async (row) => {
          const url = new URL(`/draw/${encodeURIComponent(contentCode)}`, window.location.origin);
          url.hash = new URLSearchParams({ code: row.code }).toString();
          try {
            await navigator.clipboard.writeText(url.href);
            setError("");
            setCopied(row.id);
          } catch {
            setError("링크를 복사하지 못했어요.");
          }
        }}
        addForm={
          add && (
            <InvitationCodeFormCard
              title="새 추첨 코드 추가"
              form={add}
              onChange={setAdd}
              onSave={addCode}
              onCancel={() => { setAdd(null); setError(""); }}
              saving={pending}
              disabled={loading || Boolean(loadError)}
              error={error}
              singleUse
            />
          )
        }
        editForm={
          edit && (
            <InvitationCodeFormCard
              title="추첨 코드 수정"
              form={edit.form}
              onChange={(form) => setEdit({ ...edit, form })}
              onSave={() => {
                const { id, form } = edit;
                const payload = { name: form.name, active: form.active };
                void run(async () => {
                  await updateManageInvitationCode(id, payload);
                  setEdit(null);
                }, "추첨 코드를 수정하지 못했어요.", true, (list) => {
                  if (list.some((row) => row.id === id && row.name === payload.name && row.active === payload.active)) {
                    setEdit(null);
                  }
                });
              }}
              onCancel={() => { setEdit(null); setError(""); }}
              saving={pending}
              disabled={loading || Boolean(loadError)}
              error={error}
              singleUse
              isEdit
            />
          )
        }
      />
      {error && !add && (!edit || loading || loadError) && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {loadError && <Button variant="outline" onClick={refresh}>다시 불러오기</Button>}
    </>
  );
}
