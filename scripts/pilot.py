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
    "product": "AUTH-01 AUTH-03 AUTH-04 AUTH-05 AUTH-06 AUTH-07 AUTH-08 AUTH-09 AUTH-10 AUTH-12 AUTH-13 AUTH-14",
    "panel": "DEMO-01 DEMO-15",
}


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
    for folder in (API / "src", API / "migrations", DIST):
        for file in sorted(folder.rglob("*")):
            if file.is_file() and "__pycache__" not in file.parts:
                digest.update(file.relative_to(ROOT).as_posix().encode())
                digest.update(file.read_bytes())
    for file in (API / "uv.lock", ROOT / "pnpm-lock.yaml"):
        digest.update(file.read_bytes())
    return digest.hexdigest()[:16]


def build():
    for mode, flag in (("dev", None), ("product", "false"), ("prod", "true")):
        env = os.environ.copy()
        env.pop("VITE_DEMO_ENABLED", None)
        if flag:
            env["VITE_DEMO_ENABLED"] = flag
        dist = DIST / mode
        run(
            "pnpm",
            "exec",
            "vite",
            "build",
            "--mode",
            "production" if mode == "prod" else "dev",
            "--outDir",
            str(dist),
            cwd=WEB,
            env=env,
        )
        panel = any(
            "/api/demo/reject-send" in f.read_text(encoding="utf8")
            for f in dist.rglob("*.js")
        )
        if panel != (mode == "dev"):
            raise RuntimeError(f"Unexpected panel composition for {mode}")
        (dist / "deployment.json").write_text(
            json.dumps(
                dict(
                    mode=mode,
                    panel=panel,
                    buildFlag={None: "default", "false": "off", "true": "on"}[flag],
                )
            )
        )
    print("Build", fingerprint(), flush=True)


def serve():
    from unhabit.infrastructure.settings import Settings

    settings = Settings()
    mode = "dev" if settings.has_demo else "product"
    dist = DIST / ("prod" if settings.app_mode == "prod" else mode)
    app = create_app()
    app.mount("/", StaticFiles(directory=dist, html=True))
    uvicorn.run(app, host=HOST, port=5173, access_log=False)


def suite(name, ids, control):
    from stand import Stand

    mode = "dev" if name == "panel" else "product"
    dist = DIST / mode
    target = json.loads((dist / "deployment.json").read_text())
    os.environ.pop("DEMO_ENABLED", None)
    if mode == "product":
        os.environ["DEMO_ENABLED"] = "false"
    target.update(
        url=os.environ["APP_ORIGIN"] + "/",
        build=fingerprint(),
        runtimeFlag="off" if "DEMO_ENABLED" in os.environ else "default",
    )
    host = Stand(target, dist, control)
    server = uvicorn.Server(
        uvicorn.Config(
            host, host=HOST, port=18120, access_log=False, log_level="warning"
        )
    )
    worker = threading.Thread(target=server.run, daemon=True)
    listener = threading.Thread(target=host.listen, daemon=True)
    worker.start()
    listener.start()
    try:
        while not server.started:
            if not worker.is_alive():
                raise RuntimeError("Stand could not start")
            time.sleep(0.02)
        env = dict(
            os.environ,
            E2E_CONTROL_DIR=str(control),
            E2E_BUILD=target["build"],
            BASE_URL=target["url"],
            MAILPIT_URL="http://127.0.0.1:18026",
        )
        print(target, flush=True)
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
        server.should_exit = True
        host.stop.set()
        worker.join(timeout=10)
        listener.join(timeout=10)
        host.db.close()


def acceptance(args):
    os.environ.update(
        DATABASE_URL=DB + "unhabit_e2e",
        APP_MODE="dev",
        APP_ORIGIN="http://127.0.0.1:18120",
        SMTP_HOST=HOST,
        SMTP_PORT="11026",
        APP_SECRET=secrets.token_hex(32),
    )
    migrate()
    for name in [args[0]] if args else SUITES:
        with tempfile.TemporaryDirectory() as control:
            suite(name, args[1:] or SUITES[name].split(), Path(control))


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
