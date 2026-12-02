"""Error envelope shared with the Node services: {"error": {code, message, details, request_id, retryable}}."""
from __future__ import annotations

LANGS = ("uz", "ru", "en")


def negotiate(header: str | None) -> str:
    """Best supported language from Accept-Language (q-values), default uz."""
    ranked = []
    for i, part in enumerate((header or "").split(",")):
        tag, *params = part.strip().lower().split(";")
        q = 1.0
        for p in params:
            p = p.strip()
            if p.startswith("q="):
                try:
                    q = float(p[2:])
                except ValueError:
                    q = 0.0
        base = tag.split("-")[0]
        if base and q > 0:
            ranked.append((-q, i, base))
    for _, _, base in sorted(ranked):
        if base in LANGS:
            return base
    return "uz"


ERRORS: dict[str, tuple[int, bool, dict[str, str]]] = {
    "VALIDATION_ERROR": (400, False, {"uz": "Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.", "ru": "Некорректный запрос или неверно заполненные поля.", "en": "The request is malformed or has invalid fields."}),
    "TRANSLATION_MISSING": (400, False, {"uz": "Barcha matnlar uch tilda boʻlishi kerak.", "ru": "Все тексты должны быть на трёх языках.", "en": "Every text needs all three languages."}),
    "AUTH_REQUIRED": (401, False, {"uz": "Avval tizimga kiring.", "ru": "Сначала войдите в аккаунт.", "en": "Sign in first."}),
    "FORBIDDEN": (403, False, {"uz": "Bu amal uchun ruxsatingiz yoʻq.", "ru": "Недостаточно прав для этого действия.", "en": "You are not allowed to do this."}),
    "NOT_FOUND": (404, False, {"uz": "Bunday manba topilmadi.", "ru": "Ресурс не найден.", "en": "No such resource."}),
    "METHOD_NOT_ALLOWED": (405, False, {"uz": "Bu usulga ruxsat berilmagan.", "ru": "Метод не поддерживается.", "en": "Method not allowed."}),
    "VERSION_CONFLICT": (409, False, {"uz": "Maʼlumot boshqa xodim tomonidan oʻzgartirildi. Sahifani yangilang.", "ru": "Данные уже изменил другой сотрудник. Обновите страницу.", "en": "Someone else changed this. Reload and try again."}),
    "EVALUATION_REQUIRED": (409, False, {"uz": "Nashrdan oldin bu versiya etalon sinovidan oʻtishi kerak.", "ru": "Перед публикацией версия должна пройти эталонный прогон.", "en": "This version needs a passing reference run before publishing."}),
    "NO_PUBLISHED_CONFIG": (409, False, {"uz": "Bu funksiya uchun nashr qilingan AI sozlamasi yoʻq.", "ru": "Для этой функции нет опубликованной конфигурации ИИ.", "en": "No published AI configuration for this feature."}),
    "QUOTA_EXCEEDED": (429, False, {"uz": "Oylik limit tugadi. Qoʻlda davom eting yoki Premium oling.", "ru": "Месячный лимит исчерпан. Продолжите вручную или подключите Premium.", "en": "Monthly limit reached. Continue manually or get Premium."}),
    "SERVICE_UNAVAILABLE": (503, True, {"uz": "Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.", "ru": "Сервис временно недоступен. Повторите позже.", "en": "A dependency is unavailable. Retry later."}),
    "INTERNAL_ERROR": (500, False, {"uz": "Kutilmagan xatolik.", "ru": "Непредвиденная ошибка.", "en": "Unexpected error."}),
}


class Fail(Exception):
    def __init__(self, code: str, details: dict | None = None):
        super().__init__(code)
        self.code = code
        self.details = details or {}


def envelope(code: str, lang: str, request_id: str, details: dict | None = None) -> tuple[int, dict]:
    status, retryable, message = ERRORS[code]
    return status, {"error": {"code": code, "message": message[lang], "details": details or {}, "request_id": request_id, "retryable": retryable}}
