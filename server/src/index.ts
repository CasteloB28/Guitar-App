import "dotenv/config";
import express from "express";
import multer from "multer";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deleteSavedSong,
  findSavedSong,
  getPracticeSettings,
  getSavedSong,
  insertSavedSong,
  listSavedSongs,
  updateSavedSong,
  upsertPracticeSettings,
} from "./db.js";
import {
  getLyrics,
  identifyWithAudd,
  loadConfig,
  providerStatus,
  searchItunes,
} from "./providers.js";
import {
  SongsterrBlockedError,
  getChordChart,
  getSongTempo,
  resolveSongsterrId,
  searchSongsterr,
  type ChordChart,
} from "./songsterr.js";

const cfg = loadConfig();
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

app.use(express.json({ limit: "1mb" }));

// ------------------------------------------------------------ health/status -

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "guitar-tab-finder", version: "1.0.0" });
});

app.get("/api/provider-status", (_req, res) => {
  res.json(providerStatus(cfg));
});

// ---------------------------------------------------------------- identify --

app.post("/api/identify", upload.single("audio"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No audio clip received." });
    return;
  }
  const { song, error } = await identifyWithAudd(cfg, req.file.buffer, req.file.originalname);
  if (!song) {
    res.status(422).json({ error: error ?? "Song not recognized." });
    return;
  }
  // Enrich with artwork from the free search provider when possible.
  let artworkUrl: string | null = null;
  try {
    const hits = await searchItunes(`${song.title} ${song.artist}`);
    artworkUrl = hits[0]?.artworkUrl ?? null;
  } catch {
    artworkUrl = null;
  }
  const saved = findSavedSong(song.title, song.artist);
  res.json({ ...song, artworkUrl, savedId: saved?.id ?? null });
});

// ------------------------------------------------------------------ search --

app.get("/api/search", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  if (!q) {
    res.status(400).json({ error: "Query parameter q is required." });
    return;
  }
  // Primary source: Songsterr chord-chart versions, one per title + artist.
  try {
    const hits = await searchSongsterr(q);
    const results = await Promise.all(
      hits.map(async (h) => {
        let artworkUrl: string | null = null;
        try {
          const it = await searchItunes(`${h.title} ${h.artist}`);
          artworkUrl = it[0]?.artworkUrl ?? null;
        } catch {
          artworkUrl = null;
        }
        return {
          title: h.title,
          artist: h.artist,
          album: null,
          artworkUrl,
          previewUrl: null,
          source: "songsterr",
          songsterrId: h.songId,
        };
      })
    );
    res.json({ results, searchSource: "songsterr" });
    return;
  } catch (e) {
    // Songsterr blocked or unreachable from this network: keep the app useful
    // with the iTunes catalogue, and say so in the response.
    try {
      const results = await searchItunes(q);
      res.json({
        results: results.map((r) => ({ ...r, songsterrId: null })),
        searchSource: "itunes",
        searchNote:
          e instanceof SongsterrBlockedError
            ? "Songsterr declined automated access from this network; showing iTunes results."
            : "Songsterr search was unreachable; showing iTunes results.",
      });
      return;
    } catch {
      res.status(502).json({ error: e instanceof Error ? e.message : "Search failed." });
    }
  }
});

// ------------------------------------------------------------ song details ---

app.get("/api/song", async (req, res) => {
  const title = String(req.query.title ?? "").trim();
  const artist = String(req.query.artist ?? "").trim();
  if (!title || !artist) {
    res.status(400).json({ error: "title and artist are required." });
    return;
  }
  const saved = findSavedSong(title, artist);
  const lyricsPromise = getLyrics(cfg, artist, title);

  // A saved song is the player's own copy: it wins, exactly as before.
  if (saved) {
    const lyrics = await lyricsPromise;
    res.json({
      title,
      artist,
      album: saved.album,
      artworkUrl: saved.artwork_url,
      tuning: saved.tuning,
      bpm: saved.bpm,
      bpmSource: null,
      chordSheet: saved.chord_sheet,
      chordSource: saved.chord_sheet ? (saved.source ?? "manual") : null,
      capo: null,
      musicalKey: null,
      sections: [],
      timedEvents: [],
      introTab: null,
      songsterrId: saved.songsterr_id,
      savedId: saved.id,
      lyrics: lyrics.lyrics,
      lyricsProvider: lyrics.provider,
      lyricsError: lyrics.lyrics ? undefined : lyrics.error,
    });
    return;
  }

  // Primary path: the real Songsterr chord chart for this song.
  let songsterrId: number | null = null;
  const rawId = Number(req.query.songId);
  if (Number.isFinite(rawId) && rawId > 0) songsterrId = rawId;
  let chart: ChordChart | null = null;
  let chordError: string | undefined;
  if (songsterrId === null) {
    try {
      songsterrId = await resolveSongsterrId(title, artist);
    } catch (e) {
      chordError =
        e instanceof SongsterrBlockedError
          ? "Songsterr declined automated access from this network, so no chord chart could be fetched. The editable sheet below is the fallback."
          : "Songsterr was unreachable, so no chord chart could be fetched. The editable sheet below is the fallback.";
    }
  }
  if (songsterrId !== null) {
    try {
      const result = await getChordChart(songsterrId);
      if (result.status === "ok") chart = result.chart;
    } catch (e) {
      chordError =
        e instanceof SongsterrBlockedError
          ? "Songsterr declined automated access from this network, so no chord chart could be fetched. The editable sheet below is the fallback."
          : e instanceof Error
            ? e.message
            : "Songsterr chart fetch failed.";
    }
  }

  const tempo = await getSongTempo(songsterrId, title, artist);
  const lyrics = await lyricsPromise;
  let artworkUrl: string | null = null;
  try {
    const it = await searchItunes(`${title} ${artist}`);
    artworkUrl = it[0]?.artworkUrl ?? null;
  } catch {
    artworkUrl = null;
  }

  res.json({
    title,
    artist,
    album: null,
    artworkUrl,
    tuning: chart?.tuning ?? "Standard",
    bpm: tempo.bpm,
    bpmSource: tempo.source,
    chordSheet: chart?.sheet ?? null,
    chordSource: chart ? "songsterr" : null,
    chordError: chart ? undefined : chordError,
    capo: chart?.capo ?? null,
    musicalKey: chart?.musicalKey ?? null,
    sections: chart?.sections.map((s) => s.name) ?? [],
    timedEvents: chart?.timedEvents ?? [],
    introTab: chart?.introTab ?? null,
    songsterrId,
    savedId: null,
    lyrics: lyrics.lyrics,
    lyricsProvider: lyrics.provider,
    lyricsError: lyrics.lyrics ? undefined : lyrics.error,
  });
});

// ------------------------------------------------------------- saved songs ---

app.get("/api/saved", (_req, res) => {
  res.json({ songs: listSavedSongs() });
});

app.post("/api/saved", (req, res) => {
  const { title, artist, album, artworkUrl, tuning, bpm, chordSheet, source, songsterrId } =
    req.body ?? {};
  if (!title || !artist) {
    res.status(400).json({ error: "title and artist are required." });
    return;
  }
  const existing = findSavedSong(String(title), String(artist));
  if (existing) {
    res.json({ song: existing, alreadySaved: true });
    return;
  }
  const song = insertSavedSong({
    title: String(title),
    artist: String(artist),
    album: album ?? null,
    artwork_url: artworkUrl ?? null,
    tuning: typeof tuning === "string" && tuning ? tuning : "Standard",
    bpm: typeof bpm === "number" ? bpm : null,
    chord_sheet: chordSheet ?? null,
    source: source ?? null,
    songsterr_id: typeof songsterrId === "number" ? songsterrId : null,
  });
  res.status(201).json({ song });
});

app.get("/api/saved/:id", (req, res) => {
  const song = getSavedSong(Number(req.params.id));
  if (!song) {
    res.status(404).json({ error: "Saved song not found." });
    return;
  }
  res.json({ song });
});

app.patch("/api/saved/:id", (req, res) => {
  const { tuning, bpm, chordSheet } = req.body ?? {};
  const song = updateSavedSong(Number(req.params.id), {
    tuning: typeof tuning === "string" ? tuning : undefined,
    bpm: bpm === null || typeof bpm === "number" ? bpm : undefined,
    chord_sheet: chordSheet === null || typeof chordSheet === "string" ? chordSheet : undefined,
  });
  if (!song) {
    res.status(404).json({ error: "Saved song not found." });
    return;
  }
  res.json({ song });
});

app.delete("/api/saved/:id", (req, res) => {
  const ok = deleteSavedSong(Number(req.params.id));
  if (!ok) {
    res.status(404).json({ error: "Saved song not found." });
    return;
  }
  res.json({ ok: true });
});

// -------------------------------------------- per-song practice settings ---

const MIXER_INSTRUMENTS = ["kick", "snare", "hat", "cajon"];

app.get("/api/saved/:id/practice", (req, res) => {
  const song = getSavedSong(Number(req.params.id));
  if (!song) {
    res.status(404).json({ error: "Saved song not found." });
    return;
  }
  res.json({ settings: getPracticeSettings(song.id) });
});

app.put("/api/saved/:id/practice", (req, res) => {
  const song = getSavedSong(Number(req.params.id));
  if (!song) {
    res.status(404).json({ error: "Saved song not found." });
    return;
  }
  const body = req.body ?? {};
  const groove =
    typeof body.groove === "string" && body.groove.trim()
      ? body.groove.trim().slice(0, 40)
      : "simple";
  const bpm =
    typeof body.bpm === "number" && body.bpm >= 20 && body.bpm <= 300
      ? Math.round(body.bpm)
      : null;
  const mixer: Record<string, number> = {};
  if (body.mixer && typeof body.mixer === "object") {
    for (const key of MIXER_INSTRUMENTS) {
      const v = Number((body.mixer as Record<string, unknown>)[key]);
      if (Number.isFinite(v)) mixer[key] = Math.min(1, Math.max(0, v));
    }
  }
  const settings = upsertPracticeSettings(song.id, { groove, bpm, mixer });
  res.json({ settings });
});

// ------------------------------------------------------------ static client -

const here = dirname(fileURLToPath(import.meta.url));
const clientDist = join(here, "..", "client", "dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => res.sendFile(join(clientDist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`Guitar Tab Finder server listening on http://localhost:${port}`);
});
