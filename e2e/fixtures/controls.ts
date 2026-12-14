import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";

export type Operation =
  | "send"
  | "login"
  | "list"
  | "create"
  | "edit"
  | "episode"
  | "remove"
  | "logout"
  | "delete"
  | "session";
export type Event = {
  operation: Operation;
  phase: "sent" | "received" | "committed" | "rejected" | "held" | "delivered" | "lost";
  at: number;
  key?: string;
  habits?: string[];
  score?: string;
};
export type RecordView = { id: string; name: string; start: string; dates: string[] };
type Reply = { error?: string; events: Event[]; habits: RecordView[] };

// Наблюдатель в отдельном тестовом окружении. Никаких команд через API приложения.
async function receive(file: string): Promise<Reply> {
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
  async query(command: string, payload: object = {}) {
    const dir = process.env.E2E_CONTROL_DIR;
    if (!dir) throw Error("Для этой проверки требуется E2E_CONTROL_DIR");
    const path = join(dir, randomUUID());
    await writeFile(path + ".tmp", JSON.stringify({ run: this.run, command, ...payload }));
    await rename(path + ".tmp", path + ".request");
    const result = await receive(path + ".response");
    if (result.error) throw Error("Окружение не выполнило " + command);
    return result;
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
  async release(operation: Operation) {
    await this.query("release", { operation });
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
  ) {
    const { events } = await this.query("observe");
    const order = events.map((e) => e.operation + "." + e.phase);
    const expected = [operation + ".sent"];
    if (point === "response") expected.push(operation + ".committed");
    else expect(order).not.toContain(operation + ".received");
    expected.push(
      operation + ".lost",
      followUp + ".sent",
      followUp + (unknown ? ".lost" : ".delivered"),
    );
    let position = -1;
    for (const step of expected) {
      position = order.indexOf(step, position + 1);
      expect(position, step + " в журнале " + order.join(" → ")).toBeGreaterThanOrEqual(0);
    }
  }
}
