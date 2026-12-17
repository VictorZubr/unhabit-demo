import type { components } from "@unhabit/contracts";
import { Button, Paper, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { api, csrfHeaders } from "../../shared/api/client";
import { deviceTimezone } from "../../shared/time/deviceTimezone";
import "./habits.css";

export type CreateHabitResult = components["schemas"]["CreateHabitResult"];

const fields = [
  {
    key: "name",
    label: "Название привычки",
    limit: 50,
    hint: "До 50 символов.",
    placeholder: "Без ленты в постели",
    requiredError: "Дай привычке название.",
    rows: 0,
  },
  {
    key: "definition",
    label: "Что считать эпизодом",
    limit: 200,
    hint: "До 200 символов.",
    placeholder: "Лёг в кровать и открыл соцсеть",
    requiredError: "Опиши, какое действие будешь отмечать.",
    rows: 2,
  },
  {
    key: "plan",
    label: "Мой план",
    limit: 300,
    hint: "Что ты сделаешь, когда потянет к привычке? До 300 символов.",
    placeholder: "Отложу телефон и прочту одну страницу книги",
    requiredError: "Запиши, что сделаешь вместо привычного действия.",
    rows: 3,
  },
] as const;

const fieldClasses = {
  label: "habit-form-label",
  description: "habit-form-hint",
  input: "habit-form-input",
  error: "habit-form-error",
};

type Field = (typeof fields)[number];
type Values = Record<Field["key"], string>;

function validate(field: Field, value: string) {
  const length = [...value.trim()].length;
  if (length === 0) return field.requiredError;
  if (length > field.limit) return "Максимум " + field.limit + " символов.";
}

export function HabitForm({
  csrf,
  onComplete,
}: {
  csrf: string;
  onComplete: (result: CreateHabitResult) => void;
}) {
  const [operationId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<Values>({ name: "", definition: "", plan: "" });
  const [validated, setValidated] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const active = useRef<AbortController>(undefined);

  useEffect(() => () => active.current?.abort(), []);

  async function create() {
    const request = new AbortController();
    active.current = request;
    setPending(true);
    try {
      const { data } = await api.POST("/api/habits", {
        params: { query: { timezone: deviceTimezone() } },
        headers: csrfHeaders(csrf),
        body: {
          operationId,
          name: values.name.trim(),
          definition: values.definition.trim(),
          plan: values.plan.trim(),
        },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (!data) throw new Error("Сохранение отклонено");
      onComplete(data);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      active.current = undefined;
      if (!request.signal.aborted) setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    setFailed(false);
    setValidated(true);
    const firstInvalid = fields.find((field) => validate(field, values[field.key]));
    if (firstInvalid) {
      form.current?.querySelector<HTMLElement>("#habit-" + firstInvalid.key)?.focus();
      return;
    }
    void create();
  }

  return (
    <section className="habit-form-page" aria-labelledby="create-heading">
      <Title id="create-heading" order={1}>
        Новая привычка
      </Title>
      <Text className="secondary-text" mt="xs" mb="xl">
        От какой привычки ты хочешь отказаться?
      </Text>
      <Paper className="habit-form-card" withBorder>
        <form className="habit-form" ref={form} onSubmit={submit} noValidate>
          {fields.map((field) => (
            <HabitField
              key={field.key}
              field={field}
              value={values[field.key]}
              validated={validated}
              readOnly={pending}
              onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            />
          ))}
          {failed && (
            <Text className="error-message" role="alert" size="sm">
              Не удалось сохранить привычку. Попробуй ещё раз.
            </Text>
          )}
          <Button className="habit-submit" type="submit" disabled={pending} loading={pending}>
            Создать привычку
          </Button>
        </form>
      </Paper>
    </section>
  );
}

function HabitField({
  field,
  value,
  validated,
  readOnly,
  onChange,
}: {
  field: Field;
  value: string;
  validated: boolean;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const id = "habit-" + field.key;
  const error = validated ? validate(field, value) : undefined;
  const descriptionId = id + "-description";
  const errorId = id + "-error";
  const props = {
    id,
    label: field.label,
    description: field.hint,
    descriptionProps: { id: descriptionId },
    placeholder: field.placeholder,
    required: true,
    withAsterisk: false,
    error,
    errorProps: { id: errorId },
    attributes: {
      input: { "aria-describedby": error ? descriptionId + " " + errorId : descriptionId },
    },
    value,
    classNames: fieldClasses,
    readOnly,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.currentTarget.value),
  };
  return field.rows === 0 ? (
    <TextInput {...props} autoFocus />
  ) : (
    <Textarea {...props} rows={field.rows} />
  );
}
