import {
  test,
  expect,
  sleep,
  sugar,
  news,
  trio,
  mark,
  save,
  create,
  updated,
  retry,
  Scenario,
  Screen,
} from "../../fixtures/test";
async function returnTo(u: Screen) {
  const cover = await u.page.context().newPage();
  await cover.bringToFront();
  await u.page.bringToFront();
  await cover.close();
}
async function loadFailure(s: Scenario, u: Screen) {
  await s.seed(u, trio);
  await s.fail(u, "list");
  await u.press(mark);
  if (s.proto) {
    await u.command("Обновить список");
    await u.see(/Не удалось обновить/);
  }
  await u.edit(1);
  await u.fields()[2].fill("Прогулка");
  await s.advance(4000);
  if (!s.proto) await returnTo(u);
  await u.values(["Сахар", "Съел конфету", "Прогулка"]);
}
test("[LIST-01] Повтор первой загрузки", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.fail(u, "list");
  await u.page.reload();
  await u.see("Не удалось загрузить привычки.");
  await expect(u.button("Добавить привычку")).toHaveCount(0);
  await u.absent("Пока нет привычек");
  await u.click(retry);
  await u.check(sleep);
});
test("[LIST-02] Ввод во время сбоя", async ({ ui: u, scenario: s }) => {
  await loadFailure(s, u);
  await u.fields()[2].fill("Прогулка утром");
  if (!s.proto) {
    await u.see(/Не удалось обновить/);
    await u.click(retry);
    await expect(u.button(retry)).toHaveCount(0);
  }
  await u.values(["Сахар", "Съел конфету", "Прогулка утром"]);
  await u.click(save);
  if (s.proto) await u.click(retry);
  await u.absent(/Не удалось обновить/);
  await u.checkAll([sleep, ["Сахар", "Съел конфету", "Прогулка утром"], news]);
});
test("[LIST-02] Таймер на старом списке", async ({ ui: u, scenario: s }) => {
  await loadFailure(s, u);
  await u.click("Закрыть план");
  await u.see(/Не удалось обновить/);
  await u.remaining(6);
  await u.check(news, 2);
  await s.fail(u, "list");
  await u.click(retry);
  await u.see(/Не удалось обновить/);
  await u.click(retry);
  await u.absent(/Не удалось обновить/);
  await s.advance(6001);
  await u.recorded();
  await u.checkAll(trio);
});
test("[LIST-03] Обновление без перезагрузки", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [updated]);
  const b = await s.second(u);
  await b.change(["Отдых", "Экран", "Чай"]);
  await s.clear();
  await u.page.bringToFront();
  await u.score("Чай");
  await s.sent("list", 1);
  await u.check(["Отдых", "Экран", "Чай"]);
});
test("[LIST-04] Черновик и соседний план", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [updated]);
  await u.start(sleep);
  const b = await s.second(u);
  await b.change(["Отдых", "Экран", "Чай"]);
  await s.clear();
  await u.page.bringToFront();
  await s.sent("list", 1);
  await u.values(sleep);
  await u.click("Сегодня");
  await u.checkAll([["Отдых", "Экран", "Чай"]]);
});
test("[LIST-05] Удаление из второй сессии", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar, sleep, news]);
  await u.edit(1);
  await u.fields()[0].fill("Ночь");
  const b = await s.second(u);
  await b.remove(1);
  await u.page.bringToFront();
  await u.see(/удалена на другом/);
  await expect(u.modal).toBeHidden();
  await u.checkAll([sugar, news]);
  await u.page.reload();
  await u.checkAll([sugar, news]);
});
test("[HABIT-01] Создание с пустого экрана", async ({ ui: u, scenario: s }) => {
  await s.login(u);
  await u.see("Пока нет привычек");
  await u.create(["Без ленты", "Открыл соцсеть", "Прочту страницу"]);
  for (let i = 0; i < 2; i++) {
    if (i) await u.page.reload();
    await u.list(["Без ленты"]);
    await u.score("Прочту страницу");
    await u.score("Первый результат появится завтра");
    await u.absent(/\d+ из \d+/);
    await expect(u.button("Добавить привычку")).toBeEnabled();
  }
  await u.check(["Без ленты", "Открыл соцсеть", "Прочту страницу"]);
});
test("[HABIT-02] Последнее свободное место", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.create(["Чай", "Ужин", "Вода"]);
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await u.create(["Книга", "Экран", "Сон"]);
  await full(u);
  await u.page.reload();
  await full(u);
});
test("[HABIT-03] Правка точной копии", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sleep, sleep]);
  await u.list(["Сон", "Сон"]);
  await u.change(["Сон", "Открыл ленту", "Чай"], 1);
  const b = await s.second(u);
  await b.checkAll([sleep, ["Сон", "Открыл ленту", "Чай"]]);
});
test("[HABIT-04] Исход гонки в браузерах", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sleep, sugar]);
  const b = await s.second(u);
  await u.start(news);
  await b.start(updated);
  await s.clear();
  await s.control.query("barrier", { operation: "create", participants: 2 });
  await Promise.all([u.click(create), b.click(create)]);
  await s.sent("create", 2);
  await s.control.count("create", "committed", 1);
  await verifyRace(u, b);
});
test("[HABIT-05] Возврат к заполненной форме", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar, news]);
  await u.start(sleep);
  const b = await s.second(u);
  await b.create(["Чай", "Ужин", "Вода"]);
  await u.page.bringToFront();
  await u.values(sleep);
  await u.click(create);
  await u.see(/не больше трёх/);
  await u.list(["Сахар", "Новости", "Чай"]);
  await expect(u.button(create)).toHaveCount(0);
  await u.page.reload();
  await u.list(["Сахар", "Новости", "Чай"]);
});
test("[HABIT-06] Повтор третьей записи", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await lost(s, u, true);
  await s.hold("create");
  await u.click(create);
  await expect(u.button(create)).toBeDisabled();
  await s.control.count("create", "held", 2);
  await s.release("create");
  await u.list(["Сахар", "Новости", "Сон"]);
  await u.absent(/не больше трёх/);
  await u.page.reload();
  await u.checkAll([sugar, news, sleep]);
  await s.sent("create", 2);
});
test(
  "[HABIT-07] Исправление при свободном месте",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await lost(s, u, false);
    await corrected(u);
    const b = await s.second(u);
    await b.checkAll([["Отдых", "Открыл ленту", "Чай"]]);
  },
);
test(
  "[HABIT-07] Исправление на третьем месте",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await lost(s, u, true);
    const before = await s.control.histories(s.email);
    await corrected(u);
    await u.page.reload();
    await u.checkAll([sugar, news, ["Отдых", "Открыл ленту", "Чай"]]);
    expect((await s.control.histories(s.email))[2].id).toBe(before[2].id);
    const events = await s.control.events("create", "sent");
    expect(events).toHaveLength(2);
    expect(events[0].key).toBeTruthy();
    expect(events[1].key).toBe(events[0].key);
  },
);
async function full(u: Screen) {
  await u.list(["Сон", "Чай", "Книга"]);
  await u.see("Добавлено 3 из 3 привычек");
  await expect(u.button("Добавить привычку")).toHaveCount(0);
}
async function verifyRace(u: Screen, b: Screen) {
  const limit = /не больше трёх/;
  await expect
    .poll(
      async () => Number(await u.text(limit).isVisible()) + Number(await b.text(limit).isVisible()),
    )
    .toBe(1);
  const loser = (await u.text(limit).isVisible()) ? u : b;
  const third = loser === u ? updated : news;
  await expect(loser.button(create)).toHaveCount(0);
  for (const ui of [u, b]) await ui.checkAll([sleep, sugar, third]);
  await loser.remove(2);
  await loser.click("Добавить привычку");
  await loser.values(["", "", ""]);
}
async function lost(s: Scenario, u: Screen, full: boolean) {
  await s.seed(u, full ? [sugar, news] : []);
  await u.start(sleep);
  await s.clear();
  await s.hold("create");
  await u.click(create);
  await s.control.count("create", "committed", 1);
  await s.control.count("create", "held", 1);
  await expect(u.button(create)).toBeDisabled();
  await s.sent("create", 1);
  await s.control.query("dropHeld", { operation: "create" });
  await expect(u.button(create)).toBeEnabled();
  await u.values(sleep);
}
async function corrected(u: Screen) {
  await u.fill(["Отдых", "Открыл ленту", "Чай"]);
  await u.click(create);
  await expect(u.button(create)).toHaveCount(0);
  await u.absent(/не больше трёх/);
}
