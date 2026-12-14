import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { expected, type Suite } from "./registry.mts";
import { compare, type Report } from "./compare.mts";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const configs = {
  product: "playwright.config.ts",
  panel: "playwright.panel.config.ts",
  prototype: "playwright.prototype.config.ts",
};
function invoke(args: string[], file: string) {
  const child = spawnSync(process.execPath, [cli, "test", ...args], {
    stdio: "inherit",
    env: { ...process.env, ACCEPTANCE_JSON: file },
  });
  if (child.error) throw child.error;
  const report: Report = JSON.parse(readFileSync(file, "utf8"));
  return { report, code: child.status };
}
function run(suite: Suite, mode: "list" | "run", ids: string[]) {
  assert(Object.hasOwn(configs, suite), "Нужен product, panel или prototype");
  assert(["list", "run"].includes(mode), "Нужен list или run");
  const titles = expected(suite, ids);
  const args = ["-c", configs[suite]];
  if (ids.length) args.push("--grep", "\\[(" + ids.join("|") + ")\\]");
  mkdirSync("playwright-report", { recursive: true });
  const prefix = "playwright-report/" + suite + "-" + randomUUID();
  const list = prefix + "-list.json";
  const listed = invoke([...args, "--list"], list);
  compare(listed.report, titles, suite, "list");
  assert.equal(listed.code, 0, "Ошибка перечисления " + list);
  console.log(suite, "— состав совпал, проверок", titles.length, list);
  if (mode === "list") return;
  const report = prefix + ".json";
  const result = invoke(args, report);
  console.log("Отчёт запуска", report);
  compare(result.report, titles, suite, "run");
  assert.equal(result.code, 0, "Playwright завершился с ошибкой");
  console.log(suite, "— успешно с первой попытки", titles.length, report);
}
const [suite, mode, ...ids] = process.argv.slice(2);
run(suite as Suite, mode as "list" | "run", ids);
