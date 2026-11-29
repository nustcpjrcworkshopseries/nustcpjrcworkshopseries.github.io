import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { refreshCropCache } from './crops';
import { markFailed, markPhotoUploaded, markSynced, unsyncedObservations, type LocalObservation } from './db';
import { readPhotoBytes } from './photos';
import { PHOTO_BUCKET, supabase } from './supabase';

type Listener = () => void;
const listeners = new Set<Listener>();
let running: Promise<SyncResult> | null = null;
let online = false;

export interface SyncResult {
  synced: number;
  failed: number;
  skipped: boolean;
}

/** Subscribe to "local data changed" events (after a save or a sync pass). */
export function onDataChanged(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function notifyDataChanged() {
  listeners.forEach((fn) => fn());
}

export function isOnline() {
  return online;
}

export const photoPath = (o: Pick<LocalObservation, 'user_id' | 'id'>) => `${o.user_id}/${o.id}.jpg`;

async function pushOne(o: LocalObservation) {
  if (!o.photo_uploaded) {
    const bytes = await readPhotoBytes(o.photo_uri);
    const { error } = await supabase.storage
      .from(PHOTO_BUCKET)
      .upload(photoPath(o), bytes, { contentType: 'image/jpeg', upsert: false });
    // A retry after a dropped connection can find the file already there.
    const alreadyThere = error && /exists|duplicate/i.test(error.message);
    if (error && !alreadyThere) throw error;
    await markPhotoUploaded(o.id);
  }

  // ignoreDuplicates → ON CONFLICT DO NOTHING, so retries never double-insert.
  const { error } = await supabase.from('observations').upsert(
    {
      id: o.id,
      user_id: o.user_id,
      crop_type_id: o.crop_type_id,
      photo_path: photoPath(o),
      latitude: o.latitude,
      longitude: o.longitude,
      gps_latitude: o.gps_latitude,
      gps_longitude: o.gps_longitude,
      gps_accuracy_m: o.gps_accuracy_m,
      gps_altitude_m: o.gps_altitude_m,
      gps_samples: o.gps_samples,
      adjusted: !!o.adjusted,
      notes: o.notes,
      captured_at: o.captured_at,
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (error) throw error;
  await markSynced(o.id);
}

/** Upload everything still waiting on this phone. Safe to call any time. */
export function syncNow(): Promise<SyncResult> {
  if (running) return running;
  running = (async () => {
    try {
      const state = await NetInfo.fetch();
      if (!state.isConnected || state.isInternetReachable === false) {
        return { synced: 0, failed: 0, skipped: true };
      }
      // getSession refreshes an expired token now that we are online.
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) return { synced: 0, failed: 0, skipped: true };

      let synced = 0;
      let failed = 0;
      for (const o of await unsyncedObservations(userId)) {
        try {
          await pushOne(o);
          synced++;
        } catch (e) {
          failed++;
          await markFailed(o.id, e instanceof Error ? e.message : String(e));
        }
        notifyDataChanged();
      }
      await refreshCropCache(userId);
      notifyDataChanged();
      return { synced, failed, skipped: false };
    } finally {
      running = null;
    }
  })();
  return running;
}

let started = false;

/** Start automatic syncing: on reconnect, on app foreground, and every few minutes. */
export function startAutoSync() {
  if (started) return;
  started = true;

  NetInfo.addEventListener((state) => {
    const nowOnline = !!state.isConnected && state.isInternetReachable !== false;
    const cameOnline = nowOnline && !online;
    online = nowOnline;
    notifyDataChanged();
    if (cameOnline) void syncNow();
  });

  AppState.addEventListener('change', (s) => {
    if (s === 'active') void syncNow();
  });

  setInterval(() => void syncNow(), 5 * 60 * 1000);
}
