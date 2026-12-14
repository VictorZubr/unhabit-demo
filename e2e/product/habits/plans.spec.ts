import {
  test,
  expect,
  sleep,
  news,
  updated,
  save,
  trio,
  mark,
  send,
  tomorrow,
  day,
  Screen,
  Scenario,
  Habit,
  visibleLines,
} from "../../fixtures/test";
const short: Habit = ["Чтение", "Лента", "Прочту одну страницу"];
async function preview(u: Screen) {
  const p = u.row().getByText(short[2]);
  await expect(p).toBeVisible();
  const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  expect(await p.evaluate(size)).toBeLessThan(await u.row().getByRole("heading").evaluate(size));
  expect(await p.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await u.score(tomorrow);
  await u.absent(/\d+ из \d+/);
}
async function historical(s: Scenario, u: Screen) {
  await s.seed(u, trio);
  await s.advance(day * 8);
  await u.now(1);
  await u.recorded(1);
  await s.advance(day);
  await u.score("8 из 9", 1);
}
async function editWhileWaiting(s: Scenario, u: Screen) {
  await u.press(mark, 1);
  await s.advance(4000);
  await u.change(updated, 1);
  await u.checkAll([sleep, updated, news]);
  await u.score("8 из 9", 1);
  await u.remaining(6, 1);
}
test("[PLAN-01] Превью после обновления", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [short]);
  await u.page.reload();
  await preview(u);
});
test(
  "[PLAN-01] Сохранение на другом устройстве",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await s.seed(u, [short]);
    await u.exit();
    await s.advance(60000);
    const b = await s.fresh();
    await s.login(b);
    await preview(b);
  },
);
test("[PLAN-02] Три способа открытия", async ({ ui: u, scenario: s }) => {
  await u.page.setViewportSize({ width: 390, height: 844 });
  const data: Habit = ["Сон", "Открыл ленту", "а".repeat(299) + "я"];
  await s.seed(u, [data]);
  const p = u.row().getByText(data[2]);
  await expect(p).toBeVisible();
  expect(await visibleLines(p)).toBeLessThan(2.05);
  const requests: string[] = [];
  u.page.on("request", (req) => requests.push(req.resourceType()));
  for (const target of [u.row().getByRole("heading"), p, u.action("Открыть план")]) {
    await target.click({ position: { x: 6, y: 8 }, force: true });
    await u.details(data);
    expect(await u.modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await u.click("Понятно");
  }
  expect(requests.filter((x) => ["fetch", "xhr"].includes(x))).toEqual([]);
});
test("[PLAN-03] Отмена всей формы", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.clear();
  await u.edit();
  await u.fill(updated);
  await u.click("Отмена");
  await u.details(sleep);
  await u.click("Понятно");
  await u.page.reload();
  await u.check(sleep);
  await s.sent("edit", 0);
});
test("[PLAN-04] Редактирование на четвёртой секунде", async ({ ui: u, scenario: s }) => {
  await historical(s, u);
  await s.clear();
  await editWhileWaiting(s, u);
  await s.advance(6000);
  await expect(u.action("Отменить", 1)).toBeEnabled();
  await s.sent("episode", 0);
  await s.advance(1);
  await u.recorded(1);
  await s.sent("episode", 1);
  await u.ready(0);
  await u.ready(2);
  await u.open(1);
  await expect(u.modal.getByRole("button", { name: /верси|откат/i })).toHaveCount(0);
});
test(
  "[PLAN-04] История после чистого входа",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await historical(s, u);
    const before = await s.control.histories(s.email);
    await editWhileWaiting(s, u);
    await u.press("Отменить", 1);
    const b = await s.second(u);
    await b.checkAll([sleep, updated, news]);
    const after = await s.control.histories(s.email);
    expect(after).toEqual([before[0], { ...before[1], name: updated[0] }, before[2]]);
    expect(after[1].dates).toEqual(["2026-01-09"]);
  },
);
test("[PLAN-05] Последний редактор", async ({ ui: u, scenario: s }) => {
  const old: Habit = ["Сон", "Экран", "Чай"];
  await s.seed(u, [old]);
  await u.now();
  await u.recorded();
  await s.advance(day);
  const before = s.proto ? [] : await s.control.histories(s.email);
  await u.edit();
  const b = await s.second(u);
  await b.change(["Сон", "Лента", "Вода"]);
  await b.check(["Сон", "Лента", "Вода"]);
  await u.page.bringToFront();
  await u.values(old);
  await u.fields()[0].fill("Отдых");
  await u.click(save);
  await u.score("Чай");
  for (const ui of [u, b]) {
    await ui.page.reload();
    await ui.check(["Отдых", "Экран", "Чай"]);
    await ui.score("0 из 1");
  }
  if (!s.proto)
    expect(await s.control.histories(s.email)).toEqual([{ ...before[0], name: "Отдых" }]);
});
test("[REMOVE-01] Отмена у второй тёзки", async ({ ui: u, scenario: s }) => {
  const twin: Habit = ["Сон", "Экран", "Чай"];
  await s.seed(u, [sleep, twin, news]);
  await s.clear();
  await u.press("Удалить привычку", 1);
  await expect(u.modal).toContainText("Сон");
  await expect(u.modal).toContainText(/навсегда|необратим/);
  await expect(u.modal).not.toContainText(/Чай|Книга|из \d+|завтра/);
  await u.click("Отмена");
  await u.page.reload();
  await u.checkAll([sleep, twin, news]);
  await s.sent("remove", 0);
});
test("[REMOVE-02] Замена средней привычки", async ({ ui: u, scenario: s }) => {
  await historical(s, u);
  await u.press(mark);
  await u.press("Удалить привычку", 1);
  await s.advance(4000);
  await u.confirm();
  await u.list(["Сон", "Новости"]);
  await u.remaining(6);
  await u.score("9 из 9", 1);
  await u.create(["Сахар", "Ужин", "Вода"]);
  await u.score(tomorrow, 2);
  await u.ready(2);
  await u.checkAll([sleep, news, ["Сахар", "Ужин", "Вода"]]);
  await s.advance(6001);
  await u.recorded();
  await u.page.reload();
  await u.ready(2);
});
test("[REMOVE-03] Поздний успех записи", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  if (!s.proto) {
    await s.hold("episode");
    await u.press(mark);
    await u.press(send);
    await s.control.count("episode", "committed", 1);
  }
  await u.remove();
  await u.see("Пока нет привычек");
  await s.release("episode");
  await u.list([]);
  await u.page.reload();
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await u.list([]);
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual([]);
});
test("[REMOVE-04] Отказ и новое согласие", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.fail(u, "remove");
  await s.clear();
  await u.remove();
  await expect(u.modal).toBeHidden();
  await u.see(/Не удалось удалить привычку/);
  await u.page.reload();
  await u.check(sleep);
  await u.press("Удалить привычку");
  await u.click("Отмена");
  await s.sent("remove", 1);
});
async function interrupt(s: Scenario, u: Screen, point: "request" | "response", unknown = false) {
  await historical(s, u);
  await u.press(mark, 2);
  await s.clear();
  await s.control.lose("remove", point);
  if (unknown) await s.control.lose("list", "request");
  await u.remove(1);
  await s.sent("list", 1);
  await s.control.count("remove", "lost", 1);
  await s.control.count("remove", "committed", point === "response" ? 1 : 0);
  await s.control.count("list", unknown ? "lost" : "delivered", 1);
  await s.control.sequence("remove", "list", point, unknown);
  const records = await s.control.histories(s.email);
  expect(records.map((r) => r.name)).toEqual(
    point === "response" ? ["Сон", "Новости"] : ["Сон", "Сахар", "Новости"],
  );
  if (point === "request") expect(records[1].dates).toEqual(["2026-01-09"]);
  if (!unknown)
    expect((await s.control.events("list", "delivered"))[0].habits).toEqual(
      records.map((r) => r.name),
    );
  await expect(u.modal).toBeHidden();
  await s.sent("remove", 1);
}
async function unknown(u: Screen) {
  await u.see(/неизвест|не удалось подтвердить/i);
  await u.absent("Привычка удалена");
  await u.page.reload();
}
test("[REMOVE-05] Обрыв после фиксации", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await interrupt(s, u, "response");
  await u.list(["Сон", "Новости"]);
  await s.advance(4000);
  await u.remaining(6, 1);
  await s.advance(6001);
  await u.recorded(1);
  await u.page.reload();
  await u.checkAll([sleep, news]);
  await s.sent("remove", 1);
});
test(
  "[REMOVE-06] Нет сверки после фиксации",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await interrupt(s, u, "response", true);
    await unknown(u);
    await u.checkAll([sleep, news]);
    await s.sent("remove", 1);
  },
);
test("[REMOVE-06] Нет сверки до исполнения", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await interrupt(s, u, "request", true);
  await unknown(u);
  await u.checkAll(trio);
  await s.sent("remove", 1);
});
test("[REMOVE-07] Обрыв до исполнения", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await interrupt(s, u, "request");
  await u.see(/Не удалось удалить привычку/);
  await u.list(["Сон", "Сахар", "Новости"]);
  await s.advance(4000);
  await u.remaining(6, 2);
  await u.press("Удалить привычку", 1);
  await u.click("Отмена");
  await s.sent("remove", 1);
});
