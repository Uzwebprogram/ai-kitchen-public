import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { maskPhone, useAuth } from '../../../auth/AuthContext';
import { Icon } from '../../../components/Icon';
import { Row, RowCard } from '../../../components/kit';
import { Button } from '../../../components/ui';
import { LANG_NAMES, useL, useT } from '../../../i18n';
import type { StringKey } from '../../../i18n/strings';
import { useDemo } from '../../../state/demo';
import { useCommerce } from '../../../state/commerce';
import { fmtUzs } from '../../../api/commerce';
import { usePrefs } from '../../../state/prefs';
import { colors, fonts } from '../../../theme';

export default function Profile() {
  const router = useRouter();
  const { phone, signOut } = useAuth();
  const { prefs, name } = usePrefs();
  const { linked } = useDemo();
  const { sub, bonus } = useCommerce();
  const premium = sub?.tier === 'premium';
  const freeAi = sub?.entitlements.ai_live_sessions.limit;
  const [busy, setBusy] = useState(false);
  const { lang, t } = useT();
  const L = useL();

  const logout = () =>
    Alert.alert(t('profile.logout'), t('profile.logoutQ'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('profile.logout'),
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          await signOut();
        },
      },
    ]);

  const taste =
    [...prefs.allergies, ...prefs.goals]
      .slice(0, 2)
      .map((k) => t(k as StringKey))
      .join(' · ') || t('profile.notSet');
  const methods = [linked.phone && L('Telefon', 'Телефон', 'Phone'), linked.telegram && 'Telegram', linked.google && 'Google', linked.apple && 'Apple'].filter(Boolean).join(', ');

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <Text style={styles.title}>{t('profile.title')}</Text>
        <View style={styles.prof}>
          <View style={styles.av}>
            <Icon name="user" size={28} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => router.push('/name')} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.name}>{name ?? t('profile.account')}</Text>
              <Icon name="edit" size={16} color={colors.fg3} />
            </Pressable>
            <Text style={styles.phone}>{maskPhone(phone)}</Text>
          </View>
        </View>
        <View style={styles.cards}>
          <Pressable style={[styles.mini, { backgroundColor: colors.brand }]} onPress={() => router.push('/premium')}>
            <Icon name="crown" color={colors.lime} />
            <Text style={[styles.miniB, { color: '#fff' }]}>{premium ? 'Premium' : 'Free'}</Text>
            <Text style={[styles.miniS, { color: 'rgba(255,255,255,0.7)' }]}>
              {premium
                ? `${sub?.subscription?.plan_name.split('·').pop()?.trim()} · ${sub?.subscription?.status === 'trialing' ? L('sinov', 'пробный', 'trial') : L('faol', 'активен', 'active')}`
                : L(`${freeAi ?? 5} AI sessiya / oy`, `${freeAi ?? 5} AI-сессий / мес`, `${freeAi ?? 5} AI sessions / mo`)}
            </Text>
          </Pressable>
          <Pressable style={[styles.mini, { backgroundColor: colors.limeStrong }]} onPress={() => router.push('/bonus')}>
            <Icon name="gift" color="#fff" />
            <Text style={[styles.miniB, { color: '#fff' }]}>{bonus ? `${fmtUzs(bonus.balance)} ${L('ball', 'баллов', 'points')}` : '—'}</Text>
            <Text style={[styles.miniS, { color: 'rgba(255,255,255,0.85)' }]}>{t('profile.bonusSub')}</Text>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
          <RowCard>
            <Row icon="globe" title={t('profile.language')} sub={LANG_NAMES[lang]} chevron onPress={() => router.push('/onboarding/lang')} />
            <Row icon="leaf" title={t('profile.tastes')} sub={taste} chevron onPress={() => router.push('/onboarding/prefs')} />
            <Row icon="link" title={t('profile.methods')} sub={methods} chevron onPress={() => router.push('/linked')} />
            <Row icon="bell" title={t('profile.notifications')} chevron onPress={() => router.push('/inbox')} />
          </RowCard>
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <RowCard>
            <Row icon="fryer" title={t('profile.fryer')} sub={t('profile.waitlist')} chevron onPress={() => router.push('/device')} />
            <Row icon="help" title={t('profile.help')} chevron onPress={() => router.push('/support')} />
            <Row icon="logout" title={busy ? t('profile.loggingOut') : t('profile.logout')} chevron onPress={busy ? undefined : logout} />
          </RowCard>
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 12 }}>
          <Button icon="trash" variant="danger" title={L('Akkauntni oʻchirish', 'Удалить аккаунт', 'Delete account')} />
        </View>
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
  prof: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
  },
  av: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.limeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontFamily: fonts.display, fontSize: 18, color: colors.fg },
  phone: { fontFamily: fonts.regular, fontSize: 14, color: colors.fg2 },
  cards: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    marginTop: 18,
  },
  mini: { flex: 1, borderRadius: 20, padding: 14 },
  miniB: { fontFamily: fonts.semibold, fontSize: 15, marginTop: 10 },
  miniS: { fontFamily: fonts.regular, fontSize: 12 },
});
