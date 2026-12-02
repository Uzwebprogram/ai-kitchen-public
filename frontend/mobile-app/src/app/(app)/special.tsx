import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plate, type DishKey } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { Button, IconButton, Tag } from '../../components/ui';
import { DISHES, WHEEL } from '../../data/prototype.generated';
import { colors, fonts, shadow } from '../../theme';
import { useT } from '../../i18n';

// Geometry from the prototype's "Bugungi maxsus" wheel (390×844 frame).
const N = WHEEL.length;
const STEP = 360 / N;
const R = 232;
const PLATE = 108;
const ACTIVE_SCALE = 1.86;
const DURATION = 950;
const EASE = Easing.bezier(0.62, 0, 0.24, 1);
const AUTO_MS = 3200;
const IDLE_MS = 6000;
const BIG = 10000; // interpolation range in turns

const mod = (n: number) => ((n % N) + N) % N;

export default function Special() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, td } = useT();
  const [turn, setTurn] = useState(0);
  const [pillKey, setPillKey] = useState<number>(0);
  const turnAnim = useRef(new Animated.Value(0)).current;
  const scales = useRef(WHEEL.map((_, i) => new Animated.Value(i === 0 ? ACTIVE_SCALE : 1))).current;
  const pill = useRef(new Animated.Value(1)).current;
  const idleUntil = useRef(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  const active = mod(turn);
  const key = WHEEL[active] as DishKey;
  const dish = DISHES[key];

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const duration = reduceMotion ? 0 : DURATION;
    Animated.parallel([
      Animated.timing(turnAnim, {
        toValue: turn,
        duration,
        easing: EASE,
        useNativeDriver: true,
      }),
      ...scales.map((s, i) =>
        Animated.timing(s, {
          toValue: i === active ? ACTIVE_SCALE : 1,
          duration,
          easing: EASE,
          useNativeDriver: true,
        }),
      ),
    ]).start();
    Animated.timing(pill, {
      toValue: 0,
      duration: reduceMotion ? 0 : 300,
      useNativeDriver: true,
    }).start(() => {
      setPillKey(active);
      Animated.timing(pill, {
        toValue: 1,
        duration: reduceMotion ? 0 : 300,
        useNativeDriver: true,
      }).start();
    });
  }, [turn, active, reduceMotion, turnAnim, scales, pill]);

  useEffect(() => {
    if (reduceMotion) return;
    const t = setInterval(() => {
      if (Date.now() >= idleUntil.current) setTurn((v) => v + 1);
    }, AUTO_MS);
    return () => clearInterval(t);
  }, [reduceMotion]);

  const move = useCallback((d: number) => {
    idleUntil.current = Date.now() + IDLE_MS;
    setTurn((v) => v + d);
  }, []);

  const goTo = useCallback(
    (i: number) => {
      if (i === mod(turn)) {
        router.push({ pathname: '/recipe/[id]', params: { id: WHEEL[i] } });
        return;
      }
      idleUntil.current = Date.now() + IDLE_MS;
      setTurn((v) => {
        let diff = mod(i - v);
        if (diff > N / 2) diff -= N;
        return v + diff;
      });
    },
    [turn, router],
  );

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 12 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dy) > 30) move(g.dy < 0 ? 1 : -1);
      },
    }),
  ).current;

  const wheelRotate = turnAnim.interpolate({
    inputRange: [-BIG, BIG],
    outputRange: [`${BIG * STEP}deg`, `${-BIG * STEP}deg`],
  });

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', overflow: 'hidden' }} {...pan.panHandlers}>
      <View style={[styles.back, { top: insets.top + 8 }]}>
        <IconButton icon="back" label={t('common.back')} onPress={() => router.back()} />
      </View>
      <View style={[styles.title, { top: insets.top + 16 }]} accessibilityRole="header">
        <Text style={styles.titleText}>{t('special.title')}</Text>
        <Text style={styles.titleSmall}>{t('special.sub', { n: N })}</Text>
      </View>

      <Animated.View style={[styles.wheel, { top: insets.top + 360, transform: [{ rotate: wheelRotate }] }]}>
        <View style={styles.disc} />
        <View style={styles.ring} />
        <View style={styles.ring2} />
        {WHEEL.map((k, i) => {
          const ang = i * STEP;
          const counter = turnAnim.interpolate({
            inputRange: [-BIG, BIG],
            outputRange: [`${-ang - BIG * STEP}deg`, `${-ang + BIG * STEP}deg`],
          });
          return (
            <View
              key={k}
              style={[
                styles.wp,
                {
                  zIndex: i === active ? 3 : 1,
                  transform: [{ rotate: `${ang}deg` }, { translateX: R }],
                },
              ]}
            >
              <Pressable accessibilityRole="button" accessibilityLabel={td(DISHES[k as DishKey].n)} onPress={() => goTo(i)}>
                <Animated.View
                  style={{
                    transform: [{ rotate: counter }, { scale: scales[i] }],
                  }}
                >
                  <Plate dish={k as DishKey} size={PLATE} />
                </Animated.View>
              </Pressable>
            </View>
          );
        })}
      </Animated.View>

      <Animated.View style={[styles.pill, { top: insets.top + 340, opacity: pill }]}>
        <Text style={styles.pillText}>{td(DISHES[WHEEL[pillKey] as DishKey].n)}</Text>
      </Animated.View>

      <View style={[styles.dots, { top: insets.top + 268 }]}>
        {WHEEL.map((k, i) => (
          <View key={k} style={[styles.dotI, i === active && styles.dotOn]} />
        ))}
      </View>

      <View style={[styles.info, { bottom: insets.bottom + 20 }]}>
        <Text style={styles.infoH} accessibilityLiveRegion="polite">
          {td(dish.n)}
        </Text>
        <View style={styles.meta}>
          <Tag icon="clock">{`${dish.t} ${t('common.min')}`}</Tag>
          <Tag tone="gray">{td(dish.lvl)}</Tag>
          <Tag tone="gray" icon="flame">{`~${dish.kcal} kkal`}</Tag>
        </View>
        <View style={styles.acts}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable style={styles.arrow} onPress={() => move(-1)} accessibilityLabel={t('special.prev')}>
              <Icon name="up" color={colors.brand} />
            </Pressable>
            <Pressable style={styles.arrow} onPress={() => move(1)} accessibilityLabel={t('special.next')}>
              <Icon name="down" color={colors.brand} />
            </Pressable>
          </View>
          <Button title={t('special.open')} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: key } })} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { position: 'absolute', left: 14, zIndex: 5 },
  title: { position: 'absolute', right: 22, zIndex: 3, alignItems: 'flex-end' },
  titleText: {
    fontFamily: fonts.displayBold,
    fontSize: 36,
    lineHeight: 38,
    color: colors.brandDark,
    textAlign: 'right',
    letterSpacing: -0.7,
  },
  titleSmall: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 8,
  },
  wheel: { position: 'absolute', left: -46, width: 0, height: 0 },
  disc: {
    position: 'absolute',
    width: 600,
    height: 600,
    left: -300,
    top: -300,
    borderRadius: 300,
    backgroundColor: colors.brand,
    ...shadow.card,
  },
  ring: {
    position: 'absolute',
    width: 490,
    height: 490,
    left: -245,
    top: -245,
    borderRadius: 245,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(125,194,67,0.55)',
  },
  ring2: {
    position: 'absolute',
    width: 300,
    height: 300,
    left: -150,
    top: -150,
    borderRadius: 150,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  wp: {
    position: 'absolute',
    left: -PLATE / 2,
    top: -PLATE / 2,
    width: PLATE,
    height: PLATE,
  },
  pill: {
    position: 'absolute',
    left: 14,
    zIndex: 4,
    maxWidth: 110,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    ...shadow.card,
  },
  pillText: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 16,
    color: colors.brandDark,
  },
  dots: { position: 'absolute', right: 20, gap: 6, zIndex: 3 },
  dotI: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#C9D3C9' },
  dotOn: { height: 20, backgroundColor: colors.brand },
  info: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 6,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 18,
    ...shadow.card,
  },
  infoH: { fontFamily: fonts.display, fontSize: 22, color: colors.fg },
  meta: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  acts: { flexDirection: 'row', gap: 10, marginTop: 16, alignItems: 'center' },
  arrow: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
