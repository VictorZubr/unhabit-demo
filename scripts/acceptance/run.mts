import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { expected, selection, type Suite } from "./registry.mts";
import { compare, verifyEnvelope, type Report } from "./compare.mts";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const configs = {
  product: "playwright.config.ts",
  panel: "playwright.panel.config.ts",
  prototype: "playwright.prototype.config.ts",
};
function revision() {
  const hash = createHash("sha256");
  const paths = ["e2e", "scripts/acceptance", "docs/acceptance"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((item) => item.isFile())
      .map((item) => item.parentPath + "/" + item.name),
  );
  for (const path of [
    ...paths,
    ...Object.values(configs),
    "pnpm-lock.yaml",
    "package.json",
  ].sort()) {
    hash.update(path.replaceAll("\\", "/") + "\0");
    hash.update(readFileSync(path, "utf8").replaceAll("\r\n", "\n") + "\0");
  }
  return hash.digest("hex");
}
function invoke(
  args: string[],
  file: string,
  meta: { mode: string; run: string; revision: string; prodFlag?: string },
) {
  const child = spawnSync(process.execPath, [cli, "test", ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      ACCEPTANCE_JSON: file,
      ACCEPTANCE_ID: meta.run,
      ACCEPTANCE_MODE: meta.mode,
      ACCEPTANCE_REVISION: meta.revision,
      ACCEPTANCE_PROD_FLAG: meta.prodFlag,
    },
  });
  if (child.error) throw child.error;
  const report: Report = JSON.parse(readFileSync(file, "utf8"));
  return { report, code: child.status };
}
function run(suite: Suite, mode: "list" | "run", filters: string[]) {
  assert(Object.hasOwn(configs, suite), "Нужен product, panel или prototype");
  assert(["list", "run"].includes(mode), "Нужен list или run");
  const { ids, prodFlag } = selection(suite, filters);
  const titles = expected(suite, ids);
  const args = ["-c", configs[suite]];
  if (ids.length) args.push("--grep", "\\[(" + ids.join("|") + ")\\]");
  mkdirSync("playwright-report", { recursive: true });
  const meta = {
    mode: "list",
    run: randomUUID(),
    revision: revision(),
    ...(prodFlag && { prodFlag }),
  };
  const prefix = "playwright-report/" + suite + "-" + meta.run;
  const list = prefix + "-list.json";
  const listed = invoke([...args, "--list"], list, meta);
  verifyEnvelope(listed.report, suite, titles.length, configs[suite], meta);
  const idsByTitle = compare(listed.report, titles, suite, "list");
  assert.equal(listed.code, 0, "Ошибка перечисления " + list);
  console.log(suite, "— состав совпал, проверок", titles.length, list);
  if (mode === "list") return;
  const report = prefix + ".json";
  meta.mode = "run";
  const result = invoke(args, report, meta);
  console.log("Отчёт запуска", report);
  verifyEnvelope(result.report, suite, titles.length, configs[suite], meta);
  assert.deepEqual(compare(result.report, titles, suite, "run"), idsByTitle);
  assert.equal(revision(), meta.revision, "Файлы изменились во время прогона");
  assert.equal(result.code, 0, "Playwright завершился с ошибкой");
  console.log(suite, "— успешно с первой попытки", titles.length, report);
}
const [suite, mode, ...ids] = process.argv.slice(2);
run(suite as Suite, mode as "list" | "run", ids);
