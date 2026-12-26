export interface ProviderStatus {
  audd: { configured: boolean; purpose: string };
  musixmatch: { configured: boolean; purpose: string };
  lyrics: { provider: string; requiresKey: boolean };
  search: { provider: string; requiresKey: boolean };
}

export interface SearchResult {
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  source: string;
}

export interface SongDetails {
  title: string;
  artist: string;
  album: string | null;
  artworkUrl: string | null;
  tuning: string;
  bpm: number | null;
  chordSheet: string | null;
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
  search: (q: string): Promise<{ results: SearchResult[] }> =>
    fetch("/api/search?q=" + encodeURIComponent(q)).then(jsonOrThrow),
  song: (title: string, artist: string): Promise<SongDetails> =>
    fetch(
      "/api/song?title=" + encodeURIComponent(title) + "&artist=" + encodeURIComponent(artist)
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
};
