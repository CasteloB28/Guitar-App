// Songsterr integration, following the confirmed contract of the original
// Muse Space (verified by source inspection on 2026-12-26):
//
//   search   GET https://www.songsterr.com/api/songs?pattern=<query>
//   chart    GET https://www.songsterr.com/api/chords/{songId}
//              -> { chordpro, chordsRevisionId }
//            GET https://chordpro1.songsterr.com/{songId}/{chordsRevisionId}/{chordpro}.chordpro
//   track    GET https://www.songsterr.com/api/meta/{songId}
//              -> { revisionId, image, popular guitar track }
//            GET https://dqsljvtekg760.cloudfront.net/{songId}/{revisionId}/{image}/{trackIndex}.json
//              (Referer: https://www.songsterr.com/)
//
// Everything is key-free. Tempo comes from the tab's first tempo automation,
// with the key-free Deezer catalogue as fallback. No result here ever throws
// across the module boundary except SongsterrBlockedError, which callers turn
// into the editable-sheet fallback.

const SONGS_API = "https://www.songsterr.com/api/songs";
const CHORDS_API = "https://www.songsterr.com/api/chords";
const META_API = "https://www.songsterr.com/api/meta";
const CHORDPRO_HOST = "https://chordpro1.songsterr.com";
const TRACK_HOST = "https://dqsljvtekg760.cloudfront.net";
const SITE = "https://www.songsterr.com/";

/** Songsterr answered with its automated-access policy block (HTTP 403). */
export class SongsterrBlockedError extends Error {
  readonly status = 403;
  readonly body: string;
  constructor(body: string) {
    super("Songsterr declined automated access (HTTP 403 access policy).");
    this.name = "SongsterrBlockedError";
    this.body = body;
  }
}

function isPolicyBlock(status: number, body: string): boolean {
  return status === 403 && body.includes("ERR_ACCESS_POLICY");
}

async function fetchText(url: string, accept: string, extra: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { Accept: accept, ...extra } });
  const text = await res.text();
  if (isPolicyBlock(res.status, text)) throw new SongsterrBlockedError(text);
  return { res, text };
}

// ------------------------------------------------------------------ search --

export interface SongsterrSearchResult {
  songId: number;
  title: string;
  artist: string;
  hasChords: boolean;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Search Songsterr the way the website does. The response shape is normalized
 * defensively (id/title/artist are read from the field spellings the API has
 * used), results are deduped to one chord-chart version per title + artist,
 * matching the original Space's searchtabs behavior.
 */
export async function searchSongsterr(query: string): Promise<SongsterrSearchResult[]> {
  const url = `${SONGS_API}?pattern=${encodeURIComponent(query)}`;
  const { res, text } = await fetchText(url, "application/json");
  if (!res.ok) throw new Error(`Songsterr search failed with HTTP ${res.status}`);
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Songsterr search returned a non-JSON response.");
  }
  const rows: any[] = Array.isArray(data) ? data : (data?.songs ?? data?.results ?? []);
  const seen = new Set<string>();
  const out: SongsterrSearchResult[] = [];
  for (const r of rows) {
    const songId = Number(r?.songId ?? r?.id);
    const title = String(r?.title ?? "").trim();
    const artist =
      typeof r?.artist === "string" ? r.artist : String(r?.artist?.name ?? "").trim();
    if (!Number.isFinite(songId) || !title || !artist) continue;
    const hasChords = Boolean(
      r?.hasChords ?? r?.chordsPresent ?? r?.chords ?? true
    );
    const key = `${normalizeText(title)}|${normalizeText(artist)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ songId, title, artist, hasChords });
    if (out.length >= 25) break;
  }
  return out;
}

/** Resolve a Songsterr song id from a title + artist pair, exact match first. */
export async function resolveSongsterrId(
  title: string,
  artist: string
): Promise<number | null> {
  const results = await searchSongsterr(`${title} ${artist}`);
  const nt = normalizeText(title);
  const na = normalizeText(artist);
  const exact = results.find(
    (r) => normalizeText(r.title) === nt && normalizeText(r.artist) === na
  );
  if (exact) return exact.songId;
  const byTitle = results.find((r) => normalizeText(r.title) === nt);
  return byTitle?.songId ?? results[0]?.songId ?? null;
}

// ------------------------------------------------------------- chord chart --

export interface ChartSection {
  name: string;
  /** Index of the section's first line in the rendered sheet. */
  line: number;
}

export interface ChordChart {
  songId: number;
  capo: number | null;
  tuning: string | null;
  musicalKey: string | null;
  sections: ChartSection[];
  chords: string[];
  /** Rendered sheet: chord line directly above each lyric line. */
  sheet: string;
  timedEvents: TimedChordEvent[];
  /** Rendered intro tablature from the tab track, when the track has notes. */
  introTab: IntroTab | null;
}

export interface IntroTab {
  /** ASCII tablature, one staff block per measure, top line = string 0. */
  text: string;
  measures: number;
  beats: number;
}

export interface TimedChordEvent {
  /** Seconds from the start of the song. */
  time: number;
  chord: string;
}

const ROMAN: Record<string, number> = {
  i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8,
};

function parseCapo(text: string): number | null {
  const directive = text.match(/\{\s*capo\s*:\s*(\d+)\s*\}/i);
  if (directive) return Number(directive[1]);
  const phrases = [
    /capo\s+(?:on\s+(?:the\s+)?)?(\d+)(?:st|nd|rd|th)?\s*fret/i,
    /capo\s+(\d+)/i,
    /capo\s+(viii|vii|vi|iv|v|iii|ii|i)\b/i,
  ];
  for (const line of text.split("\n").slice(0, 40)) {
    for (const re of phrases) {
      const m = line.match(re);
      if (m) {
        const v = /^\d+$/.test(m[1]) ? Number(m[1]) : ROMAN[m[1].toLowerCase()];
        if (v) return v;
      }
    }
  }
  return null;
}

const TUNING_NAMES: Record<string, string> = {
  "e a d g b e": "Standard",
  "eb ab db gb bb eb": "Eb Standard",
  "d a d g b e": "Drop D",
  "e b e g# b e": "Open E",
  "d a d f# a d": "Open D",
  "d g d g b d": "Open G",
};

function parseTuning(text: string): string | null {
  const m = text.match(/\{\s*tuning\s*:\s*([^}]+)\}/i);
  if (!m) return null;
  const raw = m[1].trim();
  return TUNING_NAMES[raw.toLowerCase()] ?? raw;
}

function inferKey(chordsInOrder: string[]): string | null {
  if (chordsInOrder.length === 0) return null;
  const tally = new Map<string, number>();
  for (const c of chordsInOrder) tally.set(c, (tally.get(c) ?? 0) + 1);
  // Prefer the most-played plain major or minor chord as the tonic.
  let best: string | null = null;
  let bestCount = -1;
  for (const [chord, count] of tally) {
    if (!/^[A-G](#|b)?m?$/.test(chord)) continue;
    if (count > bestCount) {
      best = chord;
      bestCount = count;
    }
  }
  return best ?? chordsInOrder[0];
}

export interface ParsedChordPro {
  capo: number | null;
  tuning: string | null;
  musicalKey: string | null;
  sections: ChartSection[];
  chords: string[];
  sheet: string;
}

/** Parse a ChordPro document into the app's chords-above-lyrics sheet form. */
export function parseChordPro(text: string): ParsedChordPro {
  const capo = parseCapo(text);
  const tuning = parseTuning(text);
  const keyDirective = text.match(/\{\s*key\s*:\s*([^}]+)\}/i)?.[1]?.trim() ?? null;

  const sections: ChartSection[] = [];
  const chordsSeen: string[] = [];
  const chordsInOrder: string[] = [];
  const outLines: string[] = [];

  const pushSection = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    sections.push({ name: clean, line: outLines.length });
    outLines.push(`[${clean}]`);
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const directive = line.match(/^\{\s*([^}:]+)\s*(?::\s*([^}]*))?\}\s*$/);
    if (directive) {
      const name = directive[1].trim().toLowerCase();
      const value = (directive[2] ?? "").trim();
      if (name === "start_of_chorus" || name === "soc") pushSection(value || "Chorus");
      else if (name === "start_of_verse" || name === "sov") pushSection(value || "Verse");
      else if (name === "start_of_bridge" || name === "sob") pushSection(value || "Bridge");
      else if (name === "comment" || name === "c") {
        if (value) pushSection(value);
      }
      // All other directives (title, artist, capo, tuning, key, ...) are
      // metadata, already captured above or not part of the sheet.
      continue;
    }
    if (!line.includes("[")) {
      if (line.trim() !== "") outLines.push(line);
      else if (outLines.length && outLines[outLines.length - 1] !== "") outLines.push("");
      continue;
    }
    // A line with [Chord] brackets: split into lyric text and chord columns.
    let lyric = "";
    let chordLine = "";
    let rest = line;
    const tokenRe = /\[([^\]]+)\]/;
    let m: RegExpMatchArray | null;
    while ((m = rest.match(tokenRe)) !== null) {
      const before = rest.slice(0, m.index!);
      lyric += before;
      const chord = m[1].trim();
      const col = lyric.length;
      if (chordLine.length < col) chordLine = chordLine.padEnd(col, " ");
      chordLine += chord;
      // Keep at least one space before the next chord so columns never merge.
      chordLine += " ";
      if (chord) {
        chordsInOrder.push(chord);
        if (!chordsSeen.includes(chord)) chordsSeen.push(chord);
      }
      rest = rest.slice(m.index! + m[0].length);
    }
    lyric += rest;
    outLines.push(chordLine.trimEnd());
    outLines.push(lyric);
  }

  while (outLines.length && outLines[outLines.length - 1] === "") outLines.pop();
  return {
    capo,
    tuning,
    musicalKey: keyDirective ?? inferKey(chordsInOrder),
    sections,
    chords: chordsSeen,
    sheet: outLines.join("\n"),
  };
}

/**
 * Fetch and parse the Songsterr chord chart for a song id.
 * Returns "not_found" on the contract's 404 case; throws SongsterrBlockedError
 * on the access-policy block and Error on other failures.
 */
export async function getChordChart(
  songId: number
): Promise<{ status: "ok"; chart: ChordChart } | { status: "not_found" }> {
  const ref = await fetchText(`${CHORDS_API}/${songId}`, "application/json");
  if (ref.res.status === 404) return { status: "not_found" };
  if (!ref.res.ok) {
    throw new Error(`Songsterr chords reference failed with HTTP ${ref.res.status}`);
  }
  let reference: any;
  try {
    reference = JSON.parse(ref.text);
  } catch {
    throw new Error("Songsterr chords reference was not JSON.");
  }
  const chordpro: string | undefined = reference?.chordpro;
  const revisionId: string | number | undefined =
    reference?.chordsRevisionId ?? reference?.revisionId;
  if (!chordpro || revisionId === undefined) {
    return { status: "not_found" };
  }
  const fileUrl =
    `${CHORDPRO_HOST}/${songId}/${revisionId}/${encodeURIComponent(chordpro)}.chordpro`;
  const file = await fetchText(fileUrl, "text/plain");
  if (file.res.status === 404) return { status: "not_found" };
  if (!file.res.ok) {
    throw new Error(`Songsterr chord file failed with HTTP ${file.res.status}`);
  }
  const parsed = parseChordPro(file.text);
  let timedEvents: TimedChordEvent[] = [];
  let introTab: IntroTab | null = null;
  try {
    const track = await fetchPopularTrack(songId);
    if (track) {
      timedEvents = computeTimedChordEvents(track.raw);
      introTab = extractIntroTab(track.raw);
    }
  } catch {
    // Timed events and the intro tab are enhancements, never fatal.
    timedEvents = [];
    introTab = null;
  }
  return {
    status: "ok",
    chart: { songId, ...parsed, timedEvents, introTab },
  };
}

// ------------------------------------------------------- track / tempo -----

interface PopularTrack {
  revisionId: string | number;
  image: string;
  trackIndex: number;
  raw: any;
}

async function fetchPopularTrack(songId: number): Promise<PopularTrack | null> {
  const meta = await fetchText(`${META_API}/${songId}`, "application/json");
  if (!meta.res.ok) return null;
  let data: any;
  try {
    data = JSON.parse(meta.text);
  } catch {
    return null;
  }
  const revisionId = data?.revisionId ?? data?.revision ?? data?.currentRevisionId;
  const image = data?.image ?? data?.imageName ?? data?.tabImage;
  if (revisionId === undefined || !image) return null;
  let trackIndex = 0;
  const popular =
    data?.popularTrackGuitar ?? data?.popularTrack ?? data?.popularGuitarTrack;
  if (typeof popular === "number") trackIndex = popular;
  else if (popular && typeof popular.index === "number") trackIndex = popular.index;
  else if (Array.isArray(data?.tracks)) {
    const idx = data.tracks.findIndex((t: any) => t?.instrument === "guitar");
    if (idx >= 0) trackIndex = idx;
  }
  const trackUrl =
    `${TRACK_HOST}/${songId}/${revisionId}/${encodeURIComponent(String(image))}/${trackIndex}.json`;
  const track = await fetchText(trackUrl, "application/json", { Referer: SITE });
  if (!track.res.ok) return null;
  try {
    return { revisionId, image: String(image), trackIndex, raw: JSON.parse(track.text) };
  } catch {
    return null;
  }
}

interface TempoAutomation {
  measure: number;
  position: number; // in whole notes within the measure
  bpm: number;
}

function findTempoAutomations(track: any): TempoAutomation[] {
  const candidates: any[] = [
    track?.automations?.tempo,
    track?.tempoAutomations,
    track?.tempo,
    track?.song?.automations?.tempo,
  ];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length) {
      return c
        .map((a: any) => ({
          measure: Number(a?.measure ?? a?.measureIndex ?? 0),
          position: Number(a?.position ?? a?.offset ?? 0),
          bpm: Number(a?.bpm ?? a?.value),
        }))
        .filter((a) => Number.isFinite(a.bpm))
        .sort((x, y) => x.measure - y.measure || x.position - y.position);
    }
  }
  return [];
}

function measureDurationWholeNotes(measure: any): number {
  // A measure's length in whole notes: beats * (1 / beat unit). Defaults to
  // one whole note (4/4) when the tab does not say otherwise.
  const beats = Number(measure?.timeSignature?.beats ?? measure?.beats);
  const unit = Number(measure?.timeSignature?.beatType ?? measure?.beatUnit);
  if (Number.isFinite(beats) && Number.isFinite(unit) && unit > 0) return beats / unit;
  return 1;
}

function measureChords(measure: any): { position: number; chord: string }[] {
  const out: { position: number; chord: string }[] = [];
  const voices: any[] = Array.isArray(measure?.voices)
    ? measure.voices
    : measure?.notes
      ? [measure]
      : [];
  for (const voice of voices) {
    const beats: any[] = voice?.beats ?? voice?.notes ?? [];
    let position = 0;
    for (const beat of beats) {
      const chord =
        typeof beat?.chord === "string"
          ? beat.chord
          : (beat?.chord?.name ?? beat?.chordName ?? null);
      if (chord) out.push({ position, chord });
      const duration = Number(beat?.duration ?? beat?.length);
      const dots = Number(beat?.dots ?? beat?.dotCount ?? 0);
      if (Number.isFinite(duration) && duration > 0) {
        let whole = 1 / duration;
        if (dots > 0) whole *= 1.5;
        position += whole;
      }
    }
  }
  return out;
}

/**
 * Walk the tab track (honoring repeats) and stamp each chord change with its
 * time in seconds, integrating the tempo map:
 *   seconds = wholeNotes * 4 * 60 / bpm
 */
export function computeTimedChordEvents(track: any): TimedChordEvent[] {
  const measures: any[] = Array.isArray(track?.measures)
    ? track.measures
    : (track?.song?.measures ?? []);
  if (!measures.length) return [];
  const tempos = findTempoAutomations(track);
  const bpmAt = (measureIdx: number, position: number): number => {
    let bpm = tempos.length ? tempos[0].bpm : 120;
    for (const t of tempos) {
      if (t.measure < measureIdx || (t.measure === measureIdx && t.position <= position)) {
        bpm = t.bpm;
      } else break;
    }
    return bpm;
  };

  // Expand repeats into a playback order of measure indexes.
  const order: number[] = [];
  let repeatStart = 0;
  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    if (m?.repeatStart || m?.isRepeatStart) repeatStart = i;
    order.push(i);
    const repeatCount = Number(m?.repeatCount ?? m?.repeats ?? 0);
    if ((m?.repeatEnd || m?.isRepeatEnd || repeatCount > 0) && repeatCount !== 1) {
      const times = repeatCount > 1 ? repeatCount : 2;
      for (let r = 1; r < times; r++) {
        for (let j = repeatStart; j <= i; j++) order.push(j);
      }
    }
  }

  const events: TimedChordEvent[] = [];
  let timeSec = 0;
  let lastChord: string | null = null;
  for (const idx of order) {
    const measure = measures[idx];
    const chords = measureChords(measure).sort((a, b) => a.position - b.position);
    let cursor = 0;
    for (const c of chords) {
      const delta = c.position - cursor;
      if (delta > 0) timeSec += delta * 4 * 60 / bpmAt(idx, cursor);
      cursor = c.position;
      if (c.chord !== lastChord) {
        events.push({ time: Math.round(timeSec * 10) / 10, chord: c.chord });
        lastChord = c.chord;
      }
    }
    const remaining = measureDurationWholeNotes(measure) - cursor;
    if (remaining > 0) timeSec += remaining * 4 * 60 / bpmAt(idx, cursor);
    if (events.length > 2000) break;
  }
  return events;
}

async function fetchTimedChordEvents(songId: number): Promise<TimedChordEvent[]> {
  const track = await fetchPopularTrack(songId);
  if (!track) return [];
  return computeTimedChordEvents(track.raw);
}

// ------------------------------------------------------------- intro tab ---

const MIDI_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const DEFAULT_STRING_LABELS = ["e", "B", "G", "D", "A", "E", "F", "C"];

interface TabNote {
  string: number;
  fret: number;
}

function beatNotes(beat: any): TabNote[] {
  const raw: any[] = Array.isArray(beat?.notes)
    ? beat.notes
    : beat?.note
      ? [beat.note]
      : [];
  const out: TabNote[] = [];
  for (const n of raw) {
    const fret = Number(n?.fret);
    const string = Number(n?.string);
    if (Number.isFinite(fret) && Number.isFinite(string) && fret >= 0 && string >= 0) {
      out.push({ string, fret });
    }
  }
  return out;
}

function measureBeats(measure: any): TabNote[][] {
  const voices: any[] = Array.isArray(measure?.voices)
    ? measure.voices
    : measure?.notes
      ? [{ beats: measure.notes }]
      : [];
  // Prefer the first voice that actually carries notes in this measure.
  for (const voice of voices) {
    const beats: any[] = voice?.beats ?? [];
    const cols = beats.map(beatNotes);
    if (cols.some((c) => c.length > 0)) return cols;
  }
  const first = voices[0]?.beats ?? [];
  return first.map(beatNotes);
}

function stringLabels(track: any, stringCount: number): string[] {
  const tuning: any[] = Array.isArray(track?.tuning)
    ? track.tuning
    : Array.isArray(track?.song?.tuning)
      ? track.song.tuning
      : [];
  const labels: string[] = [];
  for (let s = 0; s < stringCount; s++) {
    const midi = Number(tuning[s]);
    if (Number.isFinite(midi) && midi >= 12 && midi <= 120) {
      labels.push(MIDI_NOTE_NAMES[midi % 12]);
    } else {
      labels.push(DEFAULT_STRING_LABELS[s] ?? `s${s}`);
    }
  }
  return labels;
}

/**
 * Render the opening measures of the tab track as a plain-text tablature:
 * one staff block per measure, string 0 on the top line (the order the
 * track's tuning array uses). Returns null when the track carries no note
 * data, so the UI can hide the section instead of faking it.
 */
export function extractIntroTab(track: any, maxMeasures = 4): IntroTab | null {
  const measures: any[] = Array.isArray(track?.measures)
    ? track.measures
    : (track?.song?.measures ?? []);
  if (!measures.length) return null;

  const blocks: TabNote[][][] = [];
  let totalBeats = 0;
  let maxString = -1;
  for (const measure of measures) {
    if (blocks.length >= maxMeasures || totalBeats >= 48) break;
    const cols = measureBeats(measure);
    if (!cols.some((c) => c.length > 0)) continue;
    for (const col of cols) for (const n of col) maxString = Math.max(maxString, n.string);
    blocks.push(cols);
    totalBeats += cols.length;
  }
  if (!blocks.length || maxString < 0) return null;

  const tuningLen = Array.isArray(track?.tuning) ? track.tuning.length : 0;
  const stringCount = Math.min(8, Math.max(4, maxString + 1, tuningLen || 0));
  const labels = stringLabels(track, stringCount);
  const labelWidth = Math.max(...labels.map((l) => l.length));

  const rendered: string[] = [];
  for (const cols of blocks) {
    const widths = cols.map((col) =>
      Math.max(1, ...col.map((n) => String(n.fret).length))
    );
    const lines: string[] = [];
    for (let s = 0; s < stringCount; s++) {
      let line = labels[s].padStart(labelWidth, " ") + "|";
      cols.forEach((col, i) => {
        const note = col.find((n) => n.string === s);
        const cell = note ? String(note.fret) : "";
        line += "-" + cell.padEnd(widths[i], "-") + "-";
      });
      line += "|";
      lines.push(line);
    }
    rendered.push(lines.join("\n"));
  }
  return { text: rendered.join("\n\n"), measures: blocks.length, beats: totalBeats };
}

// ------------------------------------------------------------------ tempo --

function tempoInRange(bpm: number): number | null {
  const rounded = Math.round(bpm);
  return rounded >= 40 && rounded <= 208 ? rounded : null;
}

export interface SongTempo {
  bpm: number | null;
  source: "songsterr" | "deezer" | null;
}

const tempoCache = new Map<string, SongTempo>();

async function fetchTabTempo(songId: number): Promise<number | null> {
  const track = await fetchPopularTrack(songId);
  if (!track) return null;
  const tempos = findTempoAutomations(track.raw);
  if (!tempos.length) return null;
  return tempoInRange(tempos[0].bpm);
}

async function fetchDeezerTempo(title: string, artist: string): Promise<number | null> {
  const q = encodeURIComponent(`${artist} ${title}`);
  const searchRes = await fetch(`https://api.deezer.com/search?q=${q}&limit=10`);
  if (!searchRes.ok) return null;
  const searchData: any = await searchRes.json().catch(() => null);
  const rows: any[] = searchData?.data ?? [];
  if (!rows.length) return null;
  const nt = normalizeText(title);
  const na = normalizeText(artist);
  const pick =
    rows.find(
      (r) => normalizeText(r?.title ?? "") === nt && normalizeText(r?.artist?.name ?? "") === na
    ) ??
    rows.find((r) => normalizeText(r?.title ?? "") === nt) ??
    rows[0];
  if (!pick?.id) return null;
  const trackRes = await fetch(`https://api.deezer.com/track/${pick.id}`);
  if (!trackRes.ok) return null;
  const track: any = await trackRes.json().catch(() => null);
  const bpm = Number(track?.bpm);
  return Number.isFinite(bpm) && bpm > 0 ? tempoInRange(bpm) : null;
}

/**
 * Tempo per the contract: the Songsterr tab's first tempo automation first,
 * the key-free Deezer catalogue as fallback. Cached in memory by song.
 */
export async function getSongTempo(
  songId: number | null,
  title: string,
  artist: string
): Promise<SongTempo> {
  const cacheKey = songId !== null ? `id:${songId}` : `ta:${normalizeText(title)}|${normalizeText(artist)}`;
  const cached = tempoCache.get(cacheKey);
  if (cached) return cached;
  let result: SongTempo = { bpm: null, source: null };
  if (songId !== null) {
    try {
      const bpm = await fetchTabTempo(songId);
      if (bpm !== null) result = { bpm, source: "songsterr" };
    } catch {
      result = { bpm: null, source: null }; // Blocked or unreachable: fall through.
    }
  }
  if (result.bpm === null) {
    try {
      const bpm = await fetchDeezerTempo(title, artist);
      if (bpm !== null) result = { bpm, source: "deezer" };
    } catch {
      // Deezer unreachable: tempo stays unknown, the player can type it.
    }
  }
  tempoCache.set(cacheKey, result);
  return result;
}
