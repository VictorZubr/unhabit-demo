import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
const areas = ["access", "habits", "episodes", "progress", "demo-panel"];
export type Suite = "product" | "panel" | "prototype";
export function selection(suite: Suite, args: string[]) {
  const option = args.find((arg) => arg.startsWith("--prod-flag="));
  if (!option) return { ids: args, prodFlag: suite === "panel" ? "on" : undefined };
  const ids = args.filter((arg) => arg !== option);
  assert(
    suite === "panel" && args.length === 2 && ids[0] === "DEMO-03",
    "--prod-flag разрешён только для отдельного DEMO-03",
  );
  const prodFlag = option.slice("--prod-flag=".length);
  assert(["on", "off", "default"].includes(prodFlag), "Нужен on, off или default");
  return { ids, prodFlag };
}
type Entry = { id: string; title: string; method: string; prototype: boolean };
function parseCard(card: string): Entry[] {
  const id = card.match(/^\[([A-Z]+-\d{2})\] /)?.[1];
  assert(id, "Нет ID в заголовке карточки");
  const rows = card.split("\n").filter((line) => line.startsWith("|"));
  assert(rows[0]?.startsWith("| Название проверки |") && rows.length > 2, id + " — нет таблицы");
  return rows.slice(2).map((row) => {
    const cells = row
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    assert(cells.length === 5 && cells.every(Boolean), id + " — неполная строка");
    const [name, conditions, availability] = cells;
    const method = conditions.split(" ")[0];
    assert(["UI", "API", "БД", "Вручную", "Сборка"].includes(method), conditions);
    return { id, title: "[" + id + "] " + name, method, prototype: availability !== "Нет" };
  });
}
export function registry() {
  const cards = areas.flatMap((area) =>
    readFileSync("docs/acceptance/" + area + ".md", "utf8")
      .split(/^### /m)
      .slice(1)
      .map(parseCard),
  );
  const entries = cards.flat();
  const ids = new Set(cards.map(([entry]) => entry.id));
  assert.equal(ids.size, cards.length, "Повтор ID");
  assert.equal(ids.size, 106, "Число сценариев");
  assert.equal(entries.length, 146, "Число проверок");
  assert.equal(
    new Set(entries.map((e) => e.title)).size,
    entries.length,
    "Повтор названия внутри ID",
  );
  return entries;
}
function belongs(row: Entry, suite: Suite) {
  if (row.method !== "UI") return false;
  if (suite === "prototype") return row.prototype;
  return row.id.startsWith("DEMO-") === (suite === "panel");
}
export function expected(suite: Suite, ids: string[]) {
  const rows = registry().filter((row) => belongs(row, suite));
  for (const id of ids)
    assert(
      rows.some((row) => row.id === id),
      "Нет браузерных проверок в этом наборе для " + id,
    );
  return rows.filter((row) => ids.length === 0 || ids.includes(row.id)).map((row) => row.title);
}
