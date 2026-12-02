import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useL } from '../i18n';
import { colors, fonts } from '../theme';
import { Icon } from './Icon';
import { Button } from './ui';

/** Full-screen stop from remote config: maintenance window or a required app update. */
export function Blocker({ kind, message }: { kind: 'maintenance' | 'update'; message?: string }) {
  const L = useL();
  const store = Platform.OS === 'android' ? 'market://details?id=uz.aikitchen.app' : 'itms-apps://apps.apple.com';
  return (
    <View style={styles.wrap}>
      <View style={styles.ic}>
        <Icon name={kind === 'update' ? 'refresh' : 'timer'} size={40} color={colors.brand} />
      </View>
      <Text style={styles.h1}>{kind === 'update' ? L('Ilovani yangilang', 'Обновите приложение', 'Update the app') : L('Texnik ishlar', 'Технические работы', 'Maintenance')}</Text>
      <Text style={styles.p}>
        {kind === 'update'
          ? L(
              'Bu versiya endi qoʻllab-quvvatlanmaydi. Davom etish uchun yangi versiyani oʻrnating.',
              'Эта версия больше не поддерживается. Установите новую, чтобы продолжить.',
              'This version is no longer supported. Install the new one to continue.',
            )
          : message}
      </Text>
      {kind === 'update' && (
        <Button title={L('Yangilash', 'Обновить', 'Update')} style={{ alignSelf: 'stretch', marginTop: 24 }} onPress={() => Linking.openURL(store).catch(() => undefined)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 28 },
  ic: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.lime50, alignItems: 'center', justifyContent: 'center' },
  h1: { fontFamily: fonts.display, fontSize: 26, color: colors.fg, marginTop: 22, textAlign: 'center' },
  p: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.fg2, marginTop: 8, textAlign: 'center' },
});
