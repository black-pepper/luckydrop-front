import { filterCodeInput, isDigitsOnly } from "@/lib/formValidation";
import type React from "react";
import { Plus, Check, Copy, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { StateToggleButton } from "@/components/ui/state-toggle-button";

export interface InvitationCodeFormState {
  code: string;
  name: string;
  allowedDrawCount: string;
  active: boolean;
}

export const InvitationCodeFormCard: React.FC<{
  title: string;
  form: InvitationCodeFormState;
  onChange: (f: InvitationCodeFormState) => void;
  onSave: () => void;
  onCancel: () => void;
  saving?: boolean;
  error?: string | null;
  isEdit?: boolean;
  singleUse?: boolean;
  disabled?: boolean;
}> = ({
  title,
  form,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
  isEdit,
  singleUse,
  disabled,
}) => (
  <Card className="border border-primary/30 bg-muted/20">
    <CardContent className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {isEdit && (
          <StateToggleButton
            checked={form.active}
            disabled={saving || disabled}
            onCheckedChange={(v) => onChange({ ...form, active: v })}
            checkedLabel="활성화"
            uncheckedLabel="비활성화"
            className="h-7"
          />
        )}
      </div>
      {!isEdit && (
        <div className="space-y-1.5">
          <Label htmlFor={singleUse ? "message-invitation-code" : undefined} className="text-sm">코드</Label>
          <Input
            id={singleUse ? "message-invitation-code" : undefined}
            className="font-mono"
            placeholder="예: LUCKY-001"
            value={form.code}
            disabled={saving || disabled}
            onChange={(e) => onChange({ ...form, code: singleUse ? e.target.value : filterCodeInput(e.target.value) })}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={singleUse ? "message-code-name" : undefined} className="text-sm">{singleUse ? "이름 (선택)" : "참여자 이름"}</Label>
          <Input
            id={singleUse ? "message-code-name" : undefined}
            disabled={saving || disabled}
            placeholder={singleUse ? "예: 동료 초대" : "참여자 이름"}
            value={form.name}
            onChange={(e) => onChange({ ...form, name: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-sm">허용 횟수</Label>
          <Input
            readOnly={singleUse}
            type="number"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="1"
            value={form.allowedDrawCount}
            onChange={(e) => {
              const value = e.target.value;
              if (!isDigitsOnly(value)) return;
              onChange({ ...form, allowedDrawCount: value });
            }}
          />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2 pt-1 justify-end">
        <Button size="sm" className="gap-1" onClick={onSave} disabled={saving || disabled}>
          <Check className="h-3.5 w-3.5" /> {saving ? "저장 중..." : "저장"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="gap-1"
          onClick={onCancel}
          disabled={saving}
        >
          <X className="h-3.5 w-3.5" /> 취소
        </Button>
      </div>
    </CardContent>
  </Card>
);

interface CodeRow {
  id: string | number;
  code: string;
  name?: string;
  allowedDrawCount: number;
  usedDrawCount: number;
  remainingCount: number;
  active: boolean;
}
interface ListProps<T extends CodeRow> {
  inviteCodes: T[];
  inviteCodesLoading?: boolean;
  inviteCodesError?: string | null;
  showStaleRows?: boolean;
  actionError?: string;
  onRetry?: () => void;
  retrying?: boolean;
  addForm?: React.ReactNode;
  editForm?: React.ReactNode;
  editingCodeId?: T["id"] | null;
  copiedCodeId?: T["id"] | null;
  onAdd: () => void;
  onEdit: (code: T) => void;
  onCopy: (code: T) => void;
  onDelete: (code: T) => void;
  disabled?: boolean;
}
export function InvitationCodeList<T extends CodeRow>({
  inviteCodes,
  inviteCodesLoading,
  inviteCodesError,
  showStaleRows,
  actionError,
  onRetry,
  retrying,
  addForm,
  editForm,
  editingCodeId,
  copiedCodeId,
  onAdd,
  onEdit,
  onCopy,
  onDelete,
  disabled,
}: ListProps<T>) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-base">추첨 코드 목록</CardTitle>
        {!addForm && (
          <Button size="sm" variant="outline" className="gap-1" disabled={disabled} onClick={onAdd}>
            <Plus className="h-3.5 w-3.5" /> 추가
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 pt-2">
        {addForm}
        {inviteCodesLoading && (
          <p className="text-center text-muted-foreground py-6 text-sm">
            불러오는 중...
          </p>
        )}
        {!onRetry && !inviteCodesLoading && inviteCodesError && (
          <p className="text-center text-destructive py-6 text-sm">
            {inviteCodesError}
          </p>
        )}
        {onRetry && inviteCodesError && (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">{inviteCodesError}</p>
            <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>다시 불러오기</Button>
          </div>
        )}
        {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
        {!inviteCodesLoading && (!inviteCodesError || showStaleRows) && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-5 py-2">코드</th>
                  <th className="px-5 py-2">이름</th>
                  <th className="px-5 py-2 text-center">허용/사용</th>
                  <th className="px-5 py-2 text-center">남은 횟수</th>
                  <th className="px-5 py-2 text-center">활성</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody>
                {inviteCodes.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-6 text-center text-muted-foreground"
                    >
                      등록된 추첨 코드가 없습니다
                    </td>
                  </tr>
                )}
                {inviteCodes.map((c) =>
                  editingCodeId === c.id ? (
                    <tr key={c.id}>
                      <td colSpan={6} className="px-3 py-2">
                        {editForm}
                      </td>
                    </tr>
                  ) : (
                    <tr key={c.id} className="border-b last:border-0">
                      <td className="px-5 py-2.5 font-mono text-xs text-foreground">
                        {c.code}
                      </td>
                      <td className="px-5 py-2.5 text-foreground">
                        {c.name || "—"}
                      </td>
                      <td className="px-5 py-2.5 text-center text-muted-foreground">
                        {c.allowedDrawCount} / {c.usedDrawCount}
                      </td>
                      <td className="px-5 py-2.5 text-center">
                        <Badge
                          variant={
                            c.remainingCount > 0 ? "default" : "secondary"
                          }
                        >
                          {c.remainingCount}
                        </Badge>
                      </td>
                      <td className="px-5 py-2.5 text-center">
                        <Badge variant={c.active ? "default" : "secondary"}>
                          {c.active ? "활성" : "비활성"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1 justify-end">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            aria-label={c.code + " 참여 링크 복사"}
                            disabled={disabled}
                            onClick={() => onCopy(c)}
                          >
                            {copiedCodeId === c.id ? (
                              <Check className="h-3.5 w-3.5 text-primary" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            aria-label={c.code + " 수정"}
                            disabled={disabled}
                            onClick={() => onEdit(c)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            aria-label={c.code + " 삭제"}
                            disabled={disabled}
                            onClick={() => onDelete(c)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
