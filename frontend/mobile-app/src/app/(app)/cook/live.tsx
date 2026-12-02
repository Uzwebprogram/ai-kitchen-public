import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { Icon } from '../../../components/Icon';
import { StatePill, Timer, useCountdown, useToast, Wave } from '../../../components/kit';
import { Button, IconButton } from '../../../components/ui';
import { useLightStatusBar } from '../../../components/useStatusBar';
import { IMG, SVG } from '../../../data/prototype.generated';
import { dishKey } from '../../../data/dish';
import { useCook } from '../../../state/cook';
import { Image } from 'react-native';
import { useL } from '../../../i18n';
import { colors, fonts } from '../../../theme';
import { Pressable } from 'react-native';
import { useCallback, useRef, useState } from 'react';
import { LiveCamera } from '../../../components/LiveCamera';
import { useLive } from '../../../state/live';
import { pickPhoto, toScanBase64 } from '../../../lib/photo';

/** A session timer counted down locally from remaining_seconds as of the snapshot arrival. */
function SessionTimerView({ remaining, receivedAt, label, onCancel }: { remaining: number; receivedAt: number; label: string; onCancel: () => void }) {
  const L = useL();
  const tmr = useCountdown(Math.max(0, remaining - Math.round((Date.now() - receivedAt) / 1000)));
  return (
    <Timer
      label={label}
      value={tmr}
      expired={tmr === '00:00'}
      right={<IconButton icon="close" label={L('Taymerni bekor qilish', 'Отменить таймер', 'Cancel timer')} onPress={onCancel} />}
    />
  );
}

/**
 * Live cooking step (prototype: live): step texts and timers come from the Kitchen recipe.
 * The camera view, AI hints and voice stay a demo until AI Core and the Live Gateway exist.
 */
export default function Live() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const L = useL();
  const { recipe, session, steps, stepIndex: step, act, offline, pending, receivedAt } = useCook();
  const [busy, setBusy] = useState(false);
  const live = useLive();
  const toast = useToast();
  const lastAi = [...live.log].reverse().find((e) => e.who !== 'me');
  // Live camera: frames go to the assistant while on. Without a camera (simulator) a photo is picked instead.
  const [camOn, setCamOn] = useState(false);
  const onFrame = useCallback((b64: string) => live.sendFrame(b64), [live.sendFrame]);
  const onCamUnavailable = useCallback(() => {
    setCamOn(false);
    toast(L('Kamera mavjud emas, rasm tanlang', 'Камера недоступна, выберите фото', 'No camera, pick a photo'), 'error');
    void sendPhotoRef.current();
  }, [toast, L]);
  const sendPhotoRef = useRef<() => Promise<void>>(async () => undefined);
  const sendPhoto = async () => {
    const photo = (await pickPhoto('camera').catch(() => null)) ?? (await pickPhoto('library').catch(() => null));
    if (!photo) return;
    try {
      live.sendFrame(await toScanBase64(photo));
    } catch {
      toast(L('Rasmni oʻqib boʻlmadi', 'Не удалось прочитать фото', 'Could not read the photo'), 'error');
    }
  };
  sendPhotoRef.current = sendPhoto;
  useLightStatusBar();
  const cur = steps[step];
  const k = dishKey(recipe?.image ?? 'plov');
  const svg = (SVG as Record<string, string>)[k];
  const goNext = () => {
    void (async () => {
      setBusy(true);
      const last = step >= steps.length - 1;
      const s = await act({ type: last ? 'finish' : 'advance' });
      setBusy(false);
      if (last && s?.status === 'completed') router.push('/cook/finish');
      else if (!s) router.push('/cook/offline');
    })();
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#0E1712' }}>
      <View style={[styles.cam, { height: 420 + insets.top - 20 }]}>
        {camOn ? <LiveCamera active={camOn && live.status === 'open'} onFrame={onFrame} onUnavailable={onCamUnavailable} /> : null}
        <View style={[styles.rim, { top: insets.top + 140 }, camOn && { opacity: 0 }]} />
        <View style={[styles.pot, { top: insets.top + 168 }, camOn && { opacity: 0 }]}>
          {svg ? (
            <SvgXml xml={svg} width={270} height={270} />
          ) : (
            <Image source={{ uri: (IMG as Record<string, string>)[k] }} style={{ width: 270, height: 270, borderRadius: 135 }} />
          )}
        </View>
        <View style={[styles.camTop, { paddingTop: insets.top + 6 }]}>
          <IconButton
            icon="pause"
            label={L('Pauza va chiqish', 'Пауза и выход', 'Pause and exit')}
            surface="glass"
            onPress={() => {
              void act({ type: 'pause' });
              router.dismissTo('/');
            }}
          />
          <View style={{ flex: 1, gap: 6, paddingHorizontal: 6 }}>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {steps.map((s, i) => (
                <View key={s.position} style={[styles.seg, i <= step && { backgroundColor: colors.lime }]} />
              ))}
            </View>
            <Text style={styles.segText}>
              {step + 1} / {steps.length} · {recipe?.name ?? ''}
            </Text>
          </View>
          <IconButton icon="kbd" label={L('Matnli rejim', 'Текстовый режим', 'Text mode')} surface="glass" onPress={() => router.push('/cook/chat')} />
        </View>
        <View style={styles.aiChip}>
          <Icon name="sparkle" size={18} color={colors.lime} />
          <Text style={styles.aiText} numberOfLines={3}>
            {live.thinking
              ? L('Oʻylayapman…', 'Думаю…', 'Thinking…')
              : (lastAi?.text ??
                (live.status === 'open'
                  ? L('Yordamchi ulandi. Savol bering yoki rasm yuboring.', 'Помощник на связи. Спросите или пришлите фото.', 'Assistant connected. Ask or send a photo.')
                  : L('Yordamchiga ulanmoqda…', 'Подключаем помощника…', 'Connecting the assistant…')))}
          </Text>
          {!live.thinking && lastAi?.fallback && <Text style={styles.backup}>{L('zaxira', 'резерв', 'backup')}</Text>}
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
        {(offline || pending > 0) && (
          <Pressable onPress={() => router.push('/cook/offline')}>
            <Text style={styles.off}>
              {L(`Aloqa yoʻq · ${pending} ta amal yuborilmagan`, `Нет связи · не отправлено действий: ${pending}`, `Offline · ${pending} actions not sent`)}
            </Text>
          </Pressable>
        )}
        <StatePill>{L(`Pishirish · ${step + 1}-qadam`, `Готовка · шаг ${step + 1}`, `Cooking · step ${step + 1}`)}</StatePill>
        <Text style={styles.h2}>{cur?.title ?? ''}</Text>
        <Text style={styles.p}>{cur?.body ?? ''}</Text>
        {cur?.timer_seconds
          ? (() => {
              const tm = session?.timers.find((x) => x.step === cur.position && x.status === 'running');
              return tm ? (
                <SessionTimerView
                  key={tm.id}
                  remaining={tm.remaining_seconds}
                  receivedAt={receivedAt}
                  label={tm.label ?? L('Qadam taymeri', 'Таймер шага', 'Step timer')}
                  onCancel={() => void act({ type: 'cancel_timer', timer_id: tm.id })}
                />
              ) : (
                <Button
                  small
                  icon="timer"
                  variant="secondary"
                  title={L(
                    `Taymer · ${Math.round(cur.timer_seconds / 60)} daq`,
                    `Таймер · ${Math.round(cur.timer_seconds / 60)} мин`,
                    `Timer · ${Math.round(cur.timer_seconds / 60)} min`,
                  )}
                  style={{ marginTop: 12, alignSelf: 'flex-start' }}
                  onPress={() => void act({ type: 'start_timer' })}
                />
              );
            })()
          : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            marginTop: 14,
          }}
        >
          <Wave label={live.status === 'open' ? L('Yozing yoki gapiring', 'Напишите или скажите', 'Type or speak') : L('Ulanmoqda…', 'Подключение…', 'Connecting…')} />
          {/* On-device speech-to-text needs a development build; until then the mic opens text mode. */}
          <Pressable style={styles.mic} onPress={() => router.push('/cook/chat')} accessibilityLabel={L('Mikrofon', 'Микрофон', 'Microphone')}>
            <Icon name="mic" color="#fff" />
          </Pressable>
        </View>
        {live.confirm && (
          <View style={styles.confirm}>
            <Text style={styles.confirmT}>{live.confirm.suggestion.text}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Button
                small
                title={L('Tasdiqlash', 'Подтвердить', 'Confirm')}
                onPress={() => {
                  live.clearConfirm();
                  goNext();
                }}
              />
              <Button small variant="secondary" title={L('Hali emas', 'Ещё нет', 'Not yet')} onPress={live.clearConfirm} />
            </View>
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <Button
            icon="camera"
            variant={camOn ? 'primary' : 'secondary'}
            style={{ alignSelf: 'auto', width: 64 }}
            accessibilityLabel={camOn ? L('Kamerani oʻchirish', 'Выключить камеру', 'Camera off') : L('Kamerani yoqish', 'Включить камеру', 'Camera on')}
            onPress={() => setCamOn((v) => !v)}
            onLongPress={sendPhoto}
          />
          <Button
            title={step >= steps.length - 1 ? L('Yakunlash', 'Завершить', 'Finish') : L('Keyingi qadam', 'Следующий шаг', 'Next step')}
            iconRight="chev"
            style={{ flex: 1 }}
            disabled={!cur || busy || !session}
            loading={busy}
            onPress={goNext}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  backup: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: colors.warn,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  confirm: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.lime50,
  },
  confirmT: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg,
  },
  off: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.warn,
    marginBottom: 8,
  },
  cam: { backgroundColor: '#211B15', overflow: 'hidden' },
  rim: {
    position: 'absolute',
    alignSelf: 'center',
    width: 330,
    height: 330,
    borderRadius: 165,
    backgroundColor: '#2A2520',
    borderWidth: 14,
    borderColor: '#3D342B',
  },
  pot: { position: 'absolute', alignSelf: 'center', opacity: 0.95 },
  camTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    zIndex: 5,
  },
  seg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  segText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: 'rgba(255,255,255,0.8)',
  },
  det: {
    position: 'absolute',
    left: 110,
    width: 170,
    height: 120,
    borderWidth: 2,
    borderColor: colors.lime,
    borderRadius: 12,
  },
  detLabel: {
    position: 'absolute',
    left: -2,
    top: -26,
    backgroundColor: colors.limeStrong,
    color: '#fff',
    fontFamily: fonts.bold,
    fontSize: 11,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    overflow: 'hidden',
  },
  aiChip: {
    position: 'absolute',
    left: 16,
    right: 60,
    bottom: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(14,23,18,0.72)',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  aiText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: '#fff' },
  sheet: {
    flex: 1,
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -28,
  },
  h2: {
    fontFamily: fonts.display,
    fontSize: 24,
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
  mic: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
