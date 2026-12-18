import { Button, Group, Text } from "@mantine/core";
import type { EpisodeState } from "./usePendingEpisodes";

export function EpisodeControl({
  entry,
  markedToday,
  start,
  cancel,
  send,
}: {
  entry?: EpisodeState;
  markedToday: boolean;
  start: () => void;
  cancel: () => void;
  send: () => void;
}) {
  if (entry?.kind === "waiting") {
    return (
      <div className="episode-panel" data-testid="episode-status">
        <Text size="sm" data-testid="episode-countdown">
          Эпизод за сегодня будет записан через {entry.seconds} с
        </Text>
        <Group gap={4}>
          <Button variant="subtle" onClick={cancel} data-testid="episode-cancel">
            Отменить
          </Button>
          <Button variant="subtle" onClick={send} data-testid="episode-send">
            Записать сейчас
          </Button>
        </Group>
      </div>
    );
  }
  if (entry?.kind === "sending") {
    return (
      <div className="episode-panel" role="status" data-testid="episode-status">
        Сохраняем эпизод…
      </div>
    );
  }
  if (markedToday || entry?.kind === "confirmed") {
    return <Text className="episode-action episode-marked">Эпизод отмечен</Text>;
  }
  return (
    <>
      <Button
        variant="outline"
        className="episode-action"
        onClick={start}
        data-testid="episode-mark"
      >
        Оступился
      </Button>
      <EpisodeError entry={entry} />
    </>
  );
}

export function EpisodeError({ entry }: { entry?: EpisodeState }) {
  if (entry?.kind !== "rejected" && entry?.kind !== "unknown") return null;
  return (
    <Text role="alert" className="episode-error error-message" size="sm">
      {entry.kind === "rejected"
        ? "Не удалось записать эпизод. Попробуй ещё раз."
        : "Не удалось подтвердить запись эпизода. Можно отметить снова."}
    </Text>
  );
}

export function EpisodeNotices({
  entries,
  outsideToday,
}: {
  entries: EpisodeState[];
  outsideToday: boolean;
}) {
  return (
    <>
      {entries.map((entry) =>
        entry.kind === "confirmed" ? (
          <Text key={entry.habitId} className="episode-notice" role="status" size="sm">
            Эпизод записан · {entry.name}
          </Text>
        ) : (
          outsideToday && <EpisodeError key={entry.habitId} entry={entry} />
        ),
      )}
    </>
  );
}
