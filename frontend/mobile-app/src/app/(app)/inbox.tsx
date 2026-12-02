import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { operations, type InboxItem } from '../../api/operations';
import { Icon } from '../../components/Icon';
import { LoadState } from '../../components/LoadState';
import { Header } from '../../components/ui';
import { shortDate } from '../../data/support';
import { useLoad } from '../../hooks/useLoad';
import { useL, useT } from '../../i18n';
import { colors, fonts } from '../../theme';

/** Notification inbox (Operations /v1/me/notifications); opening a message marks it read. */
export default function Inbox() {
  const L = useL();
  const { lang } = useT();
  const inbox = useLoad(() => operations.inbox(), [lang]);
  useFocusEffect(useCallback(() => inbox.reload(), [inbox.reload]));
  const read = (n: InboxItem) => {
    if (n.read) return;
    inbox.setData?.(
      (d) =>
        d && {
          ...d,
          unread_count: Math.max(0, d.unread_count - 1),
          items: d.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
        },
    );
    void operations.markRead(n.id).catch(() => undefined);
  };
  const all = async () => {
    await operations.markAllRead().catch(() => undefined);
    inbox.reload();
  };
  const items = inbox.data?.items ?? [];
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header
        title={L('Bildirishnomalar', 'Уведомления', 'Notifications')}
        right={
          inbox.data?.unread_count ? (
            <Pressable onPress={all} hitSlop={8}>
              <Text style={styles.all}>{L('Hammasini oʻqish', 'Прочитать все', 'Mark all read')}</Text>
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 24,
          gap: 10,
        }}
      >
        {items.map((n) => (
          <Pressable key={n.id} onPress={() => read(n)} style={[styles.card, !n.read && styles.unread]}>
            <View style={[styles.ic, n.personal && { backgroundColor: colors.lime50 }]}>
              <Icon name={n.personal ? 'help' : 'bell'} size={18} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.t}>{n.title}</Text>
              <Text style={styles.b}>{n.body}</Text>
              <Text style={styles.d}>{shortDate(n.created_at)}</Text>
            </View>
            {!n.read && <View style={styles.dot} />}
          </Pressable>
        ))}
        {!items.length && (
          <LoadState loading={inbox.loading} error={inbox.error} onRetry={inbox.reload} empty={L('Hozircha xabar yoʻq.', 'Сообщений пока нет.', 'No messages yet.')} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  all: { fontFamily: fonts.semibold, fontSize: 13, color: colors.brand },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#fff',
  },
  unread: { borderWidth: 1.5, borderColor: colors.lime100 },
  ic: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  t: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  b: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.fg2,
    marginTop: 2,
  },
  d: {
    fontFamily: fonts.regular,
    fontSize: 11,
    color: colors.fg3,
    marginTop: 6,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.limeStrong,
    marginTop: 6,
  },
});
