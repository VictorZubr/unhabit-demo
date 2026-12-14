import {
  test,
  expect,
  settings,
  logout,
  removeAccount,
  mark,
  sleep,
  sugar,
  news,
  trio,
  day,
  unique,
  Screen,
  Scenario,
} from "../../fixtures/test";
import { chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function reopen(s: Scenario, dir: string) {
  const context = await chromium.launchPersistentContext(dir, { locale: "ru-RU" });
  return s.attach(context.pages()[0]);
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
async function lost(
  s: Scenario,
  u: Screen,
  op: "logout" | "delete",
  unknown = false,
  point: "request" | "response" = "response",
) {
  await u.click(settings);
  await s.clear();
  await s.control.lose(op, point);
  if (unknown) await s.control.lose("session", "request");
  if (op === "delete") {
    await u.click(removeAccount);
    await u.confirm();
  } else await u.click(logout);
  await s.sent("session", 1);
  await s.control.count(op, "committed", point === "response" ? 1 : 0);
  await s.control.count(op, "lost", 1);
  await s.control.count("session", unknown ? "lost" : "delivered", 1);
  await s.control.sequence(op, "session", point, unknown);
  await s.sent(op, 1);
}
test("[SESSION-01] Возврат через 31 день", async ({ ui: u, scenario: s }) => {
  await expect(u.email).toBeVisible();
  const dir = await mkdtemp(join(tmpdir(), "unhabit-"));
  try {
    const a = await reopen(s, dir);
    await s.seed(a, [["Чтение", "Экран", "Книга"]]);
    await a.page.context().close();
    await s.advance(31 * day);
    const b = await reopen(s, dir);
    await b.list(["Чтение"]);
    await s.letters(b, 1);
    await b.page.context().close();
  } finally {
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
    await b.page.reload();
    await b.check(sleep);
  }
});
test("[SESSION-03] Три плана в чистом профиле", async ({ ui: u, scenario: s }) => {
  await s.seed(u, trio);
  await u.exit();
  await s.advance(60000);
  const b = s.proto ? u : await s.fresh();
  await s.login(b);
  await b.checkAll([sleep, sugar, news]);
});
test("[SESSION-04] Повтор из настроек", async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await u.click(settings);
  await s.fail(u, "logout");
  await u.click(logout);
  await u.see(/Не удалось выйти/);
  await u.see(s.email);
  await u.page.reload();
  await u.check(sleep);
  await u.exit();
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
});
test("[ACCOUNT-01] Отмена в настройках", async ({ ui: u, scenario: s }) => {
  await s.seed(u, trio);
  await u.now();
  await u.recorded();
  await s.advance(day);
  await s.clear();
  await u.click(settings);
  await u.see(s.email);
  await u.click(removeAccount);
  await u.click("Отмена");
  await u.click("Сегодня");
  await u.page.reload();
  await u.checkAll(trio);
  await u.score("0 из 1");
  await u.score("1 из 1", 1);
  await u.score("1 из 1", 2);
  await s.sent("delete", 0);
});
test("[ACCOUNT-02] Удаление при отсчёте", async ({ ui: u, scenario: s }) => {
  const email = unique();
  await s.login(u, email);
  await u.create(sugar);
  await u.exit();
  await s.seed(u);
  await u.now();
  await u.recorded();
  await s.advance(day);
  const b = await s.second(u);
  await b.edit();
  await u.press(mark);
  await remove(u);
  await signedOut(u);
  await b.page.bringToFront();
  await signedOut(b);
  await s.login(u);
  await u.see("Пока нет привычек");
  await s.advance(11000);
  await u.page.reload();
  await u.list([]);
  await u.exit();
  await s.login(u, email);
  await u.check(sugar);
  await u.score("1 из 1");
});
test("[ACCOUNT-02] Неиспользованный код", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  await s.seed(u);
  await s.advance(60000);
  const b = await s.fresh();
  await b.request(s.email);
  const code = await s.code(b);
  await remove(u);
  await signedOut(u);
  await b.enter(code);
  await b.see(/новый код/i);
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
  await remove(u);
  await expect(u.email).toBeVisible();
  await s.release("episode");
  await signedOut(u);
  await b.page.bringToFront();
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
