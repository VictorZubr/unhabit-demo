import { expect, type Page } from "@playwright/test";
import { episodeStarts } from "./ui.ts";

const actions =
  "button,a[href],input[type=button],input[type=submit],[role=button],[role=link],[role=menuitem]";
const previousDay =
  /вчера|прошл(?:ый|ого) д(?:ень|ня)|предыдущ(?:ий|его) д(?:ень|ня)|0?9(?:\s+января|[./-]0?1)|2026-01-09/i;
const repeat =
  /повтор|заново|снова|ещ[её] раз|попробу|нажм|(?:^|\s)можно|чтобы|запишите|отметьте|сохраните|добавьте|хотите (?:записать|отметить)/i;
const deniedRepeat =
  /(?:нельзя|невозможно) повторить|повтор(?:ить)?(?: (?:запись|отметку|эпизод))?(?: за (?:вчера|прошлый день|9 января))? (?:уже )?(?:нельзя|невозможен|недоступен)/gi;
const final =
  /(?:день|сутки) (?:уже )?(?:заверш[её]н|закончился|истекли)|нельзя|невозможно|недоступн/i;

export function commands(page: Page) {
  return page
    .locator(actions)
    .filter({ visible: true })
    .evaluateAll((nodes) =>
      nodes.map((el) => ({
        label: el.getAttribute("aria-label") ?? el.getAttribute("title") ?? "",
        text: el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText.trim(),
        scope: el.closest("li,[role=listitem]") ? "habit" : "page",
        purpose: el.getAttribute("data-testid") ?? "",
        href: el.getAttribute("href") ?? "",
      })),
    );
}
type Commands = Awaited<ReturnType<typeof commands>>;

function checkNewCommand(entry: Commands[number]) {
  const name = entry.label || entry.text;
  expect(entry.purpose + entry.href).not.toMatch(/episode|retry|backdate/i);
  expect([entry.text, entry.label].join(" ")).not.toMatch(
    /запис|отмет|повтор|эпизод|оступ|сохран|заново|снова|ещ[её] раз|выбрать дату/i,
  );
  if (/(?:^|[/#])(?:help|faq)(?:[/?#]|$)/i.test(entry.href)) return;
  expect(entry.scope).toBe("page");
  expect(name, "Новая команда после отказа").toMatch(
    /^(?:справка|помощь|закрыть|понятно|подробнее|показать|открыть|перейти|посмотреть|вернуться)(?:\s|$)/i,
  );
}

function checkInstructions(text: string) {
  for (const block of text.split(/\n{2,}/)) {
    // Вопрос и следующая за ним команда могут быть разными предложениями одной подсказки.
    let past = previousDay.test(block);
    for (const phrase of block.split(/(?<=[.!?])\s+|\n+/)) {
      if (previousDay.test(phrase)) past = true;
      else if (/сегодня|10 января/i.test(phrase)) past = false;
      if (past)
        expect(phrase.replace(deniedRepeat, ""), "Предложен повтор за прошедший день").not.toMatch(
          repeat,
        );
    }
  }
}

export async function refusal(page: Page, before: Commands) {
  const notice = page
    .locator("#notice,[role=alert],[role=status]")
    .filter({ visible: true, hasText: /не удалось/i });
  await expect(notice).toBeVisible();
  const message = await notice.innerText();
  expect(message).toMatch(/эпизод|отметк/i);
  expect(message).toMatch(/не удалось (?:записать|сохранить|добавить)/i);
  expect(message).toMatch(previousDay);
  expect(message).toMatch(final);
  expect(message).toMatch(/Сон/);
  checkInstructions(message);
  checkInstructions(await page.locator("body").innerText());
  await expect(
    page
      .locator("input[type=date],input[type=datetime-local],[role=grid],[role=combobox]")
      .filter({ visible: true }),
  ).toHaveCount(0);
  await expect(episodeStarts(page)).toHaveCount(1);
  const known = before.map((item) => JSON.stringify(item));
  for (const entry of await commands(page)) {
    const index = known.indexOf(JSON.stringify(entry));
    if (index >= 0) known.splice(index, 1);
    else checkNewCommand(entry);
  }
}
