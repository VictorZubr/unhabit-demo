import { defineConfig } from "@playwright/test";
export function suite(name: "product" | "panel" | "prototype") {
  const prototype = name === "prototype";
  return defineConfig({
    metadata: {
      run: process.env.ACCEPTANCE_ID,
      mode: process.env.ACCEPTANCE_MODE,
      revision: process.env.ACCEPTANCE_REVISION,
      prodFlag: process.env.ACCEPTANCE_PROD_FLAG,
    },
    testDir: "./e2e",
    testMatch: prototype
      ? "**/*.spec.ts"
      : name === "panel"
        ? "**/demo-panel/*.spec.ts"
        : "**/product/**/*.spec.ts",
    grepInvert: prototype ? /@server/ : undefined,
    projects: [{ name }],
    forbidOnly: true,
    retries: 0,
    failOnFlakyTests: true,
    workers: prototype ? 3 : 1,
    fullyParallel: prototype,
    timeout: 60000,
    reporter: [
      ["line"],
      [
        "json",
        { outputFile: process.env.ACCEPTANCE_JSON || "playwright-report/" + name + ".json" },
      ],
    ],
    use: {
      browserName: "chromium",
      locale: "ru-RU",
      actionTimeout: 5000,
      trace: "off",
      screenshot: "off",
      video: "off",
    },
  });
}
