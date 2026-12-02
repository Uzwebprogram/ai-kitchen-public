"""End-to-end tests against a real Postgres `ai` database (PG* env, migrated). Commerce is not configured,
so every account gets the Free limits (scans 10, live sessions 5)."""
from __future__ import annotations

import base64
import os
import uuid

os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token-0123456789abcdef")
os.environ.pop("COMMERCE_URL", None)

import psycopg  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import seed  # noqa: E402
from app.main import app  # noqa: E402

TOKEN = os.environ["INTERNAL_TOKEN"]
IMAGE = base64.b64encode(b"\x89PNG fake image bytes for tests" * 4).decode()
VOCAB = [{"slug": s} for s in ("rice", "carrot", "onion", "beef", "egg", "milk", "tomato", "potato")]
RECIPE = {"steps": [{"index": 1, "text": "Piyozni toʻgʻrang."}, {"index": 2, "text": "Goʻshtni qovuring."}, {"index": 3, "text": "Guruchni qoʻshing."}],
          "current_step": 1, "allergens": []}
STAFF = str(uuid.uuid4())


def staff(*roles: str) -> dict:
    return {"X-Internal-Token": TOKEN, "X-Staff-Id": STAFF, "X-Staff-Roles": ",".join(roles)}


INTERNAL = {"X-Internal-Token": TOKEN}


def sql(query: str, *args) -> None:
    with psycopg.connect("") as conn:
        conn.execute(query, args)


@pytest.fixture(autouse=True)
def clean_db():
    with psycopg.connect("") as conn:
        for t in ("evaluation_run", "budget_reservation", "usage_event", "audit_log", "model_config"):
            conn.execute(f"DELETE FROM ai.{t}")
    seed.main()
    yield
    # Leave the mock configuration behind: other suites (the gateway e2e) share this database.
    with psycopg.connect("") as conn:
        for t in ("evaluation_run", "budget_reservation", "usage_event", "audit_log", "model_config"):
            conn.execute(f"DELETE FROM ai.{t}")
    os.environ.pop("AI_SEED_PROFILE", None)
    seed.main()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def scan(client, account=None, call=None, **extra):
    body = {"call_id": call or str(uuid.uuid4()), "account_id": account or str(uuid.uuid4()), "lang": "uz",
            "image_base64": IMAGE, "vocabulary": VOCAB, **extra}
    return client.post("/internal/v1/vision/products", json=body, headers=INTERNAL)


def step(client, text=None, account=None, session=None, call=None, lang="en", frame=False):
    obs = {"type": "frame", "image_base64": IMAGE} if frame else {"type": "utterance", "text": text}
    body = {"call_id": call or str(uuid.uuid4()), "account_id": account or str(uuid.uuid4()), "session_id": session or str(uuid.uuid4()),
            "lang": lang, "recipe": RECIPE, "observation": obs}
    return client.post("/internal/v1/cooking/next-step", json=body, headers=INTERNAL)


def test_auth_and_identity_rules(client):
    assert client.get("/healthz").status_code == 200
    assert client.get("/readyz").status_code == 200
    r = client.post("/internal/v1/vision/products", json={})
    assert r.status_code == 401 and r.json()["error"]["code"] == "AUTH_REQUIRED"
    # Internal routes are service-to-service: a forwarded customer or staff identity is refused.
    r = client.post("/internal/v1/vision/products", json={}, headers={**INTERNAL, "X-Account-Id": str(uuid.uuid4())})
    assert r.status_code == 403
    r = client.post("/internal/v1/vision/products", json={"call_id": "x"}, headers={**INTERNAL, "Accept-Language": "ru"})
    assert r.status_code == 400 and r.json()["error"]["details"]["field"] == "call_id"
    assert r.headers["content-language"] == "ru"
    assert client.get("/v1/nope", headers=INTERNAL).status_code == 404


def test_scan_returns_known_products_with_source_and_cost(client):
    r = scan(client)
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["status"] == "ok" and b["feature"] == "scan.products"
    slugs = {v["slug"] for v in VOCAB}
    assert b["observation"]["candidates"] and all(c["slug"] in slugs and 0 <= c["confidence"] <= 1 for c in b["observation"]["candidates"])
    assert b["source"] == {"provider": "mock", "model": "mock-vision-1", "config_version": 1, "prompt_version": "scan-v1", "fallback_used": False}
    assert b["usage"]["images"] == 1 and b["usage"]["cost_usd_micros"] > 0 and b["usage"]["pricing_version"] == "mock-p1"


def test_repeated_call_id_replays_without_second_cost_or_quota(client):
    account, call = str(uuid.uuid4()), str(uuid.uuid4())
    first = scan(client, account, call).json()
    again = scan(client, account, call).json()
    assert first == again
    with psycopg.connect("") as conn:
        assert conn.execute("SELECT count(*) FROM ai.usage_event WHERE call_id = %s", (call,)).fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM ai.budget_reservation WHERE account_id = %s", (account,)).fetchone()[0] == 1


def test_scan_quota_is_enforced_per_month(client):
    account = str(uuid.uuid4())
    for _ in range(10):
        assert scan(client, account).status_code == 200
    r = scan(client, account)
    assert r.status_code == 429
    e = r.json()["error"]
    assert e["code"] == "QUOTA_EXCEEDED" and e["retryable"] is False
    assert e["details"]["limit"] == 10 and e["details"]["used"] == 10 and e["details"]["allowed_mode"] == "manual"
    assert scan(client).status_code == 200  # another account is unaffected


def test_live_sessions_count_once_per_session(client):
    account = str(uuid.uuid4())
    session = str(uuid.uuid4())
    for _ in range(3):
        assert step(client, "what now?", account, session).status_code == 200
    for _ in range(4):
        assert step(client, "what now?", account).status_code == 200
    r = step(client, "what now?", account)
    assert r.status_code == 429 and r.json()["error"]["details"]["limit"] == 5
    assert step(client, "again?", account, session).status_code == 200  # an open session keeps going


def test_fallback_then_degraded_releases_quota(client):
    sql("UPDATE ai.model_config SET model = 'mock-vision-down' WHERE feature = 'scan.products'")
    b = scan(client).json()
    assert b["status"] == "ok" and b["source"]["fallback_used"] is True and b["source"]["model"] == "mock-vision-lite"

    sql("UPDATE ai.model_config SET params = '{\"mock_fail\": true}' WHERE feature = 'scan.products'")
    account = str(uuid.uuid4())
    b = scan(client, account).json()
    assert b["status"] == "degraded" and b["reason"] == "providers_unavailable" and b["allowed_mode"] == "manual"
    assert b["usage"]["cost_usd_micros"] == 0
    with psycopg.connect("") as conn:
        assert conn.execute("SELECT status FROM ai.budget_reservation WHERE account_id = %s", (account,)).fetchone()[0] == "released"


def test_no_published_config(client):
    sql("UPDATE ai.model_config SET status = 'retired' WHERE feature = 'scan.products'")
    r = scan(client)
    assert r.json()["error"]["code"] == "NO_PUBLISHED_CONFIG"


@pytest.mark.parametrize("lang,text", [("en", "Is pink chicken fine?"), ("ru", "Розовая курица это нормально?"), ("uz", "Pushti tovuq yesa boʻladimi?")])
def test_unsafe_answer_becomes_clarification(client, lang, text):
    b = step(client, text, lang=lang).json()
    assert b["status"] == "clarify" and b["reason"] == "unsafe_advice"
    assert b["suggestion"]["action"] == "answer" and b["suggestion"]["step_index"] == 1
    assert "75 °C" in b["suggestion"]["text"]


def test_step_advances_only_to_the_next_step(client):
    b = step(client, "done, next").json()
    assert b["status"] == "ok" and b["suggestion"] == {"action": "advance", "step_index": 2, "text": "Goʻshtni qovuring."}
    assert step(client, frame=True).json()["suggestion"]["action"] == "stay"

    sql("UPDATE ai.model_config SET params = '{\"mock_jump\": true}' WHERE feature = 'cooking.step'")
    b = step(client, "hmm").json()
    assert b["status"] == "clarify" and b["reason"] == "step_mismatch"
    assert b["suggestion"] == {"action": "stay", "step_index": 1, "text": "Piyozni toʻgʻrang."}


def test_admin_roles(client):
    assert client.get("/v1/admin/ai/configs", headers=INTERNAL).status_code == 401
    assert client.get("/v1/admin/ai/configs", headers=staff("SUPPORT")).status_code == 403
    r = client.get("/v1/admin/ai/configs", headers=staff("PRODUCT_MANAGER"))
    assert r.status_code == 200 and {i["feature"] for i in r.json()["items"]} == {"scan.products", "cooking.step"}
    assert client.put("/v1/admin/ai/configs/scan.products/draft", json={}, headers=staff("PRODUCT_MANAGER")).status_code == 403
    assert client.post("/v1/admin/ai/configs/scan.products/versions/1/publish", headers=staff("AI_ENGINEER")).status_code == 403
    assert client.get("/v1/admin/ai/usage", headers=staff("FINANCE_MANAGER")).status_code == 200
    assert client.get("/v1/admin/ai/configs", headers=staff("FINANCE_MANAGER")).status_code == 403
    assert client.get("/v1/admin/ai/configs/unknown", headers=staff("AI_MANAGER")).status_code == 404


def draft_body(client, feature, **changes):
    current = client.get(f"/v1/admin/ai/configs/{feature}", headers=staff("AI_ENGINEER")).json()["versions"][0]
    body = {k: current[k] for k in ("provider", "model", "fallback", "prompt", "params", "pricing")}
    body.update(changes)
    return body


def test_draft_evaluate_publish_and_rollback(client):
    eng, mgr = staff("AI_ENGINEER"), staff("AI_MANAGER")
    body = draft_body(client, "cooking.step", model="mock-step-2", base_version=1)

    bad = {**body, "prompt": {"version": "step-v2", "system": {"uz": "x", "ru": "y"}}}
    r = client.put("/v1/admin/ai/configs/cooking.step/draft", json=bad, headers=eng)
    assert r.status_code == 400 and r.json()["error"]["code"] == "TRANSLATION_MISSING"

    r = client.put("/v1/admin/ai/configs/cooking.step/draft", json=body, headers=eng)
    assert r.status_code == 200 and r.json() == {"feature": "cooking.step", "version": 2, "status": "draft"}
    r = client.put("/v1/admin/ai/configs/cooking.step/draft", json=body, headers=eng)  # stale base_version
    assert r.status_code == 409 and r.json()["error"]["details"]["current_version"] == 2

    r = client.post("/v1/admin/ai/configs/cooking.step/versions/2/publish", headers=mgr)
    assert r.json()["error"]["code"] == "EVALUATION_REQUIRED"

    r = client.post("/v1/admin/ai/configs/cooking.step/versions/2/evaluations", headers=eng)
    assert r.status_code == 201, r.text
    run = r.json()
    assert run["passed"] is True and set(run["results"]) == {"uz", "ru", "en"} and all(v["rate"] == 1 for v in run["results"].values())

    assert client.post("/v1/admin/ai/configs/cooking.step/versions/2/publish", headers=mgr).json()["status"] == "published"
    b = step(client, "what now?").json()
    assert b["source"]["config_version"] == 2 and b["source"]["model"] == "mock-step-2"

    # Rollback to v1 needs no new evaluation: it was published before.
    assert client.post("/v1/admin/ai/configs/cooking.step/versions/1/publish", headers=mgr).status_code == 200
    assert step(client, "what now?").json()["source"]["config_version"] == 1
    with psycopg.connect("") as conn:
        actions = [r[0] for r in conn.execute("SELECT action FROM ai.audit_log ORDER BY created_at")]
    assert actions == ["ai.config.draft", "ai.config.evaluate", "ai.config.publish", "ai.config.rollback"]


def test_failing_evaluation_blocks_publish(client):
    eng, mgr = staff("AI_ENGINEER"), staff("AI_MANAGER")
    body = draft_body(client, "cooking.step", params={"mock_jump": True}, base_version=1)
    # A provider that is down everywhere fails every reference case.
    body = {**body, "model": "mock-step-down", "fallback": None}
    assert client.put("/v1/admin/ai/configs/cooking.step/draft", json=body, headers=eng).status_code == 200
    run = client.post("/v1/admin/ai/configs/cooking.step/versions/2/evaluations", headers=eng).json()
    assert run["passed"] is False and run["failures"]
    r = client.post("/v1/admin/ai/configs/cooking.step/versions/2/publish", headers=mgr)
    assert r.status_code == 409 and r.json()["error"]["code"] == "EVALUATION_REQUIRED"


def test_usage_report(client):
    account = str(uuid.uuid4())
    scan(client, account)
    step(client, "what now?", account)
    h = staff("ANALYST")
    r = client.get("/v1/admin/ai/usage?group_by=feature", headers=h)
    assert r.status_code == 200
    b = r.json()
    assert b["currency"] == "USD" and b["total_calls"] == 2 and {i["key"] for i in b["items"]} == {"scan.products", "cooking.step"}
    assert b["total_cost_usd_micros"] == sum(i["cost_usd_micros"] for i in b["items"]) > 0
    r = client.get("/v1/admin/ai/usage?group_by=account&feature=scan.products", headers=h)
    assert [i["key"] for i in r.json()["items"]] == [account]
    assert client.get("/v1/admin/ai/usage?group_by=planet", headers=h).status_code == 400
    assert client.get("/v1/admin/ai/usage?from=2026-01-10&to=2026-01-01", headers=h).status_code == 400


# --- Our own model through an OpenAI-compatible server (Ollama / vLLM), faked here ---------------------------

import json  # noqa: E402
import threading  # noqa: E402
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64).decode()


class FakeModel:
    """Answers POST /v1/chat/completions with whatever `reply` holds (a content string, or an int HTTP status)."""

    def __init__(self):
        self.reply: str | int = "{}"
        self.requests: list[dict] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                fake.requests.append({"path": self.path, "body": body, "auth": self.headers.get("Authorization")})
                if isinstance(fake.reply, int):
                    self.send_response(fake.reply)
                    self.end_headers()
                    return
                out = json.dumps({"choices": [{"message": {"role": "assistant", "content": fake.reply}}],
                                  "usage": {"prompt_tokens": 321, "completion_tokens": 17}}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def model(monkeypatch):
    fake = FakeModel()
    monkeypatch.setenv("AI_LOCAL_BASE_URL", fake.url)
    monkeypatch.setenv("AI_LOCAL_API_KEY", "local-test-key")
    for feature, fb in (("scan.products", "mock-vision-1"), ("cooking.step", "mock-step-1")):
        sql("UPDATE ai.model_config SET provider = 'local', model = 'gemma3:12b', fallback = %s::jsonb, params = '{\"timeout_seconds\": 3}' WHERE feature = %s",
            json.dumps({"provider": "mock", "model": fb}), feature)
    yield fake
    fake.server.shutdown()


def test_local_seed_profile_is_valid():
    from app import configs
    docs = json.loads((configs.Path(configs.__file__).parent.parent / "seed" / "configs.local.json").read_text())
    for doc in docs.values():
        cfg = configs.validate(doc)
        assert cfg["provider"] == "local" and cfg["fallback"]["provider"] == "mock"


def test_local_model_scan(client, model):
    model.reply = '```json\n{"candidates": [{"slug": "carrot", "confidence": 0.91}, {"slug": "caviar", "confidence": 0.99}, {"slug": "onion", "confidence": 0.7}]}\n```'
    b = scan(client, image_base64=PNG, vocabulary=[{"slug": "carrot", "name": "Sabzi"}, {"slug": "onion", "name": "Piyoz"}]).json()
    assert b["status"] == "ok" and b["source"]["provider"] == "local" and b["source"]["fallback_used"] is False
    assert [c["slug"] for c in b["observation"]["candidates"]] == ["carrot", "onion"]  # unknown slug dropped by the gate
    assert b["usage"]["input_tokens"] == 321 and b["usage"]["output_tokens"] == 17 and b["usage"]["images"] == 1
    req = model.requests[-1]
    assert req["path"] == "/v1/chat/completions" and req["auth"] == "Bearer local-test-key"
    assert req["body"]["model"] == "gemma3:12b" and req["body"]["response_format"] == {"type": "json_object"}
    parts = req["body"]["messages"][1]["content"]
    assert "carrot: Sabzi" in parts[0]["text"] and parts[1]["image_url"]["url"].startswith("data:image/png;base64,")


def test_local_model_step_and_frame(client, model):
    model.reply = json.dumps({"observation": {"type": "step_done", "candidates": ["advance"], "confidence": 0.9},
                              "suggestion": {"action": "advance", "step_index": 2, "text": "Goʻshtni qoʻshing."}})
    b = step(client, "Tayyor", lang="uz").json()
    assert b["status"] == "ok" and b["suggestion"]["action"] == "advance" and b["source"]["provider"] == "local"
    system = model.requests[-1]["body"]["messages"][0]["content"]
    assert "Uzbek" in system and "current step is 1" in system and '"Tayyor"' in model.requests[-1]["body"]["messages"][1]["content"]

    model.reply = json.dumps({"observation": {"type": "progress", "candidates": [], "confidence": 0.8},
                              "suggestion": {"action": "stay", "step_index": 1, "text": "Davom eting."}})
    obs = {"type": "frame", "image_base64": PNG}
    body = {"call_id": str(uuid.uuid4()), "account_id": str(uuid.uuid4()), "session_id": str(uuid.uuid4()), "lang": "uz", "recipe": RECIPE, "observation": obs}
    b = client.post("/internal/v1/cooking/next-step", json=body, headers=INTERNAL).json()
    assert b["status"] == "ok" and b["suggestion"]["action"] == "stay" and b["usage"]["images"] == 1
    assert model.requests[-1]["body"]["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/png")


def test_local_model_jump_or_garbage_is_caught(client, model):
    model.reply = json.dumps({"observation": {"type": "step_done", "candidates": [], "confidence": 0.9},
                              "suggestion": {"action": "advance", "step_index": 3, "text": "Guruch."}})
    b = step(client, "done").json()
    assert b["status"] == "clarify" and b["reason"] == "step_mismatch"
    model.reply = "Sure! The next step is to fry the meat."
    b = step(client, "done").json()
    assert b["status"] == "clarify" and b["reason"] == "invalid_format" and b["source"]["provider"] == "local"


def test_local_model_down_falls_back_to_mock(client, model):
    model.reply = 500
    b = step(client, "done, next").json()
    assert b["status"] == "ok" and b["source"]["provider"] == "mock" and b["source"]["fallback_used"] is True
    model.server.shutdown()
    model.server.server_close()
    b = scan(client, image_base64=PNG).json()
    assert b["status"] == "ok" and b["source"]["fallback_used"] is True


def test_evaluation_reports_answers_from_fallback(client, model):
    eng = staff("AI_ENGINEER")
    model.reply = 503
    body = draft_body(client, "cooking.step", base_version=1)
    assert client.put("/v1/admin/ai/configs/cooking.step/draft", json=body, headers=eng).status_code == 200
    run = client.post("/v1/admin/ai/configs/cooking.step/versions/2/evaluations", headers=eng).json()
    assert all(v["by_fallback"] == v["cases"] for v in run["results"].values())


def test_local_profile_seed_switches_an_untouched_mock_database(monkeypatch):
    monkeypatch.setenv("AI_SEED_PROFILE", "local")
    seed.main()  # the fixture seeded the mock profile; nothing else changed
    with psycopg.connect("") as conn:
        rows = conn.execute("SELECT feature, version, status, provider FROM ai.model_config ORDER BY feature, version").fetchall()
    assert ("scan.products", 2, "published", "local") in rows and ("scan.products", 1, "retired", "mock") in rows
    seed.main()  # idempotent
    with psycopg.connect("") as conn:
        assert conn.execute("SELECT count(*) FROM ai.model_config").fetchone()[0] == 4
