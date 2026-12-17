import type { components } from "@unhabit/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../shared/api/client";
import { deviceTimezone } from "../../shared/time/deviceTimezone";

export type Today = components["schemas"]["TodayResult"];

export function useToday(scope: number | undefined) {
  const [data, setData] = useState<Today>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController>(undefined);

  const read = useCallback(async () => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setPending(true);
    try {
      const result = await api.GET("/api/today", {
        params: { query: { timezone: deviceTimezone() } },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (!result.data) throw new Error("Список недоступен");
      setData(result.data);
      setFailed(false);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }, []);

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

  function replace(next?: Today) {
    active.current?.abort();
    setData(next);
    setFailed(false);
    setPending(false);
  }

  return { data, failed, pending, read, replace };
}
