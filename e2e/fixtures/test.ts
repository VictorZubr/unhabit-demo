import { test as base, expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Controls, type Operation } from "./controls";
import { Screen, type Habit, sleep } from "./ui";
import { address, deliveries, digits, latest } from "./mail";

export { expect };
export * from "./ui";
const failures = {
  send: "Отправка кода",
  list: "Загрузка привычек",
  create: "Создание привычки",
  edit: "Редактирование привычки",
  episode: "Сохранение эпизода",
  remove: "Удаление привычки",
  logout: "Выход из аккаунта",
  delete: "Удаление аккаунта",
};
export const day = 86400000;
export const instant = (date: number, hour = 12, min = 0, sec = 0) =>
  Date.UTC(2026, 0, date, hour - 3, min, sec);
export const unique = () => "qa-" + randomUUID() + "@example.com";
function target(info: TestInfo) {
  if (info.project.name === "prototype") return address("PROTOTYPE_URL");
  const app = address("BASE_URL");
  address("MAILPIT_URL");
  if (process.env.PROTOTYPE_URL && app === address("PROTOTYPE_URL"))
    throw Error("Адрес приложения совпадает с адресом прототипа");
  if (info.project.name !== "panel") return app;
  if (info.title.startsWith("[DEMO-02]")) return address("PANEL_OFF_URL");
  if (info.title.startsWith("[DEMO-03]")) return address("PROD_URL");
  return app;
}
export class Scenario {
  readonly control = new Controls();
  readonly browser: Browser;
  readonly url: string;
  readonly proto: boolean;
  readonly panel: boolean;
  readonly email = unique();
  readonly pages: Screen[] = [];
  readonly inbox = new Map<string, string>();
  readonly dialogs: string[] = [];
  readonly writes: string[] = [];
  time = instant(1);
  constructor(browser: Browser, info: TestInfo) {
    this.browser = browser;
    this.url = target(info);
    this.proto = info.project.name === "prototype";
    this.panel = info.title.startsWith("[DEMO-");
  }
  async setup(page: Page) {
    if (!this.proto && process.env.E2E_CONTROL_DIR) {
      await this.control.query("begin", { email: this.email, url: this.url });
      if (!this.panel) await this.control.query("time", { at: this.time });
    }
    return this.attach(page);
  }
  async attach(page: Page) {
    const ui = new Screen(page);
    this.pages.push(ui);
    page.on("dialog", async (dialog) => {
      this.dialogs.push(dialog.type());
      await dialog.accept();
    });
    page.on("request", (req) => {
      if (!["GET", "OPTIONS", "HEAD"].includes(req.method())) this.writes.push(req.method());
    });
    if (!this.panel && (this.proto || process.env.E2E_CONTROL_DIR)) await this.initClock(page);
    if (!this.panel) await zone(ui, "Europe/Moscow");
    await page.goto(this.url);
    return ui;
  }
  async initClock(page: Page) {
    if (this.proto) {
      await page.clock.setFixedTime(this.time);
      return;
    }
    if (
      this.pages.some((other) => other.page !== page && other.page.context() === page.context())
    ) {
      await page.clock.fastForward(this.time - (await page.evaluate(() => Date.now())));
      return;
    }
    await page.clock.install({ time: this.time - 60000 });
    await page.clock.pauseAt(this.time);
  }
  async at(at: number) {
    if (!this.proto) await this.control.query("time", { at });
    for (const { page } of this.pages) {
      if (page.isClosed()) continue;
      if (this.proto) await page.clock.setFixedTime(at);
      else await page.clock.fastForward(at - this.time);
    }
    this.time = at;
  }
  async advance(ms: number) {
    await this.at(this.time + ms);
  }
  async code(ui: Screen, email = this.email) {
    if (this.proto) return digits(await ui.text(/Тестовый код \d{6}/).innerText());
    const m = await latest(ui.page, email, this.inbox.get(email));
    this.inbox.set(email, m.id);
    return m.code;
  }
  async letters(ui: Screen, count: number, email = this.email) {
    if (!this.proto) await deliveries(ui.page, email, count);
  }
  async login(ui: Screen, email = this.email) {
    await ui.request(email);
    await ui.enter(await this.code(ui, email));
    await expect(ui.page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
  }
  async seed(ui: Screen, habits: Habit[] = [sleep]) {
    await this.login(ui);
    for (const h of habits) await ui.create(h);
  }
  async fresh(timezone = "Europe/Moscow") {
    const context = await this.browser.newContext({ locale: "ru-RU" });
    const screen = await this.attach(await context.newPage());
    if (timezone !== "Europe/Moscow") await zone(screen, timezone);
    return screen;
  }
  async second(ui: Screen, email = this.email, zone = "Europe/Moscow") {
    if (this.proto) return this.attach(await ui.page.context().newPage());
    await this.advance(60000);
    const other = await this.fresh(zone);
    await this.login(other, email);
    return other;
  }
  async fail(ui: Screen, operation: keyof typeof failures) {
    if (this.proto) await ui.failure(failures[operation]);
    else await this.control.query("reject", { operation });
  }
  async clear() {
    this.writes.length = 0;
    if (!this.proto) await this.control.reset();
  }
  async sent(op: Operation, n: number) {
    if (!this.proto) await this.control.count(op, "sent", n);
  }
  async hold(op: Operation) {
    if (!this.proto) await this.control.hold(op);
  }
  async release(op: Operation) {
    if (!this.proto) await this.control.release(op);
  }
  async end() {
    for (const context of new Set(this.pages.map((s) => s.page.context()))) await context.close();
    if (!this.proto && process.env.E2E_CONTROL_DIR) await this.control.query("end");
    expect(this.dialogs).toEqual([]);
  }
}
export const test = base.extend<{ scenario: Scenario; ui: Screen }>({
  scenario: async ({ browser }, use, info) => {
    const scenario = new Scenario(browser, info);
    try {
      await use(scenario);
    } finally {
      await scenario.end();
    }
  },
  ui: async ({ page, scenario }, use) => {
    await use(await scenario.setup(page));
  },
});
const sessions = new WeakMap<Page, import("@playwright/test").CDPSession>();
export async function zone(ui: Screen, timezoneId: string) {
  const cdp = sessions.get(ui.page) ?? (await ui.page.context().newCDPSession(ui.page));
  sessions.set(ui.page, cdp);
  await cdp.send("Emulation.setTimezoneOverride", { timezoneId });
  await ui.page.bringToFront();
}
