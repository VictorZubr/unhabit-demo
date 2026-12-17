import type { components } from "@unhabit/contracts";
import { Button, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { api, csrfHeaders } from "../../shared/api/client";
import { deadlineAfter, useCountdown } from "../../shared/time/useCountdown";

type AccessResult = components["schemas"]["AccessResult"];
const resumableStatuses = new Set<AccessResult["status"]>(["wait", "exhausted", "used"]);

const countableStatuses = new Set<AccessResult["status"]>(["sent", "active", "wrong"]);

type Action = "request" | "replace" | "verify";

const messages = {
  invalid_email: "Укажи адрес в формате name@example.com.",
  invalid_code: "Введи шесть цифр из письма.",
  wrong: "Код не подошёл.",
  expired: "Срок действия кода истёк. Запроси новый код.",
  exhausted: "Попытки закончились. Запроси новый код.",
  used: "Этот код больше не действует. Запроси новый код.",
  wait: "Подожди перед повторной отправкой.",
  delivery_failed: "Не удалось отправить код. Попробуй ещё раз.",
  limited: "Слишком много запросов. Попробуй позже.",
};

const emailPattern = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

function remainingAttempts(data: AccessResult) {
  return countableStatuses.has(data.status) ? data.attempts : undefined;
}

function validEmail(value: string) {
  const email = value.trim();
  return [...email].length <= 1024 && emailPattern.test(email);
}

function submit(action: Action, token: string, email: string, code: string) {
  const headers = csrfHeaders(token);
  if (action === "verify")
    return api.POST("/api/access/verify", { headers, body: { email, code } });
  if (action === "replace") return api.POST("/api/access/replace", { headers, body: { email } });
  return api.POST("/api/access/request", { headers, body: { email } });
}

export function AccessScreen({
  token,
  initialEmail,
  onSignIn,
}: {
  token: string;
  initialEmail: string;
  onSignIn: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"initial" | "code" | "edit">("initial");
  const codeStep = step === "code";
  const [notice, setNotice] = useState<{ text: string; field: boolean }>();
  const [pending, setPending] = useState<Action>();
  const [attempts, setAttempts] = useState<number>();
  const [deadline, setDeadline] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const fieldMessage = notice?.field ? notice.text : undefined;

  useEffect(() => {
    if (step !== "initial") field.current?.focus();
  }, [step]);

  function fieldError(text: string) {
    setNotice({ text, field: true });
    field.current?.focus();
  }

  async function send(action: Action) {
    if (pending) return;

    setNotice(undefined);
    setPending(action);
    try {
      const { data } = await submit(action, token, email.trim(), code);
      if (!data) throw new Error("Ответ недоступен");
      applyResult(action, data);
    } catch {
      const text =
        action === "verify"
          ? "Не удалось проверить код. Попробуй ещё раз."
          : messages.delivery_failed;
      setNotice({ text, field: false });
    } finally {
      setPending(undefined);
    }
  }

  function applyResult(action: Action, data: AccessResult) {
    if (data.status === "verified") {
      onSignIn();
      return;
    }
    setDeadline(deadlineAfter(data.retryMs));
    setAttempts(remainingAttempts(data));
    if (data.status === "sent" || data.status === "active") {
      setCode("");
      setStep("code");
      field.current?.focus();
      return;
    }
    if (resumableStatuses.has(data.status)) setStep("code");
    if (action === "verify" || data.status === "invalid_email") {
      fieldError(messages[data.status]);
    } else {
      setNotice({ text: messages[data.status], field: false });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = codeStep ? "verify" : "request";
    if (action === "request" && !validEmail(email)) {
      fieldError(messages.invalid_email);
      return;
    }
    if (action === "verify" && !/^[0-9]{6}$/.test(code)) {
      fieldError(messages.invalid_code);
      return;
    }
    void send(action);
  }

  function changeEmail() {
    setStep("edit");
    setAttempts(undefined);
    setNotice(undefined);
    setCode("");
  }

  return (
    <Paper className="access-card" withBorder>
      <form noValidate onSubmit={onSubmit}>
        <Stack gap="md">
          <Title order={1}>Вход</Title>
          {codeStep && (
            <Text className="secondary-text access-recipient">
              Введи код из письма на {email.trim()}.
            </Text>
          )}
          {codeStep ? (
            <TextInput
              key="code"
              ref={field}
              label="Код из письма"
              value={code}
              autoComplete="one-time-code"
              inputMode="numeric"
              readOnly={pending !== undefined}
              onChange={(event) => {
                setCode(event.currentTarget.value);
                setNotice(undefined);
              }}
              error={fieldMessage}
            />
          ) : (
            <TextInput
              key="email"
              ref={field}
              label="Электронная почта"
              type="email"
              autoComplete="email"
              value={email}
              readOnly={pending !== undefined}
              onChange={(event) => {
                setEmail(event.currentTarget.value);
                setNotice(undefined);
              }}
              error={fieldMessage}
            />
          )}
          {attempts !== undefined && (
            <Text className="secondary-text" role="status" size="sm">
              Осталось попыток: {attempts}
            </Text>
          )}
          <DeliveryNotice notice={notice} />
          <Button type="submit" loading={Boolean(pending)}>
            {codeStep ? "Войти" : "Получить код"}
          </Button>
          {codeStep && (
            <CodeActions
              deadline={deadline}
              pending={pending}
              resend={() => void send("replace")}
              changeEmail={changeEmail}
            />
          )}
        </Stack>
      </form>
    </Paper>
  );
}

function DeliveryNotice({ notice }: { notice?: { text: string; field: boolean } }) {
  if (!notice || notice.field) return null;
  return (
    <Text className="error-message" role="alert" size="sm">
      {notice.text}
    </Text>
  );
}

function CodeActions({
  deadline,
  pending,
  resend,
  changeEmail,
}: {
  deadline: number;
  pending: Action | undefined;
  resend: () => void;
  changeEmail: () => void;
}) {
  const seconds = useCountdown(deadline);
  return (
    <>
      <Button variant="light" disabled={seconds > 0 || pending !== undefined} onClick={resend}>
        Отправить код ещё раз{seconds > 0 && ` через ${seconds} с`}
      </Button>
      <Button variant="subtle" disabled={pending !== undefined} onClick={changeEmail}>
        Изменить почту
      </Button>
    </>
  );
}
