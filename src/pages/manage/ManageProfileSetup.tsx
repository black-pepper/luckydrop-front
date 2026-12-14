import { useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/api/client";
import type { UserInfo } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

const alertClass = "rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-foreground";
const fullWidthButtonClass = "w-full font-semibold text-accent-foreground motion-reduce:transition-none";

function ProfileNameForm({
  initialName,
  saveName,
  confirmProfile,
  loggingOut,
  onBusyChange,
}: Pick<ReadyProfile, "initialName" | "saveName" | "confirmProfile"> & {
  loggingOut: boolean;
  onBusyChange: (busy: boolean) => void;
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
          ? error.fieldErrors?.name ?? (error.errorCode === "VALIDATION_FAILED" ? "이름을 확인해 주세요." : undefined)
          : undefined;
        setSaveState(fieldMessage ? { status: "invalid", message: fieldMessage } : { status: "save-error" });
        return;
      }
      await checkCompletion(saved);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6 text-left">
      <div className="space-y-2">
        <Label htmlFor="profile-name">이름</Label>
        <Input
          id="profile-name"
          name="name"
          autoComplete="name"
          placeholder="이름을 입력해 주세요"
          className="h-11 placeholder:text-foreground/80 aria-invalid:border-destructive"
          value={name}
          disabled={saving || confirming || confirmationFailed || loggingOut}
          aria-invalid={Boolean(fieldError)}
          aria-describedby={fieldError ? "profile-name-help profile-name-error" : "profile-name-help"}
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
        <p id="profile-name-help" className="break-keep text-sm text-muted-foreground">
          기본 이름을 그대로 사용하거나 원하는 이름으로 변경할 수 있어요.
        </p>
        {fieldError && <p id="profile-name-error" role="alert" className="text-sm font-medium">{fieldError}</p>}
      </div>

      {saveState.status === "save-error" && (
        <p role="alert" className={alertClass}>이름을 저장하지 못했어요. 다시 시도해 주세요.</p>
      )}
      {confirmationFailed && (
        <p role="alert" className={alertClass}>설정 상태를 확인하지 못했어요. 다시 시도해 주세요.</p>
      )}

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
          {saving ? "저장 중" : "시작하기"}
        </Button>
      )}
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

  const loading = model.status === "loading";
  return (
    <main lang="ko" className="flex min-h-svh items-center justify-center bg-manage-bg px-4 py-4">
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">불러오는 중</p>
      ) : (
        <Card className="w-full max-w-sm text-center shadow-lg">
          <CardContent className="p-6 sm:p-8">
            <header className="mb-6 break-keep">
              <p className="mb-4 text-2xl font-bold text-foreground">LuckyDrop</p>
              <h1 className="text-xl font-bold text-foreground">럭키드롭에 오신 것을 환영해요!</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                럭키드롭에서 사용할 이름을 설정해 주세요.
              </p>
            </header>
            {model.status === "error" ? (
              <div className="space-y-6">
                <p role="alert" className={alertClass}>사용자 정보를 불러오지 못했어요.</p>
                <Button size="lg" className={fullWidthButtonClass} disabled={loggingOut} onClick={model.retry}>
                  다시 시도
                </Button>
              </div>
            ) : (
              <ProfileNameForm
                {...model}
                loggingOut={loggingOut}
                onBusyChange={setFormBusy}
              />
            )}
            {logoutError && (
              <p role="alert" className={`mt-4 ${alertClass}`}>로그아웃하지 못했어요. 다시 시도해 주세요.</p>
            )}
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="mt-4 text-muted-foreground motion-reduce:transition-none"
              disabled={loggingOut || formBusy}
              onClick={() => void logout()}
            >
              {loggingOut ? "로그아웃 중" : "로그아웃"}
            </Button>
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
