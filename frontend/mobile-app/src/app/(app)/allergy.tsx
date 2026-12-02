import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kitchen } from '../../api/kitchen';
import { Plate } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { LoadState } from '../../components/LoadState';
import { Button, Note } from '../../components/ui';
import { conflictsWith, dishKey } from '../../data/dish';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { usePrefs } from '../../state/prefs';
import { colors, fonts } from '../../theme';

/** Bottom sheet explaining why a recipe conflicts with the profile's allergies (prototype: allergy). */
export default function Allergy() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const { lang } = useT();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { prefs } = usePrefs();
  const r = useLoad(() => (id ? kitchen.recipe(id) : Promise.resolve(undefined)), [id, lang]);
  const recipe = r.data;
  const conflicts = conflictsWith(recipe?.allergens ?? [], prefs.allergies);
  const list = conflicts.map((a) => a.name.toLowerCase()).join(', ');
  const safe = !!recipe && !list;
  return (
    <View style={{ flex: 1, backgroundColor: colors.lime50 }}>
      <View style={{ alignItems: 'center', paddingTop: insets.top + 40, opacity: 0.6 }}>{recipe && <Plate dish={dishKey(recipe.image)} size={230} />}</View>
      <Pressable style={styles.scrim} onPress={() => router.back()} accessibilityLabel={L('Yopish', 'Закрыть', 'Close')} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.grab} />
        <View style={[styles.ic, safe && { backgroundColor: colors.lime50 }]}>
          <Icon name="shield" size={34} color={safe ? colors.brand : colors.red} />
        </View>
        <Text style={styles.h}>
          {safe
            ? L('Allergiyalaringizga zid emas', 'Не противоречит вашим аллергиям', 'No conflict with your allergies')
            : L('Bu taom sizga tavsiya etilmaydi', 'Это блюдо вам не рекомендуется', 'This dish is not recommended for you')}
        </Text>
        {!recipe && <LoadState loading={r.loading} error={r.error ?? (id ? undefined : new Error())} onRetry={id ? r.reload : undefined} />}
        {recipe && (
          <Text style={styles.p}>
            {list
              ? L(
                  `${recipe.name} tarkibida ${list} bor. Profilingizda bunga allergiya belgilangan.`,
                  `В блюде «${recipe.name}» есть: ${list}. В профиле отмечена аллергия на это.`,
                  `${recipe.name} contains ${list}. Your profile lists an allergy to it.`,
                )
              : L(
                  `${recipe.name} profilingizdagi allergiyalarga zid emas.`,
                  `«${recipe.name}» не противоречит аллергиям в профиле.`,
                  `${recipe.name} does not conflict with the allergies in your profile.`,
                )}
          </Text>
        )}
        <Note tone="warn" icon="alert" style={{ marginTop: 16 }}>
          {L(
            'Tayyor mahsulotlar (sous, xamir) tarkibi ishlab chiqaruvchiga qarab farq qiladi. Ishlatishdan oldin yorliqni tekshiring.',
            'Состав готовых продуктов (соусы, тесто) зависит от производителя. Проверьте этикетку перед использованием.',
            'Ready-made products (sauces, dough) vary by brand. Check the label before using them.',
          )}
        </Note>
        <View style={{ gap: 8, marginTop: 18 }}>
          <Button title={L('Xavfsiz retseptlar', 'Безопасные рецепты', 'Safe recipes')} onPress={() => router.replace('/catalog')} />
          <Button title={L('Allergiyalarni tahrirlash', 'Изменить аллергии', 'Edit allergies')} variant="secondary" onPress={() => router.replace('/onboarding/prefs')} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(14,23,18,0.45)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  grab: {
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.line,
    alignSelf: 'center',
    marginBottom: 18,
  },
  ic: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.redBg,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  h: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    textAlign: 'center',
    color: colors.fg,
    marginTop: 16,
  },
  p: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: colors.fg2,
    marginTop: 8,
  },
});
