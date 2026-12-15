import { test } from "node:test";
import { strict as assert } from "node:assert";
import { inspectSource } from "./boundaries.mts";

test("import = require подчиняется тем же ограничениям на чтение файлов", () => {
  for (const module of ["fs", "node:fs", "fs/promises", "node:fs/promises"]) {
    const code = `import io = require("${module}");`;
    assert.throws(() => inspectSource("e2e/fixtures/test.ts", code), /вне адаптера/);
    inspectSource("e2e/fixtures/controls.ts", code);
  }
  inspectSource("e2e/fixtures/test.ts", 'import crypto = require("node:crypto");');
});

test("обёртки require не снимают ограничений на путь и доступ к файлам", () => {
  const check = (code: string) => inspectSource("e2e/fixtures/test.ts", code);
  check('(require)("node:path")');
  for (const callee of ["(require)", "(require as NodeJS.Require)", "require!"]) {
    assert.throws(() => check(callee + '("node:fs")'), /вне адаптера/);
    assert.throws(() => check(callee + "(filename)"), /вычисляемая загрузка/);
  }
});

test("прямые подмены сети видны сквозь типовые обёртки", () => {
  const check = (code: string) => inspectSource("e2e/fixtures/test.ts", code);
  check('page["on" as const]("request", handler)');
  check('page[`o${"n"}`]("request", handler)');
  for (const code of [
    'page[`rou${"te"}`]("**", handler)',
    'page[`r${"ou" as const}te${"From" + "HAR"}`]("file")',
    'page["route" as const]("**", handler)',
    'r[("fulfill")]({json:[]})',
    'page["routeFromHAR" satisfies string]("file")',
    'page[(("ro" as const) + ("ute" satisfies string))!]("**",handler)',
    'page?.[<string>"routeWebSocket"]?.("**",handler)',
  ])
    assert.throws(() => check(code), /подмена сети/);
});
test("настройки запуска проверяются также в геттерах и присваиваниях", () => {
  const check = (code: string) => inspectSource("playwright.config.ts", code);
  check('const cfg=suite("product"); export default cfg');
  for (const code of [
    'cfg.globalSetup="./prototype/app.js"',
    'cfg[`global${"Setup"}`]="script"',
    'const cfg={get globalSetup(){return "./prototype/app.js"}}',
    'cfg["globalTeardown" as const] ||= "script"',
    "cfg.webServer={}",
    "cfg.reporter=[]",
    "const cfg={globalSetup}",
  ])
    assert.throws(() => check(code), /запуска/);
});
