import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useLightStatusBar } from '../../components/useStatusBar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plate, Produce } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui';
import { colors, fonts } from '../../theme';
import { useT } from '../../i18n';

export default function Welcome() {
  const router = useRouter();
  useLightStatusBar();
  const { t } = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.brand }}>
      <View style={[styles.hero, { height: 440 + insets.top }]}>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            top: insets.top - 30,
          }}
        >
          <View style={styles.glow} />
          <View style={[styles.logo, { left: 20, top: 16 }]}>
            <View style={styles.mark}>
              <Icon name="chef" size={26} color="#fff" />
            </View>
            <Text style={styles.logoText}>AI Kitchen</Text>
          </View>
          <Plate dish="plov" size={258} style={{ position: 'absolute', left: 66, top: 118 }} />
          <Plate dish="salad" size={112} style={{ position: 'absolute', left: -22, top: 330 }} />
          <Plate dish="bowl" size={120} style={{ position: 'absolute', right: -26, top: 96 }} />
          <Plate dish="manti" size={96} style={{ position: 'absolute', right: 18, top: 350 }} />
          <View
            style={{
              position: 'absolute',
              left: 24,
              top: 92,
              transform: [{ rotate: '-20deg' }],
            }}
          >
            <Produce name="carrot" size={46} />
          </View>
          <View style={{ position: 'absolute', right: 120, top: 70 }}>
            <Produce name="tomato" size={34} />
          </View>
        </View>
      </View>
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <Text style={styles.h1}>{t('welcome.title')}</Text>
        <Text style={styles.p}>{t('welcome.text')}</Text>
        <View style={styles.dots}>
          <View style={[styles.dot, styles.dotOn]} />
          <View style={styles.dot} />
          <View style={styles.dot} />
        </View>
        <View style={{ marginTop: 'auto', gap: 8, paddingBottom: 12 }}>
          <Button title={t('welcome.start')} iconRight="chev" onPress={() => router.push('/login')} testID="welcome-start" />
          <Button title={t('welcome.haveAccount')} variant="ghost" onPress={() => router.push('/login')} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { overflow: 'hidden' },
  glow: {
    position: 'absolute',
    width: 420,
    height: 420,
    borderRadius: 210,
    left: -15,
    top: 40,
    backgroundColor: '#2C6A50',
    opacity: 0.55,
  },
  logo: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 2,
  },
  mark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.limeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { fontFamily: fonts.displayBold, fontSize: 20, color: '#fff' },
  sheet: {
    flex: 1,
    marginTop: -60,
    backgroundColor: '#fff',
    borderTopLeftRadius: 60,
    borderTopRightRadius: 60,
    paddingTop: 40,
    paddingHorizontal: 24,
    alignItems: 'stretch',
  },
  h1: {
    fontFamily: fonts.displayBold,
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
    color: colors.fg,
  },
  p: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: colors.fg2,
    marginTop: 10,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#D3DBD3' },
  dotOn: { width: 22, backgroundColor: colors.brand },
});
