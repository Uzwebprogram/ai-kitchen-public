import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { kitchen, type DiaryDay } from '../../../api/kitchen';
import { Donut, MACRO, macroSlices } from '../../../components/Donut';
import { Plate } from '../../../components/Food';
import { LoadState } from '../../../components/LoadState';
import { Button, Header, Note } from '../../../components/ui';
import { fmtG, longDate, shiftDay, tashkentToday } from '../../../data/diary';
import { dishKey } from '../../../data/dish';
import { useLoad } from '../../../hooks/useLoad';
import { useL, useT } from '../../../i18n';
import { colors, fonts } from '../../../theme';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One day of the food diary: what was cooked and the per-person calories and macros, with ring charts. */
export default function Day() {
  const router = useRouter();
  const L = useL();
  const { lang } = useT();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && DAY.test(params.date) ? params.date : tashkentToday();
  const res = useLoad(() => kitchen.diary(date, date), [date, lang]);
  const day: DiaryDay | undefined = res.data?.days[0];
  const t = day?.totals;
  const energy = t ? t.protein_g * 4 + t.carbs_g * 4 + t.fat_g * 9 : 0;
  const pct = (kcal: number) => (energy ? Math.round((kcal / energy) * 100) : 0);
  const today = tashkentToday();
  const title = date === today ? L('Bugun', 'Сегодня', 'Today') : date === shiftDay(today, -1) ? L('Kecha', 'Вчера', 'Yesterday') : longDate(date, lang);

  const macros = t
    ? [
        { key: 'protein', label: L('Oqsil', 'Белки', 'Protein'), g: t.protein_g, kcal: t.protein_g * 4, color: MACRO.protein },
        { key: 'carbs', label: L('Uglevod', 'Углеводы', 'Carbs'), g: t.carbs_g, kcal: t.carbs_g * 4, color: MACRO.carbs },
        { key: 'fat', label: L('Yogʻ', 'Жиры', 'Fat'), g: t.fat_g, kcal: t.fat_g * 9, color: MACRO.fat },
      ]
    : [];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header
        title={title}
        right={
          <View style={styles.nav}>
            <Pressable hitSlop={8} onPress={() => router.setParams({ date: shiftDay(date, -1) })} accessibilityLabel={L('Oldingi kun', 'Предыдущий день', 'Previous day')}>
              <Text style={styles.navT}>‹</Text>
            </Pressable>
            <Pressable
              hitSlop={8}
              disabled={date >= today}
              onPress={() => router.setParams({ date: shiftDay(date, 1) })}
              accessibilityLabel={L('Keyingi kun', 'Следующий день', 'Next day')}
            >
              <Text style={[styles.navT, date >= today && { opacity: 0.3 }]}>›</Text>
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
        {!day ? (
          <LoadState loading={res.loading} error={res.error} onRetry={res.reload} />
        ) : (
          <>
            {title !== longDate(date, lang) && <Text style={styles.date}>{longDate(date, lang)}</Text>}
            {/* Totals: the energy split by macro, calories for one person in the middle */}
            <View style={styles.card}>
              <View style={{ alignItems: 'center' }}>
                <Donut slices={macroSlices(day.totals)} size={196} stroke={22}>
                  <Text style={styles.big}>{day.totals.kcal}</Text>
                  <Text style={styles.bigS}>{L('kcal · 1 kishiga', 'ккал · на 1 чел.', 'kcal · per person')}</Text>
                </Donut>
              </View>
              <View style={styles.legend}>
                {macros.map((m) => (
                  <View key={m.key} style={styles.mac}>
                    <View style={[styles.dot, { backgroundColor: m.color }]} />
                    <Text style={styles.macL}>{m.label}</Text>
                    <Text style={styles.macV}>{fmtG(m.g)} g</Text>
                    <Text style={styles.macP}>{pct(m.kcal)}%</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* One small ring per macro: its share of the day's energy */}
            {day.dishes.length > 0 && (
              <View style={styles.rings}>
                {macros.map((m) => (
                  <View key={m.key} style={styles.ringCard}>
                    <Donut
                      slices={[
                        { value: m.kcal, color: m.color },
                        { value: Math.max(0, energy - m.kcal), color: colors.segBg },
                      ]}
                      size={74}
                      stroke={9}
                    >
                      <Text style={styles.ringV}>{pct(m.kcal)}%</Text>
                    </Donut>
                    <Text style={styles.ringL}>{m.label}</Text>
                    <Text style={styles.ringS}>
                      {fmtG(m.g)} g · {Math.round(m.kcal)} kcal
                    </Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={styles.lbl}>
              {L('Pishirilgan taomlar', 'Приготовленные блюда', 'Dishes cooked')} · {day.dishes.length}
            </Text>
            {day.dishes.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyT}>{L('Bu kuni taom pishirilmagan.', 'В этот день ничего не готовили.', 'Nothing was cooked on this day.')}</Text>
                <Button small variant="secondary" title={L('Retsept tanlash', 'Выбрать рецепт', 'Pick a recipe')} onPress={() => router.navigate('/catalog')} />
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {day.dishes.map((d) => (
                  <Pressable key={d.session_id} style={styles.dish} onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: d.recipe.slug } })}>
                    <Plate dish={dishKey(d.recipe.image)} size={54} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.dishT} numberOfLines={1}>
                        {d.recipe.name}
                      </Text>
                      <Text style={styles.dishS}>
                        {new Date(d.finished_at).toLocaleTimeString(lang === 'en' ? 'en-GB' : lang === 'ru' ? 'ru-RU' : 'uz-UZ', {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Asia/Tashkent',
                        })}
                        {'  ·  '}
                        {L('O', 'Б', 'P')} {fmtG(d.nutrition.protein_g)} · {L('U', 'У', 'C')} {fmtG(d.nutrition.carbs_g)} · {L('Y', 'Ж', 'F')} {fmtG(d.nutrition.fat_g)} g
                      </Text>
                    </View>
                    <Donut slices={macroSlices(d.nutrition)} size={46} stroke={6}>
                      <Text style={styles.dishK}>{d.nutrition.kcal ?? '—'}</Text>
                    </Donut>
                  </Pressable>
                ))}
              </View>
            )}
            <Note icon="info" style={{ marginTop: 16 }}>
              {L(
                'Qiymatlar taxminiy va retseptning 1 porsiyasi (1 kishi) uchun. Tugatilgan pishirishlar hisoblanadi.',
                'Значения примерные, на 1 порцию рецепта (1 человек). Учитываются завершённые готовки.',
                'Values are estimates for one serving of the recipe (one person). Only finished cooking counts.',
              )}
            </Note>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', gap: 18, paddingRight: 4 },
  navT: { fontFamily: fonts.semibold, fontSize: 28, color: colors.brand, lineHeight: 30 },
  date: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2, marginBottom: 10 },
  card: { backgroundColor: colors.card, borderRadius: 24, padding: 18, gap: 16 },
  big: { fontFamily: fonts.displayBold, fontSize: 36, color: colors.fg },
  bigS: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  legend: { gap: 10 },
  mac: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  macL: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.fg },
  macV: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg, minWidth: 64, textAlign: 'right' },
  macP: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg3, minWidth: 40, textAlign: 'right' },
  rings: { flexDirection: 'row', gap: 10, marginTop: 12 },
  ringCard: { flex: 1, backgroundColor: colors.card, borderRadius: 20, paddingVertical: 14, alignItems: 'center', gap: 6 },
  ringV: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  ringL: { fontFamily: fonts.medium, fontSize: 13, color: colors.fg },
  ringS: { fontFamily: fonts.regular, fontSize: 11, color: colors.fg2 },
  lbl: { fontFamily: fonts.semibold, fontSize: 13, color: colors.fg2, marginTop: 22, marginBottom: 10, marginLeft: 2 },
  empty: { backgroundColor: colors.card, borderRadius: 20, padding: 18, alignItems: 'center', gap: 12 },
  emptyT: { fontFamily: fonts.regular, fontSize: 14, color: colors.fg2, textAlign: 'center' },
  dish: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 20, padding: 12 },
  dishT: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  dishS: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2, marginTop: 3 },
  dishK: { fontFamily: fonts.semibold, fontSize: 11, color: colors.fg },
});
