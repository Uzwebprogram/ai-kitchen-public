import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../../components/Icon';
import { CtaWrap, Row, RowCard, StatePill, Timer } from '../../../components/kit';
import { Button, Header, Note, Tag } from '../../../components/ui';
import { useL } from '../../../i18n';
import { useCook } from '../../../state/cook';
import { colors, fonts } from '../../../theme';

/** Offline / restored session (prototype: offline). */
export default function Offline() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const { recipe, steps, stepIndex: step, act, retry, pending } = useCook();
  const cur = steps[step];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.offbar, { paddingTop: insets.top + 10 }]}>
        <Icon name="wifioff" size={18} color="#fff" />
        <Text style={styles.offText}>
          <Text style={{ fontFamily: fonts.semibold }}>{L('Internet yoʻq.', 'Нет интернета.', 'No internet.')}</Text>{' '}
          {L('Saqlangan holat koʻrsatilmoqda', 'Показано сохранённое состояние', 'Showing the saved state')}
        </Text>
      </View>
      <Header title={recipe?.name ?? ''} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}>
        <View style={styles.card}>
          <StatePill>{L(`${step + 1}-qadam`, `Шаг ${step + 1}`, `Step ${step + 1}`)}</StatePill>
          <Text style={styles.h}>{cur?.title ?? ''}</Text>
          <Text style={styles.p}>{cur?.body ?? ''}</Text>
          {cur?.timer_seconds ? (
            <Timer
              expired
              label={L('Qadam taymeri · aloqa yoʻqligida tugadi', 'Таймер шага · закончился без связи', 'Step timer · ended while offline')}
              value="00:00"
              right={<Tag tone="red">{L('Tugadi', 'Готово', 'Done')}</Tag>}
            />
          ) : null}
        </View>
        <Text style={styles.lbl}>{L('Tasdiqlanmagan amallar', 'Неподтверждённые действия', 'Unconfirmed actions')}</Text>
        <RowCard>
          {[
            <Row
              key="a"
              icon="refresh"
              iconTone={{ bg: colors.warnBg, fg: colors.warn }}
              title={
                pending > 0
                  ? L(`${pending} ta amal yuborilmagan`, `Не отправлено действий: ${pending}`, `${pending} actions not sent`)
                  : L('Hammasi yuborilgan', 'Всё отправлено', 'Everything is sent')
              }
              sub={L('Aloqa tiklanganda sinxronlanadi', 'Синхронизируется при восстановлении связи', 'Syncs when the connection is back')}
            />,
          ]}
        </RowCard>
        <Note icon="info" style={{ marginTop: 14 }}>
          {L(
            'AI vaqtincha mavjud emas. Tekshirilgan retsept boʻyicha qoʻlda davom etishingiz mumkin.',
            'AI временно недоступен. Можно продолжить вручную по проверенному рецепту.',
            'AI is unavailable for now. You can continue manually with the verified recipe.',
          )}
        </Note>
      </ScrollView>
      <CtaWrap>
        <Button title={L('Qoʻlda davom etish', 'Продолжить вручную', 'Continue manually')} onPress={() => void act({ type: step >= steps.length - 1 ? 'finish' : 'advance' })} />
        <Button
          icon="refresh"
          variant="secondary"
          title={L('Qayta ulanish', 'Переподключиться', 'Reconnect')}
          onPress={async () => {
            if (await retry()) router.back();
          }}
        />
      </CtaWrap>
    </View>
  );
}

const styles = StyleSheet.create({
  offbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#2B2B2B',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  offText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 16 },
  h: {
    fontFamily: fonts.display,
    fontSize: 20,
    color: colors.fg,
    marginTop: 6,
  },
  p: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.fg2,
    marginTop: 4,
  },
  lbl: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 2,
  },
});
