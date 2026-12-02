import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Plate } from '../../../components/Food';
import { Icon } from '../../../components/Icon';
import { RowCard } from '../../../components/kit';
import { Button, Segmented, Tag } from '../../../components/ui';
import { dishKey } from '../../../data/dish';
import { LoadState } from '../../../components/LoadState';
import { useFavorites } from '../../../state/favorites';
import { kitchen } from '../../../api/kitchen';
import { useLoad } from '../../../hooks/useLoad';
import { useL, useT } from '../../../i18n';
import { colors, fonts, shadow } from '../../../theme';

export default function Saved() {
  const router = useRouter();
  const favs = useFavorites();
  const [tab, setTab] = useState<'fav' | 'hist'>('fav');
  const { t, td } = useT();
  const L = useL();
  const open = (k: string) => router.push({ pathname: '/recipe/[id]', params: { id: k } });
  // Cooking history: finished and abandoned Kitchen sessions, newest first.
  const hist = useLoad(() => (tab === 'hist' ? kitchen.sessions('completed,abandoned') : Promise.resolve(undefined)), [tab]);
  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)} · ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <Text style={styles.title}>{t('saved.title')}</Text>
        <View style={{ paddingHorizontal: 20 }}>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              ['fav', t('saved.fav')],
              ['hist', t('saved.history')],
            ]}
          />
        </View>
        {tab === 'fav' ? (
          favs.items.length ? (
            <View style={styles.grid}>
              {favs.items.map((r) => (
                <Pressable key={r.id} style={styles.dcard} onPress={() => open(r.slug)}>
                  <View style={styles.ph}>
                    <Plate dish={dishKey(r.image)} size={104} />
                  </View>
                  <Pressable style={styles.fav} onPress={() => favs.toggle(r)} accessibilityLabel={t('saved.remove')}>
                    <Icon name="heart" size={16} filled color={colors.red} />
                  </Pressable>
                  <Text style={styles.dName}>{r.name}</Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      marginTop: 4,
                    }}
                  >
                    <Icon name="clock" size={14} color={colors.fg2} />
                    <Text style={styles.dMeta}>
                      {r.minutes} {t('common.min')}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : favs.loading ? (
            <LoadState loading />
          ) : (
            <View style={{ alignItems: 'center', padding: 40, gap: 12 }}>
              <Icon name="heart" size={40} color={colors.lime} />
              <Text style={styles.empty}>{t('saved.emptyFav')}</Text>
            </View>
          )
        ) : (
          <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
            {hist.data?.items.length ? (
              <RowCard>
                {hist.data.items.map((h) => (
                  <View key={h.id} style={styles.row}>
                    <Plate dish={dishKey(h.recipe.image)} size={52} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowT}>{h.recipe.name}</Text>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          marginTop: 4,
                        }}
                      >
                        <Text style={styles.dMeta}>{fmtDate(h.updated_at)} ·</Text>
                        <Tag tone={h.status === 'completed' ? 'default' : 'gray'}>
                          {h.status === 'completed'
                            ? L('Tugallangan', 'Завершено', 'Completed')
                            : L(`Toʻxtatilgan · ${h.current_step}/${h.step_count}`, `Прервано · ${h.current_step}/${h.step_count}`, `Stopped · ${h.current_step}/${h.step_count}`)}
                        </Tag>
                      </View>
                    </View>
                    <Button small variant="secondary" title={L('Qayta', 'Ещё раз', 'Again')} onPress={() => open(h.recipe.slug)} />
                  </View>
                ))}
              </RowCard>
            ) : (
              <LoadState loading={hist.loading} error={hist.error} onRetry={hist.reload} empty={t('saved.emptyHistory')} />
            )}
            <Text style={styles.note}>
              {L(
                'Tarix pishirilgan retsept versiyasi bilan saqlanadi.',
                'История хранится с версией рецепта, по которой готовили.',
                'History is stored with the recipe version you cooked.',
              )}
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.fg,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 20,
    marginTop: 16,
  },
  dcard: {
    width: '47.5%',
    borderRadius: 20,
    backgroundColor: '#fff',
    padding: 12,
    ...shadow.hairline,
  },
  ph: {
    height: 120,
    borderRadius: 14,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  fav: {
    position: 'absolute',
    top: 18,
    right: 18,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dName: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  dMeta: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  empty: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg2,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rowT: { fontFamily: fonts.medium, fontSize: 15, color: colors.fg },
  note: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.fg3,
    marginTop: 10,
  },
});
