import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { AccessScreen } from "../features/access/AccessScreen";
import { api } from "../shared/api/client";

export function App({ demo: Demo }: { demo?: ComponentType }) {
  const [session, setSession] = useState<{ authenticated: boolean; csrf: string }>();
  const [failed, setFailed] = useState(false);

  async function loadSession() {
    setFailed(false);
    try {
      const { data } = await api.GET("/api/session");
      if (!data) throw new Error("Сессия недоступна");
      setSession(data);
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    void loadSession();
  }, []);

  return (
    <div className="shell">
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
        {Demo && session && <Demo />}
      </Group>
      <main>
        {!session && <SessionStatus failed={failed} retry={() => void loadSession()} />}
        {session?.authenticated && <Title order={1}>Сегодня</Title>}
        {session && !session.authenticated && (
          <AccessScreen
            token={session.csrf}
            onSignIn={() => setSession({ ...session, authenticated: true })}
          />
        )}
      </main>
    </div>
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
