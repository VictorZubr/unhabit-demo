import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  verifyBarrier,
  episodeLoss,
  completed,
  activeHolds,
  checkExclusion,
  checkMidnightWrite,
  panelFlag,
  checkLifetime,
  verifyMail,
  validate,
  loss,
  chain,
  type Event,
  type Request,
} from "../../e2e/fixtures/protocol.ts";

const req: Request = {
  version: 1,
  run: "run",
  id: "id",
  command: "time",
  expires: Date.now() + 60000,
  payload: { at: 100 },
};
const data = {
  events: [],
  sessions: [],
  accounts: [],
  settings: [],
  habits: [],
  episodes: [],
  pending: [],
  mail: [],
  sessionCookie: null,
};
const response = {
  version: 1,
  run: req.run,
  id: req.id,
  command: "time",
  state: "applied",
  applied: req.payload,
  ok: true,
  at: 100,
  data,
};
test("ответ подтверждает конкретные часы, команду и запуск", () => {
  validate(req, response);
  assert.throws(() => validate(req, {}));
  for (const patch of [
    { ok: false },
    { error: "unavailable" },
    { version: 2 },
    { id: "x" },
    { run: "x" },
    { command: "end" },
    { state: "armed" },
    { at: 101 },
    { applied: { at: 0 } },
  ]) {
    assert.throws(() => validate(req, { ...response, ...patch }));
  }
  assert.throws(() => validate({ ...req, expires: 1 }, response));
});
test("окружение подтверждает артефакт и режим панели", () => {
  const target = {
    mode: "prod" as const,
    build: "a",
    url: "http://localhost",
    panel: false,
    serverPanel: false,
    buildFlag: panelFlag("prod", undefined),
    runtimeFlag: panelFlag("prod", undefined),
  };
  const payload = { target, email: "a@example.com", timezone: "UTC" };
  const begin = { ...req, command: "begin" as const, payload };
  const answer = { ...response, command: "begin", state: "ready", applied: payload, target };
  validate(begin, answer);
  for (const patch of [
    { mode: "off" },
    { build: "b" },
    { panel: true },
    { serverPanel: true },
    { buildFlag: "off" },
    { runtimeFlag: "default" },
    { url: "http://localhost/prototype" },
  ])
    assert.throws(() => validate(begin, { ...answer, target: { ...target, ...patch } }));
});
test("манифест отличает незаданные флаги от принудительного отключения", () => {
  assert.equal(panelFlag("dev", "on"), "default");
  assert.equal(panelFlag("off", "on"), "off");
  assert.equal(panelFlag("prod", undefined), "on");
  for (const setting of ["off", "default"] as const) {
    const target = {
      mode: "prod" as const,
      build: "b",
      url: "http://localhost",
      panel: false,
      serverPanel: false,
      buildFlag: panelFlag("prod", setting),
      runtimeFlag: panelFlag("prod", setting),
    };
    const payload = { target, email: "a@example.com", timezone: "UTC" };
    const begin = { ...req, command: "begin" as const, payload };
    const answer = { ...response, command: "begin", state: "ready", applied: payload, target };
    validate(begin, answer);
    const other = setting === "off" ? "default" : "off";
    assert.throws(() => validate(begin, { ...answer, target: { ...target, runtimeFlag: other } }));
    assert.throws(() => validate(begin, { ...answer, target: { ...target, buildFlag: other } }));
  }
});
test("эпизоды удалённой записи видны независимо от списка", () => {
  const read = { ...req, command: "observe" as const, payload: undefined };
  const answer = { ...response, command: "observe", state: "observed", applied: null };
  validate(read, answer);
  assert.throws(() =>
    validate(read, {
      ...answer,
      data: { ...data, episodes: [{ habit: "old", date: "2026-01-09" }] },
    }),
  );
});
function journal(): Event[] {
  const phases: Event["phase"][] = ["sent", "received", "committed", "lost", "sent", "delivered"];
  return phases.map((phase, i) => ({
    seq: i + 1,
    at: 1,
    phase,
    client: "a",
    session: "s",
    owner: "a",
    key: "k",
    operation: i < 4 ? "logout" : "session",
    request: i < 4 ? "first" : "read",
    cause: "first",
    outcome: "anonymous",
  }));
}
test("EPISODE-16 различает задержку запроса до получения и ответа после фиксации", () => {
  const write: Event = {
    ...journal()[0],
    operation: "episode",
    habit: "h",
    date: "2026-01-09",
    outcome: "ok",
  };
  const trace = (phases: Event["phase"][], boundary: number) =>
    phases.map((phase, i) => ({ ...write, seq: i + 1, phase, at: i < boundary ? 99 : 102 }));
  const request = trace(["sent", "held", "received", "committed", "delivered", "settled"], 2);
  const response = trace(["sent", "received", "committed", "held", "delivered", "settled"], 4);
  checkMidnightWrite(request, request[1], "request", 100);
  checkMidnightWrite(response, response[3], "response", 100);
  const early = trace(["sent", "received", "held", "committed", "delivered", "settled"], 3);
  assert.throws(() => checkMidnightWrite(early, early[2], "request", 100));
  assert.throws(() => checkMidnightWrite(early, early[2], "response", 100));
  request[2].at = 99;
  assert.throws(() => checkMidnightWrite(request, request[1], "request", 100));
  response[2].at = 102;
  assert.throws(() => checkMidnightWrite(response, response[3], "response", 100));
});
test("сверка потери исключает чужой клиент, неверный ключ, ошибку и активный вход", () => {
  const check = (events: Event[]) => loss(events, "logout", "session", "response", false);
  check(journal());
  for (const patch of [
    { outcome: "active" },
    { outcome: "error" },
    { client: "b" },
    { owner: "other" },
    { owner: undefined },
    { key: "other" },
    { session: "other" },
    { request: "other" },
  ]) {
    const events = journal();
    Object.assign(events[5], patch);
    assert.throws(() => check(events));
  }
  assert.throws(() => loss(journal(), "logout", "session", "request", false));
});
test("чужая доставка и поздняя фиксация не замыкают цепочку", () => {
  const events = journal();
  assert.throws(() => chain(events, events[0], ["sent", "delivered"]));
  [events[2].seq, events[3].seq] = [events[3].seq, events[2].seq];
  assert.throws(() => loss(events, "logout", "session", "response", false));
});

test("контрольный вход требует свежего anonymous в привязанной вкладке", () => {
  const events = journal().slice(4);
  events.push({ ...events[1], phase: "settled", seq: 7 });
  const verify = (events: Event[]) =>
    completed(
      events,
      (e) => e.client === "a" && e.operation === "session" && e.seq > 4,
      "anonymous",
    );
  verify(events);
  for (const outcome of ["active", "error"] as const)
    assert.throws(() => verify(events.map((e) => ({ ...e, outcome }))));
  assert.throws(() => verify(events.map((e) => ({ ...e, client: "b" }))));
  assert.throws(() => verify(events.map((e) => ({ ...e, seq: e.seq - 3 }))));
  assert.throws(() => verify(events.slice(0, 2)));
});
test("доставленный или потерянный ответ не подтверждает удержание повторного чтения", () => {
  const first: Event = { ...journal()[0], operation: "list" };
  const second: Event = { ...first, seq: 4, request: "second" };
  const next: Event = { ...second, seq: 5, phase: "held" };
  for (const phase of ["delivered", "lost"] as const) {
    const events: Event[] = [
      first,
      { ...first, seq: 2, phase: "held" },
      { ...first, seq: 3, phase },
      second,
    ];
    assert.deepEqual(activeHolds(events, "list"), []);
    assert.deepEqual(activeHolds([...events, next], "list"), [next]);
  }
});
test("суточная и непостоянная cookie не выдерживают 31 день", () => {
  const now = Date.now();
  for (const expiry of [-1, now / 1000 + 86400]) assert.throws(() => checkLifetime(expiry, now));
  checkLifetime(now / 1000 + 32 * 86400, now);
});
test("лишний адресат, перестановка и запоздалый дубль", () => {
  const a = { id: "1", recipient: "a" },
    b = { id: "2", recipient: "b" };
  const counts = new Map([
    ["a", 1],
    ["b", 1],
  ]);
  verifyMail([a, b], [a, b], counts);
  for (const actual of [
    [a, b, a],
    [b, a],
    [a, { ...b, recipient: "a" }],
  ])
    assert.throws(() => verifyMail(actual, [a, b], counts));
  assert.throws(() => verifyMail([a, b], [a, b], new Map([["a", 1]])));
});

test("два разных кандидата должны ждать до первого разрешения", () => {
  const events = ["a", "b"].flatMap((client, i) => {
    const phases: Event["phase"][] = [
      "sent",
      "waiting",
      "released",
      i ? "rejected" : "committed",
      "delivered",
    ];
    return phases.map((phase, j): Event => ({
      operation: "create",
      at: 1,
      client,
      request: client,
      owner: "same",
      session: client,
      key: client,
      phase,
      seq: 2 * j + i + 1,
      outcome: i ? "limit" : "ok",
    }));
  });
  const check = (journal: Event[]) => verifyBarrier(journal, ["a", "b"], events[3]);
  check(events);
  assert.throws(() => check(events.map((e) => ({ ...e, owner: e.client }))));
  assert.throws(() => check(events.map((e) => ({ ...e, session: "same" }))));
  assert.throws(() => check(events.slice(0, 5)));
  assert.throws(() => check(events.map((e, i) => ({ ...e, seq: i + 1 }))));
  assert.throws(() => check(events.map((e) => ({ ...e, key: "same" }))));
});

test("обрыв сверки исключает получение и доставку в любом порядке", () => {
  const check = (events: Event[]) => loss(events, "logout", "session", "response", true);
  const events = journal();
  events[5].phase = "lost";
  check(events);
  for (const phase of ["delivered", "received", "rejected", "lost"] as const) {
    const extra = { ...events[5], phase, seq: 7 };
    assert.throws(() => check([...events, extra]));
    assert.throws(() =>
      check([...events.slice(0, 5), { ...extra, seq: 6 }, { ...events[5], seq: 7 }]),
    );
  }
  assert.throws(() => check([...events, { ...events[3], seq: 7, phase: "delivered" }]));
});
test("исключение привязано к отправленной операции и снимается при новом чтении", () => {
  const base = { ...journal()[0], habit: "h", date: "2026-01-09" };
  const write: Event = { ...base, operation: "episode" };
  const held: Event = { ...write, phase: "held", seq: 2 };
  const item = { habit: "h", date: base.date, operationId: "k" };
  const list: Event = { ...base, operation: "list", request: "list", seq: 3, excluded: [item] };
  const answer: Event = { ...list, phase: "delivered", seq: 4 };
  const check = () => checkExclusion([write, held, list, answer], answer, held);
  check();
  for (const operationId of ["", "other"]) {
    list.excluded = [{ ...item, operationId }];
    assert.throws(check);
    answer.excluded = list.excluded;
    assert.throws(check);
  }
  list.excluded = [];
  assert.throws(() => checkExclusion([list, answer], answer));
  answer.excluded = [];
  checkExclusion([list, answer], answer);
});
test("одна дата допустима у разных привычек, дубли запрещены в каждой выборке", () => {
  const date = "2026-01-01",
    next = "2026-01-02";
  const habit = {
    id: "a",
    name: "n",
    plan: "p",
    definition: "d",
    owner: "o",
    start: date,
    dates: [date],
  };
  const entry = { habit: "a", date };
  function read(habits: unknown[], episodes: unknown[]) {
    validate(
      { ...req, command: "observe", payload: undefined },
      {
        ...response,
        command: "observe",
        state: "observed",
        applied: null,
        data: { ...data, habits, episodes },
      },
    );
  }
  read([habit, { ...habit, id: "b" }], [{ habit: "b", date }, entry]);
  assert.throws(() => read([habit, habit], [entry, entry]));
  assert.throws(() => read([{ ...habit, dates: [date, date] }], [entry, entry]));
  assert.throws(() =>
    read(
      [{ ...habit, dates: [date, date, next] }],
      [entry, { ...entry, date: next }, { ...entry, date: next }],
    ),
  );
});

const target = { id: "middle", owner: "a", client: "a" };
const date = "2026-01-09";
function write(...phases: Event["phase"][]): Event[] {
  return phases.map((phase, i) => ({
    ...journal()[0],
    phase,
    seq: i + 1,
    operation: "episode",
    habit: target.id,
    date,
    cause: "manual",
    outcome: phase === "delivered" ? "ok" : undefined,
  }));
}
test("обрыв удаления проверяется для выбранной привычки", () => {
  const events = journal().filter((e) => ![2, 3].includes(e.seq));
  for (const event of events) {
    event.operation = event.request === "first" ? "remove" : "list";
    event.outcome = "ok";
  }
  const check = (habit?: string) =>
    loss(
      events.map((e) => ({ ...e, habit: e.operation === "remove" ? habit : undefined })),
      "remove",
      "list",
      "request",
      false,
      target,
    );
  check("middle");
  assert.throws(() => check("third"));
  assert.throws(() => check());
});
test("отказ нельзя совместить с успешной доставкой", () => {
  const events = write("sent", "held", "rejected", "delivered", "settled");
  assert.throws(() => completed(events, () => true, "ok"));
  events[3].outcome = "error";
  completed(events, () => true, "error");
  events[1].phase = "received";
  events[2].phase = "committed";
  assert.throws(() => completed(events, () => true, "error"));
});
test("повтор после фиксации связан с двумя конкретными запросами", () => {
  const events = [
    ...write("sent", "received", "committed", "lost"),
    ...write("sent", "received", "delivered", "settled").map((e) => ({
      ...e,
      seq: e.seq + 4,
      request: "second",
      key: "k2",
    })),
  ];
  const check = (log: Event[]) => episodeLoss(log, "response", target, date);
  check(events);
  assert.throws(() =>
    check(events.map((e) => ([3, 4].includes(e.seq) ? { ...e, request: "orphan" } : e))),
  );
  assert.throws(() => check(events.slice(0, 7)));
  assert.throws(() => check(events.filter((e) => e.phase !== "delivered")));
  assert.throws(() => check(events.map((e) => ({ ...e, key: "same" }))));
  assert.throws(() => check(events.map((e) => (e.seq === 7 ? { ...e, habit: "other" } : e))));
});
test("обрыв до сервера исключает обработку и чужую потерю", () => {
  const check = (log: Event[]) => episodeLoss(log, "request", target, date);
  check(write("sent", "lost"));
  for (const phase of ["committed", "received", "rejected", "delivered"] as const)
    assert.throws(() => check(write("sent", phase, "lost")));
  const events = write("sent", "lost");
  events[1].request = "orphan";
  assert.throws(() => check(events));
});
