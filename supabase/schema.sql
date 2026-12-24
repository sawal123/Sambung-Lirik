-- Schema Supabase untuk aplikasi Sambung Lirik.
-- Aman dijalankan di project Supabase yang juga dipakai project lain:
-- semua nama tabel/bucket/policy/index memakai prefix sambung_lirik_.
-- Tidak ada DROP TABLE, TRUNCATE, atau reset data project lain.
-- Jalankan file ini sekali di Supabase Dashboard > SQL Editor.

create table if not exists public.sambung_lirik_songs (
  id text primary key,
  title text not null default '',
  artist text not null default '',
  hint text not null default '',
  lyric_before text not null default '',
  lyric_answer text not null default '',
  synced_lyrics jsonb,
  start_time double precision not null default 0,
  cut_time double precision not null default 0,
  end_time double precision not null default 0,
  points integer not null default 100,
  audio_file_name text not null default '',
  audio_mime_type text not null default 'audio/mpeg',
  audio_path text not null default '',
  duration double precision not null default 0,
  sort_order integer not null default 0,
  created_at bigint not null default 0
);

create index if not exists sambung_lirik_songs_sort_order_idx
  on public.sambung_lirik_songs (sort_order);

create table if not exists public.sambung_lirik_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.sambung_lirik_songs enable row level security;
alter table public.sambung_lirik_kv enable row level security;

drop policy if exists "sambung_lirik_songs_public_all" on public.sambung_lirik_songs;
create policy "sambung_lirik_songs_public_all" on public.sambung_lirik_songs
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "sambung_lirik_kv_public_all" on public.sambung_lirik_kv;
create policy "sambung_lirik_kv_public_all" on public.sambung_lirik_kv
  for all to anon, authenticated using (true) with check (true);

insert into storage.buckets (id, name, public)
values ('sambung-lirik-audio', 'sambung-lirik-audio', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "sambung_lirik_audio_public_select" on storage.objects;
create policy "sambung_lirik_audio_public_select" on storage.objects
  for select to anon, authenticated using (bucket_id = 'sambung-lirik-audio');

drop policy if exists "sambung_lirik_audio_public_insert" on storage.objects;
create policy "sambung_lirik_audio_public_insert" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'sambung-lirik-audio');

drop policy if exists "sambung_lirik_audio_public_update" on storage.objects;
create policy "sambung_lirik_audio_public_update" on storage.objects
  for update to anon, authenticated using (bucket_id = 'sambung-lirik-audio') with check (bucket_id = 'sambung-lirik-audio');

drop policy if exists "sambung_lirik_audio_public_delete" on storage.objects;
create policy "sambung_lirik_audio_public_delete" on storage.objects
  for delete to anon, authenticated using (bucket_id = 'sambung-lirik-audio');

notify pgrst, 'reload schema';
