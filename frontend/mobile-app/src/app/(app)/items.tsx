import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { kitchen } from '../../api/kitchen';
import { Produce } from '../../components/Food';
import { Icon } from '../../components/Icon';
import { LoadState } from '../../components/LoadState';
import { CtaWrap, RowCard, useToast } from '../../components/kit';
import { Button, Chip, Header, IconButton, Note, Tag } from '../../components/ui';
import { produceKey } from '../../data/dish';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { usePantry } from '../../state/pantry';
import { colors, fonts } from '../../theme';

/** Detected or manually entered products (prototype: items), as Kitchen catalogue products. */
export default function Items() {
  const router = useRouter();
  const { manual, reason } = useLocalSearchParams<{
    manual?: string;
    reason?: 'clarify' | 'degraded';
  }>();
  const pantry = usePantry();
  const toast = useToast();
  const L = useL();
  const { lang } = useT();
  const catalog = useLoad(() => kitchen.products(), [lang]);
  const [adding, setAdding] = useState(!!manual);
  const [q, setQ] = useState('');
  const bySlug = useMemo(() => new Map((catalog.data?.items ?? []).map((p) => [p.slug, p])), [catalog.data]);
  const known = pantry.items.filter((x) => bySlug.has(x.slug));
  // Unconfirmed detections are not used for matching until the person confirms them.
  const confirmed = known.filter((x) => !x.uncertain).length;
  const candidates = (catalog.data?.items ?? []).filter(
    (p) => !p.pantry_staple && !pantry.items.some((x) => x.slug === p.slug) && (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())),
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header
        title={manual ? L('Mahsulotlarni kiriting', 'Введите продукты', 'Enter products') : L('Aniqlangan mahsulotlar', 'Распознанные продукты', 'Detected products')}
        right={<IconButton icon="plus" label={L('Qoʻshish', 'Добавить', 'Add')} onPress={() => setAdding(true)} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        <Note icon="info">
          {reason === 'degraded'
            ? L(
                'AI vaqtincha ishlamayapti, bu urinish limitdan yechilmadi. Mahsulotlarni qoʻlda tanlang.',
                'AI временно недоступен, попытка не списана с лимита. Выберите продукты вручную.',
                'AI is unavailable right now; this try was not counted. Pick products manually.',
              )
            : reason === 'clarify'
              ? L(
                  'Rasmdan mahsulotni aniqlay olmadim. Qoʻlda tanlang yoki boshqa rasm oling.',
                  'Не удалось распознать продукты на фото. Выберите вручную или сделайте другое фото.',
                  'I could not recognise products in the photo. Pick manually or take another photo.',
                )
              : manual
                ? L(
                    'Uyda bor mahsulotlarni tanlang. Tuz, yogʻ va ziravorlar bor deb hisoblanadi.',
                    'Выберите продукты, которые есть дома. Соль, масло и специи считаются имеющимися.',
                    'Pick what you have at home. Salt, oil and spices are assumed.',
                  )
                : L(
                    'AI aniqlagan mahsulotlar. Notoʻgʻrisini oʻchiring, yetishmaganini qoʻshing. “Aniq emas” belgisi borlarini tasdiqlang.',
                    'Продукты, распознанные AI. Удалите лишнее, добавьте недостающее. Подтвердите отмеченные «Не точно».',
                    'Products recognised by AI. Remove wrong ones, add missing ones, and confirm the ones marked “Unsure”.',
                  )}
        </Note>
        {!manual && pantry.fallback && (
          <Tag tone="warn" style={{ marginTop: 10, alignSelf: 'flex-start' }}>
            {L('Zaxira model javob berdi — natija taxminiy', 'Ответила резервная модель — результат приблизительный', 'Backup model answered — results are rough')}
          </Tag>
        )}
        {!catalog.data ? (
          <LoadState loading={catalog.loading} error={catalog.error} onRetry={catalog.reload} />
        ) : known.length > 0 ? (
          <RowCard style={{ marginTop: 14 }}>
            {known.map((it) => {
              const p = bySlug.get(it.slug)!;
              return (
                <View key={it.slug} style={[styles.row, it.uncertain && { alignItems: 'flex-start' }]}>
                  <View style={styles.thumb}>
                    <Produce name={produceKey(p.icon)} size={32} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.t}>
                      {p.name}
                      {it.uncertain ? '?' : ''}
                    </Text>
                    {it.confidence !== undefined && (
                      <Text style={styles.s}>
                        {L('Ishonch', 'Уверенность', 'Confidence')} {Math.round(it.confidence * 100)}%
                      </Text>
                    )}
                    {(it.qty || it.expires !== undefined) && (
                      <Text style={styles.s}>
                        {it.qty ? `${it.qty} · ` : ''}
                        {it.expires ? (
                          L(`Muddati: ${it.expires}`, `Годен до: ${it.expires}`, `Expires: ${it.expires}`)
                        ) : (
                          <Text style={{ color: colors.fg3 }}>{L('Muddati nomaʼlum', 'Срок неизвестен', 'Expiry unknown')}</Text>
                        )}
                      </Text>
                    )}
                    {it.uncertain && (
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                        <Pressable
                          style={styles.miniChip}
                          onPress={() => {
                            pantry.confirm(it.slug);
                            toast(L('Tasdiqlandi', 'Подтверждено', 'Confirmed'));
                          }}
                        >
                          <Icon name="check" size={16} color={colors.fg} />
                          <Text style={styles.miniChipText}>{L(`Ha, ${p.name.toLowerCase()}`, `Да, ${p.name.toLowerCase()}`, `Yes, ${p.name.toLowerCase()}`)}</Text>
                        </Pressable>
                        <Pressable
                          style={styles.miniChip}
                          onPress={() => {
                            pantry.remove(it.slug);
                            setAdding(true);
                          }}
                        >
                          <Text style={styles.miniChipText}>{L('Boshqa mahsulot', 'Другой продукт', 'Something else')}</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                  {it.uncertain && <Tag tone="warn">{L('Aniq emas', 'Не точно', 'Unsure')}</Tag>}
                  <Pressable style={styles.iconSm} onPress={() => pantry.remove(it.slug)} accessibilityLabel={L('Oʻchirish', 'Удалить', 'Remove')}>
                    <Icon name="close" size={18} color={colors.fg3} />
                  </Pressable>
                </View>
              );
            })}
          </RowCard>
        ) : null}
        {adding ? (
          <View style={styles.picker}>
            <View style={styles.search}>
              <Icon name="search" size={18} color={colors.fg3} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={L('Mahsulot nomi', 'Название продукта', 'Product name')}
                placeholderTextColor={colors.fg3}
                style={styles.input}
                autoCorrect={false}
              />
            </View>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 8,
                marginTop: 12,
              }}
            >
              {candidates.map((p) => (
                <Chip key={p.slug} label={p.name} icon="plus" onPress={() => pantry.add(p.slug)} />
              ))}
              {catalog.data && !candidates.length && <Text style={styles.s}>{L('Mos mahsulot topilmadi', 'Ничего не найдено', 'Nothing found')}</Text>}
            </View>
          </View>
        ) : (
          <Button title={L('Mahsulot qoʻshish', 'Добавить продукт', 'Add product')} icon="plus" variant="secondary" style={{ marginTop: 12 }} onPress={() => setAdding(true)} />
        )}
      </ScrollView>
      <CtaWrap>
        <Button
          disabled={!confirmed}
          title={L(`Retseptlarni topish · ${confirmed} ta mahsulot`, `Найти рецепты · ${confirmed} продуктов`, `Find recipes · ${confirmed} products`)}
          onPress={() => router.push('/matches')}
        />
      </CtaWrap>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.lime50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  t: { fontFamily: fonts.medium, fontSize: 15, color: colors.fg },
  s: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.fg2,
    marginTop: 2,
  },
  iconSm: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: '#fff',
  },
  miniChipText: { fontFamily: fonts.medium, fontSize: 14, color: colors.fg },
  picker: {
    marginTop: 14,
    padding: 14,
    borderRadius: 20,
    backgroundColor: '#fff',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingHorizontal: 12,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.fg },
});
