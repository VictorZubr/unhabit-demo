import ts from "typescript";
import { realpathSync, readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { strict as assert } from "node:assert";
const local = (file: string) =>
  relative(process.cwd(), realpathSync.native(file)).replaceAll("\\", "/");
const approved = /^(?:e2e\/|scripts\/acceptance\/|playwright(?:\.prototype|\.panel)?\.config\.ts$)/;
const fsUsers = new Set([
  "e2e/fixtures/controls.ts",
  "e2e/fixtures/tabs.ts",
  "e2e/product/access/session.spec.ts",
  "scripts/acceptance/run.mts",
  "scripts/acceptance/registry.mts",
  "scripts/acceptance/boundaries.mts",
]);
function checkImport(file: string, specifier: string) {
  if (/^(node:)?fs(\/promises)?$/.test(specifier))
    assert(fsUsers.has(file), file + " — доступ к файлам вне адаптера");
  if (!specifier.startsWith(".") && !specifier.includes(":") && !specifier.startsWith("/")) return;
  const module = ts.resolveModuleName(
    specifier,
    resolve(file),
    { moduleResolution: ts.ModuleResolutionKind.NodeNext, allowJs: true },
    ts.sys,
  ).resolvedModule;
  if (!module || module.isExternalLibraryImport) return;
  const path = local(module.resolvedFileName);
  assert(approved.test(path), file + " — внешний исходник " + path);
}
function unwrap(expr: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(expr) ||
    ts.isAsExpression(expr) ||
    ts.isTypeAssertionExpression(expr) ||
    ts.isNonNullExpression(expr) ||
    ts.isSatisfiesExpression(expr)
  )
    return unwrap(expr.expression);
  return expr;
}
function template(expr: ts.TemplateExpression): string | undefined {
  let value = expr.head.text;
  for (const span of expr.templateSpans) {
    const part = literal(span.expression);
    if (part === undefined) return undefined;
    value += part + span.literal.text;
  }
  return value;
}
function literal(input: ts.Expression): string | undefined {
  const expr = unwrap(input);
  if (ts.isStringLiteralLike(expr)) return expr.text;
  if (ts.isTemplateExpression(expr)) return template(expr);
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = literal(expr.left),
      b = literal(expr.right);
    if (a !== undefined && b !== undefined) return a + b;
  }
  return undefined;
}
function member(input: ts.Expression): string | undefined {
  const expr = unwrap(input);
  if (ts.isElementAccessExpression(expr)) return literal(expr.argumentExpression);
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return expr.getText();
}
function checkCall(file: string, node: ts.CallExpression) {
  const callee = unwrap(node.expression);
  const name = ts.isIdentifier(callee) ? callee.text : callee.getText();
  assert(
    !/(?:^|\.)(route|routeFromHAR|fulfill|routeWebSocket)$/.test(member(node.expression) ?? ""),
    file + " — подмена сети",
  );
  if (name !== "import" && name !== "require") return;
  const arg = node.arguments[0];
  assert(arg && ts.isStringLiteral(arg), file + " — вычисляемая загрузка");
  checkImport(file, arg.text);
}
function configuration(
  node:
    | ts.PropertyAssignment
    | ts.ShorthandPropertyAssignment
    | ts.MethodDeclaration
    | ts.GetAccessorDeclaration
    | ts.SetAccessorDeclaration,
  file: string,
) {
  const key = ts.isComputedPropertyName(node.name) ? literal(node.name.expression) : node.name.text;
  assert(key !== undefined, file + " — вычисляемый ключ конфигурации");
  assert(
    !["globalSetup", "globalTeardown", "webServer"].includes(key),
    file + " — незарегистрированная точка запуска",
  );
  if (key !== "reporter") return;
  assert(ts.isPropertyAssignment(node));
  const value = node.initializer;
  assert(ts.isArrayLiteralExpression(value));
  const names = value.elements.map((item) => {
    assert(ts.isArrayLiteralExpression(item));
    const first = item.elements[0];
    assert(ts.isStringLiteral(first));
    return first.text;
  });
  assert.deepEqual(names, ["line", "json"]);
}
function checkWrite(node: ts.BinaryExpression, file: string) {
  const op = node.operatorToken.kind;
  if (op < ts.SyntaxKind.FirstAssignment || op > ts.SyntaxKind.LastAssignment) return;
  const left = unwrap(node.left);
  if (!ts.isElementAccessExpression(left) && !ts.isPropertyAccessExpression(left)) return;
  const key = member(left);
  assert(
    !["globalSetup", "globalTeardown", "webServer", "reporter"].includes(key ?? ""),
    file + " — изменение параметров запуска",
  );
}
function checkProperty(node: ts.Node, file: string) {
  if (file.startsWith("scripts/acceptance/")) return;
  if (ts.isBinaryExpression(node)) checkWrite(node, file);
  if (
    ts.isPropertyAssignment(node) ||
    ts.isShorthandPropertyAssignment(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  )
    configuration(node, file);
}
export function inspectSource(file: string, code: string) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) checkCall(file, node);
    if (ts.isExternalModuleReference(node)) {
      assert(ts.isStringLiteral(node.expression), file + " — вычисляемая загрузка");
      checkImport(file, node.expression.text);
    }
    checkProperty(node, file);
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec)) checkImport(file, spec.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
function inspect(file: string) {
  assert(approved.test(local(file)), file + " — ссылка за пределы эталона");
  inspectSource(file, readFileSync(file, "utf8"));
}
const files = ["e2e", "scripts/acceptance"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).map(
    (path) => dir + "/" + path.replaceAll("\\", "/"),
  ),
);
files.push(...readdirSync(".").filter((f) => /^playwright.*\.ts$/.test(f)));
for (const file of files.filter((f) => /\.[cm]?[jt]sx?$/.test(f))) inspect(file);
