import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { CtaWrap, useToast } from '../../components/kit';
import { Button, IconButton, Radio } from '../../components/ui';
import { useLightStatusBar } from '../../components/useStatusBar';
import { useState } from 'react';
import { errorText } from '../../api/accounts';
import { commerce, fmtUzs } from '../../api/commerce';
import { LoadState } from '../../components/LoadState';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { useCommerce } from '../../state/commerce';
import { colors, fonts } from '../../theme';

/** Premium offer (prototype: premium). Plans, prices and limits come from Commerce. */
export default function Premium() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const toast = useToast();
  const { t, lang } = useT();
  const { sub, setSub } = useCommerce();
  const plans = useLoad(() => commerce.plans(), [lang]);
  const [plan, setPlan] = useState('premium_year');
  const [busy, setBusy] = useState(false);
  useLightStatusBar();

  const lim = (l: { limit: number | null }) => (l.limit == null ? L('Cheksiz', 'Без лимита', 'Unlimited') : `${l.limit} / ${L('oy', 'мес', 'mo')}`);
  const yes = (v: boolean) => (v ? '✓' : '—');
  const e = plans.data?.entitlements;
  const rows: [string, string, string][] = e
    ? [
        [L('AI live sessiya', 'AI live-сессии', 'AI live sessions'), lim(e.free.ai_live_sessions), lim(e.premium.ai_live_sessions)],
        [L('Skanerlash', 'Сканирование', 'Scanning'), lim(e.free.scans), lim(e.premium.scans)],
        [L('Oʻrtadan boshlash', 'Старт с середины', 'Start mid-way'), yes(e.free.resume_cooking), yes(e.premium.resume_cooking)],
        [L('Reklamasiz', 'Без рекламы', 'No ads'), yes(e.free.ad_free), yes(e.premium.ad_free)],
        [L('Haftalik menyu*', 'Меню на неделю*', 'Weekly menu*'), '—', '✓'],
      ]
    : [];
  // Yearly first, as in the prototype.
  const items = [...(plans.data?.items ?? [])].sort((x, y) => (x.period === 'year' ? -1 : 0) - (y.period === 'year' ? -1 : 0));
  const monthly = items.find((p) => p.period === 'month');
  const chosen = items.find((p) => p.code === plan);
  const isPremium = sub?.tier === 'premium';

  const restore = async () => {
    try {
      const s = await commerce.restore();
      setSub(s);
      toast(
        s.tier === 'premium'
          ? L('Obuna tiklandi', 'Подписка восстановлена', 'Subscription restored')
          : L('Faol xarid topilmadi', 'Активных покупок нет', 'No active purchase found'),
      );
    } catch (err) {
      toast(errorText(err, t), 'error');
    }
  };
  const buy = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      const p = await commerce.purchase(chosen.code);
      router.push({ pathname: '/pay', params: { id: p.id } });
    } catch (err) {
      toast(errorText(err, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  const cta = isPremium
    ? L('Premium faol', 'Premium активен', 'Premium is active')
    : chosen?.trial_days
      ? L(`${chosen.trial_days} kun bepul sinab koʻrish`, `Попробовать ${chosen.trial_days} дней бесплатно`, `Try ${chosen.trial_days} days free`)
      : L('Obuna boʻlish', 'Оформить подписку', 'Subscribe');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
        <View style={[styles.hero, { paddingTop: insets.top + 6 }]}>
          <View style={styles.heroRing} />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <IconButton icon="back" label={L('Orqaga', 'Назад', 'Back')} surface="glass" onPress={() => router.back()} />
            <Pressable onPress={restore}>
              <Text style={styles.restore}>{L('Xaridni tiklash', 'Восстановить покупку', 'Restore purchase')}</Text>
            </Pressable>
          </View>
          <View style={styles.crown}>
            <Icon name="crown" size={30} color="#fff" />
          </View>
          <Text style={styles.h1}>AI Kitchen Premium</Text>
          <Text style={styles.heroP}>{L('Cheklovlarsiz pishiring. 7 kun bepul.', 'Готовьте без ограничений. 7 дней бесплатно.', 'Cook without limits. 7 days free.')}</Text>
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
          <View style={styles.card}>
            <View style={styles.cmpRow}>
              <View style={{ flex: 1 }} />
              <Text style={styles.cmpH}>Free</Text>
              <Text style={[styles.cmpH, { width: 80, color: colors.brand }]}>Premium</Text>
            </View>
            {rows.map(([a, b, c]) => (
              <View key={a} style={styles.cmpRow}>
                <Text style={styles.cmpA}>{a}</Text>
                <Text style={[styles.cmpC, { color: colors.fg2 }]}>{b}</Text>
                <Text style={[styles.cmpC, { width: 80, color: colors.brand }]}>{c}</Text>
              </View>
            ))}
            <Text style={styles.foot}>{L('* MVP dan keyingi bosqichda', '* На этапе после MVP', '* After the MVP')}</Text>
          </View>
        </View>
        <View style={{ paddingHorizontal: 20, gap: 12, marginTop: 16 }}>
          {!plans.data && <LoadState loading={plans.loading} error={plans.error} onRetry={plans.reload} />}
          {items.map((p) => {
            const yearly = p.period === 'year';
            const save = yearly && monthly ? Math.round((1 - p.price_uzs / (monthly.price_uzs * 12)) * 100) : 0;
            const sub2 = yearly
              ? L(
                  `12 oy${p.trial_days ? ` · ${p.trial_days} kun bepul` : ''}`,
                  `12 мес${p.trial_days ? ` · ${p.trial_days} дней бесплатно` : ''}`,
                  `12 months${p.trial_days ? ` · ${p.trial_days} days free` : ''}`,
                )
              : L('Har oy yangilanadi', 'Продлевается каждый месяц', 'Renews monthly');
            const unit = yearly ? L('soʻm/yil', 'сум/год', 'UZS/yr') : L('soʻm/oy', 'сум/мес', 'UZS/mo');
            const on = plan === p.code;
            return (
              <Pressable key={p.code} style={[styles.plan, on && styles.planOn]} onPress={() => setPlan(p.code)} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                {save > 0 ? (
                  <View style={styles.save}>
                    <Text style={styles.saveText}>−{save}%</Text>
                  </View>
                ) : null}
                <Radio on={on} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.planB}>{p.name.split('·').pop()?.trim()}</Text>
                  <Text style={styles.planS}>{sub2}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.price}>{fmtUzs(p.price_uzs)}</Text>
                  <Text style={styles.planS}>{unit}</Text>
                </View>
              </Pressable>
            );
          })}
          <Text style={styles.foot}>
            {L(
              'Sinov muddati tugagach, tanlangan tarif boʻyicha avtomatik yangilanadi. Istalgan vaqtda App Store / Google Play sozlamalarida bekor qilishingiz mumkin. Narxlar namuna sifatida koʻrsatilgan — tasdiqlanishi kerak.',
              'После пробного периода подписка продлится по выбранному тарифу. Отменить можно в любой момент в настройках App Store / Google Play. Цены указаны для примера и требуют утверждения.',
              'After the trial the chosen plan renews automatically. Cancel any time in App Store / Google Play settings. Prices are placeholders pending approval.',
            )}
          </Text>
        </View>
      </ScrollView>
      <CtaWrap>
        <Button title={cta} loading={busy} disabled={isPremium || !chosen || busy} onPress={buy} />
      </CtaWrap>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.brand,
    paddingHorizontal: 20,
    paddingBottom: 34,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    overflow: 'hidden',
  },
  heroRing: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    right: -90,
    top: -80,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(125,194,67,0.5)',
  },
  restore: { fontFamily: fonts.semibold, fontSize: 14, color: colors.lime },
  crown: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: colors.limeStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  h1: { fontFamily: fonts.display, fontSize: 28, color: '#fff', marginTop: 14 },
  heroP: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: 'rgba(255,255,255,0.75)',
    marginTop: 6,
  },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 16 },
  cmpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  cmpH: {
    width: 70,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.fg2,
  },
  cmpA: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: colors.fg },
  cmpC: {
    width: 70,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  foot: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
    color: colors.fg3,
    marginTop: 8,
  },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  planOn: { borderWidth: 2, borderColor: colors.brand },
  planB: { fontFamily: fonts.semibold, fontSize: 16, color: colors.fg },
  planS: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.fg2,
    marginTop: 2,
  },
  price: { fontFamily: fonts.displayBold, fontSize: 17, color: colors.fg },
  save: {
    position: 'absolute',
    top: -10,
    right: 16,
    backgroundColor: colors.limeStrong,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  saveText: { fontFamily: fonts.bold, fontSize: 11, color: '#fff' },
});
