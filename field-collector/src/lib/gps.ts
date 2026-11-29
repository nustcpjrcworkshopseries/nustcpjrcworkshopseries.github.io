import * as Location from 'expo-location';

export interface GpsFix {
  latitude: number;
  longitude: number;
  accuracy: number | null; // metres, estimated
  altitude: number | null;
  samples: number;
}

export interface GpsOptions {
  /** Stop early once a reading is at least this good (metres). */
  targetAccuracy?: number;
  /** Minimum readings to average before stopping early. */
  minSamples?: number;
  /** Give up waiting after this long and use the best readings so far. */
  maxWaitMs?: number;
  onProgress?: (fix: GpsFix) => void;
}

/**
 * Combine readings into one point. Each reading is weighted by 1/accuracy²,
 * so tight fixes dominate and the occasional wild one barely moves the result.
 */
function average(readings: Location.LocationObject[]): GpsFix {
  // Keep the better half once there are enough readings to choose from.
  const sorted = [...readings].sort(
    (a, b) => (a.coords.accuracy ?? Infinity) - (b.coords.accuracy ?? Infinity),
  );
  const used = sorted.length >= 6 ? sorted.slice(0, Math.ceil(sorted.length / 2)) : sorted;

  let wSum = 0, lat = 0, lon = 0, alt = 0, altW = 0;
  for (const r of used) {
    const acc = Math.max(r.coords.accuracy ?? 50, 0.5);
    const w = 1 / (acc * acc);
    wSum += w;
    lat += r.coords.latitude * w;
    lon += r.coords.longitude * w;
    if (r.coords.altitude != null) {
      alt += r.coords.altitude * w;
      altW += w;
    }
  }
  return {
    latitude: lat / wSum,
    longitude: lon / wSum,
    // Error of a weighted mean of independent readings.
    accuracy: Math.sqrt(1 / wSum),
    altitude: altW > 0 ? alt / altW : null,
    samples: used.length,
  };
}

/**
 * Collects high-accuracy readings for a short while and returns their
 * weighted average. Works without internet: it uses the GNSS receiver only.
 */
export async function captureHighPrecisionFix(opts: GpsOptions = {}): Promise<GpsFix> {
  const { targetAccuracy = 3, minSamples = 5, maxWaitMs = 30_000, onProgress } = opts;

  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Location permission was not granted.');
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new Error('Location services are turned off. Turn on GPS and try again.');
  }

  const readings: Location.LocationObject[] = [];

  return new Promise<GpsFix>((resolve, reject) => {
    let sub: Location.LocationSubscription | null = null;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub?.remove();
      if (readings.length === 0) reject(new Error('No GPS signal. Move to open sky and try again.'));
      else resolve(average(readings));
    };

    const timer = setTimeout(finish, maxWaitMs);

    Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 1000,
        distanceInterval: 0,
        mayShowUserSettingsDialog: true,
      },
      (loc) => {
        if (done) return;
        // Ignore cached / network-only fixes that are clearly too coarse.
        if (loc.coords.accuracy != null && loc.coords.accuracy > 100) return;
        readings.push(loc);
        const current = average(readings);
        onProgress?.(current);
        const best = Math.min(...readings.map((r) => r.coords.accuracy ?? Infinity));
        if (readings.length >= minSamples && best <= targetAccuracy) finish();
      },
      (err) => {
        if (!done && readings.length === 0) {
          done = true;
          clearTimeout(timer);
          sub?.remove();
          reject(new Error(err));
        }
      },
    )
      .then((s) => {
        if (done) s.remove();
        else sub = s;
      })
      .catch((e) => {
        done = true;
        clearTimeout(timer);
        reject(e);
      });
  });
}

/** Distance in metres between two points (haversine). */
export function distanceMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
