import React, { useRef, useState } from 'react';
import {
  Users,
  Plus,
  Trash2,
  RotateCcw,
  Settings,
  Download,
  Upload,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  GameBackupBundle,
  GameSettings,
  StoredSongRecord,
  TEAM_COLOR_PALETTE,
  Team,
} from '../types/game';
import { exportGameBundle, importGameBundle } from '../lib/db';

interface SettingsTeamsViewProps {
  teams: Team[];
  settings: GameSettings;
  songs: StoredSongRecord[];
  onUpdateTeams: (teams: Team[]) => void;
  onUpdateSettings: (settings: GameSettings) => void;
  onImportComplete: (data: {
    songs: StoredSongRecord[];
    teams: Team[];
    settings: GameSettings;
  }) => void;
}

export const SettingsTeamsView: React.FC<SettingsTeamsViewProps> = ({
  teams,
  settings,
  songs,
  onUpdateTeams,
  onUpdateSettings,
  onImportComplete,
}) => {
  const [newTeamName, setNewTeamName] = useState('');
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusToast({ type, text });
    setTimeout(() => setStatusToast(null), 4000);
  };

  const handleAddTeam = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTeamName.trim() || `Tim ${String.fromCharCode(65 + teams.length)}`;
    const color = TEAM_COLOR_PALETTE[teams.length % TEAM_COLOR_PALETTE.length];
    onUpdateTeams([
      ...teams,
      {
        id: `team-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: trimmed,
        score: 0,
        color,
      },
    ]);
    setNewTeamName('');
  };

  const handleRenameTeam = (id: string, name: string) => {
    onUpdateTeams(teams.map((t) => (t.id === id ? { ...t, name } : t)));
  };

  const handleColorTeam = (id: string, color: string) => {
    onUpdateTeams(teams.map((t) => (t.id === id ? { ...t, color } : t)));
  };

  const handleScoreChange = (id: string, score: number) => {
    onUpdateTeams(teams.map((t) => (t.id === id ? { ...t, score } : t)));
  };

  const handleRemoveTeam = (id: string) => {
    if (teams.length <= 1) return;
    onUpdateTeams(teams.filter((t) => t.id !== id));
  };

  const handleResetScores = () => {
    if (!window.confirm('Reset skor semua tim menjadi 0?')) return;
    onUpdateTeams(teams.map((t) => ({ ...t, score: 0 })));
    showToast('ok', 'Skor semua tim direset ke 0.');
  };

  const handleExport = async () => {
    setBusyMessage('Mengekspor semua lagu, titik cut, tim & pengaturan...');
    try {
      const bundle = await exportGameBundle(songs, teams, settings);
      const jsonStr = JSON.stringify(bundle);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `sambung-lirik-pack-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ok', `Berhasil export ${songs.length} lagu ke file backup JSON.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal export backup.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleImportFile = async (file: File) => {
    setBusyMessage('Mengimpor file backup (termasuk audio)...');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as GameBackupBundle;
      const restored = await importGameBundle(parsed);
      onImportComplete(restored);
      showToast('ok', `Berhasil mengimpor ${restored.songs.length} lagu & ${restored.teams.length} tim!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'File backup tidak valid atau rusak.');
    } finally {
      setBusyMessage(null);
    }
  };

  const totalAudioMB =
    songs.reduce((acc, s) => acc + (s.audioBlob?.size || 0), 0) / (1024 * 1024);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      {statusToast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
            statusToast.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
          }`}
        >
          {statusToast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {statusToast.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Teams Management */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Users className="h-5 w-5 text-amber-400" />
              Tim Peserta ({teams.length})
            </h2>
            <button
              type="button"
              onClick={handleResetScores}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Skor
            </button>
          </div>

          <form onSubmit={handleAddTeam} className="mb-4 flex gap-2">
            <input
              type="text"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              placeholder="Nama tim baru (mis. Tim Marketing)"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Tambah
            </button>
          </form>

          <div className="space-y-2.5">
            {teams.map((team) => (
              <div
                key={team.id}
                className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3"
              >
                <div className="flex items-center gap-1.5">
                  {TEAM_COLOR_PALETTE.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleColorTeam(team.id, c)}
                      className={`h-4 w-4 rounded-full transition cursor-pointer ${
                        team.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-950' : 'opacity-50 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                      title="Pilih warna tim"
                    />
                  ))}
                </div>

                <input
                  type="text"
                  value={team.name}
                  onChange={(e) => handleRenameTeam(team.id, e.target.value)}
                  className="min-w-[120px] flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-sm font-semibold text-white focus:border-amber-400 focus:outline-none"
                />

                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-400">Skor:</span>
                  <input
                    type="number"
                    value={team.score}
                    onChange={(e) => handleScoreChange(team.id, Number(e.target.value) || 0)}
                    className="w-20 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-center font-mono text-sm font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={teams.length <= 1}
                  onClick={() => handleRemoveTeam(team.id)}
                  className="rounded-lg bg-rose-500/15 p-1.5 text-rose-400 hover:bg-rose-500/30 disabled:opacity-30 cursor-pointer"
                  title="Hapus tim"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Stage Settings */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-6">
          <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
            <Settings className="h-5 w-5 text-amber-400" />
            Pengaturan Panggung & Host
          </h2>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                Judul Acara (tampil di Header Layar Panggung)
              </label>
              <input
                type="text"
                value={settings.eventTitle}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, eventTitle: e.target.value })
                }
                placeholder="7th Anniversary — Sambung Lirik"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Durasi Timer Jawab (detik)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={settings.timerSeconds}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      timerSeconds: Math.max(5, Math.min(120, Number(e.target.value) || 15)),
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Lead-in Putar Jawaban (detik)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.5}
                  value={settings.revealLeadInSeconds}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      revealLeadInSeconds: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm font-bold text-purple-300 focus:border-amber-400 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Mundur sedikit sebelum titik cut saat memutar jawaban agar transisi mulus.
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Timer Otomatis Jalan Saat Lagu Cut
                  </p>
                  <p className="text-xs text-slate-400">
                    Hitungan mundur langsung dimulai begitu musik berhenti di titik cut.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoStartTimerOnCut}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, autoStartTimerOnCut: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Sembunyikan Judul & Artis Sebelum Reveal
                  </p>
                  <p className="text-xs text-slate-400">
                    Menampilkan "???" di layar panggung hingga host membuka jawaban.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.hideTitleBeforeReveal}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, hideTitleBeforeReveal: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Podium &amp; Sistem Poin
                  </p>
                  <p className="text-xs text-slate-400">
                    Jika OFF, podium, papan skor tim, dan poin soal tidak ditampilkan di Mode Panggung.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showPodiumAndPoints}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      showPodiumAndPoints: !settings.showPodiumAndPoints,
                    })
                  }
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                    settings.showPodiumAndPoints
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      settings.showPodiumAndPoints ? 'bg-slate-950' : 'bg-slate-500'
                    }`}
                  />
                  {settings.showPodiumAndPoints ? 'ON' : 'OFF'}
                </button>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Tampilkan Lirik Saat Lagu Diputar
                  </p>
                  <p className="text-xs text-slate-400">
                    Menampilkan teks lirik secara otomatis di layar panggung ketika lagu diputar.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showLyricsWhilePlaying}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, showLyricsWhilePlaying: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  {settings.sfxEnabled ? (
                    <Volume2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-slate-500" />
                  )}
                  <div>
                    <p className="text-sm font-medium text-slate-200">Efek Suara Game (SFX)</p>
                    <p className="text-xs text-slate-400">
                      Suara cut, detak timer, buzzer waktu habis, benar & salah.
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.sfxEnabled}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, sfxEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-300">
                    Gemini API Key (untuk Transkripsi Lirik AI dari Audio)
                  </label>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-amber-300 hover:underline"
                  >
                    Ambil Gratis →
                  </a>
                </div>
                <input
                  type="password"
                  value={settings.geminiApiKey || ''}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, geminiApiKey: e.target.value })
                  }
                  placeholder="AIzaSy... (opsional, hanya tersimpan di browser ini)"
                  className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Backup / Transfer Pack */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-white">
              Backup & Pindah Laptop (Export / Import Paket Game)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Semua lagu ({songs.length} file, ~{totalAudioMB.toFixed(1)} MB), titik cut, lirik,
              tim, dan pengaturan tersimpan otomatis di browser ini (IndexedDB). Gunakan Export
              jika ingin memindahkan soal ke laptop panggung lain.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!!busyMessage || songs.length === 0}
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/15 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Export Paket (.json)
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={!!busyMessage}
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              Import Paket (.json)
            </button>
          </div>
        </div>
        {busyMessage && (
          <p className="mt-3 text-xs font-medium text-amber-300 animate-pulse">{busyMessage}</p>
        )}
      </section>
    </div>
  );
};
