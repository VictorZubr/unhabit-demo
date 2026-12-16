import { Button, Modal, NativeSelect, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { api, csrfHeaders } from "../shared/api/client";

export function DemoPanel() {
  const [opened, setOpened] = useState(false);
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  async function rejectSend() {
    setPending(true);
    setNotice("");
    try {
      const { data } = await api.GET("/api/session");
      if (!data) throw new Error("Сессия недоступна");
      const { response } = await api.POST("/api/demo/reject-send", {
        headers: csrfHeaders(data.csrf),
      });
      if (!response.ok) throw new Error("Команда отклонена");
      setArmed(true);
      setNotice("Следующая отправка кода будет отклонена.");
    } catch {
      setNotice("Не удалось назначить отказ.");
    } finally {
      setPending(false);
    }
  }

  function close() {
    if (!pending) setOpened(false);
  }

  function open() {
    setArmed(false);
    setNotice("");
    setOpened(true);
  }

  return (
    <>
      <Button variant="light" onClick={open}>
        Демо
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
          <NativeSelect
            label="Ошибка следующей операции"
            value={armed ? "send" : ""}
            disabled={armed || pending}
            onChange={(event) => {
              if (event.currentTarget.value === "send") void rejectSend();
            }}
            data={[
              { value: "", label: "Выбрать операцию" },
              { value: "send", label: "Отправка кода" },
            ]}
          />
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
