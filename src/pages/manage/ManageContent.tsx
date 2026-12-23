import ManageVs from "@/pages/vs/ManageVs";
import { getManageApiErrorMessage, getManageFormErrorMessage } from "@/lib/apiError";
import { ManagementListItem, ManagementAction, ManagementStatus } from "@/components/manage/ManagementListItem";
import React, { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { format } from "date-fns";
import { MessageManagement } from "@/components/message/MessageManagement";
import { InvitationCodes } from "@/components/manage/InvitationCodes";
import ManageLayout from "@/components/manage/ManageLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { StateToggleButton } from "@/components/ui/state-toggle-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Pencil, Plus, Trash2, X, Check, ImagePlus, CalendarIcon, Search, RotateCcw, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { getErrorMessage } from "@/lib/utils";
import { isDigitsOnly, parseNonNegativeInteger, parsePositiveInteger } from "@/lib/formValidation";
import { ContentInfoCard } from "@/components/manage/ContentInfoCard";
import { ContentDetailHeader } from "@/components/manage/ContentDetailHeader";
import { type DrawMode, drawModeMeta } from "@/components/manage/draw-mode";
import ModeChangeWarningModal from "@/components/manage/ModeChangeWarningModal";
import {
  ApiError,
  getManageContentDetail,
  getManageRewardsByContent,
  createManageReward,
  updateManageReward,
  deleteManageReward,
  updateManageRewards,
  deleteAllManageRewardsByContent,
  getManageDrawResults,
  updateDeliveryStatus,
} from "@/api/client";
import type { ManageContentDetailResponse, ManageRewardResponse, ManageDrawResultResponse, PageResponse } from "@/api/types";

type DeliveredFilter = "all" | "true" | "false";

interface AppliedFilters {
  drawnAtFrom: string;
  drawnAtTo: string;
  delivered: DeliveredFilter;
  invitationCode: string;
  rewardName: string;
}

const emptyAppliedFilters: AppliedFilters = {
  drawnAtFrom: "",
  drawnAtTo: "",
  delivered: "all",
  invitationCode: "",
  rewardName: "",
};

const PAGE_SIZE = 20;

interface RequestState<Key> {
  key: Key | null;
  settled: boolean;
  error: string | null;
}

// ── Local form types ────────────────────────────────────────────────────────

interface RewardFormState {
  name: string;
  description: string;
  weight: string;
  poolCount: string;
  stock: string;
  unlimited: boolean;
  imageUrl: string;
  allowDuplicateReward: boolean;
  active: boolean;
}

const emptyForm = (): RewardFormState => ({
  name: "", description: "", weight: "", poolCount: "", stock: "",
  unlimited: true, imageUrl: "", allowDuplicateReward: true, active: true,
});

const fromApiReward = (r: ManageRewardResponse): RewardFormState => ({
  name: r.name,
  description: r.description ?? "",
  weight: r.weight != null ? String(r.weight) : "",
  poolCount: r.poolCount != null ? String(r.poolCount) : "",
  stock: r.stock != null ? String(r.stock) : "",
  unlimited: r.stock == null,
  imageUrl: r.imageUrl ?? "",
  allowDuplicateReward: r.allowDuplicateReward,
  active: r.active,
});

const getPositiveIntegerError = (value: string, emptyMessage: string, invalidMessage: string) => {
  const parsed = parsePositiveInteger(value);
  if (parsed.kind === "empty") return emptyMessage;
  if (parsed.kind !== "valid") return invalidMessage;
  return null;
};

const getNonNegativeIntegerError = (value: string, emptyMessage: string, invalidMessage: string) => {
  const parsed = parseNonNegativeInteger(value);
  if (parsed.kind === "empty") return emptyMessage;
  if (parsed.kind !== "valid") return invalidMessage;
  return null;
};

function validateRewardForm(form: RewardFormState, mode: DrawMode): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = "보상 이름을 입력해 주세요.";
  if (mode === "WEIGHTED") {
    const weightError = getPositiveIntegerError(form.weight, "가중치를 입력해 주세요.", "가중치는 1 이상의 숫자여야 합니다.");
    if (weightError) errors.weight = weightError;
    const stockError = getNonNegativeIntegerError(form.stock, "수량을 입력해 주세요.", "수량은 0 이상의 숫자여야 합니다.");
    if (!form.unlimited && stockError) errors.stock = stockError;
  } else {
    const countError = getNonNegativeIntegerError(form.poolCount, "개수를 입력해 주세요.", "개수는 0 이상의 숫자여야 합니다.");
    if (countError) errors.poolCount = countError;
  }
  return errors;
}

// ── RewardFormCard ──────────────────────────────────────────────────────────

function RewardFieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null;
}

const RewardFormCard: React.FC<{
  formId: string;
  title: string;
  form: RewardFormState;
  onChange: (f: RewardFormState) => void;
  onSave: () => void;
  onCancel: () => void;
  saving?: boolean;
  error?: string | null;
  fieldErrors: Record<string, string>;
  mode: DrawMode;
}> = ({ formId, title, form, onChange, onSave, onCancel, saving, error, fieldErrors, mode }) => (
  <Card className="border border-primary/30 bg-muted/20">
    <CardContent className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <StateToggleButton
          checked={form.active}
          onCheckedChange={(v) => onChange({ ...form, active: v })}
          checkedLabel="추첨 포함"
          uncheckedLabel="추첨 제외"
          className="h-7"
        />
      </div>
      <RewardFieldError message={fieldErrors.active} />
      <div className="space-y-1.5">
        <Label className="text-sm pl-1">보상 이름</Label>
        <Input aria-required="true" aria-invalid={Boolean(fieldErrors.name)} placeholder="예: 교환권" value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} />
        <RewardFieldError message={fieldErrors.name} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-sm pl-1">설명</Label>
        <Input aria-invalid={Boolean(fieldErrors.description)} placeholder="보상에 대한 간단한 설명" value={form.description} onChange={(e) => onChange({ ...form, description: e.target.value })} />
        <RewardFieldError message={fieldErrors.description} />
      </div>
      {mode === "WEIGHTED" ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 pl-1">
              <Label className="text-sm">가중치</Label>
              <span className="text-[11px] text-muted-foreground">당첨 확률 비율에 사용되는 값</span>
            </div>
            <Input
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="10"
              aria-invalid={Boolean(fieldErrors.weight)}
              value={form.weight}
              onChange={(e) => {
                const value = e.target.value;
                if (!isDigitsOnly(value)) return;
                onChange({ ...form, weight: value });
              }}
            />
            <RewardFieldError message={fieldErrors.weight} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 pl-1">
              <Label className="text-sm">수량</Label>
              <span className="text-[11px] text-muted-foreground">남아 있는 보상 개수</span>
            </div>
            <div className="flex items-center gap-1.5">
              <StateToggleButton
                checked={form.unlimited}
                onCheckedChange={(v) => onChange({ ...form, unlimited: v })}
                checkedLabel="무제한"
                uncheckedLabel="개수 지정"
              />
              <Input
                type="number"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="수량"
                aria-invalid={Boolean(fieldErrors.stock)}
                value={form.stock}
                disabled={form.unlimited}
                className={`flex-1 ${form.unlimited ? "opacity-50" : ""}`}
                onChange={(e) => {
                  const value = e.target.value;
                  if (!isDigitsOnly(value)) return;
                  onChange({ ...form, stock: value });
                }}
              />
            </div>
            <RewardFieldError message={fieldErrors.stock} />
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 pl-1">
            <Label className="text-sm">개수</Label>
            <span className="text-[11px] text-muted-foreground">당첨 가능한 제비 수</span>
          </div>
          <Input
            type="number"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="5"
            aria-invalid={Boolean(fieldErrors.poolCount)}
            value={form.poolCount}
            onChange={(e) => {
              const value = e.target.value;
              if (!isDigitsOnly(value)) return;
              onChange({ ...form, poolCount: value });
            }}
          />
          <RewardFieldError message={fieldErrors.poolCount} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label className="text-sm pl-1">이미지 URL</Label>
        <div className="flex gap-3 items-start">
          <div className="shrink-0 w-[56px] h-[56px] rounded-md border border-dashed border-border bg-muted flex items-center justify-center overflow-hidden">
            {form.imageUrl ? (
              <img src={form.imageUrl} alt={form.name || "보상 이미지"} className="w-full h-full object-cover" />
            ) : (
              <ImagePlus className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
          <Input
            className="flex-1"
            placeholder="이미지 URL을 입력해 주세요"
            aria-invalid={Boolean(fieldErrors.imageUrl)}
            value={form.imageUrl}
            onChange={(e) => onChange({ ...form, imageUrl: e.target.value })}
          />
        </div>
        <RewardFieldError message={fieldErrors.imageUrl} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2 pl-2">
          <Checkbox
            id={`dup-${formId}`}
            checked={form.allowDuplicateReward}
            onCheckedChange={(checked) => onChange({ ...form, allowDuplicateReward: !!checked })}
          />
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <Label htmlFor={`dup-${formId}`} className="text-sm cursor-pointer shrink-0">중복 당첨 허용</Label>
            <span className="text-xs text-muted-foreground">동일 사용자가 이 보상을 여러 번 당첨받을 수 있습니다.</span>
          </div>
          <RewardFieldError message={fieldErrors.allowDuplicateReward} />
        </div>
        <div className="flex gap-2">
          <Button size="sm" className="gap-1" onClick={onSave} disabled={saving}>
            <Check className="h-3.5 w-3.5" /> {saving ? "저장 중..." : "저장"}
          </Button>
          <Button size="sm" variant="outline" className="gap-1" onClick={onCancel} disabled={saving}>
            <X className="h-3.5 w-3.5" /> 취소
          </Button>
        </div>
      </div>
    </CardContent>
  </Card>
);

// ── ManageContent ───────────────────────────────────────────────────────────

const RewardManagement = ({ content, onUpdated }: {
  content: ManageContentDetailResponse;
  onUpdated: (content: ManageContentDetailResponse) => void;
}) => {
  const contentCode = content.code;
  const [copied, setCopied] = useState(false);

  // Rewards state
  const [rewards, setRewards] = useState<ManageRewardResponse[]>([]);
  const [rewardsRequest, setRewardsRequest] = useState<RequestState<string>>({
    key: null,
    settled: false,
    error: null,
  });
  const [drawMode, setDrawMode] = useState<DrawMode>("WEIGHTED");

  // Mode change modal
  const [modeChangeNextMode, setModeChangeNextMode] = useState<DrawMode | null>(null);
  const [modeChanging, setModeChanging] = useState(false);

  // Add reward form
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState<RewardFormState>(emptyForm());
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addFields, setAddFields] = useState<Record<string, string>>({});

  // Edit reward form
  const [editingRewardId, setEditingRewardId] = useState<number | null>(null);
  const [editRewardForm, setEditRewardForm] = useState<RewardFormState>(emptyForm());
  const [editingReward, setEditingReward] = useState(false);
  const [editRewardError, setEditRewardError] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<Record<string, string>>({});

  // Draw results state (Page 응답)
  const [drawResultsPage, setDrawResultsPage] = useState<PageResponse<ManageDrawResultResponse> | null>(null);
  const [drawResultsRequest, setDrawResultsRequest] = useState<RequestState<string>>({
    key: null,
    settled: false,
    error: null,
  });
  const [updatingDeliveryId, setUpdatingDeliveryId] = useState<number | null>(null);

  // Pagination
  const [page, setPage] = useState(0);

  // Pending filters (입력 중)
  const [pendingDrawnAtFrom, setPendingDrawnAtFrom] = useState<Date | null>(null);
  const [pendingDrawnAtTo, setPendingDrawnAtTo] = useState<Date | null>(null);
  const [pendingDelivered, setPendingDelivered] = useState<DeliveredFilter>("all");
  const [pendingInvitationCode, setPendingInvitationCode] = useState("");
  const [pendingRewardName, setPendingRewardName] = useState("");

  // Filter card open/close
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Applied filters (검색 클릭 시 적용)
  const [appliedFilters, setAppliedFilters] = useState<AppliedFilters>(emptyAppliedFilters);

  const drawResultsRequestKey = contentCode
    ? [
        contentCode,
        page,
        appliedFilters.drawnAtFrom,
        appliedFilters.drawnAtTo,
        appliedFilters.delivered,
        appliedFilters.invitationCode,
        appliedFilters.rewardName,
      ].join("|")
    : null;

  const rewardsLoading = contentCode
    ? rewardsRequest.key !== contentCode || !rewardsRequest.settled
    : false;
  const rewardsError = rewardsRequest.key === contentCode ? rewardsRequest.error : null;
  const drawResultsLoading = drawResultsRequestKey
    ? drawResultsRequest.key !== drawResultsRequestKey || !drawResultsRequest.settled
    : false;
  const drawResultsError = drawResultsRequest.key === drawResultsRequestKey ? drawResultsRequest.error : null;

  useEffect(() => {
    if (!contentCode) return;
    let ignore = false;

    getManageRewardsByContent(contentCode)
      .then((data) => {
        if (ignore) return;
        setRewards(data);
        const first = data[0];
        if (first) setDrawMode(first.poolCount !== null ? "DRAW" : "WEIGHTED");
        setRewardsRequest({ key: contentCode, settled: true, error: null });
      })
      .catch((e) => {
        if (ignore) return;
        setRewardsRequest({
          key: contentCode,
          settled: true,
          error: e.message ?? "보상 목록을 불러오지 못했습니다",
        });
      });

    return () => {
      ignore = true;
    };
  }, [contentCode]);

  useEffect(() => {
    if (!contentCode || !drawResultsRequestKey) return;
    const toIso = (v: string) => (v ? new Date(v).toISOString() : undefined);
    let ignore = false;

    getManageDrawResults(contentCode, {
      drawnAtFrom: toIso(appliedFilters.drawnAtFrom),
      drawnAtTo: toIso(appliedFilters.drawnAtTo),
      delivered:
        appliedFilters.delivered === "all"
          ? undefined
          : appliedFilters.delivered === "true",
      invitationCode: appliedFilters.invitationCode || undefined,
      rewardName: appliedFilters.rewardName || undefined,
      page,
      size: PAGE_SIZE,
    })
      .then((data) => {
        if (ignore) return;
        setDrawResultsPage(data);
        setDrawResultsRequest({ key: drawResultsRequestKey, settled: true, error: null });
      })
      .catch((e) => {
        if (ignore) return;
        setDrawResultsRequest({
          key: drawResultsRequestKey,
          settled: true,
          error: e.message ?? "추첨 결과를 불러오지 못했습니다",
        });
      });

    return () => {
      ignore = true;
    };
  }, [contentCode, page, appliedFilters, drawResultsRequestKey]);

  const handleApplyFilters = () => {
    const toStartOfDay = (d: Date) => { const r = new Date(d); r.setHours(0, 0, 0, 0); return r.toISOString(); };
    const toEndOfDay = (d: Date) => { const r = new Date(d); r.setHours(23, 59, 59, 999); return r.toISOString(); };
    setAppliedFilters({
      drawnAtFrom: pendingDrawnAtFrom ? toStartOfDay(pendingDrawnAtFrom) : "",
      drawnAtTo: pendingDrawnAtTo ? toEndOfDay(pendingDrawnAtTo) : "",
      delivered: pendingDelivered,
      invitationCode: pendingInvitationCode.trim(),
      rewardName: pendingRewardName.trim(),
    });
    setPage(0);
  };

  const handleResetFilters = () => {
    setPendingDrawnAtFrom(null);
    setPendingDrawnAtTo(null);
    setPendingDelivered("all");
    setPendingInvitationCode("");
    setPendingRewardName("");
    setAppliedFilters(emptyAppliedFilters);
    setPage(0);
  };

  const shareLink = `${window.location.origin}/draw/${encodeURIComponent(contentCode)}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(shareLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleAddReward = async () => {
    if (!contentCode) return;
    if (adding) return;
    const errors = validateRewardForm(addForm, drawMode);
    setAddFields(errors);
    setAddError(null);
    if (Object.keys(errors).length) return;
    setAdding(true);
    try {
      const weight = parsePositiveInteger(addForm.weight);
      const stock = parseNonNegativeInteger(addForm.stock);
      const poolCount = parseNonNegativeInteger(addForm.poolCount);

      const created = await createManageReward(contentCode, {
        name: addForm.name,
        ...(drawMode === "WEIGHTED"
          ? {
              weight: weight.kind === "valid" ? weight.value : 1,
              stock: addForm.unlimited ? undefined : stock.kind === "valid" ? stock.value : 0,
            }
          : { poolCount: poolCount.kind === "valid" ? poolCount.value : 0 }),
        description: addForm.description || undefined,
        imageUrl: addForm.imageUrl || undefined,
        allowDuplicateReward: addForm.allowDuplicateReward,
        active: addForm.active,
      });
      setRewards((prev) => [...prev, created]);
      setShowAddForm(false);
      setAddForm(emptyForm());
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setAddFields(error.fieldErrors);
      setAddError(getManageFormErrorMessage(error, "보상 추가에 실패했습니다", Object.keys(addForm)));
    } finally {
      setAdding(false);
    }
  };

  const handleUpdateReward = async () => {
    if (editingRewardId == null) return;
    if (editingReward) return;
    const errors = validateRewardForm(editRewardForm, drawMode);
    setEditFields(errors);
    setEditRewardError(null);
    if (Object.keys(errors).length) return;
    setEditingReward(true);
    try {
      const weight = parsePositiveInteger(editRewardForm.weight);
      const stock = parseNonNegativeInteger(editRewardForm.stock);
      const poolCount = parseNonNegativeInteger(editRewardForm.poolCount);

      const updated = await updateManageReward(contentCode, editingRewardId, {
        name: editRewardForm.name,
        ...(drawMode === "WEIGHTED"
          ? {
              weight: weight.kind === "valid" ? weight.value : 1,
              stock: editRewardForm.unlimited ? undefined : stock.kind === "valid" ? stock.value : 0,
            }
          : { poolCount: poolCount.kind === "valid" ? poolCount.value : 0 }),
        description: editRewardForm.description || undefined,
        imageUrl: editRewardForm.imageUrl || undefined,
        allowDuplicateReward: editRewardForm.allowDuplicateReward,
        active: editRewardForm.active,
      });
      setRewards((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRewardId(null);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setEditFields(error.fieldErrors);
      setEditRewardError(getManageFormErrorMessage(error, "수정에 실패했습니다", Object.keys(editRewardForm)));
    } finally {
      setEditingReward(false);
    }
  };

  const handleDeleteReward = async (rewardId: number) => {
    if (!window.confirm("보상을 삭제하시겠습니까?")) return;
    try {
      await deleteManageReward(contentCode, rewardId);
      setRewards((prev) => prev.filter((r) => r.id !== rewardId));
    } catch (error) {
      alert(getErrorMessage(error, "삭제에 실패했습니다"));
    }
  };

  const handleDrawModeChange = (next: DrawMode) => {
    if (next === drawMode) return;
    if (rewards.length === 0) {
      setDrawMode(next);
      return;
    }
    setModeChangeNextMode(next);
  };

  const handleModeChangeConvert = async () => {
    if (!modeChangeNextMode) return;
    setModeChanging(true);
    try {
      const updated = await updateManageRewards(contentCode, {
        rewards: rewards.map((r) => ({
          rewardId: r.id,
          name: r.name,
          description: r.description,
          imageUrl: r.imageUrl,
          allowDuplicateReward: r.allowDuplicateReward,
          active: r.active,
          ...(modeChangeNextMode === "WEIGHTED" ? { weight: 1 } : { poolCount: 1 }),
        })),
      });
      setRewards(updated);
      setDrawMode(modeChangeNextMode);
      setModeChangeNextMode(null);
    } catch (error) {
      alert(getManageApiErrorMessage(error, "변환에 실패했습니다"));
    } finally {
      setModeChanging(false);
    }
  };

  const handleModeChangeReset = async () => {
    if (!contentCode || !modeChangeNextMode) return;
    setModeChanging(true);
    try {
      await deleteAllManageRewardsByContent(contentCode);
      setRewards([]);
      setDrawMode(modeChangeNextMode);
      setModeChangeNextMode(null);
    } catch (error) {
      alert(getErrorMessage(error, "초기화에 실패했습니다"));
    } finally {
      setModeChanging(false);
    }
  };

  const handleToggleDelivery = async (drawResultId: number, currentDelivered: boolean) => {
    setUpdatingDeliveryId(drawResultId);
    try {
      const updated = await updateDeliveryStatus(contentCode, drawResultId, { delivered: !currentDelivered });
      setDrawResultsPage((prev) =>
        prev
          ? { ...prev, content: prev.content.map((r) => (r.drawResultId === drawResultId ? updated : r)) }
          : prev
      );
    } catch {
      // 실패 시 상태 변경 없음
    } finally {
      setUpdatingDeliveryId(null);
    }
  };

  return (
    <>
    <ManageLayout>
      <ContentDetailHeader title={content.title} type={content.type} code={content.code}
        shareLink={shareLink} copied={copied} onCopy={handleCopy} />

      {/* Tabs */}
      <Tabs defaultValue="info">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="info">기본정보</TabsTrigger>
          <TabsTrigger value="rewards">보상</TabsTrigger>
          <TabsTrigger value="codes">코드</TabsTrigger>
          <TabsTrigger value="results">결과</TabsTrigger>
          <TabsTrigger value="share">공유</TabsTrigger>
        </TabsList>

        {/* ── Info ── */}
        <TabsContent value="info" forceMount className="data-[state=inactive]:hidden">
          <ContentInfoCard content={content} onUpdated={onUpdated} />
        </TabsContent>

        {/* ── Rewards ── */}
        <TabsContent value="rewards">
          <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">보상 목록</CardTitle>
              {!showAddForm && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => { setShowAddForm(true); setAddForm(emptyForm()); setAddError(null); setAddFields({}); }}>
                  <Plus className="h-3.5 w-3.5" /> 추가
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3 pt-2">
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">현재 추첨 모드</p>
                    <p className="text-base font-semibold text-foreground">{drawModeMeta[drawMode].label}</p>
                    <p className="text-xs text-muted-foreground">
                      {drawMode === "WEIGHTED"
                        ? "보상별 당첨 확률을 직접 설정하는 방식입니다."
                        : "미리 준비된 결과를 랜덤으로 뽑는 방식입니다."}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => handleDrawModeChange(drawMode === "WEIGHTED" ? "DRAW" : "WEIGHTED")}>
                    모드 변경
                  </Button>
                </div>
              </div>
              {showAddForm && (
                <RewardFormCard
                  formId="new"
                  title="새 보상 추가"
                  form={addForm}
                  onChange={(form) => { setAddForm(form); setAddFields({}); }}
                  onSave={handleAddReward}
                  onCancel={() => { setShowAddForm(false); setAddError(null); }}
                  saving={adding}
                  error={addError}
                  fieldErrors={addFields}
                  mode={drawMode}
                />
              )}
              {rewardsLoading && (
                <p className="text-center text-muted-foreground py-6 text-sm">불러오는 중...</p>
              )}
              {!rewardsLoading && rewardsError && (
                <p className="text-center text-destructive py-6 text-sm">{rewardsError}</p>
              )}
              {!rewardsLoading && !rewardsError && rewards.length === 0 && (
                <p className="text-center text-muted-foreground py-6 text-sm">등록된 보상이 없습니다</p>
              )}
              {!rewardsLoading && rewards.map((r) =>
                editingRewardId === r.id ? (
                  <RewardFormCard
                    key={r.id}
                    formId={String(r.id)}
                    title="보상 수정"
                    form={editRewardForm}
                    onChange={(form) => { setEditRewardForm(form); setEditFields({}); }}
                    onSave={handleUpdateReward}
                    onCancel={() => { setEditingRewardId(null); setEditRewardError(null); }}
                    saving={editingReward}
                    error={editRewardError}
                    fieldErrors={editFields}
                    mode={drawMode}
                  />
                ) : (
                  <ManagementListItem key={r.id} actions={<><ManagementAction label="보상 수정" onClick={() => { setEditingRewardId(r.id); setEditRewardForm(fromApiReward(r)); setEditRewardError(null); setEditFields({}); }}><Pencil className="h-4 w-4" /></ManagementAction><ManagementAction label="보상 삭제" onClick={() => handleDeleteReward(r.id)}><Trash2 className="h-4 w-4 text-destructive" /></ManagementAction></>}>
                    <div className="flex min-w-0 items-center gap-3">
                    <div className="shrink-0 w-12 h-12 rounded-md border border-dashed border-border bg-muted flex items-center justify-center overflow-hidden">
                      {r.imageUrl ? (
                        <img src={r.imageUrl} alt={r.name} className="w-full h-full object-cover" />
                      ) : (
                        <ImagePlus className="h-5 w-5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-foreground break-all">{r.name}</p>
                        {!r.active && <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">비활성</Badge>}
                      </div>
                      <div className="flex gap-3 mt-0.5 text-xs text-muted-foreground flex-wrap">
                        {r.weight !== null && (
                          <span>가중치 <span className="font-medium text-foreground">{r.weight}</span></span>
                        )}
                        {r.poolCount !== null && (
                          <span>개수 <span className="font-medium text-foreground">{r.poolCount}</span></span>
                        )}
                        {r.poolCount === null && (
                          <span>재고 <span className="font-medium text-foreground">{r.stock == null ? "무제한" : `${r.stock}개`}</span></span>
                        )}
                        {r.allowDuplicateReward && <ManagementStatus>중복허용</ManagementStatus>}
                      </div>
                    </div>
                    </div>
                  </ManagementListItem>
                )
              )}
            </CardContent>
          </Card>
          </div>
        </TabsContent>

        {/* ── Codes ── */}
        <TabsContent value="codes" forceMount className="data-[state=inactive]:hidden">
          <InvitationCodes contentCode={contentCode} type="DRAW" />
        </TabsContent>

        {/* ── Results ── */}
        <TabsContent value="results">
          {(() => {
            const hasActiveFilter =
              appliedFilters.drawnAtFrom !== "" || appliedFilters.drawnAtTo !== "" ||
              appliedFilters.delivered !== "all" || appliedFilters.invitationCode !== "" ||
              appliedFilters.rewardName !== "";
            const totalPages = drawResultsPage?.totalPages ?? 0;
            const currentPage = (drawResultsPage?.number ?? 0) + 1;
            const pageNumbers = (() => {
              const max = 5;
              let start = Math.max(1, currentPage - 2);
              const end = Math.min(totalPages, start + max - 1);
              start = Math.max(1, end - max + 1);
              return Array.from({ length: end - start + 1 }, (_, i) => start + i);
            })();
            return (
              <div className="space-y-6">
                {/* Filter Card */}
                <Collapsible open={isFilterOpen} onOpenChange={setIsFilterOpen}>
                <Card>
                  <CollapsibleTrigger asChild>
                    <CardHeader className="pb-3 cursor-pointer select-none hover:bg-muted/40 transition-colors rounded-t-lg">
                      <CardTitle className="text-base flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          상세 검색
                          {hasActiveFilter && (
                            <Badge variant="secondary" className="text-xs">필터 적용 중</Badge>
                          )}
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 text-muted-foreground motion-safe:transition-transform motion-safe:duration-200",
                            isFilterOpen && "rotate-180"
                          )}
                        />
                      </CardTitle>
                    </CardHeader>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* Start date */}
                      <div className="space-y-1.5">
                        <Label className="text-sm">시작일</Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className={cn(
                                "w-full justify-start text-left font-normal",
                                !pendingDrawnAtFrom && "text-muted-foreground"
                              )}
                            >
                              <CalendarIcon className="mr-2 h-4 w-4" />
                              {pendingDrawnAtFrom ? format(pendingDrawnAtFrom, "yyyy.MM.dd") : "날짜 선택"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={pendingDrawnAtFrom ?? undefined}
                              onSelect={(d) => setPendingDrawnAtFrom(d ?? null)}
                              className={cn("p-3 pointer-events-auto")}
                            />
                          </PopoverContent>
                        </Popover>
                      </div>

                      {/* End date */}
                      <div className="space-y-1.5">
                        <Label className="text-sm">종료일</Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className={cn(
                                "w-full justify-start text-left font-normal",
                                !pendingDrawnAtTo && "text-muted-foreground"
                              )}
                            >
                              <CalendarIcon className="mr-2 h-4 w-4" />
                              {pendingDrawnAtTo ? format(pendingDrawnAtTo, "yyyy.MM.dd") : "날짜 선택"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={pendingDrawnAtTo ?? undefined}
                              onSelect={(d) => setPendingDrawnAtTo(d ?? null)}
                              className={cn("p-3 pointer-events-auto")}
                            />
                          </PopoverContent>
                        </Popover>
                      </div>

                      {/* Delivered status */}
                      <div className="space-y-1.5">
                        <Label className="text-sm">지급 상태</Label>
                        <Select
                          value={pendingDelivered}
                          onValueChange={(v) => setPendingDelivered(v as DeliveredFilter)}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">전체</SelectItem>
                            <SelectItem value="true">지급완료</SelectItem>
                            <SelectItem value="false">미지급</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Invitation code */}
                      <div className="space-y-1.5">
                        <Label className="text-sm">추첨 코드</Label>
                        <Input
                          placeholder="정확히 일치"
                          value={pendingInvitationCode}
                          onChange={(e) => setPendingInvitationCode(e.target.value)}
                        />
                      </div>

                      {/* Reward name */}
                      <div className="space-y-1.5">
                        <Label className="text-sm">보상명</Label>
                        <Input
                          placeholder="부분 일치"
                          value={pendingRewardName}
                          onChange={(e) => setPendingRewardName(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
                      <Button variant="outline" onClick={handleResetFilters} className="gap-1.5">
                        <RotateCcw className="h-4 w-4" />
                        초기화
                      </Button>
                      <Button onClick={handleApplyFilters} className="gap-1.5">
                        <Search className="h-4 w-4" />
                        검색
                      </Button>
                    </div>
                  </CardContent>
                  </CollapsibleContent>
                </Card>
                </Collapsible>

                {/* Results Card */}
                <Card>
                  <CardHeader className="pb-3 flex flex-row items-center justify-between">
                    <CardTitle className="text-base">조회 결과</CardTitle>
                    <span className="text-sm text-muted-foreground">
                      총 {drawResultsPage?.totalElements ?? 0}건
                    </span>
                  </CardHeader>
                  <CardContent>
                    {drawResultsLoading && (
                      <p className="text-center text-muted-foreground py-6 text-sm">불러오는 중...</p>
                    )}
                    {!drawResultsLoading && drawResultsError && (
                      <p className="text-center text-destructive py-6 text-sm">{drawResultsError}</p>
                    )}
                    {!drawResultsLoading && !drawResultsError && (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="whitespace-nowrap">코드</TableHead>
                              <TableHead className="whitespace-nowrap">이름</TableHead>
                              <TableHead className="whitespace-nowrap">보상</TableHead>
                              <TableHead className="whitespace-nowrap">지급</TableHead>
                              <TableHead className="whitespace-nowrap">시간</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(drawResultsPage?.content.length ?? 0) === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5} className="text-center text-muted-foreground py-12">
                                  추첨 결과가 없습니다
                                </TableCell>
                              </TableRow>
                            ) : (
                              (drawResultsPage?.content ?? []).map((r) => (
                                <TableRow key={r.drawResultId} className="hover:bg-muted/50">
                                  <TableCell className="whitespace-nowrap font-mono text-xs">
                                    {r.invitationCode}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    {r.invitationCodeName || "—"}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">{r.rewardName}</TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    <StateToggleButton
                                      checked={r.delivered}
                                      onCheckedChange={() => handleToggleDelivery(r.drawResultId, r.delivered)}
                                      checkedLabel="지급완료"
                                      uncheckedLabel="미지급"
                                      className={`h-7 ${updatingDeliveryId === r.drawResultId ? "opacity-50 pointer-events-none" : ""}`}
                                    />
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap text-muted-foreground">
                                    {new Date(r.drawnAt).toLocaleString("ko-KR")}
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-1 mt-6">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={drawResultsPage?.first ?? true}
                          onClick={() => setPage((p) => Math.max(0, p - 1))}
                        >
                          이전
                        </Button>
                        {pageNumbers.map((n) => (
                          <Button
                            key={n}
                            variant={n === currentPage ? "default" : "outline"}
                            size="sm"
                            className="w-9"
                            onClick={() => setPage(n - 1)}
                          >
                            {n}
                          </Button>
                        ))}
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={drawResultsPage?.last ?? true}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          다음
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            );
          })()}
        </TabsContent>

        {/* ── Share ── */}
        <TabsContent value="share">
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="space-y-1.5">
                <Label className="text-muted-foreground">참여 링크</Label>
                <div className="flex items-center gap-2">
                  <Input readOnly value={shareLink} className="text-xs" />
                  <Button size="sm" variant="outline" onClick={handleCopy}>
                    {copied ? "복사됨" : "복사"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </ManageLayout>

    <ModeChangeWarningModal
      open={modeChangeNextMode !== null}
      currentMode={drawMode}
      nextMode={modeChangeNextMode}
      onClose={() => setModeChangeNextMode(null)}
      onConvertClick={handleModeChangeConvert}
      onResetClick={handleModeChangeReset}
      loading={modeChanging}
    />
    </>
  );
};

function ManageContentByCode({ contentCode }: { contentCode: string }) {
  const [detail, setDetail] = useState<ManageContentDetailResponse>();
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;
    getManageContentDetail(contentCode).then(
      (content) => { if (!ignore) setDetail(content); },
      (error) => { if (!ignore) setError(getManageApiErrorMessage(error, "콘텐츠를 불러오지 못했습니다.")); },
    );
    return () => { ignore = true; };
  }, [contentCode]);

  if (detail?.type === "MESSAGE") {
    return <ManageLayout><MessageManagement content={detail} onUpdated={setDetail} /></ManageLayout>;
  }
  if (detail?.type === "VERSUS") return <ManageVs content={detail} onUpdated={setDetail} />;
  if (detail?.type === "DRAW") return <RewardManagement content={detail} onUpdated={setDetail} />;
  return (
    <ManageLayout>
      {error || detail
        ? <p role="alert" className="py-20 text-center text-destructive">{error || "콘텐츠를 불러오지 못했습니다."}</p>
        : <p className="py-20 text-center text-muted-foreground">불러오는 중...</p>}
    </ManageLayout>
  );
}

export default function ManageContent() {
  const { contentCode = "" } = useParams();
  return <ManageContentByCode key={contentCode} contentCode={contentCode} />;
}
