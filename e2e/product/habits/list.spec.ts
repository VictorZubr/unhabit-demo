import { verifyBarrier, type RecordView } from "../../fixtures/protocol";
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
  Habit,
  readable,
} from "../../fixtures/test";
const changed: Habit = ["Новости", "Открыл канал", "Парк"];
async function readAgain(s: Scenario, u: Screen, success = true, editing = false) {
  if (s.proto) {
    await u.click(retry);
    return;
  }
  const before = (await s.control.events("list", "sent")).length;
  await s.hold("list");
  await u.click(retry);
  const held = await s.waitHeld("list");
  expect(held.client).toBe(u.client);
  await u.see(/Не удалось обновить/);
  if (editing) await u.values(["Сахар", "Съел конфету", "Прогулка утром"]);
  const result = await s.control.delivered(await s.control.release("list"));
  expect(result.outcome).toBe(success ? "ok" : "error");
  await s.sent("list", before + 1);
  if (success) {
    await u.absent(/Не удалось обновить/);
    await expect(u.page.locator(".preview, [data-testid=preview]").nth(2)).toHaveText("Парк");
  }
}
async function loadFailure(s: Scenario, u: Screen) {
  await s.seed(u, trio);
  const b = s.proto ? undefined : await s.second(u);
  await s.clear();
  if (s.proto) await s.fail(u, "list");
  const original = s.proto ? undefined : (await s.control.histories(s.email))[0];
  await u.press(mark);
  if (s.proto) {
    await u.command("Обновить список");
    await u.see(/Не удалось обновить/);
  }
  await u.edit(1);
  await u.fields()[2].fill("Прогулка");
  await s.advance(4000);
  if (b) {
    const show = await s.away(u);
    await b.change(changed, 2);
    await s.fail(u, "list");
    await show(false, "error");
    await readable(u.text(/Не удалось обновить/));
  }
  await u.values(["Сахар", "Съел конфету", "Прогулка"]);
  return original;
}
async function watchFirstLoad(u: Screen) {
  const observer = await u.page.evaluateHandle(() => {
    let exposed = false;
    const watch = new MutationObserver(() => {
      if (/Пока нет привычек|Добавить привычку/.test(document.body.innerText)) exposed = true;
    });
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    return () => {
      watch.disconnect();
      return exposed;
    };
  });
  return async () => {
    expect(await observer.evaluate((stop) => stop())).toBe(false);
    await observer.dispose();
  };
}
test("[LIST-01] Повтор первой загрузки", async ({ ui: u, scenario: s }) => {
  if (s.proto) {
    await s.seed(u);
    await s.fail(u, "list");
    await u.page.reload();
  } else {
    const other = await s.fresh();
    await s.seed(other);
    await s.advance(60000);
    await s.clear();
    await s.fail(u, "list");
    await s.hold("list");
    await u.request(s.email);
    const code = await s.code(u);
    const finish = await watchFirstLoad(u);
    await u.enter(code);
    const held = await s.waitHeld("list");
    expect(held.client).toBe(u.client);
    await expect(u.button("Добавить привычку")).toHaveCount(0);
    await u.absent("Пока нет привычек");
    await u.list([]);
    const answer = await s.control.delivered(await s.control.release("list"));
    expect(answer.outcome).toBe("error");
    await u.see("Не удалось загрузить привычки.");
    await finish();
    await s.clear();
  }
  await u.see("Не удалось загрузить привычки.");
  await expect(u.button("Добавить привычку")).toHaveCount(0);
  await u.absent("Пока нет привычек");
  await u.click(retry);
  if (!s.proto) expect((await s.control.completion("list", u.client)).habits).toEqual(["Сон"]);
  await u.list(["Сон"]);
  await u.check(sleep);
});
test("[LIST-02] Ввод во время сбоя", async ({ ui: u, scenario: s }) => {
  await loadFailure(s, u);
  await u.fields()[2].fill("Прогулка утром");
  if (!s.proto) {
    await u.see(/Не удалось обновить/);
    await readAgain(s, u, true, true);
    await expect(u.button(retry)).toHaveCount(0);
  }
  await u.values(["Сахар", "Съел конфету", "Прогулка утром"]);
  await u.click(save);
  await expect(u.modal).toBeHidden();
  if (s.proto) await u.click(retry);
  await u.absent(/Не удалось обновить/);
  await u.checkAll([sleep, ["Сахар", "Съел конфету", "Прогулка утром"], s.proto ? news : changed]);
});
test("[LIST-02] Таймер на старом списке", async ({ ui: u, scenario: s }) => {
  const original = await loadFailure(s, u);
  await u.click("Закрыть план");
  await u.see(/Не удалось обновить/);
  await u.remaining(6);
  await u.check(news, 2);
  await s.fail(u, "list");
  await readAgain(s, u, false);
  await u.see(/Не удалось обновить/);
  await readAgain(s, u);
  await u.absent(/Не удалось обновить/);
  await s.deadline(u, 6000, 0, original, "2026-01-01");
  await u.checkAll([sleep, sugar, s.proto ? news : changed]);
});
test("[LIST-03] Обновление без перезагрузки", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [updated]);
  const show = await s.away(u);
  const b = await s.second(u);
  await b.change(["Отдых", "Экран", "Чай"]);
  await s.clear();
  await show();
  await u.preview("Чай");
  await s.sent("list", 1);
  await u.check(["Отдых", "Экран", "Чай"]);
});
test("[LIST-04] Черновик и соседний план", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [updated]);
  await u.start(sleep);
  const show = await s.away(u);
  const b = await s.second(u);
  await b.change(["Отдых", "Экран", "Чай"]);
  await s.clear();
  await show();
  await s.sent("list", 1);
  await u.values(sleep);
  await u.click("Сегодня");
  await u.checkAll([["Отдых", "Экран", "Чай"]]);
});
test("[LIST-05] Удаление из второй сессии", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar, sleep, news]);
  await u.edit(1);
  await u.fields()[0].fill("Ночь");
  const show = await s.away(u);
  const b = await s.second(u);
  await b.remove(1);
  await b.list(["Сахар", "Новости"]);
  await show();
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
    await u.preview("Прочту страницу");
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
  const before = await s.control.histories(s.email);
  expect(before).toHaveLength(2);
  await u.start(water);
  await b.start(book);
  await s.clear();
  await s.control.query("barrier", { operation: "create", participants: 2 });
  await Promise.all([u.click(create), b.click(create)]);
  await s.sent("create", 2);
  await s.control.count("create", "committed", 1);
  await verifyRace(s, u, b, before);
});
test("[HABIT-05] Возврат к заполненной форме", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sugar, news]);
  await u.start(sleep);
  const show = await s.away(u);
  const b = await s.second(u);
  await b.create(["Чай", "Ужин", "Вода"]);
  await show();
  await u.values(sleep);
  await u.click(create);
  await u.see(/не больше трёх/);
  await u.list(["Сахар", "Новости", "Чай"]);
  await closed(u);
  await u.page.reload();
  await u.list(["Сахар", "Новости", "Чай"]);
  await u.remove(2);
  await u.click("Добавить привычку");
  await u.values(["", "", ""]);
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
    const first = await lost(s, u, false);
    await corrected(s, u, first);
    const b = await s.second(u);
    await b.checkAll([["Отдых", "Открыл ленту", "Чай"]]);
  },
);
test(
  "[HABIT-07] Исправление на третьем месте",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    const first = await lost(s, u, true);
    const before = await s.control.histories(s.email);
    await corrected(s, u, first);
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
const water: Habit = ["Вода", "Экран", "Вода"];
const book: Habit = ["Книга", "Канал", "Книга"];
async function verifyRace(s: Scenario, u: Screen, b: Screen, before: RecordView[]) {
  const success = await s.control.events("create", "committed");
  const winner = success[0];
  const loser = winner.client === u.client ? b : u;
  const third = loser === u ? book : water;
  const limit = /не больше трёх/;
  await loser.see(limit);
  await (loser === u ? b : u).absent(limit);
  const data = await s.control.query("observe", { email: s.email, settled: true });
  verifyBarrier(
    data.events.filter((e) => e.operation === "create"),
    [u.client, b.client],
    winner,
  );
  expect(data.habits).toHaveLength(3);
  expect(data.habits.slice(0, 2)).toEqual(before);
  expect(data.habits.every((h) => h.owner === before[0].owner)).toBe(true);
  const record = data.habits[2];
  expect(record.id).toBe(winner.habit);
  expect(record.owner).toBe(winner.owner);
  expect([record.name, record.definition, record.plan]).toEqual(third);
  await closed(loser);
  for (const ui of [u, b]) {
    await ui.checkAll([sleep, sugar, third]);
    await ui.page.reload();
    await ui.checkAll([sleep, sugar, third]);
  }
  await loser.remove(2);
  await loser.click("Добавить привычку");
  await loser.values(["", "", ""]);
}
async function closed(u: Screen) {
  await expect(u.button(create)).toHaveCount(0);
  for (const input of u.fields()) await expect(input).toHaveCount(0);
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
  const records = await s.control.histories(s.email);
  const first = records.at(-1)!;
  expect(records).toHaveLength(full ? 3 : 1);
  expect([first.name, first.definition, first.plan]).toEqual(sleep);
  expect(first.start).toBe("2026-01-01");
  const held = await s.control.held("create");
  expect(held.habit).toBe(first.id);
  expect(held.key).toBeTruthy();
  await s.control.release("create", true);
  await expect(u.button(create)).toBeEnabled();
  await u.values(sleep);
  return first;
}
async function corrected(
  s: Scenario,
  u: Screen,
  first: import("../../fixtures/protocol").RecordView,
) {
  await u.fill(["Отдых", "Открыл ленту", "Чай"]);
  await u.click(create);
  await expect(u.button(create)).toHaveCount(0);
  await u.absent(/не больше трёх/);
  const after = (await s.control.histories(s.email)).at(-1);
  expect(after).toEqual({ ...first, name: "Отдых", plan: "Чай" });
  const sent = await s.control.events("create", "sent");
  expect(sent).toHaveLength(2);
  expect(sent[1].key).toBe(sent[0].key);
}
