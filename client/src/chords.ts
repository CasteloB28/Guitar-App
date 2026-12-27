// Chord helpers: voicings for diagrams, chord extraction from a sheet, and
// semitone transposition of chord lines.

export interface Voicing {
  frets: number[]; // low E to high e, -1 = muted
  fingers?: (number | null)[];
  barre?: { fret: number; from: number; to: number } | null;
  baseFret?: number;
}

export const VOICINGS: Record<string, Voicing> = {
  C: { frets: [-1, 3, 2, 0, 1, 0] },
  Cmaj7: { frets: [-1, 3, 2, 0, 0, 0] },
  C7: { frets: [-1, 3, 2, 3, 1, 0] },
  "C#m": { frets: [-1, 4, 6, 6, 5, 4], barre: { fret: 4, from: 0, to: 5 }, baseFret: 4 },
  D: { frets: [-1, -1, 0, 2, 3, 2] },
  D7: { frets: [-1, -1, 0, 2, 1, 2] },
  Dm: { frets: [-1, -1, 0, 2, 3, 1] },
  Dm7: { frets: [-1, -1, 0, 2, 1, 1] },
  E: { frets: [0, 2, 2, 1, 0, 0] },
  E7: { frets: [0, 2, 0, 1, 0, 0] },
  Em: { frets: [0, 2, 2, 0, 0, 0] },
  Em7: { frets: [0, 2, 0, 0, 0, 0] },
  F: { frets: [1, 3, 3, 2, 1, 1], barre: { fret: 1, from: 0, to: 5 } },
  Fmaj7: { frets: [-1, -1, 3, 2, 1, 0] },
  "F#m": { frets: [2, 4, 4, 2, 2, 2], barre: { fret: 2, from: 0, to: 5 }, baseFret: 2 },
  G: { frets: [3, 2, 0, 0, 0, 3] },
  G7: { frets: [3, 2, 0, 0, 0, 1] },
  A: { frets: [-1, 0, 2, 2, 2, 0] },
  A7: { frets: [-1, 0, 2, 0, 2, 0] },
  Am: { frets: [-1, 0, 2, 2, 1, 0] },
  Am7: { frets: [-1, 0, 2, 0, 1, 0] },
  B7: { frets: [-1, 2, 1, 2, 0, 2] },
  Bm: { frets: [-1, 2, 4, 4, 3, 2], barre: { fret: 2, from: 0, to: 5 }, baseFret: 2 },
  Bb: { frets: [-1, 1, 3, 3, 3, 1], barre: { fret: 1, from: 0, to: 5 } },
  Eb: { frets: [-1, -1, 1, 3, 4, 3], baseFret: 1 },
  Ab: { frets: [4, 6, 6, 5, 4, 4], barre: { fret: 4, from: 0, to: 5 }, baseFret: 4 },
  Gm: { frets: [3, 5, 5, 3, 3, 3], barre: { fret: 3, from: 0, to: 5 }, baseFret: 3 },
  "D/F#": { frets: [2, -1, 0, 2, 3, 2] },
  "G/B": { frets: [-1, 2, 0, 0, 0, 3] },
  Asus2: { frets: [-1, 0, 2, 2, 0, 0] },
  Asus4: { frets: [-1, 0, 2, 2, 3, 0] },
  Dsus4: { frets: [-1, -1, 0, 2, 3, 3] },
  Dsus2: { frets: [-1, -1, 0, 2, 3, 0] },
};

const CHORD_RE =
  /\b([A-G](?:#|b)?(?:maj7|m7|dim|aug|sus[24]|add9|7|6|9|m)?(?:\/[A-G](?:#|b)?)?)\b/g;

export function extractChords(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(CHORD_RE)) {
    if (VOICINGS[m[1]] || /^[A-G]/.test(m[1])) found.add(m[1]);
  }
  return [...found];
}

const CHORD_TOKEN_RE =
  /^[A-G](#|b)?(maj7|m7|dim|aug|sus[24]|add9|7|6|9|m)?(\/[A-G](#|b)?)?$/;

/** True when a single whitespace-delimited token is a chord name. */
export function isChordToken(token: string): boolean {
  return CHORD_TOKEN_RE.test(token);
}

/** A line is a "chord line" when most of its tokens are chord names. */
export function isChordLine(line: string): boolean {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  let chords = 0;
  for (const t of tokens) {
    if (isChordToken(t)) chords++;
  }
  return chords / tokens.length >= 0.6;
}

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const NOTE_INDEX: Record<string, number> = {
  C: 0, "B#": 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, Fb: 4, "E#": 5,
  F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11, Cb: 11,
};

function shiftNote(note: string, semis: number, preferFlats: boolean): string {
  const idx = NOTE_INDEX[note];
  if (idx === undefined) return note;
  const next = ((idx + semis) % 12 + 12) % 12;
  return preferFlats ? FLATS[next] : SHARPS[next];
}

export function transposeChord(chord: string, semis: number): string {
  if (semis === 0) return chord;
  const preferFlats = chord.includes("b");
  const m = chord.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!m) return chord;
  let [, root, rest] = m;
  let bass = "";
  const slash = rest.indexOf("/");
  if (slash >= 0) {
    bass = rest.slice(slash + 1);
    rest = rest.slice(0, slash);
  }
  const newRoot = shiftNote(root, semis, preferFlats);
  const newBass = bass ? "/" + shiftNote(bass, semis, preferFlats) : "";
  return newRoot + rest + newBass;
}

export function transposeSheet(sheet: string, semis: number): string {
  if (semis === 0) return sheet;
  return sheet
    .split("\n")
    .map((line) => {
      if (!isChordLine(line)) return line;
      return line.replace(CHORD_RE, (full) => transposeChord(full, semis));
    })
    .join("\n");
}

/**
 * Build a chord sheet from plain lyrics: section the lyrics and leave the
 * chord line above each lyric line empty for the player to fill in, or seed it
 * with a progression the player typed (one chord per line, cycled).
 */
export function sheetFromLyrics(lyrics: string, progression: string[]): string {
  const lines = lyrics.split("\n");
  const out: string[] = [];
  let p = 0;
  for (const line of lines) {
    if (line.trim() === "") {
      out.push("");
      continue;
    }
    const chord = progression.length ? progression[p++ % progression.length] : "";
    out.push(chord);
    out.push(line);
  }
  return out.join("\n");
}

export const TUNINGS = [
  "Standard",
  "Eb Standard",
  "Drop D",
  "Drop C#",
  "Drop C",
  "Open G",
  "Open D",
  "DADGAD",
  "Double Drop D",
  "Half Step Down",
  "Full Step Down",
];
