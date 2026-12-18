"""Local build, launch and isolated acceptance host. Run via mise from the repository root."""

import hashlib
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import uvicorn
from starlette.staticfiles import StaticFiles

from unhabit.bootstrap import create_app

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "apps/api"
WEB = ROOT / "apps/web"
DIST = WEB / "dist"
DB = "postgresql+psycopg://unhabit:unhabit@127.0.0.1:55432/"
HOST = "127.0.0.1"
SUITES = {
    "product": (
        "AUTH-01 AUTH-03 AUTH-04 AUTH-05 AUTH-06 AUTH-07 AUTH-08 AUTH-09 AUTH-10 AUTH-12 AUTH-13 AUTH-14 "
        "AUTH-02 AUTH-11 SESSION-01 LIST-01 HABIT-01 HABIT-02 HABIT-06 HABIT-07 "
        "FORM-01 FORM-03 FORM-05 PLAN-01 PLAN-02 "
        "EPISODE-01 EPISODE-02 EPISODE-03 EPISODE-04 EPISODE-05 EPISODE-06 "
        "EPISODE-08 EPISODE-09 EPISODE-10 EPISODE-13 EPISODE-20"
    ),
    "panel": "DEMO-01 DEMO-15 DEMO-02 DEMO-03 DEMO-13 DEMO-16 DEMO-08 DEMO-17",
}
BUILD_MODES = {
    "dev": ("dev", None, True),
    "off": ("dev", "false", False),
    "prod-on": ("production", "true", False),
    "prod-off": ("production", "false", False),
    "prod-default": ("production", None, False),
}
FLAGS = {None: "default", "false": "off", "true": "on"}


def run(*args, cwd=ROOT, env=None):
    subprocess.run(  # noqa: S603 - fixed local tools, no shell
        [shutil.which(args[0]) or args[0], *args[1:]], cwd=cwd, env=env, check=True
    )


def migrate():
    run(sys.executable, "-m", "alembic", "upgrade", "head", cwd=API)


def configure():
    os.environ.setdefault("DATABASE_URL", DB + "unhabit")
    os.environ.setdefault("TEST_DATABASE_URL", DB + "unhabit_api")
    os.environ.setdefault("APP_ORIGIN", "http://127.0.0.1:5173")
    os.environ.setdefault("APP_SECRET", secrets.token_hex(32))
    os.environ.setdefault("APP_MODE", "dev")
    os.environ.setdefault("SMTP_PORT", "11025")


def fingerprint():
    digest = hashlib.sha256()
    for folder in (
        API / "src",
        API / "migrations",
        *(DIST / key for key in BUILD_MODES),
    ):
        for file in sorted(folder.rglob("*")):
            if file.is_file() and "__pycache__" not in file.parts:
                digest.update(file.relative_to(ROOT).as_posix().encode())
                digest.update(file.read_bytes())
    for file in (API / "uv.lock", ROOT / "pnpm-lock.yaml"):
        digest.update(file.read_bytes())
    return digest.hexdigest()[:16]


def build():
    for name, (mode, flag, expected_panel) in BUILD_MODES.items():
        env = os.environ.copy()
        env.pop("VITE_DEMO_ENABLED", None)
        if flag is not None:
            env["VITE_DEMO_ENABLED"] = flag
        dist = DIST / name
        run(
            "pnpm",
            "exec",
            "vite",
            "build",
            "--mode",
            mode,
            "--outDir",
            str(dist),
            cwd=WEB,
            env=env,
        )
        modules = json.loads((dist / "build-modules.json").read_text(encoding="utf8"))
        assets = [file for file in dist.rglob("*") if file.is_file()]
        javascript = {
            file.relative_to(dist).as_posix() for file in assets if file.suffix == ".js"
        }
        if not javascript or not javascript <= set(modules):
            raise RuntimeError(f"Incomplete module inventory for {name}")
        panel_modules = sorted(
            {
                item
                for chunk in modules.values()
                for item in chunk
                if item.startswith("src/demo/")
            }
        )
        contains_commands = any(
            "/api/demo/" in (dist / file).read_text(encoding="utf8")
            for file in javascript
        )
        if bool(panel_modules) != expected_panel or contains_commands != expected_panel:
            raise RuntimeError(f"Unexpected panel composition for {name}")
        (dist / "deployment.json").write_text(
            json.dumps(
                dict(
                    panel=expected_panel,
                    buildFlag=FLAGS[flag],
                    panelModules=panel_modules,
                    files=sorted(file.relative_to(dist).as_posix() for file in assets),
                )
            )
        )
    print("Build", fingerprint(), flush=True)


def serve():
    from unhabit.infrastructure.settings import Settings

    settings = Settings()
    if settings.app_mode == "prod":
        prod_flag = (
            FLAGS[str(settings.demo_enabled).lower()]
            if "DEMO_ENABLED" in os.environ
            else "default"
        )
        mode = f"prod-{prod_flag}"
    else:
        mode = "dev" if settings.has_demo else "off"
    dist = DIST / mode
    app = create_app()
    app.mount("/", StaticFiles(directory=dist, html=True))
    uvicorn.run(
        app, host=HOST, port=int(os.environ.get("WEB_PORT", "5173")), access_log=False
    )


def deployment_settings(mode, port, flag):
    from unhabit.infrastructure.settings import Settings

    os.environ.pop("DEMO_ENABLED", None)
    if flag != "default":
        os.environ["DEMO_ENABLED"] = str(flag == "on").lower()
    return Settings(
        app_origin=f"http://{HOST}:{port}", app_mode="prod" if mode == "prod" else "dev"
    )


def start_deployment(stand, mode, port, flag, build_id, evidence_dir, catalog):
    from stand import StandProtocol, route_evidence

    folder = f"prod-{flag}" if mode == "prod" else "off" if mode == "product" else mode
    dist = DIST / folder
    manifest = json.loads((dist / "deployment.json").read_text())
    settings = deployment_settings(mode, port, flag)
    target = dict(
        url=settings.app_origin + "/",
        build=build_id,
        mode=mode,
        runtimeFlag=flag,
        panel=manifest["panel"],
        buildFlag=manifest["buildFlag"],
    )
    if mode != "product":
        routes = route_evidence(settings, catalog)
        stem = evidence_dir / f"{build_id}-{folder}"
        for kind, data in (
            (
                "build",
                dict(
                    **target,
                    **{key: manifest[key] for key in ("files", "panelModules")},
                    chunks=json.loads(
                        (dist / "build-modules.json").read_text(encoding="utf8")
                    ),
                ),
            ),
            ("routes", dict(**target, routeAudit=routes)),
        ):
            stem.with_name(f"{stem.name}-{kind}.json").write_text(
                json.dumps(data, indent=2) + "\n"
            )
    app = stand.deployment(target, settings, dist)
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host=HOST,
            port=port,
            http=StandProtocol,
            headers=[("Connection", "close")],
            access_log=False,
            log_level="warning",
        )
    )
    worker = threading.Thread(target=server.run, daemon=True)
    worker.start()
    return target, server, worker


def suite(name, ids, control):
    from stand import BrowserStand, route_evidence

    port = int(os.environ.get("E2E_PORT", "18120"))
    mailpit = os.environ.get("E2E_MAILPIT_URL", "http://127.0.0.1:18026").rstrip("/")
    evidence = Path(
        os.environ.get("E2E_EVIDENCE_DIR", ROOT / "playwright-report/deployments")
    )
    evidence.mkdir(parents=True, exist_ok=True)
    stand = BrowserStand(
        os.environ["DATABASE_URL"], mailpit + "/api/v1/messages", control
    )
    prod_flag = next(
        (arg.split("=", 1)[1] for arg in ids if arg.startswith("--prod-flag=")), "on"
    )
    modes = (
        (("product", port, "off"),)
        if name == "product"
        else (
            ("dev", port, "default"),
            ("off", port + 1, "off"),
            ("prod", port + 2, prod_flag),
        )
    )
    catalog = route_evidence(deployment_settings("dev", port, "default"), [])["panel"]
    build_id = fingerprint()
    instances = []
    listener = threading.Thread(target=stand.listen, daemon=True)
    listener.start()
    try:
        for mode, listen_port, flag in modes:
            instances.append(
                start_deployment(
                    stand, mode, listen_port, flag, build_id, evidence, catalog
                )
            )
        for target, server, worker in instances:
            while not server.started:
                if not worker.is_alive():
                    raise RuntimeError("Stand could not start")
                time.sleep(0.02)
            print(target, flush=True)
        urls = {target["mode"]: target["url"] for target, _, _ in instances}
        env = dict(
            os.environ,
            E2E_CONTROL_DIR=str(control),
            E2E_BUILD=build_id,
            BASE_URL=urls.get("dev", urls.get("product", "")),
            PANEL_OFF_URL=urls.get("off", ""),
            PROD_URL=urls.get("prod", ""),
            MAILPIT_URL=mailpit,
        )
        run(
            "node",
            "scripts/acceptance/run.mts",
            name,
            "run",
            *ids,
            cwd=os.getenv("REFERENCE_DIR", ROOT),
            env=env,
        )
    finally:
        for _, server, worker in instances:
            server.should_exit = True
            worker.join(timeout=10)
        stand.stop.set()
        listener.join(timeout=10)
        stand.snapshot_db.close()
        stand.db.close()


def acceptance(args):
    from stand import acceptance_database

    database = os.environ.get("E2E_DATABASE_URL", DB + "unhabit_e2e")
    acceptance_database(database)
    os.environ.update(
        DATABASE_URL=database,
        SMTP_HOST=HOST,
        SMTP_PORT=os.environ.get("E2E_SMTP_PORT", "11026"),
        APP_SECRET=secrets.token_hex(32),
    )
    migrate()
    selections = (
        [(args[0], args[1:] or SUITES[args[0]].split())]
        if args
        else [
            *((name, filters.split()) for name, filters in SUITES.items()),
            ("panel", ["DEMO-03", "--prod-flag=off"]),
            ("panel", ["DEMO-03", "--prod-flag=default"]),
        ]
    )
    for name, ids in selections:
        with tempfile.TemporaryDirectory() as control:
            suite(name, ids, Path(control))


if __name__ == "__main__":
    configure()
    match sys.argv[1]:
        case "migrate":
            migrate()
        case "dev":
            serve()
        case "build":
            build()
        case "test":
            run(sys.executable, "-m", "pytest", cwd=API)
        case "acceptance":
            acceptance(sys.argv[2:])
        case _:
            raise ValueError("Unknown task")
