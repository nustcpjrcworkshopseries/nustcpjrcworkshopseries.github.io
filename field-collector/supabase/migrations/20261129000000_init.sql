-- Field Collector: initial schema
-- Run with `supabase db push` or paste into the Supabase SQL editor.

-- ---------------------------------------------------------------------------
-- Crop types (the prefilled pick list)
-- ---------------------------------------------------------------------------
create table if not exists public.crop_types (
  id          serial primary key,
  name        text not null unique,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

insert into public.crop_types (name) values
  ('Corn'),
  ('Soybean'),
  ('Wheat'),
  ('Winter wheat'),
  ('Rice'),
  ('Cotton'),
  ('Sugarcane'),
  ('Barley'),
  ('Sorghum'),
  ('Other')
on conflict (name) do nothing;

alter table public.crop_types enable row level security;

drop policy if exists "crop types readable by signed-in users" on public.crop_types;
create policy "crop types readable by signed-in users"
  on public.crop_types for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Observations (one submitted form)
-- The id is generated on the phone so an offline record can be retried
-- any number of times without creating duplicates.
-- ---------------------------------------------------------------------------
create table if not exists public.observations (
  id               uuid primary key,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  crop_type_id     integer not null references public.crop_types (id),
  photo_path       text not null,
  -- final point (after any adjustment on the map)
  latitude         double precision not null check (latitude between -90 and 90),
  longitude        double precision not null check (longitude between -180 and 180),
  -- raw fix from the device GPS, kept for quality control
  gps_latitude     double precision not null,
  gps_longitude    double precision not null,
  gps_accuracy_m   double precision,
  gps_altitude_m   double precision,
  gps_samples      integer,
  adjusted         boolean not null default false,
  notes            text,
  captured_at      timestamptz not null,
  created_at       timestamptz not null default now()
);

create index if not exists observations_user_idx on public.observations (user_id);
create index if not exists observations_crop_idx on public.observations (crop_type_id);

alter table public.observations enable row level security;

drop policy if exists "users insert own observations" on public.observations;
create policy "users insert own observations"
  on public.observations for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "users read own observations" on public.observations;
create policy "users read own observations"
  on public.observations for select
  to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Crop ranking: how often each crop occurs overall and for the caller.
-- security definer so the global count can be read without exposing rows.
-- ---------------------------------------------------------------------------
create or replace function public.crop_type_ranking()
returns table (id integer, name text, global_count bigint, my_count bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         c.name,
         count(o.id)                                    as global_count,
         count(o.id) filter (where o.user_id = auth.uid()) as my_count
  from public.crop_types c
  left join public.observations o on o.crop_type_id = c.id
  where c.active
  group by c.id, c.name
  order by global_count desc, c.name asc;
$$;

revoke all on function public.crop_type_ranking() from public, anon;
grant execute on function public.crop_type_ranking() to authenticated;

-- ---------------------------------------------------------------------------
-- Photo storage: private bucket, each user writes under <user id>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('observation-photos', 'observation-photos', false)
on conflict (id) do nothing;

drop policy if exists "users upload own photos" on storage.objects;
create policy "users upload own photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'observation-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "users read own photos" on storage.objects;
create policy "users read own photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'observation-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
