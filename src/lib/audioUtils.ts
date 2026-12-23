export function formatTime(seconds: number, showTenths = true): string {
  if (!Number.isFinite(seconds) || seconds < 0) return showTenths ? '0:00.0' : '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds - Math.floor(seconds)) * 10);
  const secStr = secs.toString().padStart(2, '0');
  return showTenths ? `${mins}:${secStr}.${tenths}` : `${mins}:${secStr}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export interface DecodedWaveform {
  peaks: Float32Array;
  duration: number;
}

/**
 * Decode Blob audio menjadi array puncak amplitudo untuk dirender di Canvas waveform.
 */
export async function extractWaveformPeaks(
  blob: Blob,
  numBars = 600
): Promise<DecodedWaveform> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const totalSamples = channelData.length;
    const blockSize = Math.max(1, Math.floor(totalSamples / numBars));
    const peaks = new Float32Array(numBars);

    let globalMax = 0.001;
    for (let i = 0; i < numBars; i++) {
      const start = i * blockSize;
      const end = Math.min(totalSamples, start + blockSize);
      let maxVal = 0;
      // Step sampling untuk performa cepat pada lagu berdurasi panjang
      const step = Math.max(1, Math.floor((end - start) / 120));
      for (let j = start; j < end; j += step) {
        const abs = Math.abs(channelData[j]);
        if (abs > maxVal) maxVal = abs;
      }
      peaks[i] = maxVal;
      if (maxVal > globalMax) globalMax = maxVal;
    }

    // Normalisasi ke rentang 0..1
    for (let i = 0; i < numBars; i++) {
      peaks[i] = peaks[i] / globalMax;
    }

    return {
      peaks,
      duration: audioBuffer.duration,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Membuat file WAV melodi contoh (18 detik) secara lokal agar pengguna bisa langsung
 * mencoba fitur pemotong waveform dan mode panggung sebelum mengunggah MP3 asli.
 */
export function createDemoSongBlob(): { blob: Blob; duration: number } {
  const sampleRate = 22050;
  const duration = 18;
  const numSamples = sampleRate * duration;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Melodi ceria berpola ritmik agar waveform terlihat hidup & jelas
  const melody = [
    261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66,
    349.23, 392.0, 440.0, 523.25, 493.88, 440.0, 392.0, 329.63,
    293.66, 329.63, 392.0, 523.25, 587.33, 523.25, 440.0, 392.0,
  ];
  const beatDuration = duration / melody.length;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const noteIdx = Math.min(melody.length - 1, Math.floor(t / beatDuration));
    const localT = t - noteIdx * beatDuration;
    const env = Math.exp(-localT * 3.8) * Math.min(1, localT * 60);
    const freq = melody[noteIdx];
    const bassFreq = freq / 2;

    const beatPulse = Math.exp(-((t % 0.5) * 14)) * 0.22;
    const sample =
      (Math.sin(2 * Math.PI * freq * t) * 0.45 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.14 +
        Math.sin(2 * Math.PI * bassFreq * t) * 0.25) *
        env +
      Math.sin(2 * Math.PI * 95 * t) * beatPulse;

    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
  }

  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    duration,
  };
}

/**
 * Memotong rentang audio [startSec..endSec] dari Blob menjadi WAV mono 16-bit terkompresi (16kHz/12kHz)
 * dalam format base64 agar ringan dan cepat dikirim ke Gemini Audio API.
 */
export async function sliceAudioToMonoWavBase64(
  blob: Blob,
  startSec: number,
  endSec: number
): Promise<{ base64: string; actualStart: number; actualEnd: number }> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const totalDur = decoded.duration;
    const actualStart = clamp(startSec, 0, Math.max(0, totalDur - 0.5));
    const actualEnd = clamp(endSec, actualStart + 0.5, totalDur);
    const clipDur = actualEnd - actualStart;

    // Pilih sample rate sesuai durasi agar ukuran upload tetap ringan & cepat
    const targetRate = clipDur > 240 ? 10000 : clipDur > 120 ? 12000 : 16000;
    const srcRate = decoded.sampleRate;
    const srcStartSample = Math.floor(actualStart * srcRate);
    const srcEndSample = Math.min(decoded.length, Math.ceil(actualEnd * srcRate));
    const srcLen = Math.max(1, srcEndSample - srcStartSample);

    // Campur semua channel ke mono
    const numChannels = decoded.numberOfChannels;
    const channelArrays: Float32Array[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channelArrays.push(decoded.getChannelData(ch));
    }

    const outLen = Math.max(1, Math.floor((srcLen / srcRate) * targetRate));
    const ratio = srcRate / targetRate;

    const wavBuffer = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(wavBuffer);

    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, outLen * 2, true);

    for (let i = 0; i < outLen; i++) {
      const srcPos = srcStartSample + i * ratio;
      const idx0 = Math.min(decoded.length - 1, Math.floor(srcPos));
      const idx1 = Math.min(decoded.length - 1, idx0 + 1);
      const frac = srcPos - idx0;

      let mono = 0;
      for (let ch = 0; ch < numChannels; ch++) {
        const s0 = channelArrays[ch][idx0];
        const s1 = channelArrays[ch][idx1];
        mono += s0 + (s1 - s0) * frac;
      }
      mono /= numChannels;

      const clamped = Math.max(-1, Math.min(1, mono));
      view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
    }

    // Konversi Uint8Array ke base64 secara bertahap (aman untuk buffer besar)
    const bytes = new Uint8Array(wavBuffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }

    return {
      base64: btoa(binary),
      actualStart,
      actualEnd,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}
