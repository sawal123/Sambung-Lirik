import { LyricLine } from '../types/game';
import { clamp, sliceAudioToMonoWavBase64 } from './audioUtils';

interface TranscribeParams {
  audioBlob: Blob;
  startSec: number;
  endSec: number;
  duration: number;
  title?: string;
  artist?: string;
  apiKey: string;
}

interface GeminiTranscriptPayload {
  lines?: Array<{
    time?: number;
    text?: string;
  }>;
}

interface GeminiModelInfo {
  name?: string;
  supportedGenerationMethods?: string[];
}

const FALLBACK_MODELS = [
  'gemini-flash-latest',
  'gemini-3.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

function scoreGeminiModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (!lower.startsWith('gemini-')) return -1000;
  // Abaikan model khusus non-audio-transkripsi
  if (
    /(embedding|imagen|veo|tts|aqa|image|robotics|computer-use|native-audio|live|thinking-exp|bisheng|nano)/i.test(
      lower
    )
  ) {
    return -1000;
  }

  // Alias resmi selalu cocok
  if (lower === 'gemini-flash-latest') return 900;

  let score = 0;
  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    const major = parseInt(verMatch[1], 10) || 0;
    const minor = parseInt(verMatch[2] || '0', 10) || 0;
    score += major * 100 + minor * 10;
  }

  if (lower.includes('flash') && !lower.includes('lite')) score += 60;
  else if (lower.includes('flash-lite')) score += 45;
  else if (lower.includes('pro')) score += 20;

  // Utamakan rilis stabil dibanding preview/exp jika versinya sama
  if (lower.includes('exp') || lower.includes('preview')) score -= 8;
  // Hindari versi bertanggal lama jika ada alias utama
  if (/-\d{3,}$/.test(lower) || /-\d{2}-\d{4}/.test(lower)) score -= 5;

  return score;
}

/**
 * Mengambil daftar model Gemini aktif dari API secara otomatis agar selalu memakai
 * model Flash terbaru yang tersedia untuk API Key pengguna.
 */
async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(
        apiKey
      )}`
    );
    if (!res.ok) {
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        let msg = `HTTP ${res.status}`;
        try {
          const j = (await res.json()) as { error?: { message?: string } };
          if (j?.error?.message) msg = j.error.message;
        } catch {
          // ignore
        }
        throw new Error(
          `API Key tidak valid atau ditolak (${msg}). Pastikan API Key dari Google AI Studio benar.`
        );
      }
      return FALLBACK_MODELS;
    }

    const json = (await res.json()) as { models?: GeminiModelInfo[] };
    const candidates = (json.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name || '').replace(/^models\//, '').trim())
      .filter((id) => id.length > 0 && scoreGeminiModel(id) > 0)
      .sort((a, b) => scoreGeminiModel(b) - scoreGeminiModel(a));

    if (candidates.length === 0) return FALLBACK_MODELS;
    return Array.from(new Set(candidates)).slice(0, 5);
  } catch (err) {
    if (err instanceof Error && err.message.includes('API Key tidak valid')) {
      throw err;
    }
    return FALLBACK_MODELS;
  }
}

async function callGeminiAudioModel(
  model: string,
  apiKey: string,
  audioBase64: string,
  prompt: string
): Promise<{ ok: boolean; status: number; data: unknown; errorText: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey.trim()
  )}`;

  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: audioBase64,
            },
          },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          lines: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                time: {
                  type: 'NUMBER',
                  description:
                    'Waktu mulai baris lirik dalam detik relatif terhadap awal klip audio ini (misal 2.4)',
                },
                text: {
                  type: 'STRING',
                  description: 'Teks lirik yang dinyanyikan vokal pada baris tersebut',
                },
              },
              required: ['time', 'text'],
            },
          },
        },
        required: ['lines'],
      },
    },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let errText = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        errText = errJson.error.message;
      }
    } catch {
      // ignore json parse error
    }
    return { ok: false, status: res.status, data: null, errorText: errText };
  }

  const data = await res.json();
  return { ok: true, status: res.status, data, errorText: '' };
}

/**
 * Menggunakan Gemini API untuk mendengarkan langsung suara nyanyian pada file audio
 * (termasuk lagu Indonesia, Inggris, maupun Mashup/Remix) dan menghasilkan baris lirik + timestamp akurat.
 */
export async function transcribeLyricsWithGemini({
  audioBlob,
  startSec,
  endSec,
  duration,
  title,
  artist,
  apiKey,
}: TranscribeParams): Promise<LyricLine[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Masukkan Gemini API Key terlebih dahulu.');
  }

  // Temukan model Gemini aktif terlebih dahulu + kompres audio secara paralel
  const [modelsToTry, sliced] = await Promise.all([
    discoverGeminiModels(cleanKey),
    sliceAudioToMonoWavBase64(audioBlob, startSec, endSec),
  ]);

  const { base64, actualStart, actualEnd } = sliced;
  const clipDuration = actualEnd - actualStart;

  const metaHint = [
    title?.trim() ? `Judul referensi: ${title.trim()}` : '',
    artist?.trim() ? `Penyanyi referensi: ${artist.trim()}` : '',
  ]
    .filter(Boolean)
    .join('. ');

  const prompt = [
    `Dengarkan audio lagu berdurasi ${clipDuration.toFixed(1)} detik ini dengan sangat teliti.`,
    metaHint ? `${metaHint}.` : '',
    'Tugasmu: transkripsikan SELURUH lirik yang benar-benar dinyanyikan oleh vokal di audio ini dari detik 0 sampai selesai, baris demi baris.',
    'Aturan penting:',
    '1. Tulis lirik persis seperti yang terdengar dinyanyikan (termasuk jika ini mashup gabungan dua lagu atau cover).',
    '2. Untuk setiap baris, berikan `time` (dalam detik, angka desimal seperti 1.4, 5.8, 12.2) yang tepat saat vokal MULAI menyanyikan baris tersebut di klip audio ini (mulai dari 0).',
    '3. Pecah menjadi frasa/baris alami yang pendek dan jelas (sekitar 4-10 kata per baris) agar enak dibaca di layar panggung.',
    '4. Abaikan bagian musik instrumental tanpa vokal. Jangan mengarang lirik yang tidak terdengar di audio.',
    '5. Kembalikan JSON dengan format { "lines": [{ "time": number, "text": string }] }.',
  ]
    .filter(Boolean)
    .join('\n');

  let lastError = 'Gagal menghubungi Gemini API.';
  let rawData: unknown = null;

  for (const model of modelsToTry) {
    const resp = await callGeminiAudioModel(model, cleanKey, base64, prompt);
    if (resp.ok) {
      rawData = resp.data;
      break;
    }

    const lowerErr = resp.errorText.toLowerCase();
    if (
      resp.status === 401 ||
      resp.status === 403 ||
      lowerErr.includes('api key not valid') ||
      lowerErr.includes('api_key_invalid')
    ) {
      throw new Error(
        `API Key tidak valid atau ditolak (${resp.errorText}). Pastikan API Key dari Google AI Studio benar.`
      );
    }

    lastError = `${model}: ${resp.errorText}`;

    // Jika model sudah deprecated/tidak tersedia/rate-limit, coba model berikutnya dalam daftar
    if (resp.status === 404 || resp.status === 429 || resp.status === 400 || resp.status === 503) {
      continue;
    }
    break;
  }

  if (!rawData) {
    if (lastError.toLowerCase().includes('quota') || lastError.includes('429')) {
      throw new Error(
        'Batas kuota gratis Gemini API sementara tercapai. Tunggu 1 menit lalu coba lagi (atau pilih mode "Klip Soal + Jawaban" agar lebih hemat kuota).'
      );
    }
    throw new Error(`Transkripsi AI gagal (${lastError}).`);
  }

  const candidates = (
    rawData as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    }
  )?.candidates;
  const textResponse = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textResponse) {
    throw new Error('Gemini tidak mengembalikan teks lirik. Coba ulangi lagi.');
  }

  let parsed: GeminiTranscriptPayload;
  try {
    parsed = JSON.parse(textResponse) as GeminiTranscriptPayload;
  } catch {
    const cleaned = textResponse.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    parsed = JSON.parse(cleaned) as GeminiTranscriptPayload;
  }

  const rawLines = Array.isArray(parsed?.lines) ? parsed.lines : [];
  const normalized: LyricLine[] = rawLines
    .filter((item) => typeof item?.text === 'string' && item.text.trim().length > 0)
    .map((item) => {
      const relTime = typeof item.time === 'number' && Number.isFinite(item.time) ? item.time : 0;
      const absTime = clamp(actualStart + Math.max(0, relTime), 0, Math.max(duration, actualEnd));
      return {
        time: Number(absTime.toFixed(2)),
        text: item.text!.trim(),
      };
    })
    .sort((a, b) => a.time - b.time);

  if (normalized.length === 0) {
    throw new Error('Tidak terdeteksi vokal/lirik pada rentang audio ini.');
  }

  return normalized;
}
