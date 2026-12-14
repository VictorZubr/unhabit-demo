import { expect, type Page, type Locator } from "@playwright/test";
export type Habit = [string, string, string];
export const sleep: Habit = ["Сон", "Открыл ленту", "Книга"];
export const sugar: Habit = ["Сахар", "Съел конфету", "Чай"];
export const news: Habit = ["Новости", "Открыл канал", "Прогулка"];
export const updated: Habit = ["Отдых", "Экран", "Вода"];
export const trio = [sleep, sugar, news];
export const tomorrow = "Первый результат появится завтра";
export const send = "Записать сейчас";
export const mark = "Оступился";
export const save = "Сохранить изменения";
export const create = "Создать привычку";
export const add = "Добавить привычку";
export const logout = "Выйти из аккаунта";
export const removeAccount = "Удалить аккаунт";
export const settings = "Настройки";
export const retry = "Повторить";
export class Screen {
  readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  button(name: string | RegExp) {
    return this.page.getByRole("button", { name, exact: typeof name === "string" });
  }
  async click(name: string | RegExp) {
    await this.button(name).click();
  }
  text(text: string | RegExp) {
    return this.page.getByText(text, { exact: typeof text === "string" }).filter({ visible: true });
  }
  async see(text: string | RegExp) {
    await expect(this.text(text)).toBeVisible();
  }
  async absent(text: string | RegExp) {
    await expect(this.text(text)).toHaveCount(0);
  }
  get rows() {
    return this.page.getByRole("listitem");
  }
  row(i = 0) {
    return this.rows.nth(i);
  }
  get modal() {
    return this.page.getByRole("dialog");
  }
  async confirm() {
    await this.modal.getByRole("button", { name: /^(Удалить|Сбросить)/ }).click();
  }
  action(name: string, i = 0) {
    return this.row(i).getByRole("button", { name: new RegExp("^" + name) });
  }
  async press(name: string, i = 0) {
    await this.action(name, i).click();
  }
  async now(i = 0) {
    await this.press(mark, i);
    await this.press(send, i);
  }
  async recorded(i = 0) {
    await expect(this.row(i).getByText("Эпизод отмечен", { exact: true })).toBeVisible();
  }
  async ready(i = 0) {
    await expect(this.action(mark, i)).toBeEnabled();
  }
  async score(result: string, i = 0) {
    await expect(this.row(i)).toContainText(result, { useInnerText: true });
  }
  async remaining(seconds: number, i = 0) {
    await expect(this.row(i)).toContainText(new RegExp("\\b" + seconds + " с(?:\\s|$)"), {
      useInnerText: true,
    });
  }
  async list(names: string[]) {
    await expect(this.rows).toHaveCount(names.length);
    await expect(this.rows.getByRole("heading")).toHaveText(names);
  }
  fields() {
    return [/^Название привычки/, /^Что считать эпизодом/, /^Мой план/].map((name) =>
      this.page.getByRole("textbox", { name }),
    );
  }
  async fill(values: Habit) {
    for (const [i, input] of this.fields().entries()) await input.fill(values[i]);
  }
  async values(values: Habit) {
    for (const [i, input] of this.fields().entries()) await expect(input).toHaveValue(values[i]);
  }
  async start(values: Habit) {
    await this.click(add);
    await this.see("Новая привычка");
    await this.fill(values);
  }
  async create(values: Habit) {
    await this.start(values);
    await this.click(create);
    await expect(this.rows.last().getByRole("heading")).toHaveText(values[0]);
  }
  async open(i = 0) {
    await this.press("Открыть план", i);
  }
  async details(values: Habit) {
    for (const value of values)
      await expect(this.modal.getByText(value, { exact: true })).toBeVisible();
  }
  async check(values: Habit, i = 0) {
    await this.open(i);
    await this.details(values);
    await this.click("Понятно");
  }
  async checkAll(values: Habit[]) {
    await this.list(values.map((h) => h[0]));
    for (const [i, value] of values.entries()) await this.check(value, i);
  }
  async edit(i = 0) {
    await this.open(i);
    await this.click("Изменить привычку");
  }
  async change(values: Habit, i = 0) {
    await this.edit(i);
    await this.fill(values);
    await this.click(save);
    await expect(this.modal).toBeHidden();
  }
  async remove(i = 0) {
    await this.press("Удалить привычку", i);
    await this.confirm();
  }
  async exit() {
    await this.click(settings);
    await this.click(logout);
    await expect(this.email).toBeVisible();
  }
  get email() {
    return this.page.getByRole("textbox", { name: "Электронная почта" });
  }
  get code() {
    return this.page.getByRole("textbox", { name: "Код из письма" });
  }
  get resend() {
    return this.button(/^Отправить код ещё раз/);
  }
  async request(email: string) {
    await this.email.fill(email);
    await this.click("Получить код");
  }
  async enter(code: string) {
    await this.code.fill(code);
    await this.click("Войти");
  }
  async panel() {
    await this.click(/^Демо/);
  }
  async command(name: string) {
    await this.panel();
    await this.click(name);
  }
  async failure(name: string) {
    await this.panel();
    await this.page.getByLabel("Ошибка следующей операции").selectOption({ label: name });
    await this.click("Закрыть панель");
  }
  async sample(history: RegExp, three = false) {
    await this.panel();
    const label = await this.page.getByRole("option", { name: history }).textContent();
    await this.page.getByLabel("История примера").selectOption({ label: label! });
    await this.page.getByRole("checkbox", { name: /три привычки/ }).setChecked(three);
    await this.click("Загрузить пример");
    await expect(this.rows).toHaveCount(three ? 3 : 1);
  }
}
export async function visibleLines(locator: Locator) {
  return locator.evaluate(
    (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
  );
}
