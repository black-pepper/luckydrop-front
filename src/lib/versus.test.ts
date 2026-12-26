import { expect, it } from "vitest";
import type { HostState, Match } from "@/api/versus";
import { hostNextAction, matchProgress, normalizeVersusConfig, validateVersusConfig } from "./versus";
import { acceptVersusRevision, readVersusEvents } from "./versusEvents";

it("rejects the same trimmed balance options and preserves duplicate World Cup candidate names", () => {
  const config = { mode: "BALANCE", questions: [{ question: " 음식 ", a: " 토스트", b: "토스트 " }] } as const;
  const balance = { ...config, questions: [...config.questions] };
  expect(normalizeVersusConfig(balance)).toEqual({ mode: "BALANCE", questions: [{ question: "음식", a: "토스트", b: "토스트" }] });
  expect(validateVersusConfig(balance)).toHaveProperty(["questions[0].b"]);
  expect(validateVersusConfig({ mode: "WORLD_CUP", candidates: ["토스트", "토스트"] })).toEqual({});
});

it("uses the first ballot of a five-candidate bracket without using the slot index", () => {
  const match: Match = { matchCode: "m", phase: "OPEN", roundNo: 8, slotNumber: 3, slotCount: 4, voteNumber: 1, voteMatchCount: 1 };
  expect(matchProgress("WORLD_CUP", match)).toBe("8강 1 / 1");
  expect(matchProgress("WORLD_CUP", { ...match, phase: "BYE", voteNumber: undefined })).toBeNull();
});

it("sends the host to completion only once the final ballot is closed", () => {
  const match: Match = { matchCode: "m", phase: "CLOSED", roundNo: 2, slotNumber: 1, slotCount: 1, voteNumber: 1, voteMatchCount: 1 };
  const state: HostState = { mode: "WORLD_CUP", status: "IN_PROGRESS", lobbyOpen: false, chatEnabled: true, controlVersion: 4, revision: 7,
    schedule: [match], moderationChats: [] };
  expect(hostNextAction(state, { ...match, phase: "OPEN" })).toBe("CLOSE");
  expect(hostNextAction({ ...state, schedule: [match, { ...match, matchCode: "next", phase: "PENDING" }] }, match)).toBe("NEXT");
  expect(hostNextAction(state, match)).toBe("COMPLETE");
});

it("decodes split Korean characters, LF and CRLF, comments, event boundaries and multiple data lines", async () => {
  const bytes = new TextEncoder().encode(':heartbeat\r\n\r\nevent:snapshot\r\ndata: {"nickname":\r\ndata: "하나"}\r\n\r\nevent:state\ndata: {"nickname":"둘"}\n\nevent:state\ndata: {"incomplete":true}');
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const observed: unknown[] = [];
  await readVersusEvents(new Response(body, { headers: { "Content-Type": "text/event-stream;charset=UTF-8" } }),
    new AbortController().signal, ({ type, data }) => observed.push([type, JSON.parse(data)]));
  expect(observed).toEqual([["snapshot", { nickname: "하나" }], ["state", { nickname: "둘" }]]);
});

it("allows an equal-revision reconnect snapshot and rejects duplicate state or late REST", () => {
  const newest = { revision: 6 };
  expect(acceptVersusRevision(newest, { revision: 5 }, false)).toBe(false);
  expect(acceptVersusRevision(newest, { revision: 5 }, true)).toBe(false);
  expect(acceptVersusRevision(newest, { revision: 6 }, false)).toBe(false);
  expect(acceptVersusRevision(newest, { revision: 6 }, true)).toBe(true);
  expect(acceptVersusRevision(newest, { revision: 10 }, false)).toBe(true);
});
