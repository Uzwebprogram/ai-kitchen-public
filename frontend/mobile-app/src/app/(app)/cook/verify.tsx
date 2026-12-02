import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { StatePill } from '../../../components/kit';
import { Button, IconButton, Note } from '../../../components/ui';
import { useLightStatusBar } from '../../../components/useStatusBar';
import { SVG } from '../../../data/prototype.generated';
import { useL } from '../../../i18n';
import { useCook } from '../../../state/cook';
import { dishKey } from '../../../data/dish';
import { colors, fonts } from '../../../theme';

/** Low-confidence frame check (prototype: verify). */
export default function Verify() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const { recipe } = useCook();
  const svg = (SVG as Record<string, string>)[dishKey(recipe?.image ?? 'plov')] ?? SVG.plov;
  useLightStatusBar();
  return (
    <View style={{ flex: 1, backgroundColor: '#0E1712' }}>
      <View style={[styles.cam, { height: 400 + insets.top - 20 }]}>
        <View
          style={{
            position: 'absolute',
            alignSelf: 'center',
            top: insets.top + 60,
            opacity: 0.45,
          }}
        >
          <SvgXml xml={svg} width={300} height={300} />
        </View>
        <View style={styles.fog} />
        <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
          <IconButton icon="back" label={L('Orqaga', 'Назад', 'Back')} surface="glass" onPress={() => router.back()} />
          <Text style={styles.ttl}>{L('Tekshiruv', 'Проверка', 'Check')}</Text>
          <View style={{ width: 44 }} />
        </View>
        <View style={[styles.det, { top: insets.top + 100 }]}>
          <Text style={styles.detLabel}>{L('Ishonch past · 41%', 'Низкая уверенность · 41%', 'Low confidence · 41%')}</Text>
        </View>
      </View>
      <ScrollView
        style={styles.sheet}
        contentContainerStyle={{
          padding: 20,
          paddingTop: 22,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <StatePill warn>{L('Tekshiruv', 'Проверка', 'Check')}</StatePill>
        <Text style={styles.h2}>{L('Kadr aniq emas', 'Кадр нечёткий', 'The frame is unclear')}</Text>
        <Text style={styles.p}>
          {L(
            'Bugʻ tufayli zirvak koʻrinmayapti. Qozonni biroz yuqoriroqdan va yorugʻroq joyda koʻrsating.',
            'Из-за пара зирвак не видно. Покажите казан чуть выше и при лучшем освещении.',
            'Steam is hiding the zirvak. Show the pot from a bit higher and in better light.',
          )}
        </Text>
        <Note tone="warn" icon="alert" style={{ marginTop: 14 }}>
          {L(
            'Vizual baho oziq-ovqat xavfsizligini tasdiqlamaydi. Goʻsht ichki harorati 70°C dan yuqori ekanini tekshiring.',
            'Визуальная оценка не подтверждает пищевую безопасность. Проверьте, что мясо прогрелось выше 70°C.',
            'A visual check does not confirm food safety. Make sure the meat is above 70°C inside.',
          )}
        </Note>
        <View style={{ gap: 8, marginTop: 16 }}>
          <Button icon="camera" title={L('Qayta koʻrsatish', 'Показать снова', 'Show again')} onPress={() => router.back()} />
          <Button variant="secondary" title={L('Qoʻlda tasdiqlash', 'Подтвердить вручную', 'Confirm manually')} onPress={() => router.push('/cook/offline')} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  cam: { backgroundColor: '#211B15', overflow: 'hidden' },
  fog: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(200,200,200,0.18)',
  },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    zIndex: 5,
  },
  ttl: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.display,
    fontSize: 16,
    color: '#fff',
  },
  det: {
    position: 'absolute',
    left: 70,
    width: 250,
    height: 220,
    borderWidth: 2,
    borderColor: '#FFC567',
    borderStyle: 'dashed',
    borderRadius: 12,
  },
  detLabel: {
    position: 'absolute',
    left: -2,
    top: -26,
    backgroundColor: '#FFC567',
    color: colors.brandDark,
    fontFamily: fonts.bold,
    fontSize: 11,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    overflow: 'hidden',
  },
  sheet: {
    flex: 1,
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -28,
  },
  h2: {
    fontFamily: fonts.display,
    fontSize: 22,
    color: colors.fg,
    marginTop: 6,
  },
  p: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.fg2,
    marginTop: 6,
  },
});
