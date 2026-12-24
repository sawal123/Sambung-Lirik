import {
  DEFAULT_SETTINGS,
  DEFAULT_TEAMS,
  GameBackupBundle,
  GameSettings,
  LyricLine,
  StoredSongRecord,
  Team,
} from '../types/game';
import { supabase } from './supabase';

const SONGS_TABLE = 'sambung_lirik_songs';
const KV_TABLE = 'sambung_lirik_kv';
const AUDIO_BUCKET = 'sambung-lirik-audio';

const KV_TEAMS = 'teams';
const KV_SETTINGS = 'settings';

interface SongRow {
  id: string;
  title: string;
  artist: string;
  hint: string;
  lyric_before: string;
  lyric_answer: string;
  synced_lyrics: LyricLine[] | null;
  start_time: number;
  cut_time: number;
  end_time: number;
  points: number;
  audio_file_name: string;
  audio_mime_type: string;
  audio_path: string;
  duration: number;
  sort_order: number;
  created_at: number;
}

interface AudioUploadPlan {
  path: string;
  previousPath: string | null;
}

const uploadedAudioCache = new Map<string, { blob: Blob; path: string }>();
const pendingUploads = new WeakMap<Blob, Promise<string>>();

function toSongRow(song: StoredSongRecord, audioPath: string): Omit<SongRow, 'audio_path'> & {
  audio_path: string;
} {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    hint: song.hint,
    lyric_before: song.lyricBefore,
    lyric_answer: song.lyricAnswer,
    synced_lyrics: song.syncedLyrics && song.syncedLyrics.length > 0 ? song.syncedLyrics : null,
    start_time: song.startTime,
    cut_time: song.cutTime,
    end_time: song.endTime,
    points: song.points,
    audio_file_name: song.audioFileName,
    audio_mime_type: song.audioMimeType,
    audio_path: audioPath,
    duration: song.duration,
    sort_order: song.order,
    created_at: song.createdAt,
  };
}

function rowToSong(row: SongRow, audioBlob: Blob): StoredSongRecord {
  return {
    id: row.id,
    title: row.title ?? '',
    artist: row.artist ?? '',
    hint: row.hint ?? '',
    lyricBefore: row.lyric_before ?? '',
    lyricAnswer: row.lyric_answer ?? '',
    syncedLyrics: row.synced_lyrics ?? undefined,
    startTime: row.start_time ?? 0,
    cutTime: row.cut_time ?? 0,
    endTime: row.end_time ?? 0,
    points: row.points ?? 100,
    audioFileName: row.audio_file_name ?? '',
    audioMimeType: row.audio_mime_type || 'audio/mpeg',
    duration: row.duration ?? 0,
    order: row.sort_order ?? 0,
    createdAt: Number(row.created_at ?? 0),
    audioBlob,
  };
}

function sanitizeFileName(fileName: string): string {
  const cleaned = fileName.trim().replace(/[^a-zA-Z0-9._-]+/g, '_');
  return (cleaned || 'audio').slice(-120);
}

async function removeAudioObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const uniquePaths = Array.from(new Set(paths));
  const { error } = await supabase.storage.from(AUDIO_BUCKET).remove(uniquePaths);
  if (error) {
    console.warn('Gagal menghapus file audio lama dari Supabase Storage:', error.message);
  }
}

function uploadAudioBlob(song: StoredSongRecord): Promise<string> {
  const existing = pendingUploads.get(song.audioBlob);
  if (existing) return existing;

  const path = `${song.id}/${Date.now()}-${sanitizeFileName(song.audioFileName)}`;
  const promise = (async () => {
    const { error } = await supabase.storage.from(AUDIO_BUCKET).upload(path, song.audioBlob, {
      contentType: song.audioMimeType || 'audio/mpeg',
      cacheControl: '3600',
      upsert: false,
    });
    if (error) {
      throw new Error(
        `Gagal mengunggah audio "${song.title || song.audioFileName}" ke Supabase Storage: ${error.message}`
      );
    }
    return path;
  })();

  pendingUploads.set(song.audioBlob, promise);
  promise.catch(() => {
    pendingUploads.delete(song.audioBlob);
  });
  return promise;
}

async function prepareAudioUpload(song: StoredSongRecord): Promise<AudioUploadPlan> {
  const cached = uploadedAudioCache.get(song.id);
  if (cached && cached.blob === song.audioBlob) {
    return { path: cached.path, previousPath: null };
  }

  const path = await uploadAudioBlob(song);
  return {
    path,
    previousPath: cached?.path ?? null,
  };
}

export async function getAllSongs(): Promise<StoredSongRecord[]> {
  const { data, error } = await supabase
    .from(SONGS_TABLE)
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) {
    throw new Error(`Gagal memuat daftar lagu dari Supabase: ${error.message}`);
  }

  const rows = (data ?? []) as SongRow[];
  return Promise.all(
    rows.map(async (row) => {
      if (!row.audio_path) {
        throw new Error(`Lagu "${row.title}" belum memiliki file audio di Supabase Storage.`);
      }
      const { data: blob, error: downloadError } = await supabase.storage
        .from(AUDIO_BUCKET)
        .download(row.audio_path);

      if (downloadError || !blob) {
        throw new Error(
          `Gagal mengunduh audio "${row.title}" dari Supabase Storage: ${
            downloadError?.message ?? 'file tidak ditemukan'
          }`
        );
      }

      uploadedAudioCache.set(row.id, { blob, path: row.audio_path });
      return rowToSong(row, blob);
    })
  );
}

export async function saveSong(song: StoredSongRecord): Promise<void> {
  const plan = await prepareAudioUpload(song);
  const { error } = await supabase
    .from(SONGS_TABLE)
    .upsert(toSongRow(song, plan.path), { onConflict: 'id' });

  if (error) {
    throw new Error(`Gagal menyimpan lagu "${song.title}" ke Supabase: ${error.message}`);
  }

  uploadedAudioCache.set(song.id, { blob: song.audioBlob, path: plan.path });

  if (plan.previousPath && plan.previousPath !== plan.path) {
    await removeAudioObjects([plan.previousPath]);
  }
}

export async function saveSongsBulk(songs: StoredSongRecord[]): Promise<void> {
  if (songs.length === 0) return;

  const plans = await Promise.all(songs.map(prepareAudioUpload));
  const rows = songs.map((song, idx) => toSongRow(song, plans[idx].path));

  const { error } = await supabase.from(SONGS_TABLE).upsert(rows, { onConflict: 'id' });
  if (error) {
    throw new Error(`Gagal menyimpan daftar lagu ke Supabase: ${error.message}`);
  }

  songs.forEach((song, idx) => {
    uploadedAudioCache.set(song.id, { blob: song.audioBlob, path: plans[idx].path });
  });

  const newPaths = new Set(plans.map((p) => p.path));
  const stalePaths = plans
    .map((p) => p.previousPath)
    .filter((p): p is string => typeof p === 'string' && !newPaths.has(p));
  await removeAudioObjects(stalePaths);
}

export async function deleteSongById(id: string): Promise<void> {
  const { data, error } = await supabase
    .from(SONGS_TABLE)
    .delete()
    .eq('id', id)
    .select('audio_path');

  if (error) {
    throw new Error(`Gagal menghapus lagu dari Supabase: ${error.message}`);
  }

  const paths = ((data ?? []) as Array<{ audio_path: string }>)
    .map((row) => row.audio_path)
    .filter(Boolean);

  const cached = uploadedAudioCache.get(id);
  if (cached) paths.push(cached.path);

  await removeAudioObjects(paths);
  uploadedAudioCache.delete(id);
}

export async function clearAllSongs(): Promise<void> {
  const { data, error } = await supabase
    .from(SONGS_TABLE)
    .delete()
    .not('id', 'is', null)
    .select('audio_path');

  if (error) {
    throw new Error(`Gagal mengosongkan lagu di Supabase: ${error.message}`);
  }

  const paths = ((data ?? []) as Array<{ audio_path: string }>)
    .map((row) => row.audio_path)
    .filter(Boolean);

  await removeAudioObjects(paths);
  uploadedAudioCache.clear();
}

async function getKV<T>(key: string, fallback: T): Promise<T> {
  const { data, error } = await supabase
    .from(KV_TABLE)
    .select('value')
    .eq('key', key)
    .maybeSingle();

  if (error) {
    throw new Error(`Gagal membaca ${key} dari Supabase: ${error.message}`);
  }

  if (!data || data.value === null || data.value === undefined) {
    return fallback;
  }

  return data.value as T;
}

async function setKV<T>(key: string, value: T): Promise<void> {
  const { error } = await supabase
    .from(KV_TABLE)
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

  if (error) {
    throw new Error(`Gagal menyimpan ${key} ke Supabase: ${error.message}`);
  }
}

export async function getTeams(): Promise<Team[]> {
  return getKV<Team[]>(KV_TEAMS, DEFAULT_TEAMS);
}

export async function saveTeams(teams: Team[]): Promise<void> {
  return setKV(KV_TEAMS, teams);
}

export async function getSettings(): Promise<GameSettings> {
  const saved = await getKV<Partial<GameSettings>>(KV_SETTINGS, DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(settings: GameSettings): Promise<void> {
  return setKV(KV_SETTINGS, settings);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      } else {
        reject(new Error('Gagal mengonversi audio ke base64'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Gagal membaca file audio'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const byteChars = atob(base64);
  const chunkSize = 8192;
  const byteArrays: BlobPart[] = [];
  for (let offset = 0; offset < byteChars.length; offset += chunkSize) {
    const slice = byteChars.slice(offset, offset + chunkSize);
    const bytes = new Uint8Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      bytes[i] = slice.charCodeAt(i);
    }
    byteArrays.push(bytes);
  }
  return new Blob(byteArrays, { type: mimeType || 'audio/mpeg' });
}

export async function exportGameBundle(
  songs: StoredSongRecord[],
  teams: Team[],
  settings: GameSettings
): Promise<GameBackupBundle> {
  const exportedSongs = await Promise.all(
    songs.map(async (song) => {
      const { audioBlob, ...meta } = song;
      const audioBase64 = await blobToBase64(audioBlob);
      return { meta, audioBase64 };
    })
  );

  // Jangan sertakan API key pribadi ke dalam file backup yang mungkin dibagikan
  const safeSettings: GameSettings = {
    ...settings,
    geminiApiKey: '',
  };

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    teams,
    songs: exportedSongs,
  };
}

export async function importGameBundle(bundle: GameBackupBundle): Promise<{
  songs: StoredSongRecord[];
  teams: Team[];
  settings: GameSettings;
}> {
  if (!bundle || bundle.version !== 1 || !Array.isArray(bundle.songs)) {
    throw new Error('Format file backup tidak valid.');
  }

  const restoredSongs: StoredSongRecord[] = bundle.songs.map((entry, idx) => ({
    ...entry.meta,
    order: entry.meta.order ?? idx,
    audioBlob: base64ToBlob(entry.audioBase64, entry.meta.audioMimeType),
  }));

  await clearAllSongs();
  await saveSongsBulk(restoredSongs);

  const restoredTeams = Array.isArray(bundle.teams) && bundle.teams.length > 0
    ? bundle.teams
    : DEFAULT_TEAMS;
  const restoredSettings: GameSettings = {
    ...DEFAULT_SETTINGS,
    ...(bundle.settings ?? {}),
  };

  await saveTeams(restoredTeams);
  await saveSettings(restoredSettings);

  return {
    songs: restoredSongs,
    teams: restoredTeams,
    settings: restoredSettings,
  };
}
