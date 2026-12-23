import React, { useRef, useState } from 'react';
import {
  Upload,
  Music,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  FileAudio,
  Check,
  PlayCircle,
  Plus,
} from 'lucide-react';
import { StoredSongRecord } from '../types/game';
import { WaveformCutter } from './WaveformCutter';
import { LyricsFinderPanel } from './LyricsFinderPanel';
import { createDemoSongBlob, formatTime } from '../lib/audioUtils';
import { extractLyricsByCutWindow } from '../lib/lyrics';

interface EditorViewProps {
  songs: StoredSongRecord[];
  selectedSongId: string | null;
  sfxEnabled: boolean;
  geminiApiKey: string;
  onSaveGeminiApiKey: (apiKey: string) => void;
  onSelectSong: (id: string) => void;
  onAddSongs: (newSongs: StoredSongRecord[]) => Promise<void>;
  onUpdateSong: (updated: StoredSongRecord) => Promise<void>;
  onDeleteSong: (id: string) => Promise<void>;
  onReorderSong: (id: string, direction: 'up' | 'down') => Promise<void>;
  onGoToStage: () => void;
}

function getAudioDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = url;
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(30);
    };
  });
}

function parseFilenameToMeta(fileName: string): { title: string; artist: string } {
  const clean = fileName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  const dashIdx = clean.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: clean.slice(0, dashIdx).trim(),
      title: clean.slice(dashIdx + 3).trim(),
    };
  }
  return { title: clean || 'Lagu Baru', artist: '' };
}

export const EditorView: React.FC<EditorViewProps> = ({
  songs,
  selectedSongId,
  sfxEnabled,
  geminiApiKey,
  onSaveGeminiApiKey,
  onSelectSong,
  onAddSongs,
  onUpdateSong,
  onDeleteSong,
  onReorderSong,
  onGoToStage,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceAudioInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [autoSyncOnCut, setAutoSyncOnCut] = useState(true);

  const selectedSong = songs.find((s) => s.id === selectedSongId) ?? songs[0] ?? null;

  const triggerSavedNotice = () => {
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1200);
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(f.name)
    );
    if (files.length === 0) return;

    setUploading(true);
    try {
      const baseOrder = songs.length;
      const created: StoredSongRecord[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const duration = await getAudioDuration(file);
        const { title, artist } = parseFilenameToMeta(file.name);
        const defaultStart = Math.min(duration * 0.15, Math.max(0, duration - 12));
        const defaultCut = Math.min(defaultStart + 10, Math.max(defaultStart + 2, duration * 0.55));
        const defaultEnd = Math.min(defaultCut + 8, duration);

        created.push({
          id: `song-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title,
          artist,
          hint: '',
          lyricBefore: '',
          lyricAnswer: '',
          startTime: Number(defaultStart.toFixed(2)),
          cutTime: Number(defaultCut.toFixed(2)),
          endTime: Number(defaultEnd.toFixed(2)),
          points: 100,
          audioFileName: file.name,
          audioMimeType: file.type || 'audio/mpeg',
          duration,
          order: baseOrder + i,
          createdAt: Date.now() + i,
          audioBlob: file,
        });
      }
      await onAddSongs(created);
      if (created[0]) {
        onSelectSong(created[0].id);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleAddDemoSong = async () => {
    const { blob, duration } = createDemoSongBlob();
    const demoSong: StoredSongRecord = {
      id: `song-demo-${Date.now()}`,
      title: 'Lagu Contoh (Demo Melodi)',
      artist: '7th Anniversary Band',
      hint: 'Contoh soal untuk mencoba fitur potong waveform & layar panggung',
      lyricBefore: 'Hari ini kita berkumpul bersama\nMerayakan langkah indah yang telah kita lewati',
      lyricAnswer: 'Tujuh tahun melangkah, bersinar bersama selamanya!',
      syncedLyrics: [
        { time: 1.5, text: 'Hari ini kita berkumpul bersama' },
        { time: 5.2, text: 'Merayakan langkah indah yang telah kita lewati' },
        { time: 9.0, text: 'Tujuh tahun melangkah,' },
        { time: 12.0, text: 'bersinar bersama selamanya!' },
      ],
      startTime: 1.5,
      cutTime: 9.0,
      endTime: 15.5,
      points: 100,
      audioFileName: 'demo-anniversary.wav',
      audioMimeType: 'audio/wav',
      duration,
      order: songs.length,
      createdAt: Date.now(),
      audioBlob: blob,
    };
    await onAddSongs([demoSong]);
    onSelectSong(demoSong.id);
  };

  const handleReplaceAudio = async (file: File) => {
    if (!selectedSong) return;
    const duration = await getAudioDuration(file);
    const defaultStart = Math.min(selectedSong.startTime, Math.max(0, duration - 4));
    const defaultCut = Math.min(
      Math.max(selectedSong.cutTime, defaultStart + 2),
      Math.max(defaultStart + 2, duration - 1)
    );
    const defaultEnd = Math.min(Math.max(selectedSong.endTime, defaultCut + 2), duration);
    await onUpdateSong({
      ...selectedSong,
      audioBlob: file,
      audioFileName: file.name,
      audioMimeType: file.type || 'audio/mpeg',
      duration,
      startTime: Number(defaultStart.toFixed(2)),
      cutTime: Number(defaultCut.toFixed(2)),
      endTime: Number(defaultEnd.toFixed(2)),
    });
    triggerSavedNotice();
  };

  const handleFieldChange = <K extends keyof StoredSongRecord>(
    field: K,
    value: StoredSongRecord[K]
  ) => {
    if (!selectedSong) return;
    onUpdateSong({ ...selectedSong, [field]: value }).then(triggerSavedNotice);
  };

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12">
      {/* Left Column: Upload & Playlist */}
      <aside className="flex flex-col gap-4 lg:col-span-4">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              processFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
            isDragging
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                processFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-100">
            {uploading ? 'Memuat file audio...' : 'Masukkan Lagu (MP3 / WAV / M4A)'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Seret file ke sini atau klik tombol di bawah. Bisa pilih banyak lagu sekaligus.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Pilih File Audio
            </button>
            <button
              type="button"
              onClick={handleAddDemoSong}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition cursor-pointer"
              title="Buat lagu contoh untuk langsung mencoba fitur pemotong & layar panggung"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              Coba Lagu Demo
            </button>
          </div>
        </div>

        {/* Playlist */}
        <div className="flex flex-1 flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
              <Music className="h-4 w-4 text-amber-400" />
              Daftar Soal ({songs.length})
            </h2>
            {songs.length > 0 && (
              <button
                type="button"
                onClick={onGoToStage}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-bold text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30 cursor-pointer"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                Mainkan
              </button>
            )}
          </div>

          {songs.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-800/80 bg-slate-950/40 px-4 py-10 text-center">
              <FileAudio className="mb-2 h-8 w-8 text-slate-600" />
              <p className="text-sm font-medium text-slate-400">Belum ada lagu soal</p>
              <p className="mt-1 text-xs text-slate-500">
                Upload file MP3/WAV di atas lalu tentukan titik cut-nya.
              </p>
            </div>
          ) : (
            <div className="flex max-h-[540px] flex-col gap-2 overflow-y-auto pr-1">
              {songs.map((song, idx) => {
                const isActive = selectedSong?.id === song.id;
                const hasAnswer = song.lyricAnswer.trim().length > 0;
                return (
                  <div
                    key={song.id}
                    onClick={() => onSelectSong(song.id)}
                    className={`group flex items-start gap-2.5 rounded-xl border p-3 transition cursor-pointer ${
                      isActive
                        ? 'border-amber-400/70 bg-amber-500/10 shadow-md shadow-amber-500/5'
                        : 'border-slate-800 bg-slate-950/50 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                        isActive
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {idx + 1}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-100">
                        {song.title || 'Tanpa Judul'}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {song.artist || song.audioFileName}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-emerald-300">
                          {formatTime(song.startTime, false)} → {formatTime(song.cutTime, false)}
                        </span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
                          +{song.points}
                        </span>
                        {!hasAnswer && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                            Lirik kosong
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex flex-col gap-1 opacity-70 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onReorderSong(song.id, 'up')}
                          className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Pindah ke atas"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === songs.length - 1}
                          onClick={() => onReorderSong(song.id, 'down')}
                          className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Pindah ke bawah"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Hapus soal "${song.title}"?`)) {
                            onDeleteSong(song.id);
                          }
                        }}
                        className="rounded bg-rose-500/15 p-1 text-rose-400 hover:bg-rose-500/30 cursor-pointer"
                        title="Hapus lagu"
                      >
                        <Trash2 className="h-3 w-3 mx-auto" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Right Column: Waveform Cutter & Song Metadata */}
      <section className="flex flex-col gap-5 lg:col-span-8">
        {!selectedSong ? (
          <div className="flex min-h-[460px] flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/40 p-10 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/20 to-rose-500/20 border border-amber-400/30">
              <Music className="h-8 w-8 text-amber-300" />
            </div>
            <h2 className="text-xl font-bold text-slate-100">
              Mulai Buat Soal Sambung Lirik
            </h2>
            <p className="mt-2 max-w-md text-sm text-slate-400">
              Upload file lagu lokal (MP3/WAV/M4A) di panel kiri, lalu gunakan{' '}
              <strong className="text-slate-200">Pemotong Waveform</strong> untuk memilih sendiri
              titik mulai dan titik cut lagu yang harus dilanjutkan peserta.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                Upload File Lagu
              </button>
              <button
                type="button"
                onClick={handleAddDemoSong}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-amber-400" />
                Coba Lagu Demo Dulu
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-amber-400/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                    Soal #{songs.findIndex((s) => s.id === selectedSong.id) + 1}
                  </span>
                  <h2 className="truncate text-base font-bold text-white">
                    {selectedSong.title || 'Tanpa Judul'}
                  </h2>
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  File: {selectedSong.audioFileName} • Durasi {formatTime(selectedSong.duration)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
                    <Check className="h-3.5 w-3.5" /> Tersimpan
                  </span>
                )}
                <input
                  ref={replaceAudioInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleReplaceAudio(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => replaceAudioInputRef.current?.click()}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  Ganti File Audio
                </button>
              </div>
            </div>

            {/* Waveform Cutter */}
            <WaveformCutter
              key={selectedSong.id + '-' + selectedSong.audioFileName}
              audioBlob={selectedSong.audioBlob}
              duration={selectedSong.duration}
              startTime={selectedSong.startTime}
              cutTime={selectedSong.cutTime}
              endTime={selectedSong.endTime}
              sfxEnabled={sfxEnabled}
              onChangeTimes={({ startTime, cutTime, endTime }) => {
                let nextBefore = selectedSong.lyricBefore;
                let nextAnswer = selectedSong.lyricAnswer;
                if (
                  autoSyncOnCut &&
                  selectedSong.syncedLyrics &&
                  selectedSong.syncedLyrics.length > 0
                ) {
                  const extracted = extractLyricsByCutWindow(
                    selectedSong.syncedLyrics,
                    startTime,
                    cutTime,
                    endTime
                  );
                  nextBefore = extracted.lyricBefore;
                  nextAnswer = extracted.lyricAnswer;
                }
                onUpdateSong({
                  ...selectedSong,
                  startTime,
                  cutTime,
                  endTime,
                  lyricBefore: nextBefore,
                  lyricAnswer: nextAnswer,
                }).then(triggerSavedNotice);
              }}
            />

            {/* Metadata & Lyrics Form */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="mb-4 text-sm font-bold text-slate-200">
                Detail Lagu & Lirik Jawaban
              </h3>

              <LyricsFinderPanel
                song={selectedSong}
                autoSyncOnCut={autoSyncOnCut}
                geminiApiKey={geminiApiKey}
                onSaveGeminiApiKey={onSaveGeminiApiKey}
                onToggleAutoSync={setAutoSyncOnCut}
                onApplySyncedLyrics={(syncedLyrics, lyricBefore, lyricAnswer) => {
                  onUpdateSong({
                    ...selectedSong,
                    syncedLyrics,
                    lyricBefore,
                    lyricAnswer,
                  }).then(triggerSavedNotice);
                }}
                onClearSyncedLyrics={() => {
                  onUpdateSong({
                    ...selectedSong,
                    syncedLyrics: undefined,
                  }).then(triggerSavedNotice);
                }}
                onApplyPlainSelection={(lyricBefore, lyricAnswer) => {
                  onUpdateSong({
                    ...selectedSong,
                    syncedLyrics: undefined,
                    lyricBefore,
                    lyricAnswer,
                  }).then(triggerSavedNotice);
                }}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Judul Lagu
                  </label>
                  <input
                    type="text"
                    value={selectedSong.title}
                    onChange={(e) => handleFieldChange('title', e.target.value)}
                    placeholder="Contoh: Separuh Aku"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Penyanyi / Band
                  </label>
                  <input
                    type="text"
                    value={selectedSong.artist}
                    onChange={(e) => handleFieldChange('artist', e.target.value)}
                    placeholder="Contoh: NOAH"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Poin Soal
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={10}
                      step={10}
                      value={selectedSong.points}
                      onChange={(e) =>
                        handleFieldChange('points', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-24 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                    />
                    {[100, 150, 200].map((pts) => (
                      <button
                        key={pts}
                        type="button"
                        onClick={() => handleFieldChange('points', pts)}
                        className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition cursor-pointer ${
                          selectedSong.points === pts
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {pts}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Lirik Sebelum Titik Cut <span className="text-slate-500">(Tampil saat lagu diputar)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={selectedSong.lyricBefore}
                    onChange={(e) => handleFieldChange('lyricBefore', e.target.value)}
                    placeholder="Potongan lirik tepat sebelum lagu berhenti..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-amber-300">
                    Lirik Jawaban (Sambungan Lirik) *
                  </label>
                  <textarea
                    rows={3}
                    value={selectedSong.lyricAnswer}
                    onChange={(e) => handleFieldChange('lyricAnswer', e.target.value)}
                    placeholder="Tulis lirik lanjutan yang harus ditebak peserta. Teks ini akan tampil besar saat tombol Buka Jawaban ditekan!"
                    className="w-full rounded-xl border border-amber-500/40 bg-slate-950 px-3.5 py-2.5 text-sm font-medium text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Petunjuk / Hint <span className="text-slate-500">(Opsional — bisa ditampilkan host jika peserta kesulitan)</span>
                </label>
                <input
                  type="text"
                  value={selectedSong.hint}
                  onChange={(e) => handleFieldChange('hint', e.target.value)}
                  placeholder="Contoh: Lagu hits tahun 2012, diawali kata 'Dan...'"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
