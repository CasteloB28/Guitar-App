# Solaris feature port report

Date: 2026-12-26 (America/New_York). Scope: port the feature set from
Solaris's version of Guitar Tab Finder (per her official summary; her
preview is behind a ChatGPT login and could not be opened) into this
repo's app, on top of the existing Songsterr integration, LRCLIB lyrics,
Deezer tempo and saved songs. No push, no deploy, no server changes.

Her Deezer metadata tempo lookup already existed here and was NOT
duplicated.

## What was ported

1. **Mobile practice UI.** Bottom navigation bar (Buscar / Salvas /
   Editor) with safe-area padding, search panel first on the home
   screen, compact practice screen per song. Chord sheet and intro tab
   render in horizontally scrollable monospace blocks sized for a phone.
2. **Search state survives back navigation.** The query, results and
   the fallback note now live in the top-level App state instead of the
   search component, so opening a song and coming back restores the
   search exactly as it was (previously the component unmounted and the
   results were lost).
3. **Intro tab.** `server/src/songsterr.ts` gained `extractIntroTab`:
   it renders the first measures (up to 4, up to 48 beats) of the
   Songsterr tab track as a plain-text tablature, one staff block per
   measure, string order and labels taken from the track's tuning array
   (MIDI numbers converted to note names) when present. The track fetch
   is now shared between timed chord events and the intro tab. When the
   track carries no note data the endpoint returns `introTab: null` and
   the UI hides the section entirely: no fake placeholder.
4. **Full drum machine** (`client/src/drums.ts`,
   `client/src/components/DrumPanel.tsx`). Grooves: Simple, Acoustic,
   Rock, Pop and Cajón, as 16-step velocity patterns. All sounds are
   synthesized with WebAudio (oscillator pitch-drop kick, filtered-noise
   snare and hat, cajón with a velocity split: strong hits = bass tone,
   soft hits = slap). No samples, nothing downloaded. Tempo defaults to
   the song's BPM (tab or Deezer) and is adjustable by slider, +/- and
   numeric input (40-208). Mixer sliders per instrument the groove uses
   (kick, snare, hat, cajón). Playback is a continuous loop driven by a
   lookahead scheduler. Note-trigger start arms the microphone and
   starts the loop on the first clear onset (energy-rise detector with
   an adaptive threshold); denial or absence of a mic shows an honest
   message and leaves the Play button as the fallback.
5. **Per-song practice settings.** New `practice_settings` table in
   SQLite (groove, adjusted BPM, mixer JSON) with
   `GET/PUT /api/saved/:id/practice`. The practice screen loads them
   when a saved song opens and debounce-saves every change; settings
   dialed in before saving a song are written at save time. Mixer keys
   are sanitized server-side to the four known instruments, gains
   clamped to 0..1, BPM to 20..300 or null. Deleting a song deletes its
   settings.
6. **WAV loop render.** "Render loop as WAV" renders 4 bars of the
   current groove/tempo/mixer through OfflineAudioContext (the same
   scheduling and voice code as live playback), encodes 16-bit PCM WAV,
   and offers it in an `<audio controls loop>` element plus a download
   link, so the loop keeps playing with the screen locked as far as the
   browser allows background audio.
7. **Chord estimator editor** (`client/src/estimator.ts`,
   `client/src/components/Editor.tsx`). Separate Editor screen: record
   from the microphone (up to 30s) or load an audio file; everything is
   decoded and analyzed locally, nothing is uploaded. The estimator
   computes a chromagram (4096-point FFT, Hann window, 55-1600 Hz) and
   matches ~0.5s segments against the 24 major/minor triad templates by
   cosine similarity, merging consecutive winners into a timed sequence
   with a confidence figure. The UI states plainly that it hears major
   and minor triads only and that the result is a draft.

Everything pre-existing still works and is untouched in behavior:
Songsterr search with iTunes fallback, chord chart with the editable
sheet fallback, LRCLIB lyrics, saved songs, Songsterr/Deezer tempo.

## Proofs (all run in this session)

- `npx tsx scripts/run-proofs.ts`: **12/12 passed.**
  - Estimator on synthetic sine chords at 22050 Hz: C major -> "C",
    A minor -> "Am", and a C-then-G concatenation -> C first, G last,
    with the change at ~1.4s of a 1.6s+1.6s file. The estimator hears
    the root chord correctly on clean synthetic audio.
  - Intro tab: a hand-built fixture track renders byte-for-byte the
    hand-verified tablature (2 measures, 6 beats, tuning labels from
    MIDI). Tracks with no notes and empty tracks return null.
  - WAV: the encoder emits exactly 44 + frames x channels x 2 bytes
    (1,411,244 bytes for the 8s stereo fixture) and the header parses
    back to exactly 8.0s at 44100 Hz.
  - Grooves: step duration math (0.125s at 120 BPM), every pattern has
    16 steps per instrument, the cajón groove uses only the cajón voice.
- `npm run typecheck`: clean (server + client). `npm run build`: clean
  (Vite bundle + server tsc).
- Built server, temp database: health OK; created two songs; practice
  defaults returned for an untouched song; PUT
  `{groove: "cajon", bpm: 132, mixer: {cajon: 0.5, hat: 0.25, bogus: 9}}`
  round-tripped through GET with the bogus key stripped; the second
  song kept its own defaults (no leakage); unknown song id returns 404;
  after a full server restart against the same database file, the
  settings came back exactly as last written. Persistence is real
  SQLite, not session state.

## What could NOT be proven here

- **Live Songsterr intro tab.** Songsterr answers HTTP 403
  (ERR_ACCESS_POLICY) from this network, as documented in
  INTEGRATION-REPORT.md, so no real track JSON was available. The intro
  renderer consumes exactly the track shape the existing timed-events
  code already reads defensively, and it is proven against a fixture in
  that shape; the string-orientation follows the track's tuning array
  order. On a network where Songsterr answers, the same code path
  serves real intro tabs; that last hop is unproven from here.
- **Browser-only audio paths.** OfflineAudioContext rendering, the
  live scheduler, the onset trigger and background playback with a
  locked screen need a real browser and microphone; there is no
  browser in this environment. The shared pieces are proven offline
  (pattern data, timing math, WAV encoding, onset logic is a thin
  wrapper over standard getUserMedia/Analyser APIs), and the render
  path reuses the live playback code rather than a second
  implementation, but the in-browser behavior itself was not executed.
- **Estimator accuracy on real playing** is inherently limited
  (major/minor triads, clean input); it is proven on synthetic chords
  only, and the UI says so.
