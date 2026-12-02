import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { errorText } from '../../../api/accounts';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../../../components/Icon';
import { CtaWrap, MIc, RowCard, useToast } from '../../../components/kit';
import { Button, Header, Radio } from '../../../components/ui';
import { useL, useT } from '../../../i18n';
import { useCook } from '../../../state/cook';
import { colors, fonts } from '../../../theme';

/** Where to start: from scratch, or mid-way as estimated from the camera (prototype: startMid). */
export default function StartMid() {
  const router = useRouter();
  const L = useL();
  const { steps: stepList, stepIndex, session, begin, act } = useCook();
  const steps = stepList.map((s) => s.title);
  const toast = useToast();
  const { t } = useT();
  // In a running session this screen corrects the step (go_to); otherwise it starts mid-way.
  const live = !!session && (session.status === 'active' || session.status === 'paused');
  const [startOpt, setStartOpt] = useState(live ? stepIndex : 0);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    const position = stepList[startOpt]?.position;
    if (!position) return;
    setBusy(true);
    try {
      const s = live ? await act({ type: 'go_to', step: position }) : await begin(position);
      if (s) router.push('/cook/live');
    } catch (e) {
      toast(errorText(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };
  // Camera stage estimate comes with AI Core; until then suggest the middle step.
  const guess = Math.floor(steps.length / 2);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header title={L('Qayerdan boshlaymiz?', 'С чего начнём?', 'Where do we start?')} />
      <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
        <View style={{ paddingHorizontal: 20 }}>
          <Pressable
            style={styles.opt}
            onPress={() => {
              setStartOpt(0);
              router.push('/cook/check');
            }}
          >
            <MIc icon="play" />
            <View style={{ flex: 1 }}>
              <Text style={styles.optB}>{L('Boshidan boshlash', 'Начать сначала', 'Start from the beginning')}</Text>
              <Text style={styles.optS}>{L('Masalliqlarni tekshirishdan', 'С проверки ингредиентов', 'From the ingredient check')}</Text>
            </View>
            <Icon name="chev" size={18} color={colors.fg3} />
          </Pressable>
          <Pressable style={styles.ai} onPress={() => setStartOpt(guess)}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <MIc icon="sparkle" bg="rgba(125,194,67,0.2)" fg={colors.lime} />
              <View>
                <Text style={styles.aiB}>{L('Oʻrtadan davom ettirish', 'Продолжить с середины', 'Continue mid-way')}</Text>
                <Text style={styles.aiS}>{L('AI kamera orqali bosqichni taxmin qildi', 'AI определил этап по камере', 'AI estimated the stage from the camera')}</Text>
              </View>
            </View>
            <Text style={styles.aiP}>
              {L(
                'Kamera boʻyicha bosqich taxmini AI Core ulangach ishlaydi. Hozircha: ',
                'Оценка этапа по камере заработает с AI Core. Пока: ',
                'Stage estimation from the camera arrives with AI Core. For now: ',
              )}
              <Text style={{ color: colors.lime, fontFamily: fonts.bold }}>
                {L(`${guess + 1}-qadam: ${steps[guess] ?? ''}`, `шаг ${guess + 1}: ${steps[guess] ?? ''}`, `step ${guess + 1}: ${steps[guess] ?? ''}`)}
              </Text>
            </Text>
          </Pressable>
        </View>
        <Text style={[styles.lbl, { paddingHorizontal: 22, marginTop: 20 }]}>
          {L('Toʻgʻri boʻlmasa, qadamni tanlang', 'Если неверно, выберите шаг', 'If that is wrong, pick the step')}
        </Text>
        <View style={{ paddingHorizontal: 20 }}>
          <RowCard>
            {steps.map((s, i) => (
              <Pressable key={s} style={styles.row} onPress={() => setStartOpt(i)} accessibilityRole="radio" accessibilityState={{ checked: startOpt === i }}>
                <View style={[styles.n, i < startOpt && { backgroundColor: colors.brand }]}>
                  {i < startOpt ? <Icon name="check" size={14} strokeWidth={3} color="#fff" /> : <Text style={styles.nText}>{i + 1}</Text>}
                </View>
                <Text style={styles.t}>{s}</Text>
                <Radio on={startOpt === i} />
              </Pressable>
            ))}
          </RowCard>
        </View>
      </ScrollView>
      <CtaWrap bg="#fff">
        <Button
          title={L(`Tasdiqlash: ${startOpt + 1}-qadamdan davom etish`, `Подтвердить: продолжить с шага ${startOpt + 1}`, `Confirm: continue from step ${startOpt + 1}`)}
          loading={busy}
          disabled={busy || !steps.length}
          onPress={confirm}
        />
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  optB: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  optS: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 2,
  },
  ai: {
    marginTop: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.brand,
  },
  aiB: { fontFamily: fonts.semibold, fontSize: 15, color: '#fff' },
  aiS: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: 'rgba(255,255,255,0.7)',
  },
  aiP: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: '#fff',
    marginTop: 12,
  },
  lbl: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.fg2,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  n: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nText: { fontFamily: fonts.bold, fontSize: 12, color: colors.brand },
  t: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.fg },
});
