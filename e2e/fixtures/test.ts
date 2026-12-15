import { test as base, expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { tabBrowser, background } from "./tabs";
import { panelFlag, verifyMail, type Target } from "./protocol";
import { randomUUID } from "node:crypto";
import { Controls, type Operation } from "./controls";
import { Screen, type Habit, sleep } from "./ui";
import { address, deliveries, digits, latest, mailbox } from "./mail";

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
function modeFor(info: TestInfo): Target["mode"] {
  if (info.project.name !== "panel") return "product";
  if (info.title.startsWith("[DEMO-02]")) return "off";
  if (info.title.startsWith("[DEMO-03]")) return "prod";
  return "dev";
}
function target(info: TestInfo): Target {
  const mode = modeFor(info);
  const url = address(
    { off: "PANEL_OFF_URL", prod: "PROD_URL", product: "BASE_URL", dev: "BASE_URL" }[mode],
  );
  address("MAILPIT_URL");
  const build = process.env.E2E_BUILD;
  if (!build || !process.env.E2E_CONTROL_DIR) throw Error("Требуются E2E_CONTROL_DIR и E2E_BUILD");
  if (process.env.PROTOTYPE_URL && url === address("PROTOTYPE_URL")) throw Error("Адрес прототипа");
  const enabled = mode === "dev";
  const flag = panelFlag(mode, info.config.metadata.prodFlag);
  return {
    url,
    build,
    mode,
    panel: enabled,
    serverPanel: enabled,
    buildFlag: flag,
    runtimeFlag: flag,
  };
}
function noonZone() {
  const offset = new Date().getUTCHours() - 12;
  return offset === 0 ? "UTC" : "Etc/GMT" + (offset > 0 ? "+" : "") + offset;
}
export class Scenario {
  readonly control = new Controls();
  readonly browser: Browser;
  readonly url: string;
  readonly proto: boolean;
  readonly panel: boolean;
  readonly email = unique();
  readonly pages: Screen[] = [];
  readonly expectedMail = new Map<string, number>();
  readonly inbox = new Map<string, number>();
  readonly dialogs: string[] = [];
  readonly prototypeTraffic: string[] = [];
  readonly contexts = new Set<BrowserContext>();
  readonly zone: string;
  readonly deployment?: Target;
  readonly clocks = new Map<BrowserContext, number>();
  readonly codes = new Map<string, string>();
  time = instant(1);
  constructor(browser: Browser, info: TestInfo) {
    this.browser = browser;
    this.deployment = info.project.name === "prototype" ? undefined : target(info);
    this.url = this.deployment?.url ?? address("PROTOTYPE_URL");
    this.proto = info.project.name === "prototype";
    this.panel = info.title.startsWith("[DEMO-");
    this.zone = this.panel ? noonZone() : "Europe/Moscow";
  }
  async setup() {
    if (this.deployment) {
      await this.control.query("begin", {
        email: this.email,
        target: this.deployment,
        timezone: this.zone,
      });
      if (!this.panel) await this.control.query("time", { at: this.time });
    }
    return this.fresh();
  }
  async attach(page: Page) {
    this.contexts.add(page.context());
    const ui = new Screen(page);
    if (!this.proto) {
      await this.control.query("bind", { client: ui.client });
      await page.setExtraHTTPHeaders({ "X-E2E-Client": ui.client });
    }
    this.pages.push(ui);
    if (this.proto)
      page.on("request", (r) => {
        if (
          ["fetch", "xhr"].includes(r.resourceType()) ||
          !["GET", "OPTIONS", "HEAD"].includes(r.method())
        )
          this.prototypeTraffic.push(r.method());
      });
    page.on("dialog", async (dialog) => {
      this.dialogs.push(dialog.type());
      await dialog.accept();
    });
    if (!this.panel) await this.initClock(page);
    await zone(ui, this.zone);
    const response = await page.goto(this.url);
    this.verifyDocument(response);
    return ui;
  }
  verifyDocument(response: import("@playwright/test").Response | null) {
    if (this.deployment) {
      if (!response) throw Error("Нет ответа сборки");
      expect(response.ok()).toBe(true);
      expect(response.url()).toBe(this.url);
      expect(response.headers()["x-e2e-build"]).toBe(this.deployment.build);
      expect(response.headers()["x-e2e-mode"]).toBe(this.deployment.mode);
    }
  }
  async initClock(page: Page) {
    if (this.proto) {
      await page.clock.setFixedTime(this.time);
      return;
    }
    const previous = this.clocks.get(page.context());
    if (previous === undefined) {
      await page.clock.install({ time: this.time - 60000 });
      await page.clock.pauseAt(this.time);
    } else if (previous < this.time) await page.clock.fastForward(this.time - previous);
    this.clocks.set(page.context(), this.time);
  }
  async tick(page: Page, at: number) {
    const delta = at - this.clocks.get(page.context())!;
    if (delta > 0 && delta <= 11000) await page.clock.runFor(delta);
    else if (delta > 0) await page.clock.fastForward(delta);
    this.clocks.set(page.context(), at);
  }
  async at(at: number) {
    if (!this.proto) await this.control.query("time", { at });
    for (const context of this.contexts) {
      const page = context.pages()[0];
      if (!page) continue;
      if (this.proto) await page.clock.setFixedTime(at);
      else await this.tick(page, at);
    }
    this.time = at;
  }
  async advance(ms: number) {
    const target = this.time + ms;
    if (!this.proto && ms <= 11000) {
      const midnight = this.time + day - ((this.time + 3 * 3600000) % day);
      if (midnight < target) await this.at(midnight);
    }
    await this.at(target);
  }
  async away(u: Screen) {
    const show = await background(u.page);
    return async (hold = false, outcome = "ok") => {
      const before = this.proto
        ? 0
        : ((await this.control.query("observe")).events.at(-1)?.seq ?? 0);
      await show();
      if (this.proto) return;
      const event = hold
        ? await this.waitHeld("list")
        : await this.control.completion("list", u.client, "visible", outcome, before);
      expect(event.client).toBe(u.client);
      expect(event.cause).toBe("visible");
      expect(event.seq).toBeGreaterThan(before);
    };
  }
  async waitHeld(op: Operation) {
    return this.control.held(op, true);
  }
  async code(ui: Screen, email = this.email) {
    await expect(ui.code).toBeEditable();
    if (this.proto) return digits(await ui.text(/Тестовый код \d{6}/).innerText());
    const ids = await this.mailIds(email);
    expect(ids).toHaveLength((this.inbox.get(email) ?? 0) + 1);
    const m = await latest(ui.page, email, ids.at(-1)!);
    if (this.codes.get(email) === m.code)
      throw Error("Опыт непригоден — коды двух выпусков совпали");
    this.codes.set(email, m.code);
    this.inbox.set(email, ids.length);
    this.expectedMail.set(email, ids.length);
    return m.code;
  }
  async mailIds(email: string) {
    const { mail } = await this.control.query("observe", { settled: true });
    return mail.filter((m) => m.recipient === email).map((m) => m.id);
  }
  async letters(ui: Screen, count: number, email = this.email) {
    if (!this.proto) {
      const ids = await this.mailIds(email);
      expect(ids).toHaveLength(count);
      if (count) this.expectedMail.set(email, count);
      await deliveries(ui.page, email, ids);
    }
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
  async denied(ui: Screen) {
    const probe = await this.attach(await ui.page.context().newPage());
    try {
      if (!this.proto)
        await this.control.completion("session", probe.client, undefined, "anonymous");
      const before = this.proto
        ? 0
        : ((await this.control.query("observe")).events.at(-1)?.seq ?? 0);
      const response = await probe.page.reload();
      if (this.deployment) {
        this.verifyDocument(response);
        await this.control.completion("session", probe.client, undefined, "anonymous", before);
      }
      await expect(probe.email).toBeVisible();
      await expect(probe.page.getByRole("heading", { name: "Сегодня" })).toHaveCount(0);
    } finally {
      await probe.page.close();
      await ui.page.bringToFront();
    }
  }
  async fresh(timezone = this.zone) {
    const context = await this.browser.newContext({ locale: "ru-RU" });
    this.contexts.add(context);
    const screen = await this.attach(await context.newPage());
    if (timezone !== this.zone) await zone(screen, timezone);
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
    this.prototypeTraffic.length = 0;
    if (!this.proto) await this.control.reset();
  }
  async sent(op: Operation, n: number) {
    if (!this.proto) await this.control.count(op, "sent", n);
    else if (!n && ["episode", "episodeDelete", "details"].includes(op))
      expect(this.prototypeTraffic).toEqual([]);
  }
  async hold(op: Operation) {
    if (!this.proto) await this.control.hold(op);
  }
  async release(op: Operation) {
    if (!this.proto) {
      await this.waitHeld(op);
      await this.control.release(op);
    }
  }
  async observeSave(ui: Screen) {
    const finish = await ui.watchSuccess("episode", this.proto);
    await this.hold("episode");
    return async () => {
      if (!this.proto) {
        const held = await this.waitHeld("episode");
        expect(held.client).toBe(ui.client);
        await this.control.count("episode", "delivered", 0);
        await expect(
          ui.page.locator("[data-testid=episode-status]").filter({ visible: true }),
        ).toContainText("Сохраняем эпизод");
      } else {
        await expect(ui.page.locator(".pending:visible")).toHaveCount(0);
      }
      await finish();
      await this.release("episode");
    };
  }
  async deadline(
    u: Screen,
    remaining: number,
    index: number,
    habit: import("./protocol").RecordView | undefined,
    date: string,
  ) {
    await this.advance(remaining - 1);
    await u.remaining(1, index);
    await this.advance(1);
    await expect(u.action("Отменить", index)).toBeEnabled();
    await this.sent("episode", 0);
    await this.advance(1);
    await u.recorded(index);
    await this.sent("episode", 1);
    if (!this.proto) {
      expect((await this.control.events("episode", "sent"))[0]).toMatchObject({
        habit: habit!.id,
        client: u.client,
        owner: habit!.owner,
        at: this.time,
        clientAt: this.time,
        date,
      });
      expect((await this.control.histories(this.email))[index]).toEqual({
        ...habit,
        dates: [...habit!.dates, date],
      });
    }
  }
  async retryLogout(u: Screen) {
    const previous = this.proto
      ? []
      : (await this.control.query("observe", { email: this.email })).sessions;
    await u.exit();
    await u.page.reload();
    await expect(u.email).toBeVisible();
    if (!this.proto) {
      expect(previous).toHaveLength(1);
      const state = await this.control.query("observe", { email: this.email, settled: true });
      expect(state.sessions).not.toContain(previous[0]);
    }
  }
  async lateEpisode(u: Screen) {
    if (this.proto) return;
    const held = await this.control.held("episode");
    expect(held.client).toBe(u.client);
    expect(held.habit).toBeTruthy();
    const id = await this.control.release("episode");
    const delivered = await this.control.delivered(id);
    expect(delivered.outcome).toBe("ok");
    await this.advance(100);
    const data = await this.control.query("observe", { email: this.email });
    expect(data.habits).toEqual([]);
    expect(data.episodes).toEqual([]);
  }
  async verifyDeliveries() {
    const active = this.pages.find((ui) => !ui.page.isClosed());
    if (!active || !this.control.started) return;
    const { mail } = await this.control.query("observe", { settled: true });
    verifyMail(await mailbox(active.page), mail, this.expectedMail);
  }
  async end() {
    const results = await Promise.allSettled([this.verifyDeliveries()]);
    results.push(
      ...(await Promise.allSettled([...this.contexts].map((context) => context.close()))),
    );
    if (this.control.started)
      results.push(...(await Promise.allSettled([this.control.query("end").then(() => {})])));
    const errors = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    if (errors.length) throw new AggregateError(errors, "Не удалось закрыть окружение");
    expect(this.dialogs).toEqual([]);
  }
}
export async function withScenario(
  browser: Browser,
  info: TestInfo,
  use: (scenario: Scenario) => Promise<void>,
) {
  const scenario = new Scenario(browser, info);
  try {
    await use(scenario);
  } finally {
    await scenario.end();
  }
}
export const test = base.extend<{ scenario: Scenario; ui: Screen }>({
  scenario: async ({ browser }, use, info) => {
    const tabs = /^\[(LIST-0[2-5]|HABIT-05|PLAN-05|ACCOUNT-02|EPISODE-16)\]/.test(info.title)
      ? await tabBrowser()
      : undefined;
    try {
      await withScenario(tabs?.browser ?? browser, info, use);
    } finally {
      await tabs?.dispose();
    }
  },
  ui: async ({ scenario }, use) => {
    await use(await scenario.setup());
  },
});
const sessions = new WeakMap<Page, import("@playwright/test").CDPSession>();
export async function zone(ui: Screen, timezoneId: string) {
  const cdp = sessions.get(ui.page) ?? (await ui.page.context().newCDPSession(ui.page));
  sessions.set(ui.page, cdp);
  await cdp.send("Emulation.setTimezoneOverride", { timezoneId });
  await ui.page.bringToFront();
}
