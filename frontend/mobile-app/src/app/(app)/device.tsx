import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { operations } from '../../api/operations';
import { Fryer } from '../../components/Food';
import { Icon, type IconName } from '../../components/Icon';
import { CtaWrap, MIc } from '../../components/kit';
import { LoadState } from '../../components/LoadState';
import { Button, IconButton, Tag } from '../../components/ui';
import { useLightStatusBar } from '../../components/useStatusBar';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { colors, fonts } from '../../theme';

/** Smart air fryer teaser (prototype: device); texts, features and FAQ come from Operations. */
export default function Device() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const { lang } = useT();
  const [open, setOpen] = useState(0);
  const card = useLoad(() => operations.deviceCard(), [lang]);
  const wl = useLoad(() => operations.waitlist(), []);
  // Back from the form: refresh "joined".
  useFocusEffect(useCallback(() => wl.reload(), [wl.reload]));
  useLightStatusBar();
  const c = card.data?.content;
  const joined = !!wl.data?.joined;
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
        <View style={[styles.hero, { height: 360 + insets.top - 20 }]}>
          <View style={styles.ring} />
          <View style={styles.ring2} />
          <View style={{ position: 'absolute', top: insets.top + 6, left: 14 }}>
            <IconButton icon="back" label={L('Orqaga', 'Назад', 'Back')} surface="glass" onPress={() => router.back()} />
          </View>
          <Tag
            style={{
              position: 'absolute',
              top: insets.top + 16,
              right: 20,
              backgroundColor: colors.limeStrong,
            }}
          >
            <Text style={{ color: '#fff' }}>{c?.badge ?? L('Tez kunda', 'Скоро', 'Coming soon')}</Text>
          </Tag>
          <View style={{ transform: [{ scale: 1.3 }], marginTop: insets.top - 20 }}>
            <Fryer width={150} />
          </View>
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 22 }}>
          <Text style={styles.h1}>{c?.title ?? L('Aqlli aerogril', 'Умный аэрогриль', 'Smart air fryer')}</Text>
          {c && <Text style={styles.sub}>{c.subtitle}</Text>}
        </View>
        {!c && <LoadState loading={card.loading} error={card.error} onRetry={card.reload} />}
        <View style={{ paddingHorizontal: 20, gap: 10, marginTop: 18 }}>
          {(c?.features ?? []).map((f) => (
            <View key={f.title} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <MIc icon={f.icon as IconName} />
              <View style={{ flex: 1 }}>
                <Text style={styles.fb}>{f.title}</Text>
                <Text style={styles.fs}>{f.subtitle}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ paddingHorizontal: 20, marginTop: 18 }}>
          {(c?.faq ?? []).map(({ q, a }, i) => (
            <View key={q} style={styles.faq}>
              <Pressable style={styles.faqQ} onPress={() => setOpen(open === i ? -1 : i)} accessibilityRole="button" accessibilityState={{ expanded: open === i }}>
                <Text style={styles.faqT}>{q}</Text>
                <Icon name={open === i ? 'up' : 'down'} size={18} color={colors.fg} />
              </Pressable>
              {open === i && <Text style={styles.faqA}>{a}</Text>}
            </View>
          ))}
        </View>
      </ScrollView>
      <CtaWrap bg="#fff">
        <Button
          disabled={!c}
          title={joined ? L('Arizani yangilash', 'Обновить заявку', 'Update request') : L('Kutish roʻyxatiga yozilish', 'Записаться в лист ожидания', 'Join the waitlist')}
          onPress={() => router.push('/interest')}
        />
      </CtaWrap>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.brandDark,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ring: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(125,194,67,0.45)',
  },
  ring2: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(125,194,67,0.12)',
  },
  h1: { fontFamily: fonts.display, fontSize: 28, color: colors.fg },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.fg2,
    marginTop: 8,
  },
  fb: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  fs: { fontFamily: fonts.regular, fontSize: 13, color: colors.fg2 },
  faq: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  faqQ: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  faqT: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  faqA: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.fg2,
    marginTop: 8,
  },
});
