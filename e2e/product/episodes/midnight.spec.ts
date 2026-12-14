import { test, expect, Screen, Scenario, mark, send, instant, day } from "../../fixtures/test";
async function night(s: Scenario, u: Screen, sec = 57) {
  await s.seed(u);
  await s.at(instant(9, 23, 59, sec));
  await u.score("8 из 8");
  await s.clear();
  await u.press(mark);
}
async function morning(u: Screen) {
  await u.score("8 из 9");
  await u.ready();
  await u.page.reload();
  await u.score("8 из 9");
  await u.ready();
}
async function pending(u: Screen) {
  await u.score("9 из 9");
  await expect(u.action(mark)).toHaveCount(0);
}
test("[EPISODE-14] Отмена через четыре секунды", async ({ ui: u, scenario: s }) => {
  await night(s, u);
  await s.advance(4000);
  await pending(u);
  await u.score("за вчера");
  await u.remaining(6);
  await u.press("Отменить");
  await u.ready();
  await u.score("9 из 9");
  await u.page.reload();
  await s.advance(7000);
  await u.score("9 из 9");
  await u.ready();
  await s.sent("episode", 0);
});
test("[EPISODE-15] Истечение в новом дне", async ({ ui: u, scenario: s }) => {
  await night(s, u);
  await s.advance(10000);
  await pending(u);
  await expect(u.action("Отменить")).toBeEnabled();
  await s.sent("episode", 0);
  await s.hold("episode");
  await s.advance(1);
  await u.score("Сохраняем эпизод");
  await expect(u.action(mark)).toHaveCount(0);
  await s.release("episode");
  await morning(u);
  await u.now();
  await u.recorded();
  await expect(u.action(mark)).toHaveCount(0);
});
async function delayed(s: Scenario, u: Screen, point: "request" | "response") {
  await night(s, u, 59);
  const ctl = s.control;
  await ctl.hold("episode", point);
  await u.press(send);
  await s.sent("episode", 1);
  await ctl.count("episode", "held", 1);
  await ctl.count("episode", "committed", point === "response" ? 1 : 0);
  const dates = (await ctl.histories(s.email))[0].dates;
  expect(dates).toEqual(point === "response" ? ["2026-01-09"] : []);
  await s.advance(2000);
  await pending(u);
  const lists = await ctl.events("list", "delivered");
  expect(lists.at(-1)?.score).toBe("9 из 9");
  await ctl.count("episode", "delivered", 0);
}
async function deliver(s: Scenario, u: Screen) {
  await s.advance(1000);
  await s.release("episode");
  await s.control.count("episode", "delivered", 1);
  expect((await s.control.events("episode", "delivered"))[0].at).toBe(instant(10, 0, 0, 2));
  await u.score("8 из 9");
  expect((await s.control.events("list", "delivered")).at(-1)?.score).toBe("8 из 9");
  expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-09"]);
}
test("[EPISODE-16] Задержка до записи", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await delayed(s, u, "request");
  await deliver(s, u);
  await morning(u);
});
test("[EPISODE-16] Ответ после фиксации", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  const b = await s.second(u);
  await s.at(instant(9, 23, 59, 59));
  await u.page.bringToFront();
  await u.score("8 из 8");
  await s.clear();
  await s.hold("episode");
  await u.now();
  await s.control.count("episode", "committed", 1);
  expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-09"]);
  await s.advance(2000);
  await pending(u);
  expect(
    (await s.control.events("list", "delivered")).some(
      (e) => e.at >= instant(10, 0) && e.score === "9 из 9",
    ),
  ).toBe(true);
  await b.page.reload();
  await b.score("8 из 9");
  await s.control.count("episode", "delivered", 0);
  await deliver(s, u);
  await morning(u);
});
test("[EPISODE-16] Запоздалый список", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await delayed(s, u, "response");
  await s.hold("list");
  const other = await u.page.context().newPage();
  await other.bringToFront();
  await u.page.bringToFront();
  await s.control.count("list", "held", 1);
  expect((await s.control.events("list", "held"))[0].score).toBe("9 из 9");
  await deliver(s, u);
  await s.release("list");
  await s.control.count("list", "delivered", 3);
  expect((await s.control.events("list", "delivered")).at(-1)?.score).toBe("9 из 9");
  await s.advance(100);
  await u.score("8 из 9");
  await u.ready();
});
test("[EPISODE-17] Отказ и досрочный повтор", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.advance(8 * day);
  await s.fail(u, "episode");
  await s.clear();
  await u.press(mark);
  await s.advance(10001);
  await u.see(/Не удалось записать эпизод/);
  await u.score("8 из 8");
  await u.ready();
  await s.sent("episode", 1);
  await u.press(mark);
  await u.remaining(10);
  await u.press(send);
  await u.see(/Эпизод записан.*Сон/);
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 2);
});
test("[EPISODE-18] Отказ после полуночи", async ({ ui: u, scenario: s }) => {
  await night(s, u);
  await s.fail(u, "episode");
  await s.advance(10001);
  await u.see(/Не удалось записать эпизод за прошлый день/);
  await u.absent(/повторить за вчера/i);
  await u.score("9 из 9");
  await u.page.reload();
  await u.press(mark);
  await u.score("за сегодня");
});
test("[EPISODE-19] Повтор после фиксации", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.advance(8 * day);
  await s.clear();
  await s.control.lose("episode", "response");
  await u.now();
  await s.control.count("episode", "committed", 1);
  await u.see(/не удалось подтвердить/i);
  await s.sent("episode", 1);
  await u.now();
  await u.see(/Эпизод записан.*Сон/);
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 2);
  expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-09"]);
  await s.advance(day);
  await u.score("8 из 9");
});
test("[EPISODE-20] Обрыв до получения", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.clear();
  await s.control.lose("episode", "request");
  await u.now();
  await u.see(/не удалось подтвердить/i);
  await u.absent(/Не удалось записать эпизод/);
  await s.advance(11000);
  await u.page.reload();
  await u.ready();
  await s.sent("episode", 1);
  await s.control.count("episode", "received", 0);
});
