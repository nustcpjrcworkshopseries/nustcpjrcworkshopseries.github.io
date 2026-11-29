import * as SQLite from 'expo-sqlite';

export type SyncStatus = 'pending' | 'synced' | 'error';

export interface LocalObservation {
  id: string;
  user_id: string;
  crop_type_id: number;
  crop_name: string;
  photo_uri: string;
  latitude: number;
  longitude: number;
  gps_latitude: number;
  gps_longitude: number;
  gps_accuracy_m: number | null;
  gps_altitude_m: number | null;
  gps_samples: number;
  adjusted: number; // 0 | 1
  notes: string | null;
  captured_at: string;
  status: SyncStatus;
  photo_uploaded: number; // 0 | 1
  last_error: string | null;
  attempts: number;
}

export interface CachedCrop {
  id: number;
  name: string;
  global_count: number;
  my_count: number;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('field-collector.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS crop_types (
          id INTEGER PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          global_count INTEGER NOT NULL DEFAULT 0,
          my_count INTEGER NOT NULL DEFAULT 0,
          user_id TEXT
        );
        CREATE TABLE IF NOT EXISTS observations (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          crop_type_id INTEGER NOT NULL,
          crop_name TEXT NOT NULL,
          photo_uri TEXT NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL,
          gps_latitude REAL NOT NULL,
          gps_longitude REAL NOT NULL,
          gps_accuracy_m REAL,
          gps_altitude_m REAL,
          gps_samples INTEGER NOT NULL DEFAULT 1,
          adjusted INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          captured_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          photo_uploaded INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          attempts INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS observations_status_idx ON observations (status);
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function insertObservation(o: Omit<LocalObservation, 'status' | 'photo_uploaded' | 'last_error' | 'attempts'>) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO observations (id, user_id, crop_type_id, crop_name, photo_uri, latitude, longitude,
       gps_latitude, gps_longitude, gps_accuracy_m, gps_altitude_m, gps_samples, adjusted, notes, captured_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      o.id, o.user_id, o.crop_type_id, o.crop_name, o.photo_uri, o.latitude, o.longitude,
      o.gps_latitude, o.gps_longitude, o.gps_accuracy_m, o.gps_altitude_m, o.gps_samples,
      o.adjusted, o.notes, o.captured_at,
    ],
  );
}

export async function listObservations(userId: string): Promise<LocalObservation[]> {
  const db = await getDb();
  return db.getAllAsync<LocalObservation>(
    'SELECT * FROM observations WHERE user_id = ? ORDER BY captured_at DESC',
    [userId],
  );
}

export async function unsyncedObservations(userId: string): Promise<LocalObservation[]> {
  const db = await getDb();
  return db.getAllAsync<LocalObservation>(
    "SELECT * FROM observations WHERE user_id = ? AND status != 'synced' ORDER BY captured_at ASC",
    [userId],
  );
}

export async function markPhotoUploaded(id: string) {
  const db = await getDb();
  await db.runAsync('UPDATE observations SET photo_uploaded = 1 WHERE id = ?', [id]);
}

export async function markSynced(id: string) {
  const db = await getDb();
  await db.runAsync("UPDATE observations SET status = 'synced', last_error = NULL WHERE id = ?", [id]);
}

export async function markFailed(id: string, message: string) {
  const db = await getDb();
  await db.runAsync(
    "UPDATE observations SET status = 'error', last_error = ?, attempts = attempts + 1 WHERE id = ?",
    [message, id],
  );
}

export async function replaceCropCache(userId: string, crops: CachedCrop[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM crop_types');
    for (const c of crops) {
      await db.runAsync(
        'INSERT INTO crop_types (id, name, global_count, my_count, user_id) VALUES (?, ?, ?, ?, ?)',
        [c.id, c.name, c.global_count, c.my_count, userId],
      );
    }
  });
}

export async function cachedCrops(): Promise<CachedCrop[]> {
  const db = await getDb();
  return db.getAllAsync<CachedCrop>('SELECT id, name, global_count, my_count FROM crop_types');
}

/** Counts of records saved on this phone that the server has not counted yet. */
export async function unsyncedCropCounts(userId: string): Promise<Map<number, number>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ crop_type_id: number; n: number }>(
    "SELECT crop_type_id, COUNT(*) AS n FROM observations WHERE user_id = ? AND status != 'synced' GROUP BY crop_type_id",
    [userId],
  );
  return new Map(rows.map((r) => [r.crop_type_id, r.n]));
}
