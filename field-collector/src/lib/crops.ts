import { cachedCrops, replaceCropCache, unsyncedCropCounts, type CachedCrop } from './db';
import { supabase } from './supabase';

/**
 * Once a user has saved this many records, the list is ordered by what that
 * user records most often. Before that, it follows the whole database.
 */
export const PERSONAL_RANKING_THRESHOLD = 20;

export interface RankedCrop extends CachedCrop {
  mode: 'personal' | 'global';
}

/** Pull the latest counts from the server into the local cache (no-op when offline). */
export async function refreshCropCache(userId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('crop_type_ranking');
  if (error || !data) return false;
  await replaceCropCache(
    userId,
    (data as CachedCrop[]).map((c) => ({
      id: c.id,
      name: c.name,
      global_count: Number(c.global_count),
      my_count: Number(c.my_count),
    })),
  );
  return true;
}

/** Crop list for the form, sorted for this user. Works fully offline from the cache. */
export async function rankedCrops(userId: string): Promise<RankedCrop[]> {
  const [crops, local] = await Promise.all([cachedCrops(), unsyncedCropCounts(userId)]);

  // Records still waiting on this phone count towards both totals.
  const merged = crops.map((c) => {
    const extra = local.get(c.id) ?? 0;
    return { ...c, global_count: c.global_count + extra, my_count: c.my_count + extra };
  });

  const myTotal = merged.reduce((sum, c) => sum + c.my_count, 0);
  const mode: RankedCrop['mode'] = myTotal >= PERSONAL_RANKING_THRESHOLD ? 'personal' : 'global';

  merged.sort((a, b) => {
    if (mode === 'personal' && b.my_count !== a.my_count) return b.my_count - a.my_count;
    if (b.global_count !== a.global_count) return b.global_count - a.global_count;
    return a.name.localeCompare(b.name);
  });

  return merged.map((c) => ({ ...c, mode }));
}
