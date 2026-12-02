import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { maskPhone, useAuth } from '../../auth/AuthContext';
import { BrandIcon, Icon } from '../../components/Icon';
import { RowCard, useToast } from '../../components/kit';
import { Button, Header, Note, Tag } from '../../components/ui';
import { useL } from '../../i18n';
import { useDemo } from '../../state/demo';
import { colors, fonts } from '../../theme';

/** Sign-in methods linked to the account (prototype: linked). Linking waits for the Accounts adapters. */
export default function Linked() {
  const L = useL();
  const toast = useToast();
  const { phone } = useAuth();
  const { linked, toggleLinked } = useDemo();
  const count = Object.values(linked).filter(Boolean).length;
  const rows = [
    ['phone', L('Telefon raqam', 'Номер телефона', 'Phone number'), maskPhone(phone)],
    ['telegram', 'Telegram', ''],
    ['google', 'Google', ''],
    ['apple', 'Apple', ''],
  ] as const;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={L('Kirish usullari', 'Способы входа', 'Sign-in methods')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        <Text style={styles.p}>
          {L(
            'Barcha usullar bitta akkauntga bogʻlangan. Qoʻshish yoki uzish uchun qayta tasdiqlash talab qilinadi.',
            'Все способы привязаны к одному аккаунту. Чтобы добавить или отвязать способ, нужно подтвердить вход заново.',
            'All methods are linked to one account. Adding or removing one requires signing in again.',
          )}
        </Text>
        <RowCard style={{ marginTop: 14 }}>
          {rows.map(([k, t, s]) => {
            const on = linked[k];
            const last = on && count === 1;
            return (
              <View key={k} style={styles.row}>
                <View style={{ width: 40, alignItems: 'center' }}>
                  {k === 'phone' ? (
                    <View style={styles.mIc}>
                      <Icon name="phone" size={20} color={colors.brand} />
                    </View>
                  ) : (
                    <BrandIcon name={k} size={24} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={styles.t}>{t}</Text>
                    {k === 'phone' && <Tag>{L('Asosiy', 'Основной', 'Primary')}</Tag>}
                  </View>
                  <Text style={styles.s}>{on ? s || L('Ulangan', 'Подключён', 'Linked') : L('Ulanmagan', 'Не подключён', 'Not linked')}</Text>
                </View>
                <Button
                  small
                  variant={on ? 'secondary' : 'primary'}
                  disabled={last}
                  title={on ? L('Uzish', 'Отвязать', 'Unlink') : L('Ulash', 'Привязать', 'Link')}
                  onPress={() => {
                    if (k !== 'phone' && !on) {
                      toast(L(`${t} tez orada`, `${t} скоро`, `${t} coming soon`));
                      return;
                    }
                    if (!toggleLinked(k)) toast(L('Oxirgi usulni uzib boʻlmaydi', 'Последний способ отвязать нельзя', 'You cannot remove the last method'));
                  }}
                />
              </View>
            );
          })}
        </RowCard>
        <Note icon="lock" style={{ marginTop: 14 }}>
          {L(
            'Oxirgi ishlaydigan usulni uzib boʻlmaydi. Ism, email yoki raqam mos kelishi akkauntlarni avtomatik birlashtirmaydi.',
            'Последний рабочий способ отвязать нельзя. Совпадение имени, email или номера не объединяет аккаунты автоматически.',
            'You cannot remove the last working method. Matching names, emails or numbers never merge accounts automatically.',
          )}
        </Note>
        <Button icon="phone" variant="secondary" style={{ marginTop: 10 }} title={L('Raqamni oʻzgartirish', 'Сменить номер', 'Change number')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  p: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.fg2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  mIc: {
    width: 40,
    height: 40,
    borderRadius: 13,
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
});
