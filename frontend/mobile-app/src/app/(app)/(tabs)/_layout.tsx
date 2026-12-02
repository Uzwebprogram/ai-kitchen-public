import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Icon, type IconName } from '../../../components/Icon';
import { useT } from '../../../i18n';
import type { StringKey } from '../../../i18n/strings';
import { colors, fonts } from '../../../theme';

// Five slots; the scanner sits in the middle and opens its own screen.
type Slot = { route?: string; icon: IconName; label: StringKey };
const SLOTS: Slot[] = [
  { route: 'index', icon: 'home', label: 'tab.home' },
  { route: 'catalog', icon: 'grid', label: 'tab.catalog' },
  { icon: 'scan', label: 'tab.scan' },
  { route: 'saved', icon: 'heart', label: 'tab.saved' },
  { route: 'profile', icon: 'user', label: 'tab.profile' },
];

const BAR = 66; // bar height above the safe-area inset
const BUBBLE = 50;
const LIFT = 20; // how far the bubble rises above the bar edge
const SIDE = 20; // inner side padding; with NW + CORNER below the edge notches still clear the corners
const CORNER = 14;
// Notch: symmetric U, half-width NW, depth ND; the same shape at every tab.
const NW = 40;
const FADE = 36; // height of the fade above the bar
const ND = 36;

/**
 * White bar with rounded top corners and a curved notch under a floating brand bubble;
 * the notch and the bubble spring to the active tab. The top contour (corners + notch)
 * gets a hairline and a soft shadow that follow the same shape, so the edge reads on
 * white lists and on dark cards alike.
 */
function topEdge(w: number, c: number) {
  const k = NW * 0.62;
  return (
    `M0 ${CORNER} Q0 0 ${CORNER} 0 H${c - NW} ` +
    `C${c - NW + 10} 0 ${c - k} ${ND} ${c} ${ND} C${c + k} ${ND} ${c + NW - 10} 0 ${c + NW} 0 ` +
    `H${w - CORNER} Q${w} 0 ${w} ${CORNER}`
  );
}
const barPath = (w: number, h: number, c: number) => `${topEdge(w, c)} V${h} H0 Z`;

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { t } = useT();
  const slotW = (width - SIDE * 2) / SLOTS.length;
  const activeRoute = state.routes[state.index]?.name;
  const activeSlot = Math.max(
    0,
    SLOTS.findIndex((s) => s.route === activeRoute),
  );
  const centre = (i: number) => SIDE + slotW * i + slotW / 2;

  const x = useRef(new Animated.Value(centre(activeSlot))).current;
  // The SVG path is redrawn from the spring's value (JS driver) so corners stay put
  // while the notch moves.
  const [cx, setCx] = useState(centre(activeSlot));
  useEffect(() => {
    const id = x.addListener(({ value }) => setCx(value));
    return () => x.removeListener(id);
  }, [x]);
  const pop = useRef(new Animated.Value(1)).current;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduce)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (reduce) {
      x.setValue(centre(activeSlot));
      return;
    }
    Animated.spring(x, {
      toValue: centre(activeSlot),
      useNativeDriver: false,
      damping: 16,
      stiffness: 170,
      mass: 0.9,
    }).start();
    pop.setValue(0.6);
    Animated.spring(pop, {
      toValue: 1,
      useNativeDriver: false,
      damping: 9,
      stiffness: 220,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlot, reduce, slotW]);

  const h = BAR + insets.bottom;
  const active = SLOTS[activeSlot];

  return (
    <View style={[styles.wrap, { height: h }]}>
      {/* Soft fade so page content eases out above the bar and does not collide with the bubble */}
      <Svg pointerEvents="none" width={width} height={FADE + ND} style={{ position: 'absolute', left: 0, top: -FADE }}>
        <Defs>
          <LinearGradient id="tabFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0.92} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={FADE + ND} fill="url(#tabFade)" />
      </Svg>
      <View style={styles.shape} pointerEvents="none">
        <Svg width={width} height={h}>
          <Path d={barPath(width, h, cx)} fill="#fff" />
          <Path d={topEdge(width, cx)} fill="none" stroke={colors.line} strokeWidth={1} />
        </Svg>
      </View>

      {/* floating bubble with the active icon */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bubble,
          {
            transform: [{ translateX: Animated.subtract(x, BUBBLE / 2) }, { scale: pop }],
          },
        ]}
      >
        <Icon name={active.icon} size={24} strokeWidth={2.2} color={colors.lime} />
      </Animated.View>

      <View style={[styles.row, { paddingBottom: insets.bottom, paddingHorizontal: SIDE }]}>
        {SLOTS.map((s, i) => {
          const on = i === activeSlot;
          const isScan = !s.route;
          return (
            <Pressable
              key={s.label}
              accessibilityRole={isScan ? 'button' : 'tab'}
              accessibilityState={isScan ? undefined : { selected: on }}
              accessibilityLabel={t(s.label)}
              onPress={() => {
                if (isScan) return router.push('/scan');
                const r = state.routes.find((rr) => rr.name === s.route);
                if (r && !on) navigateToTab(r.key);
              }}
              style={styles.slot}
            >
              <View style={[styles.iconBox, on && { opacity: 0 }]}>
                {isScan ? (
                  <View style={styles.scanDot}>
                    <Icon name="scan" size={18} strokeWidth={2.2} color="#fff" />
                  </View>
                ) : (
                  <Icon name={s.icon} size={22} color={colors.fg3} />
                )}
              </View>
              <Text numberOfLines={1} style={[styles.label, on && styles.labelOn]}>
                {t(s.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
      }}
      tabBar={(p) => <TabBar {...p} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="catalog" />
      <Tabs.Screen name="saved" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // Floats over the screen so page content shows through the notch. No shadow on the bar:
  // it would tint the notch and draw a seam; only the bubble casts one.
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  // iOS draws the shadow from the SVG's alpha, so it follows the corners and the notch.
  shape: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    shadowColor: '#143728',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
  },
  bubble: {
    position: 'absolute',
    left: 0,
    top: -LIFT,
    width: BUBBLE,
    height: BUBBLE,
    borderRadius: BUBBLE / 2,
    backgroundColor: colors.brand,
    borderWidth: 3,
    borderColor: '#fff', // keeps the bubble readable over dark cards seen through the notch
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.brandDark,
    shadowOpacity: 0.22,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  row: { flex: 1, flexDirection: 'row' },
  slot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 8,
  },
  iconBox: {
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  scanDot: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.limeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.fg3 },
  labelOn: { fontFamily: fonts.bold, color: colors.brand },
});
