import { useEffect, useState } from "react";
import {
  InvitationCodeFormCard,
  InvitationCodeList,
  type InvitationCodeFormState,
} from "@/components/manage/InvitationCodeList";
import type { getMessageManagement } from "@/api/messageDraw";
import { generateCode } from "@/lib/utils";

type Mailbox = NonNullable<ReturnType<typeof getMessageManagement>>;

export function MessageCodes({
  box,
  contentCode,
  refresh,
}: {
  box: Mailbox;
  contentCode: string;
  refresh: () => void;
}) {
  const [add, setAdd] = useState<InvitationCodeFormState | null>(null);
  const [edit, setEdit] = useState<InvitationCodeFormState | null>(null);
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function addCode() {
    if (!add) return;
    try {
      box.addCode(add.code, add.name);
      setAdd(null);
      refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "추첨 코드 추가에 실패했습니다",
      );
    }
  }

  return (
    <>
      <InvitationCodeList
        inviteCodes={box.codeRows}
        editingCodeId={edit?.code}
        copiedCodeId={copied}
        onAdd={() => {
          setError("");
          setAdd({
            code: generateCode(),
            name: "",
            allowedDrawCount: "1",
            active: true,
          });
        }}
        onEdit={(row) =>
          setEdit({
            code: row.code,
            name: row.name,
            allowedDrawCount: "1",
            active: row.active,
          })
        }
        onDelete={(row) => {
          if (!window.confirm("추첨 코드를 삭제하시겠습니까?")) return;
          box.deleteCode(row.code);
          refresh();
        }}
        onCopy={async (row) => {
          const url = new URL("/draw/" + contentCode, window.location.origin);
          url.searchParams.set("code", row.code);
          try {
            await navigator.clipboard.writeText(url.href);
            setCopyError("");
            setCopied(row.code);
          } catch {
            setCopyError("링크를 복사하지 못했어요.");
          }
        }}
        addForm={
          add && (
            <InvitationCodeFormCard
              title="새 추첨 코드 추가"
              form={add}
              onChange={setAdd}
              onSave={addCode}
              onCancel={() => setAdd(null)}
              error={error}
              singleUse
            />
          )
        }
        editForm={
          edit && (
            <InvitationCodeFormCard
              title="추첨 코드 수정"
              form={edit}
              onChange={setEdit}
              onSave={() => {
                box.updateCode(edit.code, edit.name, edit.active);
                setEdit(null);
                refresh();
              }}
              onCancel={() => setEdit(null)}
              singleUse
              isEdit
            />
          )
        }
      />
      {copyError && (
        <p role="alert" className="text-sm text-destructive">
          {copyError}
        </p>
      )}
    </>
  );
}
