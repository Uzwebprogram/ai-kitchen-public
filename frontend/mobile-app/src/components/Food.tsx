import { Image, StyleSheet, View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { DISHES, IMG, PRODUCE, SVG, FRYER } from '../data/prototype.generated';

export type DishKey = keyof typeof DISHES;
export type ProduceKey = keyof typeof PRODUCE;

/** Round plate with a dish: vector illustration where the prototype has one, photo otherwise. */
export function Plate({ dish, size, style }: { dish: DishKey; size: number; style?: ViewStyle }) {
  const svg = (SVG as Record<string, string>)[dish];
  const img = (IMG as Record<string, string>)[dish];
  return (
    <View style={[styles.plate, { width: size, height: size, borderRadius: size / 2 }, style]}>
      {svg ? (
        <SvgXml xml={svg} width={size} height={size} />
      ) : (
        <Image source={{ uri: img }} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(3, size / 22), borderColor: '#fff' }} />
      )}
    </View>
  );
}

export function Produce({ name, size = 36 }: { name: ProduceKey; size?: number }) {
  return <SvgXml xml={PRODUCE[name]} width={size} height={size} />;
}

export function Fryer({ width = 150 }: { width?: number }) {
  return <SvgXml xml={FRYER} width={width} height={width * 1.1} />;
}

const styles = StyleSheet.create({
  plate: {
    shadowColor: '#10281C',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
});
