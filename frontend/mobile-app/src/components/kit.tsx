import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';
import { Icon, type IconName } from './Icon';

/** Sticky bottom action area from the prototype (.cta-wrap). */
export function CtaWrap({ children, style, bg = colors.bg, row }: { children: ReactNode; style?: StyleProp<ViewStyle>; bg?: string; row?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        { paddingHorizontal: 20, paddingTop: 14, paddingBottom: Math.max(insets.bottom, 14) + 8, gap: 8, backgroundColor: bg },
        row && { flexDirection: 'row', alignItems: 'center' },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Card whose rows are separated by hairlines (.card > .row + .row). */
export function RowCard({ children, style }: { children: ReactNode[]; style?: StyleProp<ViewStyle> }) {
  const kids = children.filter(Boolean);
  return (
    <View style={[styles.card, style]}>
      {kids.map((c, i) => (
        <View key={i} style={i > 0 ? styles.line : undefined}>
          {c}
        </View>
      ))}
    </View>
  );
}

export function Row({
  icon,
  left,
  title,
  sub,
  right,
  onPress,
  chevron,
  iconTone,
}: {
  icon?: IconName;
  left?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  iconTone?: { bg: string; fg: string };
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.row} accessibilityRole={onPress ? 'button' : undefined}>
      {left ??
        (icon ? (
          <View style={[styles.mIc, iconTone && { backgroundColor: iconTone.bg }]}>
            <Icon name={icon} size={20} color={iconTone?.fg ?? colors.brand} />
          </View>
        ) : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof title === 'string' ? <Text style={styles.rowT}>{title}</Text> : title}
        {sub ? typeof sub === 'string' ? <Text style={styles.rowS}>{sub}</Text> : sub : null}
      </View>
      {right}
      {chevron && <Icon name="chev" size={18} color={colors.fg3} />}
    </Pressable>
  );
}

export function MIc({ icon, bg = colors.lime50, fg = colors.brand, size = 42 }: { icon: IconName; bg?: string; fg?: string; size?: number }) {
  return (
    <View style={[styles.mIc, { backgroundColor: bg, width: size, height: size }]}>
      <Icon name={icon} size={size * 0.5} color={fg} />
    </View>
  );
}

export function Check({ on }: { on: boolean }) {
  return <View style={[styles.chk, on && styles.chkOn]}>{on && <Icon name="check" size={15} strokeWidth={3} color="#fff" />}</View>;
}

/** Pulsing state label (.state-pill). */
export function StatePill({ children, warn }: { children: ReactNode; warn?: boolean }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([Animated.timing(v, { toValue: 0.3, duration: 700, useNativeDriver: true }), Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true })]),
    );
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Animated.View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: warn ? '#F2A93B' : colors.lime, opacity: v }} />
      <Text style={[styles.state, warn && { color: colors.warn }]}>{children}</Text>
    </View>
  );
}

export function Timer({ label, value, expired, right }: { label: string; value: string; expired?: boolean; right?: ReactNode }) {
  return (
    <View style={[styles.timer, expired && { backgroundColor: colors.redBg }]}>
      <View style={[styles.mIc, { backgroundColor: '#fff' }]}>
        <Icon name="timer" color={expired ? colors.red : colors.brand} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.timerS}>{label}</Text>
        <Text style={[styles.timerB, expired && { color: colors.red }]}>{value}</Text>
      </View>
      {right}
    </View>
  );
}

/** Live countdown mm:ss from a fixed end time. */
export function useCountdown(seconds: number) {
  const end = useRef(Date.now() + seconds * 1000).current;
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [end]);
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}

/** Voice level bars (.wave). */
export function Wave({ label }: { label: string }) {
  const bars = [14, 26, 18, 34, 22, 30, 16, 28, 12, 24];
  const anims = useRef(bars.map(() => new Animated.Value(1))).current;
  useEffect(() => {
    const loops = anims.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 90),
          Animated.timing(a, { toValue: 0.35, duration: 500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(a, { toValue: 1, duration: 500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);
  return (
    <View style={styles.wave}>
      {bars.map((h, i) => (
        <Animated.View key={i} style={{ width: 3, height: h, borderRadius: 2, backgroundColor: colors.brand, transform: [{ scaleY: anims[i] }] }} />
      ))}
      <Text style={styles.waveText}>{label}</Text>
    </View>
  );
}

// Toast (.toast): dark green banner under the status bar.
const ToastCtx = createContext<(t: string, kind?: 'error') => void>(() => undefined);
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const v = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback(
    (t: string, kind?: 'error') => {
      setText(t);
      setErr(kind === 'error');
      clearTimeout(timer.current);
      Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: true }).start();
      timer.current = setTimeout(() => Animated.timing(v, { toValue: 0, duration: 220, useNativeDriver: true }).start(), 2000);
    },
    [v],
  );
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {text && (
        <Animated.View
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={[styles.toast, { top: insets.top + 8, opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] }]}
        >
          <Icon name={err ? 'alert' : 'check'} size={18} color={err ? '#FF9B8A' : colors.lime} strokeWidth={2.4} />
          <Text style={styles.toastText}>{text}</Text>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export const kit = StyleSheet.create({
  pad: { paddingHorizontal: 20 },
  lbl: { fontFamily: fonts.semibold, fontSize: 13, color: colors.fg2, marginBottom: 8, marginLeft: 2 },
  h2: { fontFamily: fonts.display, fontSize: 24, color: colors.fg, letterSpacing: -0.3 },
  p: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.fg2 },
  small: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, color: colors.fg3 },
  b: { fontFamily: fonts.semibold, color: colors.fg },
});

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 20, shadowColor: '#13261D', shadowOpacity: 0.08, shadowRadius: 0, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowT: { fontFamily: fonts.medium, fontSize: 15, color: colors.fg },
  rowS: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2, marginTop: 2 },
  mIc: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.lime50, alignItems: 'center', justifyContent: 'center' },
  chk: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: '#C7D1C8', alignItems: 'center', justifyContent: 'center' },
  chkOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  state: { fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: colors.limeDark },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.lime50, marginTop: 14 },
  timerS: { fontFamily: fonts.regular, fontSize: 12, color: colors.fg2 },
  timerB: { fontFamily: fonts.display, fontSize: 24, color: colors.brandDark, fontVariant: ['tabular-nums'] },
  wave: { flex: 1, height: 52, borderRadius: 16, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 14 },
  waveText: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2, marginLeft: 8 },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.brandDark,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    zIndex: 100,
  },
  toastText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: '#fff' },
});
