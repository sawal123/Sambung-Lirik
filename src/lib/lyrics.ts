import { LyricLine } from '../types/game';

export interface LrcLibResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/**
 * Parse format LRC standar ([mm:ss.xx] teks lirik) menjadi array terurut berdasarkan waktu.
 */
export function parseLrc(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;

    while ((match = tagRegex.exec(raw)) !== null) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const fracStr = match[3] || '0';
      const frac =
        fracStr.length === 1
          ? parseInt(fracStr, 10) / 10
          : fracStr.length === 2
            ? parseInt(fracStr, 10) / 100
            : parseInt(fracStr, 10) / 1000;
      timestamps.push(mins * 60 + secs + frac);
    }

    const text = raw.replace(tagRegex, '').trim();
    if (!text || timestamps.length === 0) continue;

    for (const time of timestamps) {
      lines.push({ time: Number(time.toFixed(2)), text });
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

function cleanSearchTerm(input: string): string {
  return input
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(
      /\b(mashup|remix|cover|official|video|mv|lyrics?|lirik|audio|karaoke|instrumental|hd|hq|mp3|slowed|reverb|sped\s*up|acoustic|live|version)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function splitMashupParts(input: string): string[] {
  return input
    .split(/\s+(?:x|vs\.?|&|\+|\/)\s+/i)
    .map((p) => cleanSearchTerm(p))
    .filter((p) => p.length > 0);
}

async function fetchLrcLib(params: URLSearchParams): Promise<LrcLibResult[]> {
  const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Gagal menghubungi server lirik (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as LrcLibResult[];
  return Array.isArray(data) ? data : [];
}

/**
 * Mencari lirik otomatis dari database gratis LRCLIB (tanpa API key, mendukung CORS).
 * Otomatis membersihkan kata seperti "Mashup/Official/Lyrics" dan memecah judul mashup ("A X B").
 */
export async function searchLyricsOnline(
  query: string,
  artist?: string
): Promise<LrcLibResult[]> {
  const q = cleanSearchTerm(query);
  const a = cleanSearchTerm(artist || '');
  if (!q && !a) return [];

  const params = new URLSearchParams();
  if (q && a) {
    params.set('track_name', q);
    params.set('artist_name', a);
  } else {
    params.set('q', q || a);
  }

  let data = await fetchLrcLib(params);

  // Fallback 1: query gabungan `q`
  if (data.length === 0 && q && a) {
    data = await fetchLrcLib(new URLSearchParams({ q: `${q} ${a}` }));
  }

  // Fallback 2: jika judul/artis berupa mashup ("Duka X Serana" / "Last Child X For Revenge"), pecah & cari masing-masing
  if (data.length === 0) {
    const titleParts = splitMashupParts(query);
    const artistParts = splitMashupParts(artist || '');
    const searches: Promise<LrcLibResult[]>[] = [];

    if (titleParts.length > 1) {
      titleParts.forEach((tp, idx) => {
        const ap = artistParts[idx] || (artistParts.length === 1 ? artistParts[0] : '');
        const p = new URLSearchParams();
        if (ap) {
          p.set('track_name', tp);
          p.set('artist_name', ap);
        } else {
          p.set('q', tp);
        }
        searches.push(fetchLrcLib(p).catch(() => []));
      });
    } else if (q && a) {
      // Fallback 3: cari berdasarkan judul saja tanpa artis
      searches.push(fetchLrcLib(new URLSearchParams({ q })).catch(() => []));
    }

    if (searches.length > 0) {
      const merged = (await Promise.all(searches)).flat();
      const seen = new Set<number>();
      data = merged.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    }
  }

  // Prioritaskan hasil yang memiliki syncedLyrics (timestamp)
  return data
    .filter((item) => Boolean(item.syncedLyrics || item.plainLyrics))
    .sort((x, y) => Number(Boolean(y.syncedLyrics)) - Number(Boolean(x.syncedLyrics)));
}

/**
 * Otomatis membagi lirik bertimestamp (LRC) menjadi:
 * - lyricBefore: seluruh baris lirik dari startTime sampai tepat sebelum titik cut
 * - lyricAnswer: baris-baris lirik lanjutan dari titik cut sampai endTime
 */
export function extractLyricsByCutWindow(
  syncedLyrics: LyricLine[],
  startTime: number,
  cutTime: number,
  endTime: number
): { lyricBefore: string; lyricAnswer: string } {
  if (!syncedLyrics || syncedLyrics.length === 0) {
    return { lyricBefore: '', lyricAnswer: '' };
  }

  // Toleransi kecil agar baris yang mulai sesaat sebelum startTime atau pas di dekat cut tidak terlewat
  const beforeLines = syncedLyrics.filter(
    (line) => line.time >= Math.max(0, startTime - 0.8) && line.time < cutTime - 0.15
  );
  const answerLines = syncedLyrics.filter(
    (line) => line.time >= cutTime - 0.15 && line.time <= endTime + 0.35
  );

  // Jika answerLines kosong (misal cutTime di antara dua baris jauh), ambil 1-2 baris pertama setelah cutTime
  const finalAnswer =
    answerLines.length > 0
      ? answerLines
      : syncedLyrics.filter((line) => line.time >= cutTime - 0.15).slice(0, 2);

  return {
    lyricBefore: beforeLines.map((l) => l.text).join('\n'),
    lyricAnswer: finalAnswer.map((l) => l.text).join('\n'),
  };
}
