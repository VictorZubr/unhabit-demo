import "@mantine/core/styles/baseline.layer.css";
import "@mantine/core/styles/default-css-variables.layer.css";
import "@mantine/core/styles/global.layer.css";
import "@mantine/core/styles/UnstyledButton.layer.css";
import "@mantine/core/styles/Button.layer.css";
import "@mantine/core/styles/CloseButton.layer.css";
import "@mantine/core/styles/Paper.layer.css";
import "@mantine/core/styles/Overlay.layer.css";
import "@mantine/core/styles/ModalBase.layer.css";
import "@mantine/core/styles/Modal.layer.css";
import "./preview-ui.css";
import "./today.css";

import { Button, MantineProvider, Modal, Paper } from "@mantine/core";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Brand, Icon, theme } from "./preview-ui";

type Habit = {
  id: string;
  name: string;
  definition: string;
  plan: string;
  progress?: string;
};

const initialHabits: readonly Habit[] = [
  {
    id: "reading",
    name: "Пауза перед сладким",
    definition: "Съел сладкое между приёмами пищи",
    plan: "Выпью воды и подожду минуту.",
  },
  {
    id: "sleep",
    name: "Без ленты перед сном",
    definition: "Открыл ленту",
    plan: "Уберу телефон на зарядку за пределами спальни. Если мне захочется открыть ленту, сяду на край кровати, сделаю три спокойных вдоха и прочитаю одну страницу бумажной книги. Если через минуту всё ещё тянет к экрану, запишу на бумаге, что именно хотелось посмотреть, чтобы вернуться к этому завтра утром.",
    progress: "8 из 9",
  },
  {
    id: "news",
    name: "Новости один раз в день",
    definition: "Открыл новости до обеда",
    plan: "Запишу вопрос, который хотел проверить, и вернусь к нему после обеда.",
    progress: "24 из 30",
  },
];

const today = new Date();
const dateLabel = new Intl.DateTimeFormat("ru-RU", {
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(today);
const dateValue = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(today);


type Dialog = { kind: "plan" | "remove"; habit: Habit };

const undoDuration = 10_000;
const savingDuration = 200;

type Episode =
  | { kind: "pending"; deadline: number }
  | { kind: "saving" }
  | { kind: "recorded" };

type EpisodeActions = {
  start: (habit: Habit) => void;
  cancel: (habit: Habit) => void;
  save: (habit: Habit) => void;
};

function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(interval);
  }, []);

  const seconds = Math.max(1, Math.ceil((deadline - now) / 1000));
  return (
    <span data-testid="episode-countdown">
      Эпизод за сегодня будет записан через {seconds} с
    </span>
  );
}

type HabitCardProps = {
  habit: Habit;
  actionName: string;
  openDialog: (dialog: Dialog) => void;
  episode: Episode | undefined;
  episodeActions: EpisodeActions;
};

function HabitCard({ habit, actionName, openDialog, episode, episodeActions }: HabitCardProps) {
  const titleId = `${habit.id}-title`;
  const startButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const focusOnChange = useRef<"start" | "cancel" | null>(null);

  useEffect(() => {
    if (focusOnChange.current === "start") startButton.current?.focus();
    if (focusOnChange.current === "cancel") cancelButton.current?.focus();
    focusOnChange.current = null;
  }, [episode]);

  return (
    <Paper component="li" className="habit" withBorder aria-labelledby={titleId}>
      <div className="habit-copy">
        <h2 id={titleId} className="habit-name">{habit.name}</h2>
        <p className="preview" data-testid="preview">{habit.plan}</p>
      </div>

      <div className="habit-progress">
        {habit.progress ? (
          <>
            <span className="result progress-value" data-testid="progress">{habit.progress}</span>
            <span>Дни без отметок</span>
          </>
        ) : (
          <span className="result progress-next" data-testid="progress">Первый результат появится завтра</span>
        )}
      </div>

      <div className="habit-actions">
        <Button
          id={`open-${habit.id}`}
          classNames={{ root: "open-plan", label: "plan-action-label" }}
          leftSection={<Icon name="bookmark" />}
          variant="light"
          aria-haspopup="dialog"
          aria-label={`Открыть план — ${actionName}`}
          onClick={() => openDialog({ kind: "plan", habit })}
        >
          Открыть план
        </Button>

        {!episode && (
          <Button
            ref={startButton}
            className="mark"
            data-testid="episode-mark"
            variant="default"
            leftSection={<Icon name="flag" />}
            aria-label={`Оступился — ${actionName}`}
            onClick={() => {
              focusOnChange.current = "cancel";
              episodeActions.start(habit);
            }}
          >
            Оступился
          </Button>
        )}

        {episode?.kind === "recorded" && (
          <span className="marked" data-testid="episode-status">Эпизод отмечен</span>
        )}

        <Button
          className="remove quiet"
          variant="subtle"
          aria-haspopup="dialog"
          aria-label={`Удалить привычку — ${actionName}`}
          title="Удалить привычку"
          onClick={() => openDialog({ kind: "remove", habit })}
        >
          <Icon name="trash" />
        </Button>
      </div>

      {episode && episode.kind !== "recorded" && (
        <div className="episode-panel">
          <div className="pending" data-testid="episode-status">
            {episode.kind === "pending" ? (
              <Countdown deadline={episode.deadline} />
            ) : (
              <span>Сохраняем эпизод…</span>
            )}
          </div>
          {episode.kind === "pending" && (
            <div className="pending-actions">
              <Button
                ref={cancelButton}
                className="cancel-mark"
                data-testid="episode-cancel"
                variant="subtle"
                aria-label={`Отменить отметку — ${actionName}`}
                onClick={() => {
                  focusOnChange.current = "start";
                  episodeActions.cancel(habit);
                }}
              >
                Отменить
              </Button>
              <Button
                className="save-mark"
                data-testid="episode-send"
                variant="subtle"
                aria-label={`Записать сейчас — ${actionName}`}
                onClick={() => episodeActions.save(habit)}
              >
                Записать сейчас
              </Button>
            </div>
          )}
        </div>
      )}
    </Paper>
  );
}

function TodayScreen() {
  const [habits, setHabits] = useState(initialHabits);
  const [screen, setScreen] = useState<"today" | "settings">("today");
  const [dialog, setDialog] = useState<Dialog>({ kind: "plan", habit: initialHabits[0] });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [episodes, setEpisodes] = useState<Partial<Record<string, Episode>>>({});
  const timers = useRef(new Map<string, number>());
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOnNavigate = useRef(false);
  const focusAfterDelete = useRef<string | null>(null);
  const readingPlan = dialog.kind === "plan";

  useEffect(() => {
    if (focusOnNavigate.current) heading.current?.focus();
    focusOnNavigate.current = false;
  }, [screen]);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  function stopEpisodeTimer(id: string) {
    const timer = timers.current.get(id);
    if (timer === undefined) return false;
    window.clearTimeout(timer);
    timers.current.delete(id);
    return true;
  }

  function clearEpisode(id: string) {
    stopEpisodeTimer(id);
    setEpisodes((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function saveEpisode(habit: Habit) {
    if (!stopEpisodeTimer(habit.id)) return;
    setEpisodes((current) => ({ ...current, [habit.id]: { kind: "saving" } }));

    const timer = window.setTimeout(() => {
      timers.current.delete(habit.id);
      setEpisodes((current) => ({ ...current, [habit.id]: { kind: "recorded" } }));
      setNotice(`Эпизод записан · ${habit.name}`);
    }, savingDuration);
    timers.current.set(habit.id, timer);
  }

  function startEpisode(habit: Habit) {
    if (episodes[habit.id] || timers.current.has(habit.id)) return;
    const deadline = Date.now() + undoDuration;
    const timer = window.setTimeout(() => saveEpisode(habit), undoDuration + 1);
    timers.current.set(habit.id, timer);
    setNotice("");
    setEpisodes((current) => ({ ...current, [habit.id]: { kind: "pending", deadline } }));
  }

  function cancelEpisode(habit: Habit) {
    const episode = episodes[habit.id];
    if (episode?.kind !== "pending") return;
    if (Date.now() > episode.deadline) {
      saveEpisode(habit);
      return;
    }
    clearEpisode(habit.id);
    setNotice(`Отметка отменена · ${habit.name}`);
  }

  function navigate(next: "today" | "settings") {
    focusOnNavigate.current = true;
    setScreen(next);
    setNotice("");
  }

  function openDialog(next: Dialog) {
    setDialog(next);
    setDialogOpen(true);
    setNotice("");
  }

  function deleteHabit() {
    const index = habits.findIndex(({ id }) => id === dialog.habit.id);
    const neighbor = habits[index + 1] ?? habits[index - 1];
    focusAfterDelete.current = neighbor ? `open-${neighbor.id}` : "empty-title";
    clearEpisode(dialog.habit.id);
    setHabits((current) => current.filter(({ id }) => id !== dialog.habit.id));
    setNotice("Привычка удалена");
    setDialogOpen(false);
  }

  function restoreFocusAfterDeletion() {
    const target = focusAfterDelete.current;
    if (target) document.getElementById(target)?.focus();
    focusAfterDelete.current = null;
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          {screen === "today" ? (
            <Button
              id="settings-button"
              className="quiet header-action"
              variant="subtle"
              leftSection={<Icon name="gear" />}
              onClick={() => navigate("settings")}
            >
              Настройки
            </Button>
          ) : (
            <Button
              id="back"
              className="quiet header-action"
              variant="subtle"
              leftSection={<Icon name="arrow" />}
              onClick={() => navigate("today")}
            >
              Сегодня
            </Button>
          )}
        </div>
      </header>

      <main className="main-content">
        {screen === "today" ? (
          <section id="today" aria-labelledby="today-title">
            <div className="intro">
              <div className="intro-heading">
                <h1 id="today-title" ref={heading} tabIndex={-1}>Сегодня</h1>
                <span className="date">
                  <Icon name="sun" />
                  <time id="date" dateTime={dateValue}>{dateLabel}</time>
                </span>
              </div>
              <p>Планы на случай, если потянет к привычному действию.</p>
            </div>

            {habits.length === 0 && (
              <Paper id="empty" className="empty" withBorder>
                <h2 id="empty-title" tabIndex={-1}>Пока нет привычек</h2>
              </Paper>
            )}

            <ul id="habits" className="habit-list" role="list" aria-label="Привычки">
              {habits.map((habit, index) => {
                const duplicate = habits.some((other) => other.id !== habit.id && other.name === habit.name);
                const actionName = duplicate ? `${habit.name}, позиция ${index + 1}` : habit.name;
                return (
                  <HabitCard
                    key={habit.id}
                    habit={habit}
                    actionName={actionName}
                    openDialog={openDialog}
                    episode={episodes[habit.id]}
                    episodeActions={{ start: startEpisode, cancel: cancelEpisode, save: saveEpisode }}
                  />
                );
              })}
            </ul>
          </section>
        ) : (
          <section id="settings" aria-labelledby="settings-title">
            <div className="intro">
              <h1 id="settings-title" ref={heading} tabIndex={-1}>Настройки</h1>
            </div>
            <Paper className="account" withBorder>
              <h2>Аккаунт</h2>
              <p id="address">demo@example.com</p>
              <div className="account-actions">
                <Button id="logout" className="row" variant="subtle" disabled leftSection={<Icon name="exit" />}>
                  Выйти из аккаунта
                </Button>
                <Button id="delete-account" className="row danger" variant="subtle" disabled leftSection={<Icon name="trash" />}>
                  Удалить аккаунт
                </Button>
              </div>
              <p className="account-note">Действия с аккаунтом доступны в рабочем приложении.</p>
            </Paper>
          </section>
        )}

        <p id="notice" role="status">{notice}</p>
      </main>

      <Modal
        id={readingPlan ? "details" : "confirm"}
        opened={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onExitTransitionEnd={restoreFocusAfterDeletion}
        title={readingPlan ? dialog.habit.name : "Удалить привычку?"}
        withCloseButton={readingPlan}
        closeButtonProps={{ id: "close-plan", "aria-label": "Закрыть план" }}
        classNames={{
          body: "plan-dialog-body",
          header: "plan-dialog-header",
          title: "plan-dialog-title",
          content: "plan-dialog-content",
        }}
        overlayProps={{ backgroundOpacity: 0.41, color: "#152521" }}
        size={readingPlan ? 510 : 460}
        radius={20}
        centered
      >
        {readingPlan ? (
          <div id="view-plan">
            <section className="plan-section">
              <h3>Мой план</h3>
              <p id="my-plan" className="plan-full-text">{dialog.habit.plan}</p>
            </section>

            <section className="definition">
              <h3>Что считать эпизодом</h3>
              <p id="definition">{dialog.habit.definition}</p>
            </section>

            <div className="dialog-actions">
              <Button id="done" className="plan-done" onClick={() => setDialogOpen(false)}>
                Понятно
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="remove-copy">«{dialog.habit.name}» и её история исчезнут навсегда. Восстановить план и отметки не получится.</p>
            <div className="dialog-actions">
              <Button variant="default" data-autofocus onClick={() => setDialogOpen(false)}>Отмена</Button>
              <Button className="destructive" onClick={deleteHabit}>Удалить привычку</Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element.");

createRoot(root).render(
  <StrictMode>
    <MantineProvider theme={theme} forceColorScheme="light">
      <TodayScreen />
    </MantineProvider>
  </StrictMode>,
);
