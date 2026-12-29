import type { VersusCreateConfig, VersusInvitation } from "./versus";
import type { ContentType } from "@/lib/contentTypeConstants";

// API response wrapper
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  code?: string;
  errorCode?: string;
  fieldErrors?: Record<string, string>;
}

export interface DrawParticipantParams {
  contentCode: string;
  invitationCode: string;
}

export type DrawStatus =
  | "DRAWABLE"
  | "NO_REMAINING"
  | "CONTENT_NOT_STARTED"
  | "CONTENT_EXPIRED"
  | "NO_AVAILABLE_REWARD";

export interface CodeVerifyResponse {
  name: string;
  remainingCount: number;
  canDraw: boolean;
  drawStatus: DrawStatus;
}

export interface InvitationAccessRequest {
  invitationCode: string;
}

export type InvitationVerifyResponse =
  | { type: "DRAW"; detail: CodeVerifyResponse }
  | { type: "MESSAGE"; detail: MessageSubmissionResponse }
  | { type: "VERSUS"; detail: VersusInvitation };

export interface DrawResponse {
  drawResultId: number;
  rewardName: string;
  rewardImageUrl?: string;
  drawNo: number;
  remainingCount: number;
  drawnAt: string; // ISO date-time
}

export interface RewardResponse {
  id: number;
  name: string;
  description: string;
  weight: number | null;
  poolCount: number | null;
  probability: number;
  stock: number | null;
  unlimited: boolean;
  imageUrl?: string;
}

export interface DrawResultResponse {
  drawResultId: number;
  rewardName: string;
  rewardImageUrl?: string;
  drawNo: number;
  drawnAt: string; // ISO date-time
  delivered: boolean;
}

export type MessageSubmissionStatus = "SCHEDULED" | "OPEN" | "CLOSED";

export type MessageSubmissionResponse =
  | { submitted: false; canRewrite: false; messageId?: null }
  | { submitted: true; canRewrite: boolean; messageId: number };

export interface MessageSummary {
  receivedCount: number;
  unopenedCount: number;
  submissionStatus: MessageSubmissionStatus;
  endAt: string | null;
  drawState: "NOT_STARTED" | "EMPTY" | "ALL_OPENED" | "AVAILABLE";
}

export interface ReceivedMessage {
  messageId: number;
  body: string;
  drawn: boolean;
  drawnAt: string | null;
}

interface ContentDetail {
  code: string;
  title: string;
  description?: string | null;
  createdAt: string;
  startAt?: string | null;
  endAt?: string | null;
}

export type ParticipantContentDetailResponse = ContentDetail & (
  | { type: "DRAW" | "VERSUS"; submissionStatus?: never }
  | { type: "MESSAGE"; submissionStatus: MessageSubmissionStatus }
);

export type ManageContentResponse = ContentDetail & { type: ContentType };
export type ManageContentDetailResponse = ManageContentResponse;

export interface ManageContentUpdateRequest {
  title: string;
  description?: string | null;
  startAt?: string | null;
  endAt?: string | null;
}

export type ManageContentCreateRequest = ManageContentUpdateRequest & (
  | { type: Exclude<ContentType, "VERSUS">; detail?: never }
  | { type: "VERSUS"; detail: VersusCreateConfig }
);

export interface ManageContentDeleteResponse {
  code: string;
  deleted: boolean;
}

// GET /user and PUT /user
export interface UserInfo {
  name: string | null;
  createdAt?: string; // ISO date-time
  profileCompleted: boolean;
}

// Manage reward types
export interface ManageRewardResponse {
  id: number;
  contentCode: string;
  name: string;
  description?: string;
  weight: number | null;
  poolCount: number | null;
  probability: number;
  stock: number | null;
  unlimited: boolean;
  imageUrl?: string;
  active: boolean;
  allowDuplicateReward: boolean;
  createdAt: string; // ISO date-time
  updatedAt: string; // ISO date-time
}

// weight 또는 poolCount 중 하나만 포함해야 합니다. poolCount 사용 시 stock 불가.
export interface RewardUpdateRequest {
  name: string;
  description?: string;
  weight?: number;
  poolCount?: number;
  stock?: number;
  imageUrl?: string;
  allowDuplicateReward?: boolean;
  active: boolean;
}

export interface RewardBatchCreateRequest {
  rewards: RewardUpdateRequest[];
}

export interface RewardBatchUpdateItem {
  rewardId: number;
  name: string;
  description?: string;
  weight?: number;
  poolCount?: number;
  stock?: number;
  imageUrl?: string;
  allowDuplicateReward?: boolean;
  active: boolean;
}

export interface RewardBatchUpdateRequest {
  rewards: RewardBatchUpdateItem[];
}

// Manage invitation code (추첨 코드) types
export interface ManageInvitationCodeResponse {
  id: number;
  contentCode: string;
  code: string;
  name?: string | null;
  allowedDrawCount: number;
  usedDrawCount: number;
  remainingCount: number;
  active: boolean;
  expiresAt?: string | null; // ISO date-time
  lastUsedAt?: string | null; // ISO date-time
  createdAt: string; // ISO date-time
  updatedAt: string; // ISO date-time
}

export interface InvitationCodeCreateRequest {
  code: string;
  name: string;
  allowedDrawCount?: number;
  expiresAt?: string | null;
}

export interface InvitationCodeBatchCreateRequest {
  invitationCodes: InvitationCodeCreateRequest[];
}

export interface InvitationCodeUpdateRequest {
  name: string;
  allowedDrawCount?: number;
  expiresAt?: string | null;
  active: boolean;
}

// Spring Page 래퍼 (UI에서 사용하는 필드만)
export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number; // 0-based current page
  size: number;
  first: boolean;
  last: boolean;
}

// GET /api/me/participation-histories
export type ParticipationContentStatus = "ACTIVE" | "SCHEDULED" | "ENDED" | "DELETED";

export interface ParticipationHistory {
  contentCode: string;
  contentTitle: string | null;
  contentStatus: ParticipationContentStatus;
  invitationCode: string;
  accessedAt: string; // ISO date-time
  startAt: string | null; // ISO date-time
  endAt: string | null; // ISO date-time
}

export interface ParticipationHistorySearchParams {
  keyword?: string;
  status?: ParticipationContentStatus;
  page?: number;
  size?: number;
}

export interface ManageDrawResultsParams {
  drawnAtFrom?: string; // ISO date-time
  drawnAtTo?: string; // ISO date-time
  delivered?: boolean;
  invitationCode?: string; // 정확 일치
  rewardName?: string; // 부분 일치
  page?: number; // default 0
  size?: number; // default 20
}

export interface ManageDrawResultResponse {
  drawResultId: number;
  invitationCode: string;
  invitationCodeName: string;
  rewardName: string;
  drawNo: number;
  drawnAt: string; // ISO date-time
  delivered: boolean;
}

export interface DrawResultDeliveryUpdateRequest {
  delivered: boolean;
}

// POST /inquiries
export type InquiryType = "GENERAL" | "BUG" | "FEATURE" | "ETC";
export type InquiryStatus = "PENDING" | "DONE";

// GET /user/inquiries
export interface UserInquiry {
  id: number;
  createdAt: string; // ISO date-time
  type: InquiryType;
  title: string;
  content: string;
  status: InquiryStatus;
  answer: string | null;
  answeredAt: string | null; // ISO date-time
}

export interface InquiryRequest {
  type: InquiryType;
  title: string;
  content: string;
}
