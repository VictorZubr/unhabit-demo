import { chromium, expect, type Page, type ConnectOverCDPTransport } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";

// В обычном режиме Playwright принудительно держит фокус на каждой странице.
// Меняем только опцию фокуса в собственном канале управления Chromium.
export async function tabBrowser() {
  const dir = await mkdtemp(join(tmpdir(), "unhabit-tabs-"));
  const child = spawn(
    chromium.executablePath(),
    [
      "--headless",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-pipe",
      "--user-data-dir=" + dir,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true },
  );
  const exit = once(child, "exit");
  const input = child.stdio[3] as import("node:stream").Writable;
  const output = child.stdio[4] as import("node:stream").Readable;
  const transport: ConnectOverCDPTransport = {
    send(message: { method?: string }) {
      const data =
        message.method === "Emulation.setFocusEmulationEnabled"
          ? { ...message, params: { enabled: false } }
          : message;
      input.write(JSON.stringify(data) + "\0");
    },
    close() {
      child.kill();
    },
  };
  child.on("exit", () => transport.onclose?.());
  let buffer = "";
  output.setEncoding("utf8").on("data", (chunk) => {
    const messages = (buffer + chunk).split("\0");
    buffer = messages.pop()!;
    for (const message of messages) transport.onmessage?.(JSON.parse(message));
  });
  async function dispose() {
    if (child.exitCode === null) child.kill();
    await exit;
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
  try {
    const browser = await chromium.connectOverCDP(transport, { timeout: 10000 });
    return {
      browser,
      dispose: async () => {
        try {
          await browser.close();
        } finally {
          await dispose();
        }
      },
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
export async function background(page: Page) {
  await page.bringToFront();
  await page.evaluate(() => {
    const changes: string[] = [];
    Object.assign(window, { visibilityLog: changes });
    document.addEventListener("visibilitychange", (event) => {
      if (event.isTrusted) changes.push(document.visibilityState);
    });
  });
  const cover = await page.context().newPage();
  await cover.bringToFront();
  const states = () =>
    page.evaluate(() => (window as unknown as Window & { visibilityLog: string[] }).visibilityLog);
  await expect.poll(states).toEqual(["hidden"]);
  return async () => {
    expect(await states()).toEqual(["hidden"]);
    await page.bringToFront();
    await expect.poll(states).toEqual(["hidden", "visible"]);
    await cover.close();
  };
}
