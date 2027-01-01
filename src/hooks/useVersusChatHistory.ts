import { useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { getVersusLiveChats, isVersusAccessError, type Chat, type ParticipantAccess, type ParticipantState } from "@/api/versus";
import type { useVersusStream } from "@/hooks/useVersusStream";

type Stream = ReturnType<typeof useVersusStream<ParticipantAccess>>;
type History = { items: Chat[]; nextCursor: string | null };
type LoadedHistory = History & { revision: number };

function append(items: Chat[], older: Chat[]) {
  const byCode = new Map(items.map((chat) => [chat.chatCode, chat]));
  for (const chat of older) {
    if (!byCode.has(chat.chatCode)) byCode.set(chat.chatCode, chat);
  }
  return [...byCode.values()];
}

function needsRecovery(current: History, previous: History | null) {
  if (!current.nextCursor || !previous?.items.length) return false;
  const previousOldest = previous.items[previous.items.length - 1];
  if (current.items.some(({ chatCode }) => chatCode === previousOldest.chatCode)) return false;
  if (!previous.nextCursor) return true;

  // A surviving overlap measures how much the window advanced. If its old
  // boundary was hidden, restore that depth using only the new revision's rows.
  const previousPositions = new Map(previous.items.map(({ chatCode }, index) => [chatCode, index]));
  const overlap = current.items.findIndex(({ chatCode }) => previousPositions.has(chatCode));
  if (overlap >= 0) {
    const shift = overlap - previousPositions.get(current.items[overlap].chatCode)!;
    return current.items.length < previous.items.length + Math.max(0, shift);
  }
  // A reconnect can skip multiple windows. Continue through any gap, even when
  // the first new page already reaches the prior item count.
  const currentOldest = current.items[current.items.length - 1];
  return current.items.length < previous.items.length
    || !currentOldest || Date.parse(currentOldest.createdAt) >= Date.parse(previousOldest.createdAt);
}

export function useVersusChatHistory(
  access: ParticipantAccess,
  matchCode: string,
  { revision, chatWindow }: ParticipantState,
  { refresh, reportAccessError }: Pick<Stream, "refresh" | "reportAccessError">,
) {
  const [snapshot, setSnapshot] = useState({ revision, chatWindow });
  if (snapshot.revision !== revision || Boolean(snapshot.chatWindow) !== Boolean(chatWindow)) {
    setSnapshot({ revision, chatWindow });
  }

  const [attempt, setAttempt] = useState(0);
  const previous = useRef<LoadedHistory | null>(null);
  const invalidRevision = useRef<number | undefined>(undefined);
  const loadOlder = useRef(false);
  const [view, setView] = useState<{ snapshot: typeof snapshot; history?: History; pending?: boolean; error?: boolean }>();
  const current = view?.snapshot === snapshot ? view : undefined;

  useLayoutEffect(() => {
    if (!snapshot.chatWindow) return;
    const window = { ...snapshot.chatWindow, items: append([], snapshot.chatWindow.items) };
    const retained = previous.current;
    let history: History = retained?.revision === snapshot.revision && invalidRevision.current !== snapshot.revision ? retained : window;
    const controller = new AbortController();
    const { signal } = controller;

    async function read() {
      let restore = needsRecovery(history, retained);
      let more = loadOlder.current;
      let restarted = false;
      if (history.nextCursor && (restore || more)) {
        setView({ snapshot, history, pending: true });
      }
      try {
        while (history.nextCursor && (restore || more)) {
          const page = await getVersusLiveChats(access, matchCode, history.nextCursor, signal);
          if (signal.aborted) return;
          if (page.revision !== snapshot.revision) {
            // Remove cached pages immediately. Even a late completion with a
            // higher revision cannot be merged into this snapshot.
            history = window;
            invalidRevision.current = snapshot.revision;
            setView({ snapshot, pending: true });
            const state = await refresh(page.revision > snapshot.revision ? page.revision : undefined, signal);
            if (signal.aborted) return;
            if (state && (state.revision !== snapshot.revision || state.currentMatchCode !== matchCode)) return;
            if (!state || restarted) {
              setView({ snapshot, error: true });
              return;
            }
            restarted = true;
            restore = needsRecovery(history, retained);
            continue;
          }
          history = { items: append(history.items, page.items), nextCursor: page.nextCursor };
          if (!restore) more = false;
          restore = needsRecovery(history, retained);
        }
        previous.current = { ...history, revision: snapshot.revision };
        invalidRevision.current = undefined;
        loadOlder.current = false;
        setView({ snapshot, history });
      } catch (error) {
        if (signal.aborted) return;
        if (isVersusAccessError(error)) {
          reportAccessError(error);
          return;
        }
        if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
          invalidRevision.current = snapshot.revision;
          setView({ snapshot, pending: true });
          const state = await refresh(undefined, signal);
          if (signal.aborted || (state && state.revision !== snapshot.revision)) return;
        }
        setView({ snapshot, error: true });
      }
    }

    void read();
    return () => controller.abort();
  }, [access, matchCode, snapshot, refresh, reportAccessError, attempt]);

  return {
    items: current?.history?.items ?? chatWindow?.items ?? [],
    totalCount: chatWindow?.totalCount ?? 0,
    hasOlder: Boolean((current?.history ?? chatWindow)?.nextCursor),
    pending: current?.pending ?? false,
    error: current?.error ?? false,
    loadOlder: () => {
      if (current?.pending || (loadOlder.current && !current?.error)) return;
      if (!current?.error) loadOlder.current = true;
      setAttempt((value) => value + 1);
    },
  };
}
