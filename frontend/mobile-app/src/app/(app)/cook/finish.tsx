import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plate } from '../../../components/Food';
import { Icon } from '../../../components/Icon';
import { CtaWrap, useToast } from '../../../components/kit';
import { Button } from '../../../components/ui';
import { useLightStatusBar } from '../../../components/useStatusBar';
import { useL } from '../../../i18n';
import { useDemo } from '../../../state/demo';
import { useFavorites } from '../../../state/favorites';
import { useCook } from '../../../state/cook';
import { dishKey } from '../../../data/dish';
import { colors, fonts } from '../../../theme';

const CONFETTI: [number, number, string][] = [
  [40, 60, '#7DC243'],
  [320, 80, '#F2C230'],
  [60, 300, '#fff'],
  [330, 290, '#7DC243'],
  [180, 40, '#fff'],
];

/** Cooking finished (prototype: finish). */
export default function Finish() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const toast = useToast();
  const { rating, setRating } = useDemo();
  const favs = useFavorites();
  const { recipe } = useCook();
  useLightStatusBar();
  const fav = !!recipe && favs.has(recipe.id);
  const n = recipe?.steps.length ?? 0;
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={[styles.hero, { height: 380 + insets.top - 20 }]}>
          <View style={styles.ring} />
          <View style={styles.ring2} />
          <Plate dish={dishKey(recipe?.image ?? 'plov')} size={240} style={{ marginTop: insets.top - 10 }} />
          {CONFETTI.map(([x, y, c], i) => (
            <View
              key={i}
              style={{
                position: 'absolute',
                left: x,
                top: y + insets.top - 20,
                width: 10,
                height: 10,
                borderRadius: 3,
                backgroundColor: c,
                transform: [{ rotate: '30deg' }],
              }}
            />
          ))}
        </View>
        <View style={{ alignItems: 'center', marginTop: 24, paddingHorizontal: 20 }}>
          <Text style={styles.h1}>{L('Yoqimli ishtaha!', 'Приятного аппетита!', 'Enjoy your meal!')}</Text>
          <Text style={styles.sub}>
            {L(`${recipe?.name ?? ''} tayyor. Ajoyib natija!`, `${recipe?.name ?? ''} готово. Отличный результат!`, `${recipe?.name ?? ''} is ready. Great job!`)}
          </Text>
        </View>
        <View style={styles.stats}>
          {[
            [L(`${recipe?.minutes ?? '—'} daq`, `${recipe?.minutes ?? '—'} мин`, `${recipe?.minutes ?? '—'} min`), L('Vaqt', 'Время', 'Time')],
            [`${n}/${n}`, L('Qadam', 'Шаги', 'Steps')],
            ['+50', L('Bonus ball', 'Бонусы', 'Reward points')],
          ].map(([v, l]) => (
            <View key={l} style={styles.stat}>
              <Text style={styles.statV}>{v}</Text>
              <Text style={styles.statL}>{l}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.q}>{L('Yordamchi qanday ishladi?', 'Как помог ассистент?', 'How did the assistant do?')}</Text>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Pressable key={i} onPress={() => setRating(i)} accessibilityLabel={L(`${i} yulduz`, `${i} звёзд`, `${i} stars`)} hitSlop={4}>
              <Icon name="star" size={32} filled color={i <= rating ? '#F2B321' : '#D5DDD5'} />
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <CtaWrap bg="#fff">
        <Button title={L('Bosh sahifaga', 'На главную', 'Back to home')} onPress={() => router.dismissTo('/')} />
        <Button
          icon="heart"
          variant="secondary"
          title={fav ? L('Sevimlilarda', 'В избранном', 'In favourites') : L('Sevimlilarga qoʻshish', 'Добавить в избранное', 'Add to favourites')}
          onPress={() => {
            if (recipe) favs.toggle(recipe);
            toast(fav ? L('Sevimlilardan olindi', 'Убрано из избранного', 'Removed from favourites') : L('Sevimlilarga qoʻshildi', 'Добавлено в избранное', 'Added to favourites'));
          }}
        />
      </CtaWrap>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderBottomLeftRadius: 40,
    borderBottomRightRadius: 40,
  },
  ring: {
    position: 'absolute',
    width: 520,
    height: 520,
    borderRadius: 260,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(125,194,67,0.45)',
  },
  ring2: {
    position: 'absolute',
    width: 360,
    height: 360,
    borderRadius: 180,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  h1: { fontFamily: fonts.display, fontSize: 28, color: colors.fg },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.fg2,
    marginTop: 8,
  },
  stats: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 20 },
  stat: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
  },
  statV: { fontFamily: fonts.display, fontSize: 20, color: colors.brandDark },
  statL: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  q: {
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.fg,
    marginTop: 20,
  },
  stars: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
});
