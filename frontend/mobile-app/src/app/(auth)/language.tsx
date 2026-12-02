import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { Bob, EggBuddy, SproutBuddy, TomatoBuddy } from '../../components/Mascots';
import { Button } from '../../components/ui';
import { LANG_NAMES, LANGS, useT, type Lang } from '../../i18n';
import { colors, fonts } from '../../theme';

/** First screen on first launch: everything after it, including Accounts errors, follows this choice. */
export default function Language() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lang, chosen, setLang } = useT();
  const [pick, setPick] = useState<Lang>(lang);
  if (chosen) return <Redirect href="/welcome" />;
  const c = COPY[pick];

  return (
    <View style={styles.root}>
      {/* soft background glows */}
      <View
        style={[
          styles.glow,
          {
            width: 420,
            height: 420,
            left: -160,
            top: -120,
            backgroundColor: colors.lime100,
            opacity: 0.8,
          },
        ]}
      />
      <View
        style={[
          styles.glow,
          {
            width: 360,
            height: 360,
            right: -170,
            top: 220,
            backgroundColor: '#FFE7D6',
            opacity: 0.7,
          },
        ]}
      />
      <View
        style={[
          styles.glow,
          {
            width: 460,
            height: 460,
            left: -60,
            bottom: -260,
            backgroundColor: '#DCEFC6',
            opacity: 0.9,
          },
        ]}
      />

      {/* characters peeking from the edges */}
      <Bob style={{ position: 'absolute', left: -56, top: insets.top + 96 }} rotate={14}>
        <TomatoBuddy size={136} />
      </Bob>
      <Bob style={{ position: 'absolute', right: -46, top: insets.top + 196 }} delay={600} rotate={-14}>
        <EggBuddy size={112} />
      </Bob>
      <Bob
        style={{
          position: 'absolute',
          left: '50%',
          marginLeft: -90,
          bottom: -12,
        }}
        delay={1100}
        amount={8}
      >
        <SproutBuddy size={180} />
      </Bob>

      <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
        <View style={styles.logo}>
          <View style={styles.mark}>
            <Icon name="chef" size={20} color={colors.lime} />
          </View>
          <Text style={styles.logoText}>AI Kitchen</Text>
        </View>
      </View>

      <View style={styles.head}>
        <Text style={styles.h1} accessibilityRole="header">
          {c.title}
        </Text>
        <Text style={styles.sub}>{c.sub}</Text>
      </View>

      <View style={styles.list} accessibilityRole="radiogroup">
        {LANGS.map((l) => {
          const on = pick === l;
          return (
            <Pressable
              key={l}
              testID={`lang-${l}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={LANG_NAMES[l]}
              onPress={() => setPick(l)}
              style={({ pressed }) => [styles.opt, on && styles.optOn, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={[styles.code, on && styles.codeOn]}>
                <Text style={[styles.codeText, on && { color: colors.lime }]}>{l.toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{LANG_NAMES[l]}</Text>
                <Text style={styles.native}>{NAMES_IN[pick][l]}</Text>
              </View>
              <View style={[styles.check, on && styles.checkOn]}>{on && <Icon name="check" size={14} strokeWidth={3} color="#fff" />}</View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.cta}>
        <Button
          title={c.cta}
          iconRight="chev"
          testID="lang-continue"
          onPress={() => {
            setLang(pick);
            router.replace('/welcome');
          }}
        />
        <Text style={styles.hint}>{c.hint}</Text>
      </View>
    </View>
  );
}

// Each language's name, written in the language being previewed.
const NAMES_IN: Record<Lang, Record<Lang, string>> = {
  uz: { uz: 'Oʻzbek tili (lotin)', ru: 'Rus tili', en: 'Ingliz tili' },
  ru: { uz: 'Узбекский (латиница)', ru: 'Русский язык', en: 'Английский' },
  en: { uz: 'Uzbek (Latin)', ru: 'Russian', en: 'English' },
};

// The screen previews itself in the language being picked, before anything is saved.
const COPY: Record<Lang, { title: string; sub: string; cta: string; hint: string }> = {
  uz: {
    title: 'Qaysi tilda\ngaplashamiz?',
    sub: 'Ilova va AI oshpaz shu tilda gapiradi',
    cta: 'Davom etish',
    hint: 'Keyin profilda oʻzgartirish mumkin',
  },
  ru: {
    title: 'На каком языке\nобщаемся?',
    sub: 'На нём заговорят приложение и AI‑повар',
    cta: 'Продолжить',
    hint: 'Можно изменить позже в профиле',
  },
  en: {
    title: 'Which language\nshall we speak?',
    sub: 'The app and your AI chef will use it',
    cta: 'Continue',
    hint: 'You can change it later in your profile',
  },
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F3F8EC', overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  top: { alignItems: 'center' },
  logo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.75)',
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 14,
    borderRadius: 999,
  },
  mark: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontFamily: fonts.displayBold,
    fontSize: 15,
    color: colors.brandDark,
  },
  head: { alignItems: 'center', paddingHorizontal: 64, marginTop: 34 },
  h1: {
    fontFamily: fonts.displayBold,
    fontSize: 32,
    lineHeight: 38,
    textAlign: 'center',
    color: colors.brandDark,
    letterSpacing: -0.6,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    color: colors.fg2,
    marginTop: 10,
  },
  list: { gap: 12, marginTop: 30, paddingHorizontal: 44, zIndex: 2 },
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderWidth: 2,
    borderColor: 'transparent',
    shadowColor: '#3F6B2A',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  optOn: { borderColor: colors.brand, backgroundColor: '#fff' },
  code: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeOn: { backgroundColor: colors.brand },
  codeText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.brand,
    letterSpacing: 0.5,
  },
  name: { fontFamily: fonts.semibold, fontSize: 16, color: colors.fg },
  native: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 1,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#C7D1C8',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  checkOn: {
    backgroundColor: colors.limeStrong,
    borderColor: colors.limeStrong,
  },
  cta: {
    position: 'absolute',
    left: 44,
    right: 44,
    bottom: 206,
    gap: 10,
    zIndex: 3,
  },
  hint: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.fg3,
    textAlign: 'center',
  },
});
