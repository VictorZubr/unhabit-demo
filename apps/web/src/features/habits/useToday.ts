import type { components } from "@unhabit/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, csrfHeaders } from "../../shared/api/client";
import { deviceTimezone } from "../../shared/time/deviceTimezone";

export type Today = components["schemas"]["TodayResult"];
type PendingOperation = { habitId: string; operationId: string };

export function useToday(scope: number | undefined, csrf: string | undefined) {
  const [data, setData] = useState<Today>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController>(undefined);
  const operations = useRef(new Map<string, string>());

  const read = useCallback(async (): Promise<void> => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setPending(true);
    const timezone = deviceTimezone();
    const pendingOperations = [...operations.current].map(([habitId, operationId]) => ({
      habitId,
      operationId,
    }));
    try {
      const result = await fetchToday(timezone, csrf, pendingOperations, request.signal);
      if (request.signal.aborted) return;
      if (!result.data) throw new Error("Список недоступен");
      if (deviceTimezone() !== timezone) return void read();
      setData(result.data);
      setFailed(false);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }, [csrf]);

  useEffect(() => {
    if (scope === undefined) return;
    void read();
    function onReturn() {
      if (document.visibilityState === "visible") void read();
    }
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      active.current?.abort();
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [scope, read]);

  function invalidate() {
    active.current?.abort();
    setPending(false);
  }

  function replace(next?: Today) {
    invalidate();
    setData((current) => excludePending(next, current, operations.current));
    setFailed(false);
  }

  function beginOperation({ habitId, operationId }: PendingOperation) {
    operations.current.set(habitId, operationId);
    invalidate();
  }

  function finishOperation({ habitId, operationId }: PendingOperation, confirmed: boolean) {
    if (operations.current.get(habitId) !== operationId) return;
    operations.current.delete(habitId);
    invalidate();
    if (confirmed) void read();
  }

  function reset() {
    operations.current.clear();
    replace();
  }

  return { data, failed, pending, read, replace, reset, beginOperation, finishOperation };
}

function excludePending(
  next: Today | undefined,
  previous: Today | undefined,
  operations: Map<string, string>,
): Today | undefined {
  if (!next || !operations.size) return next;
  return {
    ...next,
    habits: next.habits.map((habit) =>
      operations.has(habit.id)
        ? {
            ...habit,
            markedToday: previous?.habits.find(({ id }) => id === habit.id)?.markedToday ?? false,
          }
        : habit,
    ),
  };
}

function fetchToday(
  timezone: string,
  csrf: string | undefined,
  pendingOperations: PendingOperation[],
  signal: AbortSignal,
) {
  return pendingOperations.length && csrf
    ? api.POST("/api/today", {
        headers: csrfHeaders(csrf),
        body: { timezone, pendingOperations },
        signal,
      })
    : api.GET("/api/today", {
        params: { query: { timezone } },
        signal,
      });
}
