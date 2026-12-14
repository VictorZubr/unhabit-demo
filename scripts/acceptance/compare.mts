import type { JSONReportTest, JSONReportTestResult } from "@playwright/test/reporter";
import { strict as assert } from "node:assert";
export type Run = Pick<JSONReportTest, "status" | "expectedStatus" | "projectName"> & {
  results: Pick<JSONReportTestResult, "status" | "retry" | "errors">[];
};
type Group = { specs: { title: string; tests: Run[] }[]; suites?: Group[] };
export type Report = { errors: unknown[]; suites: Group[] };
function cases(suites: Group[]): { title: string; test: Run }[] {
  return suites.flatMap((suite) => [
    ...suite.specs.flatMap((spec) => spec.tests.map((test) => ({ title: spec.title, test }))),
    ...cases(suite.suites ?? []),
  ]);
}
function passed(test: Run) {
  const [first] = test.results;
  return (
    test.status === "expected" &&
    test.results.length === 1 &&
    first.status === "passed" &&
    first.retry === 0 &&
    first.errors.length === 0
  );
}
export function compare(report: Report, titles: string[], suite: string, mode: "list" | "run") {
  assert(titles.length, "Пустой набор");
  assert.equal(report.errors.length, 0, "Ошибки Playwright");
  const missing = new Set(titles);
  const errors: string[] = [];
  for (const { title, test } of cases(report.suites)) {
    if (!missing.delete(title)) errors.push("Лишняя или повторная проверка " + title);
    if (test.projectName !== suite) errors.push("Другой проект " + title);
    if (test.expectedStatus !== "passed") errors.push("Изменено ожидание " + title);
    if (mode === "run" && !passed(test)) errors.push("Нет успеха с первой попытки " + title);
  }
  errors.push(...Array.from(missing, (title) => "Отсутствует " + title));
  assert(!errors.length, errors.join("\n"));
}
