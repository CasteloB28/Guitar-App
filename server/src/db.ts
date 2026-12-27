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
}

export function insertSavedSong(song: NewSong): SavedSong {
  const info = db
    .prepare(
      `INSERT INTO saved_songs (title, artist, album, artwork_url, tuning, bpm, chord_sheet, source, songsterr_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      song.songsterr_id ?? null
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
  const info = db.prepare("DELETE FROM saved_songs WHERE id = ?").run(id);
  return Number(info.changes) > 0;
}
