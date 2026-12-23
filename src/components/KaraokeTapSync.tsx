import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, RotateCcw, Check, Undo2, Mic2 } from 'lucide-react';
import { LyricLine, StoredSongRecord } from '../types/game';
import { clamp, formatTime } from '../lib/audioUtils';

interface KaraokeTapSyncProps {
  song: StoredSongRecord;
  onSave: (syncedLyrics: LyricLine[]) => void;
  onClose: () => void;
}

interface SyncDraftLine {
  text: string;
  section: 'clip' | 'answer';
}

export const KaraokeTapSync: React.FC<KaraokeTapSyncProps> = ({ song, onSave, onClose }) => {
  const draftLines = useMemo<SyncDraftLine[]>(() => {
    const before = song.lyricBefore
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text) => ({ text, section: 'clip' as const }));
    const answer = song.lyricAnswer
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text) => ({ text, section: 'answer' as const }));
    return [...before, ...answer];
  }, [song.lyricBefore, song.lyricAnswer]);

  const [audioUrl, setAudioUrl] = useState('');
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(song.startTime);
  const [recorded, setRecorded] = useState<LyricLine[]>([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(song.audioBlob);
    setAudioUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [song.audioBlob]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlaying(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    if (!playing) return;
    const tick = () => {
      const audio = audioRef.current;
      if (!audio) return;
      const t = audio.currentTime;
      setCurrentTime(t);
      if (t >= song.endTime || audio.ended) {
        stopAudio();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [playing, song.endTime, stopAudio]);

  const handleStart = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    setRecorded([]);
    const startPos = Math.max(0, song.startTime);
    audio.currentTime = startPos;
    setCurrentTime(startPos);
    setPlaying(true);
    audio.play().catch(() => setPlaying(false));
  };

  const handleTapNextLine = useCallback(() => {
    const nextIdx = recorded.length;
    if (nextIdx >= draftLines.length) return;
    const target = draftLines[nextIdx];
    const rawTime = audioRef.current ? audioRef.current.currentTime : currentTime;

    // Pastikan baris KLIP tidak melewati batas CUT dan baris JAWABAN tidak bocor sebelum CUT
    let safeTime = rawTime;
    if (target.section === 'clip') {
      safeTime = clamp(rawTime, 0, Math.max(0, song.cutTime - 0.2));
    } else {
      safeTime = clamp(rawTime, song.cutTime, song.endTime);
    }

    // Pastikan monoton meningkat dibanding baris sebelumnya
    const prevTime = recorded[recorded.length - 1]?.time ?? -1;
    if (safeTime <= prevTime) {
      safeTime = Number((prevTime + 0.05).toFixed(2));
    }

    const nextRecorded = [
      ...recorded,
      { time: Number(safeTime.toFixed(2)), text: target.text },
    ];
    setRecorded(nextRecorded);

    if (nextRecorded.length >= draftLines.length) {
      stopAudio();
    }
  }, [recorded, draftLines, currentTime, song.cutTime, song.endTime, stopAudio]);

  const handleUndo = useCallback(() => {
    setRecorded((prev) => prev.slice(0, -1));
  }, []);

  // Shortcut Space untuk Tap & Backspace untuk Undo saat sedang playing
  useEffect(() => {
    if (!playing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTapNextLine();
      } else if (e.code === 'Backspace') {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playing, handleTapNextLine, handleUndo]);

  const nextIdx = recorded.length;
  const isDone = draftLines.length > 0 && nextIdx >= draftLines.length;
  const upcomingLine = draftLines[nextIdx] ?? null;

  return (
    <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
      <audio ref={audioRef} src={audioUrl || undefined} preload="auto" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mic2 className="h-4 w-4 text-amber-400" />
          <span className="text-xs font-bold text-slate-100">
            Sync Karaoke Manual (Cocok untuk Mashup / Remix)
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            {formatTime(currentTime)} / {formatTime(song.endTime)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            stopAudio();
            onClose();
          }}
          className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
        >
          Tutup
        </button>
      </div>

      {draftLines.length === 0 ? (
        <p className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-400">
          Isi dulu baris lirik di kolom <strong>Lirik Sebelum Titik Cut</strong> &amp;{' '}
          <strong>Lirik Jawaban</strong> (1 baris per enter), lalu klik <strong>Sync Karaoke</strong>{' '}
          untuk menandai waktu muncul tiap barisnya.
        </p>
      ) : (
        <>
          {/* Live Tap Area */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 text-center">
            {isDone ? (
              <p className="text-sm font-bold text-emerald-300">
                Semua {draftLines.length} baris sudah ditandai! Klik Simpan Timing Karaoke.
              </p>
            ) : upcomingLine ? (
              <>
                <span
                  className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    upcomingLine.section === 'clip'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  Baris {nextIdx + 1}/{draftLines.length} •{' '}
                  {upcomingLine.section === 'clip' ? 'Sebelum Cut' : 'Jawaban'}
                </span>
                <p className="mt-2 text-lg font-bold text-white sm:text-xl">
                  “{upcomingLine.text}”
                </p>
                {draftLines[nextIdx + 1] && (
                  <p className="mt-1 text-xs text-slate-500">
                    Berikutnya: {draftLines[nextIdx + 1].text}
                  </p>
                )}
              </>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {!playing ? (
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {recorded.length > 0 ? 'Mulai Ulang Sync' : 'Mulai Putar & Tap'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isDone}
                    onClick={handleTapNextLine}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-300 disabled:opacity-40 cursor-pointer"
                  >
                    Tap / Spasi — Tandai Baris Ini
                  </button>
                  <button
                    type="button"
                    onClick={stopAudio}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop
                  </button>
                </>
              )}

              {recorded.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700 cursor-pointer"
                    title="Batalkan baris terakhir (Backspace)"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudio();
                      setRecorded([]);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudio();
                      onSave(recorded);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Simpan Timing ({recorded.length}/{draftLines.length})
                  </button>
                </>
              )}
            </div>

            <p className="mt-2.5 text-[11px] text-slate-500">
              Tekan <strong>Spasi</strong> atau klik tombol hijau tepat saat penyanyi mulai
              menyanyikan baris yang tampil.
            </p>
          </div>

          {/* Compact recorded list */}
          {recorded.length > 0 && (
            <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2">
              {recorded.map((line, i) => (
                <div key={`${line.time}-${i}`} className="flex items-center gap-2 text-xs">
                  <span className="w-12 shrink-0 font-mono text-[11px] text-emerald-400">
                    {formatTime(line.time)}
                  </span>
                  <span className="truncate text-slate-200">{line.text}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
