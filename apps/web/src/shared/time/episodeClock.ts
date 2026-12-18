export type ClockSnapshot = {
  now: string;
  paused: boolean;
};

export function createEpisodeClock() {
  const listeners = new Set<() => void>();
  let snapshot: ClockSnapshot | undefined;
  let receivedAt = performance.now();
  let elapsedAtReceipt = receivedAt;

  function elapsed() {
    return elapsedAtReceipt + (snapshot?.paused ? 0 : performance.now() - receivedAt);
  }

  return {
    calendar: () =>
      snapshot
        ? Date.parse(snapshot.now) + (snapshot.paused ? 0 : performance.now() - receivedAt)
        : Date.now(),
    elapsed,
    paused: () => snapshot?.paused ?? false,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(next?: ClockSnapshot) {
      const advance =
        snapshot?.paused && next?.paused
          ? Math.max(0, Date.parse(next.now) - Date.parse(snapshot.now))
          : 0;
      elapsedAtReceipt = elapsed() + advance;
      receivedAt = performance.now();
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

export type EpisodeClock = ReturnType<typeof createEpisodeClock>;
