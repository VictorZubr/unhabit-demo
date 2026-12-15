import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { chromium, type Browser } from "@playwright/test";
import { Screen } from "../../e2e/fixtures/ui.ts";
import { commands, refusal } from "../../e2e/fixtures/episode-refusal.ts";

// Изолированные примеры разметки для проверки адаптера. В реестр продукта не входят.
let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

test("DAY-02 — перенос сохраняет дробь, обрезание предком скрывает её", async () => {
  const page = await browser.newPage();
  const ui = new Screen(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.setContent(
      '<li><div class="result"><div style="width:10ch;overflow:hidden">Дни без отметок · 8 из 9</div></div></li>',
    );
    await ui.score("8 из 9");
    const result = page.locator(".result");
    await result.evaluate((el) => (el.style.clipPath = "inset(0 95% 0 0)"));
    await assert.rejects(ui.score("8 из 9"), /Обрезан текст результата/);
    await result.evaluate((el) => (el.style.clipPath = "inset(0)"));
    await ui.score("8 из 9");
    await page
      .locator(".result div")
      .evaluate((el) => el.setAttribute("style", "width:1ch;overflow:hidden;white-space:nowrap"));
    await assert.rejects(ui.score("8 из 9"), /Обрезан текст результата/);
  }
});

test("PLAN-02 — скрытый остаток разрешён только после читаемого начала", async () => {
  const page = await browser.newPage();
  const ui = new Screen(page);
  const plan = "а".repeat(299) + "я";
  await page.setContent(
    '<li><p class="preview" style="line-height:20px">' +
      plan.slice(0, 40) +
      "…<span hidden>" +
      plan.slice(40) +
      "</span></p></li>",
  );
  await ui.preview(plan);
  await page.locator(".preview").evaluate((el) => (el.style.opacity = "0"));
  await assert.rejects(ui.preview(plan), /toBe/);
});

test("ZONE-02 — отдельный повтор проверяется мышью, Enter и пробелом", async () => {
  const page = await browser.newPage();
  const ui = new Screen(page);
  const row = "<li><span>Эпизод отмечен</span></li>";
  await page.setContent(row);
  await ui.recorded();
  for (const input of ["нет", "мышь", "Enter", "Space"]) {
    await page.setContent(
      row + '<button data-testid="episode-retry" aria-disabled="true">Ещё раз</button>',
    );
    await page.locator("button").evaluate((button, trigger) => {
      const retry = () => (button.textContent = "Начат отсчёт");
      if (trigger === "мышь") button.addEventListener("click", retry);
      else
        button.addEventListener("keydown", (event) => {
          if (event instanceof KeyboardEvent && event.code === trigger) retry();
        });
    }, input);
    if (input === "нет") await ui.recorded();
    else await assert.rejects(ui.recorded(), new RegExp("изменила экран — " + input));
  }
});

test("EPISODE-18 — окончательный отказ, справка и предложения повтора", async () => {
  const page = await browser.newPage();
  const row = '<li><button aria-label="Оступился — Сон">Оступился</button></li>';
  await page.setContent(row);
  const original = await commands(page);
  const show = (message: string, extra = "") =>
    page.setContent(row + '<div role="status">' + message + " · Сон</div>" + extra);
  const loss = "Не удалось записать эпизод за вчера.";
  const complete = loss + " Этот день уже завершён.";
  await show(complete, '<a href="#help">Как это работает?</a>');
  await refusal(page, original);
  await show(complete + " Можно записать за сегодня.", "<p>Повторить за вчера нельзя.</p>");
  await refusal(page, original);
  await show(
    "Вчерашний эпизод не удалось сохранить. День закончился, добавить его нельзя.",
    "<p>Вчерашняя отметка уже недоступна.</p>",
  );
  await refusal(page, original);
  await show(loss);
  await assert.rejects(refusal(page, original), /toMatch/);
  for (const hint of [
    "Попробуйте снова записать за вчера.",
    "Чтобы записать за 9 января, нажмите «Оступился».",
    "За вчера можно повторить запись.",
    "Хотите записать эпизод за вчера? Нажмите «Оступился».",
    "Забыли отметить за вчера? Попробуйте ещё раз.",
  ]) {
    await show(complete, "<p>" + hint + "</p>");
    await assert.rejects(refusal(page, original), /Предложен повтор/);
  }
  await show(complete);
  await page.locator("button").evaluate((el) => (el.textContent = "Записать за вчера"));
  await assert.rejects(refusal(page, original), /not.toMatch/);
});
