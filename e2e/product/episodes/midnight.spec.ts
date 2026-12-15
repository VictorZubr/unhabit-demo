import {
  episodeLoss,
  chain,
  checkExclusion,
  checkMidnightWrite,
  type Event,
} from "../../fixtures/protocol";
import {
  test,
  expect,
  Screen,
  Scenario,
  mark,
  send,
  instant,
  day,
  withScenario,
} from "../../fixtures/test";
import { commands, refusal } from "../../fixtures/episode-refusal";
async function night(s: Scenario, u: Screen, sec = 57) {
  await s.seed(u);
  await s.at(instant(9, 23, 59, sec));
  await u.score("8 из 8");
  await s.clear();
  const before = await commands(u.page);
  await u.press(mark);
  return before;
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
  await u.blocked(mark);
}
test("[EPISODE-14] Отмена через четыре секунды", async ({ ui: u, scenario: s }) => {
  await night(s, u);
  await s.advance(4000);
  await pending(u);
  await u.status("за вчера");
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
  const finish = await s.observeSave(u);
  await s.advance(1);
  if (!s.proto) {
    const held = await s.waitHeld("episode");
    expect(held.client).toBe(u.client);
    const sent = await s.control.events("episode", "sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      at: instant(10, 0, 0, 7) + 1,
      clientAt: s.time,
      date: "2026-01-09",
      request: held.request,
    });
    await s.control.count("episode", "delivered", 0);
    await pending(u);
    await u.absent(/Эпизод записан|Эпизод отмечен/);
  }
  await u.status("Сохраняем эпизод");
  await u.blocked(mark);
  await finish();
  await morning(u);
  await u.now();
  await u.recorded();
  await s.sent("episode", 2);
  await u.page.reload();
  await u.recorded();
  if (!s.proto)
    expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-09", "2026-01-10"]);
  await u.blocked(mark);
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
  await excluded(s, u);
  expect((await ctl.histories(s.email))[0].dates).toEqual(dates);
  await ctl.count("episode", "delivered", 0);
}
async function excluded(s: Scenario, u: Screen) {
  const held = await s.control.held("episode");
  expect(held.client).toBe(u.client);
  expect(held.habit).toBe((await s.control.histories(s.email))[0].id);
  const result = await s.control.completion("list", u.client, "midnight");
  expect(result.score).toBe("9 из 9");
  expect(held.date).toBe("2026-01-09");
  expect(held.owner).toBe((await s.control.histories(s.email))[0].owner);
  checkExclusion((await s.control.query("observe")).events, result, held);
  expect(result.at).toBeGreaterThanOrEqual(instant(10, 0));
  const [read] = chain((await s.control.query("observe")).events, result, ["sent", "delivered"]);
  expect(read.clientAt).toBe(instant(10, 0));
  expect(result.seq).toBeGreaterThan(held.seq);
}
async function freshList(s: Scenario, u: Screen, episode: Event) {
  const fresh = await s.control.completion("list", u.client, episode.request);
  expect(fresh.excluded).toEqual([]);
  expect(fresh.score).toBe("8 из 9");
  const { events } = await s.control.query("observe");
  checkExclusion(events, fresh);
  expect(fresh.owner).toBe(episode.owner);
  const [sent] = chain(events, fresh, ["sent", "delivered"]);
  expect(sent.seq).toBeGreaterThan(episode.seq);
}
async function deliver(s: Scenario, u: Screen, point: "request" | "response") {
  await s.advance(1000);
  await pending(u);
  await u.absent(/Эпизод записан/);
  const held = await s.control.held("episode");
  await s.control.count("episode", "received", point === "request" ? 0 : 1);
  await s.control.count("episode", "committed", point === "request" ? 0 : 1);
  expect(await s.control.release("episode")).toBe(held.request);
  const delivered = await s.control.delivered(held.request);
  checkMidnightWrite((await s.control.query("observe")).events, held, point, instant(10, 0));
  expect(delivered).toMatchObject({ client: u.client, outcome: "ok" });
  await s.control.count("episode", "delivered", 1);
  expect((await s.control.events("episode", "delivered"))[0].at).toBe(instant(10, 0, 0, 2));
  await u.score("8 из 9");
  await freshList(s, u, delivered);
  expect((await s.control.histories(s.email))[0].dates).toEqual(["2026-01-09"]);
}
test("[EPISODE-16] Задержка до записи", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await delayed(s, u, "request");
  await deliver(s, u, "request");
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
  await excluded(s, u);
  await b.page.reload();
  await b.score("8 из 9");
  await s.control.count("episode", "delivered", 0);
  await deliver(s, u, "response");
  await morning(u);
});
test("[EPISODE-16] Запоздалый список", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await delayed(s, u, "response");
  await s.hold("list");
  const show = await s.away(u);
  await show(true);
  const held = await s.control.held("list");
  const episode = await s.control.held("episode");
  checkExclusion((await s.control.query("observe")).events, held, episode);
  await s.control.count("list", "held", 1);
  expect((await s.control.events("list", "held"))[0].score).toBe("9 из 9");
  await deliver(s, u, "response");
  const delayedList = await s.control.delivered(await s.control.release("list"));
  checkExclusion((await s.control.query("observe")).events, delayedList, episode);
  expect(delayedList.request).toBe(held.request);
  expect(delayedList.client).toBe(u.client);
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
  expect(await u.text(/Эпизод записан|Эпизод отмечен|не удалось подтвердить/i).count()).toBe(0);
  await u.score("8 из 8");
  await u.ready();
  await s.sent("episode", 1);
  await u.press(mark);
  await u.remaining(10);
  await u.press(send);
  await u.see(/Эпизод записан.*Сон/);
  if (!s.proto) expect(await u.text(/Не удалось записать эпизод/).count()).toBe(0);
  const notices = await u.page.locator("body").innerText();
  expect(notices.lastIndexOf("Эпизод записан")).toBeGreaterThan(
    notices.lastIndexOf("Не удалось записать эпизод"),
  );
  expect(await u.text(/не удалось подтвердить|неизвест/i).count()).toBe(0);
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 2);
});
async function rejectedYesterday(s: Scenario, u: Screen) {
  const before = await night(s, u);
  await s.fail(u, "episode");
  await s.advance(10001);
  await refusal(u.page, before);
  await u.ready();
  await u.score("9 из 9");
  await s.sent("episode", 1);
  if (!s.proto) {
    const [habit] = await s.control.histories(s.email);
    expect(habit.dates).toEqual([]);
    expect((await s.control.events("episode", "sent"))[0]).toMatchObject({
      client: u.client,
      habit: habit.id,
      owner: habit.owner,
      date: "2026-01-09",
    });
  }
}
async function startToday(s: Scenario, u: Screen) {
  await u.press(mark);
  await u.status("за сегодня");
  await u.remaining(10);
  await s.sent("episode", 1);
}
async function saveToday(s: Scenario) {
  const u = await s.setup();
  await rejectedYesterday(s, u);
  await startToday(s, u);
  await u.press(send);
  await u.recorded();
  await u.score("9 из 9");
  await u.page.reload();
  await u.recorded();
  await u.score("9 из 9");
  await s.sent("episode", 2);
  if (!s.proto) {
    const [habit] = await s.control.histories(s.email);
    expect(habit.dates).toEqual(["2026-01-10"]);
    expect((await s.control.events("episode", "sent"))[1]).toMatchObject({
      client: u.client,
      habit: habit.id,
      owner: habit.owner,
      date: "2026-01-10",
    });
  }
}
async function reloadAfterFailure(s: Scenario) {
  const u = await s.setup();
  await rejectedYesterday(s, u);
  await u.page.reload();
  await u.score("9 из 9");
  await startToday(s, u);
}
test("[EPISODE-18] Отказ после полуночи", async ({ browser }, info) => {
  await test.step("Записать за сегодня сразу после отказа", () =>
    withScenario(browser, info, saveToday));
  await test.step("Обновить страницу сразу после отказа", () =>
    withScenario(browser, info, reloadAfterFailure));
});
test("[EPISODE-19] Повтор после фиксации", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.advance(8 * day);
  await s.clear();
  const [original] = await s.control.histories(s.email);
  await s.control.lose("episode", "response");
  await u.now();
  await s.control.count("episode", "committed", 1);
  await u.see(/не удалось подтвердить/i);
  await u.absent(/Эпизод записан|Эпизод отмечен|Не удалось записать эпизод/);
  await u.ready();
  await s.control.count("episode", "lost", 1);
  await s.advance(11000);
  await s.sent("episode", 1);
  await u.press(mark);
  await u.remaining(10);
  await s.sent("episode", 1);
  await u.press(send);
  await u.see(/Эпизод записан.*Сон/);
  expect(await u.text(/Не удалось записать эпизод/).count()).toBe(0);
  expect(await u.text(/не удалось подтвердить|неизвест/i).count()).toBe(0);
  await u.recorded();
  await u.page.reload();
  await u.recorded();
  await s.sent("episode", 2);
  const state = await s.control.query("observe", { email: s.email, settled: true });
  episodeLoss(
    state.events,
    "response",
    { id: original.id, owner: original.owner, client: u.client },
    "2026-01-09",
  );
  expect((await s.control.events("episode", "sent"))[1].at).toBe(s.time);
  expect(state.habits).toEqual([{ ...original, dates: ["2026-01-09"] }]);
  await s.advance(day);
  await u.score("8 из 9");
});
test("[EPISODE-20] Обрыв до получения", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.clear();
  const [original] = await s.control.histories(s.email);
  await s.control.lose("episode", "request");
  await u.now();
  await u.see(/не удалось подтвердить/i);
  await u.absent(/Эпизод записан|Эпизод отмечен|Не удалось записать эпизод/);
  await u.ready();
  await s.control.count("episode", "lost", 1);
  await u.absent(/Не удалось записать эпизод/);
  await s.advance(11000);
  await u.page.reload();
  await u.ready();
  await s.sent("episode", 1);
  await s.control.count("episode", "received", 0);
  const state = await s.control.query("observe", { email: s.email, settled: true });
  episodeLoss(
    state.events,
    "request",
    { id: original.id, owner: original.owner, client: u.client },
    "2026-01-01",
  );
  expect(state.habits).toEqual([original]);
});
