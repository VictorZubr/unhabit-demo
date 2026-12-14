import { test } from "node:test";
import { strict as assert } from "node:assert";
import { compare, type Report, type Run } from "./compare.mts";

const title = "[CASE-01] Контроль";
function sample(names: string[], overrides: Partial<Run> = {}): Report {
  const run: Run = {
    projectName: "product",
    expectedStatus: "passed",
    status: "expected",
    results: [{ retry: 0, status: "passed", errors: [] }],
    ...overrides,
  };
  const specs = names.map((title) => ({ title, tests: [run] }));
  return { errors: [], suites: [{ specs }] };
}
function check(report: Report) {
  compare(report, [title], "product", "run");
}
test("точное совпадение", () => check(sample([title])));
test("пустой запуск", () => assert.throws(() => check(sample([])), /Отсутствует/));
test("пропуск", () =>
  assert.throws(() => check(sample([title], { status: "skipped" })), /первой попытки/));
test("неожиданное имя", () => assert.throws(() => check(sample([title, "Лишний"])), /Лишняя/));
test("повтор имени", () => assert.throws(() => check(sample([title, title])), /повторная/));
test("ожидаемое падение", () => {
  const report = sample([title], { expectedStatus: "failed" });
  report.suites[0].specs[0].tests[0].results[0].status = "failed";
  assert.throws(() => check(report), /Изменено ожидание/);
});
test("успех после повтора", () => {
  const report = sample([title], { status: "flaky" });
  const results = report.suites[0].specs[0].tests[0].results;
  results[0].retry = 1;
  results.unshift({ ...results[0], retry: 0, status: "failed" });
  assert.throws(() => check(report), /первой попытки/);
});
test("перечисление не подтверждает прохождение", () => {
  const report = sample([title], { results: [] });
  compare(report, [title], "product", "list");
  assert.throws(() => check(report), /первой попытки/);
});
test("другой набор", () =>
  assert.throws(() => check(sample([title], { projectName: "prototype" })), /Другой проект/));
