import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CtaWrap, useToast } from '../../components/kit';
import { Button, Header } from '../../components/ui';
import { useL } from '../../i18n';
import { usePrefs } from '../../state/prefs';
import { colors, fonts } from '../../theme';

/** Edit the display name kept in the Accounts profile. */
export default function EditName() {
  const router = useRouter();
  const L = useL();
  const toast = useToast();
  const { name, setName } = usePrefs();
  const [value, setValue] = useState(name ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await setName(value);
    setBusy(false);
    if (ok) {
      toast(L('Saqlandi', 'Сохранено', 'Saved'));
      router.back();
    } else toast(L('Saqlab boʻlmadi, qayta urinib koʻring', 'Не удалось сохранить, попробуйте ещё раз', 'Could not save, try again'), 'error');
  };
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header title={L('Ismingiz', 'Ваше имя', 'Your name')} />
        <View style={{ paddingHorizontal: 20, gap: 8 }}>
          <Text style={styles.lbl}>{L('Ilovada shunday murojaat qilamiz', 'Так мы будем к вам обращаться', 'This is how the app will greet you')}</Text>
          <TextInput
            value={value}
            onChangeText={setValue}
            maxLength={60}
            autoFocus
            autoCorrect={false}
            autoCapitalize="words"
            textContentType="name"
            placeholder={L('Ism', 'Имя', 'Name')}
            placeholderTextColor={colors.fg3}
            style={styles.input}
            onSubmitEditing={save}
            returnKeyType="done"
          />
        </View>
        <View style={{ flex: 1 }} />
        <CtaWrap bg="#fff">
          <Button title={L('Saqlash', 'Сохранить', 'Save')} loading={busy} disabled={busy} onPress={save} />
        </CtaWrap>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lbl: { fontFamily: fonts.regular, fontSize: 14, color: colors.fg2 },
  input: {
    height: 58,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.fg,
  },
});
