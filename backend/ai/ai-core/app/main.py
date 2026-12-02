"""AI Core HTTP API (FastAPI). Internal routes are for Kitchen and the Live Gateway; admin routes come through
the API gateway with a verified staff identity. Every call carries X-Internal-Token."""
from __future__ import annotations

import hmac
import json
import os
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from . import configs, core
from .db import pool, uuid7
from .errors import ERRORS, Fail, envelope, negotiate

INTERNAL_TOKEN = os.environ.get("INTERNAL_TOKEN", "")
if len(INTERNAL_TOKEN) < 32:
    raise RuntimeError("INTERNAL_TOKEN must be at least 32 characters")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
ROLES = {
    "edit": {"SUPER_ADMIN", "AI_MANAGER", "AI_ENGINEER"},
    "publish": {"SUPER_ADMIN", "AI_MANAGER"},
    "view": {"SUPER_ADMIN", "ADMIN", "AI_MANAGER", "AI_ENGINEER", "PRODUCT_MANAGER"},
    "usage": {"SUPER_ADMIN", "ADMIN", "AI_MANAGER", "AI_ENGINEER", "PRODUCT_MANAGER", "FINANCE_MANAGER", "ANALYST"},
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    pool.open()
    yield
    pool.close()


app = FastAPI(title="AI Kitchen · AI Core", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def envelope_and_auth(request: Request, call_next):
    incoming = request.headers.get("x-request-id", "")
    request.state.request_id = incoming if REQUEST_ID.match(incoming) else uuid7()
    request.state.lang = negotiate(request.headers.get("accept-language"))
    path = request.url.path
    try:
        if path.startswith("/v1/") or path.startswith("/internal/"):
            if not hmac.compare_digest(request.headers.get("x-internal-token", "").encode(), INTERNAL_TOKEN.encode()):
                raise Fail("AUTH_REQUIRED")
        response = await call_next(request)
    except Fail as f:
        response = _fail(request, f.code, f.details)
    except Exception as err:  # noqa: BLE001
        code = getattr(err, "sqlstate", "") or ""
        down = code[:2] in ("08", "53", "57", "40") or "PoolTimeout" in type(err).__name__ or "OperationalError" in type(err).__name__
        print(json.dumps({"level": "error", "request_id": request.state.request_id, "error": f"{type(err).__name__}: {err}"}))
        response = _fail(request, "SERVICE_UNAVAILABLE" if down else "INTERNAL_ERROR")
    response.headers["X-Request-Id"] = request.state.request_id
    response.headers["Content-Language"] = request.state.lang
    response.headers["Cache-Control"] = "no-store"
    return response


def _fail(request: Request, code: str, details: dict | None = None) -> JSONResponse:
    status, body = envelope(code, request.state.lang, request.state.request_id, details)
    return JSONResponse(body, status_code=status)


@app.exception_handler(Fail)
async def on_fail(request: Request, f: Fail):
    return _fail(request, f.code, f.details)


@app.exception_handler(404)
async def on_404(request: Request, _):
    return _fail(request, "NOT_FOUND")


@app.exception_handler(405)
async def on_405(request: Request, _):
    return _fail(request, "METHOD_NOT_ALLOWED")


async def _json(request: Request) -> dict:
    if not request.headers.get("content-type", "").startswith("application/json"):
        raise Fail("VALIDATION_ERROR", {"field": "content-type"})
    raw = await request.body()
    if len(raw) > 4 * 1024 * 1024:
        raise Fail("VALIDATION_ERROR", {"field": "body"})
    try:
        body = json.loads(raw)
    except ValueError:
        raise Fail("VALIDATION_ERROR", {"field": "body"})
    if not isinstance(body, dict):
        raise Fail("VALIDATION_ERROR", {"field": "body"})
    return body


def _staff(request: Request, need: str) -> str:
    staff = request.headers.get("x-staff-id", "")
    if not UUID.match(staff):
        raise Fail("AUTH_REQUIRED")
    roles = {r.strip() for r in request.headers.get("x-staff-roles", "").split(",") if r.strip()}
    if not roles & ROLES[need]:
        raise Fail("FORBIDDEN")
    return staff


def _internal(request: Request) -> None:
    if request.headers.get("x-account-id") or request.headers.get("x-staff-id"):
        raise Fail("FORBIDDEN")  # service-to-service only; the gateway never routes here


def _call_fields(body: dict, session: bool) -> None:
    for f in ("call_id", "account_id") + (("session_id",) if session else ()):
        if not isinstance(body.get(f), str) or not UUID.match(body[f]):
            raise Fail("VALIDATION_ERROR", {"field": f})
    if body.get("lang") not in ("uz", "ru", "en"):
        raise Fail("VALIDATION_ERROR", {"field": "lang"})


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.get("/readyz")
def readyz():
    with pool.connection() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok"}


@app.post("/internal/v1/vision/products")
async def vision_products(request: Request):
    _internal(request)
    body = await _json(request)
    _call_fields(body, session=False)
    return await run_in_threadpool(core.vision_products, body, body["lang"])


@app.post("/internal/v1/cooking/next-step")
async def next_step(request: Request):
    _internal(request)
    body = await _json(request)
    _call_fields(body, session=True)
    return await run_in_threadpool(core.cooking_step, body, body["lang"])


@app.get("/v1/admin/ai/configs")
async def list_configs(request: Request):
    _staff(request, "view")
    return await run_in_threadpool(configs.overview)


@app.get("/v1/admin/ai/configs/{feature}")
async def get_config(request: Request, feature: str):
    _staff(request, "view")
    return await run_in_threadpool(configs.detail, feature)


@app.put("/v1/admin/ai/configs/{feature}/draft")
async def save_draft(request: Request, feature: str):
    staff = _staff(request, "edit")
    body = await _json(request)
    return await run_in_threadpool(configs.save_draft, feature, body, staff, request.state.request_id)


@app.post("/v1/admin/ai/configs/{feature}/versions/{version}/evaluations", status_code=201)
async def evaluate(request: Request, feature: str, version: int):
    staff = _staff(request, "edit")
    return await run_in_threadpool(configs.evaluate, feature, version, staff, request.state.request_id)


@app.post("/v1/admin/ai/configs/{feature}/versions/{version}/publish")
async def publish(request: Request, feature: str, version: int):
    staff = _staff(request, "publish")
    return await run_in_threadpool(configs.publish, feature, version, staff, request.state.request_id)


@app.get("/v1/admin/ai/usage")
async def usage(request: Request):
    _staff(request, "usage")
    q = request.query_params
    return await run_in_threadpool(configs.usage, q.get("group_by", "day"), q.get("from"), q.get("to"), q.get("feature"))


@app.api_route("/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def not_found(request: Request, rest: str):
    return _fail(request, "NOT_FOUND")


assert set(ERRORS) >= {"QUOTA_EXCEEDED", "NO_PUBLISHED_CONFIG"}
Response  # re-exported for type checkers
