import React, { useEffect, useState } from 'react';
import { Sliders, Tv, Users, Disc3, Loader2, AlertCircle } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  DEFAULT_TEAMS,
  GameSettings,
  StoredSongRecord,
  Team,
} from './types/game';
import {
  deleteSongById,
  getAllSongs,
  getSettings,
  getTeams,
  saveSettings,
  saveSong,
  saveSongsBulk,
  saveTeams,
} from './lib/db';
import { EditorView } from './components/EditorView';
import { SettingsTeamsView } from './components/SettingsTeamsView';
import { GameStage } from './components/GameStage';

type AppTab = 'editor' | 'settings' | 'stage';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AppTab>('editor');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [songs, setSongs] = useState<StoredSongRecord[]>([]);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [teams, setTeams] = useState<Team[]>(DEFAULT_TEAMS);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    let active = true;
    Promise.all([getAllSongs(), getTeams(), getSettings()])
      .then(([loadedSongs, loadedTeams, loadedSettings]) => {
        if (!active) return;
        setSongs(loadedSongs);
        if (loadedSongs.length > 0) {
          setSelectedSongId(loadedSongs[0].id);
        }
        setTeams(loadedTeams);
        setSettings(loadedSettings);
      })
      .catch((err) => {
        console.error('Gagal memuat data dari Supabase:', err);
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat data.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAddSongs = async (newSongs: StoredSongRecord[]) => {
    await saveSongsBulk(newSongs);
    setSongs((prev) => [...prev, ...newSongs].sort((a, b) => a.order - b.order));
  };

  const handleUpdateSong = async (updated: StoredSongRecord) => {
    setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    await saveSong(updated);
  };

  const handleDeleteSong = async (id: string) => {
    await deleteSongById(id);
    setSongs((prev) => {
      const remaining = prev
        .filter((s) => s.id !== id)
        .map((s, idx) => ({ ...s, order: idx }));
      saveSongsBulk(remaining).catch(() => {});
      if (selectedSongId === id) {
        setSelectedSongId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  };

  const handleReorderSong = async (id: string, direction: 'up' | 'down') => {
    const idx = songs.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= songs.length) return;

    const reordered = [...songs];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const normalized = reordered.map((s, i) => ({ ...s, order: i }));

    setSongs(normalized);
    await saveSongsBulk(normalized);
  };

  const handleUpdateTeams = (nextTeams: Team[]) => {
    setTeams(nextTeams);
    saveTeams(nextTeams).catch(() => {});
  };

  const handleUpdateSettings = (nextSettings: GameSettings) => {
    setSettings(nextSettings);
    saveSettings(nextSettings).catch(() => {});
  };

  const handleImportComplete = (data: {
    songs: StoredSongRecord[];
    teams: Team[];
    settings: GameSettings;
  }) => {
    setSongs(data.songs);
    setSelectedSongId(data.songs[0]?.id ?? null);
    setTeams(data.teams);
    setSettings(data.settings);
  };

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#080a12] px-6 text-center">
        <AlertCircle className="h-9 w-9 text-rose-400" />
        <h1 className="text-lg font-bold text-white">Gagal Memuat Data dari Supabase</h1>
        <p className="max-w-lg text-sm text-slate-400">{loadError}</p>
        <p className="max-w-lg text-xs text-slate-500">
          Pastikan SQL di <code>supabase/schema.sql</code> sudah dijalankan di Supabase SQL Editor
          dan koneksi internet aktif.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#080a12] text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="text-sm font-medium">Memuat studio Sambung Lirik...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-slate-100">
      {/* Global Top Navbar (disembunyikan di Mode Panggung agar layar panggung bersih & 1 bar saja) */}
      {activeTab !== 'stage' && (
        <nav className="sticky top-0 z-30 border-b border-white/10 bg-[#090b10]/90 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-slate-950">
                <Disc3 className="h-5 w-5" />
              </div>
              <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                Sambung Lirik
              </h1>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer sm:text-sm ${
                  activeTab === 'editor'
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Sliders className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Editor Lagu</span>
                <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                  {songs.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer sm:text-sm ${
                  activeTab === 'settings'
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Users className="h-3.5 w-3.5 text-slate-300" />
                <span className="hidden sm:inline">Tim &amp; Pengaturan</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('stage')}
                className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 cursor-pointer sm:text-sm"
              >
                <Tv className="h-3.5 w-3.5" />
                <span>Mode Panggung</span>
              </button>
            </div>
          </div>
        </nav>
      )}

      {/* Active Page */}
      {activeTab === 'editor' && (
        <EditorView
          songs={songs}
          selectedSongId={selectedSongId}
          sfxEnabled={settings.sfxEnabled}
          geminiApiKey={settings.geminiApiKey || ''}
          onSaveGeminiApiKey={(apiKey) =>
            handleUpdateSettings({ ...settings, geminiApiKey: apiKey })
          }
          onSelectSong={setSelectedSongId}
          onAddSongs={handleAddSongs}
          onUpdateSong={handleUpdateSong}
          onDeleteSong={handleDeleteSong}
          onReorderSong={handleReorderSong}
          onGoToStage={() => setActiveTab('stage')}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsTeamsView
          teams={teams}
          settings={settings}
          songs={songs}
          onUpdateTeams={handleUpdateTeams}
          onUpdateSettings={handleUpdateSettings}
          onImportComplete={handleImportComplete}
        />
      )}

      {activeTab === 'stage' && (
        <GameStage
          songs={songs}
          teams={teams}
          settings={settings}
          onUpdateTeams={handleUpdateTeams}
          onToggleSfx={() =>
            handleUpdateSettings({ ...settings, sfxEnabled: !settings.sfxEnabled })
          }
          onToggleLyrics={() =>
            handleUpdateSettings({
              ...settings,
              showLyricsWhilePlaying: !settings.showLyricsWhilePlaying,
            })
          }
          onBackToEditor={() => setActiveTab('editor')}
          onGoToSettings={() => setActiveTab('settings')}
        />
      )}
    </div>
  );
};

export default App;
