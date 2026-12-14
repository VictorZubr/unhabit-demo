import {
  test,
  expect,
  Screen,
  Scenario,
  mark,
  sleep,
  save,
  create,
  add,
  logout,
  removeAccount,
  settings,
  retry,
  tomorrow,
} from "../fixtures/test";
import { setTimeout as delay } from "node:timers/promises";

const demo = /^Демо/;
async function ordinary(s: Scenario, u: Screen) {
  await expect(u.button(demo)).toHaveCount(0);
  await expect(u.modal).toHaveCount(0);
  await s.login(u);
  await expect(u.button(demo)).toHaveCount(0);
  await expect(u.modal).toHaveCount(0);
  const data: [string, string, string] = ["Сон", "Экран", "Книга"];
  await u.create(data);
  await u.page.reload();
  await u.check(data);
  await expect(u.button(demo)).toHaveCount(0);
}
async function midnight(u: Screen, allow: boolean) {
  await u.sample(/^День 9/);
  await u.panel();
  await u.page.getByRole("checkbox", { name: /Разрешить отмену/ }).setChecked(allow);
  await u.click("Остановить в 23:59:57");
  await u.press(mark);
}
async function removeUser(u: Screen) {
  await u.click(removeAccount);
  await u.confirm();
}
async function reset(u: Screen, confirm: boolean) {
  await u.panel();
  await u.click("Сбросить демоданные");
  if (confirm) {
    await u.click("Сбросить");
  } else {
    await u.modal.getByRole("button", { name: "Отмена" }).click();
    await u.click("Закрыть панель");
  }
}
async function moving(u: Screen) {
  await u.panel();
  const label = u.modal.getByRole("heading", { name: /Время/ });
  const before = await label.innerText();
  await expect(label).not.toHaveText(before);
  await u.click("Закрыть панель");
}
async function cleared(u: Screen) {
  await u.panel();
  await expect(u.page.getByLabel("Ошибка следующей операции")).toHaveValue("");
  await u.click("Закрыть панель");
}
test("[DEMO-01] Два экрана и Esc", async ({ ui: u, scenario: s }) => {
  await u.panel();
  await expect(u.modal).toBeVisible();
  await u.page.keyboard.press("Escape");
  await expect(u.modal).toBeHidden();
  await expect(u.email).toBeVisible();
  await s.login(u);
  await u.panel();
  await expect(u.modal).toBeVisible();
});
test(
  "[DEMO-02] Обычное создание без панели",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await ordinary(s, u);
  },
);
test(
  "[DEMO-03] Рабочий интерфейс и создание",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await ordinary(s, u);
  },
);
test(
  "[DEMO-04] Контрольный обычный аккаунт",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await s.control.query("prepareOrdinary", {
      email: s.email,
      habit: ["Сахар", "Ужин", "Чай"],
      age: 9,
      episodes: [9],
    });
    await s.login(u);
    const b = await s.fresh();
    await b.sample(/^День 9/);
    await b.command("Пауза");
    await b.command("Следующий день");
    await unaffected(s, u);
    await b.sample(/^День 31/);
    await unaffected(s, u);
    await reset(b, true);
    await unaffected(s, u);
  },
);
async function unaffected(s: Scenario, u: Screen) {
  await u.page.reload();
  await u.score("8 из 9");
  await u.check(["Сахар", "Ужин", "Чай"]);
  const events = await s.control.events("list", "delivered");
  expect(Math.abs(events.at(-1)!.at - Date.now())).toBeLessThan(5000);
}
test("[DEMO-05] Два тестовых пользователя", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 9/);
  await u.click(settings);
  const old = (await u.text(/^[^ ]+@[^ ]+$/).innerText()).trim();
  await u.command("Новый пользователь");
  const email = await u.email.inputValue();
  expect(email).toMatch(/.+@.+/);
  expect(email).not.toBe(old);
  await s.login(u, email);
  await u.see("Пока нет привычек");
  await u.exit();
  await s.login(u, old);
  await u.score("8 из 8");
  await u.score("Отложу телефон");
});
test("[DEMO-06] Шесть историй подряд", async ({ ui: u, scenario: s }) => {
  for (const [index, pattern] of [
    /Первый день/,
    /^День 9/,
    /^День 10/,
    /^День 31/,
    /^День 32/,
    /^День 38/,
  ].entries()) {
    await u.sample(pattern);
    await u.page.reload();
    await expect(u.rows).toHaveCount(1);
    await u.score([tomorrow, "8 из 8", "8 из 9", "29 из 30", "30 из 30", "26 из 30"][index]);
    if (!s.proto) await sampleDates(s, u, index);
  }
});
async function sampleDates(s: Scenario, u: Screen, index: number) {
  await u.click(settings);
  const email = await u.text(/^[^ ]+@[^ ]+$/).innerText();
  const [record] = await s.control.histories(email);
  const days = record.dates.map(
    (date) => 1 + (Date.parse(date) - Date.parse(record.start)) / 86400000,
  );
  expect(days).toEqual([[], [], [9], [1], [1], [1, 8, 12, 21, 33]][index]);
  await u.click("Сегодня");
}
test("[DEMO-07] Три разных истории", async ({ ui: u }) => {
  await u.sample(/^День 9/, true);
  await u.page.reload();
  await u.score("8 из 8");
  await u.score("10 из 12", 1);
  await u.score(tomorrow, 2);
  await expect(u.button(add)).toHaveCount(0);
  const plans = new Set<string>();
  for (const i of [0, 1, 2]) {
    await u.edit(i);
    const plan = await u.fields()[2].inputValue();
    expect(plan.trim()).not.toBe("");
    plans.add(plan);
    await u.click("Отмена");
    await expect(u.modal.getByText(plan, { exact: true })).toBeVisible();
    await u.click("Понятно");
  }
  expect(plans.size).toBe(3);
});
test("[DEMO-08] Пауза и два шага", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 9/);
  await u.command("Пауза");
  const label = await u.button(demo).innerText();
  await u.press(mark);
  await delay(11000);
  await u.remaining(10);
  expect(await u.button(demo).innerText()).toBe(label);
  await u.command("+10 секунд");
  await expect(u.action("Отменить")).toBeEnabled();
  await s.sent("episode", 0);
  await u.command("+1 секунда");
  await u.recorded();
  await s.sent("episode", 1);
  await u.page.reload();
  await u.recorded();
});
test("[DEMO-09] Полночь с отменой", async ({ ui: u, scenario: s }) => {
  await midnight(u, true);
  await u.command("+4 секунды");
  await expect(u.button(demo)).toContainText("00:00:01");
  await u.score("9 из 9");
  await u.score("за вчера");
  await u.remaining(6);
  await s.sent("episode", 0);
  await u.press("Отменить");
  await u.page.reload();
  await u.score("9 из 9");
});
test("[DEMO-10] Полночь без отмены", async ({ ui: u, scenario: s }) => {
  await midnight(u, false);
  await s.hold("episode");
  await u.command("+4 секунды");
  await expect(u.button(demo)).toContainText("00:00:01");
  await expect(u.action("Отменить")).toHaveCount(0);
  await s.sent("episode", 1);
  await s.release("episode");
  await u.score("8 из 9");
  await u.ready();
  await u.page.reload();
  await u.score("8 из 9");
});
test("[DEMO-10] Момент смены дня", async ({ ui: u, scenario: s }) => {
  await midnight(u, false);
  await u.command("+1 секунда");
  await u.command("+1 секунда");
  await expect(u.button(demo)).toContainText("23:59:59");
  await expect(u.action("Отменить")).toBeEnabled();
  await s.sent("episode", 0);
  await u.command("+1 секунда");
  await expect(u.button(demo)).toContainText("00:00:00");
  await s.sent("episode", 1);
  await expect(u.action("Отменить")).toHaveCount(0);
  await u.score("8 из 9");
});
test("[DEMO-11] Утро и возобновление", async ({ ui: u }) => {
  await u.sample(/^День 31/);
  await u.command("Пауза");
  await u.score("29 из 30");
  await u.command("Следующий день");
  await expect(u.button(demo)).toContainText("09:00:00");
  await u.score("30 из 30");
  await u.command("Продолжить");
  await moving(u);
  await u.page.reload();
  await u.score("30 из 30");
});
test("[DEMO-12] Два исхода сброса", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 9/);
  await u.command("Пауза");
  const label = await u.button(demo).innerText();
  await reset(u, false);
  await u.score("8 из 8");
  expect(await u.button(demo).innerText()).toBe(label);
  await reset(u, true);
  await expect(u.email).toBeVisible();
  await moving(u);
  if (!s.proto) expect((await s.control.query("demoData")).habits).toEqual([]);
});
test("[DEMO-13] Пустая форма перед отказом", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.failure("Создание привычки");
  await u.click(add);
  await u.click(create);
  await u.see("Дай привычке название.");
  await u.see("Опиши, какое действие будешь отмечать.");
  await u.see("Запиши, что сделаешь вместо привычного действия.");
  await u.fill(sleep);
  await u.click(create);
  await u.see(/Не удалось сохранить/);
  await u.values(sleep);
  await u.click(create);
  await u.list(["Сон"]);
  await u.page.reload();
  await u.checkAll([sleep]);
  await cleared(u);
});
test("[DEMO-14] Чужая операция перед отказом", async ({ ui: u }) => {
  await u.sample(/^День 9/, true);
  await u.failure("Редактирование привычки");
  await u.now();
  await u.recorded();
  await u.edit(1);
  await u.fields()[2].fill("Чай");
  await u.click(save);
  await u.see(/Не удалось сохранить/);
  await u.click(save);
  await u.score("Чай", 1);
  await u.page.reload();
  await u.recorded();
  await u.score("Чай", 1);
  await cleared(u);
});
test("[DEMO-15] Одно письмо после отказа", async ({ ui: u, scenario: s }) => {
  await u.failure("Отправка кода");
  await u.request(s.email);
  await u.see(/Не удалось отправить/);
  await expect(u.email).toHaveValue(s.email);
  await s.letters(u, 0);
  await s.login(u);
  await s.letters(u, 1);
});
test("[DEMO-16] Повтор чтения из предупреждения", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 9/, true);
  const before = await u.rows.allInnerTexts();
  await u.failure("Загрузка привычек");
  await u.command("Обновить список");
  await u.see(/Не удалось обновить/);
  expect(await u.rows.allInnerTexts()).toEqual(before);
  await s.clear();
  await u.click(retry);
  await u.absent(/Не удалось обновить/);
  await s.sent("list", 1);
  expect(await u.rows.allInnerTexts()).toEqual(before);
});
test("[DEMO-17] Две досрочные отправки", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.failure("Сохранение эпизода");
  await u.now();
  await u.see(/Не удалось записать/);
  await u.ready();
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toEqual([]);
  await u.now();
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await expect(u.action(mark)).toHaveCount(0);
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toHaveLength(1);
});
test("[DEMO-18] Два подтверждения привычки", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.failure("Удаление привычки");
  await u.remove();
  await u.see(/Не удалось удалить/);
  await u.page.reload();
  await u.check(sleep);
  await u.press("Удалить привычку");
  await expect(u.modal).toBeVisible();
  await u.confirm();
  await u.see("Пока нет привычек");
  await u.page.reload();
  await u.see("Пока нет привычек");
});
test("[DEMO-19] Два выхода", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.click(settings);
  await u.failure("Выход из аккаунта");
  await u.click(logout);
  await u.see(/Не удалось выйти/);
  await u.see(s.email);
  await u.page.reload();
  await u.check(sleep);
  await u.exit();
  await u.page.reload();
  await expect(u.email).toBeVisible();
});
test("[DEMO-20] Два подтверждения аккаунта", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.click(settings);
  await u.failure("Удаление аккаунта");
  await removeUser(u);
  await u.see(/Не удалось удалить аккаунт/);
  await u.click("Сегодня");
  await u.check(sleep);
  await u.click(settings);
  await removeUser(u);
  await u.see("Аккаунт удалён");
  await expect(u.email).toBeVisible();
  await s.login(u);
  await u.see("Пока нет привычек");
});
