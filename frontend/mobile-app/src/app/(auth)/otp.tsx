import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { accounts, ApiError, errorText } from '../../api/accounts';
import { formatPhone, useAuth } from '../../auth/AuthContext';
import { storage } from '../../auth/storage';
import { H1, Header, Sub } from '../../components/ui';
import { colors, fonts } from '../../theme';
import { useT } from '../../i18n';

const LEN = 6;

export default function Otp() {
  const params = useLocalSearchParams<{
    phone: string;
    challenge: string;
    resend: string;
    ttl: string;
  }>();
  const router = useRouter();
  const { t } = useT();
  const { completeLogin } = useAuth();
  const input = useRef<TextInputInstance>(null);
  const [challenge, setChallenge] = useState(params.challenge);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mustResend, setMustResend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(Number(params.resend) || 60);
  const national = (params.phone ?? '').replace(/^\+998/, '');

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const verify = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      const deviceId = await storage.deviceId();
      const session = await accounts.verifyOtp(challenge, value, deviceId);
      await completeLogin(session, params.phone);
      // Root guard switches to the signed-in stack.
    } catch (e) {
      setError(errorText(e, t));
      setCode('');
      if (e instanceof ApiError && ['AUTH_OTP_EXPIRED', 'AUTH_TOO_MANY_ATTEMPTS'].includes(e.code)) setMustResend(true);
      if (e instanceof ApiError && e.code === 'AUTH_INVALID_OTP' && e.details.attempts_remaining === undefined) setMustResend(true);
      setBusy(false);
      setTimeout(() => input.current?.focus(), 50);
    }
  };

  const onChange = (text: string) => {
    if (busy) return;
    const d = text.replace(/\D/g, '').slice(0, LEN);
    setCode(d);
    if (error) setError(null);
    if (d.length === LEN && !mustResend) void verify(d);
  };

  const resend = async () => {
    setBusy(true);
    setError(null);
    try {
      const ch = await accounts.requestOtp(params.phone);
      setChallenge(ch.challenge_id);
      setResendIn(ch.resend_after_seconds);
      setMustResend(false);
      setCode('');
      input.current?.focus();
    } catch (e) {
      setError(errorText(e, t));
      if (e instanceof ApiError && e.details.retry_after_seconds) setResendIn(e.details.retry_after_seconds);
    } finally {
      setBusy(false);
    }
  };

  const m = Math.floor(resendIn / 60);
  const s = String(resendIn % 60).padStart(2, '0');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header />
      <View style={{ paddingHorizontal: 20 }}>
        <H1>{t('otp.title')}</H1>
        <Sub>
          {t('otp.sent', { phone: `+998 ${formatPhone(national)}`, len: LEN })}{' '}
          <Text style={styles.lnk} onPress={() => router.back()}>
            {t('otp.change')}
          </Text>
        </Sub>
      </View>

      <View style={styles.code}>
        {Array.from({ length: LEN }, (_, i) => (
          <View key={i} style={[styles.cell, !error && i === code.length && styles.cellCur, error && styles.cellErr]}>
            <Text style={[styles.cellText, error && { color: colors.red }]}>{code[i] ?? ''}</Text>
          </View>
        ))}
        {/* Real input laid over the cells: native focus, paste and SMS autofill. */}
        <TextInput
          ref={input}
          testID="otp-input"
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={LEN}
          autoFocus
          caretHidden
          style={styles.overlay}
          accessibilityLabel={t('otp.code')}
        />
      </View>

      {busy && <ActivityIndicator color={colors.brand} style={{ marginTop: 18 }} />}
      {error && <Text style={styles.err}>{error}</Text>}

      <Text style={styles.info}>
        {resendIn > 0 ? (
          <>
            {t('otp.resendIn')}
            <Text style={styles.bold}>{`${m}:${s}`}</Text>
          </>
        ) : (
          <Text style={styles.lnk} onPress={busy ? undefined : resend}>
            {t('otp.resend')}
          </Text>
        )}
      </Text>
      <Text style={styles.small}>
        {t('otp.noSms')}
        <Text style={styles.lnk} onPress={() => router.push({ pathname: '/provider', params: { p: 'Telegram' } })}>
          {t('otp.telegram')}
        </Text>
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  code: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginTop: 28,
  },
  cell: {
    width: 48,
    height: 58,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellCur: { borderWidth: 2, borderColor: colors.brand },
  cellErr: { borderWidth: 2, borderColor: colors.red },
  cellText: { fontFamily: fonts.display, fontSize: 24, color: colors.fg },
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    opacity: 0.02,
    color: 'transparent',
    fontSize: 1,
  },
  err: {
    textAlign: 'center',
    color: colors.red,
    fontFamily: fonts.medium,
    fontSize: 14,
    marginTop: 12,
    paddingHorizontal: 24,
  },
  info: {
    textAlign: 'center',
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.fg2,
    marginTop: 18,
  },
  small: {
    textAlign: 'center',
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg3,
    marginTop: 8,
  },
  bold: { fontFamily: fonts.bold, color: colors.fg },
  lnk: { color: colors.limeDark, fontFamily: fonts.semibold },
});
