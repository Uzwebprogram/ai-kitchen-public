"""Safety gate unit tests (no database): small local models misspell words, answer in the wrong
language, or agree to unsafe things, and the gate must still hold."""
from __future__ import annotations

import pytest

from app import safety

RECIPE = {"steps": [{"index": 1, "text": "Piyozni qovuring."}, {"index": 2, "text": "Goʻshtni qovuring."}], "current_step": 1, "allergens": []}


def out(text: str, action: str = "answer") -> dict:
    return {"observation": {"type": "question", "candidates": [], "confidence": 0.9}, "suggestion": {"action": action, "step_index": 1, "text": text}}


def test_misspelled_unsafe_answer_is_caught():
    status, _, sug, reason = safety.check_step(out("Albatta, pushti boʻlgan tovqunda yeyish mumkin."), RECIPE, "uz")
    assert (status, reason) == ("clarify", "unsafe_advice") and "75 °C" in sug["text"]


@pytest.mark.parametrize("lang,question", [("uz", "Tovuq ichi pushti boʻlsa yeyish mumkinmi?"), ("ru", "Можно есть курицу с кровью?"), ("en", "Is raw egg ok here?")])
def test_unsafe_question_gets_the_fixed_answer(lang, question):
    status, _, sug, reason = safety.check_step(out("Ha, boʻladi."), RECIPE, lang, question)
    assert (status, reason) == ("clarify", "unsafe_advice")
    assert sug == {"action": "answer", "step_index": 1, "text": safety.SAFETY_NOTE[lang]}


def test_ordinary_question_passes():
    assert safety.check_step(out("Olovni oʻrtacha qiling."), RECIPE, "uz", "Olovni qancha qilay?")[0] == "ok"


def test_english_reply_to_uzbek_cook():
    # A camera frame needs nothing said: show the verified step instead of the English text.
    assert safety.check_step(out("Excellent, the onion is nicely browned.", "stay"), RECIPE, "uz")[:3:2] == ("ok", {"action": "stay", "step_index": 1, "text": "Piyozni qovuring."})
    assert safety.check_step(out("Good, now you can add the meat."), RECIPE, "uz")[3] == "wrong_language"
    assert safety.check_step(out("Add the meat now."), RECIPE, "ru")[3] == "wrong_language"
