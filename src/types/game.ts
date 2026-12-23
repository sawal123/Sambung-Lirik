export interface LyricLine {
  time: number; // detik
  text: string;
}

export interface SongItem {
  id: string;
  title: string;
  artist: string;
  hint: string;
  lyricBefore: string;
  lyricAnswer: string;
  syncedLyrics?: LyricLine[];
  startTime: number; // detik mulai klip soal
  cutTime: number;   // detik titik cut / lagu berhenti
  endTime: number;   // detik akhir pemutaran jawaban
  points: number;
  audioFileName: string;
  audioMimeType: string;
  duration: number;
  order: number;
  createdAt: number;
}

export interface StoredSongRecord extends SongItem {
  audioBlob: Blob;
}

export interface Team {
  id: string;
  name: string;
  score: number;
  color: string;
}

export interface GameSettings {
  eventTitle: string;
  timerSeconds: number;
  autoStartTimerOnCut: boolean;
  hideTitleBeforeReveal: boolean;
  revealLeadInSeconds: number;
  sfxEnabled: boolean;
  showLyricsWhilePlaying: boolean;
  showPodiumAndPoints: boolean;
  geminiApiKey?: string;
}

export const DEFAULT_SETTINGS: GameSettings = {
  eventTitle: '7th Anniversary — Sambung Lirik',
  timerSeconds: 15,
  autoStartTimerOnCut: true,
  hideTitleBeforeReveal: true,
  revealLeadInSeconds: 1.5,
  sfxEnabled: true,
  showLyricsWhilePlaying: true,
  showPodiumAndPoints: true,
  geminiApiKey: '',
};

export const TEAM_COLOR_PALETTE = [
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
  '#10b981', // Emerald
  '#f97316', // Orange
  '#3b82f6', // Blue
  '#ef4444', // Red
];

export const DEFAULT_TEAMS: Team[] = [
  { id: 'team-1', name: 'Tim A', score: 0, color: TEAM_COLOR_PALETTE[0] },
  { id: 'team-2', name: 'Tim B', score: 0, color: TEAM_COLOR_PALETTE[1] },
  { id: 'team-3', name: 'Tim C', score: 0, color: TEAM_COLOR_PALETTE[2] },
];

export interface ExportedSongEntry {
  meta: SongItem;
  audioBase64: string;
}

export interface GameBackupBundle {
  version: 1;
  exportedAt: string;
  settings: GameSettings;
  teams: Team[];
  songs: ExportedSongEntry[];
}
