// External providers. Everything here degrades gracefully: a missing key or a
// failed request returns a clear error object, never a crash, and no secret is
// ever sent to the client (provider status exposes booleans only).

export interface ProviderConfig {
  auddToken: string;
  musixmatchKey: string;
}

export function loadConfig(): ProviderConfig {
  return {
    auddToken: process.env.AUDD_API_TOKEN ?? "",
    musixmatchKey: process.env.MUSIXMATCH_API_KEY ?? "",
  };
}

export function providerStatus(cfg: ProviderConfig) {
  return {
    audd: { configured: cfg.auddToken.length > 0, purpose: "LISTEN song identification" },
    musixmatch: {
      configured: cfg.musixmatchKey.length > 0,
      purpose: "lyrics fallback (optional, LRCLIB is the free default)",
    },
    lyrics: { provider: "lrclib", requiresKey: false },
    search: { provider: "guitarparty, songsterr, itunes", requiresKey: false },
    chords: {
      provider: "guitarparty (primary), songsterr (timed events + intro tab)",
      requiresKey: false,
    },
    tempo: { provider: "songsterr, deezer fallback", requiresKey: false },
  };
}

// ---------------------------------------------------------------- AudD ------

export interface IdentifiedSong {
  title: string;
  artist: string;
  album: string | null;
  releaseDate: string | null;
}

export async function identifyWithAudd(
  cfg: ProviderConfig,
  audio: Buffer,
  filename: string
): Promise<{ song: IdentifiedSong | null; error?: string }> {
  if (!cfg.auddToken) {
    return { song: null, error: "AudD is not configured. Set AUDD_API_TOKEN in .env to use LISTEN." };
  }
  const form = new FormData();
  form.append("api_token", cfg.auddToken);
  form.append("return", "apple_music");
  form.append("file", new Blob([new Uint8Array(audio)]), filename || "clip.webm");
  let res: Response;
  try {
    res = await fetch("https://api.audd.io/", { method: "POST", body: form });
  } catch {
    return { song: null, error: "Could not reach AudD. Check the network connection." };
  }
  const data: any = await res.json().catch(() => null);
  if (!data || data.status !== "success") {
    return { song: null, error: data?.error?.error_message ?? "AudD returned an error." };
  }
  if (!data.result) {
    return { song: null, error: "No song recognized in that clip. Try again closer to the music." };
  }
  return {
    song: {
      title: data.result.title ?? "Unknown title",
      artist: data.result.artist ?? "Unknown artist",
      album: data.result.album ?? null,
      releaseDate: data.result.release_date ?? null,
    },
  };
}

// ------------------------------------------------------------- iTunes search -

export interface SearchResult {
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  source: "itunes";
}

export async function searchItunes(query: string): Promise<SearchResult[]> {
  const url =
    "https://itunes.apple.com/search?media=music&entity=song&limit=25&term=" +
    encodeURIComponent(query);
  const res = await fetch(url, { headers: { "User-Agent": "GuitarTabFinder/1.0" } });
  if (!res.ok) throw new Error(`iTunes search failed with HTTP ${res.status}`);
  const data: any = await res.json();
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const r of data.results ?? []) {
    const key = `${r.trackName}|${r.artistName}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: r.trackName,
      artist: r.artistName,
      album: r.collectionName ?? null,
      artworkUrl: r.artworkUrl100 ? r.artworkUrl100.replace("100x100", "600x600") : null,
      previewUrl: r.previewUrl ?? null,
      source: "itunes",
    });
  }
  return out;
}

// ----------------------------------------------------------------- lyrics ---

export interface LyricsResult {
  lyrics: string | null;
  provider: "lrclib" | "lyrics.ovh" | "musixmatch";
  error?: string;
}

export async function getLyrics(
  cfg: ProviderConfig,
  artist: string,
  title: string
): Promise<LyricsResult> {
  // LRCLIB first (free, no key), per the original Space's behavior.
  const lrc = await getLyricsLrclib(artist, title);
  if (lrc.lyrics) return lrc;
  if (cfg.musixmatchKey) {
    const mm = await getLyricsMusixmatch(cfg.musixmatchKey, artist, title);
    if (mm.lyrics) return mm;
  }
  const free = await getLyricsOvh(artist, title);
  return free.lyrics ? free : lrc;
}

async function getLyricsLrclib(artist: string, title: string): Promise<LyricsResult> {
  const url =
    "https://lrclib.net/api/get?artist_name=" +
    encodeURIComponent(artist) +
    "&track_name=" +
    encodeURIComponent(title);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "GuitarTabFinder/1.0 (standalone recreation)" },
    });
    if (!res.ok) {
      return {
        lyrics: null,
        provider: "lrclib",
        error: `LRCLIB answered HTTP ${res.status}.`,
      };
    }
    const data: any = await res.json();
    const lyrics = typeof data?.plainLyrics === "string" ? data.plainLyrics.trim() : "";
    return lyrics
      ? { lyrics, provider: "lrclib" }
      : { lyrics: null, provider: "lrclib", error: "Lyrics not found on LRCLIB." };
  } catch {
    return { lyrics: null, provider: "lrclib", error: "Could not reach LRCLIB." };
  }
}

async function getLyricsOvh(artist: string, title: string): Promise<LyricsResult> {
  const url =
    "https://api.lyrics.ovh/v1/" +
    encodeURIComponent(artist) +
    "/" +
    encodeURIComponent(title);
  try {
    const res = await fetch(url);
    if (!res.ok) return { lyrics: null, provider: "lyrics.ovh", error: "Lyrics not found." };
    const data: any = await res.json();
    const lyrics = typeof data.lyrics === "string" ? data.lyrics.trim() : "";
    return lyrics
      ? { lyrics, provider: "lyrics.ovh" }
      : { lyrics: null, provider: "lyrics.ovh", error: "Lyrics not found." };
  } catch {
    return { lyrics: null, provider: "lyrics.ovh", error: "Could not reach the lyrics provider." };
  }
}

async function getLyricsMusixmatch(
  key: string,
  artist: string,
  title: string
): Promise<LyricsResult> {
  const url =
    "https://api.musixmatch.com/ws/1.1/matcher.lyrics.get?format=json" +
    "&q_track=" +
    encodeURIComponent(title) +
    "&q_artist=" +
    encodeURIComponent(artist) +
    "&apikey=" +
    encodeURIComponent(key);
  try {
    const res = await fetch(url);
    const data: any = await res.json();
    const body = data?.message?.body?.lyrics?.lyrics_body;
    if (!body) return { lyrics: null, provider: "musixmatch", error: "Lyrics not found on Musixmatch." };
    // The free tier appends a tracking/footer block; strip it.
    const cleaned = String(body).split("...")[0].trim();
    return { lyrics: cleaned || null, provider: "musixmatch" };
  } catch {
    return { lyrics: null, provider: "musixmatch", error: "Could not reach Musixmatch." };
  }
}
