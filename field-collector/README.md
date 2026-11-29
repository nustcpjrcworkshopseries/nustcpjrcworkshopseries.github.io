# Field Collector

A cross-platform (iOS + Android) app for collecting crop observations in the field.
Built with Expo / React Native, with Supabase for accounts, the database and photo storage.

## What it does

- **Register and confirm by email.** Users sign up with email and password. Supabase emails a
  confirmation link; opening it on the phone brings the user back into the app, signed in.
  Until the email is confirmed, sign-in is refused and the user is sent to a "check your inbox" screen
  with a resend button.
- **Crop observation form.**
  1. **Crop type** from a pick list (Corn, Soybean, Wheat, Winter wheat, …). The list is ordered by how
     often each crop appears in the whole database. Once a user has saved 20 records
     (`PERSONAL_RANKING_THRESHOLD` in `src/lib/crops.ts`), it is ordered by what *that user* records most,
     with the overall counts breaking ties.
  2. **Photo** from the camera.
  3. **High-precision GPS**, captured automatically after the photo. The app reads the GNSS receiver for
     up to 30 s (stopping early once readings reach ±3 m), keeps the best half of the readings, and
     averages them weighted by accuracy. The point is shown on a satellite map: the user can drag the pin or
     tap the map to correct it. The raw GPS fix is stored alongside the adjusted point.
  4. Optional notes, then **Submit**.
- **Offline first.** Every submission is written to SQLite on the phone and the photo is kept in app
  storage. A sync engine uploads waiting records when the connection comes back, when the app returns to
  the foreground, every 5 minutes, and on pull-to-refresh. Record ids are generated on the phone, so a retry
  after a dropped connection never creates a duplicate. The crop list is cached so the form works offline.

## Project layout

```
src/app/                 screens (Expo Router)
  (auth)/                sign-in, sign-up, check-email
  auth/callback.tsx      target of the confirmation email link
  (app)/index.tsx        my records + sync status
  (app)/new.tsx          the observation form, camera and map
src/lib/
  supabase.ts            Supabase client (session stored on the device)
  auth.tsx               session context, email-link handling
  db.ts                  local SQLite store (records queue + crop cache)
  crops.ts               crop list ranking
  gps.ts                 high-precision fix (multi-reading weighted average)
  photos.ts              keeps photos until uploaded
  sync.ts                upload queue and automatic sync
supabase/migrations/     database tables, security rules, ranking function, photo bucket
```

## Setup

### 1. Supabase

1. Create a project at supabase.com.
2. Run `supabase/migrations/20261129000000_init.sql` (SQL editor, or `supabase db push`). It creates the
   `crop_types` and `observations` tables, row-level security (users only see their own records), the
   `crop_type_ranking()` function and a private `observation-photos` bucket.
3. **Authentication → Sign In / Providers → Email:** keep *Confirm email* on.
4. **Authentication → URL Configuration → Redirect URLs:** add `fieldcollector://auth/callback`.
   While developing in Expo Go, also add the `exp://…/--/auth/callback` URL the app prints.
5. Edit the crop list in the `crop_types` table at any time; the app picks it up on its next online start.

### 2. App

```bash
cd field-collector
cp .env.example .env    # fill in the Supabase URL + anon key and an Android Google Maps key
npm install
npx expo start
```

The app uses native modules (camera, maps, SQLite), so use a development build rather than Expo Go
for real testing:

```bash
npx expo install expo-dev-client   # once
npx eas-cli@latest build --profile development --platform android   # or ios
```

Android maps need a Google Maps SDK for Android key (`GOOGLE_MAPS_ANDROID_API_KEY`). iOS uses Apple Maps
and needs no key. Before publishing, change the `bundleIdentifier` / `package` in `app.json` from
`com.example.fieldcollector` to your own.

### 3. Release

```bash
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --platform all
```

## Notes and limits

- Map tiles need internet. Offline, the map may be blank, but the GPS fix is still taken and the pin can
  still be moved. Opening the area once while online caches its tiles on most devices.
- Phone GNSS is typically good to about 2–5 m under open sky. Survey-grade (centimetre) accuracy needs an
  external RTK receiver.
- Accounts must be confirmed by email before first sign-in, which needs internet. After that, the user
  stays signed in and can collect offline.
