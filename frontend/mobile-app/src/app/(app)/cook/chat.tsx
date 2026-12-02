import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../../../components/Icon';
import { CtaWrap } from '../../../components/kit';
import { Header, IconButton, Note } from '../../../components/ui';
import { useL } from '../../../i18n';
import { useCook } from '../../../state/cook';
import { useLive } from '../../../state/live';
import { colors, fonts } from '../../../theme';

/**
 * Text mode (prototype: chat): the same Live Gateway utterances as voice, typed. Used while
 * on-device speech-to-text is not available and whenever the microphone is off.
 */
export default function Chat() {
  const L = useL();
  const router = useRouter();
  const { recipe, stepIndex: step, steps } = useCook();
  const live = useLive();
  const [text, setText] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);
  const cur = steps[step];
  const send = () => {
    const v = text.trim();
    if (!v) return;
    live.say(v);
    setText('');
  };
  const time = (at: number) => {
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#fff' }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header
          title={`${recipe?.name ?? ''} · ${step + 1}/${steps.length}`}
          right={<IconButton icon="camera" label={L('Kamera', 'Камера', 'Camera')} surface="none" onPress={() => router.back()} />}
        />
        <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          <Note tone="warn" icon="micoff">
            {L(
              'Matnli rejim: ovoz oʻrniga yozing. Masalan, “keyingi”, “taymer qoʻy” yoki savol. Sessiya saqlanadi.',
              'Текстовый режим: пишите вместо голоса. Например, «дальше», «поставь таймер» или вопрос. Сессия сохраняется.',
              'Text mode: type instead of speaking. For example “next”, “set a timer” or a question. The session is saved.',
            )}
          </Note>
          {cur && (
            <View style={[styles.bubble, { marginTop: 16 }]}>
              <Text style={styles.bt}>
                {L(`${step + 1}-qadam: ${cur.title}. ${cur.body}`, `Шаг ${step + 1}: ${cur.title}. ${cur.body}`, `Step ${step + 1}: ${cur.title}. ${cur.body}`)}
              </Text>
              <Text style={styles.bs}>{L('Tekshirilgan retsept', 'Проверенный рецепт', 'Verified recipe')}</Text>
            </View>
          )}
          <View style={{ gap: 10, marginTop: 10 }}>
            {live.log.map((e) =>
              e.who === 'me' ? (
                <View key={e.id} style={[styles.bubble, styles.me]}>
                  <Text style={[styles.bt, { color: '#fff' }]}>{e.text}</Text>
                </View>
              ) : (
                <View key={e.id} style={[styles.bubble, e.tone === 'warn' && styles.warn]}>
                  <Text style={styles.bt}>{e.text}</Text>
                  <Text style={styles.bs}>
                    {e.who === 'ai' ? L('AI yordamchi', 'AI-помощник', 'AI assistant') : L('Tizim', 'Система', 'System')} · {time(e.at)}
                    {e.fallback ? ` · ${L('zaxira', 'резерв', 'backup')}` : ''}
                  </Text>
                </View>
              ),
            )}
            {live.thinking && (
              <View style={styles.bubble}>
                <Text style={styles.bs}>{L('Oʻylayapman…', 'Думаю…', 'Thinking…')}</Text>
              </View>
            )}
          </View>
          {live.status !== 'open' && <Text style={[styles.bs, { marginTop: 12 }]}>{L('Yordamchiga ulanmoqda…', 'Подключаем помощника…', 'Connecting the assistant…')}</Text>}
        </ScrollView>
        <CtaWrap bg="#fff" row>
          <View style={styles.field}>
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={send}
              returnKeyType="send"
              autoCorrect={false}
              autoCapitalize="none"
              placeholder={L('Savolingizni yozing…', 'Напишите вопрос…', 'Type your question…')}
              placeholderTextColor={colors.fg3}
              style={styles.input}
              accessibilityLabel={L('Xabar', 'Сообщение', 'Message')}
            />
          </View>
          <Pressable
            style={[styles.send, (!text.trim() || live.status !== 'open') && { opacity: 0.5 }]}
            disabled={!text.trim() || live.status !== 'open'}
            onPress={send}
            accessibilityLabel={L('Yuborish', 'Отправить', 'Send')}
          >
            <Icon name="send" size={20} color="#fff" />
          </Pressable>
        </CtaWrap>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bubble: {
    backgroundColor: colors.bg,
    borderRadius: 18,
    borderBottomLeftRadius: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    maxWidth: 300,
    alignSelf: 'flex-start',
  },
  me: {
    backgroundColor: colors.brand,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 6,
    alignSelf: 'flex-end',
  },
  warn: { backgroundColor: colors.warnBg },
  bt: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg,
  },
  bs: {
    fontFamily: fonts.regular,
    fontSize: 11,
    color: colors.fg3,
    marginTop: 4,
  },
  field: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  input: { fontFamily: fonts.regular, fontSize: 16, color: colors.fg },
  send: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
