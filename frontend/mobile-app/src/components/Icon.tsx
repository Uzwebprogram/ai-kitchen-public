import Svg, { Path } from 'react-native-svg';
import { SvgXml } from 'react-native-svg';
import { P, G_ICON, A_ICON, T_ICON } from '../data/prototype.generated';

export type IconName = keyof typeof P;

type Props = { name: IconName; size?: number; color?: string; strokeWidth?: number; filled?: boolean };

/** Line icons from the prototype (24×24, round caps). */
export function Icon({ name, size = 22, color = 'currentColor', strokeWidth = 1.9, filled = false }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path d={P[name]} fill={filled ? color : 'none'} stroke={filled ? 'none' : color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const BRAND_ICONS = { google: G_ICON, apple: A_ICON, telegram: T_ICON } as const;

export function BrandIcon({ name, size = 22 }: { name: keyof typeof BRAND_ICONS; size?: number }) {
  return <SvgXml xml={BRAND_ICONS[name]} width={size} height={size} />;
}
