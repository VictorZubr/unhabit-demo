import {
  test,
  expect,
  sugar,
  instant,
  day,
  zone,
  mark,
  send,
  tomorrow,
  Screen,
  Scenario,
} from "../../fixtures/test";
async function confirmed(u: Screen) {
  await u.now();
  await u.recorded();
}
async function stable(u: Screen, result: string) {
  await u.score(result);
  await u.page.reload();
  await u.score(result);
}
async function jan2(s: Scenario, u: Screen) {
  await s.at(instant(2));
  await s.seed(u);
}
async function dateHistory(s: Scenario) {
  if (s.proto) return;
  const [habit] = await s.control.histories(s.email);
  expect(habit.start).toBe("2026-01-02");
  expect(habit.dates).toEqual(["2026-01-10"]);
}
async function move(s: Scenario, u: Screen, timezone: string, date: string) {
  await zone(u, timezone);
  await u.see(date);
  const actual = await u.page.evaluate(() => [Date.now(), new Date().getTimezoneOffset()]);
  const offset: Record<string, number> = {
    "Asia/Dubai": -240,
    "Europe/Moscow": -180,
    "Pacific/Kiritimati": -840,
  };
  expect(actual[0]).toBe(s.time);
  expect(actual[1]).toBe(offset[timezone]);
}
test("[DAY-01] Первый завершённый день", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.score(tomorrow);
  await confirmed(u);
  await u.score(tomorrow);
  await u.absent(/\d+ из \d+/);
  await s.advance(day);
  await stable(u, "0 из 1");
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-01"]);
});
test("[DAY-02] Открытый список в полночь", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.at(instant(9));
  await confirmed(u);
  await s.at(instant(9, 23, 59, 59));
  await u.score("8 из 8");
  await u.blocked(mark);
  await s.advance(1000);
  await stable(u, "8 из 9");
  await u.press(mark);
  await u.status("за сегодня");
});
test("[DAY-03] Выпадение первого дня", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await confirmed(u);
  await s.at(instant(31, 9));
  await u.see("31 января");
  await stable(u, "29 из 30");
  await u.see("31 января");
  await s.advance(day);
  await u.see("1 февраля");
  await stable(u, "30 из 30");
  await u.see("1 февраля");
  if (!s.proto) expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-01"]);
});
test("[DAY-04] Пять известных дат", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  for (const d of [1, 8, 12, 21, 33]) {
    await s.at(instant(d));
    await u.ready();
    await confirmed(u);
  }
  await s.at(instant(38));
  await stable(u, "26 из 30");
  if (!s.proto)
    expect((await s.control.histories(s.email))[0].dates).toEqual([
      "2026-01-01",
      "2026-01-08",
      "2026-01-12",
      "2026-01-21",
      "2026-02-02",
    ]);
});
test("[DAY-05] Пропуск посещений", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.at(instant(4));
  await u.see("4 января");
  await u.create(sugar);
  const before = s.proto ? [] : await s.control.histories(s.email);
  if (!s.proto)
    expect(before.map((h) => [h.start, h.dates])).toEqual([
      ["2026-01-01", []],
      ["2026-01-04", []],
    ]);
  await u.exit();
  const context = u.page.context();
  await u.closeTab();
  await s.at(instant(9));
  u = await s.attach(await context.newPage());
  await s.login(u);
  await u.see("9 января");
  await u.list(["Сон", "Сахар"]);
  await u.score("8 из 8");
  await u.score("5 из 5", 1);
  await u.page.reload();
  await u.see("9 января");
  if (!s.proto) expect(await s.control.histories(s.email)).toEqual(before);
  await u.score("8 из 8");
  await u.score("5 из 5", 1);
});
test("[ZONE-01] Два пояса одновременно", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  const b = s.proto
    ? await s.attach(await u.page.context().newPage())
    : await s.second(u, s.email, "Asia/Dubai");
  await s.at(instant(10, 23, 30));
  await confirmed(u);
  await u.see("10 января");
  await u.score("8 из 8");
  await b.page.reload();
  if (s.proto) await zone(b, "Asia/Dubai");
  await b.see("11 января");
  await b.score("8 из 9");
  await b.ready();
  await u.page.reload();
  await u.see("10 января");
  for (const [screen, offset] of [
    [u, -180],
    [b, -240],
  ] as const) {
    expect(await screen.page.evaluate(() => [Date.now(), new Date().getTimezoneOffset()])).toEqual([
      instant(10, 23, 30),
      offset,
    ]);
  }
  await u.score("8 из 8");
  await u.recorded();
  await dateHistory(s);
});
test("[ZONE-02] Возврат в десятое января", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await s.at(instant(10, 23, 30));
  await confirmed(u);
  await move(s, u, "Asia/Dubai", "11 января");
  await u.ready();
  await move(s, u, "Europe/Moscow", "10 января");
  await u.recorded();
  await s.sent("episode", 1);
  await dateHistory(s);
  await u.page.reload();
  await u.see("10 января");
  await u.recorded();
  await s.sent("episode", 1);
  await move(s, u, "Asia/Dubai", "11 января");
  await u.score("8 из 9");
  await dateHistory(s);
});
test("[ZONE-03] Скачок через одиннадцатое", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await zone(u, "Pacific/Pago_Pago");
  await s.at(instant(11, 13, 30));
  await u.see("10 января");
  await u.score("8 из 8");
  await move(s, u, "Pacific/Kiritimati", "12 января");
  await stable(u, "10 из 10");
});
test("[ZONE-04] Правка до местного старта", async ({ ui: u, scenario: s }) => {
  await s.at(instant(9));
  await s.seed(u);
  await zone(u, "Asia/Dubai");
  await s.at(instant(10, 23, 30));
  await u.see("11 января");
  await u.create(["Вторая", "Экран", "Книга"]);
  await move(s, u, "Europe/Moscow", "10 января");
  await u.blocked(mark, 1);
  await u.status("с 11 января", 1);
  await u.check(["Вторая", "Экран", "Книга"], 1);
  await u.change(["Вторая", "Экран", "Чай"], 1);
  await u.page.reload();
  await u.see("10 января");
  await u.preview("Чай", 1);
  await u.status("с 11 января", 1);
  await expect(u.row(1)).not.toContainText(/\d+ из \d+/);
  await u.ready();
  await s.at(instant(10, 23, 59, 59));
  await u.blocked(mark, 1);
  await s.advance(1000);
  await u.ready();
  await u.ready(1);
});
test("[ZONE-05] Переезд во время отсчёта", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await s.at(instant(10, 23, 30));
  await u.press(mark);
  await s.advance(4000);
  await move(s, u, "Asia/Dubai", "11 января");
  await u.remaining(6);
  await u.press(send);
  await u.score("8 из 9");
  await u.ready();
  await stable(u, "8 из 9");
  await u.ready();
  await dateHistory(s);
});
