import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kitchen } from '../../../api/kitchen';
import { Plate, Produce } from '../../../components/Food';
import { Icon } from '../../../components/Icon';
import { LoadState } from '../../../components/LoadState';
import { Button, IconButton, Note, Tag } from '../../../components/ui';
import { conflictsWith, dishKey, produceKey, recipeRef } from '../../../data/dish';
import { useLoad } from '../../../hooks/useLoad';
import { useFavorites } from '../../../state/favorites';
import { useCook } from '../../../state/cook';
import { usePrefs } from '../../../state/prefs';
import { colors, fonts } from '../../../theme';
import { useT } from '../../../i18n';

function scale(q: number, serv: number, base: number) {
  const v = (q * serv) / base;
  return Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
}

export default function Recipe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { prefs } = usePrefs();
  const favs = useFavorites();
  const cook = useCook();
  const { t, lang } = useT();
  const { data: r, loading, error, reload } = useLoad(() => kitchen.recipe(recipeRef(id ?? 'plov')), [id, lang]);
  const [servOverride, setServ] = useState<number | null>(null);

  if (!r)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#fff',
          paddingTop: insets.top + 8,
          paddingHorizontal: 14,
        }}
      >
        <IconButton icon="back" label={t('common.back')} onPress={() => router.back()} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </View>
    );

  const k = dishKey(r.image);
  const serv = servOverride ?? r.servings;
  // Profile allergies are stored as 'allergy.<code>' keys; Kitchen sends {code, name}.
  const conflicts = conflictsWith(r.allergens, prefs.allergies);
  const fav = favs.has(r.id);

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <View style={styles.hero}>
          <View style={styles.heroCircle} />
          <View style={[styles.hb, { top: insets.top + 8 }]}>
            <IconButton icon="back" label={t('common.back')} onPress={() => router.back()} />
            <IconButton icon="heart" label={t('home.fav')} onPress={() => favs.toggle(r)} color={fav ? colors.red : colors.fg} />
          </View>
          <Plate dish={k} size={250} />
        </View>
        <View style={styles.body}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Tag icon="shield">{t('recipe.verified')}</Tag>
            <Tag tone="gray">{r.category.name}</Tag>
          </View>
          <Text style={styles.h1}>{r.name}</Text>
          {conflicts.length > 0 && (
            <Note tone="red" icon="shield" style={{ marginTop: 12 }}>
              {t('recipe.allergy', {
                list: conflicts.map((a) => a.name.toLowerCase()).join(', '),
              })}
            </Note>
          )}
          <View style={styles.meta}>
            {[
              [t('recipe.time'), `${r.minutes} ${t('common.min')}`],
              [t('recipe.level'), r.level_label],
              [t('recipe.kcal'), `~${r.kcal}`],
            ].map(([a, b]) => (
              <View key={a} style={styles.metaBox}>
                <Text style={styles.metaS}>{a}</Text>
                <Text style={styles.metaB}>{b}</Text>
              </View>
            ))}
          </View>
          <View style={styles.ingHead}>
            <View>
              <Text style={styles.h3}>{t('recipe.ingredients')}</Text>
              <Text style={styles.small}>{t('recipe.count', { n: r.ingredients.length })}</Text>
            </View>
            <View style={styles.stepper}>
              <Pressable accessibilityLabel={t('recipe.less')} onPress={() => setServ(Math.max(1, serv - 1))} style={styles.stBtn}>
                <Icon name="minus" size={18} color={colors.brand} />
              </Pressable>
              <Text style={styles.stVal}>{serv}</Text>
              <Pressable accessibilityLabel={t('recipe.more')} onPress={() => setServ(Math.min(12, serv + 1))} style={styles.stBtn}>
                <Icon name="plus" size={18} color={colors.brand} />
              </Pressable>
            </View>
          </View>
          <Text style={[styles.small, { textAlign: 'right', marginTop: 6 }]}>{t('recipe.servings', { n: serv })}</Text>
          {r.ingredients.map((x) => (
            <View key={x.position} style={styles.ing}>
              <View style={styles.dot}>
                <Produce name={produceKey(x.product?.icon)} size={24} />
              </View>
              <Text style={styles.ingN}>{x.name}</Text>
              {x.product?.pantry_staple && <Tag tone="gray">{t('recipe.staple')}</Tag>}
              <Text style={styles.q}>{x.quantity == null ? x.unit_label : `${scale(x.quantity, serv, r.servings)} ${x.unit_label}`}</Text>
            </View>
          ))}
          <Text style={[styles.h3, { marginTop: 22 }]}>{t('recipe.steps', { n: r.steps.length })}</Text>
          {r.steps.map((s) => (
            <View key={s.position} style={styles.stp}>
              <View style={styles.n}>
                <Text style={styles.nText}>{s.position}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stpB}>{s.title}</Text>
                <Text style={styles.stpP}>{s.body}</Text>
              </View>
            </View>
          ))}
          <Text style={[styles.small, { marginTop: 6 }]}>{t('recipe.kcalNote')}</Text>
        </View>
      </ScrollView>
      <View style={[styles.cta, { paddingBottom: insets.bottom + 12 }]}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button
            icon="history"
            variant="secondary"
            style={{ alignSelf: 'auto', width: 60 }}
            onPress={() => {
              cook.prepare(r, serv);
              router.push('/cook/start');
            }}
          />
          {conflicts.length ? (
            <Button title={t('recipe.why')} icon="shield" variant="danger" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/allergy', params: { id: r.slug } })} />
          ) : (
            <Button
              title={t('recipe.start')}
              icon="mic"
              style={{ flex: 1 }}
              onPress={() => {
                cook.prepare(r, serv);
                router.push('/cook/check');
              }}
            />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    height: 330,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  heroCircle: {
    position: 'absolute',
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: colors.lime100,
    top: -40,
  },
  hb: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 3,
  },
  body: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -28,
    paddingTop: 24,
    paddingHorizontal: 20,
  },
  h1: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    color: colors.fg,
    marginTop: 10,
  },
  h3: { fontFamily: fonts.display, fontSize: 18, color: colors.fg },
  small: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.fg3,
    lineHeight: 17,
  },
  meta: { flexDirection: 'row', gap: 8, marginTop: 16 },
  metaBox: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  metaS: { fontFamily: fonts.regular, fontSize: 11, color: colors.fg2 },
  metaB: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  ingHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bg,
    borderRadius: 14,
    padding: 4,
  },
  stBtn: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stVal: {
    minWidth: 36,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.fg,
  },
  ing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  dot: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ingN: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.fg,
    flexShrink: 1,
  },
  q: {
    marginLeft: 'auto',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.fg,
    textAlign: 'right',
  },
  stp: { flexDirection: 'row', gap: 14, paddingVertical: 12 },
  n: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nText: { fontFamily: fonts.bold, fontSize: 13, color: colors.brand },
  stpB: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.fg,
    marginBottom: 2,
  },
  stpP: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg2,
  },
  cta: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    gap: 6,
  },
});
