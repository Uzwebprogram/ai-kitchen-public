import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText } from '../../api/accounts';
import { commerce, fmtUzs, type BonusEntry } from '../../api/commerce';
import { Icon, type IconName } from '../../components/Icon';
import { MIc, Row, RowCard, useToast } from '../../components/kit';
import { LoadState } from '../../components/LoadState';
import { Button, Header, SectionTitle } from '../../components/ui';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { useCommerce } from '../../state/commerce';
import { colors, fonts } from '../../theme';

const ICON: Record<string, IconName> = {
  welcome: 'gift',
  referral: 'user',
  recipe_completed: 'check',
  premium_discount: 'crown',
  ai_credits: 'sparkle',
  expiry: 'clock',
  reversal: 'refresh',
  adjustment: 'shield',
};
const REDEEM = 100;

/** Rewards balance, referral code and history from Commerce (prototype: bonus). */
export default function Bonus() {
  const L = useL();
  const { t, lang } = useT();
  const toast = useToast();
  const { bonus, setBonus, reload } = useCommerce();
  const entries = useLoad(() => commerce.entries(), [lang]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const locale = lang === 'en' ? 'en-GB' : lang === 'ru' ? 'ru-RU' : 'uz-UZ';
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  const refreshAll = async () => {
    await reload();
    entries.reload();
  };

  const copy = async () => {
    if (!bonus) return;
    await Clipboard.setStringAsync(bonus.referral_code);
    toast(L('Kod nusxalandi', 'Код скопирован', 'Code copied'));
  };
  const apply = async () => {
    setBusy('ref');
    try {
      setBonus(await commerce.applyReferral(code.trim().toUpperCase()));
      setCode('');
      toast(L('Kod qabul qilindi', 'Код принят', 'Code accepted'));
      entries.reload();
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(null);
    }
  };
  const redeem = async (purpose: 'premium_discount' | 'ai_credits') => {
    setBusy(purpose);
    try {
      await commerce.redeem(REDEEM, purpose);
      toast(L(`${REDEEM} ball almashtirildi`, `Списано ${REDEEM} баллов`, `${REDEEM} points redeemed`));
      await refreshAll();
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(null);
    }
  };
  const tone = (x: BonusEntry) =>
    x.kind === 'redemption' ? { bg: colors.warnBg, fg: colors.warn } : x.kind === 'expiry' || x.kind === 'reversal' ? { bg: '#EEF1EE', fg: colors.fg3 } : undefined;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={L('Bonuslar', 'Бонусы', 'Rewards')} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={{ paddingHorizontal: 20 }}>
          <View style={styles.bal}>
            <View style={styles.balGlow} />
            <Text style={styles.balS}>{L('Bonus balans', 'Бонусный баланс', 'Reward balance')}</Text>
            <Text style={styles.balV}>
              {bonus ? fmtUzs(bonus.balance) : '—'} <Text style={{ fontSize: 18 }}>{L('ball', 'баллов', 'points')}</Text>
            </Text>
            <Text style={styles.balS}>
              {L('AI kreditlari va Premium chegirmasiga almashtiring', 'Обменивайте на AI-кредиты и скидку на Premium', 'Exchange for AI credits and a Premium discount')}
            </Text>
          </View>
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <MIc icon="share" bg={colors.limeStrong} fg="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={styles.b}>{L('Doʻstingizni taklif qiling', 'Пригласите друга', 'Invite a friend')}</Text>
                <Text style={styles.s}>
                  {L(
                    'U birinchi taomini tugatganda ikkalangizga 500 ball',
                    'Когда он приготовит первое блюдо, вы оба получите по 500 баллов',
                    'When they finish their first dish, you both get 500 points',
                  )}
                </Text>
              </View>
            </View>
            <View style={styles.ref}>
              <Text style={styles.refText}>{bonus?.referral_code ?? '—'}</Text>
              <Pressable style={styles.copy} onPress={copy} accessibilityLabel={L('Nusxalash', 'Копировать', 'Copy')}>
                <Icon name="copy" size={18} color={colors.fg} />
              </Pressable>
            </View>
            {bonus && !bonus.referral_applied && (
              <View style={styles.apply}>
                <TextInput
                  value={code}
                  onChangeText={setCode}
                  placeholder={L('Doʻstingiz kodi', 'Код друга', 'Friend’s code')}
                  placeholderTextColor={colors.fg3}
                  autoCapitalize="characters"
                  maxLength={12}
                  autoCorrect={false}
                  style={styles.input}
                />
                <Button small title={L('Qoʻllash', 'Применить', 'Apply')} disabled={!code.trim() || !!busy} loading={busy === 'ref'} onPress={apply} />
              </View>
            )}
          </View>
          <View style={styles.card}>
            <Text style={styles.b}>{L(`${REDEEM} ballni almashtirish`, `Обменять ${REDEEM} баллов`, `Redeem ${REDEEM} points`)}</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Button
                small
                variant="secondary"
                icon="crown"
                style={{ flex: 1 }}
                title="Premium"
                disabled={!!busy}
                loading={busy === 'premium_discount'}
                onPress={() => redeem('premium_discount')}
              />
              <Button
                small
                variant="secondary"
                icon="sparkle"
                style={{ flex: 1 }}
                title={L('AI kredit', 'AI-кредиты', 'AI credits')}
                disabled={!!busy}
                loading={busy === 'ai_credits'}
                onPress={() => redeem('ai_credits')}
              />
            </View>
          </View>
        </View>
        <SectionTitle title={L('Tarix', 'История', 'History')} />
        <View style={{ paddingHorizontal: 20 }}>
          {entries.data?.items.length ? (
            <RowCard>
              {entries.data.items.map((x) => (
                <Row
                  key={x.id}
                  icon={ICON[x.code] ?? ICON[x.kind] ?? 'gift'}
                  iconTone={tone(x)}
                  title={x.title}
                  sub={date(x.created_at)}
                  right={<Text style={[styles.v, { color: x.amount > 0 ? colors.limeDark : colors.fg2 }]}>{x.amount > 0 ? `+${fmtUzs(x.amount)}` : `−${fmtUzs(-x.amount)}`}</Text>}
                />
              ))}
            </RowCard>
          ) : (
            <LoadState loading={entries.loading} error={entries.error} onRetry={entries.reload} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bal: {
    backgroundColor: colors.brand,
    borderRadius: 24,
    padding: 20,
    overflow: 'hidden',
  },
  balGlow: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    right: -60,
    bottom: -90,
    backgroundColor: 'rgba(125,194,67,0.18)',
  },
  balS: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: 'rgba(255,255,255,0.75)',
  },
  balV: {
    fontFamily: fonts.display,
    fontSize: 40,
    color: '#fff',
    marginTop: 6,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 16,
    marginTop: 14,
  },
  b: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  s: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.fg2,
    marginTop: 2,
  },
  ref: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: colors.bg,
    borderRadius: 14,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 6,
  },
  refText: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: 15,
    letterSpacing: 1.2,
    color: colors.fg,
  },
  copy: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  v: { fontFamily: fonts.semibold, fontSize: 15 },
  apply: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingHorizontal: 12,
    fontFamily: fonts.semibold,
    fontSize: 15,
    letterSpacing: 1,
    color: colors.fg,
  },
});
