package main

import (
	"sort"
	"strconv"
	"strings"
)

var langs = []string{"uz", "ru", "en"}

// negotiate picks the best of uz, ru, en from Accept-Language (q-values honoured), default uz.
func negotiate(header string) string {
	type cand struct {
		q    float64
		i    int
		lang string
	}
	var ranked []cand
	for i, part := range strings.Split(header, ",") {
		fields := strings.Split(strings.TrimSpace(strings.ToLower(part)), ";")
		q := 1.0
		for _, p := range fields[1:] {
			if v, ok := strings.CutPrefix(strings.TrimSpace(p), "q="); ok {
				if f, err := strconv.ParseFloat(v, 64); err == nil {
					q = f
				} else {
					q = 0
				}
			}
		}
		base := strings.SplitN(fields[0], "-", 2)[0]
		if base != "" && q > 0 {
			ranked = append(ranked, cand{q, i, base})
		}
	}
	sort.SliceStable(ranked, func(a, b int) bool { return ranked[a].q > ranked[b].q })
	for _, c := range ranked {
		for _, l := range langs {
			if c.lang == l {
				return l
			}
		}
	}
	return "uz"
}

func validLang(l string) bool { return l == "uz" || l == "ru" || l == "en" }

type errorInfo struct {
	status    int
	retryable bool
	message   map[string]string
}

var errorTable = map[string]errorInfo{
	"VALIDATION_ERROR":    {400, false, map[string]string{"uz": "Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.", "ru": "Некорректный запрос или неверно заполненные поля.", "en": "The request is malformed or has invalid fields."}},
	"AUTH_REQUIRED":       {401, false, map[string]string{"uz": "Avval tizimga kiring.", "ru": "Сначала войдите в аккаунт.", "en": "Sign in first."}},
	"TICKET_INVALID":      {401, false, map[string]string{"uz": "Ulanish chiptasi eskirgan yoki ishlatilgan. Yangisini oling.", "ru": "Билет подключения истёк или уже использован. Получите новый.", "en": "The stream ticket expired or was used. Get a new one."}},
	"NOT_FOUND":           {404, false, map[string]string{"uz": "Bunday manba topilmadi.", "ru": "Ресурс не найден.", "en": "No such resource."}},
	"SESSION_CLOSED":      {409, false, map[string]string{"uz": "Bu sessiya tugagan yoki pauzada.", "ru": "Эта сессия завершена или на паузе.", "en": "This session is finished or paused."}},
	"VERSION_CONFLICT":    {409, false, map[string]string{"uz": "Holat boshqa qurilmada oʻzgargan. Yangi holat koʻrsatildi.", "ru": "Состояние изменилось на другом устройстве. Показано актуальное.", "en": "The state changed elsewhere. Showing the current one."}},
	"QUOTA_EXCEEDED":      {429, false, map[string]string{"uz": "Bu oy uchun jonli yordamchi limiti tugadi. Retsept boʻyicha qoʻlda davom eting.", "ru": "Лимит живого помощника на этот месяц исчерпан. Продолжайте по рецепту вручную.", "en": "The live assistant limit for this month is used up. Continue with the recipe by hand."}},
	"AI_UNAVAILABLE":      {503, true, map[string]string{"uz": "Yordamchi hozir javob bera olmayapti. Retsept boʻyicha davom eting.", "ru": "Помощник сейчас не отвечает. Продолжайте по рецепту.", "en": "The assistant cannot answer right now. Continue with the recipe."}},
	"SERVICE_UNAVAILABLE": {503, true, map[string]string{"uz": "Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.", "ru": "Сервис временно недоступен. Повторите позже.", "en": "A dependency is unavailable. Retry later."}},
	"INTERNAL_ERROR":      {500, false, map[string]string{"uz": "Kutilmagan xatolik.", "ru": "Непредвиденная ошибка.", "en": "Unexpected error."}},
}
