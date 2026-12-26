# Build Report: Guitar Tab Finder, standalone recreation

Date: Dec 26, 2026. Built on Igor's order from the main chat: recreate the
Guitar Tab Finder (today a full-stack Muse Space whose source cannot be
extracted) as a standalone project so Solaris gets full code access through
GitHub. No data was migrated, only functionality. No deploy, no push: the repo
is local, committed, and ready for the parent agent to push.

## What was built

`~/workspace/guitar-tab-finder-repo/`, git repo on branch `main`, initial
commit `fb8b820`.

- Full-stack TypeScript: React + Vite client, Express server, SQLite through
  the built-in `node:sqlite` (no native dependencies, no ORM runtime).
- Home screen with the two entries from the original: LISTEN (big red mic
  button, 8 second clip via MediaRecorder, AudD identification) and Search
  tabs (song or artist).
- Song page: tuning selector (Standard, Drop D, DADGAD, and 8 more), tempo in
  BPM shown and adjustable per saved song, full lyrics for free (lyrics.ovh,
  no key; Musixmatch when a key is configured), chord sheet with chords above
  the lyric lines.
- Basic view = the chord sheet; Advanced view = sheet plus chord fingering
  diagrams (built-in voicing library, SVG). Semitone transpose with apply.
- Saved songs: save, list, open, delete, persisted in `data/app.db`.
- Provider keys only via `.env` (`.env.example` committed, no real secret
  anywhere; verified by grep). `GET /api/provider-status` exposes booleans
  only. Real-time lyric/chord sync is out, per the original spec.

## One deliberate deviation, with the reason

Auto-fetching finished tabs from Songsterr or Ultimate Guitar is NOT
implemented, because both license their catalogues and prohibit automated
access. This was verified live during the build: Songsterr's API answered
with an explicit access-policy refusal naming automated tools. So the tab
layer works the way the original app's provider pattern already allowed:
every song carries its own chord sheet (build one from the lyrics in one
click, optionally seeded with a progression, edit it in the built-in editor,
transpose it), stored in SQLite with the song. Search, lyrics, artwork and
identification are all real, live providers.

## Proof (all run Dec 26, 2026, this machine)

- `npm install`: 205 packages, clean.
- `npm run build`: Vite production build succeeded (156.7 kB JS) and the
  server TypeScript compiled clean.
- `npm run typecheck`: server and client, both clean.
- Server started from the production bundle (`node dist-server/index.js`) and
  probed:
  - `GET /api/health` returned `{ ok: true, app: "guitar-tab-finder", version: "1.0.0" }`.
  - `GET /api/provider-status` returned AudD not configured, lyrics provider
    lyrics.ovh, search provider itunes. No keys leaked.
  - `GET /api/search?q=Everlong Foo Fighters` returned real iTunes results
    with artwork and preview URLs.
  - `GET /api/song?title=Everlong&artist=Foo Fighters` returned the real full
    lyrics from lyrics.ovh.
  - Saved songs full cycle: POST created (Drop D, 158 BPM), GET list, PATCH
    updated BPM to 160 and persisted a chord sheet (verified by GET), DELETE
    removed it, list empty after.
  - `POST /api/identify` without a token returned the clear error "AudD is
    not configured. Set AUDD_API_TOKEN in .env to use LISTEN." (HTTP 422),
    not a crash.
  - `GET /` served the built client HTML.
- The smoke-test database was deleted afterwards; the repo ships clean.
- Secret scan over committed files: no key values found.

## Known limits

- LISTEN identification itself was not exercised end to end (no AudD token
  available here); the route, upload handling and error path are proven, the
  AudD call follows their public API.
- Deezer and MusicBrainz were rejected as search providers during research
  (Deezer's API edge refused this network; MusicBrainz answered busy), so
  search uses the iTunes Search API, which answered live.
- Chord voicings cover about 30 common chords; chords outside the library
  render name-only in Advanced view.
