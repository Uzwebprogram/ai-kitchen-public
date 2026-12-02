import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { accounts, errorText, normalizePhone } from '../../api/accounts';
import { formatPhone } from '../../auth/AuthContext';
import { Button, H1, Header, Note, Sub } from '../../components/ui';
import { colors, fonts } from '../../theme';
import { useT } from '../../i18n';

export default function Phone() {
  const router = useRouter();
  const { t } = useT();
  const [digits, setDigits] = useState('');
  const [focus, setFocus] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = normalizePhone(digits);

  const onChange = (text: string) => {
    let d = text.replace(/\D/g, '');
    if (d.startsWith('998') && d.length > 9) d = d.slice(3);
    setDigits(d.slice(0, 9));
    setError(null);
  };

  const send = async () => {
    if (!e164) return;
    setBusy(true);
    setError(null);
    try {
      const ch = await accounts.requestOtp(e164);
      router.push({
        pathname: '/otp',
        params: {
          phone: e164,
          challenge: ch.challenge_id,
          resend: String(ch.resend_after_seconds),
          ttl: String(ch.expires_in_seconds),
        },
      });
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header />
        <View style={{ paddingHorizontal: 20 }}>
          <H1>{t('phone.title')}</H1>
          <Sub>{t('phone.sub')}</Sub>
          <Text style={styles.lbl} nativeID="phoneLabel">
            {t('phone.label')}
          </Text>
          <View style={[styles.field, focus && styles.fieldFocus, error && styles.fieldErr]}>
            <View style={styles.cc}>
              <View style={styles.flag}>
                <View style={{ flex: 1, backgroundColor: '#1EB5E8' }} />
                <View style={{ flex: 1, backgroundColor: '#fff' }} />
                <View style={{ flex: 1, backgroundColor: '#1EB53A' }} />
              </View>
              <Text style={styles.ccText}>+998</Text>
            </View>
            <TextInput
              testID="phone-input"
              accessibilityLabelledBy="phoneLabel"
              value={formatPhone(digits)}
              onChangeText={onChange}
              onFocus={() => setFocus(true)}
              onBlur={() => setFocus(false)}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              placeholder="90 123 45 67"
              placeholderTextColor={colors.fg3}
              autoFocus
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={send}
            />
          </View>
          <Text style={styles.help}>{t('phone.help')}</Text>
          {error && (
            <Note tone="red" icon="alert" style={{ marginTop: 14 }}>
              {error}
            </Note>
          )}
        </View>
        <View style={{ marginTop: 'auto', padding: 20, gap: 8 }}>
          <Button title={t('phone.submit')} disabled={!e164} loading={busy} onPress={send} testID="phone-submit" />
          <Button title={t('phone.other')} variant="ghost" onPress={() => router.back()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lbl: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 28,
    marginBottom: 8,
    marginLeft: 2,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 58,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  fieldFocus: { borderWidth: 2, borderColor: colors.brand },
  fieldErr: { borderWidth: 2, borderColor: colors.red },
  cc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 12,
    borderRightWidth: 1.5,
    borderRightColor: colors.line,
    height: 28,
  },
  flag: { width: 22, height: 16, borderRadius: 3, overflow: 'hidden' },
  ccText: { fontFamily: fonts.semibold, fontSize: 17, color: colors.fg },
  input: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 17,
    color: colors.fg,
    height: '100%',
  },
  help: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg3,
    marginTop: 8,
    marginLeft: 2,
  },
});
