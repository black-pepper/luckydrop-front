import { ApiError } from "@/api/client";
import type { MessageAccessResponse, ParticipantContentDetailResponse } from "@/api/types";
import { validateMessage } from "@/lib/messageDraw";
import { messageFixtures, sampleContentCode, sampleInvitation } from "./messageDrawFixtures";

let nextMessageId = 1;
const demoSubmissions = new Map<string, number>();
const unused = { submitted: false, canRewrite: false, messageId: null } as const;

for (const fixture of messageFixtures) {
  if (fixture.letters[1]) {
    demoSubmissions.set(`${fixture.code}/${fixture.invitations[1]}`, nextMessageId++);
  }
}

export function getDemoMessageContent(contentCode: string): ParticipantContentDetailResponse {
  const fixture = messageFixtures.find((item) => item.code === contentCode);
  if (!fixture) throw new Error("체험 이벤트를 찾지 못했어요.");
  const now = Date.now();
  return {
    code: contentCode,
    type: "MESSAGEBOX",
    title: fixture.title,
    description: "함께한 시간 중 가장 기억에 남는 순간은 언제인가요?",
    createdAt: fixture.start,
    startAt: fixture.start,
    endAt: fixture.end,
    submissionStatus: now < Date.parse(fixture.start) ? "SCHEDULED" : now >= Date.parse(fixture.end) ? "CLOSED" : "OPEN",
  };
}

function demoMessageAccess(contentCode: string, invitationCode: string): MessageAccessResponse {
  const code = invitationCode.trim().toUpperCase();
  if (contentCode === sampleContentCode && code === "EXPIRED") {
    throw new ApiError(400, "만료된 초대 코드예요.");
  }
  const fixture = messageFixtures.find((item) => item.code === contentCode);
  if (!fixture?.invitations.includes(code)) {
    throw new ApiError(404, "이 이벤트의 초대 코드를 확인해 주세요.");
  }
  const messageId = demoSubmissions.get(`${contentCode}/${code}`);
  return messageId === undefined ? unused : {
    submitted: true,
    canRewrite: getDemoMessageContent(contentCode).submissionStatus === "OPEN",
    messageId,
  };
}

export const demoMessageApi = {
  async detail(contentCode: string) {
    return getDemoMessageContent(contentCode);
  },
  async verify(contentCode: string, invitationCode: string) {
    return demoMessageAccess(contentCode, invitationCode);
  },
  async submit(contentCode: string, invitationCode: string, body: string): Promise<MessageAccessResponse> {
    const status = demoMessageAccess(contentCode, invitationCode);
    if (status.submitted || getDemoMessageContent(contentCode).submissionStatus !== "OPEN" || !validateMessage(body).valid) {
      throw new ApiError(400, "메시지를 제출하지 못했어요.");
    }
    const messageId = nextMessageId++;
    demoSubmissions.set(`${contentCode}/${invitationCode.trim().toUpperCase()}`, messageId);
    return { submitted: true, canRewrite: true, messageId };
  },
  async reset(contentCode: string, invitationCode: string, messageId: number) {
    const status = demoMessageAccess(contentCode, invitationCode);
    if (!status.canRewrite || status.messageId !== messageId) throw new ApiError(404, "이 메시지를 초기화할 수 없어요.");
    demoSubmissions.delete(`${contentCode}/${invitationCode.trim().toUpperCase()}`);
    return unused;
  },
};

export function getDemoMessageHint(contentCode: string) {
  return contentCode === sampleContentCode ? `체험용 초대 코드 ${sampleInvitation}` : undefined;
}
