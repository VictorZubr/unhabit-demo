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
  Habit,
  requiredErrors,
} from "../fixtures/test";
import { setTimeout as delay } from "node:timers/promises";

const demo = /^Демо/;
async function ordinary(s: Scenario, u: Screen) {
  await expect(u.email).toBeEditable();
  await noPanel(u);
  await u.page.reload();
  await expect(u.email).toBeEditable();
  await noPanel(u);
  await s.login(u);
  await u.see("Пока нет привычек");
  await noPanel(u);
  const data: [string, string, string] = ["Сон", "Экран", "Книга"];
  await u.create(data);
  await u.page.reload();
  await u.check(data);
  await noPanel(u);
}
async function noPanel(u: Screen) {
  await expect(u.button(/демо|панел[ьи] тест|демонстрац/i)).toHaveCount(0);
  await expect(u.page.getByRole("dialog", { name: /демо/i })).toHaveCount(0);
  await expect(u.page.getByLabel("История примера")).toHaveCount(0);
}
function dateLabel(date: Date) {
  return new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", timeZone: "UTC" }).format(
    date,
  );
}
async function local(u: Screen) {
  return new Date(await u.page.evaluate(() => Date.now() - new Date().getTimezoneOffset() * 60000));
}
const iso = (date: Date) => date.toISOString().slice(0, 10);
async function clock(u: Screen) {
  const label = await u.modal.getByRole("heading", { name: /Время/ }).innerText();
  const [, day, month, h, m, s] = label.match(/(\d\d)\.(\d\d).*?(\d\d):(\d\d):(\d\d)/)!;
  return Date.UTC((await local(u)).getUTCFullYear(), +month - 1, +day, +h, +m, +s);
}
async function midnight(u: Screen, allow: boolean) {
  await u.sample(/^День 9/);
  await u.panel();
  await u.page.getByRole("checkbox", { name: /Разрешить отмену/ }).setChecked(allow);
  await u.click("Остановить в 23:59:57");
  await u.press(mark);
  return dateLabel(new Date(+(await local(u)) + 86400000));
}
async function morning(u: Screen, date: string, score: string) {
  for (let i = 0; i < 2; i++) {
    if (i) await u.page.reload();
    await u.see(date);
    await expect(u.rows).toHaveCount(1);
    await u.score(score);
    await u.ready();
  }
}
async function paused(s: Scenario, u: Screen) {
  await u.panel();
  const shown = await clock(u);
  await u.click("Закрыть панель");
  if (s.proto) return shown;
  const { domainTime } = await s.control.query("demoData");
  expect(domainTime).toBeDefined();
  return domainTime!;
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
async function moving(u: Screen, reset = false) {
  await u.panel();
  const before = await clock(u);
  const started = performance.now();
  await delay(2100);
  const after = await clock(u);
  expect(after).toBeGreaterThan(before);
  expect(Math.abs(after - before - (performance.now() - started))).toBeLessThan(1200);
  if (reset) expect(Math.abs(after - +(await local(u)))).toBeLessThan(1500);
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
    const baseline = await unaffected(s, u);
    await b.command("Пауза");
    await expect(b.button(demo)).toContainText("Пауза");
    const frozen = await b.button(demo).innerText();
    await unaffected(s, u, baseline);
    expect(await b.button(demo).innerText()).toBe(frozen);
    await b.command("Следующий день");
    await unaffected(s, u, baseline);
    await b.see(dateLabel(new Date(+(await local(b)) + 86400000)));
    await b.sample(/^День 31/);
    await b.score("29 из 30");
    await unaffected(s, u, baseline);
    await reset(b, true);
    await expect(b.email).toBeVisible();
    await unaffected(s, u, baseline);
  },
);
async function unaffected(
  s: Scenario,
  u: Screen,
  baseline?: { session: string; owner: string; records: unknown },
) {
  const first = await ordinaryRead(s, u);
  const start = performance.now();
  await delay(1200);
  const next = await ordinaryRead(s, u);
  expect(next.state).toEqual(baseline ?? first.state);
  expect(first.state).toEqual(next.state);
  expect(Math.abs(next.at - first.at - (performance.now() - start))).toBeLessThan(750);
  return next.state;
}
async function ordinaryRead(s: Scenario, u: Screen) {
  await s.clear();
  await u.page.reload();
  await u.score("8 из 9");
  await u.check(["Сахар", "Ужин", "Чай"]);
  const event = await s.control.completion("list", u.client);
  const today = await local(u);
  expect(event.localDate).toBe(iso(today));
  expect(event.session).toBeTruthy();
  expect(event.owner).toBeTruthy();
  expect(Math.abs(event.domainTime! - Date.now())).toBeLessThan(1500);
  const records = await s.control.histories(s.email);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    owner: event.owner,
    start: iso(new Date(+today - 9 * 86400000)),
    dates: [iso(new Date(+today - 86400000))],
  });
  return {
    at: event.domainTime!,
    state: { session: event.session!, owner: event.owner!, records },
  };
}
test("[DEMO-05] Два тестовых пользователя", async ({ ui: u, scenario: s }) => {
  const occupied = "user1@example.com";
  await s.login(u, occupied);
  await u.exit();
  await u.sample(/^День 9/);
  const data: Habit = ["Сон", "Экран", "Книга"];
  await u.change(data);
  await u.click(settings);
  const old = (await u.text(/^[^ ]+@[^ ]+$/).innerText()).trim();
  await u.command("Новый пользователь");
  const email = await u.email.inputValue();
  expect(email).toMatch(/.+@.+/);
  expect([old, occupied]).not.toContain(email);
  await s.login(u, email);
  await u.see("Пока нет привычек");
  await u.list([]);
  await u.button(add).click({ trial: true });
  await u.exit();
  await s.login(u, old);
  await u.score("8 из 8");
  await u.checkAll([data]);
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
    await u.score([tomorrow, "8 из 8", "8 из 9", "29 из 30", "30 из 30", "26 из 30"][index]);
    await u.see(dateLabel(await local(u)));
    await u.ready();
    await u.page.reload();
    await expect(u.rows).toHaveCount(1);
    await u.see(dateLabel(await local(u)));
    await u.score([tomorrow, "8 из 8", "8 из 9", "29 из 30", "30 из 30", "26 из 30"][index]);
    await u.ready();
    if (!s.proto) await sampleDates(s, u, index);
  }
});
async function sampleDates(s: Scenario, u: Screen, index: number) {
  await u.click(settings);
  const email = await u.text(/^[^ ]+@[^ ]+$/).innerText();
  const [record] = await s.control.histories(email);
  expect(record.start).toBe(
    iso(new Date(+(await local(u)) - [0, 8, 9, 30, 31, 37][index] * 86400000)),
  );
  const days = record.dates.map(
    (date) => 1 + (Date.parse(date) - Date.parse(record.start)) / 86400000,
  );
  expect(days).toEqual([[], [], [9], [1], [1], [1, 8, 12, 21, 33]][index]);
  await u.click("Сегодня");
}
test("[DEMO-07] Три разных истории", async ({ ui: u }) => {
  await u.sample(/^День 9/, true);
  await u.score("8 из 8");
  await u.score("10 из 12", 1);
  await u.score(tomorrow, 2);
  await u.page.reload();
  await expect(u.rows).toHaveCount(3);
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
  if (s.proto) {
    await u.page.clock.install({ time: Date.now() - 60000 });
    await u.page.clock.pauseAt(Math.floor(Date.now() / 1000) * 1000);
  }
  await u.command("Пауза");
  if (s.proto) await u.page.clock.resume();
  const origin = await paused(s, u);
  const label = await u.button(demo).innerText();
  await u.press(mark);
  await delay(11000);
  await u.remaining(10);
  expect(await u.button(demo).innerText()).toBe(label);
  expect(await paused(s, u)).toBe(origin);
  await u.command("+10 секунд");
  expect(await paused(s, u)).toBe(origin + 10000);
  await expect(u.action("Отменить")).toBeEnabled();
  await s.sent("episode", 0);
  await u.command("+1 секунда");
  expect(await paused(s, u)).toBe(origin + 11000);
  await u.recorded();
  await s.sent("episode", 1);
  await u.page.reload();
  await u.recorded();
});
test("[DEMO-09] Полночь с отменой", async ({ ui: u, scenario: s }) => {
  const date = await midnight(u, true);
  await u.command("+4 секунды");
  await expect(u.button(demo)).toContainText("00:00:01");
  await u.see(date);
  await u.score("9 из 9");
  await u.status("за вчера");
  await u.remaining(6);
  await s.sent("episode", 0);
  await u.press("Отменить");
  await morning(u, date, "9 из 9");
});
test("[DEMO-10] Полночь без отмены", async ({ ui: u, scenario: s }) => {
  const date = await midnight(u, false);
  const finish = await s.observeSave(u);
  await u.command("+4 секунды");
  await expect(u.button(demo)).toContainText("00:00:01");
  await expect(u.action("Отменить")).toHaveCount(0);
  await s.sent("episode", 1);
  await finish();
  await morning(u, date, "8 из 9");
});
test("[DEMO-10] Момент смены дня", async ({ ui: u, scenario: s }) => {
  const date = await midnight(u, false);
  const finish = await s.observeSave(u);
  await u.command("+1 секунда");
  await u.command("+1 секунда");
  await expect(u.button(demo)).toContainText("23:59:59");
  await expect(u.action("Отменить")).toBeEnabled();
  await s.sent("episode", 0);
  await u.command("+1 секунда");
  await expect(u.button(demo)).toContainText("00:00:00");
  await s.sent("episode", 1);
  await expect(u.action("Отменить")).toHaveCount(0);
  await finish();
  await morning(u, date, "8 из 9");
});
test("[DEMO-11] Утро и возобновление", async ({ ui: u }) => {
  await u.sample(/^День 31/);
  await u.command("Пауза");
  await u.score("29 из 30");
  const next = new Date(+(await local(u)) + 86400000);
  await u.command("Следующий день");
  await u.see(dateLabel(next));
  await expect(u.button(demo)).toContainText("09:00:00");
  await u.score("30 из 30");
  await u.command("Продолжить");
  await moving(u);
  await u.page.reload();
  await u.score("30 из 30");
});
test("[DEMO-12] Два исхода сброса", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 10/);
  await u.score("8 из 9");
  await u.command("Пауза");
  const label = await u.button(demo).innerText();
  const before = s.proto ? undefined : await demoState(s);
  if (before) {
    expect(before.accounts.length).toBeGreaterThan(0);
    expect(before.habits).toHaveLength(1);
    expect(before.sessions.length).toBeGreaterThan(0);
    expect(before.episodes).toHaveLength(1);
    expect(before.episodes[0].habit).toBe(before.habits[0].id);
    expect(before.settings.length).toBeGreaterThan(0);
  }
  await reset(u, false);
  await delay(1200);
  if (!s.proto) expect(await demoState(s)).toEqual(before);
  await u.score("8 из 9");
  expect(await u.button(demo).innerText()).toBe(label);
  await reset(u, true);
  await expect(u.email).toBeVisible();
  await moving(u, true);
  if (!s.proto)
    expect(await demoState(s)).toEqual({
      accounts: [],
      habits: [],
      episodes: [],
      settings: [],
      sessions: [],
    });
});
async function demoState(s: Scenario) {
  const { accounts, habits, episodes, settings, sessions } = await s.control.query("demoData");
  return { accounts, habits, episodes, settings, sessions };
}
test("[DEMO-13] Пустая форма перед отказом", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.failure("Создание привычки");
  await u.click(add);
  await u.click(create);
  await u.errors(requiredErrors);
  const data: Habit = ["Сон", "Экран", "Книга"];
  await u.fill(data);
  await u.click(create);
  await u.see(/Не удалось сохранить/);
  await u.values(data);
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual([]);
  await u.click(create);
  await u.list(["Сон"]);
  await u.page.reload();
  await u.checkAll([data]);
  await cleared(u);
});
test("[DEMO-14] Чужая операция перед отказом", async ({ ui: u, scenario: s }) => {
  await u.sample(/^День 9/, true);
  const old = s.proto ? undefined : (await s.control.query("demoData")).habits[1];
  await u.failure("Редактирование привычки");
  await u.now();
  await u.recorded();
  await u.edit(1);
  await u.fields()[2].fill("Чай");
  await u.click(save);
  await u.see(/Не удалось сохранить/);
  if (!s.proto) {
    expect(old).toBeDefined();
    expect((await s.control.query("demoData")).habits[1]).toEqual(old);
  }
  await u.click(save);
  await u.preview("Чай", 1);
  await u.page.reload();
  await u.recorded();
  await u.preview("Чай", 1);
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
  await s.hold("list");
  await u.click(retry);
  if (!s.proto) {
    await s.waitHeld("list");
    const answer = await s.control.delivered(await s.control.release("list"));
    expect(answer).toMatchObject({ client: u.client, outcome: "ok" });
  }
  await u.absent(/Не удалось обновить/);
  await s.sent("list", 1);
  expect(await u.rows.allInnerTexts()).toEqual(before);
});
test("[DEMO-17] Две досрочные отправки", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  const today = iso(await local(u));
  await u.failure("Сохранение эпизода");
  await u.now();
  await u.see(/Не удалось записать/);
  await u.ready();
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toEqual([]);
  await u.now();
  await u.see(/Эпизод записан.*Сон/);
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await expect(u.action(mark)).toHaveCount(0);
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toEqual([today]);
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
  await s.sent("remove", 1);
  await u.confirm();
  await s.sent("remove", 2);
  await u.see("Пока нет привычек");
  await u.page.reload();
  await u.see("Пока нет привычек");
});
test("[DEMO-19] Два выхода", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.click(settings);
  await s.clear();
  await u.failure("Выход из аккаунта");
  await u.click(logout);
  await u.see(/Не удалось выйти/);
  await u.see(s.email);
  await u.page.reload();
  await u.check(sleep);
  if (!s.proto) await s.control.completion("list", u.client);
  await s.retryLogout(u);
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
  for (let i = 0; i < 2; i++) {
    if (i) await u.page.reload();
    await u.see("Пока нет привычек");
    await u.list([]);
    await u.absent(/Книга|Открыл ленту|^Сон$/);
    await expect(u.button(add)).toBeEnabled();
  }
});
