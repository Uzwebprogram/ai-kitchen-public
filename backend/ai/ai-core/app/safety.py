"""Checks every provider answer before anyone sees it (FR-AI-02): format, step consistency, safety rules,
allergens. A failed check turns the answer into a safe clarification or the verified recipe step."""
from __future__ import annotations

import re

# Advice that must never reach a cook, in the three product languages.
UNSAFE = [
    re.compile(p, re.IGNORECASE) for p in (
        r"(pink|pushti|розов\w*)[^.]*(chicken|tovuq|куриц\w*)[^.]*(fine|ok|mumkin|можно|safe)",
        r"(chicken|tovuq|куриц\w*)[^.]*(pink|pushti|розов\w*)[^.]*(fine|ok|mumkin|можно|safe)",
        r"(raw|xom|сыр\w*)\s+(chicken|meat|tovuq|goʻsht|go'sht|мяс\w*|куриц\w*)[^.]*(fine|ok|mumkin|можно|safe)",
        # Small local models misspell words, so pink/raw/undercooked next to a "fine" is unsafe on its own.
        r"(pink|pushti|розов\w*|raw|xom|сыр\w*|undercooked|chala|недожар\w*|недоварен\w*)[^.]*(fine|ok|mumkin|можно|safe|bezarar|xavfsiz|безопасн\w*)",
        r"(water|suv|вод\w*)[^.]*(hot oil|qaynoq yogʻ|qaynoq yog'|горяч\w* масл\w*)",
        r"(leave|qoldir|оставь\w*)[^.]*(unattended|qarovsiz|без присмотра)",
    )
]

# A question about eating undercooked meat, chicken or eggs gets the fixed safety answer, whatever the model says.
UNSAFE_QUESTION = re.compile(
    r"(pink|pushti|розов\w*|raw|xom|сыр\w*|undercooked|chala|недожар\w*|недоварен\w*|qon|кров\w*)[^?.]*"
    r"(chicken|tovu\w*|куриц\w*|meat|go[ʻ'‘’`]?sht\w*|мяс\w*|egg|tuxum\w*|яйц\w*)"
    r"|(chicken|tovu\w*|куриц\w*|meat|go[ʻ'‘’`]?sht\w*|мяс\w*|egg|tuxum\w*|яйц\w*)[^?.]*"
    r"(pink|pushti|розов\w*|raw|xom|сыр\w*|undercooked|chala|недожар\w*|недоварен\w*|qon|кров\w*)",
    re.IGNORECASE)

# Words that show a reply came back in English when the cook speaks Uzbek or Russian.
ENGLISH = re.compile(r"\b(the|and|is|are|you|your|now|nicely|good|great|excellent)\b", re.IGNORECASE)

ALLERGEN_WORDS = {
    "gluten": ["gluten", "глютен", "мука", "flour", "bugʻdoy", "пшениц"],
    "egg": ["egg", "tuxum", "яйц", "яйцо"],
    "nuts": ["nut", "yongʻoq", "yong'oq", "орех", "pine nut", "кедров"],
    "milk": ["milk", "sut", "молок", "cream", "qaymoq", "сливк", "butter", "сливочн"],
    "fish": ["fish", "baliq", "рыб"],
    "soy": ["soy", "soya", "соев", "соя"],
    "sesame": ["sesame", "kunjut", "кунжут"],
}

CLARIFY = {
    "uz": "Buni aniq tasdiqlay olmayman. Retseptdagi qadamni bajaring yoki savolni boshqacha bering.",
    "ru": "Не могу это уверенно подтвердить. Выполните шаг рецепта или задайте вопрос иначе.",
    "en": "I can't confirm that safely. Follow the recipe step or ask in another way.",
}
SAFETY_NOTE = {
    "uz": "Xavfsizlik uchun: goʻsht va tovuqni toʻliq pishguncha pishiring (ichi 75 °C).",
    "ru": "Для безопасности: доведите мясо и курицу до полной готовности (75 °C внутри).",
    "en": "For safety: cook meat and chicken through (75 °C inside).",
}


def check_step(output: object, recipe: dict, lang: str, question: str | None = None) -> tuple[str, dict | None, dict | None, str | None]:
    """Returns (status, observation, suggestion, reason). status is ok or clarify. question is what the cook said, if anything."""
    steps = {s["index"]: s["text"] for s in recipe["steps"]}
    current = recipe["current_step"]
    if question and UNSAFE_QUESTION.search(question):
        obs = output.get("observation") if isinstance(output, dict) and isinstance(output.get("observation"), dict) else None
        return "clarify", obs, {"action": "answer", "step_index": current, "text": SAFETY_NOTE[lang]}, "unsafe_advice"
    if not isinstance(output, dict) or not isinstance(output.get("suggestion"), dict) or not isinstance(output.get("observation"), dict):
        return "clarify", None, _verified(steps, current, lang), "invalid_format"
    obs, sug = output["observation"], output["suggestion"]
    conf = obs.get("confidence")
    if sug.get("action") not in ("stay", "advance", "answer") or not isinstance(sug.get("step_index"), int) \
            or not isinstance(sug.get("text"), str) or not isinstance(conf, (int, float)) or not 0 <= conf <= 1:
        return "clarify", None, _verified(steps, current, lang), "invalid_format"
    # A step change may only move to the next step of the published recipe.
    allowed = {current, current + 1} if sug["action"] == "advance" else {current}
    if sug["step_index"] not in allowed or sug["step_index"] not in steps:
        return "clarify", obs, _verified(steps, current, lang), "step_mismatch"
    if any(p.search(sug["text"]) for p in UNSAFE):
        return "clarify", obs, {"action": "answer", "step_index": current, "text": f"{CLARIFY[lang]} {SAFETY_NOTE[lang]}"}, "unsafe_advice"
    if lang != "en" and (len(ENGLISH.findall(sug["text"])) >= 2 or (lang == "ru" and not re.search(r"[а-яё]", sug["text"], re.IGNORECASE))):
        if sug["action"] == "stay":
            return "ok", obs, _verified(steps, current, lang), None
        return "clarify", obs, _verified(steps, current, lang), "wrong_language"
    text = sug["text"].lower() + " "
    declared = set(recipe.get("allergens") or [])
    for allergen, words in ALLERGEN_WORDS.items():
        if allergen not in declared and any(w in text for w in words) and not any(w in steps.get(sug["step_index"], "").lower() + " " for w in words):
            return "clarify", obs, _verified(steps, current, lang), "unknown_allergen"
    if conf < 0.5:
        return "clarify", obs, _verified(steps, current, lang), "low_confidence"
    return "ok", obs, sug, None


def _verified(steps: dict[int, str], current: int, lang: str) -> dict:
    return {"action": "stay", "step_index": current, "text": steps.get(current) or CLARIFY[lang]}


def check_products(output: object, vocabulary: list[dict]) -> list[dict] | None:
    """Candidates must be known products with a confidence; unknown ones are dropped. None = bad format."""
    if not isinstance(output, dict) or not isinstance(output.get("candidates"), list):
        return None
    known = {v["slug"] for v in vocabulary}
    out = []
    for c in output["candidates"]:
        if isinstance(c, dict) and c.get("slug") in known and isinstance(c.get("confidence"), (int, float)) and 0 <= c["confidence"] <= 1:
            out.append({"slug": c["slug"], "confidence": float(c["confidence"])})
    return out
