import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Path, RadialGradient, Stop } from 'react-native-svg';

/**
 * Soft, rounded food characters for onboarding screens: shaded with radial gradients
 * to read as 3D, simple smiling faces and rosy cheeks. Purely decorative.
 */

function Face({ cx, cy, s = 1, look = 0 }: { cx: number; cy: number; s?: number; look?: number }) {
  const ex = 15 * s;
  return (
    <G>
      {/* eyes */}
      <Ellipse cx={cx - ex + look} cy={cy} rx={4.6 * s} ry={6 * s} fill="#1B2A22" />
      <Ellipse cx={cx + ex + look} cy={cy} rx={4.6 * s} ry={6 * s} fill="#1B2A22" />
      <Circle cx={cx - ex + look + 1.6 * s} cy={cy - 2.2 * s} r={1.7 * s} fill="#fff" />
      <Circle cx={cx + ex + look + 1.6 * s} cy={cy - 2.2 * s} r={1.7 * s} fill="#fff" />
      {/* cheeks */}
      <Ellipse cx={cx - ex - 8 * s} cy={cy + 11 * s} rx={7 * s} ry={4.2 * s} fill="#FFA3A3" opacity={0.75} />
      <Ellipse cx={cx + ex + 8 * s} cy={cy + 11 * s} rx={7 * s} ry={4.2 * s} fill="#FFA3A3" opacity={0.75} />
      {/* smile */}
      <Path
        d={`M ${cx - 7 * s + look} ${cy + 9 * s} Q ${cx + look} ${cy + 17 * s} ${cx + 7 * s + look} ${cy + 9 * s}`}
        stroke="#1B2A22"
        strokeWidth={2.6 * s}
        strokeLinecap="round"
        fill="none"
      />
    </G>
  );
}

export function TomatoBuddy({ size = 150 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 160 160">
      <Defs>
        <RadialGradient id="tb" cx="38%" cy="32%" r="75%">
          <Stop offset="0" stopColor="#FF8F7A" />
          <Stop offset="0.55" stopColor="#F2533F" />
          <Stop offset="1" stopColor="#C8372A" />
        </RadialGradient>
        <RadialGradient id="tl" cx="45%" cy="35%" r="70%">
          <Stop offset="0" stopColor="#9BD56A" />
          <Stop offset="1" stopColor="#4E8F22" />
        </RadialGradient>
      </Defs>
      <Ellipse cx="80" cy="96" rx="64" ry="58" fill="url(#tb)" />
      <Ellipse cx="56" cy="66" rx="18" ry="11" fill="#fff" opacity={0.35} transform="rotate(-25 56 66)" />
      <Path d="M80 44 l10 -12 l4 14 l14 -4 l-8 12 l12 6 l-16 2 l-6 10 l-6 -10 l-16 -2 l12 -6 l-8 -12 l14 4 z" fill="url(#tl)" />
      <Path d="M80 40 q2 -14 10 -20" stroke="#4E8F22" strokeWidth="5" strokeLinecap="round" fill="none" />
      <Face cx={82} cy={98} s={1.15} look={4} />
    </Svg>
  );
}

export function EggBuddy({ size = 140 }: { size?: number }) {
  return (
    <Svg width={size} height={size * 1.15} viewBox="0 0 140 160">
      <Defs>
        <RadialGradient id="eb" cx="35%" cy="30%" r="80%">
          <Stop offset="0" stopColor="#FFFDF7" />
          <Stop offset="0.6" stopColor="#FFF0D6" />
          <Stop offset="1" stopColor="#EED3A6" />
        </RadialGradient>
      </Defs>
      <Path d="M70 10 C 112 10 130 78 128 106 C 126 140 100 156 70 156 C 40 156 14 140 12 106 C 10 78 28 10 70 10 Z" fill="url(#eb)" />
      <Ellipse cx="48" cy="48" rx="14" ry="20" fill="#fff" opacity={0.7} transform="rotate(20 48 48)" />
      <Face cx={64} cy={98} s={1.05} look={-4} />
    </Svg>
  );
}

export function SproutBuddy({ size = 170 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 180 180">
      <Defs>
        <RadialGradient id="sb" cx="40%" cy="30%" r="80%">
          <Stop offset="0" stopColor="#C9EC9F" />
          <Stop offset="0.55" stopColor="#8DCB55" />
          <Stop offset="1" stopColor="#5E9E31" />
        </RadialGradient>
        <RadialGradient id="sl" cx="40%" cy="40%" r="70%">
          <Stop offset="0" stopColor="#A8DF77" />
          <Stop offset="1" stopColor="#3F7F1E" />
        </RadialGradient>
      </Defs>
      {/* sprout */}
      <Path d="M90 58 C 90 40 92 30 96 22" stroke="#3F7F1E" strokeWidth="5" strokeLinecap="round" fill="none" />
      <Path d="M95 26 C 104 8 128 8 134 16 C 126 30 106 34 95 26 Z" fill="url(#sl)" />
      <Path d="M93 30 C 84 14 64 14 58 22 C 66 34 84 36 93 30 Z" fill="url(#sl)" />
      {/* body */}
      <Path d="M90 52 C 146 52 170 96 170 140 C 170 176 130 180 90 180 C 50 180 10 176 10 140 C 10 96 34 52 90 52 Z" fill="url(#sb)" />
      <Ellipse cx="62" cy="84" rx="20" ry="12" fill="#fff" opacity={0.4} transform="rotate(-25 62 84)" />
      <Face cx={90} cy={118} s={1.25} />
    </Svg>
  );
}

/** Gentle floating loop; still when the person asked for reduced motion. */
export function Bob({ children, style, delay = 0, amount = 6, rotate = 0 }: { children: React.ReactNode; style?: ViewStyle; delay?: number; amount?: number; rotate?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 1800, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [v, delay]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [0, -amount] });
  const r = v.interpolate({ inputRange: [0, 1], outputRange: [`${rotate}deg`, `${rotate + 3}deg`] });
  return (
    <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[style, { transform: [{ translateY }, { rotate: r }] }]}>
      {children}
    </Animated.View>
  );
}
