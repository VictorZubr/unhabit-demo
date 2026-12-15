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
export function episodeStarts(scope: Page | Locator) {
  const name = /^(?:Оступился|Отметить ещё раз|Повторить отметку|Записать ещё раз)/i;
  return scope
    .locator(".mark,[data-testid=episode-mark],[data-testid=episode-retry]")
    .or(scope.getByRole("button", { name }))
    .or(scope.getByRole("link", { name }))
    .or(scope.locator("button,a,[role=button],[role=link]").filter({ hasText: name }))
    .filter({ visible: true });
}
export const save = "Сохранить изменения";
export const create = "Создать привычку";
export const add = "Добавить привычку";
export const logout = "Выйти из аккаунта";
export const removeAccount = "Удалить аккаунт";
export const settings = "Настройки";
export const retry = "Повторить";
export const requiredErrors: Habit = [
  "Дай привычке название.",
  "Опиши, какое действие будешь отмечать.",
  "Запиши, что сделаешь вместо привычного действия.",
];
export class Screen {
  readonly page: Page;
  readonly client = crypto.randomUUID();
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
  private episodeButtons(name: string, i: number) {
    const row = this.row(i);
    if (name === mark) return episodeStarts(row);
    const selector =
      name === send
        ? ".save-mark,[data-testid=episode-send]"
        : ".cancel-mark,[data-testid=episode-cancel]";
    const byText = row.locator("button,[role=button]").filter({ hasText: new RegExp("^" + name) });
    return row.locator(selector).or(this.action(name, i)).or(byText).filter({ visible: true });
  }
  async blocked(name: string, i = 0) {
    const candidates =
      name === mark && (await this.rows.count()) === 1
        ? episodeStarts(this.page)
        : this.episodeButtons(name, i);
    for (const button of await candidates.all()) {
      if (await button.evaluate((el) => el.matches(":disabled"))) continue;
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await this.probeDisabled(button, i);
    }
  }
  private async probeDisabled(button: Locator, i: number) {
    const state = async () => ({
      row: await this.row(i).innerText(),
      actions: await this.page
        .locator(
          "button,a,[role=button],[role=link],[role=dialog],dialog,[role=alert],[role=status],.pending,[data-testid=episode-status]",
        )
        .filter({ visible: true })
        .evaluateAll((nodes) =>
          nodes.map((el) => [el.tagName, el.getAttribute("aria-label"), el.textContent?.trim()]),
        ),
      url: this.page.url(),
    });
    const before = await state();
    const unchanged = async (input: string) => {
      expect(await state(), "Заблокированная команда изменила экран — " + input).toEqual(before);
    };
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    await this.page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await unchanged("мышь");
    for (const key of ["Enter", "Space"]) {
      await button.focus();
      if (await button.evaluate((el) => document.activeElement === el))
        await this.page.keyboard.press(key);
      await unchanged(key);
    }
  }
  async watchSuccess(kind: "remove" | "episode", prototype = false) {
    const handle = await this.page.evaluateHandle(
      ({ kind, prototype }) => {
        let premature = false,
          savingSeen = false;
        const episodeSuccess = (text: string) => {
          const success = /Эпизод записан|Эпизод отмечен/.test(text);
          const saving = /Сохраняем эпизод/.test(text);
          const invalid = success && (!prototype || !savingSeen || saving);
          savingSeen ||= saving;
          return invalid;
        };
        const check = () => {
          const text = document.body.innerText;
          if (kind === "remove") return /Привычка удалена|удалена привычка/i.test(text);
          return episodeSuccess(text);
        };
        const observer = new MutationObserver(() => {
          premature ||= check();
        });
        observer.observe(document.body, {
          attributes: true,
          childList: true,
          subtree: true,
          characterData: true,
        });
        return () => {
          observer.disconnect();
          return premature || check() || (prototype && !savingSeen);
        };
      },
      { kind, prototype },
    );
    return async () => {
      expect(await handle.evaluate((stop) => stop()), "Преждевременный успех").toBe(false);
      await handle.dispose();
    };
  }
  async recorded(i = 0) {
    await expect(this.row(i).getByText("Эпизод отмечен", { exact: true })).toBeVisible();
    await this.blocked(mark, i);
  }
  async ready(i = 0) {
    await this.action(mark, i).click({ trial: true });
    await expect(
      this.row(i)
        .getByText(/Эпизод отмечен|будет записан|Сохраняем эпизод/)
        .filter({ visible: true }),
    ).toHaveCount(0);
  }
  async score(result: string, i = 0) {
    const field = this.row(i).locator(".result, [data-testid=progress]");
    await expect(field).toBeVisible();
    if (result === tomorrow) await expect(field).toHaveText(result);
    else
      await expect(field).toHaveText(new RegExp("^(?:Дни без отметок · )?" + result + "$"), {
        useInnerText: true,
      });
    await exposedText(field);
    await unclippedResult(field);
  }
  async status(result: string, i = 0) {
    await expect(
      this.row(i)
        .locator(".pending, .unavailable, [data-testid=episode-status]")
        .filter({ visible: true }),
    ).toContainText(result);
  }
  async preview(plan: string, i = 0) {
    const p = this.row(i).locator(".preview, [data-testid=preview]");
    await expect(p).toBeVisible();
    const value = (await p.innerText()).trim();
    if (value !== plan) {
      const prefix = value.replace(/(?:…|\.\.\.)$/, "").trimEnd();
      expect(prefix.length).toBeGreaterThan(0);
      expect(plan.length).toBeGreaterThan(40);
      expect(plan.startsWith(prefix)).toBe(true);
    }
    await exposedText(p, plan.length > 40);
    if (plan.length <= 40) await fits(p);
    else expect(await visibleLines(p)).toBeLessThan(2.05);
    return p;
  }
  async remaining(seconds: number, i = 0) {
    const label = this.row(i).locator(".pending span, [data-testid=episode-countdown]");
    await expect(label).toBeVisible();
    await expect(label).toHaveText(
      new RegExp("^Эпизод за (сегодня|вчера) будет записан через " + seconds + " с$"),
      { useInnerText: true },
    );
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
  async errors(expected: Habit) {
    for (const [i, field] of this.fields().entries()) {
      const error = expected[i];
      if (error) {
        await expect(field).toHaveAccessibleDescription(
          new RegExp(error.replace(".", "\\.") + "$"),
        );
        await expect(field).toHaveAttribute("aria-invalid", "true");
        await this.see(error);
      } else {
        await expect(field).toHaveAccessibleDescription(
          /^(?!.*(?:Максимум|Дай привычке|Опиши,|Запиши,)).*$/,
        );
        await expect(field).not.toHaveAttribute("aria-invalid", "true");
      }
    }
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
    await expect(this.rows).toHaveCount(0);
    await expect(this.page.getByRole("heading", { name: "Сегодня", exact: true })).toBeHidden();
    await expect(this.button(add)).toBeHidden();
    await this.absent("Пока нет привычек");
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
    await expect(this.modal.getByRole("heading", { name: values[0], exact: true })).toBeVisible();
    for (const [label, value] of [
      ["Что считать эпизодом", values[1]],
      ["Мой план", values[2]],
    ]) {
      const content = this.modal
        .getByRole("heading", { name: label, exact: true })
        .locator("xpath=following-sibling::*[1]");
      await expect(content).toBeVisible();
      await expect(content).toHaveText(value, { useInnerText: true });
      await fits(content);
      await exposedText(content);
    }
  }
  async check(values: Habit, i = 0) {
    await this.preview(values[2], i);
    await this.open(i);
    await this.details(values);
    await this.click("Понятно");
  }
  async checkAll(values: Habit[]) {
    await this.list(values.map((h) => h[0]));
    for (const [i, value] of values.entries()) await this.preview(value[2], i);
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
  async closeTab() {
    await Promise.all([
      this.page.waitForEvent("close"),
      this.page.close({ runBeforeUnload: true }),
    ]);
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
async function unclippedResult(field: Locator) {
  const clipped = await field.evaluate(async (el) => {
    // Chromium учитывает область просмотра, overflow и clip-path предков текста.
    const visibleBox = (parent: Element) =>
      new Promise<DOMRectReadOnly>((resolve) => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect();
          resolve(entry.intersectionRect);
        });
        observer.observe(parent);
      });
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      const box = await visibleBox(node.parentElement!);
      const outside = (line: DOMRect) =>
        line.left < box.left - 1 ||
        line.right > box.right + 1 ||
        line.top < box.top - 1 ||
        line.bottom > box.bottom + 1;
      if (lines.some(outside)) return node.textContent;
    }
    return null;
  });
  expect(clipped, "Обрезан текст результата").toBeNull();
}
async function exposedText(locator: Locator, preview = false) {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toBeInViewport();
  expect(
    await locator.evaluate((el, shortened) => {
      const rendered = (node: Node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length > 0;
      };
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) =>
          node.textContent?.trim() && (!shortened || rendered(node))
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP,
      });
      const ctx = document.createElement("canvas").getContext("2d")!;
      const visibleColor = (color: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[3] > 0;
      };
      const visibleNode = (node: Node) => {
        const parent = node.parentElement!;
        const style = getComputedStyle(parent);
        const range = document.createRange();
        range.selectNodeContents(node);
        return (
          parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          visibleColor(style.color) &&
          visibleColor(style.webkitTextFillColor) &&
          Array.from(range.getClientRects()).some((r) => r.height > 0 && r.width > 0)
        );
      };
      const nodes: Node[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
      if (!nodes.length || !nodes.every(visibleNode)) return false;
      const exposedStart = (node: Node) => {
        const text = node.parentElement!;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getClientRects()[0];
        if (!rect || Math.min(rect.width, rect.height) <= 0) return false;
        const overlay = el.closest("li, [role=listitem]")?.querySelector(".open-plan");
        const hit = document.elementFromPoint(
          rect.left + Math.min(4, rect.width / 2),
          rect.top + rect.height / 2,
        );
        return !!hit && [text, overlay].includes(hit);
      };
      return exposedStart(nodes[0]);
    }, preview),
  ).toBe(true);
}
export async function fits(locator: Locator) {
  expect(
    await locator.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return (
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1 &&
        Array.from(range.getClientRects()).every(
          (r) => r.left >= rect.left - 1 && r.right <= rect.right + 1,
        )
      );
    }),
  ).toBe(true);
}
export async function readable(locator: Locator) {
  await expect(locator).toBeInViewport();
  expect(
    await locator.evaluate((el) =>
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
    ),
  ).toBe(true);
  expect(
    await locator.evaluate((el) => {
      const dialog = document.querySelector("dialog[open]");
      if (dialog && !dialog.contains(el)) return false;
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return (
        !!hit &&
        (el.contains(hit) ||
          hit.contains(el) ||
          (getComputedStyle(el).pointerEvents === "none" && !!dialog?.contains(hit)))
      );
    }),
  ).toBe(true);
}
export async function visibleLines(locator: Locator) {
  return locator.evaluate(
    (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
  );
}
