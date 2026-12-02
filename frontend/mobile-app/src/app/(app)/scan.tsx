import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, errorText } from '../../api/accounts';
import { kitchen } from '../../api/kitchen';
import { Produce } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { CtaWrap, useToast } from '../../components/kit';
import { Button, H1, Header, Sub } from '../../components/ui';
import { pickPhoto, toScanBase64, type PhotoSource } from '../../lib/photo';
import { useL, useT } from '../../i18n';
import { usePantry } from '../../state/pantry';
import { colors, fonts, shadow } from '../../theme';

// Below this confidence a detected product is shown as "unsure" until the person confirms it.
const SURE = 0.7;

/** Photo scan (prototype: scanPerm): the photo goes to Kitchen /v1/scans, which asks AI Core. */
export default function Scan() {
  const router = useRouter();
  const pantry = usePantry();
  const toast = useToast();
  const L = useL();
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  // Kept for "try again" after a network error: same photo, same Idempotency-Key.
  const [pending, setPending] = useState<{
    base64: string;
    key: string;
  } | null>(null);

  const manual = (reason?: string) => {
    pantry.set([]);
    router.push({
      pathname: '/items',
      params: { manual: '1', ...(reason ? { reason } : {}) },
    });
  };

  const send = async (req: { base64: string; key: string }) => {
    setBusy(true);
    try {
      const r = await kitchen.scan(req.base64, req.key);
      setPending(null);
      if (r.status === 'ok' && r.products.length) {
        pantry.setFallback(!!r.source?.fallback_used);
        pantry.set(
          r.products.map((p) => ({
            slug: p.slug,
            confidence: p.confidence,
            uncertain: p.confidence < SURE,
          })),
        );
        router.push({ pathname: '/items', params: { scan: '1' } });
      } else {
        manual(r.status === 'degraded' ? 'degraded' : 'clarify');
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'QUOTA_EXCEEDED') {
        setPending(null);
        const d = e.details as { limit?: number };
        Alert.alert(
          L('Skan limiti tugadi', 'Лимит сканов исчерпан', 'Scan limit reached'),
          L(
            `Bu oy ${d.limit ?? 10} ta skan ishlatildi. Mahsulotlarni qoʻlda tanlang yoki Premium oling.`,
            `В этом месяце использовано ${d.limit ?? 10} сканов. Выберите продукты вручную или оформите Premium.`,
            `You used ${d.limit ?? 10} scans this month. Pick products manually or get Premium.`,
          ),
          [
            {
              text: L('Qoʻlda tanlash', 'Выбрать вручную', 'Pick manually'),
              onPress: () => manual(),
            },
            { text: 'Premium', onPress: () => router.push('/premium') },
          ],
        );
      } else if (e instanceof ApiError && e.retryable) {
        setPending(req);
        toast(errorText(e, t), 'error');
      } else {
        setPending(null);
        toast(errorText(e, t), 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const shoot = async (source: PhotoSource) => {
    try {
      const photo = await pickPhoto(source);
      if (!photo) {
        if (source === 'camera')
          toast(
            L(
              'Kamera ochilmadi. Galereyadan tanlang yoki qoʻlda kiriting.',
              'Камера недоступна. Выберите из галереи или введите вручную.',
              'Camera unavailable. Pick from the gallery or enter manually.',
            ),
            'error',
          );
        return;
      }
      setBusy(true);
      await send({ base64: await toScanBase64(photo), key: randomUUID() });
    } catch {
      setBusy(false);
      toast(L('Rasmni oʻqib boʻlmadi', 'Не удалось прочитать фото', 'Could not read the photo'), 'error');
    }
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header />
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          paddingHorizontal: 28,
          paddingTop: 10,
        }}
      >
        <View style={{ width: 240, height: 240, marginTop: 10 }}>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: 120,
              backgroundColor: colors.lime50,
            }}
          />
          <View style={{ position: 'absolute', left: 34, top: 34 }}>
            <Produce name="tomato" size={60} />
          </View>
          <View
            style={{
              position: 'absolute',
              right: 30,
              top: 46,
              transform: [{ rotate: '25deg' }],
            }}
          >
            <Produce name="carrot" size={64} />
          </View>
          <View style={{ position: 'absolute', left: 46, bottom: 34 }}>
            <Produce name="egg" size={62} />
          </View>
          <View style={{ position: 'absolute', right: 44, bottom: 36 }}>
            <Produce name="greens" size={58} />
          </View>
          <View style={styles.cam}>{busy ? <ActivityIndicator color={colors.lime} size="large" /> : <Icon name="camera" size={34} color={colors.lime} />}</View>
        </View>
        <H1 style={{ marginTop: 26, fontSize: 24, textAlign: 'center' }}>
          {busy
            ? L('Mahsulotlar aniqlanmoqda…', 'Распознаём продукты…', 'Recognising products…')
            : L('Mahsulotlarni suratga oling', 'Сфотографируйте продукты', 'Take a photo of your products')}
        </H1>
        <Sub style={{ textAlign: 'center' }}>
          {L(
            'Muzlatgich yoki mahsulotlarni suratga oling — AI ularni aniqlaydi. Rasmlar retsept tanlash uchungina ishlatiladi va doimiy saqlanmaydi.',
            'Сфотографируйте холодильник или продукты — AI их распознает. Фото нужны только для подбора рецепта и не хранятся постоянно.',
            'Take a photo of your fridge or products and AI will recognise them. Photos are used only to pick a recipe and are not stored permanently.',
          )}
        </Sub>
        {pending && !busy && (
          <Text style={styles.retry}>
            {L('Aloqa uzildi — shu rasmni qayta yuborish mumkin.', 'Связь прервалась — можно отправить это фото ещё раз.', 'Connection lost — you can resend this photo.')}
          </Text>
        )}
      </View>
      <CtaWrap bg="#fff">
        {pending ? (
          <Button icon="refresh" title={L('Qayta yuborish', 'Отправить снова', 'Send again')} disabled={busy} onPress={() => send(pending)} />
        ) : (
          <Button icon="camera" title={L('Suratga olish', 'Сфотографировать', 'Take a photo')} disabled={busy} onPress={() => shoot('camera')} />
        )}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button icon="image" variant="secondary" style={{ flex: 1 }} title={L('Galereyadan', 'Из галереи', 'Gallery')} disabled={busy} onPress={() => shoot('library')} />
          <Button variant="secondary" style={{ flex: 1 }} title={L('Qoʻlda', 'Вручную', 'Manually')} disabled={busy} onPress={() => manual()} />
        </View>
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  cam: {
    position: 'absolute',
    left: 84,
    top: 84,
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  retry: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.warn,
    marginTop: 12,
    textAlign: 'center',
  },
});
