import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import type { DiaryDay } from '../api/kitchen';
import { dayOfMonth, shiftDay, tashkentToday, weekday } from '../data/diary';
import { useL, useT } from '../i18n';
import { colors, fonts, shadow } from '../theme';
import { Donut, macroSlices } from './Donut';

/** Horizontal food-diary calendar on Home: one cell per day with its calories; today on the right. */
export function DiaryStrip({ days, onOpen }: { days: DiaryDay[]; onOpen: (date: string) => void }) {
  const { lang } = useT();
  const L = useL();
  const ref = useRef<ScrollViewInstance>(null);
  const today = tashkentToday();
  const yesterday = days.find((d) => d.date === shiftDay(today, -1));
  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>{L('Ovqat kundaligi', 'Дневник питания', 'Food diary')}</Text>
        {yesterday && (
          <Text style={styles.sub}>
            {L('Kecha', 'Вчера', 'Yesterday')}: <Text style={styles.subB}>{yesterday.totals.kcal ? `${yesterday.totals.kcal} kcal` : '—'}</Text>
          </Text>
        )}
      </View>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onContentSizeChange={() => ref.current?.scrollToEnd({ animated: false })}
      >
        {days.map((d) => {
          const isToday = d.date === today;
          const cooked = d.dishes.length > 0;
          return (
            <Pressable
              key={d.date}
              onPress={() => onOpen(d.date)}
              style={[styles.cell, isToday && styles.today]}
              accessibilityRole="button"
              accessibilityLabel={`${d.date}: ${d.totals.kcal} kcal`}
            >
              <Text style={[styles.wd, isToday && styles.onDark2]}>{weekday(d.date, lang)}</Text>
              <Donut slices={macroSlices(d.totals)} size={34} stroke={4} track={isToday ? 'rgba(255,255,255,0.18)' : colors.segBg}>
                <Text style={[styles.num, isToday && styles.onDark]}>{dayOfMonth(d.date)}</Text>
              </Donut>
              <Text style={[styles.kcal, !cooked && styles.kcalNone, isToday && styles.onDark2]} numberOfLines={1}>
                {cooked ? d.totals.kcal : '—'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 8 },
  title: { fontFamily: fonts.display, fontSize: 16, color: colors.fg },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2 },
  subB: { fontFamily: fonts.semibold, color: colors.fg },
  row: { paddingHorizontal: 20, gap: 8 },
  cell: { width: 56, paddingVertical: 10, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', gap: 6, ...shadow.hairline },
  today: { backgroundColor: colors.brand },
  wd: { fontFamily: fonts.medium, fontSize: 12, color: colors.fg3 },
  num: { fontFamily: fonts.semibold, fontSize: 13, color: colors.fg },
  kcal: { fontFamily: fonts.semibold, fontSize: 11, color: colors.fg2 },
  kcalNone: { color: colors.fg3 },
  onDark: { color: '#fff' },
  onDark2: { color: 'rgba(255,255,255,0.8)' },
});
