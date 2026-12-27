import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// dist-server/ and server/src/ are both one level below the repo root.
const repoRoot = join(here, "..");
const dbPath = process.env.DB_PATH ?? join(repoRoot, "data", "app.db");
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS saved_songs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    artist      TEXT NOT NULL,
    album       TEXT,
    artwork_url TEXT,
    tuning      TEXT NOT NULL DEFAULT 'Standard',
    bpm         INTEGER,
    chord_sheet TEXT,
    source      TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Lightweight migration: Songsterr id for songs saved from a Songsterr chart.
const columns = db.prepare("PRAGMA table_info(saved_songs)").all() as unknown as {
  name: string;
}[];
if (!columns.some((c) => c.name === "songsterr_id")) {
  db.exec("ALTER TABLE saved_songs ADD COLUMN songsterr_id INTEGER");
}
if (!columns.some((c) => c.name === "guitarparty_id")) {
  db.exec("ALTER TABLE saved_songs ADD COLUMN guitarparty_id INTEGER");
}

// Per-song practice settings (drum groove, adjusted tempo, mixer gains),
// ported from Solaris's version: reopening a song restores its drum setup.
db.exec(`
  CREATE TABLE IF NOT EXISTS practice_settings (
    song_id    INTEGER PRIMARY KEY,
    groove     TEXT NOT NULL DEFAULT 'simple',
    bpm        INTEGER,
    mixer      TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export interface SavedSong {
  id: number;
  title: string;
  artist: string;
  album: string | null;
  artwork_url: string | null;
  tuning: string;
  bpm: number | null;
  chord_sheet: string | null;
  source: string | null;
  songsterr_id: number | null;
  guitarparty_id: number | null;
  created_at: string;
  updated_at: string;
}

export function listSavedSongs(): SavedSong[] {
  return db
    .prepare("SELECT * FROM saved_songs ORDER BY created_at DESC, id DESC")
    .all() as unknown as SavedSong[];
}

export function getSavedSong(id: number): SavedSong | undefined {
  return db
    .prepare("SELECT * FROM saved_songs WHERE id = ?")
    .get(id) as unknown as SavedSong | undefined;
}

export function findSavedSong(title: string, artist: string): SavedSong | undefined {
  return db
    .prepare(
      "SELECT * FROM saved_songs WHERE lower(title) = lower(?) AND lower(artist) = lower(?)"
    )
    .get(title, artist) as unknown as SavedSong | undefined;
}

export interface NewSong {
  title: string;
  artist: string;
  album?: string | null;
  artwork_url?: string | null;
  tuning?: string;
  bpm?: number | null;
  chord_sheet?: string | null;
  source?: string | null;
  songsterr_id?: number | null;
  guitarparty_id?: number | null;
}

export function insertSavedSong(song: NewSong): SavedSong {
  const info = db
    .prepare(
      `INSERT INTO saved_songs (title, artist, album, artwork_url, tuning, bpm, chord_sheet, source, songsterr_id, guitarparty_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      song.title,
      song.artist,
      song.album ?? null,
      song.artwork_url ?? null,
      song.tuning ?? "Standard",
      song.bpm ?? null,
      song.chord_sheet ?? null,
      song.source ?? null,
      song.songsterr_id ?? null,
      song.guitarparty_id ?? null
    );
  return getSavedSong(Number(info.lastInsertRowid))!;
}

export interface SongPatch {
  tuning?: string;
  bpm?: number | null;
  chord_sheet?: string | null;
}

export function updateSavedSong(id: number, patch: SongPatch): SavedSong | undefined {
  const current = getSavedSong(id);
  if (!current) return undefined;
  db.prepare(
    `UPDATE saved_songs
       SET tuning = ?, bpm = ?, chord_sheet = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    patch.tuning ?? current.tuning,
    patch.bpm === undefined ? current.bpm : patch.bpm,
    patch.chord_sheet === undefined ? current.chord_sheet : patch.chord_sheet,
    id
  );
  return getSavedSong(id);
}

export function deleteSavedSong(id: number): boolean {
  db.prepare("DELETE FROM practice_settings WHERE song_id = ?").run(id);
  const info = db.prepare("DELETE FROM saved_songs WHERE id = ?").run(id);
  return Number(info.changes) > 0;
}

// ------------------------------------------------------- practice settings -

export interface PracticeSettings {
  groove: string;
  /** Player-adjusted tempo for this song; null = use the song's own BPM. */
  bpm: number | null;
  /** Mixer gains per drum instrument, 0..1. Missing key = default gain. */
  mixer: Record<string, number>;
}

export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  groove: "simple",
  bpm: null,
  mixer: {},
};

interface PracticeRow {
  groove: string;
  bpm: number | null;
  mixer: string;
}

export function getPracticeSettings(songId: number): PracticeSettings {
  const row = db
    .prepare("SELECT groove, bpm, mixer FROM practice_settings WHERE song_id = ?")
    .get(songId) as unknown as PracticeRow | undefined;
  if (!row) return { ...DEFAULT_PRACTICE_SETTINGS };
  let mixer: Record<string, number> = {};
  try {
    const parsed = JSON.parse(row.mixer);
    if (parsed && typeof parsed === "object") mixer = parsed;
  } catch {
    mixer = {};
  }
  return { groove: row.groove, bpm: row.bpm, mixer };
}

export function upsertPracticeSettings(
  songId: number,
  settings: PracticeSettings
): PracticeSettings {
  db.prepare(
    `INSERT INTO practice_settings (song_id, groove, bpm, mixer, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(song_id) DO UPDATE SET
       groove = excluded.groove,
       bpm = excluded.bpm,
       mixer = excluded.mixer,
       updated_at = datetime('now')`
  ).run(songId, settings.groove, settings.bpm, JSON.stringify(settings.mixer));
  return getPracticeSettings(songId);
}
