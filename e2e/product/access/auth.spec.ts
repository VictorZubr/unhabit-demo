import { test, expect, Screen, Scenario, unique, settings } from "../../fixtures/test";
async function issue(s: Scenario, u: Screen) {
  await u.request(s.email);
  return s.code(u);
}
function wrong(code: string) {
  return code === "111111" ? "222222" : "111111";
}
async function attempts(u: Screen, n: number) {
  await u.see(new RegExp("Осталось попыток.*" + n + "$"));
}
async function exhaust(u: Screen, code: string) {
  for (const left of [4, 3, 2, 1]) {
    await u.enter(wrong(code));
    await attempts(u, left);
  }
  await u.enter(wrong(code));
  await u.see(/Попытки закончились/);
}
async function entered(u: Screen) {
  await expect(u.page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
}
async function revisit(s: Scenario, u: Screen) {
  const code = await issue(s, u);
  await u.enter(wrong(code));
  await u.enter(wrong(code));
  await s.advance(20000);
  await u.page.reload();
  await expect(u.email).toBeVisible();
  await u.request(s.email);
  await expect(u.resend).toContainText("40 с");
  await attempts(u, 3);
  await s.letters(u, 1);
  return code;
}
test("[AUTH-01] Исправление адреса", async ({ ui: u, scenario: s }) => {
  await u.request("user@");
  await u.see(/Укажи адрес/);
  await expect(u.email).toBeEditable();
  await s.sent("send", 0);
  await u.request(s.email);
  await s.letters(u, 1);
});
test("[AUTH-02] Первое письмо", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.letters(u, 1);
  if (!s.proto) expect((await u.page.locator("body").innerText()).includes(code)).toBe(false);
  await u.enter(code);
  await entered(u);
  await u.see("Пока нет привычек");
  await u.list([]);
  await expect(u.button("Добавить привычку")).toBeEnabled();
  await u.click(settings);
  await u.see(s.email);
});
test("[AUTH-03] Счётчик после ошибок формата", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  for (const value of ["", "12345", "abcdef", "1234567"]) {
    await u.enter(value);
    await u.see(/Введи шесть цифр/);
    await attempts(u, 5);
  }
  await u.enter(wrong(code));
  await attempts(u, 4);
  await u.page.reload();
  await u.request(s.email);
  await attempts(u, 4);
});
test("[AUTH-04] Пятый промах", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await exhaust(u, code);
  await u.enter(code);
  await u.see(/Запроси новый код/);
  await s.advance(60000);
  await u.resend.click();
  const next = await s.code(u);
  await attempts(u, 5);
  await u.enter(wrong(next));
  await attempts(u, 4);
  await u.enter(next);
  await entered(u);
});
test("[AUTH-05] Вход до истечения", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.advance(599999);
  await u.enter(code);
  await entered(u);
  await s.letters(u, 1);
  if (!s.proto) expect((await s.control.events("login", "received")).at(-1)?.at).toBe(s.time);
});
test("[AUTH-06] Истечение и замена", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.advance(600000);
  await u.enter(code);
  await u.see(/Срок действия кода истёк/);
  await u.resend.click();
  await u.enter(await s.code(u));
  await s.letters(u, 2);
  await entered(u);
});
test("[AUTH-07] Два экрана одного кода", { tag: "@server" }, async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  const b = await s.fresh();
  await b.request(s.email);
  await expect(b.code).toBeVisible();
  await u.enter(code);
  await entered(u);
  await b.enter(code);
  await b.see(/новый код/i);
  await b.page.reload();
  await expect(b.email).toBeVisible();
  await s.letters(u, 1);
});
test("[AUTH-08] Две ошибки до обновления", async ({ ui: u, scenario: s }) => {
  const code = await revisit(s, u);
  await u.enter(code);
  await entered(u);
});
test("[AUTH-08] Срок после повторного ввода почты", async ({ ui: u, scenario: s }) => {
  const code = await revisit(s, u);
  await s.advance(580000);
  await u.enter(code);
  await u.see(/Срок действия кода истёк/);
  await s.letters(u, 1);
});
test("[AUTH-09] Возврат с действующим кодом", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  const context = u.page.context();
  const fresh = await context.newPage();
  await u.page.close();
  await s.advance(90000);
  const b = await s.attach(fresh);
  await b.request(s.email);
  await expect(b.resend).toBeEnabled();
  await b.enter(code);
  await entered(b);
  await s.letters(b, 1);
});
test("[AUTH-10] Граница повторной отправки", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.advance(59000);
  await expect(u.resend).toBeDisabled();
  await expect(u.resend).toContainText("через 1 с");
  await s.letters(u, 1);
  await s.advance(1000);
  await u.resend.click();
  const next = await s.code(u);
  await u.enter(code);
  await u.see(/Код не подошёл/);
  await u.enter(next);
  await entered(u);
  await s.letters(u, 2);
});
test("[AUTH-11] Смена получателя", async ({ ui: u, scenario: s }) => {
  const b = unique();
  await s.seed(u, [["А", "Экран", "Чай"]]);
  await u.exit();
  await s.login(u, b);
  await u.create(["Б", "Канал", "Вода"]);
  await u.exit();
  await s.advance(60000);
  await issue(s, u);
  await u.click("Изменить почту");
  await s.login(u, b);
  await s.letters(u, 2, b);
  await s.letters(u, 2);
  await u.checkAll([["Б", "Канал", "Вода"]]);
  await u.click(settings);
  await u.see(b);
});
test("[AUTH-12] Повтор после сбоя почты", async ({ ui: u, scenario: s }) => {
  await s.fail(u, "send");
  await u.request(s.email);
  await u.see(/Не удалось отправить/);
  await expect(u.email).toHaveValue(s.email);
  await s.letters(u, 0);
  await issue(s, u);
  await s.letters(u, 1);
});
test("[AUTH-13] Неудачная замена", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.advance(60000);
  await s.fail(u, "send");
  await u.resend.click();
  await u.see(/Не удалось отправить/);
  await s.letters(u, 1);
  await u.enter(code);
  await expect(u.resend).toBeEnabled();
  await u.resend.click();
  await u.enter(await s.code(u));
  await entered(u);
  await s.letters(u, 2);
});
test(
  "[AUTH-13] Погашение при принятии замены",
  { tag: "@server" },
  async ({ ui: u, scenario: s }) => {
    const code = await issue(s, u);
    const b = await s.fresh();
    await b.request(s.email);
    await s.advance(60000);
    await s.clear();
    await s.hold("send");
    await s.fail(u, "send");
    await u.resend.click();
    await s.control.count("send", "held", 1);
    await b.enter(code);
    await b.see(/новый код/i);
    await s.release("send");
    await u.see(/Не удалось отправить/);
    await expect(u.resend).toBeEnabled();
  },
);
test("[AUTH-14] Остаток после блокировки", async ({ ui: u, scenario: s }) => {
  const code = await issue(s, u);
  await s.advance(30000);
  await exhaust(u, code);
  await u.click("Изменить почту");
  await u.request(s.email);
  await expect(u.resend).toContainText("30 с");
  await s.letters(u, 1);
  await s.advance(29000);
  await expect(u.resend).toBeDisabled();
  await s.advance(1000);
  await expect(u.resend).toBeEnabled();
});
