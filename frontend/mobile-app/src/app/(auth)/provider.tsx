import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandIcon } from '../../components/Icon';
import { Button, H1, Header, Note, Sub } from '../../components/ui';
import { useT } from '../../i18n';

/** Telegram, Google and Apple go through Accounts the same way as SMS (ADR-001); the backend adapters are not built yet. */
export default function Provider() {
  const { p = 'Telegram' } = useLocalSearchParams<{ p?: string }>();
  const router = useRouter();
  const { t } = useT();
  const icon = p === 'Google' ? 'google' : p === 'Apple' ? 'apple' : 'telegram';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header />
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 32,
          gap: 18,
        }}
      >
        <BrandIcon name={icon} size={56} />
        <H1 style={{ fontSize: 22, textAlign: 'center' }}>{t('provider.title', { name: p })}</H1>
        <Sub style={{ textAlign: 'center', marginTop: 0 }}>{t('provider.text', { name: p })}</Sub>
        <Note icon="info">{t('provider.noAccount')}</Note>
      </View>
      <View style={{ padding: 20, gap: 8 }}>
        <Button title={t('provider.usePhone')} icon="phone" onPress={() => router.replace('/phone')} />
        <Button title={t('common.back')} variant="secondary" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}
