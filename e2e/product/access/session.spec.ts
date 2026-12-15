import {
  test,
  expect,
  settings,
  logout,
  removeAccount,
  mark,
  sleep,
  sugar,
  trio,
  day,
  unique,
  Screen,
  Scenario,
} from "../../fixtures/test";
import { checkLifetime } from "../../fixtures/protocol";
import { background } from "../../fixtures/tabs";
import { chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function reopen(s: Scenario, dir: string) {
  const context = await chromium.launchPersistentContext(dir, { locale: "ru-RU" });
  s.contexts.add(context);
  return s.attach(context.pages()[0]);
}
async function persistence(s: Scenario, u: Screen) {
  const state = await s.control.query("observe", { email: s.email, settled: true });
  const cookies = await u.page.context().cookies(s.url);
  const session = cookies.find((c) => c.name === state.sessionCookie);
  expect(session).toBeDefined();
  checkLifetime(session!.expires, Date.now());
  expect(state.sessions).toHaveLength(1);
  return state.sessions[0];
}
async function remove(u: Screen) {
  await u.click(settings);
  await u.click(removeAccount);
  await u.confirm();
}
async function signedOut(u: Screen) {
  await expect(u.email).toBeVisible();
  await u.page.reload();
  await expect(u.email).toBeVisible();
}
async function submit(u: Screen, op: string) {
  if (op === "delete") {
    await u.click(removeAccount);
    await u.confirm();
  } else await u.click(logout);
}
async function lost(
  s: Scenario,
  u: Screen,
  op: "logout" | "delete",
  unknown = false,
  point: "request" | "response" = "response",
) {
  const before = await s.control.query("observe", { email: s.email, settled: true });
  await u.click(settings);
  await s.clear();
  await s.control.lose(op, point);
  await s.control.hold("session", unknown ? "request" : "response");
  await u.page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { premature: seen });
    const observer = new MutationObserver(() => {
      if (/Ты вышел|Аккаунт удалён|Вход в Unhabit/.test(document.body.innerText))
        seen.push("success");
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    Object.assign(window, { stopWatching: () => observer.disconnect() });
  });
  await submit(u, op);
  const held = await s.waitHeld("session");
  expect(held.client).toBe(u.client);
  await expect(u.email).toBeHidden();
  await u.absent(/Ты вышел|Аккаунт удалён/);
  const check = () =>
    u.page.evaluate(() => {
      const w = window as unknown as Window & { stopWatching: () => void; premature: string[] };
      w.stopWatching();
      return w.premature;
    });
  if (!unknown) expect(await check()).toEqual([]);
  await s.control.release("session", unknown);
  await s.sent("session", 1);
  await s.control.count(op, "committed", point === "response" ? 1 : 0);
  await s.control.count(op, "lost", 1);
  await s.control.count("session", unknown ? "lost" : "delivered", 1);
  const result = await s.control.sequence(op, "session", point, unknown);
  expect(result.client).toBe(u.client);
  expect(result.owner).toBe(before.habits[0].owner);
  expect(before.sessions).toContain(result.session);
  if (unknown) {
    await u.see(/неизвест|не подтверж|не удалось подтвердить/i);
    expect(await check()).toEqual([]);
  }
  await s.sent(op, 1);
}
test("[SESSION-01] Возврат через 31 день", async ({ ui: u, scenario: s }) => {
  await expect(u.email).toBeVisible();
  const dir = await mkdtemp(join(tmpdir(), "unhabit-"));
  try {
    const a = await reopen(s, dir);
    await s.seed(a, [["Чтение", "Экран", "Книга"]]);
    const session = s.proto ? undefined : await persistence(s, a);
    await a.page.context().close();
    await s.clear();
    await s.advance(31 * day);
    if (!s.proto) {
      const [old] = await s.control.histories(s.email);
      await s.control.query("preparePlan", { email: s.email, habit: old.id, plan: "Библиотека" });
      expect(await s.control.histories(s.email)).toEqual([{ ...old, plan: "Библиотека" }]);
    }
    const b = await reopen(s, dir);
    await b.list(["Чтение"]);
    await b.check(["Чтение", "Экран", s.proto ? "Книга" : "Библиотека"]);
    if (!s.proto) {
      const read = await s.control.completion("list", b.client);
      expect(read.session).toBe(session);
      expect(read.habits).toEqual(["Чтение"]);
      expect(read.at).toBe(s.time);
    }
    await s.letters(b, 1);
    await b.page.context().close();
  } finally {
    const profiles = [...s.contexts].filter((ctx) => ctx !== u.page.context());
    await Promise.all(profiles.map((ctx) => ctx.close()));
    await rm(dir, { recursive: true, force: true });
  }
});
test("[SESSION-02] Два независимых входа", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  const b = await s.second(u);
  await b.check(sleep);
  await u.click(settings);
  await u.see(s.email);
  await u.click(logout);
  await signedOut(u);
  if (!s.proto) {
    await s.clear();
    await b.page.reload();
    await b.check(sleep);
    const read = await s.control.completion("list", b.client);
    expect(read.session).toBeTruthy();
  }
});
test("[SESSION-03] Три плана в чистом профиле", async ({ ui: u, scenario: s }) => {
  const plans = [sleep, sugar, ["Лента", "Открыл канал", "Прогулка"] as typeof sleep];
  await s.seed(u, plans);
  await u.checkAll(plans);
  await u.exit();
  await s.advance(60000);
  const b = s.proto ? u : await s.fresh();
  await s.login(b);
  await b.checkAll(plans);
  const long: typeof sleep = ["Лента", "Открыл канал", "а".repeat(299) + "я"];
  await b.change(long, 2);
  const c = await s.second(b);
  await c.check(long, 2);
});
test("[SESSION-04] Повтор из настроек", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.click(settings);
  await s.fail(u, "logout");
  await u.click(logout);
  await u.see(/Не удалось выйти/);
  await u.see(s.email);
  await s.clear();
  await u.page.reload();
  await u.check(sleep);
  if (!s.proto) await s.control.completion("list", u.client);
  await s.retryLogout(u);
});
test("[SESSION-05] Проверка после выхода", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await lost(s, u, "logout");
  await signedOut(u);
  await s.sent("logout", 1);
});
test("[SESSION-06] Нет связи при выходе", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await lost(s, u, "logout", true, "request");
  await u.see(/выход.*не подтверж|не удалось подтвердить выход/i);
  await expect(u.button(logout)).toBeEnabled();
  await u.absent(/Ты вышел/);
  await s.sent("logout", 1);
  await u.click(logout);
  await signedOut(u);
  await s.sent("logout", 2);
});
test("[ACCOUNT-01] Отмена в настройках", async ({ ui: u, scenario: s }) => {
  await s.seed(u, trio);
  await u.now(2);
  await u.recorded(2);
  await s.advance(day);
  await u.now(2);
  await u.recorded(2);
  await u.now();
  await u.recorded();
  await s.advance(day);
  await u.score("1 из 2");
  await u.score("2 из 2", 1);
  await u.score("0 из 2", 2);
  await s.clear();
  await u.click(settings);
  await u.see(s.email);
  await u.click(removeAccount);
  await u.click("Отмена");
  await u.click("Сегодня");
  await u.page.reload();
  await u.checkAll(trio);
  await u.score("1 из 2");
  await u.score("2 из 2", 1);
  await u.score("0 из 2", 2);
  await s.sent("delete", 0);
});
test("[ACCOUNT-02] Удаление при отсчёте", async ({ ui: u, scenario: s }) => {
  const email = unique();
  await s.login(u, email);
  await u.create(sugar);
  await u.now();
  await u.recorded();
  await s.advance(day);
  await u.exit();
  await s.seed(u);
  await u.now();
  await u.recorded();
  await s.advance(day);
  const b = await s.second(u);
  await b.edit();
  const back = s.proto ? () => b.page.bringToFront() : await background(b.page);
  await u.page.bringToFront();
  await s.clear();
  await u.press(mark);
  await s.advance(4000);
  await u.remaining(6);
  await remove(u);
  await signedOut(u);
  await back();
  await signedOut(b);
  await u.page.bringToFront();
  await s.sent("episode", 0);
  await s.login(u);
  await u.see("Пока нет привычек");
  await s.advance(11000);
  await u.page.reload();
  await u.list([]);
  await u.exit();
  await s.login(u, email);
  await u.check(sugar);
  await u.score("1 из 2");
  await s.sent("episode", 0);
});
test("[ACCOUNT-02] Неиспользованный код", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.now();
  await u.recorded();
  await s.advance(day);
  const other = await s.second(u);
  await s.advance(60000);
  const b = await s.fresh();
  await b.request(s.email);
  const code = await s.code(b);
  await s.clear();
  await u.press(mark);
  await s.advance(4000);
  await u.remaining(6);
  await remove(u);
  await signedOut(u);
  await b.enter(code);
  await b.see(/новый код/i);
  await s.denied(b);
  await s.sent("episode", 0);
  expect((await s.control.query("observe", { email: s.email })).sessions).toEqual([]);
  await other.page.reload();
  await signedOut(other);
  await s.advance(60000);
  await s.login(u);
  await u.see("Пока нет привычек");
});
test("[ACCOUNT-02] Поздний ответ эпизода", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  const b = await s.second(u);
  await s.hold("episode");
  await u.now();
  await s.control.count("episode", "committed", 1);
  await s.waitHeld("episode");
  await remove(u);
  await expect(u.email).toBeVisible();
  await s.lateEpisode(u);
  await u.absent(/Эпизод записан/);
  await u.list([]);
  await signedOut(u);
  await b.page.reload();
  await signedOut(b);
  await s.advance(60000);
  await s.login(u);
  await u.see("Пока нет привычек");
});
test("[ACCOUNT-03] Новое подтверждение аккаунта", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.fail(u, "delete");
  await s.clear();
  await remove(u);
  await expect(u.modal).toBeHidden();
  await u.see(/Не удалось удалить аккаунт/);
  await u.see(s.email);
  await u.page.reload();
  await u.check(sleep);
  await u.click(settings);
  await u.click(removeAccount);
  await u.click("Отмена");
  await s.sent("delete", 1);
});
test(
  "[ACCOUNT-04] Сверка после удаления аккаунта",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await s.seed(u);
    await lost(s, u, "delete");
    await signedOut(u);
    await s.sent("delete", 1);
  },
);
test(
  "[ACCOUNT-05] Обрыв после удаления аккаунта",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await s.seed(u);
    await lost(s, u, "delete", true);
    await expect(u.modal).toBeHidden();
    await u.see(/неизвест|не удалось подтвердить/i);
    await u.absent(/Аккаунт удалён/);
    await s.sent("delete", 1);
  },
);
test(
  "[ACCOUNT-05] Обрыв до удаления аккаунта",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    await s.seed(u);
    await lost(s, u, "delete", true, "request");
    await u.see(/неизвест|не удалось подтвердить/i);
    await u.absent(/Аккаунт удалён/);
    await u.page.reload();
    await u.check(sleep);
    await s.sent("delete", 1);
  },
);
