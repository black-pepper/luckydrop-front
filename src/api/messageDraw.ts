import type { ManageContentResponse } from "./types";
import {
  messageFixtures,
  sampleContentCode,
  sampleInvitation,
} from "@/data/messageDrawFixtures";
import { validateMessage, type MessagePhase } from "@/lib/messageDraw";
import { generateCode } from "@/lib/utils";

export interface MessageDetails {
  title: string;
  question: string;
  start: string;
  end: string;
}
interface MessageRecord {
  messageId: number;
  eventId: number;
  invitationId: string;
  body: string | null;
  createdAt: string;
  updatedAt: string;
  drawnAt: string | null;
  deletedAt: string | null;
}

interface Invitation {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

function newInvitation(code: string): Invitation {
  return { id: crypto.randomUUID(), code, name: "", active: true };
}

interface Mailbox {
  id: number;
  event: MessageDetails;
  owner: string | null;
  createdAt: string;
  invitations: Invitation[];
  messages: MessageRecord[];
}

let nextEventId = 1;
let nextMessageId = 1;

const boxes = new Map<string, Mailbox>(
  messageFixtures.map((fixture) => {
    const id = nextEventId++;
    const createdAt = new Date(
      Math.min(Date.now(), Date.parse(fixture.start)),
    ).toISOString();
    const invitations = fixture.invitations.map(newInvitation);

    return [fixture.code, {
      id,
      event: {
        title: fixture.title,
        question: "함께한 시간 중 가장 기억에 남는 순간은 언제인가요?",
        start: fixture.start,
        end: fixture.end,
      },
      owner: null,
      createdAt,
      invitations,
      messages: fixture.letters.map((body, index) => ({
        messageId: nextMessageId++,
        eventId: id,
        invitationId: index === 1 ? invitations[1].id : crypto.randomUUID(),
        body,
        createdAt,
        updatedAt: createdAt,
        drawnAt: index === 2 ? createdAt : null,
        deletedAt: null,
      })),
    }];
  }),
);

function phase(event: MessageDetails): MessagePhase {
  if (Date.now() < Date.parse(event.start)) return "scheduled";
  return Date.now() >= Date.parse(event.end) ? "closed" : "open";
}

// In-memory responses for message events only. Reward codes stay on the existing API.
export function isMessageContent(code: string) {
  return boxes.has(code) || /^message-local-[a-f0-9-]{36}$/.test(code);
}
export function createMessageEvent(owner: string, event: MessageDetails) {
  const code = "message-local-" + crypto.randomUUID();
  boxes.set(code, {
    id: nextEventId++,
    event,
    owner,
    createdAt: new Date().toISOString(),
    invitations: Array.from(
      new Set([generateCode(), generateCode(), generateCode()]),
      (code) => newInvitation(code),
    ),
    messages: [],
  });
  return code;
}
export function assignSampleEvents(owner: string) {
  if (!owner) return;
  for (const box of boxes.values()) if (box.owner === null) box.owner = owner;
}
function canManage(box: Mailbox, owner: string) {
  return Boolean(owner) && box.owner === owner;
}
export function listMessageEvents(owner: string): ManageContentResponse[] {
  return Array.from(boxes, ([code, box]) => ({ code, box }))
    .filter(({ box }) => canManage(box, owner))
    .map(({ code, box }) => ({
      code,
      type: "MESSAGEBOX",
      title: box.event.title,
      description: box.event.question,
      createdAt: box.createdAt,
      startAt: box.event.start,
      endAt: box.event.end,
    }));
}

export function getMessageEntry(code: string) {
  const box = boxes.get(code);
  if (!box) return null;
  return {
    event: box.event,
    phase: phase(box.event),
    sampleCode:
      code === sampleContentCode &&
      box.invitations.some(
        (invite) => invite.code === sampleInvitation && invite.active,
      )
        ? sampleInvitation
        : null,
  };
}

type ParticipantSubmission =
  | { submitted: false; canRewrite: false; messageId: null }
  | { submitted: true; canRewrite: boolean; messageId: number };

function findActiveInvitation(box: Mailbox, invitation: string) {
  return box.invitations.find((item) => item.code === invitation && item.active);
}

function findSubmission(box: Mailbox, invite: Invitation) {
  return box.messages.find((message) => message.invitationId === invite.id);
}

export function verifyMessageInvitation(
  code: string,
  invitation: string,
): ParticipantSubmission | "expired" | "invalid" {
  if (invitation === "EXPIRED" && code === sampleContentCode) return "expired";
  const box = boxes.get(code);
  if (!box) return "invalid";
  const invite = findActiveInvitation(box, invitation);
  if (!invite) return "invalid";

  const message = findSubmission(box, invite);
  return message
    ? {
        submitted: true,
        canRewrite: phase(box.event) === "open" && message.drawnAt === null,
        messageId: message.messageId,
      }
    : { submitted: false, canRewrite: false, messageId: null };
}

export function submitMessage(code: string, invitation: string, body: string) {
  const box = boxes.get(code);
  if (!box || phase(box.event) !== "open" || !validateMessage(body).valid)
    return false;
  const invite = findActiveInvitation(box, invitation);
  if (!invite || findSubmission(box, invite)) return false;

  const now = new Date().toISOString();
  box.messages.push({
    messageId: nextMessageId++,
    eventId: box.id,
    invitationId: invite.id,
    body,
    createdAt: now,
    updatedAt: now,
    drawnAt: null,
    deletedAt: null,
  });
  return true;
}

export function resetMessageSubmission(code: string, invitation: string, messageId: number) {
  const box = boxes.get(code);
  if (!box || phase(box.event) !== "open") return false;
  const invite = findActiveInvitation(box, invitation);
  if (!invite) return false;

  const message = findSubmission(box, invite);
  if (!message || message.messageId !== messageId || message.drawnAt !== null)
    return false;
  // Use count and last use are derived from the current submission, including deleted rows.
  box.messages = box.messages.filter((item) => item !== message);
  return true;
}

function liveMessages(box: Mailbox) {
  return box.messages.filter(
    (message): message is MessageRecord & { body: string } =>
      message.deletedAt === null && message.body !== null,
  );
}

export function drawMessage(code: string, owner: string) {
  const box = boxes.get(code);
  if (!box || !canManage(box, owner) || phase(box.event) === "scheduled") return;

  const candidates = liveMessages(box).filter((message) => message.drawnAt === null);
  if (!candidates.length) return;
  const drawn = candidates[Math.floor(Math.random() * candidates.length)];
  const now = new Date().toISOString();
  drawn.drawnAt = now;
  drawn.updatedAt = now;
  box.messages = [drawn, ...box.messages.filter((message) => message !== drawn)];
  return drawn.messageId;
}

export function deleteMessage(code: string, owner: string, messageId: number) {
  const box = boxes.get(code);
  if (!box || !canManage(box, owner)) return false;

  const message = box.messages.find((item) => item.messageId === messageId);
  if (!message || message.drawnAt !== null || message.deletedAt !== null) return false;
  const now = new Date().toISOString();
  message.body = null;
  message.deletedAt = now;
  message.updatedAt = now;
  return true;
}

export function getMessageManagement(code: string, owner: string) {
  const box = boxes.get(code);
  if (!box || !canManage(box, owner)) return null;
  const messages = liveMessages(box);
  return {
    createdAt: box.createdAt,
    event: box.event,
    phase: phase(box.event),
    codeRows: box.invitations.map((invite) => {
      const submission = findSubmission(box, invite);
      const used = Number(Boolean(submission));
      return {
        id: invite.code,
        code: invite.code,
        name: invite.name,
        active: invite.active,
        allowedDrawCount: 1,
        usedDrawCount: used,
        remainingCount: 1 - used,
        lastUsedAt: submission?.createdAt,
      };
    }),
    addCode(raw: string, name: string) {
      const value = raw.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{1,10}$/.test(value))
        throw new Error(
          "코드는 영문, 숫자, 하이픈, 밑줄로 1~10자 입력해주세요.",
        );
      if (
        box.invitations.some((i) => i.code === value) ||
        (code === sampleContentCode && value === "EXPIRED")
      )
        throw new Error("사용할 수 없는 코드입니다. 다른 코드를 입력해주세요.");
      box.invitations.push({ ...newInvitation(value), name: name.trim() });
    },
    updateCode(value: string, name: string, active: boolean) {
      const invite = box.invitations.find((i) => i.code === value);
      if (invite) Object.assign(invite, { name: name.trim(), active });
    },
    deleteCode(value: string) {
      box.invitations = box.invitations.filter((i) => i.code !== value);
    },
    received: messages.length,
    undrawn: messages.filter((message) => message.drawnAt === null).length,
    messages: messages.map(({ messageId, body, drawnAt }) => ({ messageId, body, drawnAt })),
  };
}
