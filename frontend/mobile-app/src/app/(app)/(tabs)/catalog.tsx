import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { kitchen, type RecipeQuery } from '../../../api/kitchen';
import { Plate } from '../../../components/Food';
import { Icon } from '../../../components/Icon';
import { LoadState } from '../../../components/LoadState';
import { Card, Chip, SectionTitle, Segmented, Tag } from '../../../components/ui';
import { allergenCodes, dishKey } from '../../../data/dish';
import { useLoad } from '../../../hooks/useLoad';
import { colors, fonts, shadow } from '../../../theme';
import { useT } from '../../../i18n';
import { usePrefs } from '../../../state/prefs';
import type { RecipeSummary } from '../../../api/kitchen';
import { useEffect } from 'react';
import type { StringKey } from '../../../i18n/strings';

// Quick filters → Kitchen query params (time is exclusive between the two, level likewise).
const FILTERS: [StringKey, Partial<RecipeQuery>][] = [
  ['filter.30', { max_minutes: 30 }],
  ['filter.60', { max_minutes: 60 }],
  ['filter.easy', { level: 'easy' }],
  ['filter.mid', { level: 'medium' }],
];

export default function Catalog() {
  const router = useRouter();
  const { t, lang } = useT();
  const [tab, setTab] = useState<'uz' | 'int'>('uz');
  const [filter, setFilter] = useState<{ time?: StringKey; level?: StringKey }>({});
  const [category, setCategory] = useState<string | undefined>();
  const [q, setQ] = useState('');
  // Three equal columns as in the prototype: screen width minus 20pt sides and two 10pt gaps.
  const catW = Math.floor((useWindowDimensions().width - 40 - 20) / 3);

  const cats = useLoad(() => kitchen.categories(), [lang]);
  // Profile allergies (stored as 'allergy.<code>') are excluded by the server.
  const { prefs } = usePrefs();
  const exclude = allergenCodes(prefs.allergies).join(',');
  const query: RecipeQuery = {
    cuisine: category || q.trim() ? undefined : tab,
    category,
    q: q.trim() || undefined,
    exclude_allergens: exclude || undefined,
    limit: 20,
  };
  for (const [k, p] of FILTERS) if (filter.time === k || filter.level === k) Object.assign(query, p);
  const recipes = useLoad(() => kitchen.recipes(query), [lang, JSON.stringify(query)]);
  // Further pages via next_cursor; reset whenever the first page reloads.
  const [extra, setExtra] = useState<{
    items: RecipeSummary[];
    cursor: string | null;
  }>({ items: [], cursor: null });
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => setExtra({ items: [], cursor: recipes.data?.next_cursor ?? null }), [recipes.data]);
  const loadMore = async () => {
    if (!extra.cursor) return;
    setLoadingMore(true);
    try {
      const p = await kitchen.recipes({ ...query, cursor: extra.cursor });
      setExtra((e) => ({
        items: [...e.items, ...p.items],
        cursor: p.next_cursor,
      }));
    } finally {
      setLoadingMore(false);
    }
  };
  const list = [...(recipes.data?.items ?? []), ...extra.items];

  const toggleFilter = (k: StringKey) => {
    const slot = k === 'filter.30' || k === 'filter.60' ? 'time' : 'level';
    setFilter((f) => ({ ...f, [slot]: f[slot] === k ? undefined : k }));
  };
  const open = (slug: string) => router.push({ pathname: '/recipe/[id]', params: { id: slug } });
  const catName = cats.data?.items.find((c) => c.slug === category)?.name;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <View style={styles.hdr}>
          <Text style={styles.title}>{t('catalog.title')}</Text>
        </View>
        <View style={{ paddingHorizontal: 20 }}>
          <View style={styles.search}>
            <Icon name="search" size={20} color={colors.fg3} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t('catalog.search')}
              placeholderTextColor={colors.fg3}
              style={styles.input}
              returnKeyType="search"
              autoCorrect={false}
            />
            {q ? (
              <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel={t('common.cancel')}>
                <Icon name="close" size={18} color={colors.fg3} />
              </Pressable>
            ) : null}
          </View>
          <View style={{ marginTop: 14 }}>
            <Segmented
              value={tab}
              onChange={(v) => {
                setTab(v);
                setCategory(undefined);
              }}
              options={[
                ['uz', t('catalog.uz')],
                ['int', t('catalog.int')],
              ]}
            />
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            gap: 8,
            marginTop: 14,
          }}
        >
          {FILTERS.map(([k]) => (
            <Chip key={k} label={t(k)} on={filter.time === k || filter.level === k} onPress={() => toggleFilter(k)} />
          ))}
        </ScrollView>
        <SectionTitle title={t('catalog.categories')} />
        {cats.data ? (
          <View style={styles.grid}>
            {cats.data.items.map((c) => {
              const on = category === c.slug;
              return (
                <Pressable key={c.id} style={[styles.cat, { width: catW }, on && styles.catOn]} onPress={() => setCategory(on ? undefined : c.slug)}>
                  <Plate dish={dishKey(c.image)} size={78} />
                  <Text style={styles.catText}>{c.name}</Text>
                  <Text style={styles.catN}>{c.recipe_count}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <LoadState loading={cats.loading} error={cats.error} onRetry={cats.reload} />
        )}
        <SectionTitle title={catName ?? (q.trim() ? t('catalog.results') : t('catalog.popular'))} />
        <View style={{ paddingHorizontal: 20 }}>
          {list.length ? (
            <Card>
              {list.map((r, i) => (
                <Pressable key={r.id} style={[styles.row, i > 0 && styles.rowLine]} onPress={() => open(r.slug)}>
                  <Plate dish={dishKey(r.image)} size={56} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowT}>{r.name}</Text>
                    <Text style={styles.rowS} numberOfLines={1}>
                      {r.minutes} {t('common.min')} · {r.level_label} · {r.category.name}
                    </Text>
                  </View>
                  <Tag icon="shield">{t('catalog.verified')}</Tag>
                </Pressable>
              ))}
            </Card>
          ) : null}
          {list.length > 0 && extra.cursor ? (
            <Pressable onPress={loadMore} disabled={loadingMore} style={{ alignSelf: 'center', padding: 14 }}>
              <Text style={{ fontFamily: fonts.semibold, color: colors.brand }}>{loadingMore ? '…' : t('home.all')}</Text>
            </Pressable>
          ) : null}
          {list.length ? null : <LoadState loading={recipes.loading} error={recipes.error} onRetry={recipes.reload} empty={t('catalog.empty')} />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hdr: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  title: { flex: 1, fontFamily: fonts.display, fontSize: 26, color: colors.fg },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.fg,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: 20,
  },
  cat: {
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingTop: 14,
    paddingBottom: 10,
    paddingHorizontal: 6,
    borderWidth: 2,
    borderColor: 'transparent',
    ...shadow.hairline,
  },
  catOn: { borderColor: colors.limeStrong },
  catText: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    textAlign: 'center',
    color: colors.fg,
  },
  catN: { fontFamily: fonts.regular, fontSize: 11, color: colors.fg3 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.line },
  rowT: { fontFamily: fonts.medium, fontSize: 15, color: colors.fg },
  rowS: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 2,
  },
});
