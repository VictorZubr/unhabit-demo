import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";

import {
  validate,
  completed,
  activeHolds,
  chain,
  loss,
  type Event,
  type Command,
  type Commands,
  type Request,
  type Operation,
  type TargetHabit,
} from "./protocol";
export type { Operation, Event, RecordView } from "./protocol";
// Наблюдатель в отдельном тестовом окружении. Никаких команд через API приложения.
async function receive(file: string): Promise<unknown> {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const data = await readFile(file, "utf8");
      await unlink(file);
      return JSON.parse(data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await delay(25);
    }
  }
  throw new Error("Нет ответа от изолированного окружения");
}
export class Controls {
  readonly run = randomUUID();
  started = false;
  async query<K extends Command>(
    command: K,
    ...args: undefined extends Commands[K] ? [Commands[K]?] : [Commands[K]]
  ) {
    const payload = args[0];
    if (command === "begin") this.started = true;
    const dir = process.env.E2E_CONTROL_DIR;
    if (!dir) throw Error("Для этой проверки требуется E2E_CONTROL_DIR");
    const request: Request = {
      version: 1,
      run: this.run,
      id: randomUUID(),
      expires: Date.now() + 10000,
      command,
      payload,
    };
    const path = join(dir, request.id);
    await writeFile(path + ".tmp", JSON.stringify(request), { flag: "wx" });
    await rename(path + ".tmp", path + ".request");
    try {
      return validate(request, await receive(path + ".response"));
    } finally {
      await unlink(path + ".request").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  }
  async events(operation: Operation, phase: Event["phase"]) {
    const data = await this.query("observe");
    return data.events.filter((e) => e.operation === operation && e.phase === phase);
  }
  async count(operation: Operation, phase: Event["phase"], n: number) {
    await expect.poll(async () => (await this.events(operation, phase)).length).toBe(n);
  }
  async histories(email: string) {
    return (await this.query("observe", { email })).habits;
  }
  async hold(operation: Operation, point: "request" | "response" = "response") {
    await this.query("hold", { operation, point });
  }
  async held(operation: Operation, wait = false) {
    if (wait)
      await expect
        .poll(async () => activeHolds((await this.query("observe")).events, operation).length)
        .toBeGreaterThan(0);
    const events = (await this.query("observe")).events;
    const active = activeHolds(events, operation);
    expect(active).toHaveLength(1);
    chain(events, active[0], ["sent", "held"]);
    return active[0];
  }
  async release(operation: Operation, drop = false) {
    const { request } = await this.held(operation);
    await this.query(drop ? "dropHeld" : "release", { operation, request });
    return request;
  }
  async completion(
    operation: Operation,
    client: string,
    cause?: string,
    outcome = "ok",
    after = 0,
  ) {
    const match = (e: Event) =>
      e.seq > after &&
      e.operation === operation &&
      e.client === client &&
      (!cause || e.cause === cause);
    const read = async () => (await this.query("observe")).events;
    await expect
      .poll(async () => {
        const events = await read();
        const sent = events.find((e) => e.phase === "sent" && match(e));
        return events.some((e) => e.request === sent?.request && e.phase === "settled");
      })
      .toBe(true);
    return completed(await read(), match, outcome);
  }
  async delivered(request: string) {
    await expect
      .poll(async () =>
        (await this.query("observe")).events.some(
          (e) => e.request === request && e.phase === "settled",
        ),
      )
      .toBe(true);
    const { events } = await this.query("observe");
    const start = events.find((e) => e.request === request)!;
    return chain(events, start, ["sent", "held", "delivered", "settled"])[2];
  }
  async lose(operation: Operation, point: "request" | "response") {
    await this.query("lose", { operation, point });
  }
  async reset() {
    await this.query("clearEvents");
  }
  async sequence(
    operation: Operation,
    followUp: Operation,
    point: "request" | "response",
    unknown: boolean,
    target?: TargetHabit,
  ) {
    const { events } = await this.query("observe");
    return loss(events, operation, followUp, point, unknown, target);
  }
}
