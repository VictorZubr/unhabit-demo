import {
  test,
  expect,
  sleep,
  sugar,
  mark,
  send,
  save,
  settings,
  logout,
  Scenario,
  Screen,
} from "../../fixtures/test";
const cancel = "Отменить";
async function start(s: Scenario, u: Screen) {
  await s.seed(u);
  await s.clear();
  await u.press(mark);
}
async function two(s: Scenario, u: Screen) {
  await s.seed(u, [sleep, ["Сон", "Экран", "Чай"]]);
  await s.clear();
  await u.press(mark);
  await s.advance(4000);
  await u.press(mark, 1);
  await u.remaining(6);
  await u.remaining(10, 1);
}
async function noWrite(s: Scenario) {
  expect(s.writes).toEqual([]);
  await s.sent("episode", 0);
}
async function locked(u: Screen) {
  for (const name of [mark, cancel, send]) await expect(u.action(name)).toHaveCount(0);
}
async function success(u: Screen) {
  await u.see(/Эпизод записан.*Сон/);
  await u.recorded();
  await locked(u);
}
test("[EPISODE-01] Первые десять секунд", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await u.score("Книга");
  await u.score("за сегодня");
  await u.remaining(10);
  await expect(u.action(cancel)).toBeEnabled();
  await expect(u.action(send)).toBeEnabled();
  await u.absent(/Эпизод записан/);
  await expect(u.modal).toBeHidden();
  await noWrite(s);
});
test("[EPISODE-02] Отмена за миллисекунду", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.advance(9999);
  await u.press(cancel);
  await u.ready();
  await noWrite(s);
  await u.press(mark);
  await u.remaining(10);
  await s.advance(2);
  await u.remaining(10);
  await noWrite(s);
});
test("[EPISODE-03] Отмена на границе", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.advance(10000);
  await u.press(cancel);
  await u.ready();
  await s.advance(1);
  await u.page.reload();
  await u.ready();
  await u.absent("Эпизод отмечен");
  await noWrite(s);
});
test("[EPISODE-04] Переход через предел", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.hold("episode");
  await s.advance(10000);
  await noWrite(s);
  await s.advance(s.proto ? 1000 : 1);
  await u.score("Сохраняем эпизод");
  await locked(u);
  await u.absent(/Эпизод записан/);
  await u.absent("Эпизод отмечен");
  await s.sent("episode", 1);
  await s.advance(1000);
  await s.release("episode");
  await success(u);
  await u.page.reload();
  await u.recorded();
  await locked(u);
  await s.sent("episode", 1);
});
test("[EPISODE-05] Отправка на третьей секунде", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.advance(3000);
  await s.hold("episode");
  await u.press(send);
  await expect(u.modal).toBeHidden();
  await locked(u);
  await s.sent("episode", 1);
  await s.release("episode");
  await success(u);
  await s.advance(7001);
  await u.recorded();
  await locked(u);
  await s.sent("episode", 1);
});
test("[EPISODE-06] Отмена второго таймера", async ({ ui: u, scenario: s }) => {
  await two(s, u);
  await u.press(cancel, 1);
  await s.advance(6001);
  await u.recorded();
  await s.advance(4000);
  await u.page.reload();
  await u.recorded();
  await u.ready(1);
  await u.score("Книга");
  await u.score("Чай", 1);
  await s.sent("episode", 1);
});
test("[EPISODE-06] Отмена первой на границе", async ({ ui: u, scenario: s }) => {
  await two(s, u);
  await s.advance(6000);
  await u.press(cancel);
  await u.remaining(4, 1);
  await s.advance(4000);
  await noWrite(s);
  await s.advance(1);
  await u.recorded(1);
  await u.page.reload();
  await u.ready();
  await u.recorded(1);
  await s.sent("episode", 1);
});
test("[EPISODE-07] Фокус при подтверждении", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sleep, sugar]);
  await u.press(mark);
  await s.advance(8000);
  await u.remaining(2);
  await u.edit(1);
  await s.hold("episode");
  await s.advance(2001);
  const plan = u.fields()[2];
  await plan.fill("Про");
  await s.release("episode");
  await u.see(/Эпизод записан.*Сон/);
  await expect(plan).toBeFocused();
  await u.page.keyboard.insertText("гулка");
  await expect(plan).toHaveValue("Прогулка");
  await expect(u.button(save)).toBeVisible();
});
test("[EPISODE-08] Перезагрузка на четвёртой секунде", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.advance(4000);
  await u.remaining(6);
  await u.page.reload();
  await u.ready();
  await s.advance(6001);
  await u.ready();
  await u.absent(/будет записан/);
  await noWrite(s);
});
test("[EPISODE-09] Два таймера при закрытии", async ({ ui: u, scenario: s }) => {
  await two(s, u);
  const next = await u.page.context().newPage();
  await u.page.close();
  await s.advance(60000);
  const b = await s.attach(next);
  await b.ready();
  await b.ready(1);
  await b.absent(/будет записан/);
  await s.sent("episode", 0);
});
test("[EPISODE-10] Выход до срока", async ({ ui: u, scenario: s }) => {
  await two(s, u);
  await u.exit();
  await s.advance(60000);
  await s.login(u);
  await u.ready();
  await u.ready(1);
  await s.sent("episode", 0);
});
test("[EPISODE-11] Отсчёт в настройках", async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.advance(5000);
  await u.click(settings);
  await s.fail(u, "logout");
  await u.click(logout);
  await u.see(/Не удалось выйти/);
  await s.advance(5000);
  await s.sent("episode", 0);
  await u.absent(/Эпизод записан/);
  await s.advance(1);
  await u.see(/Эпизод записан.*Сон/);
  await u.click("Сегодня");
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 1);
});
test("[EPISODE-12] Удаление при двух отсчётах", async ({ ui: u, scenario: s }) => {
  await s.seed(u, [sleep, sugar]);
  await s.clear();
  await u.press(mark);
  await s.advance(2000);
  await u.press(mark, 1);
  await s.advance(1000);
  await u.press("Удалить привычку");
  await s.advance(3000);
  await u.confirm();
  await u.list(["Сахар"]);
  await u.remaining(6);
  await s.advance(4001);
  await s.sent("episode", 0);
  await s.advance(2000);
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 1);
});
test("[EPISODE-13] Обновление до ответа", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await start(s, u);
  await s.hold("episode");
  await u.press(send);
  await s.control.count("episode", "committed", 1);
  expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-01"]);
  await u.page.reload();
  await u.recorded();
  await s.release("episode");
  await s.advance(10001);
  await locked(u);
  await s.sent("episode", 1);
});
