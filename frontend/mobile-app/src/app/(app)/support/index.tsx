import { useCallback } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { operations } from '../../../api/operations';
import { CtaWrap, Row, RowCard } from '../../../components/kit';
import { LoadState } from '../../../components/LoadState';
import { Button, Header, Tag } from '../../../components/ui';
import { useLoad } from '../../../hooks/useLoad';
import { useL } from '../../../i18n';
import { colors, fonts } from '../../../theme';
import { shortDate, statusLabel, statusTone, typeLabel } from '../../../data/support';

/** The customer's support requests (Operations /v1/me/tickets). */
export default function Support() {
  const router = useRouter();
  const L = useL();
  const list = useLoad(() => operations.tickets(), []);
  useFocusEffect(useCallback(() => list.reload(), [list.reload]));
  const items = list.data?.items ?? [];
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={L('Yordam', 'Поддержка', 'Help')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Text style={styles.p}>
          {L(
            'Savol yoki muammo boʻlsa, murojaat qoldiring. Javob shu yerda va bildirishnomada keladi.',
            'Если есть вопрос или проблема, оставьте обращение. Ответ придёт сюда и в уведомлении.',
            'Have a question or a problem? Leave a request. The answer arrives here and as a notification.',
          )}
        </Text>
        {items.length ? (
          <RowCard>
            {items.map((x) => (
              <Row
                key={x.id}
                icon="help"
                title={x.subject}
                sub={`#${x.number} · ${typeLabel(L, x.type)} · ${shortDate(x.updated_at)}`}
                right={<Tag tone={statusTone(x.status)}>{statusLabel(L, x.status)}</Tag>}
                onPress={() =>
                  router.push({
                    pathname: '/support/[id]',
                    params: { id: x.id },
                  })
                }
              />
            ))}
          </RowCard>
        ) : (
          <LoadState loading={list.loading} error={list.error} onRetry={list.reload} empty={L('Hozircha murojaatlar yoʻq.', 'Обращений пока нет.', 'No requests yet.')} />
        )}
      </ScrollView>
      <CtaWrap>
        <View>
          <Button icon="plus" title={L('Yangi murojaat', 'Новое обращение', 'New request')} onPress={() => router.push('/support/new')} />
        </View>
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  p: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg2,
    marginBottom: 14,
  },
});
