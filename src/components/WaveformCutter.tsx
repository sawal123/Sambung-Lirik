import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Scissors,
  Flag,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Volume2,
  Sparkles,
} from 'lucide-react';
import { clamp, extractWaveformPeaks, formatTime } from '../lib/audioUtils';
import { playCutCue } from '../lib/sfx';

interface WaveformCutterProps {
  audioBlob: Blob;
  duration: number;
  startTime: number;
  cutTime: number;
  endTime: number;
  sfxEnabled: boolean;
  onChangeTimes: (next: { startTime: number; cutTime: number; endTime: number }) => void;
}

type DragTarget = 'start' | 'cut' | 'end' | 'scrub' | null;
type PlayMode = 'idle' | 'free' | 'preview-question' | 'preview-answer';

export const WaveformCutter: React.FC<WaveformCutterProps> = ({
  audioBlob,
  duration,
  startTime,
  cutTime,
  endTime,
  sfxEnabled,
  onChangeTimes,
}) => {
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [loadingPeaks, setLoadingPeaks] = useState(true);
  const [actualDuration, setActualDuration] = useState(duration || 1);
  const [zoom, setZoom] = useState(1);
  const [currentTime, setCurrentTime] = useState(startTime);
  const [playMode, setPlayMode] = useState<PlayMode>('idle');
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [cutFlash, setCutFlash] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string>('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const timesRef = useRef({ startTime, cutTime, endTime });
  timesRef.current = { startTime, cutTime, endTime };

  const playModeRef = useRef<PlayMode>('idle');
  playModeRef.current = playMode;

  const sfxRef = useRef(sfxEnabled);
  sfxRef.current = sfxEnabled;

  // Buat dan bersihkan Object URL dalam satu useEffect agar aman terhadap React StrictMode
  useEffect(() => {
    const url = URL.createObjectURL(audioBlob);
    setAudioUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [audioBlob]);

  // Decode waveform peaks saat audioBlob berubah
  useEffect(() => {
    let cancelled = false;
    setLoadingPeaks(true);
    extractWaveformPeaks(audioBlob, 800)
      .then(({ peaks: extracted, duration: dur }) => {
        if (cancelled) return;
        setPeaks(extracted);
        if (dur > 0) setActualDuration(dur);
        setLoadingPeaks(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingPeaks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [audioBlob]);

  // Sinkronisasi animasi playhead & auto-stop pada preview soal/jawaban
  const stopPlayback = useCallback((triggerCutFlash = false) => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
    }
    setPlayMode('idle');
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (triggerCutFlash) {
      playCutCue(sfxRef.current);
      setCutFlash(true);
      setTimeout(() => setCutFlash(false), 900);
    }
  }, []);

  useEffect(() => {
    if (playMode === 'idle') return;

    const tick = () => {
      const audio = audioRef.current;
      if (!audio) return;
      const t = audio.currentTime;
      setCurrentTime(t);

      const mode = playModeRef.current;
      const { cutTime: cTime, endTime: eTime } = timesRef.current;

      if (mode === 'preview-question' && t >= cTime) {
        audio.currentTime = cTime;
        setCurrentTime(cTime);
        stopPlayback(true);
        return;
      }

      if (mode === 'preview-answer' && t >= eTime) {
        audio.currentTime = eTime;
        setCurrentTime(eTime);
        stopPlayback(false);
        return;
      }

      if (audio.ended) {
        setPlayMode('idle');
        return;
      }

      if (playModeRef.current !== 'idle') {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [playMode, stopPlayback]);

  // Stop audio saat unmount
  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) audio.pause();
    };
  }, []);

  const safeDur = Math.max(actualDuration, 0.5);

  // Render canvas waveform
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const timeToX = (t: number) => clamp(t / safeDur, 0, 1) * width;

    const startX = timeToX(startTime);
    const cutX = timeToX(cutTime);
    const endX = timeToX(endTime);
    const playX = timeToX(currentTime);

    // Background
    ctx.fillStyle = '#0c1020';
    ctx.fillRect(0, 0, width, height);

    // Subtle time grid ticks
    const stepSec = safeDur > 180 ? 30 : safeDur > 60 ? 10 : safeDur > 20 ? 5 : 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.lineWidth = 1;
    for (let s = 0; s <= safeDur; s += stepSec) {
      const gx = timeToX(s);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, height);
      ctx.stroke();
      ctx.fillText(formatTime(s, false), gx + 4, height - 6);
    }

    // Region highlight: Question clip [startTime .. cutTime]
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fillRect(startX, 0, Math.max(0, cutX - startX), height);

    // Region highlight: Answer clip [cutTime .. endTime]
    ctx.fillStyle = 'rgba(168, 85, 247, 0.16)';
    ctx.fillRect(cutX, 0, Math.max(0, endX - cutX), height);

    // Center line
    const midY = (height - 16) / 2 + 4;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Waveform bars
    if (peaks && peaks.length > 0) {
      const barCount = peaks.length;
      const barWidth = width / barCount;
      const maxBarHalfH = (height - 34) / 2;

      for (let i = 0; i < barCount; i++) {
        const x = i * barWidth;
        const t = (i / barCount) * safeDur;
        const amp = Math.max(0.04, peaks[i]);
        const h = amp * maxBarHalfH;

        if (t >= startTime && t <= cutTime) {
          ctx.fillStyle = t <= currentTime ? '#34d399' : '#10b981';
        } else if (t > cutTime && t <= endTime) {
          ctx.fillStyle = t <= currentTime ? '#c084fc' : '#9333ea';
        } else {
          ctx.fillStyle = 'rgba(100, 116, 139, 0.42)';
        }

        const w = Math.max(1.2, barWidth - 0.6);
        ctx.fillRect(x, midY - h, w, h * 2);
      }
    }

    // Marker helper
    const drawMarker = (x: number, color: string, label: string, topOffset: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      // Badge label
      ctx.font = 'bold 10px system-ui, -apple-system, sans-serif';
      const padX = 6;
      const textW = ctx.measureText(label).width;
      const boxW = textW + padX * 2;
      const boxH = 18;
      const bx = clamp(x - boxW / 2, 2, width - boxW - 2);
      const by = topOffset;

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 4);
      ctx.fill();

      ctx.fillStyle = '#090b14';
      ctx.fillText(label, bx + padX, by + 12.5);
    };

    drawMarker(startX, '#34d399', 'MULAI', 4);
    drawMarker(endX, '#c084fc', 'AKHIR', 4);
    drawMarker(cutX, '#fb7185', 'CUT!', 24);

    // Playhead
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(playX, height - 18, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }, [peaks, safeDur, startTime, cutTime, endTime, currentTime]);

  useEffect(() => {
    drawWaveform();
  }, [drawWaveform, zoom]);

  useEffect(() => {
    const onResize = () => drawWaveform();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawWaveform]);

  const updateTimesSafe = useCallback(
    (nextStart: number, nextCut: number, nextEnd: number) => {
      const s = clamp(Number(nextStart.toFixed(2)), 0, Math.max(0, safeDur - 0.6));
      const c = clamp(Number(nextCut.toFixed(2)), s + 0.3, Math.max(s + 0.3, safeDur - 0.2));
      const e = clamp(Number(nextEnd.toFixed(2)), c + 0.3, safeDur);
      onChangeTimes({ startTime: s, cutTime: c, endTime: e });
    },
    [onChangeTimes, safeDur]
  );

  // Pointer drag interaction di canvas
  const getTimeFromClientX = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * safeDur;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const timeToX = (t: number) => (t / safeDur) * rect.width;

    const hitRadius = 14;
    const distCut = Math.abs(clickX - timeToX(cutTime));
    const distStart = Math.abs(clickX - timeToX(startTime));
    const distEnd = Math.abs(clickX - timeToX(endTime));

    if (distCut <= hitRadius) {
      setDragTarget('cut');
    } else if (distStart <= hitRadius) {
      setDragTarget('start');
    } else if (distEnd <= hitRadius) {
      setDragTarget('end');
    } else {
      setDragTarget('scrub');
      const clickedTime = getTimeFromClientX(e.clientX);
      setCurrentTime(clickedTime);
      if (audioRef.current) {
        audioRef.current.currentTime = clickedTime;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragTarget) return;
    const t = getTimeFromClientX(e.clientX);

    if (dragTarget === 'scrub') {
      setCurrentTime(t);
      if (audioRef.current) {
        audioRef.current.currentTime = t;
      }
      return;
    }

    if (dragTarget === 'start') {
      const clampedStart = clamp(t, 0, cutTime - 0.3);
      updateTimesSafe(clampedStart, cutTime, endTime);
    } else if (dragTarget === 'cut') {
      const clampedCut = clamp(t, startTime + 0.3, endTime - 0.3);
      updateTimesSafe(startTime, clampedCut, endTime);
    } else if (dragTarget === 'end') {
      const clampedEnd = clamp(t, cutTime + 0.3, safeDur);
      updateTimesSafe(startTime, cutTime, clampedEnd);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragTarget && canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    setDragTarget(null);
  };

  // Playback handlers
  const handleToggleFreePlay = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (playMode !== 'idle') {
      stopPlayback(false);
      return;
    }
    audio.currentTime = clamp(currentTime, 0, safeDur - 0.05);
    setPlayMode('free');
    audio.play().catch(() => setPlayMode('idle'));
  };

  const handlePreviewQuestion = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (playMode === 'preview-question') {
      stopPlayback(false);
      return;
    }
    audio.currentTime = startTime;
    setCurrentTime(startTime);
    setPlayMode('preview-question');
    audio.play().catch(() => setPlayMode('idle'));
  };

  const handlePreviewAnswer = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (playMode === 'preview-answer') {
      stopPlayback(false);
      return;
    }
    audio.currentTime = cutTime;
    setCurrentTime(cutTime);
    setPlayMode('preview-answer');
    audio.play().catch(() => setPlayMode('idle'));
  };

  const handleMarkStartHere = () => {
    const t = clamp(currentTime, 0, safeDur - 1);
    const nextCut = cutTime <= t + 0.4 ? Math.min(safeDur - 0.4, t + 6) : cutTime;
    const nextEnd = endTime <= nextCut + 0.4 ? Math.min(safeDur, nextCut + 6) : endTime;
    updateTimesSafe(t, nextCut, nextEnd);
  };

  const handleMarkCutHere = () => {
    const t = clamp(currentTime, 0.4, safeDur - 0.4);
    const nextStart = startTime >= t - 0.3 ? Math.max(0, t - 6) : startTime;
    const nextEnd = endTime <= t + 0.3 ? Math.min(safeDur, t + 6) : endTime;
    updateTimesSafe(nextStart, t, nextEnd);
  };

  const handleMarkEndHere = () => {
    const t = clamp(currentTime, cutTime + 0.4, safeDur);
    updateTimesSafe(startTime, cutTime, t);
  };

  const nudge = (which: 'start' | 'cut' | 'end', delta: number) => {
    if (which === 'start') {
      updateTimesSafe(clamp(startTime + delta, 0, cutTime - 0.3), cutTime, endTime);
    } else if (which === 'cut') {
      updateTimesSafe(startTime, clamp(cutTime + delta, startTime + 0.3, endTime - 0.3), endTime);
    } else {
      updateTimesSafe(startTime, cutTime, clamp(endTime + delta, cutTime + 0.3, safeDur));
    }
  };

  const clipDuration = Math.max(0, cutTime - startTime);
  const answerDuration = Math.max(0, endTime - cutTime);

  return (
    <div className="rounded-2xl border border-slate-700/70 bg-slate-900/80 p-4 shadow-xl">
      <audio
        ref={audioRef}
        src={audioUrl || undefined}
        preload="auto"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setActualDuration(dur);
          }
        }}
        onEnded={() => setPlayMode('idle')}
      />

      {/* Top Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-amber-300 border border-amber-500/20">
            <Volume2 className="h-3.5 w-3.5" />
            Posisi: <span className="font-mono font-bold">{formatTime(currentTime)}</span> /{' '}
            <span className="font-mono text-slate-400">{formatTime(safeDur)}</span>
          </span>
          {cutFlash && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 text-xs font-bold text-rose-300 border border-rose-500/40 animate-pulse">
              <Scissors className="h-3.5 w-3.5" /> CUT! Lagu Berhenti
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">Zoom:</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 1).toFixed(1))))}
            disabled={zoom <= 1}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            title="Perkecil Waveform"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-8 text-center font-mono text-xs text-slate-200">{zoom}x</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z + 1).toFixed(1))))}
            disabled={zoom >= 8}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            title="Perbesar Waveform agar lebih presisi"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Waveform Canvas */}
      <div
        ref={scrollWrapRef}
        className="relative overflow-x-auto rounded-xl border border-slate-700/80 bg-[#0c1020]"
      >
        {loadingPeaks ? (
          <div className="flex h-40 items-center justify-center gap-2 text-sm text-slate-400">
            <Sparkles className="h-4 w-4 animate-spin text-amber-400" />
            Memproses gelombang audio (waveform)...
          </div>
        ) : (
          <div style={{ width: `${zoom * 100}%`, minWidth: '100%' }}>
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="block h-44 w-full cursor-crosshair touch-none select-none"
            />
          </div>
        )}
      </div>

      <p className="mt-2 text-xs text-slate-400">
        💡 <strong className="text-slate-300">Tips:</strong> Klik di waveform untuk lompat posisi,{' '}
        <strong className="text-slate-300">geser garis MULAI / CUT! / AKHIR</strong> langsung di
        grafik, atau tekan <strong className="text-amber-300">Putar</strong> lalu klik tombol{' '}
        <strong className="text-rose-300">"Tandai Cut Di Sini"</strong> tepat saat lirik berhenti.
      </p>

      {/* Primary Action Controls: Listen & Mark Live */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleToggleFreePlay}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-900 hover:bg-white transition cursor-pointer"
        >
          {playMode === 'free' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          {playMode === 'free' ? 'Jeda' : 'Putar Bebas'}
        </button>

        <button
          type="button"
          onClick={handleMarkStartHere}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
        >
          <Flag className="h-3.5 w-3.5" />
          Tandai Mulai Di Sini
        </button>

        <button
          type="button"
          onClick={handleMarkCutHere}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/60 bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/35 transition cursor-pointer"
        >
          <Scissors className="h-3.5 w-3.5" />
          Tandai Cut Di Sini
        </button>

        <button
          type="button"
          onClick={handleMarkEndHere}
          className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/40 bg-purple-500/15 px-3 py-2 text-xs font-semibold text-purple-300 hover:bg-purple-500/25 transition cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Tandai Akhir Di Sini
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePreviewQuestion}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              playMode === 'preview-question'
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-emerald-500/40 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
            }`}
          >
            {playMode === 'preview-question' ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Tes Klip Soal ({clipDuration.toFixed(1)}d)
          </button>

          <button
            type="button"
            onClick={handlePreviewAnswer}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              playMode === 'preview-answer'
                ? 'bg-purple-500 text-white'
                : 'border border-purple-500/40 bg-purple-950/60 text-purple-300 hover:bg-purple-900/60'
            }`}
          >
            {playMode === 'preview-answer' ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Tes Lanjutan ({answerDuration.toFixed(1)}d)
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback(false);
              setCurrentTime(startTime);
              if (audioRef.current) audioRef.current.currentTime = startTime;
            }}
            className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:bg-slate-700 cursor-pointer"
            title="Reset posisi ke titik Mulai"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Precision Nudge Cards */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Start */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-300">1. Titik Mulai</span>
            <span className="font-mono text-sm font-bold text-emerald-200">
              {formatTime(startTime)}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[-0.5, -0.1, 0.1, 0.5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => nudge('start', d)}
                className="rounded-lg bg-slate-800/90 py-1 font-mono text-[11px] text-slate-200 hover:bg-emerald-500/25 cursor-pointer"
              >
                {d > 0 ? `+${d}` : d}s
              </button>
            ))}
          </div>
        </div>

        {/* Cut */}
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-300">2. Titik CUT (Stop)</span>
            <span className="font-mono text-sm font-bold text-rose-200">
              {formatTime(cutTime)}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[-0.5, -0.1, 0.1, 0.5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => nudge('cut', d)}
                className="rounded-lg bg-slate-800/90 py-1 font-mono text-[11px] text-slate-200 hover:bg-rose-500/30 cursor-pointer"
              >
                {d > 0 ? `+${d}` : d}s
              </button>
            ))}
          </div>
        </div>

        {/* End */}
        <div className="rounded-xl border border-purple-500/25 bg-purple-950/20 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-purple-300">3. Akhir Jawaban</span>
            <span className="font-mono text-sm font-bold text-purple-200">
              {formatTime(endTime)}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[-0.5, -0.1, 0.1, 0.5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => nudge('end', d)}
                className="rounded-lg bg-slate-800/90 py-1 font-mono text-[11px] text-slate-200 hover:bg-purple-500/25 cursor-pointer"
              >
                {d > 0 ? `+${d}` : d}s
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
