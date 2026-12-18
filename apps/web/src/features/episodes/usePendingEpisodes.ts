import { useEffect, useRef, useState } from "react";
import { api, csrfHeaders } from "../../shared/api/client";
import { deviceTimezone } from "../../shared/time/deviceTimezone";
import type { EpisodeClock } from "../../shared/time/episodeClock";

const duration = 10_000;

type Click = {
  habitId: string;
  name: string;
  pressedAt: string;
  timezone: string;
  started: number;
};

type Waiting = Click & { kind: "waiting"; seconds: number };
type Sending = Click & { kind: "sending"; operationId: string };
type Outcome = Click & { kind: "confirmed" | "rejected" | "unknown" };
export type EpisodeState = Waiting | Sending | Outcome;
export type PendingOperation = { habitId: string; operationId: string };

type Dependencies = {
  csrf?: string;
  clock: EpisodeClock;
  onSending: (operation: PendingOperation) => void;
  onFinished: (operation: PendingOperation, confirmed: boolean) => void;
};

export function usePendingEpisodes({ csrf, clock, onSending, onFinished }: Dependencies) {
  const active = useRef(new Map<string, EpisodeState>());
  const timer = useRef<number>(undefined);
  const [entries, setEntries] = useState<EpisodeState[]>([]);

  function publish() {
    setEntries([...active.current.values()]);
  }

  function stopTimer() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }

  useEffect(() => stopTimer, []);
  useEffect(() => clock.subscribe(tick), [clock, csrf]);

  function settle(sending: Sending, kind: Outcome["kind"]) {
    if (active.current.get(sending.habitId) !== sending) return;
    active.current.set(sending.habitId, { ...sending, kind });
    onFinished(sending, kind === "confirmed");
    publish();
  }

  async function write(sending: Sending, trigger: "manual" | "timeout") {
    try {
      const result = await api.POST("/api/episodes", {
        headers: csrfHeaders(csrf!),
        body: {
          habitId: sending.habitId,
          operationId: sending.operationId,
          pressedAt: sending.pressedAt,
          timezone: sending.timezone,
          sentAt: new Date(clock.calendar()).toISOString(),
          trigger,
        },
      });
      settle(sending, result.response.ok ? "confirmed" : "rejected");
    } catch {
      settle(sending, "unknown");
    }
  }

  function send(waiting: Waiting, trigger: "manual" | "timeout") {
    if (!csrf) return;
    const sending: Sending = { ...waiting, kind: "sending", operationId: crypto.randomUUID() };
    active.current.set(waiting.habitId, sending);
    onSending({ habitId: sending.habitId, operationId: sending.operationId });
    void write(sending, trigger);
  }

  function tick() {
    stopTimer();
    let next = Infinity;
    const now = clock.elapsed();
    for (const entry of active.current.values()) {
      if (entry.kind !== "waiting") continue;
      const remaining = duration - (now - entry.started);
      if (remaining < 0) {
        send(entry, "timeout");
      } else {
        const seconds = Math.ceil(remaining / 1000);
        active.current.set(entry.habitId, { ...entry, seconds });
        next = Math.min(next, remaining - Math.max(0, seconds - 1) * 1000 || 1);
      }
    }
    publish();
    if (!clock.paused() && Number.isFinite(next))
      timer.current = window.setTimeout(tick, Math.ceil(next));
  }

  function start(habitId: string, name: string) {
    const previous = active.current.get(habitId);
    if (previous?.kind === "waiting" || previous?.kind === "sending") return;
    active.current.set(habitId, {
      kind: "waiting",
      habitId,
      name,
      started: clock.elapsed(),
      pressedAt: new Date(clock.calendar()).toISOString(),
      timezone: deviceTimezone(),
      seconds: 10,
    });
    tick();
  }

  function cancel(habitId: string) {
    const entry = active.current.get(habitId);
    if (entry?.kind !== "waiting") return;
    if (clock.elapsed() - entry.started <= duration) active.current.delete(habitId);
    tick();
  }

  function sendNow(habitId: string) {
    const entry = active.current.get(habitId);
    if (entry?.kind !== "waiting") return;
    send(entry, "manual");
    tick();
  }

  function reset() {
    stopTimer();
    active.current.clear();
    publish();
  }

  return { entries, start, cancel, sendNow, reset };
}
