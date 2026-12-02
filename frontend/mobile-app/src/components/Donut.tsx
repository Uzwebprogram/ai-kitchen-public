import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { colors } from '../theme';

export type Slice = { value: number; color: string };

/** Ring chart: slices go clockwise from the top; an empty or all-zero chart shows the grey track only. */
export function Donut({ slices, size, stroke, children, track = colors.segBg }: { slices: Slice[]; size: number; stroke: number; children?: ReactNode; track?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
  let offset = 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {total > 0 &&
            slices.map((s, i) => {
              const len = (Math.max(0, s.value) / total) * c;
              const el = (
                <Circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  stroke={s.color}
                  strokeWidth={stroke}
                  fill="none"
                  strokeDasharray={`${len} ${c - len}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })}
        </G>
      </Svg>
      {children ? <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View> : null}
    </View>
  );
}

/** Macro colours used by every nutrition chart. */
export const MACRO = { protein: '#2A6A50', carbs: '#7DC243', fat: '#F0B23C' } as const;

/** Energy from each macro (4 / 4 / 9 kcal per gram), for the split of a ring. */
export const macroSlices = (n: { protein_g: number | null; carbs_g: number | null; fat_g: number | null }): Slice[] => [
  { value: (n.protein_g ?? 0) * 4, color: MACRO.protein },
  { value: (n.carbs_g ?? 0) * 4, color: MACRO.carbs },
  { value: (n.fat_g ?? 0) * 9, color: MACRO.fat },
];

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
