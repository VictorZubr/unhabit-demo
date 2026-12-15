import {
  test,
  expect,
  sleep,
  sugar,
  news,
  updated,
  save,
  create,
  add,
  Screen,
  Habit,
  requiredErrors,
} from "../../fixtures/test";
const limits: Habit = ["а".repeat(49) + "я", "б".repeat(199) + "ю", "в".repeat(299) + "э"];
const over: Habit = [limits[0] + "Ф", limits[1] + "Г", limits[2] + "Д"];
const sizeErrors: Habit = [
  "Максимум 50 символов.",
  "Максимум 200 символов.",
  "Максимум 300 символов.",
];
async function invalid(u: Screen, values: Habit, button: string, index: number, errors: Habit) {
  await u.fill(values);
  await u.click(button);
  await u.values(values);
  await expect(u.fields()[index]).toBeFocused();
  await expect(u.fields()[index]).toHaveAttribute("aria-invalid", "true");
  await u.errors(errors);
}
async function rejected(u: Screen, values: Habit, button: string) {
  await u.fill(values);
  await u.click(button);
  await u.see(/Не удалось сохранить/);
  await u.values(values);
}
async function oneError(u: Screen, button: string, i: number, value: string) {
  const input: Habit = [...updated];
  input[i] = value;
  const errors: Habit = ["", "", ""];
  errors[i] = value === over[i] ? sizeErrors[i] : requiredErrors[i];
  await invalid(u, input, button, i, errors);
}
test("[FORM-01] Все подсказки сразу", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await s.clear();
  await u.click(add);
  await invalid(u, ["   ", "", ""], create, 0, requiredErrors);
  await u.click("Сегодня");
  await u.list([]);
  await s.sent("create", 0);
});
test("[FORM-01] Пробелы в определении и плане", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.click(add);
  for (const i of [0, 1, 2]) await oneError(u, create, i, i ? "   " : "");
  await u.click("Сегодня");
  await u.list([]);
});
test("[FORM-02] Сохранение на трёх пределах", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.start([" " + limits[0] + " ", " " + limits[1] + " ", " " + limits[2] + " "]);
  await u.click(create);
  await u.check(limits);
  const b = await s.second(u);
  await b.edit();
  await b.values(limits);
});
test("[FORM-03] Три превышения при создании", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.click(add);
  await invalid(u, over, create, 0, sizeErrors);
  for (const i of [0, 1, 2]) await oneError(u, create, i, over[i]);
  await u.click("Сегодня");
  await u.page.reload();
  await u.list([]);
});
test("[FORM-04] Исправление трёх ошибок", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.edit();
  await invalid(u, ["", over[1], over[2]], save, 0, [
    requiredErrors[0],
    sizeErrors[1],
    sizeErrors[2],
  ]);
  await u.see("Дай привычке название.");
  const b = await s.second(u);
  await b.check(sleep);
  await u.page.bringToFront();
  await u.fill(limits);
  await u.click(save);
  await expect(u.modal).toBeHidden();
  await u.page.reload();
  await u.check(limits);
});
test("[FORM-04] Обязательность и предел названия", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.edit();
  await oneError(u, save, 0, over[0]);
  for (const i of [0, 1, 2]) {
    await oneError(u, save, i, "");
    await oneError(u, save, i, "   ");
  }
  await u.click("Отмена");
  await u.page.reload();
  await u.check(sleep);
});
test("[FORM-05] Повтор без изменений", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await s.fail(u, "create");
  await u.click(add);
  await rejected(u, sleep, create);
  if (!s.proto) await s.control.count("create", "committed", 0);
  await u.click(create);
  await u.list(["Сон"]);
  await u.page.reload();
  await u.checkAll([sleep]);
});
test("[FORM-05] Повтор с исправлением", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar, news]);
  await s.fail(u, "create");
  await u.click(add);
  await rejected(u, sleep, create);
  await u.fields()[2].fill("Чай");
  await u.click(create);
  await u.list(["Сахар", "Новости", "Сон"]);
  await u.page.reload();
  await u.checkAll([sugar, news, ["Сон", "Открыл ленту", "Чай"]]);
});
test("[FORM-06] Две версии во время отказа", async ({ ui: u, scenario: s }) => {
  const old: Habit = ["Сон", "Экран", "Чай"];
  const next: Habit = ["Отдых", "Лента", "Книга"];
  await s.seed(u, [old]);
  await s.fail(u, "edit");
  await u.edit();
  await rejected(u, next, save);
  const b = await s.second(u);
  await b.check(old);
  await u.page.bringToFront();
  await u.click(save);
  await u.preview("Книга");
  for (const ui of [u, b]) {
    await ui.page.reload();
    await ui.checkAll([next]);
  }
});
test("[FORM-06] Изменение текста перед повтором", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar]);
  await s.fail(u, "edit");
  await u.edit();
  await rejected(u, ["Сахар", "Съел конфету", "Книга"], save);
  await u.fields()[2].fill("Прогулка");
  await u.click(save);
  await u.preview("Прогулка");
  await u.page.reload();
  await u.check(["Сахар", "Съел конфету", "Прогулка"]);
});
test("[FORM-07] Уход из создания", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await s.fail(u, "create");
  await u.click(add);
  await rejected(u, sleep, create);
  await u.click("Сегодня");
  await u.page.reload();
  await u.list([]);
  await u.click(add);
  await u.values(["", "", ""]);
});
test("[FORM-07] Уход из редактирования", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar]);
  await s.fail(u, "edit");
  await u.edit();
  await rejected(u, ["Сахар", "Съел конфету", "Вода"], save);
  await u.click("Закрыть план");
  await u.page.reload();
  await u.preview("Чай");
  await u.edit();
  await u.values(sugar);
});
