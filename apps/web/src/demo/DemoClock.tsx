import type { components } from "@unhabit/contracts";
import { Button, Group, Stack, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { api, csrfHeaders } from "../shared/api/client";
import type { ClockSnapshot } from "../shared/time/episodeClock";

type ClockCommand = components["schemas"]["ClockCommand"];

function formatTime(now: number) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(now);
}

export function useDemoClock(
  authenticated: boolean,
  csrf: string,
  onChanged: (snapshot?: ClockSnapshot) => void,
) {
  const [snapshot, setSnapshot] = useState<ClockSnapshot>();
  useEffect(() => {
    const request = new AbortController();
    setSnapshot(undefined);
    if (!authenticated) return;
    void api
      .GET("/api/demo/clock", { signal: request.signal })
      .then(({ data }) => {
        if (!data || request.signal.aborted) return;
        setSnapshot(data);
        onChanged(data);
      })
      .catch(() => undefined);
    return () => request.abort();
  }, [authenticated, csrf, onChanged]);

  async function change(body: ClockCommand) {
    const { data } = await api.POST("/api/demo/clock", { headers: csrfHeaders(csrf), body });
    if (!data) throw new Error("Команда отклонена");
    setSnapshot(data);
    onChanged(data);
  }

  return {
    snapshot,
    change,
    label: snapshot?.paused ? "Демо · Пауза · " + formatTime(Date.parse(snapshot.now)) : "Демо",
  };
}

export function DemoClockControls({
  snapshot,
  pending,
  change,
}: {
  snapshot: ClockSnapshot;
  pending: boolean;
  change: (command: ClockCommand) => void;
}) {
  const [now, setNow] = useState(() => Date.parse(snapshot.now));
  useEffect(() => {
    const initial = Date.parse(snapshot.now);
    setNow(initial);
    if (snapshot.paused) return;
    const received = performance.now();
    const update = () => setNow(initial + performance.now() - received);
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [snapshot]);

  return (
    <Stack gap="xs">
      <Title order={3} size="h5">
        Время · {formatTime(now)}
      </Title>
      <Group gap="xs">
        <Button
          variant="light"
          disabled={pending}
          onClick={() => change({ action: snapshot.paused ? "resume" : "pause" })}
        >
          {snapshot.paused ? "Продолжить" : "Пауза"}
        </Button>
        <Button
          variant="light"
          disabled={pending || !snapshot.paused}
          onClick={() => change({ action: "step", seconds: 10 })}
        >
          +10 секунд
        </Button>
        <Button
          variant="light"
          disabled={pending || !snapshot.paused}
          onClick={() => change({ action: "step", seconds: 1 })}
        >
          +1 секунда
        </Button>
      </Group>
    </Stack>
  );
}
