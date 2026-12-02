import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText } from '../../../api/accounts';
import { operations } from '../../../api/operations';
import { useToast } from '../../../components/kit';
import { LoadState } from '../../../components/LoadState';
import { Button, Header, Tag } from '../../../components/ui';
import { useLoad } from '../../../hooks/useLoad';
import { useL, useT } from '../../../i18n';
import { colors, fonts } from '../../../theme';
import { shortDate, statusLabel, statusTone, typeLabel } from '../../../data/support';

/** One support request with its conversation; the customer can reply until it is closed. */
export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const L = useL();
  const { t } = useT();
  const toast = useToast();
  const tk = useLoad(() => operations.ticket(id), [id]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const d = tk.data;
  const send = async () => {
    setBusy(true);
    try {
      await operations.reply(id, text.trim());
      setText('');
      tk.reload();
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header title={d ? `#${d.number}` : ''} />
        {!d ? (
          <LoadState loading={tk.loading} error={tk.error} onRetry={tk.reload} />
        ) : (
          <>
            <ScrollView
              contentContainerStyle={{
                paddingHorizontal: 20,
                paddingBottom: 16,
                gap: 10,
              }}
            >
              <Text style={styles.h1}>{d.subject}</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                <Tag tone={statusTone(d.status)}>{statusLabel(L, d.status)}</Tag>
                <Tag tone="gray">{typeLabel(L, d.type)}</Tag>
              </View>
              {d.messages.map((m) => {
                const mine = m.author_type === 'customer';
                return (
                  <View key={m.id} style={[styles.msg, mine ? styles.mine : styles.staff]}>
                    {!mine && <Text style={styles.who}>{L('Qoʻllab-quvvatlash', 'Поддержка', 'Support')}</Text>}
                    <Text style={[styles.body, mine && { color: '#fff' }]}>{m.body}</Text>
                    <Text style={[styles.time, mine && { color: 'rgba(255,255,255,0.75)' }]}>{shortDate(m.created_at)}</Text>
                  </View>
                );
              })}
            </ScrollView>
            {d.status !== 'closed' && (
              <View style={styles.compose}>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={4000}
                  placeholder={L('Javob yozing…', 'Напишите ответ…', 'Write a reply…')}
                  placeholderTextColor={colors.fg3}
                  style={styles.input}
                />
                <Button small icon="send" loading={busy} disabled={busy || !text.trim()} onPress={send} />
              </View>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  h1: { fontFamily: fonts.display, fontSize: 22, color: colors.fg },
  msg: {
    maxWidth: '85%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  mine: {
    alignSelf: 'flex-end',
    backgroundColor: colors.brand,
    borderBottomRightRadius: 6,
  },
  staff: {
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    borderBottomLeftRadius: 6,
  },
  who: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.limeDark,
    marginBottom: 2,
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: colors.fg,
  },
  time: {
    fontFamily: fonts.regular,
    fontSize: 11,
    color: colors.fg3,
    marginTop: 4,
    textAlign: 'right',
  },
  compose: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.fg,
  },
});
