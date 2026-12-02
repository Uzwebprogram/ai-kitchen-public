import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { errorText } from '../api/accounts';
import { useT } from '../i18n';
import { colors, fonts } from '../theme';
import { Button } from './ui';

/** Spinner while loading, server message + retry on error; renders nothing otherwise. */
export function LoadState({ loading, error, onRetry, empty }: { loading: boolean; error?: unknown; onRetry?: () => void; empty?: string }) {
  const { t } = useT();
  if (error)
    return (
      <View style={styles.box}>
        <Text style={styles.txt}>{errorText(error, t) || t('common.error')}</Text>
        {onRetry && <Button small variant="secondary" title={t('common.retry')} onPress={onRetry} />}
      </View>
    );
  if (loading)
    return (
      <View style={styles.box}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  if (empty)
    return (
      <View style={styles.box}>
        <Text style={styles.txt}>{empty}</Text>
      </View>
    );
  return null;
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 12, padding: 28 },
  txt: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.fg2, textAlign: 'center' },
});
