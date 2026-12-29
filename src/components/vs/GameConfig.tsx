import { useEffect, useRef, useState } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { isVersusAccessError, updateVersusConfig, versusQueryScope, type HostAccess, type SavedVersusConfig, type VersusConfig } from "@/api/versus";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import ConfigFields, { ConfigError } from "@/components/vs/ConfigFields";
import { getManageApiErrorMessage, isUncertainWrite } from "@/lib/apiError";
import { normalizeVersusConfig, validateVersusConfig } from "@/lib/versus";

export default function GameConfig({ access, config, canEdit, controlVersion, onChanged, onAccessError, onRateLimit, coolingDown }: {
  config: UseQueryResult<SavedVersusConfig>;
  access: HostAccess; canEdit: boolean; controlVersion?: number; onChanged: () => void;
  onAccessError: (error: unknown) => void; onRateLimit: (error: unknown) => void; coolingDown: boolean;
}) {
  const [draft, setDraft] = useState<{ value: VersusConfig; version: number }>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const write = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const key = [...versusQueryScope(access), "config"] as const;
  useEffect(() => () => write.current?.abort(), []);
  const reload = config.refetch;

  async function save() {
    if (!draft || !canEdit || !config.data || write.current || draft.version !== config.data.controlVersion || draft.version !== controlVersion) return;
    const fieldErrors = validateVersusConfig(draft.value);
    setErrors(fieldErrors);
    setMessage("");
    if (Object.keys(fieldErrors).length) return;
    const controller = new AbortController();
    write.current = controller;
    setSaving(true);
    try {
      const saved = await updateVersusConfig(access, normalizeVersusConfig(draft.value), draft.version,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      controller.signal.throwIfAborted();
      await queryClient.cancelQueries({ queryKey: key });
      controller.signal.throwIfAborted();
      queryClient.setQueryData(key, saved);
      setDraft(undefined);
      setMessage("게임 구성을 저장했습니다.");
      onChanged();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isVersusAccessError(failure)) onAccessError(failure);
      else if (failure instanceof ApiError && failure.status === 409) {
        setMessage("다른 곳에서 게임을 변경했습니다. 최신 구성을 확인한 뒤 다시 저장해 주세요.");
        void reload();
        onChanged();
      } else if (isUncertainWrite(failure) && !(failure instanceof ApiError && failure.status === 429)) {
        setMessage("저장 요청의 결과를 확인하지 못했습니다. 최신 구성을 확인해 주세요.");
        void reload();
        onChanged();
      } else {
        onRateLimit(failure);
        if (failure instanceof ApiError && failure.fieldErrors) setErrors(failure.fieldErrors);
        setMessage(getManageApiErrorMessage(failure, "게임 구성을 저장하지 못했습니다."));
      }
    } finally {
      write.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const current = config.data;
  const conflict = Boolean(draft && current && draft.version !== current.controlVersion);
  return (
    <Card><CardContent className="space-y-5 p-5 sm:p-6">
      {!current && !config.error && <p role="status" className="text-sm text-muted-foreground">게임 구성 불러오는 중</p>}
      {config.error && <div className="space-y-3">
        <ConfigError message={getManageApiErrorMessage(config.error, "게임 구성을 불러오지 못했습니다.")} />
        <Button variant="outline" disabled={coolingDown || config.isFetching} onClick={() => void reload()}>다시 불러오기</Button>
      </div>}
      {current && <>
        {!canEdit && <p className="text-sm text-muted-foreground">게임 시작 전 대기실을 닫은 상태에서 구성을 수정할 수 있습니다.</p>}
        {canEdit && !draft && (current.mode === "BALANCE" ? current.questions.length === 0 : current.candidates.length < 2) &&
          <p className="text-sm text-muted-foreground">{current.mode === "BALANCE"
            ? "수정 버튼을 눌러 질문과 선택지를 추가해 주세요."
            : "수정 버튼을 눌러 후보를 2명 이상 추가해 주세요."}</p>}
        {conflict && <div className="space-y-3 rounded-xl border p-4">
          <h2 className="font-semibold">서버의 최신 구성</h2>
          <ConfigFields config={current} onChange={() => {}} locked />
        </div>}
        {conflict && <h2 className="font-semibold">편집 중인 구성</h2>}
        <ConfigFields config={draft?.value ?? current} errors={errors} locked={!draft || !canEdit || saving}
          onChange={(value) => { if (draft) setDraft({ ...draft, value }); setErrors({}); }} />
        <div className="flex flex-wrap justify-end gap-2">
          {draft ? <>
            <Button variant="outline" disabled={saving} onClick={() => { setDraft(undefined); setErrors({}); setMessage(""); }}>취소</Button>
            {conflict && <Button variant="outline" disabled={!canEdit || saving} onClick={() => {
              setDraft({ ...draft, version: current.controlVersion });
              setMessage("");
            }}>최신 버전에 초안 적용</Button>}
            <Button disabled={!canEdit || saving || conflict || draft.version !== controlVersion || Boolean(config.error)}
              onClick={() => void save()}>{saving ? "저장 중" : "저장"}</Button>
          </> : canEdit && <Button disabled={current.controlVersion !== controlVersion} onClick={() => {
            setDraft({ value: current, version: current.controlVersion });
            setMessage("");
          }}>수정</Button>}
        </div>
      </>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </CardContent></Card>
  );
}
