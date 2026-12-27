# Guitar Tab Finder

Hear a song, identify it, and play it: a web app that identifies music from an
8 second clip, searches songs by name, and shows the guitar tab with its
tuning, the tempo, and the lyrics with the chords above the lines so you can
follow along by ear.

This is a standalone recreation of the Guitar Tab Finder app (originally a
hosted Muse Space) so the code can live in Git and be worked on by anyone.

## What it does

- LISTEN: record an 8 second clip from the microphone and identify the song
  with AudD.
- Search tabs: search any song or artist on Songsterr (no key), one
  chord-chart version per title and artist.
- Song page: the real Songsterr chord chart (capo, tuning, key, sections,
  timed chord changes), tempo in BPM from the tab itself with a Deezer
  fallback, full lyrics for free (LRCLIB, no key; Musixmatch if you
  configure it), and the chords above the lyric lines.
- Basic and Advanced tab views: Basic is the chord sheet itself; Advanced adds
  chord fingering diagrams. Transpose the sheet up or down by semitones.
- Saved songs: save, list, open and delete songs. Tuning, BPM and the chord
  sheet are stored per song in a local SQLite database.

## About the chord sheets

The primary chord source is Songsterr, wired the same way as the original
Space: the chart reference at `api/chords/{songId}`, the ChordPro file from
`chordpro1.songsterr.com`, timed chord events from the tab track, and tempo
from the tab's first tempo automation (Deezer catalogue as fallback). All of
it is key-free.

Songsterr's catalogue is licensed, and from some networks its API answers
automated requests with an access-policy block (HTTP 403). This app does not
work around that: when Songsterr cannot be fetched, the song page falls back
to the editable chord sheet. Build one from the lyrics in one click
(optionally seeding it with a progression), edit it in the built-in editor,
transpose it, and it is saved with the song. Real-time lyric/chord sync is
intentionally out of scope for this version.

## Run it

You need Node.js 20 or newer (Node 22+ recommended, the database uses the
built-in `node:sqlite`).

1. Install dependencies:

   ```bash
   npm install
   ```

2. (Optional) configure providers:

   ```bash
   cp .env.example .env
   ```

   Edit `.env`. Everything is optional: search and lyrics work with no keys.
   `AUDD_API_TOKEN` (from https://audd.io) turns on the LISTEN button.
   `MUSIXMATCH_API_KEY` adds Musixmatch as a lyrics fallback after LRCLIB.

3. Develop (server on :8787, client on :5173 with an /api proxy):

   ```bash
   npm run dev
   ```

   Open http://localhost:5173

4. Or build and run the production bundle (one server serves everything):

   ```bash
   npm run build
   npm start
   ```

   Open http://localhost:8787

## API

| Route | What |
| --- | --- |
| `GET /api/health` | `{ ok: true }` liveness check |
| `GET /api/provider-status` | Which providers are configured (booleans only, never keys) |
| `POST /api/identify` | Multipart audio clip (`audio` field), identified via AudD |
| `GET /api/search?q=` | Songsterr search (iTunes fallback if Songsterr is unreachable) |
| `GET /api/song?title=&artist=&songId=` | Songsterr chart, lyrics, tuning, BPM, saved state |
| `GET /api/saved` | List saved songs |
| `POST /api/saved` | Save a song |
| `GET /api/saved/:id` | One saved song |
| `PATCH /api/saved/:id` | Update tuning, BPM or chord sheet |
| `DELETE /api/saved/:id` | Delete a saved song |

## Layout

- `client/` React + Vite front end (`src/App.tsx`, `src/api.ts`,
  `src/chords.ts` for chord voicings, extraction and transposition).
- `server/src/` Express API in TypeScript: `index.ts` (routes),
  `songsterr.ts` (Songsterr charts, timed events, tempo with Deezer
  fallback), `providers.ts` (AudD, LRCLIB, lyrics.ovh, Musixmatch, iTunes
  artwork), `db.ts` (SQLite via `node:sqlite`, database file in
  `data/app.db`).
- Data from the original Space was not migrated, only the functionality.
