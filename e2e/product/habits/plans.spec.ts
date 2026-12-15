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
  await u.preview(short[2]);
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
  await histories(s, u);
}
async function histories(s: Scenario, u: Screen) {
  await u.now();
  await u.recorded();
  await u.now(2);
  await u.recorded(2);
  await s.advance(day);
  await u.now(2);
  await u.recorded(2);
  await s.advance(day * 7);
  await u.now(1);
  await u.recorded(1);
  await s.advance(day);
  await scores(u);
}
async function scores(u: Screen) {
  await u.score("8 из 9");
  await u.score("8 из 9", 1);
  await u.score("7 из 9", 2);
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
  const p = await u.preview(data[2]);
  await expect(p).toBeVisible();
  expect(await visibleLines(p)).toBeLessThan(2.05);
  await s.clear();
  for (const target of [u.row().getByRole("heading"), p, u.action("Открыть план")]) {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const x = box!.x + 6,
      y = box!.y + 8;
    const hit = await target.evaluate(
      (el, { x, y }) => {
        const receiver = document.elementFromPoint(x, y);
        return (
          el.contains(receiver) || receiver?.closest("button")?.classList.contains("open-plan")
        );
      },
      { x, y },
    );
    expect(hit).toBe(true);
    await u.page.mouse.click(x, y);
    await u.details(data);
    expect(await u.modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await u.click("Понятно");
  }
  await s.sent("details", 0);
});
test("[PLAN-03] Отмена всей формы", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.clear();
  await u.edit();
  await u.fill(["Отдых", "Экран", "Чай"]);
  await u.click("Отмена");
  if (!(await u.modal.isVisible())) await u.open();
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
    expect(after).toEqual([
      before[0],
      { ...before[1], name: updated[0], definition: updated[1], plan: updated[2] },
      before[2],
    ]);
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
  const show = await s.away(u);
  const b = await s.second(u);
  await b.change(["Сон", "Лента", "Вода"]);
  await b.check(["Сон", "Лента", "Вода"]);
  await show();
  await u.values(old);
  await u.fields()[0].fill("Отдых");
  await u.click(save);
  await u.preview("Чай");
  for (const ui of [u, b]) {
    await ui.page.bringToFront();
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
  await histories(s, u);
  const before = s.proto ? [] : await s.control.histories(s.email);
  await s.clear();
  await u.press("Удалить привычку", 1);
  await expect(u.modal).toContainText("Сон");
  await expect(u.modal).toContainText(/навсегда|необратим/);
  await expect(u.modal).not.toContainText(/Экран|Открыл ленту|Чай|Книга|из \d+|завтра/);
  await u.click("Отмена");
  await u.page.reload();
  await u.checkAll([sleep, twin, news]);
  await scores(u);
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual(before);
  await s.sent("remove", 0);
});
test("[REMOVE-02] Замена средней привычки", async ({ ui: u, scenario: s }) => {
  await historical(s, u);
  const before = s.proto ? [] : await s.control.histories(s.email);
  await s.clear();
  await u.press(mark);
  await u.press("Удалить привычку", 1);
  await s.advance(4000);
  await u.confirm();
  await u.list(["Сон", "Новости"]);
  await u.remaining(6);
  await u.score("7 из 9", 1);
  await u.score("8 из 9");
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual([before[0], before[2]]);
  await u.create(["Сахар", "Ужин", "Вода"]);
  await u.score(tomorrow, 2);
  await u.ready(2);
  await u.checkAll([sleep, news, ["Сахар", "Ужин", "Вода"]]);
  await s.deadline(u, 6000, 0, before[0], "2026-01-10");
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
    await s.waitHeld("episode");
  }
  await u.remove();
  await u.see("Пока нет привычек");
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await s.lateEpisode(u);
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await u.list([]);
  await u.page.reload();
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await u.list([]);
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual([]);
});
test("[REMOVE-04] Отказ и новое согласие", async ({ ui: u, scenario: s }) => {
  await historical(s, u);
  await refused(s, u, 1);
  await u.remove(1);
  await u.list(["Сон", "Новости"]);
  await u.remove(1);
  await u.list(["Сон"]);
  await refused(s, u, 0);
});
async function refused(s: Scenario, u: Screen, i: number) {
  const before = s.proto ? [] : await s.control.histories(s.email);
  await s.fail(u, "remove");
  await s.clear();
  await u.press(mark, i);
  await s.advance(4000);
  await u.remove(i);
  await expect(u.modal).toBeHidden();
  await u.see(/Не удалось удалить привычку/);
  await u.remaining(6, i);
  await s.advance(6000);
  await s.sent("episode", 0);
  await u.press("Отменить", i);
  await u.page.reload();
  await u.check(trio[i], i);
  await u.score("8 из 9", i);
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual(before);
  await u.press("Удалить привычку", i);
  await u.click("Отмена");
  await s.sent("remove", 1);
}
async function reconcile(
  s: Scenario,
  u: Screen,
  owner: string,
  unknown: boolean,
  finish: () => Promise<void>,
) {
  await s.sent("list", 1);
  const check = await s.waitHeld("list");
  expect(check.client).toBe(u.client);
  expect(check.owner).toBe(owner);
  if (!unknown) await finish();
  await s.control.release("list", unknown);
  if (unknown) {
    await u.see(/неизвест|не удалось подтвердить/i);
    await finish();
  }
}
async function interrupt(s: Scenario, u: Screen, point: "request" | "response", unknown = false) {
  await historical(s, u);
  const before = await s.control.histories(s.email);
  await s.clear();
  await u.press(mark, 2);
  await s.advance(2000);
  await u.remaining(8, 2);
  if (point === "response") await s.hold("remove");
  else await s.control.lose("remove", point);
  await s.control.hold("list", unknown ? "request" : "response");
  const finish = await u.watchSuccess("remove");
  await u.remove(1);
  const expected = point === "response" ? [before[0], before[2]] : before;
  if (point === "response") {
    const held = await s.waitHeld("remove");
    expect(held.habit).toBe(before[1].id);
    await s.control.count("remove", "committed", 1);
    expect(await s.control.histories(s.email)).toEqual(expected);
    await s.advance(1000);
    await s.control.release("remove", true);
  } else await s.advance(1000);
  await reconcile(s, u, before[1].owner, unknown, finish);
  await s.control.count("remove", "lost", 1);
  await s.control.count("remove", "committed", Number(point === "response"));
  await s.control.count("list", unknown ? "lost" : "delivered", 1);
  const answer = await s.control.sequence("remove", "list", point, unknown, {
    id: before[1].id,
    owner: before[1].owner,
    client: u.client,
  });
  expect(answer.client).toBe(u.client);
  await s.advance(1000);
  const records = await s.control.histories(s.email);
  expect(records).toEqual(expected);
  if (!unknown) expect(answer.habits).toEqual(records.map((r) => r.name));
  await expect(u.modal).toBeHidden();
  await s.sent("remove", 1);
  return before[2];
}
async function unknown(u: Screen) {
  await u.see(/неизвест|не удалось подтвердить/i);
  await u.absent("Привычка удалена");
  await u.page.reload();
}
test("[REMOVE-05] Обрыв после фиксации", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  const neighbor = await interrupt(s, u, "response");
  await u.list(["Сон", "Новости"]);
  await u.remaining(6, 1);
  await s.advance(6000);
  await s.sent("episode", 0);
  await s.advance(1);
  await u.recorded(1);
  await u.page.reload();
  await u.checkAll([sleep, news]);
  await u.recorded(1);
  const sent = await s.control.events("episode", "sent");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    habit: neighbor.id,
    client: u.client,
    at: s.time,
    clientAt: s.time,
    date: "2026-01-10",
  });
  expect((await s.control.histories(s.email))[1]).toEqual({
    ...neighbor,
    dates: [...neighbor.dates, "2026-01-10"],
  });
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
  const neighbor = await interrupt(s, u, "request");
  await u.see(/Не удалось удалить привычку/);
  await u.list(["Сон", "Сахар", "Новости"]);
  await u.remaining(6, 2);
  await u.press("Удалить привычку", 1);
  await u.click("Отмена");
  await s.sent("remove", 1);
  await s.deadline(u, 6000, 2, neighbor, "2026-01-10");
});
