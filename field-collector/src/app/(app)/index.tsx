import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, Text, View } from 'react-native';
import { Button, colors, styles } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { listObservations, type LocalObservation } from '../../lib/db';
import { isOnline, onDataChanged, syncNow } from '../../lib/sync';
import { supabase } from '../../lib/supabase';

const statusLabel: Record<LocalObservation['status'], { text: string; color: string }> = {
  pending: { text: 'Waiting to upload', color: colors.warn },
  synced: { text: 'Uploaded', color: colors.ok },
  error: { text: 'Upload failed, will retry', color: colors.danger },
};

export default function Home() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const [items, setItems] = useState<LocalObservation[]>([]);
  const [online, setOnline] = useState(isOnline());
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setItems(await listObservations(userId));
    setOnline(isOnline());
  }, [userId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => onDataChanged(() => void load()), [load]);

  const pending = items.filter((i) => i.status !== 'synced').length;

  async function sync() {
    setSyncing(true);
    const r = await syncNow();
    setSyncing(false);
    if (r.skipped) setMessage('No internet connection. Records are saved on this phone.');
    else if (r.failed) setMessage(`${r.synced} uploaded, ${r.failed} failed. They will be retried.`);
    else setMessage(r.synced ? `${r.synced} uploaded.` : 'Everything is up to date.');
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => supabase.auth.signOut()} hitSlop={10}>
              <Text style={{ color: colors.primary, fontWeight: '600' }}>Sign out</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={sync} />}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: online ? colors.ok : colors.warn }} />
              <Text style={[styles.body, { flex: 1 }]}>
                {online ? 'Online' : 'Offline'} · {pending} waiting to upload
              </Text>
            </View>
            {message ? <Text style={styles.muted}>{message}</Text> : null}
            <Button title="New record" onPress={() => router.push('/new')} />
            {pending > 0 ? <Button title="Upload now" variant="secondary" onPress={sync} loading={syncing} /> : null}
          </View>
        }
        ListEmptyComponent={<Text style={[styles.muted, { textAlign: 'center' }]}>No records yet.</Text>}
        renderItem={({ item }) => {
          const s = statusLabel[item.status];
          return (
            <View style={[styles.card, { flexDirection: 'row', gap: 12 }]}>
              <Image source={{ uri: item.photo_uri }} style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: colors.border }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.cardTitle}>{item.crop_name}</Text>
                <Text style={styles.muted}>{new Date(item.captured_at).toLocaleString()}</Text>
                <Text style={styles.muted}>
                  {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}
                  {item.gps_accuracy_m != null ? ` · ±${item.gps_accuracy_m.toFixed(1)} m` : ''}
                  {item.adjusted ? ' · moved on map' : ''}
                </Text>
                <Text style={{ color: s.color, fontSize: 13, fontWeight: '600' }}>{s.text}</Text>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}
