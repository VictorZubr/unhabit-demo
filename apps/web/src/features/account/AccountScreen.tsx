import { Button, Paper, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import { api, csrfHeaders } from "../../shared/api/client";

export function AccountScreen({
  email,
  csrf,
  onExit,
}: {
  email: string;
  csrf: string;
  onExit: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function exit() {
    setPending(true);
    setFailed(false);
    try {
      const { response } = await api.POST("/api/session/logout", { headers: csrfHeaders(csrf) });
      if (!response.ok) throw new Error("Выход отклонён");
      onExit();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <Stack gap="md">
      <Title order={1}>Настройки</Title>
      <Paper p="lg" radius="lg" withBorder>
        <Stack align="start">
          <div>
            <Title order={2} size="h4">
              Электронная почта
            </Title>
            <Text className="secondary-text" mt={4} style={{ overflowWrap: "anywhere" }}>
              {email}
            </Text>
          </div>
          {failed && (
            <Text role="alert" className="error-message">
              Не удалось выйти из аккаунта.
            </Text>
          )}
          <Button variant="light" onClick={() => void exit()} disabled={pending} loading={pending}>
            Выйти из аккаунта
          </Button>
        </Stack>
      </Paper>
    </Stack>
  );
}
