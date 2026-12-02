import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText } from '../../api/accounts';
import { operations, type Channel } from '../../api/operations';
import { useAuth } from '../../auth/AuthContext';
import { Check, CtaWrap, useToast } from '../../components/kit';
import { LoadState } from '../../components/LoadState';
import { Button, Chip, Header, Note } from '../../components/ui';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { colors, fonts } from '../../theme';

const CHANNELS: [Channel, string][] = [
  ['push', 'Push'],
  ['sms', 'SMS'],
  ['telegram', 'Telegram'],
];

/** Air fryer waitlist form (prototype: interest), saved in Operations with the consent text version. */
export default function Interest() {
  const L = useL();
  const { t, lang } = useT();
  const toast = useToast();
  const router = useRouter();
  const { phone: accountPhone } = useAuth();
  const card = useLoad(() => operations.deviceCard(), [lang]);
  const wl = useLoad(() => operations.waitlist(), []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState((accountPhone ?? '').replace(/^\+998/, ''));
  const [city, setCity] = useState(0);
  const [chans, setChans] = useState<Channel[]>(['push']);
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const c = card.data?.content;
  const cities = c?.cities ?? [];
  const joined = !!wl.data?.joined;

  // Prefill from an existing request.
  useEffect(() => {
    const e = wl.data?.entry;
    if (!e) return;
    setName(e.name);
    setPhone(e.phone.replace(/^\+998/, ''));
    setChans(e.channels);
    setConsent(true);
    setMarketing(!!wl.data?.consents.some((x) => x.purpose === 'marketing'));
  }, [wl.data]);
  useEffect(() => {
    const e = wl.data?.entry;
    if (e && cities.length) setCity(Math.max(0, cities.indexOf(e.city)));
  }, [wl.data, cities]);

  const submit = async () => {
    if (!c) return;
    setBusy(true);
    try {
      await operations.joinWaitlist({
        name: name.trim(),
        phone,
        city: cities[city],
        channels: chans,
        device_launch_consent: true,
        marketing_consent: marketing,
        text_version: c.consent.text_version,
      });
      toast(joined ? L('Ariza yangilandi', 'Заявка обновлена', 'Request updated') : L('Kutish roʻyxatiga qoʻshildingiz', 'Вы в листе ожидания', 'You joined the waitlist'));
      router.back();
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  const leave = () =>
    Alert.alert(
      L('Roʻyxatdan chiqish', 'Выйти из списка', 'Leave the list'),
      L('Ariza va rozilik bekor qilinadi.', 'Заявка и согласие будут отозваны.', 'Your request and consent will be withdrawn.'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: L('Chiqish', 'Выйти', 'Leave'),
          style: 'destructive',
          onPress: async () => {
            try {
              await operations.leaveWaitlist();
              toast(L('Roʻyxatdan chiqdingiz', 'Вы вышли из списка', 'You left the list'));
              router.back();
            } catch (e) {
              toast(errorText(e, t), 'error');
            }
          },
        },
      ],
    );
  const valid = !!c && consent && name.trim().length > 0 && phone.replace(/\D/g, '').length >= 9 && chans.length > 0;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header title={L('Kutish roʻyxati', 'Лист ожидания', 'Waitlist')} />
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: 16,
            gap: 14,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {!c && <LoadState loading={card.loading} error={card.error} onRetry={card.reload} />}
          {joined && (
            <Note icon="check">
              {L(
                'Siz roʻyxatdasiz. Arizani qayta yuborsangiz, mavjud ariza yangilanadi — dublikat yaratilmaydi.',
                'Вы в списке. Повторная отправка обновит заявку — дубликат не создаётся.',
                'You are on the list. Sending again updates your request; no duplicate is created.',
              )}
            </Note>
          )}
          <View>
            <Text style={styles.lbl}>{L('Ismingiz', 'Ваше имя', 'Your name')}</Text>
            <View style={styles.field}>
              <TextInput
                value={name}
                onChangeText={setName}
                autoCorrect={false}
                autoCapitalize="words"
                textContentType="name"
                placeholder={L('Ism', 'Имя', 'Name')}
                placeholderTextColor={colors.fg3}
                style={styles.input}
              />
            </View>
          </View>
          <View>
            <Text style={styles.lbl}>{L('Telefon', 'Телефон', 'Phone')}</Text>
            <View style={styles.field}>
              <Text style={styles.cc}>+998</Text>
              <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} style={styles.input} />
            </View>
          </View>
          <View>
            <Text style={styles.lbl}>{L('Shahar', 'Город', 'City')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {cities.map((x, i) => (
                <Chip key={x} label={x} on={city === i} onPress={() => setCity(i)} />
              ))}
            </View>
          </View>
          <View>
            <Text style={styles.lbl}>{L('Qanday xabar olishni xohlaysiz?', 'Как вам сообщить?', 'How should we reach you?')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {CHANNELS.map(([k, label]) => (
                <Chip key={k} label={label} on={chans.includes(k)} onPress={() => setChans((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))} />
              ))}
            </View>
          </View>
          <Pressable style={[styles.opt, consent && styles.optOn]} onPress={() => setConsent(!consent)} accessibilityRole="checkbox" accessibilityState={{ checked: consent }}>
            <Check on={consent} />
            <Text style={styles.optText}>
              {c?.consent.device_launch}{' '}
              <Text style={{ color: colors.limeDark, fontFamily: fonts.semibold }}>
                {L('Matn', 'Текст', 'Text')} {c?.consent.text_version}
              </Text>
            </Text>
          </Pressable>
          <Pressable
            style={[styles.opt, marketing && styles.optOn]}
            onPress={() => setMarketing(!marketing)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: marketing }}
          >
            <Check on={marketing} />
            <Text style={styles.optText}>{c?.consent.marketing}</Text>
          </Pressable>
          {joined && (
            <Pressable onPress={leave} style={{ alignSelf: 'center', padding: 8 }} accessibilityRole="button">
              <Text
                style={{
                  fontFamily: fonts.semibold,
                  fontSize: 14,
                  color: colors.red,
                }}
              >
                {L('Roʻyxatdan chiqish', 'Выйти из списка', 'Leave the list')}
              </Text>
            </Pressable>
          )}
        </ScrollView>
        <CtaWrap bg="#fff">
          <Button
            disabled={!valid || busy}
            loading={busy}
            title={joined ? L('Arizani yangilash', 'Обновить заявку', 'Update request') : L('Yuborish', 'Отправить', 'Submit')}
            onPress={submit}
          />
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 58,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  cc: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.fg,
    paddingRight: 12,
    borderRightWidth: 1.5,
    borderRightColor: colors.line,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: colors.fg },
  opt: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  optOn: {
    borderWidth: 2,
    borderColor: colors.brand,
    backgroundColor: colors.lime50,
  },
  optText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.fg,
  },
});
