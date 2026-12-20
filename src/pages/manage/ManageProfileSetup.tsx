import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, LogOut } from "lucide-react";
import { ApiError } from "@/api/client";
import type { UserInfo } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useManageProfile } from "@/hooks/useManageProfile";

type ReadyProfile = {
  status: "ready";
  initialName: string | null;
  saveName: (name: string) => Promise<UserInfo>;
  confirmProfile: (saved?: UserInfo) => Promise<UserInfo | null>;
};

type ProfileSetupModel = { status: "loading" } | ((
  | { status: "error"; retry: () => void }
  | ReadyProfile
) & { logout: () => Promise<void> });

type SaveState =
  | { status: "idle" | "saving" | "save-error" | "confirming" | "confirm-error" }
  | { status: "invalid"; message: string };

const alertClass = "rounded-md border border-destructive/30 border-l-2 border-l-destructive bg-destructive/5 px-3 py-2.5 text-sm leading-6 break-words text-foreground";
const fullWidthButtonClass = "w-full motion-reduce:transition-none";

function ProfileNameForm({
  initialName,
  saveName,
  confirmProfile,
  loggingOut,
  onBusyChange,
  logoutAction,
}: Pick<ReadyProfile, "initialName" | "saveName" | "confirmProfile"> & {
  loggingOut: boolean;
  onBusyChange: (busy: boolean) => void;
  logoutAction: ReactNode;
}) {
  const [name, setName] = useState(initialName ?? "");
  const [saveState, setSaveState] = useState<SaveState>({ status: "idle" });
  const pending = useRef(false);
  const composing = useRef(false);
  const trimmedName = name.trim();
  const fieldError = saveState.status === "invalid" ? saveState.message : undefined;
  const saving = saveState.status === "saving";
  const confirming = saveState.status === "confirming";
  const confirmationFailed = saveState.status === "confirm-error";

  async function checkCompletion(saved?: UserInfo) {
    setSaveState({ status: "confirming" });
    try {
      if (!await confirmProfile(saved)) setSaveState({ status: "confirm-error" });
    } catch {
      setSaveState({ status: "confirm-error" });
    }
  }

  async function runOperation(operation: () => Promise<void>) {
    if (pending.current || loggingOut) return;
    pending.current = true;
    onBusyChange(true);
    try {
      await operation();
    } finally {
      pending.current = false;
      onBusyChange(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmedName || composing.current || confirmationFailed) return;

    void runOperation(async () => {
      setSaveState({ status: "saving" });
      let saved: UserInfo;
      try {
        saved = await saveName(trimmedName);
      } catch (error) {
        const fieldMessage = error instanceof ApiError
          ? error.fieldErrors?.name?.replace(/이름/g, "닉네임")
            ?? (error.errorCode === "VALIDATION_FAILED" ? "닉네임을 확인해 주십시오." : undefined)
          : undefined;
        setSaveState(fieldMessage ? { status: "invalid", message: fieldMessage } : { status: "save-error" });
        return;
      }
      await checkCompletion(saved);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div>
        <Label htmlFor="profile-name">닉네임</Label>
        <Input
          id="profile-name"
          name="name"
          autoComplete="nickname"
          placeholder="닉네임을 입력해 주십시오."
          required
          className="mt-2 h-11 bg-card aria-invalid:border-destructive"
          value={name}
          disabled={saving || confirming || confirmationFailed || loggingOut}
          aria-invalid={Boolean(fieldError)}
          aria-describedby={fieldError ? "profile-name-error" : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setSaveState({ status: "idle" });
          }}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.preventDefault();
            }
          }}
        />
        {fieldError && <p id="profile-name-error" role="alert" className={`mt-2 ${alertClass}`}>{fieldError}</p>}
      </div>

      {saveState.status === "save-error" && (
        <p role="alert" className={alertClass}>닉네임을 저장하지 못했습니다. 다시 시도해 주십시오.</p>
      )}
      {confirmationFailed && (
        <p role="alert" className={alertClass}>설정 상태를 확인하지 못했습니다. 다시 시도해 주십시오.</p>
      )}

      <span role="status" className="sr-only">
        {saving ? "저장 중" : confirming ? "설정 상태 확인 중" : ""}
      </span>
      <div className="space-y-2">
        {confirmationFailed || confirming ? (
          <Button
            type="button"
            size="lg"
            className={fullWidthButtonClass}
            disabled={confirming || loggingOut}
            onClick={() => void runOperation(checkCompletion)}
          >
            {confirming ? "설정 상태 확인 중" : "다시 시도"}
          </Button>
        ) : (
          <Button
            type="submit"
            size="lg"
            className={fullWidthButtonClass}
            disabled={!trimmedName || saving || loggingOut}
          >
            <Check aria-hidden="true" />
            {saving ? "저장 중" : "닉네임 설정 완료"}
          </Button>
        )}
        {logoutAction}
      </div>
    </form>
  );
}

export function ProfileSetupScreen({ model }: { model: ProfileSetupModel }) {
  const [formBusy, setFormBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);

  async function logout() {
    if (model.status === "loading") return;
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await model.logout();
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  const logoutAction = (
    <>
      {logoutError && (
        <p role="alert" className={alertClass}>로그아웃하지 못했습니다. 다시 시도해 주십시오.</p>
      )}
      <Button
        type="button"
        variant="ghost"
        className="w-full text-muted-foreground motion-reduce:transition-none"
        disabled={loggingOut || formBusy}
        onClick={() => void logout()}
      >
        <LogOut aria-hidden="true" />
        {loggingOut ? "로그아웃 중" : "로그아웃"}
      </Button>
    </>
  );

  return (
    <main lang="ko" className="flex min-h-dvh items-center justify-center bg-[hsl(var(--muted)/0.4)] px-4 py-8">
      {model.status === "loading" ? (
        <p role="status" className="text-base font-semibold text-foreground/80">불러오는 중</p>
      ) : (
        <Card className="w-full max-w-sm shadow-[0_1px_2px_0_#fff]">
          <CardHeader className="space-y-0 gap-[22px] px-6 pb-6 pt-8 sm:px-8">
            <p className="text-center text-lg font-bold text-foreground">🎯 LuckyDrop</p>
            <h1 className="text-center text-2xl font-semibold tracking-tight">닉네임 설정</h1>
          </CardHeader>
          <CardContent className="px-6 pb-6 sm:px-8 sm:pb-8">
            {model.status === "error" ? (
              <div className="grid gap-2">
                <p role="alert" className={alertClass}>사용자 정보를 불러오지 못했습니다.</p>
                <Button size="lg" className={fullWidthButtonClass} disabled={loggingOut} onClick={model.retry}>
                  다시 시도
                </Button>
                {logoutAction}
              </div>
            ) : (
              <ProfileNameForm
                {...model}
                loggingOut={loggingOut}
                onBusyChange={setFormBusy}
                logoutAction={logoutAction}
              />
            )}
          </CardContent>
        </Card>
      )}
    </main>
  );
}

export default function ManageProfileSetup() {
  const { profile, saveName, confirmProfile, logout } = useManageProfile();
  return <ProfileSetupScreen model={{
    status: "ready", initialName: profile.name, saveName, confirmProfile, logout,
  }} />;
}
