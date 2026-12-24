import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  FileText,
  RefreshCw,
  Loader2,
  Check,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Trash2,
  Mic2,
  Wand2,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import { LyricLine, StoredSongRecord } from '../types/game';
import { KaraokeTapSync } from './KaraokeTapSync';
import {
  LrcLibResult,
  extractLyricsByCutWindow,
  parseLrc,
  searchLyricsOnline,
} from '../lib/lyrics';
import { transcribeLyricsWithGemini } from '../lib/geminiLyrics';
import { formatTime } from '../lib/audioUtils';

interface LyricsFinderPanelProps {
  song: StoredSongRecord;
  autoSyncOnCut: boolean;
  geminiApiKey: string;
  onSaveGeminiApiKey: (apiKey: string) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onApplySyncedLyrics: (
    syncedLyrics: LyricLine[],
    lyricBefore: string,
    lyricAnswer: string
  ) => void;
  onClearSyncedLyrics: () => void;
  onApplyPlainSelection: (lyricBefore: string, lyricAnswer: string) => void;
}

export const LyricsFinderPanel: React.FC<LyricsFinderPanelProps> = ({
  song,
  autoSyncOnCut,
  geminiApiKey,
  onSaveGeminiApiKey,
  onToggleAutoSync,
  onApplySyncedLyrics,
  onClearSyncedLyrics,
  onApplyPlainSelection,
}) => {
  const [open, setOpen] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showTapSync, setShowTapSync] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(geminiApiKey);
  const [editingKey, setEditingKey] = useState(!geminiApiKey);
  const [aiScope, setAiScope] = useState<'clip' | 'full'>('clip');
  const [transcribing, setTranscribing] = useState(false);
  const [queryTitle, setQueryTitle] = useState(song.title);
  const [queryArtist, setQueryArtist] = useState(song.artist);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<LrcLibResult[] | null>(null);
  const [plainPickerLines, setPlainPickerLines] = useState<string[] | null>(null);
  const [selectedBeforeIdx, setSelectedBeforeIdx] = useState<number[]>([]);
  const [selectedAnswerIdx, setSelectedAnswerIdx] = useState<number[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const lrcFileRef = useRef<HTMLInputElement | null>(null);

  // Sinkronkan input pencarian saat ganti lagu
  useEffect(() => {
    setQueryTitle(song.title);
    setQueryArtist(song.artist);
    setResults(null);
    setPlainPickerLines(null);
    setShowTapSync(false);
    setErrorMsg(null);
    setNotice(null);
  }, [song.id]);

  useEffect(() => {
    setApiKeyDraft(geminiApiKey);
    if (geminiApiKey) setEditingKey(false);
  }, [geminiApiKey]);

  const handleTranscribeWithAi = async () => {
    const keyToUse = (editingKey ? apiKeyDraft : geminiApiKey).trim();
    if (!keyToUse) {
      setEditingKey(true);
      setErrorMsg('Masukkan Gemini API Key terlebih dahulu (gratis dari Google AI Studio).');
      return;
    }

    if (keyToUse !== geminiApiKey) {
      onSaveGeminiApiKey(keyToUse);
    }
    setEditingKey(false);
    setErrorMsg(null);
    setTranscribing(true);

    try {
      const startSec = aiScope === 'full' ? 0 : Math.max(0, song.startTime - 1);
      const endSec = aiScope === 'full' ? song.duration : Math.min(song.duration, song.endTime + 2);
      const lines = await transcribeLyricsWithGemini({
        audioBlob: song.audioBlob,
        startSec,
        endSec,
        duration: song.duration,
        title: song.title,
        artist: song.artist,
        apiKey: keyToUse,
      });

      const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
        lines,
        song.startTime,
        song.cutTime,
        song.endTime
      );
      onApplySyncedLyrics(lines, lyricBefore, lyricAnswer);
      setShowTimeline(true);
      showTempNotice(
        `Transkripsi AI selesai! ${lines.length} baris lirik + waktunya otomatis terisi sesuai suara lagu.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal mentranskripsikan audio. Pastikan koneksi internet aktif.'
      );
    } finally {
      setTranscribing(false);
    }
  };

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!queryTitle.trim() && !queryArtist.trim()) {
      setErrorMsg('Masukkan judul lagu atau nama penyanyi terlebih dahulu.');
      return;
    }
    setOpen(true);
    setSearching(true);
    setErrorMsg(null);
    setPlainPickerLines(null);
    try {
      const found = await searchLyricsOnline(queryTitle, queryArtist);
      setResults(found);
      if (found.length === 0) {
        setErrorMsg(
          'Lirik tidak ditemukan. Coba persingkat judul (hapus kata seperti "Official Video" / "Lyrics") atau cari judul saja.'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message} Pastikan koneksi internet aktif saat mencari lirik.`
          : 'Gagal mencari lirik online. Pastikan internet aktif.'
      );
    } finally {
      setSearching(false);
    }
  };

  const openPlainPicker = (item: LrcLibResult) => {
    const rawText =
      item.plainLyrics ||
      (item.syncedLyrics
        ? parseLrc(item.syncedLyrics)
            .map((l) => l.text)
            .join('\n')
        : '');
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return;
    setPlainPickerLines(lines);
    setSelectedBeforeIdx([]);
    setSelectedAnswerIdx([]);
  };

  const handleSelectResult = (item: LrcLibResult, forceManualPick = false) => {
    if (!forceManualPick && item.syncedLyrics) {
      const parsed = parseLrc(item.syncedLyrics);
      if (parsed.length > 0) {
        const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
          parsed,
          song.startTime,
          song.cutTime,
          song.endTime
        );
        onApplySyncedLyrics(parsed, lyricBefore, lyricAnswer);
        setResults(null);
        showTempNotice(
          `Berhasil memuat ${parsed.length} baris lirik bertimestamp & diisi otomatis sesuai titik CUT!`
        );
        return;
      }
    }

    openPlainPicker(item);
  };

  const handleImportLrcFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseLrc(text);
    if (parsed.length === 0) {
      setErrorMsg('File .lrc tidak berisi timestamp [mm:ss.xx] yang valid.');
      return;
    }
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      parsed,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(parsed, lyricBefore, lyricAnswer);
    setErrorMsg(null);
    showTempNotice(`File ${file.name} berhasil dimuat (${parsed.length} baris bertimestamp)!`);
  };

  const handleResyncFromStoredLrc = () => {
    if (!song.syncedLyrics || song.syncedLyrics.length === 0) return;
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      song.syncedLyrics,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(song.syncedLyrics, lyricBefore, lyricAnswer);
    showTempNotice('Lirik Sebelum Cut & Jawaban diperbarui sesuai posisi titik CUT saat ini.');
  };

  const handleShiftSyncedLyrics = (deltaSeconds: number) => {
    if (!song.syncedLyrics || song.syncedLyrics.length === 0) return;
    const shifted = song.syncedLyrics.map((l) => ({
      ...l,
      time: Number(Math.max(0, l.time + deltaSeconds).toFixed(2)),
    }));
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      shifted,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(shifted, lyricBefore, lyricAnswer);
    showTempNotice(
      `Waktu lirik digeser ${deltaSeconds > 0 ? `+${deltaSeconds}` : deltaSeconds} detik.`
    );
  };

  const handleEditSyncedLine = (idx: number, nextText: string) => {
    if (!song.syncedLyrics) return;
    const updated = song.syncedLyrics.map((l, i) => (i === idx ? { ...l, text: nextText } : l));
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      updated,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(updated, lyricBefore, lyricAnswer);
  };

  const handleNudgeSyncedLine = (idx: number, delta: number) => {
    if (!song.syncedLyrics) return;
    const updated = song.syncedLyrics
      .map((l, i) =>
        i === idx ? { ...l, time: Number(Math.max(0, l.time + delta).toFixed(2)) } : l
      )
      .sort((a, b) => a.time - b.time);
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      updated,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(updated, lyricBefore, lyricAnswer);
  };

  const handleDeleteSyncedLine = (idx: number) => {
    if (!song.syncedLyrics) return;
    const updated = song.syncedLyrics.filter((_, i) => i !== idx);
    const { lyricBefore, lyricAnswer } = extractLyricsByCutWindow(
      updated,
      song.startTime,
      song.cutTime,
      song.endTime
    );
    onApplySyncedLyrics(updated, lyricBefore, lyricAnswer);
  };

  const toggleLinePick = (idx: number, target: 'before' | 'answer') => {
    if (target === 'before') {
      setSelectedBeforeIdx((prev) =>
        prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
      );
    } else {
      setSelectedAnswerIdx((prev) =>
        prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
      );
    }
  };

  const handleApplyPlainLines = (mode: 'replace' | 'append' = 'replace') => {
    if (!plainPickerLines) return;
    const beforeText = selectedBeforeIdx.map((i) => plainPickerLines[i]).join('\n');
    const answerText = selectedAnswerIdx.map((i) => plainPickerLines[i]).join('\n');

    const nextBefore = beforeText
      ? mode === 'append' && song.lyricBefore.trim()
        ? `${song.lyricBefore.trim()}\n${beforeText}`
        : beforeText
      : song.lyricBefore;

    const nextAnswer = answerText
      ? mode === 'append' && song.lyricAnswer.trim()
        ? `${song.lyricAnswer.trim()}\n${answerText}`
        : answerText
      : song.lyricAnswer;

    onApplyPlainSelection(nextBefore, nextAnswer);
    setPlainPickerLines(null);
    showTempNotice(
      mode === 'append'
        ? 'Baris lirik berhasil ditambahkan!'
        : 'Baris lirik pilihan berhasil dimasukkan!'
    );
  };

  const hasSynced = Boolean(song.syncedLyrics && song.syncedLyrics.length > 0);
  const syncedInClipCount = (song.syncedLyrics ?? []).filter(
    (l) => l.time >= Math.max(0, song.startTime - 0.8) && l.time < song.cutTime - 0.15
  ).length;

  return (
    <div className="mb-4 rounded-xl border border-amber-500/25 bg-slate-950/60 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <span className="text-xs font-bold text-amber-200">
            Lirik Otomatis (Online / File .LRC)
          </span>
          {hasSynced && (
            <button
              type="button"
              onClick={() => setShowTimeline((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
              title="Klik untuk melihat & geser waktu baris lirik tersinkron"
            >
              <Clock className="h-3 w-3" />
              {song.syncedLyrics?.length} baris ({syncedInClipCount} di klip soal)
              {showTimeline ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasSynced && (
            <>
              <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncOnCut}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                  className="h-3 w-3 accent-emerald-400"
                />
                Auto-sync saat geser Cut
              </label>
              <button
                type="button"
                onClick={handleResyncFromStoredLrc}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                title="Ambil ulang potongan lirik sesuai titik Mulai, Cut, dan Akhir saat ini"
              >
                <RefreshCw className="h-3 w-3" />
                Sinkronkan ke Cut
              </button>
            </>
          )}

          <input
            ref={lrcFileRef}
            type="file"
            accept=".lrc,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportLrcFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => {
              setShowAiPanel((v) => !v);
              setOpen(false);
              setShowTapSync(false);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
              showAiPanel
                ? 'bg-amber-400 text-slate-950'
                : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
            }`}
            title="Dengarkan file audio dengan AI (Gemini) untuk membuat lirik & waktunya otomatis"
          >
            <Wand2 className="h-3 w-3" />
            Transkripsi AI
            {showAiPanel ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen((o) => !o);
              setShowTapSync(false);
              setShowAiPanel(false);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
              open
                ? 'bg-slate-700 text-white'
                : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <Search className="h-3 w-3" />
            Cari Online
          </button>

          <button
            type="button"
            onClick={() => {
              setShowTapSync((v) => !v);
              setOpen(false);
              setShowAiPanel(false);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
              showTapSync
                ? 'bg-emerald-400 text-slate-950'
                : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title="Tandai waktu lirik manual sambil memutar lagu"
          >
            <Mic2 className="h-3 w-3" />
            Tap Sync
          </button>

          <button
            type="button"
            onClick={() => lrcFileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
            title="Import file lirik .lrc lokal (offline)"
          >
            <FileText className="h-3 w-3" />
            .LRC
          </button>
        </div>
      </div>

      {notice && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200">
          <Check className="h-3.5 w-3.5 shrink-0" />
          {notice}
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {errorMsg}
        </div>
      )}

      {hasSynced && showTimeline && song.syncedLyrics && (
        <div className="mt-3 space-y-2.5 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400">
                Geser waktu lirik:
              </span>
              {[-5, -1, -0.5, 0.5, 1, 5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => handleShiftSyncedLyrics(delta)}
                  className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  {delta > 0 ? `+${delta}s` : `${delta}s`}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                onClearSyncedLyrics();
                setShowTimeline(false);
                showTempNotice('Lirik tersinkron dihapus. Mode Panggung akan memakai teks manual.');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Hapus Sinkron
            </button>
          </div>

          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900/70 p-2">
            {song.syncedLyrics.map((line, idx) => {
              const inClip =
                line.time >= Math.max(0, song.startTime - 0.8) && line.time < song.cutTime - 0.15;
              const inAnswer =
                line.time >= song.cutTime - 0.15 && line.time <= song.endTime + 0.35;
              return (
                <div
                  key={idx}
                  className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs ${
                    inClip
                      ? 'bg-emerald-500/15 text-emerald-100'
                      : inAnswer
                        ? 'bg-amber-500/15 text-amber-200'
                        : 'text-slate-400'
                  }`}
                >
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleNudgeSyncedLine(idx, -0.5)}
                      className="rounded bg-slate-800/80 px-1 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700 cursor-pointer"
                      title="Majukan 0.5 detik"
                    >
                      -
                    </button>
                    <span className="w-12 text-center font-mono text-[11px] opacity-85">
                      {formatTime(line.time)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNudgeSyncedLine(idx, 0.5)}
                      className="rounded bg-slate-800/80 px-1 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700 cursor-pointer"
                      title="Mundurkan 0.5 detik"
                    >
                      +
                    </button>
                  </div>
                  <input
                    type="text"
                    value={line.text}
                    onChange={(e) => handleEditSyncedLine(idx, e.target.value)}
                    className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-0.5 text-xs text-inherit focus:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-amber-400/60"
                  />
                  {inClip && (
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      KLIP
                    </span>
                  )}
                  {inAnswer && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      JAWABAN
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteSyncedLine(idx)}
                    className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                    title="Hapus baris ini"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            Klik langsung teks baris di atas untuk mengedit kata yang kurang pas, atau tekan{' '}
            <strong>- / +</strong> untuk geser waktu 0.5 detik per baris tanpa merusak sinkronisasi.
          </p>
        </div>
      )}

      {showAiPanel && (
        <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-300">
              AI (Gemini) akan <strong>mendengarkan langsung suara nyanyian di file audio</strong>{' '}
              (termasuk Mashup/Remix) lalu membuat semua baris lirik beserta waktunya otomatis.
            </p>
          </div>

          {/* API Key Input / Status */}
          {editingKey || !geminiApiKey ? (
            <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  Gemini API Key (tersimpan di Supabase)
                </label>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:underline"
                >
                  Ambil API Key Gratis
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="AIzaSy..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = apiKeyDraft.trim();
                    onSaveGeminiApiKey(trimmed);
                    if (trimmed) setEditingKey(false);
                  }}
                  className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600 cursor-pointer"
                >
                  Simpan Key
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <KeyRound className="h-3.5 w-3.5" />
                Gemini API Key tersimpan
              </span>
              <button
                type="button"
                onClick={() => setEditingKey(true)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                Ganti Key
              </button>
            </div>
          )}

          {/* Scope & Transcribe Action */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setAiScope('clip')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                  aiScope === 'clip'
                    ? 'bg-white/15 text-white'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Klip Soal + Jawaban ({formatTime(song.startTime, false)}–{formatTime(song.endTime, false)})
              </button>
              <button
                type="button"
                onClick={() => setAiScope('full')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                  aiScope === 'full'
                    ? 'bg-white/15 text-white'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Seluruh Lagu ({formatTime(song.duration, false)})
              </button>
            </div>

            <button
              type="button"
              disabled={transcribing}
              onClick={handleTranscribeWithAi}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
            >
              {transcribing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Mendengarkan audio...
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5" />
                  Buat Lirik dari Audio
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {showTapSync && (
        <KaraokeTapSync
          song={song}
          onSave={(synced) => {
            onApplySyncedLyrics(synced, song.lyricBefore, song.lyricAnswer);
            setShowTapSync(false);
            showTempNotice(
              `Timing karaoke tersimpan (${synced.length} baris)! Lirik akan jalan otomatis seperti karaoke.`
            );
          }}
          onClose={() => setShowTapSync(false)}
        />
      )}

      {open && (
        <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
          <form onSubmit={handleSearch} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              value={queryTitle}
              onChange={(e) => setQueryTitle(e.target.value)}
              placeholder="Judul lagu (mis. Separuh Aku)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none sm:col-span-5"
            />
            <input
              type="text"
              value={queryArtist}
              onChange={(e) => setQueryArtist(e.target.value)}
              placeholder="Penyanyi (opsional, mis. NOAH)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none sm:col-span-4"
            />
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer sm:col-span-3"
            >
              {searching ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Mencari...
                </>
              ) : (
                <>
                  <Search className="h-3.5 w-3.5" />
                  Cari di LRCLIB
                </>
              )}
            </button>
          </form>

          <p className="text-[11px] text-slate-400">
            Menggunakan database lirik gratis <strong>LRCLIB</strong> (butuh internet saat mencari).
            Lagu, lirik, dan pengaturan tersimpan di <strong>Supabase</strong> sehingga bisa diakses
            dari perangkat lain. Jika tersedia timestamp, lirik otomatis terpotong tepat mengikuti
            garis <strong>MULAI / CUT! / AKHIR</strong>.
          </p>

          {/* Search Results List */}
          {results && results.length > 0 && !plainPickerLines && (
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {results.slice(0, 8).map((item) => {
                const isSynced = Boolean(item.syncedLyrics);
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-100">
                        {item.trackName}{' '}
                        <span className="font-normal text-slate-400">— {item.artistName}</span>
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-[10px]">
                        {isSynced ? (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-300">
                            Sinkron Timestamp (Auto-Split!)
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-400">
                            Lirik Teks Biasa
                          </span>
                        )}
                        {item.duration && (
                          <span className="font-mono text-slate-500">
                            {formatTime(item.duration, false)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isSynced && (
                        <button
                          type="button"
                          onClick={() => handleSelectResult(item, true)}
                          className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
                          title="Pilih baris lirik secara manual (cocok untuk Mashup/Remix)"
                        >
                          Pilih Baris
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectResult(item, false)}
                        className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                          isSynced
                            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            : 'border border-amber-400/40 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                        }`}
                      >
                        {isSynced ? 'Pakai & Potong Otomatis' : 'Pilih Baris Lirik'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Plain Lyrics Line Picker */}
          {plainPickerLines && (
            <div className="rounded-lg border border-slate-700 bg-slate-900 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-200">
                  Klik tombol di samping baris untuk memilih Lirik Sebelum Cut / Jawaban:
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlainPickerLines(null)}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPlainLines('append')}
                    className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400/25 cursor-pointer"
                    title="Tambahkan di bawah lirik yang sudah ada (cocok untuk Mashup)"
                  >
                    + Tambahkan
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPlainLines('replace')}
                    className="rounded-lg bg-amber-400 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    Terapkan Pilihan
                  </button>
                </div>
              </div>

              <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {plainPickerLines.map((line, idx) => {
                  const isBefore = selectedBeforeIdx.includes(idx);
                  const isAnswer = selectedAnswerIdx.includes(idx);
                  return (
                    <div
                      key={idx}
                      className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs ${
                        isAnswer
                          ? 'bg-amber-500/20 text-amber-100'
                          : isBefore
                            ? 'bg-emerald-500/15 text-emerald-100'
                            : 'bg-slate-950/60 text-slate-300'
                      }`}
                    >
                      <span className="flex-1">{line}</span>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => toggleLinePick(idx, 'before')}
                          className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                            isBefore
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-slate-800 text-slate-400 hover:text-emerald-300'
                          }`}
                        >
                          Sebelum Cut
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleLinePick(idx, 'answer')}
                          className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                            isAnswer
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-400 hover:text-amber-300'
                          }`}
                        >
                          Jawaban
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
