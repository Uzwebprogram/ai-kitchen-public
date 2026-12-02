import { useCallback, useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../auth/AuthContext';
import { Fryer, Plate, type DishKey } from '../../../components/Food';
import { DiaryStrip } from '../../../components/DiaryStrip';
import { Icon } from '../../../components/Icon';
import { IconButton, SectionTitle, Tag } from '../../../components/ui';
import { kitchen } from '../../../api/kitchen';
import { allergenCodes, dishKey } from '../../../data/dish';
import { DISHES } from '../../../data/prototype.generated';
import { useLoad } from '../../../hooks/useLoad';
import { useFavorites } from '../../../state/favorites';
import { useCommerce } from '../../../state/commerce';
import { useContent } from '../../../state/content';
import { useCook } from '../../../state/cook';
import { usePrefs } from '../../../state/prefs';
import { operations } from '../../../api/operations';
import { colors, fonts, shadow } from '../../../theme';
import { useL, useT } from '../../../i18n';
import type { StringKey } from '../../../i18n/strings';

function greeting(): StringKey {
  const h = new Date().getHours();
  if (h < 5) return 'home.night';
  if (h < 11) return 'home.morning';
  if (h < 18) return 'home.day';
  return 'home.evening';
}

export default function Home() {
  const router = useRouter();
  const { t, td, lang } = useT();
  const L = useL();
  const insets = useSafeAreaInsets();
  const { needsOnboarding } = useAuth();
  const favs = useFavorites();
  const { sub } = useCommerce();
  // Banner texts and the fryer card switch come from Operations (home content, app_config flags).
  const { home, flag } = useContent();
  // Unfinished Kitchen cooking session, if any, for the "continue" card.
  const cook = useCook();
  const latest = cook.latest;
  const latestIdx = latest
    ? Math.max(
        0,
        latest.steps.findIndex((s) => s.position === latest.current_step),
      )
    : 0;
  useFocusEffect(useCallback(() => cook.refreshLatest(), [cook.refreshLatest]));
  const premiumBanner = home?.banners.find((b) => b.action === 'premium');
  const deviceBanner = home?.banners.find((b) => b.action === 'device');
  const { prefs, name } = usePrefs();
  // Bell badge: unread inbox messages, refreshed whenever Home is focused.
  const inbox = useLoad(() => operations.inbox(), []);
  const unread = inbox.data?.unread_count ?? 0;
  useFocusEffect(useCallback(() => inbox.reload(), [inbox.reload]));
  // Food diary: what was cooked on each of the last 14 days (completed sessions), refreshed on focus.
  const diary = useLoad(() => kitchen.diary(), [lang]);
  useFocusEffect(useCallback(() => diary.reload(), [diary.reload]));
  const exclude = allergenCodes(prefs.allergies).join(',');
  const rec = useLoad(() => kitchen.recipes({ limit: 8, exclude_allergens: exclude || undefined }), [lang, exclude]);

  useEffect(() => {
    if (needsOnboarding) router.push('/onboarding/lang');
  }, [needsOnboarding, router]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 120 }}>
      {/* Top row: avatar and name on the left, rewards and notifications on the right */}
      <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
        <Pressable style={styles.me} onPress={() => router.navigate('/profile')} accessibilityRole="button">
          <View style={styles.av}>
            <Icon name="user" size={20} color="#fff" />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.hello}>{t(greeting())}</Text>
            <Text style={styles.meName} numberOfLines={1}>
              {/* No profile name yet: same fallback as the Profile tab */}
              {name ?? t('profile.account')}
            </Text>
          </View>
        </Pressable>
        <View style={{ flex: 1 }} />
        <IconButton icon="gift" label={t('home.bonus')} onPress={() => router.push('/bonus')} />
        <IconButton icon="bell" label={t('home.notifications')} onPress={() => router.push('/inbox')}>
          {unread > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          )}
        </IconButton>
      </View>

      {diary.data && (
        <View style={{ marginTop: 6, marginBottom: 8 }}>
          <DiaryStrip days={diary.data.days} onOpen={(date) => router.push({ pathname: '/day/[date]', params: { date } })} />
        </View>
      )}

      <View style={{ paddingHorizontal: 20, marginTop: 6, gap: 14 }}>
        {latest && (
          <Pressable
            style={styles.resume}
            onPress={() => {
              void cook.resume(latest);
              router.push('/cook/live');
            }}
          >
            <Plate dish={dishKey(latest.recipe.image)} size={56} />
            <View style={{ flex: 1 }}>
              <Text style={styles.resumeT}>{latest.recipe.name}</Text>
              <Text style={styles.resumeS}>
                {L(
                  `Davom ettirish · ${latestIdx + 1}/${latest.steps.length}-qadam`,
                  `Продолжить · шаг ${latestIdx + 1}/${latest.steps.length}`,
                  `Resume · step ${latestIdx + 1}/${latest.steps.length}`,
                )}
              </Text>
              <View style={styles.pbar}>
                <View
                  style={[
                    styles.pbarIn,
                    {
                      width: `${(latest.completed_steps.length / Math.max(1, latest.steps.length)) * 100}%`,
                    },
                  ]}
                />
              </View>
            </View>
            <View style={styles.play}>
              <Icon name="play" size={18} filled color="#fff" />
            </View>
          </Pressable>
        )}
      </View>

      <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
        <Pressable style={styles.special} onPress={() => router.push('/special')} testID="home-special">
          <View style={styles.disc} />
          <Plate dish="plov" size={150} style={{ position: 'absolute', right: -30, top: 30 }} />
          <Plate dish="salad" size={64} style={{ position: 'absolute', right: 96, top: -22 }} />
          <Plate dish="manti" size={66} style={{ position: 'absolute', right: 104, bottom: -18 }} />
          <Tag icon="sparkle" style={{ backgroundColor: 'rgba(125,194,67,0.2)' }}>
            <Text style={{ color: colors.lime }}>{t('home.special')}</Text>
          </Tag>
          <Text style={styles.spH}>{td(DISHES.plov.n).replace(' ', '\n')}</Text>
          <Text style={styles.spP}>{t('home.specialMore')}</Text>
          <View style={styles.go}>
            <Text style={styles.goText}>{t('home.view')}</Text>
            <Icon name="chev" size={16} color="#fff" />
          </View>
        </Pressable>
      </View>

      <View style={styles.tiles}>
        <Pressable style={[styles.tile, { backgroundColor: colors.limeStrong }]} onPress={() => router.push('/scan')}>
          <View style={[styles.mIc, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
            <Icon name="camera" color="#fff" />
          </View>
          <Text style={[styles.tileB, { color: '#fff' }]}>{t('home.scan')}</Text>
          <Text style={[styles.tileS, { color: 'rgba(255,255,255,0.85)' }]}>{t('home.scanSub')}</Text>
        </Pressable>
        <Pressable style={styles.tile} onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: 'plov' } })}>
          <View style={styles.mIc}>
            <Icon name="mic" color={colors.brand} />
          </View>
          <Text style={styles.tileB}>{t('home.ai')}</Text>
          <Text style={styles.tileS}>{t('home.aiSub')}</Text>
        </Pressable>
      </View>

      {sub?.tier !== 'premium' && (
        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <Pressable style={styles.promo} onPress={() => router.push('/premium')}>
            <View style={[styles.mIc, { backgroundColor: colors.limeStrong }]}>
              <Icon name="crown" color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.promoB}>{premiumBanner?.title ?? t('home.premium')}</Text>
              <Text style={styles.tileS}>{premiumBanner?.subtitle ?? t('home.premiumSub')}</Text>
            </View>
            <Icon name="chev" size={18} color={colors.fg3} />
          </Pressable>
        </View>
      )}

      <SectionTitle title={t('home.forYou')} action={t('home.all')} onAction={() => router.navigate('/catalog')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
        {(rec.data?.items ?? []).map((r) => {
          const fav = favs.has(r.id);
          return (
            <Pressable
              key={r.id}
              style={styles.dcard}
              onPress={() =>
                router.push({
                  pathname: '/recipe/[id]',
                  params: { id: r.slug },
                })
              }
            >
              <View style={styles.ph}>
                <Plate dish={dishKey(r.image)} size={100} />
              </View>
              <Pressable style={styles.fav} onPress={() => favs.toggle(r)} accessibilityLabel={t('home.fav')} hitSlop={6}>
                <Icon name="heart" size={16} filled={fav} color={fav ? colors.red : colors.fg2} />
              </Pressable>
              <Text style={styles.dName} numberOfLines={2}>
                {r.name}
              </Text>
              <View style={styles.dMeta}>
                <Icon name="clock" size={14} color={colors.fg2} />
                <Text style={styles.dMetaText}>
                  {r.minutes} {t('common.min')} · {r.level_label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {flag('fryer_card') && (
        <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
          <Pressable style={styles.device} onPress={() => router.push('/device')}>
            <View style={{ flex: 1 }}>
              <Tag style={{ backgroundColor: 'rgba(125,194,67,0.2)' }}>
                <Text style={{ color: colors.lime }}>{t('home.soon')}</Text>
              </Tag>
              <Text style={styles.devB}>{deviceBanner?.title ?? t('home.fryer')}</Text>
              <Text style={styles.devS}>{deviceBanner?.subtitle ?? t('home.fryerSub')}</Text>
            </View>
            <View style={{ marginVertical: -20, marginRight: -20 }}>
              <Fryer width={110} />
            </View>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 4,
  },
  me: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  av: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.limeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hello: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  meName: { fontFamily: fonts.semibold, fontSize: 16, color: colors.fg },
  special: {
    height: 200,
    borderRadius: 24,
    backgroundColor: colors.brand,
    overflow: 'hidden',
    padding: 20,
  },
  disc: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    right: -150,
    top: -50,
    backgroundColor: '#1F5540',
  },
  spH: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 25,
    color: '#fff',
    marginTop: 10,
  },
  spP: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: 'rgba(255,255,255,0.75)',
    marginTop: 6,
  },
  go: {
    position: 'absolute',
    left: 20,
    bottom: 20,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.limeStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  goText: { fontFamily: fonts.semibold, fontSize: 14, color: '#fff' },
  tiles: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    marginTop: 12,
  },
  tile: {
    flex: 1,
    borderRadius: 20,
    padding: 16,
    backgroundColor: '#fff',
    gap: 10,
    minHeight: 132,
    ...shadow.hairline,
  },
  mIc: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileB: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 19,
    color: colors.fg,
    marginTop: 'auto',
  },
  tileS: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.fg2,
  },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.limeStrong,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 10, color: '#fff' },
  resume: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    backgroundColor: '#fff',
    ...shadow.card,
  },
  resumeT: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  resumeS: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.fg2,
    marginTop: 2,
  },
  pbar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.line,
    marginTop: 8,
    overflow: 'hidden',
  },
  pbarIn: { height: '100%', backgroundColor: colors.lime, borderRadius: 3 },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    backgroundColor: colors.lime50,
    borderWidth: 1.5,
    borderColor: colors.lime100,
  },
  promoB: { fontFamily: fonts.semibold, fontSize: 15, color: colors.brandDark },
  dcard: {
    width: 156,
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
    ...shadow.hairline,
  },
  dName: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 18,
    color: colors.fg,
  },
  dMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  dMetaText: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  device: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 22,
    backgroundColor: colors.brandDark,
    overflow: 'hidden',
  },
  devB: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: '#fff',
    marginTop: 8,
  },
  devS: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(255,255,255,0.75)',
    marginTop: 4,
  },
});
