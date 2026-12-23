import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { ApiError, createManageContent, createManageInvitationCodesBatch, getManageContents, getManageInvitationCodesByContent } from "@/api/client";
import type { InvitationCodeCreateRequest, ManageContentResponse } from "@/api/types";
import type { VersusConfig } from "@/api/versus";
import ManageLayout from "@/components/manage/ManageLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ConfigFields, { ConfigError, ModeFields } from "@/components/vs/ConfigFields";
import { getManageApiErrorMessage, isUncertainWrite } from "@/lib/apiError";
import { generateCode } from "@/lib/utils";
import { normalizeVersusConfig, validateVersusConfig } from "@/lib/versus";
import { useManageProfile } from "@/hooks/useManageProfile";

type InviteRow = InvitationCodeCreateRequest & { key: string };

export default function CreateVs({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { account } = useManageProfile();
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState("");
  const [config, setConfig] = useState<VersusConfig>({ mode: "BALANCE", questions: [{ question: "", a: "", b: "" }] });
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [createdCode, setCreatedCode] = useState<string>();
  const [uncertainSince, setUncertainSince] = useState<number>();
  const [candidates, setCandidates] = useState<ManageContentResponse[]>();
  const pending = useRef(false);
  const manage = (code: string) => `/manage/${encodeURIComponent(code)}`;

  async function run(task: () => Promise<void>) {
    if (pending.current || account.signal.aborted) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      await task();
    } finally {
      pending.current = false;
      if (!account.signal.aborted) setBusy(false);
    }
  }

  async function checkCreation(since: number) {
    setCandidates(undefined);
    try {
      const items = await getManageContents(account);
      setCandidates(items.filter((item) => item.type === "VERSUS" && item.title === title.trim() && Date.parse(item.createdAt) >= since - 60000));
    } catch (error) {
      if (!account.signal.aborted) setMessage(getManageApiErrorMessage(error, "목록을 불러오지 못했습니다."));
    }
  }

  function next() {
    const problems = step === 1 ? (title.trim() ? {} : { title: "콘텐츠 제목을 입력해 주세요." }) : validateVersusConfig(config);
    setErrors(problems);
    if (!Object.keys(problems).length) setStep(step + 1);
  }

  async function issueCodes(code: string, recheck: boolean) {
    const invitationCodes = invites.map((item) => ({ code: item.code.trim().toUpperCase(), name: item.name.trim() }));
    let missing = invitationCodes;
    try {
      if (recheck) {
        const issued = await getManageInvitationCodesByContent(code, account.signal, account.userId);
        const byCode = new Map(issued.map((item) => [item.code, item.name]));
        if (invitationCodes.some((item) => byCode.has(item.code) && byCode.get(item.code) !== item.name)) {
          setMessage("같은 코드가 다른 닉네임으로 등록되어 있습니다. 관리 화면에서 확인해 주세요.");
          return;
        }
        missing = invitationCodes.filter((item) => !byCode.has(item.code));
      }
      if (missing.length) await createManageInvitationCodesBatch(code, { invitationCodes: missing }, account);
      account.signal.throwIfAborted();
      navigate(manage(code));
    } catch (error) {
      if (account.signal.aborted) return;
      if (error instanceof ApiError && error.fieldErrors) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([name, value]) => [
          name.replace(/^invitationCodes\[(\d+)\]/, (_, index) =>
            `invitationCodes[${invitationCodes.indexOf(missing[Number(index)])}]`), value,
        ])));
      }
      setMessage(`콘텐츠를 생성했습니다. ${getManageApiErrorMessage(error, "초대 코드 발급 결과를 확인하지 못했습니다.")}`);
    }
  }

  async function complete() {
    const problems: Record<string, string> = {};
    const seen = new Set<string>();
    invites.forEach((row, index) => {
      const code = row.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{1,100}$/.test(code)) problems[`invitationCodes[${index}].code`] = "영문, 숫자, 밑줄, 하이픈을 1~100자로 입력해 주세요.";
      else if (seen.has(code)) problems[`invitationCodes[${index}].code`] = "이미 입력한 코드입니다.";
      if (!row.name.trim()) problems[`invitationCodes[${index}].name`] = "닉네임을 입력해 주세요.";
      seen.add(code);
    });
    setErrors(problems);
    if (Object.keys(problems).length) return;
    if (createdCode) {
      await issueCodes(createdCode, true);
      return;
    }
    const since = Date.now();
    try {
      const created = await createManageContent({
        type: "VERSUS",
        title: title.trim(),
        detail: normalizeVersusConfig(config),
      }, account);
      account.signal.throwIfAborted();
      setCreatedCode(created.code);
      await issueCodes(created.code, false);
    } catch (error) {
      if (account.signal.aborted) return;
      if (isUncertainWrite(error)) {
        setUncertainSince(since);
        setMessage("생성 요청의 결과를 확인하지 못했습니다. 목록에서 생성 여부를 확인해 주세요.");
        await checkCreation(since);
      } else {
        if (error instanceof ApiError && error.fieldErrors) {
          const fields = Object.fromEntries(Object.entries(error.fieldErrors).map(([key, value]) => [key.replace(/^detail\./, ""), value]));
          setErrors(fields);
          setStep(fields.title ? 1 : 2);
        }
        setMessage(getManageApiErrorMessage(error, "콘텐츠를 생성하지 못했습니다."));
      }
    }
  }

  const locked = busy || uncertainSince !== undefined;

  function changeInvite(index: number, values: Partial<InviteRow>) {
    setInvites((rows) => rows.map((row, i) => index === i ? { ...row, ...values } : row));
    setErrors({});
  }

  function addInvite(generated: boolean) {
    setInvites((rows) => [...rows, { key: crypto.randomUUID(), code: generated ? generateCode() : "", name: "" }]);
  }

  return (
    <ManageLayout>
      <Button type="button" variant="ghost" className="mb-5" disabled={busy || Boolean(createdCode) || Boolean(uncertainSince)} onClick={onBack}>
        <ArrowLeft /> 콘텐츠 선택
      </Button>
      <h1 className="mb-5 text-2xl font-bold">VS 게임 만들기</h1>
      <div className="mb-2 flex gap-2" aria-hidden="true">
        {[1, 2, 3].map((index) => <div key={index} className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-primary" : "bg-muted"}`} />)}
      </div>
      <p className="mb-6 text-xs text-muted-foreground">단계 {step} / 3 · {["기본 정보", "게임 구성", "초대 코드"][step - 1]}</p>
      <Card>
        <CardContent className="space-y-5 p-5 sm:p-6">
          {step === 1 && <>
            <div className="space-y-2">
              <Label htmlFor="vs-title">콘텐츠 제목</Label>
              <Input id="vs-title" value={title} maxLength={60} aria-invalid={Boolean(errors.title)} onChange={(event) => {
                setTitle(event.target.value);
                setErrors({});
              }} />
              <p className="text-right text-xs text-muted-foreground">{title.length}/60</p>
              <ConfigError message={errors.title} />
            </div>
            <ModeFields mode={config.mode} onChange={(mode) => {
              if (mode === config.mode) return;
              setConfig(mode === "BALANCE" ? { mode, questions: [{ question: "", a: "", b: "" }] } : { mode, candidates: ["", ""] });
            }} />
          </>}
          {step === 2 && <ConfigFields config={config} errors={errors} onChange={(value) => { setConfig(value); setErrors({}); }} />}
          {step === 3 && <>
            <p className="text-sm text-muted-foreground">참여 링크에는 초대 코드를 사용합니다. 닉네임은 메인 화면과 채팅에 공개됩니다.</p>
            <div className="max-h-[600px] space-y-3 overflow-y-auto">
              {invites.map((row, index) => (
                <div key={row.key} className="space-y-3 rounded-xl border p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium">초대 코드 {index + 1}</p>
                    <Button size="icon" variant="ghost" disabled={locked || Boolean(createdCode)} aria-label={`코드 ${index + 1} 제거`}
                      onClick={() => { setInvites(invites.filter((_, i) => i !== index)); setErrors({}); }}><Trash2 className="text-destructive" /></Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["code", "name"] as const).map((field) => (
                      <div key={field} className="space-y-1">
                        <Label htmlFor={`${row.key}-${field}`}>{field === "code" ? "코드" : "닉네임"}</Label>
                        <Input id={`${row.key}-${field}`} value={row[field]} disabled={locked || Boolean(createdCode)}
                          onChange={(event) => changeInvite(index, { [field]: event.target.value })} />
                        <ConfigError message={errors[`invitationCodes[${index}].${field}`]} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={locked || Boolean(createdCode)} onClick={() => addInvite(false)}><Plus /> 코드 추가</Button>
              <Button variant="outline" disabled={locked || Boolean(createdCode)} onClick={() => addInvite(true)}>코드 자동 생성</Button>
            </div>
          </>}
        </CardContent>
      </Card>
      <div className="mt-6 flex items-center justify-between gap-3">
        <Button variant="ghost" disabled={step === 1 || locked || Boolean(createdCode)} onClick={() => { setStep(step - 1); setErrors({}); }}>이전</Button>
        {step < 3 ? <Button onClick={next}>다음</Button> : <Button disabled={locked} onClick={() => void run(complete)}>
          {busy ? "처리 중" : createdCode ? "미발급 코드 다시 발급" : "완료"}
        </Button>}
      </div>
      <div className="mt-3 space-y-2 text-sm">
        <ConfigError message={message} />
        {createdCode && <Link className="underline" to={manage(createdCode)}>생성된 콘텐츠 관리</Link>}
        {uncertainSince !== undefined && <>
          {candidates?.map((item) => <Link className="block underline" key={item.code} to={manage(item.code)}>{item.title} ({item.code})</Link>)}
          {candidates?.length === 0 && <p>최근 생성된 동일한 제목의 콘텐츠를 찾지 못했습니다.</p>}
          <div className="flex items-center gap-3">
            <Button variant="outline" disabled={busy} onClick={() => void run(() => checkCreation(uncertainSince))}>목록 다시 확인</Button>
            <Link className="underline" to="/manage">내 콘텐츠 확인</Link>
          </div>
        </>}
      </div>
    </ManageLayout>
  );
}
