import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../auth/AuthContext';
import { Button, Chip, H1, Note, Progress, Sub } from '../../../components/ui';
import { usePrefs } from '../../../state/prefs';
import { useT } from '../../../i18n';
import type { StringKey } from '../../../i18n/strings';
import { colors, fonts } from '../../../theme';

// Stored as string keys so the choice survives a language switch.
const G: StringKey[] = ['goal.quick', 'goal.healthy', 'goal.family', 'goal.weight'];
const D: StringKey[] = ['diet.veg', 'diet.meatless', 'diet.lowsugar', 'diet.mild'];
const A: StringKey[] = ['allergy.nuts', 'allergy.milk', 'allergy.egg', 'allergy.gluten', 'allergy.seafood', 'allergy.sesame', 'allergy.soy'];

export default function PrefsScreen() {
  const router = useRouter();
  const { needsOnboarding, finishOnboarding } = useAuth();
  const { prefs, toggle } = usePrefs();
  const { t } = useT();
  const done = () => {
    if (needsOnboarding) {
      finishOnboarding();
      router.dismissTo('/');
    } else router.back();
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 16 }}>
        {needsOnboarding && (
          <>
            <Progress steps={2} current={2} />
            <Text style={styles.step}>{t('onb.stepOptional')}</Text>
          </>
        )}
        <H1 style={{ marginTop: 14 }}>{t('onb.prefsTitle')}</H1>
        <Sub>{t('onb.prefsSub')}</Sub>
        <Text style={styles.lbl}>{t('onb.goals')}</Text>
        <View style={styles.chips}>
          {G.map((x) => (
            <Chip key={x} label={t(x)} on={prefs.goals.includes(x)} onPress={() => toggle('goals', x)} />
          ))}
        </View>
        <Text style={styles.lbl}>{t('onb.diet')}</Text>
        <View style={styles.chips}>
          {D.map((x) => (
            <Chip key={x} label={t(x)} on={prefs.diet.includes(x)} onPress={() => toggle('diet', x)} />
          ))}
        </View>
        <Text style={styles.lbl}>{t('onb.allergies')}</Text>
        <View style={styles.chips}>
          {A.map((x) => (
            <Chip key={x} label={t(x)} alert on={prefs.allergies.includes(x)} onPress={() => toggle('allergies', x)} />
          ))}
        </View>
        <Note tone="warn" icon="alert" style={{ marginTop: 16 }}>
          {t('onb.allergyNote')}
        </Note>
      </ScrollView>
      <View style={{ padding: 20, gap: 8 }}>
        <Button title={t('onb.done')} onPress={done} testID="prefs-done" />
        {needsOnboarding && <Button title={t('onb.skip')} variant="ghost" onPress={done} />}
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
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 2,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
