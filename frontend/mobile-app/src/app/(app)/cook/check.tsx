import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { errorText } from '../../../api/accounts';
import { useToast } from '../../../components/kit';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Produce } from '../../../components/Food';
import { LoadState } from '../../../components/LoadState';
import { produceKey } from '../../../data/dish';
import { useCook } from '../../../state/cook';
import { Check, CtaWrap, StatePill } from '../../../components/kit';
import { Button, H1, Header, IconButton } from '../../../components/ui';
import { useL, useT } from '../../../i18n';
import { colors, fonts } from '../../../theme';

/** Ingredient check before cooking (prototype: check). */
export default function CheckIngredients() {
  const router = useRouter();
  const L = useL();
  const { recipe, checked, toggle, qty, begin, session } = useCook();
  const toast = useToast();
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    // Already in a session (e.g. back from live): just return to it.
    if (session && (session.status === 'active' || session.status === 'paused')) return router.push('/cook/live');
    setBusy(true);
    try {
      if (await begin()) router.push('/cook/live');
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  const ing = recipe?.ingredients ?? [];
  const n = ing.filter((x) => checked.includes(x.position)).length;
  const total = Math.max(1, ing.length);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header
        title={L('Masalliqlarni tekshirish', 'Проверка ингредиентов', 'Ingredient check')}
        right={<IconButton icon="mic" label={L('Ovoz', 'Голос', 'Voice')} surface="none" />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}>
        <StatePill>{L('Sessiya boshlandi', 'Сессия началась', 'Session started')}</StatePill>
        <H1 style={{ fontSize: 24, marginTop: 8 }}>{L('Hammasi qoʻl ostidami?', 'Всё под рукой?', 'Got everything?')}</H1>
        <Text style={styles.sub}>
          {L(
            `Belgilang yoki ovoz bilan ayting: “${ing[0]?.name ?? 'Guruch'} bor”. ${n}/${ing.length} tayyor.`,
            `Отметьте или скажите: «${ing[0]?.name ?? 'Рис'} есть». Готово ${n}/${ing.length}.`,
            `Tick or say “I have ${(ing[0]?.name ?? 'rice').toLowerCase()}”. ${n}/${ing.length} ready.`,
          )}
        </Text>
        <View style={styles.pbar}>
          <View style={[styles.pbarIn, { width: `${(n / total) * 100}%` }]} />
        </View>
        <View style={{ marginTop: 12 }}>
          {!recipe && <LoadState loading />}
          {ing.map((x) => (
            <Pressable
              key={x.position}
              style={styles.ing}
              onPress={() => toggle(x.position)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: checked.includes(x.position) }}
            >
              <Check on={checked.includes(x.position)} />
              <View style={styles.dot}>
                <Produce name={produceKey(x.product?.icon)} size={22} />
              </View>
              <Text style={styles.name}>{x.name}</Text>
              <Text style={styles.q}>{x.quantity == null ? x.unit_label : `${qty(x.quantity)} ${x.unit_label}`}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <CtaWrap bg="#fff">
        <Button title={L('Pishirishga oʻtish', 'Перейти к готовке', 'Start cooking')} disabled={!recipe || busy} loading={busy} onPress={go} />
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.fg2,
    marginTop: 8,
  },
  pbar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.line,
    marginTop: 12,
    overflow: 'hidden',
  },
  pbarIn: { height: '100%', backgroundColor: colors.lime, borderRadius: 3 },
  ing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  dot: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.fg },
  q: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
});
