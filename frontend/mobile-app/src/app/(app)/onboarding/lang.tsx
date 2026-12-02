import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../auth/AuthContext';
import { Icon, type IconName } from '../../../components/Icon';
import { Button, Card, H1, Progress, Radio, Sub } from '../../../components/ui';
import { usePrefs, type Prefs } from '../../../state/prefs';
import { LANG_NAMES, LANGS, useT } from '../../../i18n';
import type { StringKey } from '../../../i18n/strings';
import { colors, fonts } from '../../../theme';

const E: [Prefs['exp'], IconName][] = [
  ['new', 'leaf'],
  ['mid', 'chef'],
  ['pro', 'flame'],
];

export default function Lang() {
  const router = useRouter();
  const { needsOnboarding } = useAuth();
  const { prefs, update } = usePrefs();
  const { lang, setLang, t } = useT();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 16 }}>
        {needsOnboarding && (
          <>
            <Progress steps={2} current={1} />
            <Text style={styles.step}>{t('onb.step', { n: 1 })}</Text>
          </>
        )}
        <H1 style={{ marginTop: 14 }}>{t('onb.langTitle')}</H1>
        <Sub>{t('onb.langSub')}</Sub>
        <Card style={{ marginTop: 20, borderWidth: 1.5, borderColor: colors.line }}>
          {LANGS.map((k, i) => (
            <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: lang === k }} onPress={() => setLang(k)} style={[styles.row, i > 0 && styles.line]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.t}>{LANG_NAMES[k]}</Text>
                <Text style={styles.s}>{t(`lang.${k}.sub` as StringKey)}</Text>
              </View>
              <Radio on={lang === k} />
            </Pressable>
          ))}
        </Card>
        <Text style={styles.lbl}>{t('onb.exp')}</Text>
        <View style={{ gap: 10 }}>
          {E.map(([k, i]) => {
            const on = prefs.exp === k;
            return (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => update({ exp: k })} style={[styles.opt, on && styles.optOn]}>
                <View style={styles.mIc}>
                  <Icon name={i} color={colors.brand} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.t}>{t(`onb.exp.${k}` as StringKey)}</Text>
                  <Text style={styles.s}>{t(`onb.exp.${k}.sub` as StringKey)}</Text>
                </View>
                <Radio on={on} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={{ padding: 20 }}>
        <Button
          title={needsOnboarding ? t('lang.continue') : t('common.save')}
          onPress={() => (needsOnboarding ? router.push('/onboarding/prefs') : router.back())}
          testID="lang-next"
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  step: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 10,
  },
  lbl: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 22,
    marginBottom: 8,
    marginLeft: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  t: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  s: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.fg2,
    marginTop: 2,
  },
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: '#fff',
  },
  optOn: {
    borderWidth: 2,
    borderColor: colors.brand,
    backgroundColor: colors.lime50,
  },
  mIc: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
