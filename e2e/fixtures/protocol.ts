import { z } from "zod";
import { strict as assert } from "node:assert";
const id = z.string().regex(/\S/);
const time = z.int().nonnegative();
const operation = z.enum([
  "send",
  "login",
  "list",
  "create",
  "edit",
  "episode",
  "remove",
  "logout",
  "delete",
  "session",
  "episodeDelete",
  "details",
]);
export type Operation = z.infer<typeof operation>;
const phase = z.enum([
  "sent",
  "received",
  "issued",
  "mailed",
  "committed",
  "rejected",
  "held",
  "delivered",
  "lost",
  "settled",
  "waiting",
  "released",
]);
const event = z.object({
  seq: z.int().positive(),
  client: id,
  request: id,
  operation,
  phase,
  at: time,
  clientAt: time.optional(),
  key: id.optional(),
  session: id.optional(),
  owner: id.optional(),
  habit: id.optional(),
  date: z.iso.date().optional(),
  outcome: z.enum(["ok", "denied", "error", "limit", "anonymous", "active"]).optional(),
  habits: z.array(id).optional(),
  score: id.optional(),
  excluded: z.array(z.strictObject({ habit: id, operationId: id, date: z.iso.date() })).optional(),
  cause: id.optional(),
  domainTime: time.optional(),
  localDate: z.iso.date().optional(),
});
export type Event = z.infer<typeof event>;
const habit = z.object({
  id,
  owner: id,
  name: id,
  definition: id,
  plan: id,
  start: z.iso.date(),
  dates: z.array(z.iso.date()),
});
export type RecordView = z.infer<typeof habit>;
const episode = z.object({ habit: id, date: z.iso.date() });
const flag = z.enum(["on", "off", "default"]);
const deployment = z.object({
  url: z.url(),
  build: id,
  mode: z.enum(["dev", "off", "prod", "product"]),
  panel: z.boolean(),
  buildFlag: flag,
  runtimeFlag: flag,
  serverPanel: z.boolean(),
});
export type Target = z.infer<typeof deployment>;
export function panelFlag(mode: Target["mode"], prodFlag: unknown) {
  if (mode === "prod") return flag.parse(prodFlag ?? "on");
  return mode === "dev" ? "default" : "off";
}
const snapshot = z.object({
  events: z.array(event),
  habits: z.array(habit),
  episodes: z.array(episode),
  domainTime: time.optional(),
  sessionCookie: id.nullable(),
  mail: z.array(z.object({ id, recipient: id })),
  sessions: z.array(id),
  accounts: z.array(id),
  settings: z.array(id),
  pending: z.array(id),
});
type Point = "request" | "response";
export type Commands = {
  begin: { email: string; target: Target; timezone: string };
  end: undefined;
  time: { at: number };
  bind: { client: string };
  reject: { operation: Operation };
  hold: { operation: Operation; point: Point };
  lose: { operation: Operation; point: Point };
  release: { operation: Operation; request: string };
  dropHeld: { operation: Operation; request: string };
  barrier: { operation: Operation; participants: number };
  clearEvents: undefined;
  observe: { email?: string; client?: string; settled?: boolean } | undefined;
  demoData: undefined;
  preparePlan: { email: string; habit: string; plan: string };
  prepareOrdinary: { email: string; habit: string[]; age: number; episodes: number[] };
};
export type Command = keyof Commands;
export type Request = {
  version: 1;
  run: string;
  id: string;
  command: Command;
  expires: number;
  payload: Commands[Command];
};
const state: Record<Command, string> = {
  begin: "ready",
  end: "closed",
  bind: "bound",
  time: "applied",
  reject: "armed",
  hold: "armed",
  lose: "armed",
  barrier: "armed",
  release: "released",
  dropHeld: "dropped",
  clearEvents: "cleared",
  observe: "observed",
  demoData: "observed",
  preparePlan: "prepared",
  prepareOrdinary: "prepared",
};
const envelope = z.strictObject({
  version: z.literal(1),
  run: id,
  id,
  command: id,
  ok: z.literal(true),
  state: id,
  applied: z.unknown(),
  data: snapshot,
  target: deployment.optional(),
  at: time.optional(),
});
export function validate(req: Request, input: unknown) {
  const result = envelope.safeParse(input);
  assert(result.success, "Некорректный ответ окружения на " + req.command);
  const r = result.data;
  assert(Date.now() <= req.expires, "Ответ просрочен");
  assert.deepEqual(
    [r.run, r.id, r.command, r.state],
    [req.run, req.id, req.command, state[req.command]],
    "Чужая команда или состояние",
  );
  assert.deepEqual(r.applied, req.payload ?? null, "Не подтверждены параметры команды");
  if (req.command === "time")
    assert.equal(r.at, (req.payload as Commands["time"]).at, "Часы не установлены");
  if (req.command === "begin")
    assert.deepEqual(r.target, (req.payload as Commands["begin"]).target, "Не та сборка");
  checkSnapshot(req, r.data);
  return r.data;
}
function checkSnapshot(req: Request, data: z.infer<typeof snapshot>) {
  const events = data.events;
  assert(
    events.every((e, i) => !i || e.seq > events[i - 1].seq),
    "Нарушен порядок событий",
  );
  verifyIdentities(events);
  if (req.command === "clearEvents") assert.equal(events.length, 0);
  if (req.command === "end" || (req.payload as Commands["observe"])?.settled)
    assert.deepEqual(data.pending, []);
  if (req.command === "observe" || req.command === "demoData") {
    const expected = data.habits.flatMap((h) => h.dates.map((date) => ({ habit: h.id, date })));
    assert.equal(
      new Set(data.habits.map((h) => h.id)).size,
      data.habits.length,
      "Повтор ID привычки",
    );
    const actual = data.episodes.map(pair).sort(),
      listed = expected.map(pair).sort();
    assert.equal(new Set(actual).size, actual.length, "Повтор эпизода");
    assert.equal(new Set(listed).size, listed.length, "Повтор даты привычки");
    assert.deepEqual(actual, listed, "Расхождение независимых выборок эпизодов");
  }
}
export function verifyMail(
  actual: { id: string; recipient: string }[],
  expected: { id: string; recipient: string }[],
  counts: Map<string, number>,
) {
  assert.deepEqual(actual, expected, "Расхождение Mailpit и журнала завершённых отправок");
  assert.equal(new Set(actual.map((m) => m.id)).size, actual.length, "Повтор сообщения");
  const totals = new Map<string, number>();
  for (const item of actual) totals.set(item.recipient, (totals.get(item.recipient) ?? 0) + 1);
  assert.deepEqual(totals, counts, "Лишнее письмо или неверный адресат");
}
export function checkLifetime(expires: number, now: number) {
  assert(expires * 1000 > now + 31 * 86400000, "Срок cookie меньше интервала наблюдения");
}
function pair(e: z.infer<typeof episode>) {
  return JSON.stringify([e.habit, e.date]);
}
function verifyIdentities(events: Event[]) {
  const requests = new Map<string, Event[]>();
  for (const event of events) {
    const group = requests.get(event.request) ?? [];
    group.push(event);
    requests.set(event.request, group);
  }
  for (const own of requests.values()) identity(own, own[0]);
}
function checkOutcome(own: Event[]) {
  const delivered = own.find((e) => e.phase === "delivered");
  if (!delivered) return;
  const rejected = own.find((e) => e.phase === "rejected");
  const committed = own.find((e) => e.phase === "committed");
  const failed = ["denied", "error", "limit"].includes(delivered.outcome ?? "");
  if (rejected)
    assert(rejected.seq < delivered.seq && failed, "Отказ несовместим с успешной доставкой");
  if (committed) assert(committed.seq < delivered.seq && !failed, "После фиксации доставлен отказ");
}
function checkWrite(own: Event[], start: Event) {
  const [first] = own;
  assert.equal(first.phase, "sent", "Нет отправки этой операции");
  assert.equal(own.filter((e) => e.phase === "sent").length, 1);
  assert(
    own.every((e) => e.habit === undefined || e.habit === first.habit),
    "Смена привычки",
  );
  if (start.operation !== "episode") return;
  assert(
    own.every((e) => e.date === undefined || e.date === first.date),
    "Смена даты эпизода",
  );
  const committed = own.find((e) => e.phase === "committed");
  if (committed)
    assert(
      own.some((e) => e.phase === "received" && e.seq < committed.seq),
      "Нет получения до фиксации",
    );
}
function identity(own: Event[], start: Event) {
  if (!["login", "send", "session"].includes(start.operation))
    assert(start.owner && start.session, "Нет владельца или сессии");
  assert(
    own.every(
      (e) =>
        e.owner === start.owner &&
        e.session === start.session &&
        e.key === start.key &&
        e.operation === start.operation &&
        e.client === start.client,
    ),
    "Смена операции, владельца, клиента, ключа или сессии",
  );
  checkOutcome(own);
  if (["episode", "remove"].includes(start.operation)) checkWrite(own, start);
  for (const group of [
    ["lost", "delivered"],
    ["committed", "rejected"],
  ])
    assert(own.filter((e) => group.includes(e.phase)).length <= 1, "Противоречивые исходы");
}
export function activeHolds(events: Event[], operation: Operation) {
  const finished = new Set(
    events.filter((e) => e.phase === "lost" || e.phase === "delivered").map((e) => e.request),
  );
  return events.filter(
    (e) => e.operation === operation && e.phase === "held" && !finished.has(e.request),
  );
}
export function chain(events: Event[], start: Event, phases: Event["phase"][]) {
  const own = events.filter((e) => e.request === start.request);
  identity(own, start);
  const steps = phases.map((phase) => {
    const hits = own.filter((e) => e.phase === phase);
    assert.equal(hits.length, 1, "Ожидалась единственная фаза " + phase);
    return hits[0];
  });
  assert(
    steps.every((e, i) => !i || e.seq > steps[i - 1].seq),
    "Фазы не по порядку",
  );
  return steps;
}
export function completed(events: Event[], match: (e: Event) => boolean, outcome: string) {
  const starts = events.filter((e) => e.phase === "sent" && match(e));
  assert.equal(starts.length, 1, "Нужна единственная отправка для этого клиента");
  const [, answer] = chain(events, starts[0], ["sent", "delivered", "settled"]);
  assert.equal(answer.outcome, outcome, "Не подтверждён результат операции");
  return answer;
}
export function checkExclusion(events: Event[], list: Event, episode?: Event) {
  const [sent] = chain(events, list, ["sent", list.phase]);
  const expected = [];
  if (episode) {
    const [write] = chain(events, episode, ["sent", "held"]);
    assert(write.key && write.habit && write.date);
    assert.deepEqual([write.habit, write.date], [episode.habit, episode.date]);
    assert.deepEqual(
      [sent.client, sent.owner, sent.session],
      [write.client, write.owner, write.session],
    );
    assert(sent.seq > episode.seq);
    expected.push({ habit: write.habit, operationId: write.key, date: write.date });
  }
  assert.deepEqual(sent.excluded, expected);
  assert.deepEqual(list.excluded, expected);
}
export function checkMidnightWrite(events: Event[], held: Event, point: Point, midnight: number) {
  const phases: Event["phase"][] =
    point === "request"
      ? ["sent", "held", "received", "committed", "delivered", "settled"]
      : ["sent", "received", "committed", "held", "delivered", "settled"];
  const steps = chain(events, held, phases);
  const before = point === "request" ? 2 : 4;
  assert(
    steps.slice(0, before).every((e) => e.at < midnight),
    "Ожидалось до полуночи",
  );
  assert(
    steps.slice(before).every((e) => e.at >= midnight),
    "Ожидалось после полуночи",
  );
}
function requestLost(events: Event[], request: string) {
  assert(
    events
      .filter((e) => e.request === request)
      .every((e) => ["sent", "held", "lost", "settled"].includes(e.phase)),
    "Запрос дошёл до сервера",
  );
}
export type TargetHabit = { id: string; owner: string; client: string };
function targetHabit(event: Event, target?: TargetHabit) {
  assert(target, "Не задана исходная привычка");
  assert.deepEqual(
    [event.habit, event.owner, event.client],
    [target.id, target.owner, target.client],
    "Другая цель операции",
  );
}
export function episodeLoss(events: Event[], point: Point, target: TargetHabit, date: string) {
  const attempts = events.filter((e) => e.phase === "sent" && e.operation === "episode");
  assert.equal(attempts.length, point === "request" ? 1 : 2);
  for (const attempt of attempts) {
    targetHabit(attempt, target);
    assert.equal(attempt.date, date);
    assert.equal(attempt.cause, "manual");
    assert(attempt.key);
  }
  const [first, retry] = attempts;
  if (point === "request") {
    chain(events, first, ["sent", "lost"]);
    requestLost(events, first.request);
    return;
  }
  const lost = chain(events, first, ["sent", "received", "committed", "lost"])[3];
  assert(retry.seq > lost.seq);
  assert.equal(retry.session, first.session);
  assert.notEqual(retry.key, first.key);
  const answer = chain(events, retry, ["sent", "received", "delivered", "settled"])[2];
  assert.equal(answer.outcome, "ok");
}
export function loss(
  events: Event[],
  op: Operation,
  follow: Operation,
  point: Point,
  unknown: boolean,
  target?: TargetHabit,
) {
  const sent = events.filter((e) => e.operation === op && e.phase === "sent");
  assert.equal(sent.length, 1);
  const first = sent[0];
  if (op === "remove") targetHabit(first, target);
  assert(first.key);
  assert(first.session);
  assert(first.owner);
  const phases: Event["phase"][] =
    point === "request" ? ["sent", "lost"] : ["sent", "received", "committed", "lost"];
  const lost = chain(events, first, phases).at(-1)!;
  if (point === "request") requestLost(events, first.request);
  const reads = events.filter(
    (e) =>
      e.operation === follow && e.phase === "sent" && e.client === first.client && e.seq > lost.seq,
  );
  assert.equal(reads.length, 1);
  const read = reads[0];
  assert.equal(read.owner, first.owner);
  assert.equal(read.session, first.session);
  if (unknown) requestLost(events, read.request);
  assert.equal(read.cause, first.request);
  const [, answer] = chain(events, read, ["sent", unknown ? "lost" : "delivered"]);
  if (!unknown) assert.equal(answer.outcome, follow === "session" ? "anonymous" : "ok");
  return answer;
}

export function verifyBarrier(events: Event[], clients: string[], winner: Event) {
  const sent = events.filter((e) => e.phase === "sent");
  assert.equal(sent.length, 2);
  assert(sent.every((e) => e.owner && e.owner === winner.owner && e.operation === "create"));
  assert.equal(new Set(sent.map((e) => e.session)).size, 2);
  assert.deepEqual(new Set(sent.map((e) => e.client)), new Set(clients));
  assert.equal(new Set(sent.map((e) => e.key)).size, 2);
  assert.equal(events.filter((e) => e.phase === "committed").length, 1);
  assert.equal(events.filter((e) => e.phase === "rejected").length, 1);
  const steps = sent.map((start) => {
    assert(start.key);
    const won = start.request === winner.request;
    const path = chain(events, start, [
      "sent",
      "waiting",
      "released",
      won ? "committed" : "rejected",
      "delivered",
    ]);
    assert.equal(path[4].outcome, won ? "ok" : "limit");
    return path;
  });
  assert(
    Math.max(...steps.map((p) => p[1].seq)) < Math.min(...steps.map((p) => p[2].seq)),
    "Нет перекрытия отправок",
  );
}
