import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useL } from '../i18n';
import { colors, fonts } from '../theme';
import { Button } from './ui';

/**
 * Back-camera preview for live cooking. While `active`, it captures a frame every `everyMs`,
 * shrinks it (long side 640 px, JPEG) and hands the base64 to `onFrame`. The Live Gateway takes at
 * most one frame per second and drops extras, so a slower cadence keeps the model unloaded.
 */
export function LiveCamera({
  active,
  everyMs = 3000,
  onFrame,
  onUnavailable,
}: {
  active: boolean;
  everyMs?: number;
  onFrame: (base64: string) => void;
  onUnavailable: () => void;
}) {
  const L = useL();
  const [perm, request] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!active || !ready) return;
    const t = setInterval(async () => {
      if (busy.current || !cam.current) return;
      busy.current = true;
      try {
        const pic = await cam.current.takePictureAsync({
          quality: 0.5,
          shutterSound: false,
        });
        if (!pic) return;
        const ctx = ImageManipulator.manipulate(pic.uri);
        ctx.resize(pic.width >= pic.height ? { width: 640 } : { height: 640 });
        const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
        if (out.base64) onFrame(out.base64);
      } catch {
        // A missed frame is fine; the next tick tries again.
      } finally {
        busy.current = false;
      }
    }, everyMs);
    return () => clearInterval(t);
  }, [active, ready, everyMs, onFrame]);

  // No camera (simulator) or it never starts: fall back to picking a photo.
  const granted = !!perm?.granted;
  useEffect(() => {
    if (!granted || ready) return;
    const t = setTimeout(onUnavailable, 4000);
    return () => clearTimeout(t);
  }, [granted, ready, onUnavailable]);

  if (!perm) return <View style={styles.fill} />;
  if (!perm.granted)
    return (
      <View style={[styles.fill, styles.center]}>
        <Text style={styles.t}>
          {L('Kamera qadamni kuzatishi uchun ruxsat kerak', 'Нужен доступ к камере, чтобы следить за шагом', 'Camera access is needed to follow the step')}
        </Text>
        <Button small variant="lime" title={L('Ruxsat berish', 'Разрешить', 'Allow')} onPress={() => void request()} />
      </View>
    );
  return <CameraView ref={cam} style={styles.fill} facing="back" animateShutter={false} mute onCameraReady={() => setReady(true)} onMountError={() => onUnavailable()} />;
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#0E1712',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  t: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.lime,
    textAlign: 'center',
  },
});
