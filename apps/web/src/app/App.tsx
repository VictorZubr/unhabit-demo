import type { components } from "@unhabit/contracts";
import { Button, Group, Stack, Text } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { AccessScreen } from "../features/access/AccessScreen";
import { AccountScreen } from "../features/account/AccountScreen";
import { EpisodeControl, EpisodeNotices } from "../features/episodes/EpisodeControl";
import { usePendingEpisodes } from "../features/episodes/usePendingEpisodes";
import { createEpisodeClock } from "../shared/time/episodeClock";
import type { ClockSnapshot } from "../shared/time/episodeClock";
import { HabitForm } from "../features/habits/HabitForm";
import type { CreateHabitResult } from "../features/habits/HabitForm";
import { TodayScreen } from "../features/habits/TodayScreen";
import { useToday } from "../features/habits/useToday";
import { api } from "../shared/api/client";

type Session = components["schemas"]["SessionResult"];
type Screen = "today" | "create" | "settings";

export type DemoPanelProps = {
  csrf: string;
  authenticated: boolean;
  onSessionChanged: (email?: string) => void;
  onRefresh: () => void;
  onClockChanged: (snapshot?: ClockSnapshot) => void;
};

export function App({ demo: Demo }: { demo?: ComponentType<DemoPanelProps> }) {
  const [session, setSession] = useState<Session>();
  const [failed, setFailed] = useState(false);
  const [screen, setScreen] = useState<Screen>("today");
  const [suggestedEmail, setSuggestedEmail] = useState("");
  const [revision, setRevision] = useState(0);
  const [atLimit, setAtLimit] = useState(false);
  const signedInScreen = session?.authenticated ? screen : undefined;
  const [clock] = useState(createEpisodeClock);
  const today = useToday(signedInScreen ? revision : undefined, session?.csrf);
  const episodes = usePendingEpisodes({
    csrf: session?.csrf,
    clock,
    onSending: today.beginOperation,
    onFinished: today.finishOperation,
  });
  const clockChanged = useCallback((snapshot?: ClockSnapshot) => clock.update(snapshot), [clock]);

  const loadSession = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await api.GET("/api/session");
      if (!data) throw new Error("Сессия недоступна");
      setSession(data);
      setRevision((value) => value + 1);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  function clearSessionData() {
    episodes.reset();
    clock.update();
    today.reset();
  }

  function sessionChanged(email = "") {
    clearSessionData();
    setAtLimit(false);
    setScreen("today");
    setSuggestedEmail(email);
    setSession(undefined);
    void loadSession();
  }

  function signedOut() {
    clearSessionData();
    setAtLimit(false);
    setScreen("today");
    setSuggestedEmail("");
    setSession((current) => current && { ...current, authenticated: false, email: null });
  }

  function created(result: CreateHabitResult) {
    today.replace(result);
    setAtLimit(result.status === "limit");
    setScreen("today");
    if (result.status === "created") void today.read();
  }

  function content() {
    if (!session) return <SessionStatus failed={failed} retry={() => void loadSession()} />;
    if (!session.authenticated) {
      return (
        <AccessScreen
          token={session.csrf}
          initialEmail={suggestedEmail}
          onSignIn={() => sessionChanged()}
        />
      );
    }
    if (screen === "create") return <HabitForm csrf={session.csrf} onComplete={created} />;
    if (screen === "settings") {
      return <AccountScreen email={session.email ?? ""} csrf={session.csrf} onExit={signedOut} />;
    }
    return (
      <TodayScreen
        data={today.data}
        failed={today.failed}
        pending={today.pending}
        atLimit={atLimit}
        retry={() => void today.read()}
        add={() => setScreen("create")}
        renderEpisode={(habit) => (
          <EpisodeControl
            entry={episodes.entries.find((entry) => entry.habitId === habit.id)}
            markedToday={habit.markedToday}
            start={() => episodes.start(habit.id, habit.name)}
            cancel={() => episodes.cancel(habit.id)}
            send={() => episodes.sendNow(habit.id)}
          />
        )}
      />
    );
  }

  return (
    <div className="shell">
      <AppHeader screen={signedInScreen} navigate={setScreen}>
        {Demo && session && (
          <Demo
            csrf={session.csrf}
            authenticated={session.authenticated}
            onSessionChanged={sessionChanged}
            onRefresh={() => void today.read()}
            onClockChanged={clockChanged}
          />
        )}
      </AppHeader>
      <main data-screen={signedInScreen}>
        <EpisodeNotices entries={episodes.entries} outsideToday={screen !== "today"} />
        {content()}
      </main>
    </div>
  );
}

function AppHeader({
  screen,
  navigate,
  children,
}: {
  screen?: Screen;
  navigate: (next: Screen) => void;
  children: ReactNode;
}) {
  return (
    <Group component="header" justify="space-between" mb="xl">
      <div className="brand">
        <svg
          width="26"
          height="26"
          viewBox="0 0 36 36"
          fill="none"
          stroke="#245c46"
          aria-hidden="true"
        >
          <path d="M5 8v11a12 12 0 0 0 24 0v-3" strokeWidth="5" />
          <path fill="#245c46" stroke="none" d="M16 17C15 7 22 2 32 2c-1 9-6 15-16 15" />
        </svg>
        Unhabit
      </div>
      <Group gap="xs">
        {children}
        {screen === "today" && (
          <Button variant="subtle" onClick={() => navigate("settings")}>
            Настройки
          </Button>
        )}
        {screen && screen !== "today" && (
          <Button variant="subtle" onClick={() => navigate("today")}>
            Сегодня
          </Button>
        )}
      </Group>
    </Group>
  );
}

function SessionStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (!failed)
    return (
      <Text role="status" className="secondary-text">
        Проверяем вход…
      </Text>
    );
  return (
    <Stack align="start">
      <Text role="alert" className="error-message">
        Не удалось проверить вход.
      </Text>
      <Button onClick={retry}>Повторить</Button>
    </Stack>
  );
}
