import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, fonts, radius, shadow } from '../theme';
import { useT } from '../i18n';
import { Icon, type IconName } from './Icon';

type BtnVariant = 'primary' | 'lime' | 'secondary' | 'ghost' | 'white' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  iconRight,
  disabled,
  loading,
  small,
  style,
  testID,
  onLongPress,
  accessibilityLabel,
}: {
  title?: string;
  onPress?: PressableProps['onPress'];
  onLongPress?: PressableProps['onLongPress'];
  accessibilityLabel?: string;
  variant?: BtnVariant;
  icon?: IconName;
  iconRight?: IconName;
  disabled?: boolean;
  loading?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const v = BTN[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSm,
        { backgroundColor: v.bg },
        v.border && { borderWidth: 1.5, borderColor: colors.line },
        (disabled || loading) && { opacity: loading ? 0.7 : 0.38 },
        pressed && { transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={20} color={v.fg} />}
          {title ? <Text style={[styles.btnText, small && { fontSize: 14 }, { color: v.fg }]}>{title}</Text> : null}
          {iconRight && <Icon name={iconRight} size={20} color={v.fg} />}
        </>
      )}
    </Pressable>
  );
}

const BTN: Record<BtnVariant, { bg: string; fg: string; border?: boolean }> = {
  primary: { bg: colors.brand, fg: '#fff' },
  lime: { bg: colors.limeStrong, fg: '#fff' },
  secondary: { bg: '#fff', fg: colors.fg, border: true },
  ghost: { bg: 'transparent', fg: colors.brand },
  white: { bg: '#fff', fg: colors.brandDark },
  danger: { bg: colors.redBg, fg: colors.red },
};

export function IconButton({
  icon,
  onPress,
  label,
  surface = 'solid',
  color,
  children,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  surface?: 'solid' | 'glass' | 'none';
  color?: string;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={[styles.iconBtn, surface === 'solid' && { backgroundColor: '#fff', ...shadow.hairline }, surface === 'glass' && { backgroundColor: 'rgba(255,255,255,0.14)' }]}
    >
      <Icon name={icon} color={color ?? (surface === 'glass' ? '#fff' : colors.fg)} />
      {children}
    </Pressable>
  );
}

export function Header({ title, right, noBack, onBack }: { title?: string; right?: ReactNode; noBack?: boolean; onBack?: () => void }) {
  const router = useRouter();
  const { t } = useT();
  return (
    <View style={styles.hdr}>
      {noBack ? (
        <View style={{ width: 44 }} />
      ) : (
        <IconButton icon="back" label={t('common.back')} onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
      )}
      <Text style={styles.hdrTitle} numberOfLines={1}>
        {title}
      </Text>
      {right ?? <View style={{ width: 44 }} />}
    </View>
  );
}

export function H1({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h1, style]}>{children}</Text>;
}

export function Sub({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.sub, style]}>{children}</Text>;
}

export function Card({ children, style, padded }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[styles.card, padded && { padding: 16 }, style]}>{children}</View>;
}

type Tone = 'default' | 'warn' | 'red' | 'gray' | 'ai';
const TAG: Record<Tone, { bg: string; fg: string }> = {
  default: { bg: colors.lime50, fg: colors.brand },
  warn: { bg: colors.warnBg, fg: colors.warn },
  red: { bg: colors.redBg, fg: colors.red },
  gray: { bg: '#EEF1EE', fg: colors.fg2 },
  ai: { bg: colors.aiBg, fg: colors.ai },
};

export function Tag({ children, tone = 'default', icon, style }: { children: ReactNode; tone?: Tone; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  const t = TAG[tone];
  return (
    <View style={[styles.tag, { backgroundColor: t.bg }, style]}>
      {icon && <Icon name={icon} size={13} color={t.fg} />}
      <Text style={[styles.tagText, { color: t.fg }]}>{children}</Text>
    </View>
  );
}

const NOTE: Record<'default' | 'warn' | 'red', { bg: string; fg: string }> = {
  default: { bg: colors.lime50, fg: colors.brandDark },
  warn: { bg: colors.warnBg, fg: '#6B3F00' },
  red: { bg: colors.redBg, fg: '#8E2626' },
};

export function Note({ children, icon = 'info', tone = 'default', style }: { children: ReactNode; icon?: IconName; tone?: keyof typeof NOTE; style?: StyleProp<ViewStyle> }) {
  const n = NOTE[tone];
  return (
    <View style={[styles.note, { backgroundColor: n.bg }, style]}>
      <Icon name={icon} size={18} color={n.fg} />
      <Text style={[styles.noteText, { color: n.fg }]}>{children}</Text>
    </View>
  );
}

export function Chip({ label, on, onPress, alert, icon }: { label: string; on?: boolean; onPress?: () => void; alert?: boolean; icon?: IconName }) {
  const bg = on ? (alert ? colors.red : colors.brand) : '#fff';
  const fg = on ? '#fff' : colors.fg;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: !!on }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: bg }, !on && { borderWidth: 1.5, borderColor: colors.line }]}
    >
      {on ? <Icon name="check" size={16} strokeWidth={2.4} color={fg} /> : icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Text style={[styles.chipText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={styles.seg}>
      {options.map(([k, label]) => (
        <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: value === k }} onPress={() => onChange(k)} style={[styles.segBtn, value === k && styles.segOn]}>
          <Text style={[styles.segText, value === k && { color: colors.fg }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Radio({ on }: { on: boolean }) {
  return <View style={[styles.radio, on && { borderColor: colors.brand }]}>{on && <View style={styles.radioDot} />}</View>;
}

export function Progress({ steps, current }: { steps: number; current: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: steps }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < current ? colors.brand : colors.line }} />
      ))}
    </View>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.secT}>
      <Text style={styles.secTitle}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={styles.secAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  btn: {
    height: 56,
    borderRadius: radius.btn,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    alignSelf: 'stretch',
    paddingHorizontal: 18,
  },
  btnSm: { height: 44, borderRadius: 13, alignSelf: 'auto', paddingHorizontal: 16 },
  btnText: { fontFamily: fonts.semibold, fontSize: 16 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  hdr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8, minHeight: 60 },
  hdrTitle: { flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 17, color: colors.fg },
  h1: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: colors.fg },
  sub: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.fg2, marginTop: 8 },
  card: { backgroundColor: colors.card, borderRadius: radius.card, ...shadow.hairline },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  tagText: { fontFamily: fonts.semibold, fontSize: 12 },
  note: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14 },
  noteText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 15, borderRadius: 999 },
  chipText: { fontFamily: fonts.medium, fontSize: 14 },
  seg: { flexDirection: 'row', backgroundColor: colors.segBg, borderRadius: 14, padding: 4 },
  segBtn: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#C7D1C8', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.brand },
  secT: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 12 },
  secTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.fg },
  secAction: { fontFamily: fonts.semibold, fontSize: 13, color: colors.limeDark },
});
