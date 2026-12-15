import "@mantine/core/styles/baseline.layer.css";
import "@mantine/core/styles/default-css-variables.layer.css";
import "@mantine/core/styles/global.layer.css";
import "@mantine/core/styles/UnstyledButton.layer.css";
import "@mantine/core/styles/Button.layer.css";
import "@mantine/core/styles/Paper.layer.css";
import "@mantine/core/styles/Input.layer.css";
import "./preview-ui.css";
import "./habit-form.css";

import { Button, MantineProvider, Paper, Textarea, TextInput } from "@mantine/core";
import { StrictMode, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { Brand, Icon, theme } from "./preview-ui";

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
    key: "episode",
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

type Field = (typeof fields)[number];

const fieldClasses = {
  label: "form-label",
  description: "form-hint",
  input: "form-input",
  error: "form-error",
};

function fieldError(field: Field, value: string) {
  const size = value.trim().length;
  if (size === 0) return field.requiredError;
  if (size > field.limit) return `Максимум ${field.limit} символов.`;
  return undefined;
}

function HabitForm() {
  const [values, setValues] = useState({
    name: "",
    episode: "Лёг в кровать и открыл соцсеть",
    plan: "Уберу телефон из спальни и прочитаю одну страницу книги.",
  });
  const [validated, setValidated] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const firstInvalid = fields.find((field) => fieldError(field, values[field.key]));
    setValidated(!firstInvalid);
    if (firstInvalid) {
      form.current?.querySelector<HTMLElement>(`#${firstInvalid.key}`)?.focus();
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          <Button
            component="a"
            href="./unhabit-today.html"
            className="quiet header-action"
            variant="subtle"
            leftSection={<Icon name="arrow" />}
          >
            Сегодня
          </Button>
        </div>
      </header>

      <main className="main-content form-page" aria-labelledby="create-title">
        <div className="intro">
          <h1 id="create-title">Новая привычка</h1>
          <p>От какой привычки ты хочешь отказаться?</p>
        </div>

        <Paper className="form-card" withBorder>
          <form id="habit-form" className="habit-form" ref={form} onSubmit={submit} noValidate>
            {fields.map((field) => {
              const error = fieldError(field, values[field.key]);
              const descriptionId = `${field.key}-description`;
              const errorId = `${field.key}-error`;
              const props = {
                id: field.key,
                label: field.label,
                description: field.hint,
                descriptionProps: { id: descriptionId },
                placeholder: field.placeholder,
                required: true,
                withAsterisk: false,
                error,
                errorProps: { id: errorId },
                attributes: {
                  input: { "aria-describedby": error ? `${descriptionId} ${errorId}` : descriptionId },
                },
                value: values[field.key],
                classNames: fieldClasses,
                onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                  const value = event.currentTarget.value;
                  setValues((current) => ({ ...current, [field.key]: value }));
                  setValidated(false);
                },
              };

              return field.rows === 0
                ? <TextInput key={field.key} {...props} />
                : <Textarea key={field.key} {...props} rows={field.rows} />;
            })}

            <Button className="form-submit" type="submit">Создать привычку</Button>
            <p className="form-notice" role="status">{validated && "Поля заполнены корректно."}</p>
          </form>
        </Paper>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element.");

createRoot(root).render(
  <StrictMode>
    <MantineProvider theme={theme} forceColorScheme="light">
      <HabitForm />
    </MantineProvider>
  </StrictMode>,
);
