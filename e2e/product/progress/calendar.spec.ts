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
async function move(u: Screen, timezone: string, date: string) {
  await zone(u, timezone);
  await u.see(date);
}
test("[DAY-01] Первый завершённый день", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.score(tomorrow);
  await confirmed(u);
  await u.score(tomorrow);
  await u.absent(/\d+ из \d+/);
  await s.advance(day);
  await stable(u, "0 из 1");
});
test("[DAY-02] Открытый список в полночь", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.at(instant(9));
  await confirmed(u);
  await s.at(instant(9, 23, 59, 59));
  await u.score("8 из 8");
  await expect(u.action(mark)).toHaveCount(0);
  await s.advance(1000);
  await stable(u, "8 из 9");
  await u.press(mark);
  await u.score("за сегодня");
});
test("[DAY-03] Выпадение первого дня", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await confirmed(u);
  await s.at(instant(31, 9));
  await u.see("31 января");
  await stable(u, "29 из 30");
  await s.advance(day);
  await u.see("1 февраля");
  await stable(u, "30 из 30");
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
});
test("[DAY-05] Пропуск посещений", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.at(instant(4));
  await u.see("4 января");
  await u.create(sugar);
  await u.exit();
  await s.at(instant(9));
  await s.login(u);
  await u.list(["Сон", "Сахар"]);
  await u.score("8 из 8");
  await u.score("5 из 5", 1);
  await u.page.reload();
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
  await u.score("8 из 8");
  await u.recorded();
  await dateHistory(s);
});
test("[ZONE-02] Возврат в десятое января", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await s.at(instant(10, 23, 30));
  await confirmed(u);
  await move(u, "Asia/Dubai", "11 января");
  await u.ready();
  await move(u, "Europe/Moscow", "10 января");
  await u.recorded();
  await expect(u.action(mark)).toHaveCount(0);
  await u.page.reload();
  await u.recorded();
  await move(u, "Asia/Dubai", "11 января");
  await u.score("8 из 9");
  await dateHistory(s);
});
test("[ZONE-03] Скачок через одиннадцатое", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await zone(u, "Pacific/Pago_Pago");
  await s.at(instant(11, 13, 30));
  await u.see("10 января");
  await u.score("8 из 8");
  await move(u, "Pacific/Kiritimati", "12 января");
  await stable(u, "10 из 10");
});
test("[ZONE-04] Правка до местного старта", async ({ ui: u, scenario: s }) => {
  await s.at(instant(9));
  await s.seed(u);
  await zone(u, "Asia/Dubai");
  await s.at(instant(10, 23, 30));
  await u.see("11 января");
  await u.create(["Вторая", "Экран", "Книга"]);
  await move(u, "Europe/Moscow", "10 января");
  await u.check(["Вторая", "Экран", "Книга"], 1);
  await u.change(["Вторая", "Экран", "Чай"], 1);
  await u.page.reload();
  await u.score("Чай", 1);
  await u.score("с 11 января", 1);
  await expect(u.row(1)).not.toContainText(/\d+ из \d+/);
  await u.ready();
  await s.at(instant(10, 23, 59, 59));
  await expect(u.action(mark, 1)).toHaveCount(0);
  await s.advance(1000);
  await u.ready();
  await u.ready(1);
});
test("[ZONE-05] Переезд во время отсчёта", async ({ ui: u, scenario: s }) => {
  await jan2(s, u);
  await s.at(instant(10, 23, 30));
  await u.press(mark);
  await s.advance(4000);
  await move(u, "Asia/Dubai", "11 января");
  await u.remaining(6);
  await u.press(send);
  await stable(u, "8 из 9");
  await u.ready();
  await dateHistory(s);
});
