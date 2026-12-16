"""Isolated ASGI host for the email-sign-in acceptance suite only."""

import json
import os
import socketserver
import threading
import time
from contextvars import ContextVar
from datetime import UTC, datetime
from uuid import uuid4

import httpx
import psycopg
from fastapi.staticfiles import StaticFiles

from unhabit.bootstrap import create_app
from unhabit.infrastructure.mail import smtp_mail
from unhabit.infrastructure.settings import Settings

INBOX = "http://127.0.0.1:18026/api/v1/messages"
OPERATIONS = {
    "/api/session": "session",
    "/api/access/request": "send",
    "/api/access/replace": "send",
    "/api/access/verify": "login",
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
    observe="observed",
    clearEvents="cleared",
)


class Unavailable(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.sendall(b"421 Temporary failure\r\n")


def refuse_delivery(address, code):
    # Exercise the actual SMTP client, including its error handling.
    with socketserver.TCPServer(("127.0.0.1", 0), Unavailable) as server:
        server.timeout = 6
        worker = threading.Thread(target=server.handle_request, daemon=True)
        worker.start()
        smtp_mail(Settings(smtp_port=server.server_address[1]))(address, code)


class Run:
    def __init__(self, key, email):
        self.key = key
        self.email = email
        self.at = None
        self.clients = set()
        self.events = []
        self.seq = 0
        self.event_lock = threading.Lock()
        self.mail_lock = threading.Lock()
        self.pending = set()
        self.mail = []
        self.hold = self.reject = False
        self.gates = {}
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

    def deliver(self, sender, address, code):
        self.record("issued")
        reject, self.reject = self.reject, False
        if self.hold:
            self.hold = False
            gate = threading.Event()
            self.gates[current.get()["request"]] = gate
            self.record("held")
            if not gate.wait(30):
                raise TimeoutError("SMTP hold expired")
        if reject:
            return refuse_delivery(address, code)
        with self.mail_lock:
            sender(address, code)
            self.record("mailed")
            self.register_mail(address)

    def register_mail(self, address):
        messages = (
            httpx.get(INBOX, params={"limit": 100}, trust_env=False)
            .raise_for_status()
            .json()["messages"]
        )
        known = {item["id"] for item in self.mail}
        fresh = [item for item in messages if item["ID"] not in known]
        if len(fresh) != 1 or [to["Address"] for to in fresh[0]["To"]] != [address]:
            raise RuntimeError("Cannot correlate SMTP delivery with Mailpit")
        self.mail.append(dict(id=fresh[0]["ID"], recipient=address))

    def snapshot(self, db, payload):
        if payload.get("settled"):
            self.wait_idle()
        email = payload.get("email", self.email)
        users = db.execute("SELECT id FROM users WHERE email=%s", (email,)).fetchall()
        sessions = db.execute(
            "SELECT s.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.email=%s",
            (email,),
        ).fetchall()
        return dict(
            accounts=[str(row[0]) for row in users],
            sessions=[str(row[0]) for row in sessions],
            events=self.events.copy(),
            pending=list(self.pending),
            mail=self.mail.copy(),
            habits=[],
            episodes=[],
            settings=[],
            sessionCookie="unhabit_session",
        )

    def wait_idle(self):
        deadline = time.monotonic() + 6
        while self.pending:
            if time.monotonic() > deadline:
                raise TimeoutError("Unfinished HTTP exchange")
            time.sleep(0.01)

    def apply(self, command, payload):
        if command == "bind":
            self.clients.add(payload["client"])
        elif command == "time":
            self.at = payload["at"]
        elif command == "clearEvents":
            self.events.clear()
        elif command in ("hold", "reject", "release"):
            self.delivery_command(command, payload)
        elif command == "end":
            for gate in self.gates.values():
                gate.set()
            self.wait_idle()

    def delivery_command(self, command, payload):
        if (
            payload["operation"] != "send"
            or payload.get("point", "response") != "response"
        ):
            raise ValueError("Unsupported operation")
        if command == "release":
            self.gates.pop(payload["request"]).set()
        else:
            setattr(self, command, True)


def outcome(body):
    data = json.loads(body)
    if "authenticated" in data:
        return "active" if data["authenticated"] else "anonymous"
    return {
        "sent": "ok",
        "verified": "ok",
        "active": "active",
        "delivery_failed": "error",
    }.get(data.get("status"), "denied")


class Stand:
    def __init__(self, target, dist, control):
        self.target = target
        self.control = control
        self.run = None
        self.closed = set()
        settings = Settings()
        self.sender = smtp_mail(settings)
        self.app = create_app(
            settings, clock=lambda: self.run.now(), mail=self.send_mail
        )
        self.target["serverPanel"] = (
            "/api/demo/reject-send" in self.app.openapi()["paths"]
        )
        self.app.mount("/", StaticFiles(directory=dist, html=True))
        self.db = psycopg.connect(
            os.environ["DATABASE_URL"].replace("+psycopg", ""), autocommit=True
        )
        if (
            self.db.info.dbname != "unhabit_e2e"
            or not self.db.execute("SELECT pg_try_advisory_lock(18120)").fetchone()[0]
        ):
            raise RuntimeError("An exclusive unhabit_e2e database is required")
        self.stop = threading.Event()

    def send_mail(self, email, code):
        self.run.deliver(self.sender, email, code)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        client = headers.pop(b"x-e2e-client", b"").decode()
        scope["headers"] = list(headers.items())
        run = self.run
        if not run or client not in run.clients:
            await send({"type": "http.response.start", "status": 403, "headers": []})
            return await send({"type": "http.response.body", "body": b""})
        operation = OPERATIONS.get(scope["path"])
        request = str(uuid4())
        if operation:
            current.set(dict(operation=operation, client=client, request=request))
            run.pending.add(request)
            run.record("sent")
            run.record("received")
        forward = self.observer(scope, send, run, operation)
        try:
            await self.app(scope, receive, forward)
        finally:
            if operation:
                run.record("settled")
                run.pending.remove(request)

    def observer(self, scope, send, run, operation):
        body = bytearray()

        async def forward(message):
            if scope["path"] == "/" and message["type"] == "http.response.start":
                for key in ("build", "mode"):
                    message["headers"].append(
                        (f"x-e2e-{key}".encode(), self.target[key].encode())
                    )
            await send(message)
            if operation and message["type"] == "http.response.body":
                body.extend(message["body"])
                if not message.get("more_body"):
                    run.record("delivered", outcome=outcome(body))

        return forward

    def reset(self):
        # The launcher reserves this database and inbox exclusively for the suite.
        self.db.execute(
            "TRUNCATE sessions, users, auth_codes, request_limits, demo_send_failures"
        )
        httpx.delete(INBOX, trust_env=False).raise_for_status()

    def close_run(self):
        self.reset()
        self.closed.add(self.run.key)
        self.run = None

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
            if payload["target"] != self.target:
                raise ValueError("Wrong deployment")
            self.reset()
            self.run = Run(key, payload["email"])
        repeat = command == "end" and key in self.closed
        run = Run(key, "") if repeat else self.run
        if not run or run.key != key:
            raise ValueError("Inactive run")
        run.apply(command, payload)
        result = dict(
            version=1,
            run=key,
            id=req["id"],
            command=command,
            ok=True,
            state=STATES[command],
            applied=req.get("payload"),
            data=run.snapshot(self.db, payload),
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
                self.run.apply("end", {})
                self.close_run()
            for path in self.control.glob("*.request"):
                path = path.rename(path.with_suffix(".processing"))
                try:
                    response = self.command(json.loads(path.read_text()))
                except Exception as error:
                    print("Stand command failed:", type(error).__name__, flush=True)
                    response = {"ok": False}
                path.write_text(json.dumps(response))
                path.replace(path.with_suffix(".response"))
