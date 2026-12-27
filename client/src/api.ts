export interface ProviderStatus {
  audd: { configured: boolean; purpose: string };
  musixmatch: { configured: boolean; purpose: string };
  lyrics: { provider: string; requiresKey: boolean };
  search: { provider: string; requiresKey: boolean };
  chords?: { provider: string; requiresKey: boolean };
  tempo?: { provider: string; requiresKey: boolean };
}

export interface SearchResult {
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  source: string;
  songsterrId?: number | null;
  guitarPartyId?: number | null;
}

export interface GpChordDiagram {
  name: string;
  fingering: string;
  fret: number;
  svg: string | null;
}

export interface TimedChordEvent {
  time: number;
  chord: string;
}

export interface IntroTab {
  text: string;
  measures: number;
  beats: number;
}

export interface PracticeSettings {
  groove: string;
  bpm: number | null;
  mixer: Record<string, number>;
}

export interface SongDetails {
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  tuning: string;
  bpm: number | null;
  bpmSource?: "songsterr" | "deezer" | null;
  chordSheet: string | null;
  chordSource?: string | null;
  chordError?: string;
  capo?: number | null;
  musicalKey?: string | null;
  sections?: string[];
  timedEvents?: TimedChordEvent[];
  introTab?: IntroTab | null;
  chordDiagrams?: GpChordDiagram[];
  songsterrId?: number | null;
  guitarPartyId?: number | null;
  savedId: number | null;
  lyrics: string | null;
  lyricsProvider: string;
  lyricsError?: string;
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
  guitarparty_id: number | null;
  created_at: string;
  updated_at: string;
}

async function jsonOrThrow(res: Response): Promise<any> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed with HTTP ${res.status}`);
  return data;
}

export const api = {
  health: () => fetch("/api/health").then(jsonOrThrow),
  providerStatus: (): Promise<ProviderStatus> =>
    fetch("/api/provider-status").then(jsonOrThrow),
  search: (
    q: string
  ): Promise<{ results: SearchResult[]; searchSource?: string; searchNote?: string }> =>
    fetch("/api/search?q=" + encodeURIComponent(q)).then(jsonOrThrow),
  song: (
    title: string,
    artist: string,
    songId?: number | null,
    gpId?: number | null
  ): Promise<SongDetails> =>
    fetch(
      "/api/song?title=" +
        encodeURIComponent(title) +
        "&artist=" +
        encodeURIComponent(artist) +
        (songId ? "&songId=" + songId : "") +
        (gpId ? "&gpId=" + gpId : "")
    ).then(jsonOrThrow),
  identify: async (blob: Blob): Promise<any> => {
    const form = new FormData();
    form.append("audio", blob, "clip.webm");
    const res = await fetch("/api/identify", { method: "POST", body: form });
    return jsonOrThrow(res);
  },
  listSaved: (): Promise<{ songs: SavedSong[] }> => fetch("/api/saved").then(jsonOrThrow),
  save: (body: Record<string, unknown>): Promise<{ song: SavedSong; alreadySaved?: boolean }> =>
    fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(jsonOrThrow),
  patchSaved: (id: number, body: Record<string, unknown>): Promise<{ song: SavedSong }> =>
    fetch("/api/saved/" + id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(jsonOrThrow),
  deleteSaved: (id: number): Promise<{ ok: boolean }> =>
    fetch("/api/saved/" + id, { method: "DELETE" }).then(jsonOrThrow),
  getPractice: (id: number): Promise<{ settings: PracticeSettings }> =>
    fetch("/api/saved/" + id + "/practice").then(jsonOrThrow),
  putPractice: (id: number, settings: PracticeSettings): Promise<{ settings: PracticeSettings }> =>
    fetch("/api/saved/" + id + "/practice", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }).then(jsonOrThrow),
};
