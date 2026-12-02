import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText } from '../../../api/accounts';
import { operations, type TicketType } from '../../../api/operations';
import { CtaWrap, useToast } from '../../../components/kit';
import { Button, Chip, Header } from '../../../components/ui';
import { useL, useT } from '../../../i18n';
import { colors, fonts } from '../../../theme';
import { typeLabel } from '../../../data/support';

const TYPES: TicketType[] = ['app', 'recipe', 'payment', 'account', 'device', 'other'];

/** New support request. */
export default function NewTicket() {
  const router = useRouter();
  const L = useL();
  const { t } = useT();
  const toast = useToast();
  const [type, setType] = useState<TicketType>('app');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const tk = await operations.createTicket({
        type,
        subject: subject.trim(),
        message: message.trim(),
      });
      toast(L('Murojaat yuborildi', 'Обращение отправлено', 'Request sent'));
      router.replace({ pathname: '/support/[id]', params: { id: tk.id } });
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header title={L('Yangi murojaat', 'Новое обращение', 'New request')} />
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 20,
            gap: 16,
            paddingBottom: 16,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View>
            <Text style={styles.lbl}>{L('Mavzu turi', 'Тема', 'Topic')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {TYPES.map((k) => (
                <Chip key={k} label={typeLabel(L, k)} on={type === k} onPress={() => setType(k)} />
              ))}
            </View>
          </View>
          <View>
            <Text style={styles.lbl}>{L('Sarlavha', 'Заголовок', 'Subject')}</Text>
            <TextInput
              value={subject}
              onChangeText={setSubject}
              maxLength={120}
              style={styles.field}
              placeholder={L('Qisqacha', 'Кратко', 'In short')}
              placeholderTextColor={colors.fg3}
            />
          </View>
          <View>
            <Text style={styles.lbl}>{L('Xabar', 'Сообщение', 'Message')}</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              multiline
              maxLength={4000}
              style={[styles.field, styles.area]}
              placeholder={L('Nima boʻldi? Qaysi ekranda?', 'Что случилось? На каком экране?', 'What happened? On which screen?')}
              placeholderTextColor={colors.fg3}
            />
          </View>
        </ScrollView>
        <CtaWrap bg="#fff">
          <Button title={L('Yuborish', 'Отправить', 'Send')} loading={busy} disabled={busy || !subject.trim() || !message.trim()} onPress={send} />
        </CtaWrap>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lbl: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.fg2,
    marginBottom: 8,
    marginLeft: 2,
  },
  field: {
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.fg,
  },
  area: { minHeight: 140, textAlignVertical: 'top' },
});
