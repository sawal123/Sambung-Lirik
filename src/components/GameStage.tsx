import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Eye,
  ChevronLeft,
  ChevronRight,
  Trophy,
  Timer,
  Maximize2,
  Minimize2,
  Crown,
  Lightbulb,
  Music2,
  Volume2,
  VolumeX,
  XCircle,
  ArrowLeft,
  Plus,
  Minus,
  Captions,
  Settings,
} from 'lucide-react';
import { GameSettings, StoredSongRecord, Team } from '../types/game';
import { clamp, formatTime } from '../lib/audioUtils';
import {
  playCorrectFanfare,
  playCutCue,
  playRevealChime,
  playTick,
  playTimeUp,
  playWrongBuzz,
} from '../lib/sfx';

interface GameStageProps {
  songs: StoredSongRecord[];
  teams: Team[];
  settings: GameSettings;
  onUpdateTeams: (teams: Team[]) => void;
  onToggleSfx: () => void;
  onToggleLyrics: () => void;
  onBackToEditor: () => void;
  onGoToSettings: () => void;
}

type StagePhase = 'ready' | 'playing-clip' | 'cut' | 'revealed' | 'playing-answer';

interface AnalyserBundle {
  ctx: AudioContext;
  analyser: AnalyserNode;
}

const audioAnalyserMap = new WeakMap<HTMLAudioElement, AnalyserBundle>();

async function seekAndPlay(audio: HTMLAudioElement, targetTime: number): Promise<void> {
  if (!audio.src) {
    throw new Error('Sumber audio belum siap.');
  }
  if (audio.readyState < 1) {
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Gagal memuat file audio.'));
      };
      const timer = window.setTimeout(() => {
        cleanup();
        resolve();
      }, 3000);
      const cleanup = () => {
        window.clearTimeout(timer);
        audio.removeEventListener('loadedmetadata', onReady);
        audio.removeEventListener('canplay', onReady);
        audio.removeEventListener('error', onErr);
      };
      audio.addEventListener('loadedmetadata', onReady, { once: true });
      audio.addEventListener('canplay', onReady, { once: true });
      audio.addEventListener('error', onErr, { once: true });
      audio.load();
    });
  }
  const safeMax =
    Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration - 0.05 : targetTime;
  audio.currentTime = clamp(targetTime, 0, Math.max(0, safeMax));
  await audio.play();
}

export const GameStage: React.FC<GameStageProps> = ({
  songs,
  teams,
  settings,
  onUpdateTeams,
  onToggleSfx,
  onToggleLyrics,
  onBackToEditor,
  onGoToSettings,
}) => {
  const [roundIdx, setRoundIdx] = useState(0);
  const [phase, setPhase] = useState<StagePhase>('ready');
  const [showHint, setShowHint] = useState(false);
  const [showPodium, setShowPodium] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [awardedTeamId, setAwardedTeamId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioError, setAudioError] = useState<string | null>(null);

  // Timer state
  const [timeLeft, setTimeLeft] = useState(settings.timerSeconds);
  const [timerRunning, setTimerRunning] = useState(false);

  // Refs
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const visualizerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const safeRoundIdx = clamp(roundIdx, 0, Math.max(0, songs.length - 1));
  const currentSong = songs[safeRoundIdx] ?? null;

  const phaseRef = useRef<StagePhase>('ready');
  phaseRef.current = phase;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const songRef = useRef(currentSong);
  songRef.current = currentSong;

  // Buat dan bersihkan Object URL dalam satu useEffect agar aman terhadap React StrictMode
  useEffect(() => {
    if (!currentSong?.audioBlob) {
      setAudioUrl('');
      return;
    }
    const url = URL.createObjectURL(currentSong.audioBlob);
    setAudioUrl(url);
    setAudioError(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [currentSong?.id, currentSong?.audioBlob]);

  // Tutup podium otomatis jika mode Podium & Poin dimatikan
  useEffect(() => {
    if (!settings.showPodiumAndPoints && showPodium) {
      setShowPodium(false);
    }
  }, [settings.showPodiumAndPoints, showPodium]);

  // Reset ronde saat berganti lagu
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPhase('ready');
    setShowHint(false);
    setAwardedTeamId(null);
    setTimerRunning(false);
    setTimeLeft(settings.timerSeconds);
    setCurrentTime(currentSong?.startTime ?? 0);
  }, [safeRoundIdx, currentSong?.id, settings.timerSeconds]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      stageContainerRef.current?.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Inisialisasi Web Audio AnalyserNode sekali per elemen <audio>
  const ensureAudioAnalyser = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      let bundle = audioAnalyserMap.get(audio);
      if (!bundle) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        const source = ctx.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(ctx.destination);
        bundle = { ctx, analyser };
        audioAnalyserMap.set(audio, bundle);
      }
      analyserRef.current = bundle.analyser;
      if (bundle.ctx.state === 'suspended') {
        bundle.ctx.resume().catch(() => {});
      }
    } catch {
      // Tetap lanjutkan pemutaran audio meski equalizer tidak tersedia
    }
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Countdown timer effect
  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playTimeUp(settingsRef.current.sfxEnabled);
          return 0;
        }
        const next = prev - 1;
        if (next <= 5) {
          playTick(settingsRef.current.sfxEnabled, next <= 3);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  // Playback monitor + Compact Live Equalizer loop
  useEffect(() => {
    const isPlaying = phase === 'playing-clip' || phase === 'playing-answer';

    const drawIdleVisualizer = () => {
      const canvas = visualizerCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const bars = 32;
      const gap = 5;
      const barW = (w - gap * (bars - 1)) / bars;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      for (let i = 0; i < bars; i++) {
        const barH = 4;
        ctx.beginPath();
        ctx.roundRect(i * (barW + gap), (h - barH) / 2, barW, barH, 2);
        ctx.fill();
      }
      ctx.restore();
    };

    if (!isPlaying) {
      drawIdleVisualizer();
      return;
    }

    const freqData = new Uint8Array(analyserRef.current?.frequencyBinCount ?? 64);

    const loop = () => {
      const audio = audioRef.current;
      const song = songRef.current;
      if (!audio || !song) return;

      const t = audio.currentTime;
      setCurrentTime(t);

      // Cek titik CUT saat memutar klip soal
      if (phaseRef.current === 'playing-clip' && t >= song.cutTime) {
        audio.pause();
        audio.currentTime = song.cutTime;
        setCurrentTime(song.cutTime);
        setPhase('cut');
        playCutCue(settingsRef.current.sfxEnabled);
        if (settingsRef.current.autoStartTimerOnCut) {
          setTimeLeft(settingsRef.current.timerSeconds);
          setTimerRunning(true);
        }
        return;
      }

      // Cek titik END saat memutar lanjutan jawaban
      if (phaseRef.current === 'playing-answer' && t >= song.endTime) {
        audio.pause();
        audio.currentTime = song.endTime;
        setCurrentTime(song.endTime);
        setPhase('revealed');
        return;
      }

      // Render frequency bars
      const canvas = visualizerCanvasRef.current;
      const analyser = analyserRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const w = canvas.clientWidth;
          const h = canvas.clientHeight;
          if (w > 0 && h > 0) {
            if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
              canvas.width = Math.floor(w * dpr);
              canvas.height = Math.floor(h * dpr);
            }
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.clearRect(0, 0, w, h);

            if (analyser) {
              analyser.getByteFrequencyData(freqData);
            }

            const bars = 32;
            const gap = 5;
            const barW = (w - gap * (bars - 1)) / bars;
            ctx.fillStyle =
              phaseRef.current === 'playing-answer'
                ? 'rgba(52, 211, 153, 0.85)'
                : 'rgba(251, 191, 36, 0.85)';

            for (let i = 0; i < bars; i++) {
              const binIdx = Math.min(freqData.length - 1, Math.floor((i / bars) * 30));
              const raw = freqData[binIdx] / 255;
              const barH = Math.max(4, raw * (h - 4));
              ctx.beginPath();
              ctx.roundRect(i * (barW + gap), (h - barH) / 2, barW, barH, 2);
              ctx.fill();
            }
            ctx.restore();
          }
        }
      }

      if (phaseRef.current === 'playing-clip' || phaseRef.current === 'playing-answer') {
        rafRef.current = requestAnimationFrame(loop);
      }
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [phase]);

  // Stage Controls
  const playClipFromStart = useCallback(() => {
    const audio = audioRef.current;
    const song = songRef.current;
    if (!audio || !song) return;
    setAudioError(null);
    ensureAudioAnalyser();
    setTimerRunning(false);
    setTimeLeft(settingsRef.current.timerSeconds);
    setCurrentTime(song.startTime);
    setPhase('playing-clip');
    seekAndPlay(audio, song.startTime).catch((err) => {
      setPhase('ready');
      setAudioError(
        err instanceof Error ? err.message : 'Gagal memutar audio. Coba klik Putar lagi.'
      );
    });
  }, [ensureAudioAnalyser]);

  const togglePlayOrPause = useCallback(() => {
    const audio = audioRef.current;
    const song = songRef.current;
    if (!audio || !song) return;

    if (phaseRef.current === 'playing-clip') {
      audio.pause();
      setPhase('ready');
      return;
    }
    if (phaseRef.current === 'playing-answer') {
      audio.pause();
      setPhase('revealed');
      return;
    }
    playClipFromStart();
  }, [playClipFromStart]);

  const handleRevealAnswer = useCallback(() => {
    const audio = audioRef.current;
    if (audio) audio.pause();
    setTimerRunning(false);
    setPhase('revealed');
    playRevealChime(settingsRef.current.sfxEnabled);
  }, []);

  const handlePlayAnswerAudio = useCallback(() => {
    const audio = audioRef.current;
    const song = songRef.current;
    if (!audio || !song) return;

    if (phaseRef.current === 'playing-answer') {
      audio.pause();
      setPhase('revealed');
      return;
    }

    setAudioError(null);
    ensureAudioAnalyser();
    setTimerRunning(false);
    const leadIn = Math.max(song.startTime, song.cutTime - settingsRef.current.revealLeadInSeconds);
    setCurrentTime(leadIn);
    setPhase('playing-answer');
    seekAndPlay(audio, leadIn).catch((err) => {
      setPhase('revealed');
      setAudioError(
        err instanceof Error ? err.message : 'Gagal memutar audio lanjutan.'
      );
    });
  }, [ensureAudioAnalyser]);

  const handleAwardTeam = (teamId: string) => {
    if (!currentSong) return;
    const pts = currentSong.points;
    onUpdateTeams(
      teams.map((t) => (t.id === teamId ? { ...t, score: t.score + pts } : t))
    );
    setAwardedTeamId(teamId);
    playCorrectFanfare(settings.sfxEnabled);
  };

  const handleAdjustScore = (teamId: string, delta: number) => {
    onUpdateTeams(
      teams.map((t) => (t.id === teamId ? { ...t, score: t.score + delta } : t))
    );
  };

  // Keyboard shortcuts untuk Host
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showPodium) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayOrPause();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        playClipFromStart();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (phaseRef.current !== 'revealed' && phaseRef.current !== 'playing-answer') {
          handleRevealAnswer();
        } else {
          handlePlayAnswerAudio();
        }
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        handlePlayAnswerAudio();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setTimerRunning((prev) => !prev);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setRoundIdx((i) => Math.min(songs.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setRoundIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showPodium,
    songs.length,
    togglePlayOrPause,
    playClipFromStart,
    handleRevealAnswer,
    handlePlayAnswerAudio,
  ]);

  // Hitung lirik yang aman ditampilkan sebelum titik CUT (tidak pernah membocorkan jawaban)
  const clipLyricData = useMemo(() => {
    if (!currentSong) {
      return {
        mode: 'none' as const,
        syncedInClip: [] as { time: number; text: string }[],
        manualLines: [] as string[],
        lastLineBeforeCut: '',
      };
    }

    const syncedBeforeCut = (currentSong.syncedLyrics ?? []).filter(
      (l) => l.time < currentSong.cutTime - 0.15
    );
    const idxAtStart = syncedBeforeCut.reduce(
      (acc, l, idx) => (l.time <= currentSong.startTime + 0.12 ? idx : acc),
      -1
    );
    const syncedInClip =
      idxAtStart >= 0
        ? syncedBeforeCut.slice(idxAtStart)
        : syncedBeforeCut.filter((l) => l.time >= currentSong.startTime);

    const manualLines = currentSong.lyricBefore
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    // Cek apakah lirik manual diubah user atau lebih lengkap daripada syncedInClip
    const syncedTextJoined = syncedInClip.map((l) => l.text.trim()).join('\n');
    const manualTextJoined = manualLines.join('\n');
    const manualLooksMoreComplete =
      manualLines.length > 1 &&
      (syncedInClip.length <= 1 ||
        (manualTextJoined !== syncedTextJoined &&
          !syncedTextJoined.includes(manualTextJoined)));

    if (syncedInClip.length > 0 && !manualLooksMoreComplete) {
      const last = syncedInClip[syncedInClip.length - 1]?.text ?? '';
      return {
        mode: 'synced' as const,
        syncedInClip,
        manualLines,
        lastLineBeforeCut: last,
      };
    }

    if (manualLines.length > 0) {
      return {
        mode: 'manual' as const,
        syncedInClip: [],
        manualLines,
        lastLineBeforeCut: manualLines[manualLines.length - 1],
      };
    }

    return {
      mode: 'none' as const,
      syncedInClip: [],
      manualLines: [],
      lastLineBeforeCut: '',
    };
  }, [currentSong]);

  // Hitung lirik jawaban tersinkron (untuk karaoke highlight saat Putar Lanjutan)
  const answerSyncedLines = useMemo(() => {
    if (!currentSong?.syncedLyrics?.length) return [];
    return currentSong.syncedLyrics.filter(
      (l) => l.time >= currentSong.cutTime - 0.15 && l.time <= currentSong.endTime + 0.35
    );
  }, [currentSong]);

  if (songs.length === 0 || !currentSong) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#090b10] px-4 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5 text-amber-400">
          <Music2 className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-bold text-white">Belum Ada Soal Lagu</h2>
        <p className="mt-1.5 text-sm text-slate-400">
          Tambahkan lagu dan tentukan titik cut di Editor Lagu terlebih dahulu.
        </p>
        <button
          type="button"
          onClick={onBackToEditor}
          className="mt-6 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
        >
          Ke Editor Lagu
        </button>
      </div>
    );
  }

  const maxScore = Math.max(...teams.map((t) => t.score));
  const sortedLeaderboard = [...teams].sort((a, b) => b.score - a.score);

  const clipSpan = Math.max(0.1, currentSong.cutTime - currentSong.startTime);
  const elapsedClip = Math.max(0, currentTime - currentSong.startTime);
  const clipProgress =
    phase === 'cut'
      ? 100
      : phase === 'playing-clip'
        ? clamp((elapsedClip / clipSpan) * 100, 0, 100)
        : 0;

  const isRevealed = phase === 'revealed' || phase === 'playing-answer';
  const showSongIdentity = !settings.hideTitleBeforeReveal || isRevealed;

  // Baris lirik aktif saat phase === 'playing-clip'
  const renderLiveClipLyrics = () => {
    if (!settings.showLyricsWhilePlaying) return null;

    if (phase !== 'playing-clip') {
      return (
        <p className="text-sm text-slate-500">
          {clipLyricData.mode !== 'none'
            ? 'Lirik akan muncul saat lagu diputar'
            : 'Tekan Putar untuk memulai lagu'}
        </p>
      );
    }

    if (clipLyricData.mode === 'synced') {
      const list = clipLyricData.syncedInClip;
      let activeIdx = -1;
      for (let i = 0; i < list.length; i++) {
        if (list[i].time <= currentTime + 0.12) {
          activeIdx = i;
        } else {
          break;
        }
      }

      if (activeIdx < 0) {
        return (
          <div className="space-y-1.5">
            <p className="text-lg font-medium text-slate-500 animate-pulse">♪ …</p>
            {list[0] && (
              <p className="text-sm font-medium text-slate-600 sm:text-base">{list[0].text}</p>
            )}
          </div>
        );
      }

      const activeLine = list[activeIdx];
      const prevLine = activeIdx > 0 ? list[activeIdx - 1] : null;
      const nextLine = activeIdx + 1 < list.length ? list[activeIdx + 1] : null;

      return (
        <div className="space-y-2.5">
          {prevLine && (
            <p className="text-sm font-medium text-slate-500 sm:text-base transition-opacity">
              {prevLine.text}
            </p>
          )}
          <p
            key={`${currentSong.id}-${activeLine.time}`}
            className="text-2xl font-bold leading-snug tracking-tight text-white sm:text-4xl animate-lyric-in"
          >
            {activeLine.text}
          </p>
          {nextLine && (
            <p className="text-sm font-medium text-slate-500/80 sm:text-base transition-opacity">
              {nextLine.text}
            </p>
          )}
        </div>
      );
    }

    if (clipLyricData.mode === 'manual') {
      const lines = clipLyricData.manualLines;
      const weights = lines.map((l) => Math.max(8, l.length));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      const ratio = clamp(clipProgress / 100, 0, 0.9999);

      let acc = 0;
      let activeIdx = 0;
      for (let i = 0; i < lines.length; i++) {
        const startR = acc / totalWeight;
        acc += weights[i];
        const endR = acc / totalWeight;
        if (ratio >= startR && (ratio < endR || i === lines.length - 1)) {
          activeIdx = i;
          break;
        }
      }

      const prevLine = activeIdx > 0 ? lines[activeIdx - 1] : null;
      const activeLine = lines[activeIdx];
      const nextLine = activeIdx + 1 < lines.length ? lines[activeIdx + 1] : null;

      return (
        <div className="space-y-2.5">
          {prevLine && (
            <p className="text-sm font-medium text-slate-500 sm:text-base">{prevLine}</p>
          )}
          <p
            key={`${currentSong.id}-manual-${activeIdx}`}
            className="text-2xl font-bold leading-snug tracking-tight text-white sm:text-4xl animate-lyric-in"
          >
            {activeLine}
          </p>
          {nextLine && (
            <p className="text-sm font-medium text-slate-500/80 sm:text-base">{nextLine}</p>
          )}
        </div>
      );
    }

    return <p className="text-base font-medium text-slate-400">♪ Dengarkan lagunya…</p>;
  };

  // Render lirik jawaban (mendukung highlight real-time saat Putar Lanjutan)
  const renderAnswerLyrics = () => {
    const manualAnswerTrimmed = currentSong.lyricAnswer.trim();
    const syncedAnswerJoined = answerSyncedLines.map((l) => l.text).join('\n').trim();
    const useSyncedAnswer =
      phase === 'playing-answer' &&
      answerSyncedLines.length > 0 &&
      (!manualAnswerTrimmed || manualAnswerTrimmed === syncedAnswerJoined);

    if (useSyncedAnswer) {
      let activeIdx = -1;
      for (let i = 0; i < answerSyncedLines.length; i++) {
        if (answerSyncedLines[i].time <= currentTime + 0.12) {
          activeIdx = i;
        } else {
          break;
        }
      }
      return (
        <div className="mt-3 space-y-1.5">
          {answerSyncedLines.map((line, idx) => {
            const isActive = idx === activeIdx;
            const isPast = activeIdx > idx;
            return (
              <p
                key={`${line.time}-${idx}`}
                className={`text-2xl font-bold leading-snug transition-colors duration-200 sm:text-4xl ${
                  isActive
                    ? 'text-emerald-300'
                    : isPast
                      ? 'text-white/85'
                      : 'text-slate-500'
                }`}
              >
                {line.text}
              </p>
            );
          })}
        </div>
      );
    }

    if (manualAnswerTrimmed) {
      return (
        <p className="mt-3 whitespace-pre-line text-2xl font-bold leading-snug text-amber-300 sm:text-4xl">
          “{manualAnswerTrimmed}”
        </p>
      );
    }

    return (
      <p className="mt-3 text-base font-medium text-slate-400 sm:text-lg">
        {phase === 'playing-answer'
          ? 'Memutar lanjutan lagu…'
          : 'Tekan Putar Lanjutan untuk mendengarkan jawabannya'}
      </p>
    );
  };

  return (
    <div
      ref={stageContainerRef}
      className="flex min-h-screen flex-col bg-[#090b10] text-white"
    >
      <audio
        ref={audioRef}
        src={audioUrl || undefined}
        preload="auto"
        onLoadedMetadata={(e) => {
          if (currentSong && phaseRef.current === 'ready') {
            e.currentTarget.currentTime = currentSong.startTime;
          }
        }}
        onEnded={() => {
          if (phaseRef.current === 'playing-clip') {
            setPhase('cut');
            playCutCue(settingsRef.current.sfxEnabled);
            if (settingsRef.current.autoStartTimerOnCut) {
              setTimeLeft(settingsRef.current.timerSeconds);
              setTimerRunning(true);
            }
          } else if (phaseRef.current === 'playing-answer') {
            setPhase('revealed');
          }
        }}
      />

      {/* Single Clean Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-4 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToEditor}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-white/5 hover:text-white transition cursor-pointer"
            title="Kembali ke Editor Lagu"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Editor</span>
          </button>

          <button
            type="button"
            onClick={onGoToSettings}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition cursor-pointer"
            title="Pengaturan (Podium, Timer, Tim)"
          >
            <Settings className="h-4 w-4" />
          </button>

          <span className="hidden h-4 w-px bg-white/10 sm:block" />

          <span className="hidden truncate text-xs font-semibold tracking-wider text-slate-400 uppercase md:inline">
            {settings.eventTitle || 'Sambung Lirik'}
          </span>

          {/* Round Switcher */}
          <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5 border border-white/[0.07]">
            <button
              type="button"
              disabled={safeRoundIdx === 0}
              onClick={() => {
                setShowPodium(false);
                setRoundIdx((i) => Math.max(0, i - 1));
              }}
              className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 cursor-pointer"
              title="Lagu Sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              value={safeRoundIdx}
              onChange={(e) => {
                setShowPodium(false);
                setRoundIdx(Number(e.target.value));
              }}
              className="bg-transparent px-1.5 text-xs font-semibold text-slate-200 focus:outline-none cursor-pointer"
            >
              {songs.map((s, idx) => (
                <option key={s.id} value={idx} className="bg-slate-900 text-white">
                  {idx + 1} / {songs.length}
                  {!settings.hideTitleBeforeReveal ? ` — ${s.title}` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={safeRoundIdx >= songs.length - 1}
              onClick={() => {
                setShowPodium(false);
                setRoundIdx((i) => Math.min(songs.length - 1, i + 1));
              }}
              className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-25 cursor-pointer"
              title="Lagu Berikutnya"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleLyrics}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              settings.showLyricsWhilePlaying
                ? 'bg-amber-400/15 text-amber-300'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
            title={
              settings.showLyricsWhilePlaying
                ? 'Sembunyikan lirik saat diputar'
                : 'Tampilkan lirik saat diputar'
            }
          >
            <Captions className="h-4 w-4" />
            <span className="hidden sm:inline">Lirik</span>
          </button>

          <button
            type="button"
            onClick={onToggleSfx}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition cursor-pointer"
            title={settings.sfxEnabled ? 'Matikan SFX' : 'Aktifkan SFX'}
          >
            {settings.sfxEnabled ? (
              <Volume2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {settings.showPodiumAndPoints && (
            <button
              type="button"
              onClick={() => setShowPodium((p) => !p)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                showPodium
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{showPodium ? 'Soal' : 'Podium'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition cursor-pointer"
            title="Layar Penuh (F)"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Stage Body */}
      {showPodium && settings.showPodiumAndPoints ? (
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-8">
          <p className="text-xs font-bold tracking-widest text-amber-400 uppercase">
            Klasemen Akhir
          </p>
          <h1 className="mt-1 text-center text-3xl font-black tracking-tight text-white sm:text-5xl">
            Pemenang
          </h1>

          <div className="mt-8 grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
            {sortedLeaderboard.slice(0, 3).map((team, rank) => {
              const medals = ['Juara 1', 'Juara 2', 'Juara 3'];
              const styles = [
                'border-amber-400/50 bg-amber-400/[0.08] sm:-translate-y-3',
                'border-white/10 bg-white/[0.03]',
                'border-white/10 bg-white/[0.02]',
              ];
              return (
                <div
                  key={team.id}
                  className={`flex flex-col items-center rounded-2xl border p-6 text-center ${styles[rank]}`}
                >
                  <div
                    className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl text-slate-950"
                    style={{ backgroundColor: team.color }}
                  >
                    <Crown className="h-6 w-6" />
                  </div>
                  <span className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                    {medals[rank]}
                  </span>
                  <h2 className="mt-1 text-xl font-bold text-white">{team.name}</h2>
                  <p className="mt-3 font-mono text-4xl font-black text-amber-300">{team.score}</p>
                </div>
              );
            })}
          </div>

          {sortedLeaderboard.length > 3 && (
            <div className="mt-6 w-full max-w-xl space-y-2">
              {sortedLeaderboard.slice(3).map((team, idx) => (
                <div
                  key={team.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-500">#{idx + 4}</span>
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: team.color }}
                    />
                    <span className="text-sm font-semibold text-white">{team.name}</span>
                  </div>
                  <span className="font-mono text-lg font-bold text-amber-300">{team.score}</span>
                </div>
              ))}
            </div>
          )}
        </main>
      ) : (
        <>
          <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-6 text-center">
            {/* Subtle Meta Row */}
            <div className="flex items-center justify-center gap-3 text-xs font-semibold text-slate-400">
              <span>Ronde {safeRoundIdx + 1}</span>
              {settings.showPodiumAndPoints && (
                <>
                  <span className="text-slate-700">•</span>
                  <span className="text-amber-300">+{currentSong.points} poin</span>
                </>
              )}
              {currentSong.hint && (
                <>
                  <span className="text-slate-700">•</span>
                  <button
                    type="button"
                    onClick={() => setShowHint((h) => !h)}
                    className={`inline-flex items-center gap-1 transition cursor-pointer ${
                      showHint ? 'text-cyan-300' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    {showHint ? 'Tutup Hint' : 'Hint'}
                  </button>
                </>
              )}
            </div>

            {/* Song Title & Artist */}
            <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
              {showSongIdentity ? currentSong.title || 'Lagu Tanpa Judul' : 'Lagu Misteri'}
            </h1>
            {showSongIdentity ? (
              <p className="mt-1.5 text-base text-slate-400 sm:text-lg">
                {currentSong.artist || 'Penyanyi Tidak Tercantum'}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-slate-500 sm:text-base">
                Dengarkan dan lanjutkan liriknya
              </p>
            )}

            {showHint && currentSong.hint && (
              <p className="mt-3 rounded-xl bg-cyan-500/10 px-4 py-1.5 text-sm text-cyan-200">
                💡 {currentSong.hint}
              </p>
            )}

            {audioError && (
              <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs text-rose-300">
                {audioError}
              </p>
            )}

            {/* Stage Focus Area */}
            <div className="mt-8 w-full max-w-3xl">
              {phase === 'cut' ? (
                <div className="flex flex-col items-center rounded-3xl border border-rose-500/40 bg-rose-500/[0.06] px-6 py-7 animate-pulse-ring">
                  <span className="text-xs font-bold tracking-widest text-rose-400 uppercase">
                    Musik Berhenti
                  </span>
                  <p className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-5xl">
                    SAMBUNG LIRIKNYA!
                  </p>

                  {settings.showLyricsWhilePlaying && clipLyricData.lastLineBeforeCut && (
                    <p className="mt-3 text-base italic text-slate-300 sm:text-lg">
                      “{clipLyricData.lastLineBeforeCut} …”
                    </p>
                  )}

                  {/* Minimal Countdown Timer */}
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
                    <div
                      className={`inline-flex items-center gap-2.5 font-mono text-4xl font-black sm:text-5xl ${
                        timeLeft === 0
                          ? 'text-rose-400'
                          : timeLeft <= 5
                            ? 'text-amber-400'
                            : 'text-white'
                      }`}
                    >
                      <Timer className="h-7 w-7 opacity-80" />
                      <span>{timeLeft === 0 ? 'HABIS!' : `${timeLeft}s`}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTimerRunning((r) => !r)}
                        className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 cursor-pointer"
                      >
                        {timerRunning ? 'Jeda' : 'Mulai'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTimeLeft(settings.timerSeconds);
                          setTimerRunning(false);
                        }}
                        className="rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimeLeft((t) => t + 5)}
                        className="rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                      >
                        +5s
                      </button>
                    </div>
                  </div>
                </div>
              ) : isRevealed ? (
                <div className="flex flex-col items-center">
                  <span className="text-xs font-bold tracking-widest text-emerald-400 uppercase">
                    Jawaban Lirik
                  </span>

                  {clipLyricData.lastLineBeforeCut && (
                    <p className="mt-2 text-sm text-slate-500 sm:text-base">
                      … {clipLyricData.lastLineBeforeCut}
                    </p>
                  )}

                  {renderAnswerLyrics()}

                  {phase === 'playing-answer' && (
                    <canvas
                      ref={visualizerCanvasRef}
                      className="mt-5 h-8 w-full max-w-sm"
                    />
                  )}

                  {/* Quick Award Points Row (hanya tampil jika Podium & Poin ON) */}
                  {settings.showPodiumAndPoints && (
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                      {teams.map((team) => (
                        <button
                          key={team.id}
                          type="button"
                          onClick={() => handleAwardTeam(team.id)}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer sm:text-sm ${
                            awardedTeamId === team.id
                              ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                              : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: team.color }}
                          />
                          {team.name} +{currentSong.points}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => playWrongBuzz(settings.sfxEnabled)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer sm:text-sm"
                      >
                        <XCircle className="h-4 w-4" />
                        Salah
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center">
                  {/* Live Lyrics Display Area */}
                  <div className="flex min-h-[110px] w-full flex-col items-center justify-center px-2">
                    {renderLiveClipLyrics()}
                  </div>

                  {/* Compact Audio Visualizer & Slim Progress */}
                  <div className="mt-6 w-full max-w-lg">
                    <canvas ref={visualizerCanvasRef} className="h-9 w-full" />
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-amber-400"
                        style={{ width: `${clipProgress.toFixed(2)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
                      <span>{formatTime(phase === 'playing-clip' ? elapsedClip : 0, false)}</span>
                      <span>{formatTime(clipSpan, false)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Controls (Simpel & Jelas) */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
              {phase === 'playing-clip' ? (
                <button
                  type="button"
                  onClick={togglePlayOrPause}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-slate-950 hover:bg-slate-200 transition cursor-pointer"
                >
                  <Pause className="h-4 w-4" />
                  Jeda
                </button>
              ) : (
                <button
                  type="button"
                  onClick={playClipFromStart}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300 transition cursor-pointer"
                >
                  {phase === 'ready' ? (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      Putar Soal
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      Putar Ulang
                    </>
                  )}
                </button>
              )}

              {(phase === 'cut' || isRevealed) && (
                <button
                  type="button"
                  onClick={handlePlayAnswerAudio}
                  className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition cursor-pointer ${
                    phase === 'playing-answer'
                      ? 'bg-emerald-400 text-slate-950'
                      : timeLeft === 0 && phase === 'cut'
                        ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                        : 'border border-white/15 bg-white/[0.06] text-white hover:bg-white/10'
                  }`}
                >
                  {phase === 'playing-answer' ? (
                    <>
                      <Pause className="h-4 w-4" />
                      Stop Lanjutan
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      Putar Lanjutan
                    </>
                  )}
                </button>
              )}

              {!isRevealed && (
                <button
                  type="button"
                  onClick={handleRevealAnswer}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-5 py-3 text-sm font-bold text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                >
                  <Eye className="h-4 w-4" />
                  Buka Jawaban
                </button>
              )}

              {safeRoundIdx < songs.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setRoundIdx((i) => Math.min(songs.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 rounded-xl px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/5 hover:text-white transition cursor-pointer"
                >
                  Lanjut
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : settings.showPodiumAndPoints ? (
                <button
                  type="button"
                  onClick={() => setShowPodium(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold text-amber-300 hover:bg-amber-400/10 transition cursor-pointer"
                >
                  <Trophy className="h-4 w-4" />
                  Podium
                </button>
              ) : null}
            </div>
          </main>

          {/* Compact Bottom Scoreboard (hanya tampil jika Podium & Poin ON) */}
          {settings.showPodiumAndPoints && (
            <footer className="shrink-0 border-t border-white/[0.07] bg-white/[0.015] px-4 py-3">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-2.5">
                {teams.map((team) => {
                  const isLeader = maxScore > 0 && team.score === maxScore;
                  return (
                    <div
                      key={team.id}
                      className={`flex items-center gap-3 rounded-xl border px-3.5 py-2 transition ${
                        isLeader
                          ? 'border-amber-400/40 bg-amber-400/[0.07]'
                          : 'border-white/[0.07] bg-white/[0.02]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: team.color }}
                        />
                        <span className="max-w-[110px] truncate text-xs font-semibold text-slate-200 sm:text-sm">
                          {team.name}
                        </span>
                        {isLeader && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      </div>

                      <span className="font-mono text-lg font-black text-amber-300 sm:text-xl">
                        {team.score}
                      </span>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleAdjustScore(team.id, -50)}
                          className="rounded p-1 text-slate-500 hover:bg-white/10 hover:text-rose-300 cursor-pointer"
                          title="-50"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustScore(team.id, 50)}
                          className="rounded p-1 text-slate-500 hover:bg-white/10 hover:text-emerald-300 cursor-pointer"
                          title="+50"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </footer>
          )}
        </>
      )}
    </div>
  );
};
