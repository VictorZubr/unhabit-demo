import { Button, Group, Modal, Paper, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { ReactNode } from "react";
import type { Today } from "./useToday";
import "./habits.css";

type Habit = Today["habits"][number];
type RenderEpisode = (habit: Habit) => ReactNode;

export function TodayScreen({
  data,
  failed,
  pending,
  atLimit,
  retry,
  add,
  renderEpisode,
}: {
  data?: Today;
  failed: boolean;
  pending: boolean;
  atLimit: boolean;
  retry: () => void;
  add: () => void;
  renderEpisode: RenderEpisode;
}) {
  const [selected, setSelected] = useState<string>();
  const habit = data?.habits.find(({ id }) => id === selected);

  return (
    <Stack gap="md">
      <Title order={1}>Сегодня</Title>
      {failed && <ListError updating={Boolean(data)} pending={pending} retry={retry} />}
      {!failed && !data && (
        <Text className="secondary-text" role="status">
          Загружаем привычки…
        </Text>
      )}
      {atLimit && <Text role="alert">Можно добавить не больше трёх привычек.</Text>}
      {data && (
        <TodayHabits data={data} open={setSelected} add={add} renderEpisode={renderEpisode} />
      )}
      <PlanDialog habit={habit} close={() => setSelected(undefined)} />
    </Stack>
  );
}

function ListError({
  updating,
  pending,
  retry,
}: {
  updating: boolean;
  pending: boolean;
  retry: () => void;
}) {
  return (
    <Paper className="habit-warning" withBorder>
      <Group gap="sm" justify="space-between">
        <Text role="alert" className="error-message">
          {updating ? "Не удалось обновить привычки." : "Не удалось загрузить привычки."}
        </Text>
        <Button variant="light" onClick={retry} disabled={pending} loading={pending}>
          Повторить
        </Button>
      </Group>
    </Paper>
  );
}

function TodayHabits({
  data: { habits, today },
  open,
  add,
  renderEpisode,
}: {
  data: Today;
  open: (id: string) => void;
  add: () => void;
  renderEpisode: RenderEpisode;
}) {
  return (
    <>
      {habits.length ? (
        <ul className="habit-list" role="list">
          {habits.map((habit, index) => (
            <HabitCard
              key={habit.id}
              habit={habit}
              today={today}
              label={
                habits.some((other) => other.id !== habit.id && other.name === habit.name)
                  ? habit.name + ", позиция " + (index + 1)
                  : habit.name
              }
              open={open}
              episode={renderEpisode(habit)}
            />
          ))}
        </ul>
      ) : (
        <Paper className="habit-empty" withBorder>
          <Title order={2}>Пока нет привычек</Title>
        </Paper>
      )}
      <Group justify="space-between" gap="sm">
        {habits.length < 3 ? (
          <Button onClick={add}>Добавить привычку</Button>
        ) : (
          <Text size="sm" className="secondary-text">
            Добавлено 3 из 3 привычек
          </Text>
        )}
      </Group>
    </>
  );
}

function HabitCard({
  habit,
  today,
  label,
  open,
  episode,
}: {
  habit: Habit;
  today: string;
  label: string;
  open: (id: string) => void;
  episode: ReactNode;
}) {
  return (
    <Paper component="li" className="habit-card" withBorder>
      <div className="habit-copy">
        <Title order={2} className="habit-name">
          {habit.name}
        </Title>
        <Text className="habit-preview" data-testid="preview">
          {habit.plan}
        </Text>
      </div>
      {habit.startDate === today && (
        <Text className="habit-result" data-testid="progress">
          Первый результат появится завтра
        </Text>
      )}
      <Button
        className="open-plan"
        variant="light"
        aria-haspopup="dialog"
        aria-label={"Открыть план — " + label}
        onClick={() => open(habit.id)}
      >
        Открыть план
      </Button>
      {episode}
    </Paper>
  );
}

function PlanDialog({ habit, close }: { habit?: Habit; close: () => void }) {
  return (
    <Modal
      opened={Boolean(habit)}
      onClose={close}
      title={habit?.name}
      centered
      classNames={{ title: "habit-dialog-title" }}
      closeButtonProps={{ "aria-label": "Закрыть план" }}
      transitionProps={{ duration: 0 }}
    >
      {habit && (
        <>
          <div className="habit-dialog-plan">
            <Title order={3}>Мой план</Title>
            <Text>{habit.plan}</Text>
          </div>
          <div className="habit-dialog-definition">
            <Title order={3}>Что считать эпизодом</Title>
            <Text>{habit.definition}</Text>
          </div>
          <Group justify="end" mt="lg">
            <Button onClick={close}>Понятно</Button>
          </Group>
        </>
      )}
    </Modal>
  );
}
