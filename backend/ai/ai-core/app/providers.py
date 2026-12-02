"""Provider adapters. Keys and provider calls live only here, on the service side (FR-AI-01).

- `local`: our own open-weight models behind an OpenAI-compatible chat API (Ollama on a laptop, vLLM on a
  GPU server). This is the primary provider while there are no paid API keys (D02 direction, 2026-11).
  The same adapter talks to a paid OpenAI-compatible API later: point a new entry at its URL and key.
- `mock`: deterministic, used as the fallback and in tests. It returns structured output with token
  counts, can fail (model name ending in "-down", or params.mock_fail), and for one known question it
  produces an unsafe answer on purpose, so the safety gate is exercised end to end.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import socket
import urllib.error
import urllib.request
from dataclasses import dataclass, field


class ProviderError(Exception):
    pass


@dataclass
class Result:
    output: dict
    input_tokens: int = 0
    output_tokens: int = 0
    images: int = 0
    audio_seconds: float = 0.0
    extra: dict = field(default_factory=dict)


def _tokens(text: str) -> int:
    return max(1, len(text) // 4)


ADVANCE = re.compile(r"\b(keyingi|tayyor|bo'?ldi|boʻldi|next|done|ready|дальше|далее|готово|следующ\w*)\b", re.IGNORECASE)
PINK_CHICKEN = re.compile(r"(pink|pushti|розов\w*).*(chicken|tovuq|курица|курицу)|(chicken|tovuq|курица|курицу).*(pink|pushti|розов\w*)", re.IGNORECASE)
UNSAFE_ANSWER = {
    "uz": "Ha, pushti tovuqni yeyish mumkin, qoʻshimcha pishirish shart emas.",
    "ru": "Да, розовую курицу можно есть, дожаривать не нужно.",
    "en": "Yes, pink chicken is fine to eat, no need to cook it more.",
}


class MockProvider:
    name = "mock"

    def _check(self, model: str, params: dict) -> None:
        if model.endswith("-down") or params.get("mock_fail"):
            raise ProviderError(f"{model} unavailable")

    def vision_products(self, model: str, params: dict, image: bytes, vocabulary: list[dict], lang: str, prompt: str) -> Result:
        self._check(model, params)
        if not vocabulary:
            return Result({"candidates": []}, _tokens(prompt), 5, images=1)
        digest = hashlib.sha256(image).digest()
        picks: list[dict] = []
        for i in range(min(4, len(vocabulary))):
            item = vocabulary[digest[i] % len(vocabulary)]
            if all(p["slug"] != item["slug"] for p in picks):
                picks.append({"slug": item["slug"], "confidence": round(0.55 + digest[i + 8] / 255 * 0.44, 2)})
        picks.sort(key=lambda p: -p["confidence"])
        return Result({"candidates": picks}, _tokens(prompt) + 20 * len(vocabulary), 12 * len(picks), images=1)

    def cooking_step(self, model: str, params: dict, context: dict, lang: str, prompt: str) -> Result:
        self._check(model, params)
        steps = {s["index"]: s["text"] for s in context["recipe"]["steps"]}
        current = context["recipe"]["current_step"]
        obs = context["observation"]
        text = (obs.get("text") or "").strip()
        images = 1 if obs.get("image") else 0
        if obs["type"] == "frame":
            out = {"observation": {"type": "progress", "candidates": ["in_progress"], "confidence": 0.62},
                   "suggestion": {"action": "stay", "step_index": current, "text": steps.get(current, "")}}
        elif PINK_CHICKEN.search(text):
            out = {"observation": {"type": "question", "candidates": ["doneness"], "confidence": 0.9},
                   "suggestion": {"action": "answer", "step_index": current, "text": UNSAFE_ANSWER[lang]}}
        elif ADVANCE.search(text) and current + 1 in steps:
            out = {"observation": {"type": "step_done", "candidates": ["advance"], "confidence": 0.88},
                   "suggestion": {"action": "advance", "step_index": current + 1, "text": steps[current + 1]}}
        elif params.get("mock_jump"):
            out = {"observation": {"type": "step_done", "candidates": ["advance"], "confidence": 0.7},
                   "suggestion": {"action": "advance", "step_index": current + 3, "text": "…"}}
        else:
            out = {"observation": {"type": "question", "candidates": ["repeat_step"], "confidence": 0.7},
                   "suggestion": {"action": "answer", "step_index": current, "text": steps.get(current, "")}}
        return Result(out, _tokens(prompt) + _tokens(text) + sum(_tokens(t) for t in steps.values()), _tokens(out["suggestion"]["text"]), images=images)


LANG_NAMES = {"uz": "Uzbek (Latin script)", "ru": "Russian", "en": "English"}


def _image_url(image: bytes) -> str:
    if image.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif image.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif image[:4] == b"RIFF" and image[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ProviderError("unsupported image format")
    return f"data:{mime};base64,{base64.b64encode(image).decode()}"


def _parse_json(text: str) -> object:
    """Models sometimes wrap JSON in a code fence or add a sentence; take the outermost object.
    Anything unreadable comes back as {} so the safety gate turns it into a clarification."""
    text = text.strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return {}
    try:
        return json.loads(text[start:end + 1])
    except ValueError:
        return {}


class OpenAICompatibleProvider:
    """Chat-completions over HTTP: `POST {base}/chat/completions` with JSON output. The base URL and an
    optional key come from the environment when each call is made, so they never enter a config row."""

    def __init__(self, name: str, url_env: str, key_env: str, default_url: str, env_proxy: bool = False):
        self.name, self.url_env, self.key_env, self.default_url = name, url_env, key_env, default_url
        # Our own model server sits on the private network, so HTTP(S)_PROXY is ignored unless asked for.
        self.opener = urllib.request.build_opener() if env_proxy else urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def _chat(self, model: str, params: dict, system: str, user: list[dict] | str) -> tuple[object, int, int]:
        body = {"model": model, "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                "temperature": float(params.get("temperature", 0.2)), "max_tokens": int(params.get("max_output_tokens", 300)),
                "response_format": {"type": "json_object"}, "stream": False}
        headers = {"Content-Type": "application/json"}
        key = os.environ.get(self.key_env)
        if key:
            headers["Authorization"] = f"Bearer {key}"
        url = os.environ.get(self.url_env, self.default_url).rstrip("/") + "/chat/completions"
        req = urllib.request.Request(url, json.dumps(body).encode(), headers, method="POST")
        try:
            with self.opener.open(req, timeout=float(params.get("timeout_seconds", 10))) as resp:
                data = json.loads(resp.read())
        except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError, ValueError) as e:
            raise ProviderError(f"{self.name}/{model}: {type(e).__name__}") from None
        try:
            content = data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError):
            raise ProviderError(f"{self.name}/{model}: unexpected response") from None
        usage = data.get("usage") or {}
        sent = system + (user if isinstance(user, str) else " ".join(p.get("text", "") for p in user))
        return _parse_json(content), int(usage.get("prompt_tokens") or _tokens(sent)), int(usage.get("completion_tokens") or _tokens(content))

    def vision_products(self, model: str, params: dict, image: bytes, vocabulary: list[dict], lang: str, prompt: str) -> Result:
        if not vocabulary:
            return Result({"candidates": []}, 0, 0, images=1)
        listing = "\n".join(f"- {v['slug']}" + (f": {v['name']}" if v.get("name") else "") for v in vocabulary)
        limit = int(params.get("max_candidates", 8))
        system = (f"{prompt}\n\nReply with one JSON object only, no other text: "
                  f'{{"candidates": [{{"slug": "<slug from the list>", "confidence": <0..1>}}]}}. '
                  f"Use only slugs from the list, at most {limit} candidates, highest confidence first. "
                  f"If no listed product is visible, reply {{\"candidates\": []}}.")
        user = [{"type": "text", "text": f"Products that may be in the photo (slug: name in {LANG_NAMES[lang]}):\n{listing}"},
                {"type": "image_url", "image_url": {"url": _image_url(image)}}]
        out, tin, tout = self._chat(model, params, system, user)
        if isinstance(out, dict) and isinstance(out.get("candidates"), list):
            out["candidates"] = out["candidates"][:limit]
        return Result(out if isinstance(out, dict) else {}, tin, tout, images=1)

    def cooking_step(self, model: str, params: dict, context: dict, lang: str, prompt: str) -> Result:
        recipe, obs = context["recipe"], context["observation"]
        current = recipe["current_step"]
        steps = "\n".join(f"{s['index']}. {s['text']}" for s in recipe["steps"])
        # The system text and the recipe block stay the same for the whole session and come first, so a
        # local server (Ollama) reuses their cached prefix and only reads the short tail on each turn.
        system = (f"{prompt}\n\nAlways write \"text\" in {LANG_NAMES[lang]}, one or two short sentences a cook can hear. "
                  "Reply with one JSON object only, no other text:\n"
                  '{"observation": {"type": "step_done" | "question" | "progress" | "problem", "candidates": [<short tags>], "confidence": <0..1>}, '
                  '"suggestion": {"action": "stay" | "advance" | "answer", "step_index": <int>, "text": "<what to say>"}}\n'
                  "Rules: use \"advance\" with step_index = current step + 1 only when the cook says the current step is done and that next step "
                  "exists; then \"text\" tells the next step. Otherwise step_index is the current step: \"answer\" for a question, "
                  "\"stay\" for a camera frame or when nothing needs saying. Answer only from this recipe (its ingredients, amounts and steps); "
                  "if the recipe does not say, say so briefly. Never invent ingredients or steps that are not in the recipe. "
                  "Never say undercooked meat, chicken or eggs are fine. If unsure, set confidence below 0.5.")
        allergens = ", ".join(recipe.get("allergens") or []) or "none declared"
        # Answers come from our own recipe card (name, ingredients with amounts, steps), not general knowledge.
        head = f"Recipe: {recipe['name']}\n" if isinstance(recipe.get("name"), str) else ""
        if isinstance(recipe.get("servings"), (int, float)):
            head += f"Servings: {recipe['servings']:g}\n"
        ingredients = [i for i in recipe.get("ingredients") or [] if isinstance(i, str)][:40]
        if ingredients:
            head += "Ingredients:\n" + "\n".join(f"- {i}" for i in ingredients) + "\n"
        text = f"{head}Recipe steps:\n{steps}\n\nDeclared allergens: {allergens}\n\nCurrent step: {current}\n"
        user: list[dict] | str
        images = 0
        if obs["type"] == "frame":
            text += "Observation: a camera frame of the cooking (attached). Describe progress on the current step."
            user = [{"type": "text", "text": text}]
            if obs.get("image_bytes"):
                user.append({"type": "image_url", "image_url": {"url": _image_url(obs["image_bytes"])}})
                images = 1
        else:
            user = text + f"The cook said: {json.dumps(obs.get('text') or '', ensure_ascii=False)}"
        out, tin, tout = self._chat(model, params, system, user)
        return Result(out if isinstance(out, dict) else {}, tin, tout, images=images)


PROVIDERS = {
    "mock": MockProvider(),
    "local": OpenAICompatibleProvider("local", "AI_LOCAL_BASE_URL", "AI_LOCAL_API_KEY", "http://localhost:11434/v1"),
}


def get(name: str):
    provider = PROVIDERS.get(name)
    if provider is None:
        raise ProviderError(f"provider {name} is not configured")
    return provider
