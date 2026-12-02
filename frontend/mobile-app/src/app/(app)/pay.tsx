import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText } from '../../api/accounts';
import { commerce, fmtUzs, type Purchase } from '../../api/commerce';
import { Icon } from '../../components/Icon';
import { CtaWrap, useToast } from '../../components/kit';
import { LoadState } from '../../components/LoadState';
import { Button, Header } from '../../components/ui';
import { useL, useT } from '../../i18n';
import { useCommerce } from '../../state/commerce';
import { colors, fonts } from '../../theme';

const POLL_MS = 2500;

/** Purchase status (prototype: pay): polls Commerce until the store answers. */
export default function Pay() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const L = useL();
  const { t, lang } = useT();
  const toast = useToast();
  const { reload, sub } = useCommerce();
  const [p, setP] = useState<Purchase>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const next = await commerce.getPurchase(id);
        if (stop) return;
        setP(next);
        setError(undefined);
        if (next.status === 'pending') timer = setTimeout(tick, POLL_MS);
        else if (next.status === 'succeeded') void reload();
      } catch (e) {
        if (!stop) setError(e);
      }
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id, reload]);

  // Local fake store only: stands in for the Apple/Google callback.
  const confirm = async (result: 'succeeded' | 'failed') => {
    setBusy(true);
    try {
      const next = await commerce.testConfirm(id, result);
      setP(next);
      if (next.status === 'succeeded') await reload();
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!p)
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
        <Header />
        <LoadState loading={!error} error={error} />
      </SafeAreaView>
    );

  const st = p.status === 'succeeded' ? 'ok' : p.status === 'failed' ? 'fail' : 'wait';
  const end = sub?.subscription?.trial_end ?? sub?.subscription?.current_period_end;
  const endText = end ? new Date(end).toLocaleDateString(lang === 'en' ? 'en-GB' : lang === 'ru' ? 'ru-RU' : 'uz-UZ', { day: 'numeric', month: 'long' }) : '';
  const okText =
    sub?.subscription?.status === 'trialing'
      ? L(
          `Sinov davri ${endText}gacha. Shundan soʻng tanlangan tarif boshlanadi.`,
          `Пробный период до ${endText}, затем начнётся выбранный тариф.`,
          `Trial until ${endText}, then the chosen plan starts.`,
        )
      : L(`Obuna ${endText}gacha faol.`, `Подписка активна до ${endText}.`, `Subscription active until ${endText}.`);
  const M = {
    wait: {
      bg: colors.lime50,
      fg: colors.brand,
      icon: null,
      title: L('Toʻlov tasdiqlanmoqda', 'Платёж подтверждается', 'Confirming payment'),
      text: L(
        'Doʻkondan javob kutilmoqda. Ilovani yopsangiz ham status saqlanadi.',
        'Ждём ответа магазина. Статус сохранится, даже если закрыть приложение.',
        'Waiting for the store. The status is kept even if you close the app.',
      ),
      status: L('Kutilmoqda', 'Ожидается', 'Pending'),
      sc: colors.warn,
    },
    ok: {
      bg: colors.limeStrong,
      fg: '#fff',
      icon: 'check' as const,
      title: L('Premium faollashdi!', 'Premium активирован!', 'Premium is active!'),
      text: okText,
      status: L('Faol', 'Активен', 'Active'),
      sc: colors.limeDark,
    },
    fail: {
      bg: colors.redBg,
      fg: colors.red,
      icon: 'close' as const,
      title: L('Toʻlov amalga oshmadi', 'Платёж не прошёл', 'Payment failed'),
      text: L(
        'Kartadan pul yechilmadi. Boshqa toʻlov usulini tanlang yoki keyinroq urinib koʻring.',
        'Деньги не списаны. Выберите другой способ оплаты или попробуйте позже.',
        'You were not charged. Choose another payment method or try again later.',
      ),
      status: L('Rad etildi', 'Отклонён', 'Declined'),
      sc: colors.red,
    },
  }[st];
  const per = p.plan_code.endsWith('year') ? L('yil', 'год', 'year') : L('oy', 'мес', 'month');
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header />
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}>
        <View style={[styles.res, { backgroundColor: M.bg }]}>
          {M.icon ? <Icon name={M.icon} size={44} strokeWidth={2.4} color={M.fg} /> : <ActivityIndicator size="large" color={colors.brand} />}
        </View>
        <Text style={styles.h1}>{M.title}</Text>
        <Text style={styles.sub}>{M.text}</Text>
        <View style={styles.kvCard}>
          {[
            [L('Tarif', 'Тариф', 'Plan'), p.plan_name, colors.fg],
            [L('Narx', 'Цена', 'Price'), `${fmtUzs(p.price_uzs)} ${L('soʻm', 'сум', 'UZS')} / ${per}`, colors.fg],
            [L('Holat', 'Статус', 'Status'), M.status, M.sc],
          ].map(([k, v, c], i) => (
            <View key={k} style={[styles.kv, i > 0 && { borderTopWidth: 1, borderTopColor: colors.line }]}>
              <Text style={styles.k}>{k}</Text>
              <Text style={[styles.v, { color: c }]}>{v}</Text>
            </View>
          ))}
        </View>
      </View>
      <CtaWrap bg="#fff">
        {st === 'wait' && p.provider === 'test' && (
          <>
            <Text style={styles.dev}>{L('Test doʻkon: natijani tanlang', 'Тестовый магазин: выберите результат', 'Test store: pick the result')}</Text>
            <Button title={L('Toʻlovni tasdiqlash', 'Подтвердить оплату', 'Confirm payment')} loading={busy} onPress={() => confirm('succeeded')} />
            <Button variant="secondary" title={L('Rad etish', 'Отклонить', 'Decline')} disabled={busy} onPress={() => confirm('failed')} />
          </>
        )}
        {st === 'ok' && <Button title={L('Pishirishni boshlash', 'Начать готовить', 'Start cooking')} onPress={() => router.dismissTo('/')} />}
        {st === 'fail' && (
          <>
            <Button title={L('Qayta urinish', 'Попробовать снова', 'Try again')} onPress={() => router.back()} />
            <Button variant="secondary" title={L('Yordamga yozish', 'Написать в поддержку', 'Contact support')} />
          </>
        )}
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  res: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  h1: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    color: colors.fg,
    textAlign: 'center',
    marginTop: 24,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.fg2,
    textAlign: 'center',
    marginTop: 8,
  },
  kvCard: {
    marginTop: 24,
    backgroundColor: colors.bg,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  kv: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  k: { fontFamily: fonts.regular, fontSize: 14, color: colors.fg2 },
  v: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    flexShrink: 1,
    textAlign: 'right',
  },
  dev: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.fg3,
    textAlign: 'center',
  },
});
