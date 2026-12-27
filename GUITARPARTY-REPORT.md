# GuitarParty integration report

Date: 2026-12-26 (America/New_York). Order: Igor, via the main chat
("Pluga o GuitarParty no app"). Factual base: CHART-SOURCES-REPORT.md.
No push (the push is the parent agent's step).

## What was integrated

New provider module `server/src/guitarparty.ts`, against the key-free
GuitarParty API v3 (`https://www.guitarparty.com/api/v3/core/`):

- **Chart** (`getGuitarPartyChart`): `GET /songs/{id}/?format=json`. The
  detail's `song` field is plain text with inline `[Chord]` markers and
  feeds the existing `parseChordPro`, so the sheet renders in the app's
  usual chords-above-lyrics model. When `song` is empty, the
  `body_chordified` HTML is converted to the same marker text
  (`chordifiedToText`). Key comes from the API's `key` field, capo from
  `capo` (0 = none), and the chord diagrams come from the API's `chords`
  array: name, `fingering`, `fret` and GuitarParty's own `svg_code`
  (script tags and inline event handlers stripped server-side), ordered
  by first appearance in the sheet.
- **Search index** (`searchGuitarParty`, `resolveGuitarPartyId`): the
  API's `?search=` is ignored by GuitarParty, so the server builds a
  local index of the whole catalogue: 177 list pages of 100 (page size is
  capped server-side), keeping only id, title, slug and author credits
  per song (17,693 songs at build time). Stored at
  `data/guitarparty-index.json` (env override `GP_INDEX_PATH`), loaded
  into memory on first use.
  - **Refresh strategy**: if the stored index is older than 7 days, the
    next search serves the stored index and rebuilds in the background;
    searches never block on a rebuild. Only the very first search on a
    fresh install waits for the build (measured ~1m49s from this VM).
  - Display artist per song = the "cover" (performer) credit when
    present, else "melody", else "lyrics"; matching uses every credited
    author name, so "Linger / The Cranberries" resolves even though the
    display credit is Dolores O'Riordan.
  - Ranking: exact title, title prefix, title substring, then all query
    terms across title + authors; capped at 25 results.
- **Source order** (`/api/song`): GuitarParty is now the primary chart
  source. Songsterr is still resolved and fetched afterwards, but only
  to enrich (timed chord events, intro tab) when it answers, or as the
  fallback chart when GuitarParty has none; a Songsterr block never
  delays or blocks the GuitarParty chart. The editable sheet remains the
  last resort. The response carries `chordSource: "guitarparty"`,
  `guitarPartyId` and `chordDiagrams`, and the song screen shows
  "Chord chart: GuitarParty" as provenance.
- **Search** (`/api/search`): GuitarParty results first
  (`searchSource: "guitarparty"`, artwork enriched from iTunes as
  before); when GuitarParty has no match, the previous Songsterr search
  and then the iTunes fallback run unchanged.
- **Client**: search results and the saved list pass the GuitarParty id
  through to the song screen; the Advanced tab renders GuitarParty's own
  SVG chord diagrams (with fingering and starting fret) for the
  untransposed sheet, falling back to the built-in diagram library when
  transposed or when no GuitarParty diagrams exist. Saved songs persist
  `guitarparty_id` (new column, same migration pattern as
  `songsterr_id`).
- Unchanged, per the order: LRCLIB lyrics, Deezer BPM, saved songs,
  drums, editor. Provider status now reads chords = "guitarparty
  (primary), songsterr (timed events + intro tab)".

## Live proofs (this network, no fixtures)

Built server (`npm run build`, typecheck clean, existing
`scripts/run-proofs.ts` 12/12 still passing), fresh temp DB and index:

- `GET /api/search?q=Linger` → `searchSource: "guitarparty"`, Linger
  first (id 1619).
- `GET /api/song?title=Linger&artist=The Cranberries&gpId=1619` →
  `chordSource: "guitarparty"`, key D, sheet with chord lines above the
  lyrics ("D / If you...", "A / Don't let it burn..."), 4 diagrams with
  SVG and fingerings (D xxo232, A xo222o, C x32o1o, G 32ooo3), BPM 190
  via Deezer, lyrics via LRCLIB.
- Counterproof, another artist: `GET /api/search?q=Wonderwall Oasis` →
  Wonderwall (id 390); opening it → `chordSource: "guitarparty"`, key
  Em, capo 2, 6 diagrams (Em7, G, Dsus4, A7sus4, Cadd9, G/F#).
- Resolution without an id: `GET /api/song?title=Linger&artist=The
  Cranberries` (no gpId) → resolved to GuitarParty id 1619 via the
  index's author matching, chart delivered.

## Running copies updated

- **Hetzner** (`/opt/guitar-app`): game checked 200 before and after;
  update tarball extracted over the install (the server's own
  `data/app.db` preserved), the prebuilt index seeded into
  `data/guitarparty-index.json`, only the `guitar-app` systemd service
  restarted. From outside: `https://repslayer.app:9443/api/search?q=Linger`
  → `searchSource: "guitarparty"`; the Linger song URL returns the
  GuitarParty chart with diagrams; `https://repslayer.app` still 200.
  Nothing of the game was touched.
- **Igor's PC** (`C:\guitar-app`): update zip expanded over the install
  (`data/app.db` preserved, index seeded), the GuitarApp scheduled task
  restarted. Proven from the PC itself on port 8901: health ok,
  `searchSource: "guitarparty"`, Linger opens with
  `chordSource: "guitarparty"`, key D, BPM 190 (Deezer) and the four SVG
  diagrams. Upload temp files were removed from the PC afterwards.

## Honest limits

- GuitarParty has no BPM, no timed chord events and no intro tab; those
  still come only from Songsterr, which remains blocked from every
  network tested, so in practice the timed-events and intro-tab sections
  stay hidden until Songsterr answers somewhere.
- The catalogue is ~17.7k songs, smaller than Songsterr's; a song
  outside it falls back to the Songsterr attempt and then the editable
  sheet, exactly as before.
- The first search on a fresh install pays the one-time index build
  (~2 minutes); both running copies were seeded with the prebuilt index
  so they answer immediately.
