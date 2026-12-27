// GuitarParty integration (API v3, key-free), added 2026-12-26 as the
// primary chord-chart source after Songsterr's access policy blocked
// automated chart fetches from every network tested (see
// CHART-SOURCES-REPORT.md). Contract, verified live from this network:
//
//   chart  GET https://www.guitarparty.com/api/v3/core/songs/{id}/?format=json
//            -> { song: plain text with inline [Chord] markers,
//                 body_chordified: the same chart as HTML (fallback),
//                 chords: [{ name, fingering, fret, default, svg_code }],
//                 key, capo, chordstr, authors: [{ author: { name },
//                 authorship_type }] }
//   list   GET .../songs/?format=json&limit=100&offset=N
//            -> { count, next, results: [...] } (page size is capped at 100)
//
// The list endpoint's ?search= parameter is ignored by the API, so search
// runs over a local title index built from the paginated list (see below).
// The chart text feeds the same ChordPro parser the Songsterr path uses, so
// the sheet renders in the app's existing chords-above-lyrics model.
// GuitarParty has no BPM (Deezer covers that), no timed events and no tab;
// Songsterr still enriches those where it answers.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseChordPro, type ChartSection } from "./songsterr.js";

const API = "https://www.guitarparty.com/api/v3/core";
const PAGE_SIZE = 100;
const INDEX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const here = dirname(fileURLToPath(import.meta.url));
// dist-server/ and server/src/ are both one level below the repo root,
// the same convention db.ts uses for the data directory.
const repoRoot = join(here, "..");
const INDEX_PATH =
  process.env.GP_INDEX_PATH ?? join(repoRoot, "data", "guitarparty-index.json");

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ------------------------------------------------------------- the index ---

export interface GpIndexEntry {
  id: number;
  title: string;
  /** Display artist: the "cover" (performer) credit when present. */
  artist: string;
  /** Every credited author name, for matching searches. */
  artists: string[];
  slug: string;
}

interface IndexFile {
  builtAt: string;
  count: number;
  entries: GpIndexEntry[];
}

const AUTHOR_TYPE_PRIORITY: Record<string, number> = { cover: 0, melody: 1, lyrics: 2 };

function entryFromRow(row: any): GpIndexEntry | null {
  const id = Number(row?.id);
  const title = String(row?.title ?? "").trim();
  if (!Number.isFinite(id) || !title) return null;
  const credits: { name: string; type: string }[] = [];
  for (const a of Array.isArray(row?.authors) ? row.authors : []) {
    const name = String(a?.author?.name ?? "").trim();
    if (name) credits.push({ name, type: String(a?.authorship_type ?? "") });
  }
  const artists: string[] = [];
  for (const c of credits) if (!artists.includes(c.name)) artists.push(c.name);
  let artist = artists[0] ?? "";
  let best = Number.POSITIVE_INFINITY;
  for (const c of credits) {
    const p = AUTHOR_TYPE_PRIORITY[c.type] ?? 3;
    if (p < best) {
      best = p;
      artist = c.name;
    }
  }
  return { id, title, artist, artists, slug: String(row?.slug ?? "") };
}

let memoryIndex: IndexFile | null = null;
let building: Promise<IndexFile> | null = null;

function loadIndexFromDisk(): IndexFile | null {
  try {
    if (!existsSync(INDEX_PATH)) return null;
    const parsed = JSON.parse(readFileSync(INDEX_PATH, "utf8")) as IndexFile;
    if (!Array.isArray(parsed.entries) || !parsed.entries.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Download the whole catalogue list (177 pages of 100) and keep only the
 * slim fields the search needs. Runs once, then again in the background
 * whenever the stored index is older than INDEX_MAX_AGE_MS (7 days); a
 * rebuild never blocks a search that can be served by the existing index.
 */
async function buildIndex(): Promise<IndexFile> {
  const firstRes = await fetch(`${API}/songs/?format=json&limit=${PAGE_SIZE}&offset=0`);
  if (!firstRes.ok) throw new Error(`GuitarParty list failed with HTTP ${firstRes.status}`);
  const first: any = await firstRes.json();
  const count = Number(first?.count ?? 0);
  const rows: any[] = [...(first?.results ?? [])];
  const offsets: number[] = [];
  for (let o = PAGE_SIZE; o < count; o += PAGE_SIZE) offsets.push(o);
  const CONCURRENCY = 6;
  for (let i = 0; i < offsets.length; i += CONCURRENCY) {
    const batch = offsets.slice(i, i + CONCURRENCY);
    const pages = await Promise.all(
      batch.map(async (offset) => {
        const res = await fetch(
          `${API}/songs/?format=json&limit=${PAGE_SIZE}&offset=${offset}`
        );
        if (!res.ok) throw new Error(`GuitarParty list failed with HTTP ${res.status}`);
        const data: any = await res.json();
        return (data?.results ?? []) as any[];
      })
    );
    for (const page of pages) rows.push(...page);
  }
  const entries: GpIndexEntry[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const entry = entryFromRow(row);
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      entries.push(entry);
    }
  }
  const index: IndexFile = {
    builtAt: new Date().toISOString(),
    count: entries.length,
    entries,
  };
  try {
    mkdirSync(dirname(INDEX_PATH), { recursive: true });
    const tmp = INDEX_PATH + ".tmp";
    writeFileSync(tmp, JSON.stringify(index));
    renameSync(tmp, INDEX_PATH);
  } catch {
    // A read-only disk still leaves the in-memory index usable.
  }
  return index;
}

function startBuildInBackground(): void {
  if (building) return;
  building = buildIndex()
    .then((idx) => {
      memoryIndex = idx;
      return idx;
    })
    .catch(() => memoryIndex ?? { builtAt: "", count: 0, entries: [] })
    .finally(() => {
      building = null;
    });
}

/** The usable index: memory, else disk, else a (first-time) awaited build. */
export async function ensureIndex(): Promise<IndexFile> {
  if (memoryIndex) return memoryIndex;
  const disk = loadIndexFromDisk();
  if (disk) {
    memoryIndex = disk;
    const age = Date.now() - new Date(disk.builtAt).getTime();
    if (!Number.isFinite(age) || age > INDEX_MAX_AGE_MS) startBuildInBackground();
    return disk;
  }
  if (!building) startBuildInBackground();
  memoryIndex = await building!;
  return memoryIndex;
}

// ---------------------------------------------------------------- search ---

export interface GpSearchResult {
  id: number;
  title: string;
  artist: string;
}

function scoreEntry(entry: GpIndexEntry, nq: string, terms: string[]): number {
  const nt = normalizeText(entry.title);
  const na = normalizeText(entry.artist);
  const nall = normalizeText([entry.title, ...entry.artists].join(" "));
  let score = -1;
  if (nt === nq) score = 100;
  else if (na === nq) score = 55;
  else if (nt.startsWith(nq)) score = 80;
  else if (nt.includes(nq)) score = 60;
  else if (terms.length > 1 && terms.every((t) => nall.includes(t))) {
    score = 40 + (terms.some((t) => nt.includes(t)) ? 5 : 0);
  } else if (terms.length === 1 && nall.includes(terms[0])) {
    score = 30;
  }
  return score;
}

/** Search the local GuitarParty title index by title and/or artist. */
export async function searchGuitarParty(query: string): Promise<GpSearchResult[]> {
  const nq = normalizeText(query);
  if (!nq) return [];
  const index = await ensureIndex();
  const terms = nq.split(" ").filter(Boolean);
  const scored: { entry: GpIndexEntry; score: number }[] = [];
  for (const entry of index.entries) {
    const score = scoreEntry(entry, nq, terms);
    if (score >= 0) scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
  return scored
    .slice(0, 25)
    .map(({ entry }) => ({ id: entry.id, title: entry.title, artist: entry.artist }));
}

/** Resolve a GuitarParty song id from a title + artist pair. */
export async function resolveGuitarPartyId(
  title: string,
  artist: string
): Promise<number | null> {
  const index = await ensureIndex();
  const nt = normalizeText(title);
  const na = normalizeText(artist);
  const byTitle = index.entries.filter((e) => normalizeText(e.title) === nt);
  if (!byTitle.length) return null;
  const byArtist = byTitle.find(
    (e) =>
      normalizeText(e.artist) === na ||
      e.artists.some((a) => normalizeText(a) === na)
  );
  return (byArtist ?? byTitle[0]).id;
}

// ----------------------------------------------------------------- chart ---

export interface GpChordDiagram {
  name: string;
  /** Fingering string from GuitarParty, low-to-high strings, x = muted, o = open. */
  fingering: string;
  /** First fret of the diagram window. */
  fret: number;
  /** GuitarParty's own rendered SVG for this fingering (script-stripped). */
  svg: string | null;
}

export interface GpChart {
  gpId: number;
  capo: number | null;
  musicalKey: string | null;
  sections: ChartSection[];
  chords: string[];
  /** Rendered sheet: chord line directly above each lyric line. */
  sheet: string;
  diagrams: GpChordDiagram[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/gi, "&");
}

/**
 * Convert GuitarParty's chordified HTML into the plain [Chord]-marker text
 * the ChordPro parser eats: one lyric line per chordline div, chord markers
 * kept inline at their lyric position.
 */
export function chordifiedToText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/p>/gi, "\n");
  const text = withBreaks.replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((l) => l.replace(/\s+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/\son\w+='[^']*'/gi, "");
}

function pickDiagrams(detail: any, chordOrder: string[]): GpChordDiagram[] {
  const rows: any[] = Array.isArray(detail?.chords) ? detail.chords : [];
  const byName = new Map<string, GpChordDiagram>();
  for (const row of rows) {
    const name = String(row?.name ?? "").trim();
    if (!name) continue;
    const diagram: GpChordDiagram = {
      name,
      fingering: String(row?.fingering ?? ""),
      fret: Number(row?.fret ?? 1) || 1,
      svg: typeof row?.svg_code === "string" ? sanitizeSvg(row.svg_code) : null,
    };
    const existing = byName.get(name);
    if (!existing || row?.default === true) byName.set(name, diagram);
  }
  const ordered: GpChordDiagram[] = [];
  for (const name of chordOrder) {
    const d = byName.get(name);
    if (d) {
      ordered.push(d);
      byName.delete(name);
    }
  }
  for (const d of byName.values()) ordered.push(d);
  return ordered;
}

/**
 * Fetch and parse the GuitarParty chart for a song id, in the same sheet
 * model as the Songsterr path (parseChordPro), plus GuitarParty's own chord
 * diagrams. Returns "not_found" on HTTP 404.
 */
export async function getGuitarPartyChart(
  gpId: number
): Promise<{ status: "ok"; chart: GpChart } | { status: "not_found" }> {
  const res = await fetch(`${API}/songs/${gpId}/?format=json`);
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) throw new Error(`GuitarParty song failed with HTTP ${res.status}`);
  const detail: any = await res.json();
  const plain = typeof detail?.song === "string" ? detail.song.trim() : "";
  const html = typeof detail?.body_chordified === "string" ? detail.body_chordified : "";
  const text = plain || (html ? chordifiedToText(html) : "");
  if (!text) return { status: "not_found" };
  const parsed = parseChordPro(text);
  const capoRaw = Number(detail?.capo);
  const capo = Number.isFinite(capoRaw) && capoRaw > 0 ? capoRaw : null;
  const musicalKey =
    typeof detail?.key === "string" && detail.key.trim()
      ? detail.key.trim()
      : parsed.musicalKey;
  return {
    status: "ok",
    chart: {
      gpId,
      capo,
      musicalKey,
      sections: parsed.sections,
      chords: parsed.chords,
      sheet: parsed.sheet,
      diagrams: pickDiagrams(detail, parsed.chords),
    },
  };
}
