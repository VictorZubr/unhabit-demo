import { Button, Checkbox, Modal, NativeSelect, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import { DemoClockControls, useDemoClock } from "./DemoClock";
import type { DemoPanelProps } from "../app/App";
import { api, csrfHeaders } from "../shared/api/client";
import { deviceTimezone } from "../shared/time/deviceTimezone";

const failures = {
  send: {
    path: "/api/demo/reject-send",
    label: "Отправка кода",
    notice: "Следующая отправка кода будет отклонена.",
  },
  list: {
    path: "/api/demo/reject-list",
    label: "Загрузка привычек",
    notice: "Следующая загрузка привычек будет отклонена.",
  },
  episode: {
    path: "/api/demo/reject-episode",
    label: "Сохранение эпизода",
    notice: "Следующая запись эпизода будет отклонена.",
  },
  create: {
    path: "/api/demo/reject-create",
    label: "Создание привычки",
    notice: "Следующее создание привычки будет отклонено.",
  },
} as const;

type Failure = keyof typeof failures;

export function DemoPanel({
  csrf,
  authenticated,
  onSessionChanged,
  onRefresh,
  onClockChanged,
}: DemoPanelProps) {
  const [opened, setOpened] = useState(false);
  const [armed, setArmed] = useState<Failure>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [three, setThree] = useState(false);
  const headers = csrfHeaders(csrf);
  const clock = useDemoClock(authenticated, csrf, onClockChanged);

  async function run(command: () => Promise<void>, fallback: string) {
    setPending(true);
    setNotice("");
    try {
      await command();
    } catch {
      setNotice(fallback);
    } finally {
      setPending(false);
    }
  }

  function reject(value: string) {
    if (!Object.hasOwn(failures, value)) return;
    const kind = value as Failure;
    const failure = failures[kind];
    void run(async () => {
      const { response } = await api.POST(failure.path, { headers });
      if (!response.ok) throw new Error("Команда отклонена");
      setArmed(kind);
      setNotice(failure.notice);
    }, "Не удалось назначить отказ.");
  }

  function loadExample() {
    void run(async () => {
      const { response } = await api.POST("/api/demo/scenario", {
        headers,
        body: { scenario: three ? "three" : "one", timezone: deviceTimezone() },
      });
      if (!response.ok) throw new Error("Команда отклонена");
      setOpened(false);
      onSessionChanged();
    }, "Не удалось загрузить пример.");
  }

  function newUser() {
    void run(async () => {
      const { data } = await api.POST("/api/demo/new-user", { headers });
      if (!data) throw new Error("Команда отклонена");
      setOpened(false);
      onSessionChanged(data.email);
    }, "Не удалось подготовить нового пользователя.");
  }

  function refresh() {
    setOpened(false);
    onRefresh();
  }

  function close() {
    if (!pending) setOpened(false);
  }

  function open() {
    setArmed(undefined);
    setNotice("");
    setOpened(true);
    if (!authenticated) return;
    void run(async () => {
      const { data } = await api.GET("/api/demo/habit-failure");
      setArmed(data?.operation ?? undefined);
    }, "Не удалось проверить отказ.");
  }

  return (
    <>
      <Button variant="light" onClick={open}>
        {clock.label}
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        title="Демо"
        centered
        withCloseButton={false}
        transitionProps={{ duration: 0 }}
      >
        <Stack>
          <Button variant="light" disabled={pending} onClick={newUser}>
            Новый пользователь
          </Button>
          <NativeSelect
            label="Ошибка следующей операции"
            value={armed ?? ""}
            disabled={Boolean(armed) || pending}
            onChange={(event) => reject(event.currentTarget.value)}
            data={[
              { value: "", label: "Без ошибки" },
              { value: "send", label: failures.send.label },
              { value: "list", label: failures.list.label, disabled: !authenticated },
              { value: "create", label: failures.create.label, disabled: !authenticated },
              { value: "episode", label: failures.episode.label, disabled: !authenticated },
            ]}
          />
          {authenticated && (
            <Button variant="light" disabled={pending} onClick={refresh}>
              Обновить список
            </Button>
          )}
          {clock.snapshot && (
            <DemoClockControls
              snapshot={clock.snapshot}
              pending={pending}
              change={(command) =>
                void run(async () => {
                  await clock.change(command);
                  setOpened(false);
                }, "Не удалось изменить время.")
              }
            />
          )}
          <Stack gap="sm">
            <Title order={3} size="h5">
              Без ленты в постели
            </Title>
            <NativeSelect
              label="История примера"
              data={[{ value: "9", label: "День 9 · 8 дней без отметок" }]}
              disabled={pending}
            />
            <Checkbox
              checked={three}
              label="Показать сразу три привычки"
              disabled={pending}
              onChange={(event) => setThree(event.currentTarget.checked)}
            />
            <Button disabled={pending} onClick={loadExample}>
              Загрузить пример
            </Button>
          </Stack>
          {notice && (
            <Text role="status" size="sm">
              {notice}
            </Text>
          )}
          <Button variant="light" disabled={pending} onClick={close}>
            Закрыть панель
          </Button>
        </Stack>
      </Modal>
    </>
  );
}
