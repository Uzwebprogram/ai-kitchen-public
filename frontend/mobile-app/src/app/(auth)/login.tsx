import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandIcon, Icon } from '../../components/Icon';
import { Button, H1, Note, Sub } from '../../components/ui';
import { colors, fonts } from '../../theme';
import { useT } from '../../i18n';

const PROVIDERS = [
  ['telegram', 'Telegram'],
  ['google', 'Google'],
  ['apple', 'Apple'],
] as const;

export default function Login() {
  const router = useRouter();
  const { t } = useT();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 20,
          paddingTop: 40,
        }}
      >
        <View style={styles.logo}>
          <View style={styles.mark}>
            <Icon name="chef" size={26} color={colors.lime} />
          </View>
          <Text style={styles.logoText}>AI Kitchen</Text>
        </View>
        <H1 style={{ marginTop: 36 }}>{t('login.title')}</H1>
        <Sub>{t('login.sub')}</Sub>
        <View style={{ gap: 12, marginTop: 32 }}>
          <Button title={t('login.phone')} icon="phone" onPress={() => router.push('/phone')} testID="login-phone" />
          {PROVIDERS.map(([k, name]) => (
            <Pressable key={k} accessibilityRole="button" style={styles.prov} onPress={() => router.push({ pathname: '/provider', params: { p: name } })}>
              <BrandIcon name={k} size={24} />
              <Text style={styles.provText}>{t('login.via', { name })}</Text>
              <Icon name="chev" size={18} color={colors.fg3} />
            </Pressable>
          ))}
        </View>
        <View
          style={{
            marginTop: 'auto',
            paddingTop: 24,
            paddingBottom: 12,
            gap: 10,
          }}
        >
          <Note icon="shield">{t('login.privacy')}</Note>
          <Text style={styles.fine}>
            {t('login.terms1')}
            <Text style={styles.lnk}>{t('login.terms')}</Text>
            {t('login.and')}
            <Text style={styles.lnk}>{t('login.policy')}</Text>
            {t('login.terms2')}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  logo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontFamily: fonts.displayBold,
    fontSize: 20,
    color: colors.brandDark,
  },
  prov: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingHorizontal: 18,
  },
  provText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.fg,
  },
  fine: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.fg3,
    textAlign: 'center',
  },
  lnk: { color: colors.limeDark, fontFamily: fonts.semibold },
});
