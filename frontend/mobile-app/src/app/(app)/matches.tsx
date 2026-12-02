import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { kitchen } from '../../api/kitchen';
import { Plate } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { LoadState } from '../../components/LoadState';
import { Chip, Header, Note, Tag } from '../../components/ui';
import { conflictsWith, dishKey } from '../../data/dish';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { usePantry } from '../../state/pantry';
import { usePrefs } from '../../state/prefs';
import { colors, fonts, shadow } from '../../theme';

type Filter = 'all' | 'quick' | 'easy' | 'uz';

/** Recipes ranked by what is on hand (prototype: matches), from Kitchen /v1/recipes/match. */
export default function Matches() {
  const router = useRouter();
  const L = useL();
  const { t, lang } = useT();
  const { items } = usePantry();
  const { prefs } = usePrefs();
  const slugs = items.filter((x) => !x.uncertain).map((x) => x.slug);
  // The match endpoint rejects an empty list, so with nothing confirmed there is nothing to ask.
  const res = useLoad(() => (slugs.length ? kitchen.match(slugs) : Promise.resolve(undefined)), [lang, slugs.join(',')]);
  const [filter, setFilter] = useState<Filter>('all');

  // Recipes that conflict with profile allergies are hidden, and the note says which.
  const conflict = (codes: { code: string }[]) => conflictsWith(codes, prefs.allergies);
  const all = res.data?.items ?? [];
  const hidden = all.filter((m) => conflict(m.recipe.allergens).length);
  const shown = all
    .filter((m) => !conflict(m.recipe.allergens).length)
    .filter((m) => (filter === 'quick' ? m.recipe.minutes <= 30 : filter === 'easy' ? m.recipe.level === 'easy' : filter === 'uz' ? m.recipe.cuisine === 'uz' : true));
  const chips: [Filter, string][] = [
    ['all', L('Hammasi', 'Все', 'All')],
    ['quick', t('filter.30')],
    ['easy', t('filter.easy')],
    ['uz', t('catalog.uz')],
  ];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={L('Sizga mos retseptlar', 'Подходящие рецепты', 'Recipes for you')} />
      <ScrollView contentContainerStyle={{ paddingBottom: 28 }}>
        <Text style={[styles.p, { paddingHorizontal: 20 }]}>
          {L(
            `Tasdiqlangan ${slugs.length} ta mahsulot asosida. Kam yetishmaydiganlari birinchi.`,
            `По ${slugs.length} подтверждённым продуктам. Сначала те, где меньше не хватает.`,
            `Based on ${slugs.length} confirmed products. Fewest missing first.`,
          )}
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            gap: 8,
            marginTop: 14,
          }}
        >
          {chips.map(([k, c]) => (
            <Chip key={k} label={c} on={filter === k} onPress={() => setFilter(k)} />
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: 20, gap: 12, marginTop: 16 }}>
          {shown.map((m) => {
            const miss = m.missing.length;
            return (
              <Pressable
                key={m.recipe.id}
                style={styles.card}
                onPress={() =>
                  router.push({
                    pathname: '/recipe/[id]',
                    params: { id: m.recipe.slug },
                  })
                }
              >
                <Plate dish={dishKey(m.recipe.image)} size={84} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{m.recipe.name}</Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      marginTop: 4,
                      alignItems: 'center',
                    }}
                  >
                    <Icon name="clock" size={14} color={colors.fg2} />
                    <Text style={styles.meta}>
                      {m.recipe.minutes} {t('common.min')}
                    </Text>
                    <Text style={styles.meta}>{m.recipe.level_label}</Text>
                  </View>
                  <View style={{ marginTop: 8, alignItems: 'flex-start' }}>
                    {miss ? (
                      <Tag tone="warn">
                        {L(
                          `${miss} ta yetishmaydi: ${m.missing.join(', ').toLowerCase()}`,
                          `Не хватает ${miss}: ${m.missing.join(', ').toLowerCase()}`,
                          `${miss} missing: ${m.missing.join(', ').toLowerCase()}`,
                        )}
                      </Tag>
                    ) : (
                      <Tag icon="check">{L('Hammasi bor', 'Всё есть', 'All in stock')}</Tag>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          })}
          {!shown.length && (
            <LoadState
              loading={res.loading}
              error={res.error}
              onRetry={res.reload}
              empty={
                slugs.length
                  ? L('Bu mahsulotlar bilan retsept topilmadi.', 'С этими продуктами рецептов нет.', 'No recipes with these products.')
                  : L('Avval mahsulotlarni skanerlang yoki qoʻshing.', 'Сначала отсканируйте или добавьте продукты.', 'Scan or add products first.')
              }
            />
          )}
          {hidden.length > 0 && (
            <Pressable onPress={() => router.push({ pathname: '/allergy', params: { id: hidden[0].recipe.slug } })}>
              <Note tone="red" icon="shield">
                {L(
                  `${hidden.map((m) => m.recipe.name).join(', ')} yashirildi — tarkibi profilingizdagi allergiyaga zid.`,
                  `Скрыто: ${hidden.map((m) => m.recipe.name).join(', ')} — состав противоречит аллергии в профиле.`,
                  `Hidden: ${hidden.map((m) => m.recipe.name).join(', ')} — conflicts with an allergy in your profile.`,
                )}
              </Note>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  p: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg2,
  },
  card: {
    flexDirection: 'row',
    gap: 14,
    padding: 12,
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 20,
    ...shadow.hairline,
  },
  name: { fontFamily: fonts.semibold, fontSize: 16, color: colors.fg },
  meta: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2 },
});
