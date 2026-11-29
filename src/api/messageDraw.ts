import type { ManageContentResponse } from "./types";
import {
  messageFixtures,
  sampleContentCode,
  sampleInvitation,
} from "@/data/messageDrawFixtures";
import { generateCode } from "@/lib/utils";

export interface MessageDetails {
  title: string;
  question: string;
  start: string;
  end: string;
}
type Phase = "open" | "closed" | "scheduled";
interface Letter {
  code: string;
  body: string;
  opened: boolean;
  hidden: boolean;
}
interface Invitation {
  code: string;
  name: string;
  active: boolean;
  letterCode: string;
}

function newInvitation(
  code: string,
  letterCode = crypto.randomUUID().toString(),
): Invitation {
  return { code, name: "", active: true, letterCode };
}

interface Mailbox {
  event: MessageDetails;
  owner: string | null;
  canDelete: boolean;
  createdAt: string;
  invitations: Invitation[];
  letters: Letter[];
  deleted: Set<string>;
}
const boxes = new Map<string, Mailbox>(
  messageFixtures.map((f) => [
    f.code,
    {
      event: {
        title: f.title,
        question: "함께한 시간 중 가장 기억에 남는 순간은 언제인가요?",
        start: f.start,
        end: f.end,
      },
      owner: null,
      invitations: f.invitations.map((value, index) =>
        newInvitation(value, "own-" + index),
      ),
      canDelete: f.canDelete,
      createdAt: new Date(
        Math.min(Date.now(), Date.parse(f.start)),
      ).toISOString(),
      deleted: new Set<string>(),
      letters: f.letters.map((body, i) => ({
        code: i === 1 ? "own-1" : "letter-" + i,
        body,
        opened: i === 2,
        hidden: false,
      })),
    },
  ]),
);

function phase(event: MessageDetails): Phase {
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
    event,
    owner,
    canDelete: false,
    createdAt: new Date().toISOString(),
    invitations: Array.from(
      new Set([generateCode(), generateCode(), generateCode()]),
      (code) => newInvitation(code),
    ),
    letters: [],
    deleted: new Set(),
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

export function verifyMessageInvitation(code: string, invitation: string) {
  if (invitation === "EXPIRED" && code === sampleContentCode) return "expired";
  return boxes
    .get(code)
    ?.invitations.some((invite) => invite.code === invitation && invite.active)
    ? "valid"
    : "invalid";
}

export function getOwnMessage(code: string, invitation: string) {
  const box = boxes.get(code);
  const invite = box?.invitations.find(
    (i) => i.code === invitation && i.active,
  );
  if (!box || !invite) return null;
  return {
    body: box.letters.find((l) => l.code === invite.letterCode)?.body ?? null,
    deleted: box.deleted.has(invite.letterCode),
  };
}
export function saveOwnMessage(code: string, invitation: string, body: string) {
  const box = boxes.get(code);
  const invite = box?.invitations.find(
    (i) => i.code === invitation && i.active,
  );
  if (
    !box ||
    !invite ||
    box.deleted.has(invite.letterCode) ||
    !body.trim() ||
    Array.from(body).length > 300
  )
    return false;
  const letterCode = invite.letterCode;
  const letter = box.letters.find((l) => l.code === letterCode);
  if (letter) letter.body = body;
  else {
    if (phase(box.event) !== "open") return false;
    box.letters.push({ code: letterCode, body, opened: false, hidden: false });
  }
  return true;
}
function remove(box: Mailbox, code: string) {
  box.letters = box.letters.filter((l) => l.code !== code);
  box.deleted.add(code);
}
export function deleteOwnMessage(code: string, invitation: string) {
  const box = boxes.get(code);
  const invite = box?.invitations.find(
    (i) => i.code === invitation && i.active,
  );
  if (box && invite && box.letters.some((l) => l.code === invite.letterCode))
    remove(box, invite.letterCode);
}
export function getMessageManagement(code: string, owner: string) {
  const box = boxes.get(code);
  if (!box || !canManage(box, owner)) return null;
  return {
    createdAt: box.createdAt,
    event: box.event,
    phase: phase(box.event),
    invitations: box.invitations.map((i) => i.code),
    codeRows: box.invitations.map((invite) => {
      const used = Number(
        box.letters.some((l) => l.code === invite.letterCode) ||
          box.deleted.has(invite.letterCode),
      );
      return {
        id: invite.code,
        code: invite.code,
        name: invite.name,
        active: invite.active,
        allowedDrawCount: 1,
        usedDrawCount: used,
        remainingCount: 1 - used,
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
    received: box.letters.length,
    unread: box.letters.filter((l) => !l.opened).length,
    messages: box.letters.map((l) => ({
      code: l.code,
      body: l.hidden ? null : l.body,
      opened: l.opened,
    })),
    history: box.letters
      .filter((l) => l.opened)
      .map((l) => ({ code: l.code, body: l.hidden ? null : l.body })),
    openNext() {
      const next = box.letters.find((l) => !l.opened);
      if (!next || phase(box.event) === "scheduled") return;
      next.opened = true;
      box.letters = [next, ...box.letters.filter((l) => l !== next)];
      return next.code;
    },
    hide(letterCode: string) {
      const letter = box.letters.find((l) => l.opened && l.code === letterCode);
      if (letter) letter.hidden = true;
    },
    remove(letterCode: string) {
      if (box.letters.some((l) => l.code === letterCode))
        remove(box, letterCode);
    },
  };
}
