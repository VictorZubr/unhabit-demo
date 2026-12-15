import type { JSONReportTest, JSONReportTestResult } from "@playwright/test/reporter";
import { z } from "zod";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
export type Run = Pick<
  JSONReportTest,
  "status" | "expectedStatus" | "projectName" | "projectId"
> & {
  results: Pick<JSONReportTestResult, "status" | "retry" | "errors" | "error">[];
};
type Group = {
  specs: { id: string; ok: boolean; title: string; tests: Run[] }[];
  suites?: Group[];
};
export type Report = { errors: unknown[]; suites: Group[] };
function cases(suites: Group[]): { title: string; id: string; ok: boolean; test: Run }[] {
  return suites.flatMap((suite) => [
    ...suite.specs.flatMap((spec) =>
      spec.tests.map((test) => ({ title: spec.title, id: spec.id, ok: spec.ok, test })),
    ),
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
    first.error === undefined &&
    Array.isArray(first.errors) &&
    first.errors.length === 0
  );
}
function checkResult(test: Run, title: string, suite: string, mode: string, errors: string[]) {
  if (test.projectName !== suite || test.projectId !== suite) errors.push("Другой проект " + title);
  if (test.expectedStatus !== "passed") errors.push("Изменено ожидание " + title);
  if (mode === "list")
    assert(test.status === "skipped" && !test.results.length, "В списке есть результаты");
  if (mode === "run" && !passed(test)) errors.push("Нет успеха с первой попытки " + title);
}
export function compare(report: Report, titles: string[], suite: string, mode: "list" | "run") {
  assert(titles.length, "Пустой набор");
  assert.equal(report.errors.length, 0, "Ошибки Playwright");
  const missing = new Set(titles);
  const errors: string[] = [];
  const ids = new Map<string, string>();
  for (const { title, test, id, ok } of cases(report.suites)) {
    assert(
      ok === true && typeof id === "string" && id.length > 0,
      "Некорректный результат " + title,
    );
    ids.set(title, id);
    if (!missing.delete(title)) errors.push("Лишняя или повторная проверка " + title);
    checkResult(test, title, suite, mode, errors);
  }
  errors.push(...Array.from(missing, (title) => "Отсутствует " + title));
  assert(!errors.length, errors.join("\n"));
  assert.equal(new Set(ids.values()).size, ids.size, "Повтор ID Playwright");
  return ids;
}

const result = z.object({
  status: z.string(),
  retry: z.int(),
  errors: z.array(z.unknown()),
  error: z.object({}).optional(),
});
const runSchema = z.object({
  projectName: z.string(),
  projectId: z.string(),
  expectedStatus: z.string(),
  status: z.string(),
  results: z.array(result),
});
const group = z.object({
  specs: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      ok: z.literal(true),
      tests: z.array(runSchema).min(1),
    }),
  ),
  get suites(): z.ZodOptional<z.ZodArray<typeof group>> {
    return z.array(group).optional();
  },
});
const project = z.object({ name: z.string(), retries: z.literal(0), repeatEach: z.literal(1) });
const single = <T extends z.ZodType>(item: T) => z.array(item).length(1);
const config = z.object({
  configFile: z.string(),
  failOnFlakyTests: z.literal(true),
  forbidOnly: z.literal(true),
  globalSetup: z.null(),
  globalTeardown: z.null(),
  metadata: z.object({
    mode: z.string(),
    run: z.string().min(1),
    revision: z.string().min(1),
    prodFlag: z.enum(["on", "off", "default"]).optional(),
  }),
  projects: single(project.extend({ id: z.string() })),
  filteredProjects: single(
    project.extend({
      __projectId: z.string(),
      use: z.object({ browserName: z.literal("chromium") }),
    }),
  ),
});
const stats = z.object({
  expected: z.int(),
  skipped: z.int(),
  flaky: z.literal(0),
  unexpected: z.literal(0),
});
export function verifyEnvelope(
  input: unknown,
  suite: string,
  count: number,
  file: string,
  metadata: { run: string; mode: string; revision: string; prodFlag?: string },
) {
  const report = z
    .object({
      config,
      stats,
      errors: z.array(z.unknown()).length(0),
      suites: z.array(group).min(1),
    })
    .parse(input);
  const c = report.config;
  assert.equal(resolve(c.configFile), resolve(file));
  assert.deepEqual(c.metadata, metadata);
  const p = c.projects[0],
    f = c.filteredProjects[0];
  assert.deepEqual([p.id, p.name, f.__projectId, f.name], Array(4).fill(suite));
  assert.equal(report.stats.expected, metadata.mode === "run" ? count : 0);
  assert.equal(report.stats.skipped, metadata.mode === "list" ? count : 0);
}
