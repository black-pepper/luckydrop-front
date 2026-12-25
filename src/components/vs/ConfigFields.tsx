import { useId } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { VersusConfig, VersusMode } from "@/api/versus";
import { modeLabel } from "@/lib/versus";

export function ConfigError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null;
}

export function ModeFields({ mode, onChange }: { mode: VersusMode; onChange: (mode: VersusMode) => void }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium">게임 모드</legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {(["BALANCE", "WORLD_CUP"] as const).map((option) => (
          <button key={option} type="button" aria-pressed={mode === option} onClick={() => onChange(option)}
            aria-labelledby={`${id}-${option}`} aria-describedby={`${id}-${option}-help`}
            className={`rounded-xl border p-4 text-left ${mode === option ? "border-primary bg-primary/5" : "bg-card"}`}>
            <span id={`${id}-${option}`} className="block font-semibold">{modeLabel[option]}</span>
            <span id={`${id}-${option}-help`} className="mt-1 block text-xs text-muted-foreground">
              {option === "BALANCE" ? "질문마다 두 선택지 중 하나를 선택합니다." : "후보들을 단판 토너먼트로 비교합니다."}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">생성 후에는 게임 모드를 변경할 수 없습니다.</p>
    </fieldset>
  );
}

export default function ConfigFields({ config, onChange, errors = {}, locked = false, plainQuestions = false }: {
  config: VersusConfig;
  onChange: (config: VersusConfig) => void;
  errors?: Record<string, string>;
  locked?: boolean;
  plainQuestions?: boolean;
}) {
  const formId = useId();
  if (config.mode === "WORLD_CUP") {
    const { candidates } = config;
    const set = (next: string[]) => onChange({ mode: config.mode, candidates: next });
    return (
      <div className="space-y-4">
        <div className="flex justify-between gap-3">
          <h2 className="font-semibold">후보 {candidates.length}명</h2>
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => set([...candidates, ""])}><Plus />후보 추가</Button>
        </div>
        <p className="text-xs text-muted-foreground">후보를 2명 이상 등록합니다. 게임을 시작하면 서버가 대진을 구성합니다.</p>
        <ConfigError message={errors.candidates} />
        <div className="grid max-h-[600px] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          {candidates.map((candidate, index) => (
            <div key={index} className="rounded-xl border bg-card p-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{index + 1}</span>
                <Input aria-label={`후보 ${index + 1}`} value={candidate} maxLength={40} placeholder="후보명 (최대 40자)" disabled={locked}
                  aria-invalid={Boolean(errors[`candidates[${index}]`])}
                  onChange={(event) => set(candidates.map((value, i) => i === index ? event.target.value : value))} />
                <Button type="button" variant="ghost" size="icon" disabled={locked} aria-label={`후보 ${index + 1} 삭제`}
                  onClick={() => set(candidates.filter((_, i) => i !== index))}><Trash2 className="text-destructive" /></Button>
              </div>
              <ConfigError message={errors[`candidates[${index}]`]} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const { questions } = config;
  const set = (next: typeof questions) => onChange({ mode: config.mode, questions: next });
  function move(index: number, offset: number) {
    const next = [...questions];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    set(next);
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">질문 {questions.length}개</h2>
        <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => set([...questions, { question: "", a: "", b: "" }])}>
          <Plus /> 질문 추가
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">등록한 순서대로 진행합니다. 질문을 접어 목록을 확인할 수 있습니다.</p>
      <ConfigError message={errors.questions} />
      <div className="max-h-[650px] space-y-3 overflow-y-auto pr-1">
        {questions.map((question, index) => {
          const fields = [`questions[${index}].question`, `questions[${index}].a`, `questions[${index}].b`];
          const id = `${formId}-question-${index}`;
          return (
            <details key={index} open className={plainQuestions ? "py-2" : "rounded-xl border bg-card p-4"}>
              <summary className="cursor-pointer break-words text-sm font-medium">질문 {index + 1} · {question.question || "새 질문"}</summary>
              <div className="mt-4 space-y-3">
                <div className="flex justify-end gap-1">
                  <Button type="button" variant="ghost" size="icon" disabled={locked || index === 0} aria-label={`질문 ${index + 1} 위로`} onClick={() => move(index, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon" disabled={locked || index === questions.length - 1} aria-label={`질문 ${index + 1} 아래로`} onClick={() => move(index, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon" disabled={locked} aria-label={`질문 ${index + 1} 삭제`} onClick={() => set(questions.filter((_, i) => i !== index))}><Trash2 className="text-destructive" /></Button>
                </div>
                <Label htmlFor={id}>질문 내용</Label>
                <Textarea id={id} maxLength={80} disabled={locked} value={question.question} aria-invalid={Boolean(errors[fields[0]])}
                  onChange={(event) => set(questions.map((value, i) => i === index ? { ...value, question: event.target.value } : value))} />
                <p className="text-right text-xs text-muted-foreground">{question.question.length}/80</p>
                <ConfigError message={errors[fields[0]]} />
                <div className="grid gap-3 sm:grid-cols-2">
                  {(["a", "b"] as const).map((side, i) => (
                    <div key={side} className="space-y-2">
                      <Label htmlFor={`${id}-${side}`}>선택지 {side.toUpperCase()}</Label>
                      <Input id={`${id}-${side}`} value={question[side]} maxLength={40} disabled={locked} aria-invalid={Boolean(errors[fields[i + 1]])}
                        onChange={(event) => set(questions.map((value, j) => j === index ? { ...value, [side]: event.target.value } : value))} />
                      <p className="text-right text-xs text-muted-foreground">{question[side].length}/40</p>
                      <ConfigError message={errors[fields[i + 1]]} />
                    </div>
                  ))}
                </div>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
