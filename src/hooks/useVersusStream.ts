import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { getVersusState, isVersusAccessError, openVersusEvents, type StateForRole, type VersusAccess } from "@/api/versus";
import { acceptVersusRevision, readVersusEvents } from "@/lib/versusEvents";

type Connection = "connecting" | "connected" | "reconnecting" | "waiting" | "completed" | "denied" | "idle";
type View<T> = { phase: Connection; state: T | null; error?: unknown };
const initialView = { phase: "connecting", state: null } as const;

export function useVersusStream<A extends VersusAccess>(access: A, subscribe = true) {
  type State = StateForRole[A["role"]];
  const [view, setView] = useState<View<State>>(initialView);
  const [attempt, setAttempt] = useState(0);
  const owner = useRef<AbortController | null>(null);
  const latest = useRef<State | null>(null);
  const session = useRef<A | null>(null);
  const apply = useRef<(state: State, snapshot?: boolean) => void>(() => {});
  const deny = useRef<(error: unknown) => void>(() => {});
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    owner.current = controller;
    const { signal } = controller;
    if (session.current !== access) {
      latest.current = null;
      session.current = access;
    }
    let connection: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    let phase: Connection = latest.current ? "reconnecting" : "connecting";

    const update = (next: Connection, error?: unknown) => {
      if (signal.aborted) return;
      phase = next;
      setView({ phase, state: latest.current, error });
    };
    const terminal = () => phase === "completed" || phase === "waiting" || phase === "denied";
    const end = (next: Connection, error?: unknown) => {
      update(next, error);
      connection?.abort();
      clearTimeout(timer);
    };
    const endFromState = (state: State) => {
      if (state.status === "COMPLETED") end("completed");
      else if (access.role === "participant" && state.status === "READY" && !state.lobbyOpen) end("waiting");
      else return false;
      return true;
    };
    deny.current = (error) => {
      if (signal.aborted) return;
      latest.current = null;
      end("denied", error);
    };
    apply.current = (state, snapshot = false) => {
      if (signal.aborted || phase === "denied" || !acceptVersusRevision(latest.current, state, snapshot)) return;
      latest.current = state;
      if (endFromState(state)) return;
      if (snapshot) delay = 1000;
      update(snapshot ? "connected" : phase);
    };

    async function connect() {
      connection = new AbortController();
      const activeSignal = AbortSignal.any([signal, connection.signal]);
      try {
        const state = await getVersusState(access, activeSignal);
        if (activeSignal.aborted) return;
        apply.current(state);
        // A new connection attempt can keep the previous state at the same revision.
        if (terminal() || (latest.current && endFromState(latest.current))) return;
        if (!subscribe) {
          update("idle");
          return;
        }
        const response = await openVersusEvents(access, activeSignal);
        let receivedSnapshot = false;
        await readVersusEvents(response, activeSignal, ({ type, data }) => {
          if (activeSignal.aborted) return;
          const next: State = JSON.parse(data);
          if (!Number.isSafeInteger(next.revision)) throw new Error("게임 상태를 읽지 못했습니다.");
          if (type === "snapshot") receivedSnapshot = true;
          // A participant GET can advance the state while an older snapshot is in flight.
          // Keep input locked until this stream catches up to the accepted revision.
          const establishing = access.role === "participant" && receivedSnapshot && phase !== "connected";
          apply.current(next, type === "snapshot" || establishing);
        });
        if (!activeSignal.aborted) throw new Error("게임 상태 연결이 종료되었습니다.");
      } catch (error) {
        if (activeSignal.aborted) return;
        connection.abort();
        if (isVersusAccessError(error)) {
          deny.current(error);
          return;
        }
        update("reconnecting", error);
        const delayAfter = error instanceof ApiError ? (error.retryAfterSeconds ?? 0) * 1000 : 0;
        timer = setTimeout(() => void connect(), Math.max(delay, delayAfter));
        delay = Math.min(delay * 2, 30000);
      }
    }

    update(phase);
    void connect();
    return () => {
      controller.abort();
      connection?.abort();
      clearTimeout(timer);
      if (owner.current === controller) owner.current = null;
    };
  }, [access, attempt, subscribe]);

  const refresh = useCallback(async (minimumRevision?: number, operationSignal?: AbortSignal) => {
    const ownerSignal = owner.current?.signal;
    if (!ownerSignal || session.current !== access) return null;
    const signal = operationSignal ? AbortSignal.any([ownerSignal, operationSignal]) : ownerSignal;
    if (signal.aborted) return null;
    if (minimumRevision !== undefined && latest.current && latest.current.revision >= minimumRevision) return latest.current;
    try {
      const state = await getVersusState(access, signal);
      signal.throwIfAborted();
      apply.current(state);
      if (minimumRevision !== undefined && (latest.current?.revision ?? -1) < minimumRevision) return null;
      return latest.current;
    } catch (error) {
      if (signal.aborted) return null;
      if (isVersusAccessError(error)) deny.current(error);
      else retry();
      return null;
    }
  }, [access, retry]);

  const reportAccessError = useCallback((error: unknown) => {
    if (isVersusAccessError(error)) deny.current(error);
  }, []);
  return { ...view, refresh, retry, reportAccessError };
}
