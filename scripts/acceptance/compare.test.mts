import { test } from "node:test";
import { strict as assert } from "node:assert";
import { compare, verifyEnvelope, type Report, type Run } from "./compare.mts";
import { selection } from "./registry.mts";

test("дополнительные варианты prod не заменяют обязательное включение флага", () => {
  assert.equal(selection("panel", []).prodFlag, "on");
  assert.equal(selection("panel", ["DEMO-03"]).prodFlag, "on");
  for (const flag of ["off", "default"]) {
    const option = "--prod-flag=" + flag;
    assert.deepEqual(selection("panel", ["DEMO-03", option]), { ids: ["DEMO-03"], prodFlag: flag });
    assert.throws(() => selection("panel", [option]));
    assert.throws(() => selection("panel", ["DEMO-03", "DEMO-01", option]));
    assert.throws(() => selection("product", ["DEMO-03", option]));
  }
  assert.throws(() => selection("panel", ["DEMO-03", "--prod-flag=unknown"]));
});

const title = "[CASE-01] Контроль";
function sample(names: string[], overrides: Partial<Run> = {}): Report {
  const run: Run = {
    projectName: "product",
    projectId: "product",
    expectedStatus: "passed",
    status: "expected",
    results: [{ retry: 0, status: "passed", error: undefined, errors: [] }],
    ...overrides,
  };
  const specs = names.map((title) => ({ title, id: title, ok: true, tests: [run] }));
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
  const report = sample([title], { results: [], status: "skipped" });
  compare(report, [title], "product", "list");
  assert.throws(() => check(report), /первой попытки/);
});
test("другой набор", () =>
  assert.throws(() => check(sample([title], { projectName: "prototype" })), /Другой проект/));

test("несовместимые признаки успешного запуска", () => {
  assert.throws(() => check(sample([title], { projectId: "panel" })));
  const bad = sample([title]);
  bad.suites[0].specs[0].ok = false;
  assert.throws(() => check(bad));
});
test("версия, режим, свежесть, проект, браузер и счётчики", () => {
  const metadata = { run: "new", mode: "run", revision: "abc" };
  const project = { name: "product", retries: 0, repeatEach: 1 };
  const config = {
    metadata,
    configFile: "playwright.config.ts",
    globalSetup: null,
    globalTeardown: null,
    failOnFlakyTests: true,
    forbidOnly: true,
    projects: [{ ...project, id: "product" }],
    filteredProjects: [{ ...project, __projectId: "product", use: { browserName: "chromium" } }],
  };
  const stats = { expected: 1, skipped: 0, unexpected: 0, flaky: 0 };
  function verify(changes: object = {}, counts: object = {}) {
    verifyEnvelope(
      { ...sample([title]), config: { ...config, ...changes }, stats: { ...stats, ...counts } },
      "product",
      1,
      config.configFile,
      metadata,
    );
  }
  verify();
  verify({ configFile: "./playwright.config.ts" });
  assert.throws(() => verify({ configFile: "../other/playwright.config.ts" }));
  for (const mode of ["list", "run"]) {
    const meta = { ...metadata, mode };
    const report = sample([title], mode === "list" ? { status: "skipped", results: [] } : {});
    const spec = report.suites[0].specs[0];
    const nested = () =>
      verifyEnvelope(
        {
          ...report,
          suites: [{ specs: [], suites: report.suites }],
          config: { ...config, metadata: meta },
          stats: mode === "list" ? { ...stats, expected: 0, skipped: 1 } : stats,
        },
        "product",
        1,
        config.configFile,
        meta,
      );
    nested();
    Object.assign(spec, { ok: "false" });
    assert.throws(nested);
    spec.ok = true;
    if (mode === "run") Object.assign(spec.tests[0].results[0], { errors: { length: 0 } });
    else Object.assign(spec.tests[0], { results: { length: 0 } });
    assert.throws(nested);
  }
  for (const changes of [
    { run: "old" },
    { mode: "list" },
    { revision: "xyz" },
    { prodFlag: "off" },
  ])
    assert.throws(() => verify({ metadata: { ...metadata, ...changes } }));
  assert.throws(() => verify({ forbidOnly: false }));
  assert.throws(() => verify({ projects: [{ ...project, id: "panel" }] }));
  assert.throws(() =>
    verify({
      filteredProjects: [{ ...config.filteredProjects[0], use: { browserName: "firefox" } }],
    }),
  );
  assert.throws(() => verify({}, { unexpected: 12 }));
});
