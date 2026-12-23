import {
  DEFAULT_SETTINGS,
  DEFAULT_TEAMS,
  GameBackupBundle,
  GameSettings,
  StoredSongRecord,
  Team,
} from '../types/game';

const DB_NAME = 'sambung_lirik_db';
const DB_VERSION = 1;
const STORE_SONGS = 'songs';
const STORE_KV = 'kv';

const KV_TEAMS = 'teams';
const KV_SETTINGS = 'settings';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SONGS)) {
        db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Gagal membuka IndexedDB'));
  });
}

export async function getAllSongs(): Promise<StoredSongRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readonly');
    const store = tx.objectStore(STORE_SONGS);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as StoredSongRecord[]).sort((a, b) => a.order - b.order);
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Gagal membaca daftar lagu'));
  });
}

export async function saveSong(song: StoredSongRecord): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).put(song);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Gagal menyimpan lagu'));
  });
}

export async function saveSongsBulk(songs: StoredSongRecord[]): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    const store = tx.objectStore(STORE_SONGS);
    for (const song of songs) {
      store.put(song);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Gagal menyimpan daftar lagu'));
  });
}

export async function deleteSongById(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Gagal menghapus lagu'));
  });
}

export async function clearAllSongs(): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Gagal mengosongkan lagu'));
  });
}

async function getKV<T>(key: string, fallback: T): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const req = tx.objectStore(STORE_KV).get(key);
    req.onsuccess = () => {
      resolve(req.result !== undefined ? (req.result as T) : fallback);
    };
    req.onerror = () => reject(req.error ?? new Error(`Gagal membaca ${key}`));
  });
}

async function setKV<T>(key: string, value: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Gagal menyimpan ${key}`));
  });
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
