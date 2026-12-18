"""Isolated ASGI host and observer for the accepted browser suites."""

import asyncio
import json
import socketserver
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from hashlib import sha256
from http.cookies import SimpleCookie
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import psycopg
from fastapi.staticfiles import StaticFiles
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict
from uvicorn.protocols.http.h11_impl import H11Protocol

from unhabit.bootstrap import create_app
from unhabit.infrastructure.mail import smtp_mail
from unhabit.infrastructure.settings import Settings

OPERATIONS = {
    "/api/session": "session",
    "/api/session/logout": "logout",
    "/api/access/request": "send",
    "/api/access/replace": "send",
    "/api/access/verify": "login",
    "/api/today": "list",
    "/api/habits": "create",
    "/api/episodes": "episode",
}
current = ContextVar("exchange")
STATES = dict(
    begin="ready",
    end="closed",
    bind="bound",
    time="applied",
    hold="armed",
    reject="armed",
    release="released",
    dropHeld="dropped",
    lose="armed",
    observe="observed",
    demoData="observed",
    clearEvents="cleared",
    preparePlan="prepared",
)


def acceptance_database(url):
    dsn = url.replace("postgresql+psycopg://", "postgresql://", 1)
    settings = conninfo_to_dict(dsn)
    if settings.get("host") != "127.0.0.1" or settings.get("dbname") not in {
        "unhabit_e2e",
        "unhabit_plans_review",
        "unhabit_plans_probe",
        "unhabit_episodes_review",
        "unhabit_episodes_probe",
    }:
        raise ValueError("An explicitly reserved local acceptance database is required")
    return dsn


class Unavailable(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.sendall(b"421 Temporary failure\r\n")


class StandProtocol(H11Protocol):
    """Expose the transport only to the isolated observer, for real connection loss."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        app = self.app

        async def exchange(scope, receive, send):
            scope["state"]["abort_exchange"] = self.abort_exchange
            await app(scope, receive, send)

        self.app = exchange

    def abort_exchange(self):
        self.cycle.disconnected = True
        self.transport.abort()


def refuse_delivery(address, code):
    # Exercise the actual SMTP client, including its error handling.
    with socketserver.TCPServer(("127.0.0.1", 0), Unavailable) as server:
        server.timeout = 6
        worker = threading.Thread(target=server.handle_request, daemon=True)
        worker.start()
        smtp_mail(Settings(smtp_port=server.server_address[1]))(address, code)


class Run:
    def __init__(self, key, email, inbox):
        self.key = key
        self.email = email
        self.inbox = inbox
        self.at = None
        self.demo_clock_owner = None
        self.clients = set()
        self.events = []
        self.seq = 0
        self.event_lock = threading.Condition()
        self.mail_lock = threading.Lock()
        self.pending = set()
        self.mail = []
        self.holds = set()
        self.rejections = set()
        self.losses = set()
        self.gates = {}
        self.dropped = set()
        self.lease = time.monotonic() + 180

    def now(self):
        return (
            datetime.now(UTC)
            if self.at is None
            else datetime.fromtimestamp(self.at / 1000, UTC)
        )

    def record(self, phase, **extra):
        with self.event_lock:
            self.seq += 1
            self.events.append(
                dict(
                    **current.get(),
                    seq=self.seq,
                    phase=phase,
                    at=round(self.now().timestamp() * 1000),
                    **extra,
                )
            )

    def request_started(self, request):
        with self.event_lock:
            self.pending.add(request)
            self.record("sent")

    def request_finished(self, request):
        with self.event_lock:
            self.record("settled")
            self.pending.remove(request)
            self.dropped.discard(request)
            self.event_lock.notify_all()

    def deliver(self, sender, address, code):
        self.record("issued")
        reject = self.take_rejection("send")
        gate = self.hold_response("send")
        if gate and not gate.wait(30):
            raise TimeoutError("SMTP hold expired")
        if reject:
            return refuse_delivery(address, code)
        with self.mail_lock:
            sender(address, code)
            self.record("mailed")
            self.register_mail(address)

    def register_mail(self, address):
        messages = (
            httpx.get(self.inbox, params={"limit": 100}, trust_env=False)
            .raise_for_status()
            .json()["messages"]
        )
        known = {item["id"] for item in self.mail}
        fresh = [item for item in messages if item["ID"] not in known]
        if len(fresh) != 1 or [to["Address"] for to in fresh[0]["To"]] != [address]:
            raise RuntimeError("Cannot correlate SMTP delivery with Mailpit")
        with self.event_lock:
            self.mail.append(dict(id=fresh[0]["ID"], recipient=address))

    def snapshot(self, db, payload):
        with self.event_lock:
            if payload.get("settled"):
                self.wait_idle()
            # Keep the no-pending check and snapshot atomic with new requests.
            with db.transaction():
                db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                return self.read_snapshot(db, payload)

    def read_snapshot(self, db, payload):
        email = payload.get("email", self.email)
        users = db.execute("SELECT id FROM users WHERE email=%s", (email,)).fetchall()
        sessions = db.execute(
            "SELECT s.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.email=%s",
            (email,),
        ).fetchall()
        habits = db.execute(
            "SELECT h.id, h.user_id, h.name, h.definition, h.plan, h.start_date "
            "FROM habits h JOIN users u ON u.id=h.user_id "
            "WHERE u.email=%s ORDER BY h.position",
            (email,),
        ).fetchall()
        dates = dict(
            db.execute(
                "SELECT h.id, array_agg(e.local_date ORDER BY e.local_date) "
                "FROM habits h JOIN episodes e ON e.habit_id=h.id "
                "JOIN users u ON u.id=h.user_id WHERE u.email=%s GROUP BY h.id",
                (email,),
            ).fetchall()
        )
        episodes = db.execute(
            "SELECT e.habit_id, e.local_date FROM episodes e JOIN habits h ON h.id=e.habit_id "
            "JOIN users u ON u.id=h.user_id WHERE u.email=%s ORDER BY e.local_date, e.habit_id",
            (email,),
        ).fetchall()
        return dict(
            accounts=[str(row[0]) for row in users],
            sessions=[str(row[0]) for row in sessions],
            events=self.events.copy(),
            pending=list(self.pending),
            mail=self.mail.copy(),
            habits=[
                dict(
                    id=str(habit),
                    owner=str(owner),
                    name=name,
                    definition=definition,
                    plan=plan,
                    start=start.isoformat(),
                    dates=[day.isoformat() for day in dates.get(habit, [])],
                )
                for habit, owner, name, definition, plan, start in habits
            ],
            episodes=[
                dict(habit=str(habit), date=day.isoformat()) for habit, day in episodes
            ],
            domainTime=self.domain_time(db),
            settings=[],
            sessionCookie="unhabit_session",
        )

    def domain_time(self, db):
        clock = db.execute(
            "SELECT c.anchor_at, c.base_at, c.paused FROM demo_clocks c "
            "WHERE c.user_id=%s",
            (self.demo_clock_owner,),
        ).fetchone()
        now = self.now()
        if clock:
            anchor, base, paused = clock
            now = anchor if paused else anchor + (now - base)
        return round(now.timestamp() * 1000)

    def wait_idle(self):
        if not self.event_lock.wait_for(lambda: not self.pending, timeout=6):
            raise TimeoutError("Unfinished HTTP exchange")

    def apply(self, command, payload, db):
        if command == "bind":
            self.clients.add(payload["client"])
        elif command == "time":
            self.at = payload["at"]
        elif command == "clearEvents":
            with self.event_lock:
                self.events.clear()
        elif command in ("hold", "reject", "release", "dropHeld", "lose"):
            self.delivery_command(command, payload)
        elif command == "preparePlan":
            prepare_plan(db, payload)
        elif command == "end":
            with self.event_lock:
                for gate in self.gates.values():
                    gate.set()
                self.wait_idle()

    def delivery_command(self, command, payload):
        operation = payload["operation"]
        point = payload.get("point", "response")
        if (
            command == "lose"
            and operation == "episode"
            and point in {"request", "response"}
        ):
            with self.event_lock:
                self.losses.add((operation, point))
            return
        if (
            operation not in {"send", "list", "create", "episode"}
            or point != "response"
        ):
            raise ValueError("Unsupported operation")
        with self.event_lock:
            if command == "reject":
                self.rejections.add(operation)
            elif command == "hold":
                self.holds.add(operation)
            else:
                request = payload["request"]
                if command == "dropHeld":
                    self.dropped.add(request)
                self.gates.pop(request).set()

    def take_loss(self, operation, point):
        with self.event_lock:
            key = (operation, point)
            if key not in self.losses:
                return False
            self.losses.remove(key)
            return True

    def take_rejection(self, operation):
        with self.event_lock:
            if operation not in self.rejections:
                return False
            self.rejections.remove(operation)
            return True

    def hold_response(self, operation):
        with self.event_lock:
            if operation not in self.holds:
                return None
            self.holds.remove(operation)
            gate = self.gates[current.get()["request"]] = threading.Event()
        self.record("held")
        return gate


def prepare_plan(db, payload):
    updated = db.execute(
        "UPDATE habits h SET plan=%s FROM users u "
        "WHERE u.id=h.user_id AND u.email=%s AND h.id=%s",
        (payload["plan"], payload["email"], payload["habit"]),
    )
    if updated.rowcount != 1:
        raise ValueError("Missing habit for preparePlan")


def response_body(message):
    try:
        return json.loads(message.get("body", b""))
    except ValueError, UnicodeError:
        return {}


def outcome(status_code, data):
    if status_code >= 500:
        return "error"
    if status_code >= 400:
        return "denied"
    if "authenticated" in data:
        return "active" if data["authenticated"] else "anonymous"
    if "habits" in data or status_code == 204:
        return "limit" if data.get("status") == "limit" else "ok"
    return {
        "sent": "ok",
        "verified": "ok",
        "active": "active",
        "delivery_failed": "error",
    }.get(data.get("status"), "denied")


def document_headers(scope, send, target):
    async def forward(message):
        if scope["path"] == "/" and message["type"] == "http.response.start":
            message["headers"].extend(
                (f"x-e2e-{key}".encode(), target[key].encode())
                for key in ("build", "mode")
            )
        await send(message)

    return forward


async def request_body(receive):
    messages = [await receive()]
    while messages[-1].get("more_body"):
        messages.append(await receive())
    try:
        body = json.loads(b"".join(message.get("body", b"") for message in messages))
    except ValueError, UnicodeError:
        body = {}
    queued = iter(messages)

    async def replay():
        message = next(queued, None)
        return message if message is not None else await receive()

    return body if isinstance(body, dict) else {}, replay


def episode_facts(body):
    pressed = datetime.fromisoformat(body["pressedAt"])
    facts = dict(
        key=body["operationId"],
        habit=body["habitId"],
        date=pressed.astimezone(ZoneInfo(body["timezone"])).date().isoformat(),
        cause=body["trigger"],
    )
    if body.get("sentAt"):
        facts["clientAt"] = round(
            datetime.fromisoformat(body["sentAt"]).timestamp() * 1000
        )
    return facts


def list_exclusions(run, body, identity):
    pairs = body.get("pendingOperations", [])
    return [
        dict(habit=event["habit"], operationId=event["key"], date=event["date"])
        for pair in pairs
        for event in run.events
        if event["phase"] == "sent"
        and event.get("habit") == pair["habitId"]
        and event.get("key") == pair["operationId"]
        and event.get("owner") == identity.get("owner")
    ]


def response_facts(operation, body):
    if operation != "list" or "habits" not in body:
        return {}
    return dict(
        habits=[habit["name"] for habit in body["habits"]],
        localDate=body["today"],
    )


async def wait_for_response(run, operation):
    gate = run.hold_response(operation)
    if gate and not await asyncio.to_thread(gate.wait, 30):
        raise TimeoutError("HTTP hold expired")


def routes(entries, prefix=""):
    """Walk registered routes, including hidden and nested FastAPI routers."""
    for route in entries:
        if hasattr(route, "original_router"):
            yield from routes(
                route.original_router.routes, prefix + route.include_context.prefix
            )
        elif getattr(route, "routes", None):
            yield from routes(route.routes, prefix + route.path)
        else:
            for method in getattr(route, "methods", None) or ():
                yield prefix + route.path, method


def route_evidence(settings, catalog):
    app = create_app(settings)
    registered = sorted(routes(app.routes))
    panel = [entry for entry in registered if entry[0].startswith("/api/demo/")]
    if settings.has_demo:
        return dict(registered=registered, panel=panel, probes=[])
    if panel:
        raise RuntimeError(f"Registered panel commands with panel disabled: {panel}")
    with (
        TestClient(app, base_url=settings.app_origin) as browser,
        isolated_test_session(settings.database_url) as (email, cookie),
    ):
        browser.cookies.set("unhabit_session", cookie, path="/")
        session = browser.get("/api/session").json()
        if session.get("email") != email or not session["authenticated"]:
            raise RuntimeError("Wrong account for authenticated route probes")
        before = browser.get("/api/today").json()
        probes = [
            (
                path,
                method,
                browser.request(
                    method,
                    path,
                    headers={
                        "X-CSRF-Token": session["csrf"],
                        "Origin": settings.app_origin,
                    },
                ).status_code,
            )
            for path, method in catalog
        ]
        after = browser.get("/api/today").json()
        if before != after or browser.get("/api/session").json() != session:
            raise RuntimeError(
                "Panel probes changed the test account's data or session"
            )
    if any(status != 404 for _, _, status in probes):
        raise RuntimeError(f"Panel endpoints responded unexpectedly: {probes}")
    return dict(
        registered=registered,
        panel=panel,
        probes=probes,
        principal="authenticated-test-user",
        data_unchanged=True,
    )


@contextmanager
def isolated_test_session(database):
    user, session = uuid4(), uuid4()
    email = f"routes-{user.hex}@example.com"
    token = uuid4().hex
    hashed = sha256(token.encode()).hexdigest()
    with psycopg.connect(acceptance_database(database), autocommit=True) as db:
        with db.transaction():
            db.execute(
                "INSERT INTO users (id, email, is_test) VALUES (%s, %s, true)",
                (user, email),
            )
            db.execute(
                "INSERT INTO sessions (id, user_id, token_hash) VALUES (%s, %s, %s)",
                (session, user, hashed),
            )
        try:
            yield email, token
        finally:
            db.execute("DELETE FROM users WHERE id=%s", (user,))


class BrowserStand:
    def __init__(self, database, inbox, control):
        self.inbox = inbox
        self.control = control
        self.run = None
        self.target = None
        self.targets = {}
        self.closed = set()
        self.db = psycopg.connect(acceptance_database(database), autocommit=True)
        if not self.db.execute("SELECT pg_try_advisory_lock(18120)").fetchone()[0]:
            self.db.close()
            raise RuntimeError("A reserved, exclusive acceptance database is required")
        self.snapshot_db = psycopg.connect(
            acceptance_database(database), autocommit=True
        )
        self.stop = threading.Event()

    def deployment(self, target, settings, dist):
        sender = smtp_mail(settings)

        def send_mail(email, code):
            self.run.deliver(sender, email, code)

        app = create_app(
            settings,
            clock=lambda: self.run.now() if self.run else datetime.now(UTC),
            mail=send_mail,
            reject_habit_operation=lambda _db, _owner, operation: (
                self.run.take_rejection(operation)
            ),
        )
        target["serverPanel"] = any(
            path.startswith("/api/demo/") for path, _ in routes(app.routes)
        )
        self.targets[target["url"]] = target
        app.mount("/", StaticFiles(directory=dist, html=True))

        async def instance(scope, receive, send):
            await self.exchange(app, target, scope, receive, send)

        return instance

    async def exchange(self, app, target, scope, receive, send):
        if scope["type"] != "http":
            return await app(scope, receive, send)
        headers = dict(scope["headers"])
        abort = scope["state"].pop("abort_exchange")
        client = headers.pop(b"x-e2e-client", b"").decode()
        scope["headers"] = list(headers.items())
        run = self.run
        if not run or target != self.target or client not in run.clients:
            await send({"type": "http.response.start", "status": 403, "headers": []})
            return await send({"type": "http.response.body", "body": b""})
        operation = OPERATIONS.get(scope["path"])
        if not operation:
            if scope["path"] == "/api/demo/clock":
                run.demo_clock_owner = self.identity(headers).get("owner")
            return await app(scope, receive, document_headers(scope, send, target))
        identity = self.identity(headers)
        facts, receive = await self.request_facts(
            operation, scope, receive, run, identity
        )
        request = str(uuid4())
        token = current.set(
            dict(
                operation=operation, client=client, request=request, **identity, **facts
            )
        )
        run.request_started(request)
        try:
            if run.take_loss(operation, "request"):
                run.record("lost")
                abort()
            else:
                run.record("received")
                await app(scope, receive, self.observer(send, run, operation, abort))
        finally:
            run.request_finished(request)
            current.reset(token)

    async def request_facts(self, operation, scope, receive, run, identity):
        if operation == "create":
            body, receive = await request_body(receive)
            return dict(
                key=body["operationId"]
            ) if "operationId" in body else {}, receive
        if operation == "episode":
            body, receive = await request_body(receive)
            return episode_facts(body), receive
        if operation == "list":
            body = {}
            if scope["method"] == "POST":
                body, receive = await request_body(receive)
            return dict(excluded=list_exclusions(run, body, identity)), receive
        return {}, receive

    def identity(self, headers):
        cookie = SimpleCookie(headers.get(b"cookie", b"").decode())
        value = cookie.get("unhabit_session")
        if value is None:
            return {}
        hashed = sha256(value.value.encode()).hexdigest()
        match = self.db.execute(
            "SELECT id, user_id FROM sessions WHERE token_hash=%s", (hashed,)
        ).fetchone()
        return dict(session=str(match[0]), owner=str(match[1])) if match else {}

    def creation_id(self, event):
        match = self.db.execute(
            "SELECT id FROM habits WHERE user_id=%s AND operation_id=%s",
            (event["owner"], event["key"]),
        ).fetchone()
        return str(match[0]) if match else None

    def observer(self, send, run, operation, abort):
        start = None

        async def forward(message):
            nonlocal start
            if message["type"] == "http.response.start":
                start = message
                return
            body = response_body(message)
            result = outcome(start["status"], body)
            self.observe_habit_result(run, operation, result)
            if operation != "send":
                await wait_for_response(run, operation)
            if current.get()["request"] in run.dropped or run.take_loss(
                operation, "response"
            ):
                run.record("lost")
                abort()
                return
            await send(start)
            await send(message)
            run.record("delivered", outcome=result, **response_facts(operation, body))

        return forward

    def observe_habit_result(self, run, operation, result):
        if operation in {"list", "create", "episode"} and result != "ok":
            run.record("rejected", outcome=result)
        if operation == "create" and result == "ok":
            # Check the committed row through the observer's own connection.
            habit = self.creation_id(current.get())
            if habit:
                current.get()["habit"] = habit
                run.record("committed")
        if operation == "episode" and result == "ok":
            event = current.get()
            row = self.db.execute(
                "SELECT e.operation_id FROM episodes e JOIN habits h ON h.id=e.habit_id "
                "WHERE h.user_id=%s AND e.habit_id=%s AND e.local_date=%s",
                (event["owner"], event["habit"], event["date"]),
            ).fetchone()
            if row and str(row[0]) == event["key"]:
                run.record("committed")

    def reset(self):
        # The launcher reserves this database and inbox exclusively for the suite.
        self.db.execute(
            "TRUNCATE episodes, habits, sessions, users, auth_codes, request_limits, "
            "demo_send_failures, demo_habit_failures, demo_clocks"
        )
        httpx.delete(self.inbox, trust_env=False).raise_for_status()

    def close_run(self):
        self.reset()
        self.closed.add(self.run.key)
        self.run = None
        self.target = None

    def command(self, req):
        key, command = req["run"], req["command"]
        payload = req.get("payload") or {}
        if (
            req["version"] != 1
            or req["expires"] < time.time() * 1000
            or command not in STATES
        ):
            raise ValueError("Invalid command")
        if command == "begin" and not self.run and key not in self.closed:
            target = payload["target"]
            if target != self.targets.get(target["url"]):
                raise ValueError("Wrong deployment")
            self.reset()
            self.target = target
            self.run = Run(key, payload["email"], self.inbox)
        repeat = command == "end" and key in self.closed
        run = Run(key, "", self.inbox) if repeat else self.run
        if not run or run.key != key:
            raise ValueError("Inactive run")
        run.apply(command, payload, self.db)
        result = dict(
            version=1,
            run=key,
            id=req["id"],
            command=command,
            ok=True,
            state=STATES[command],
            applied=req.get("payload"),
            data=run.snapshot(self.snapshot_db, payload),
        )
        if command == "begin":
            result["target"] = self.target
        if command == "time":
            result["at"] = run.at
        if command == "end" and not repeat:
            self.close_run()
        return result

    def listen(self):
        while not self.stop.wait(0.01):
            if self.run and time.monotonic() > self.run.lease:
                self.run.apply("end", {}, self.db)
                self.close_run()
            for path in self.control.glob("*.request"):
                path = path.rename(path.with_suffix(".processing"))
                try:
                    response = self.command(
                        json.loads(path.read_text(encoding="utf-8"))
                    )
                except Exception as error:
                    print("Stand command failed:", type(error).__name__, flush=True)
                    response = {"ok": False}
                path.write_text(json.dumps(response), encoding="utf-8")
                path.replace(path.with_suffix(".response"))
