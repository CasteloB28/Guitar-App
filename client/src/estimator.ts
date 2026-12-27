// Local chord estimator: chromagram + major/minor triad template matching.
// Pure DSP over raw samples (no DOM, no WebAudio), so it runs identically in
// the browser editor and in offline tests.
//
// Honest limits: it only knows major and minor triads, works best on clean
// strums or keys, and will miss chords in busy mixes, heavy distortion or
// fast passages. Results are an estimate to check against your ear.

export interface ChordEstimate {
  chord: string;
  startSec: number;
  endSec: number;
  /** Cosine similarity of the winning template, 0..1. */
  confidence: number;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// --------------------------------------------------------------- FFT -------

/** In-place iterative radix-2 FFT. Lengths must be powers of two. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wre = Math.cos(angle);
    const wim = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let j = 0; j < len / 2; j++) {
        const aRe = re[i + j];
        const aIm = im[i + j];
        const bRe = re[i + j + len / 2] * curRe - im[i + j + len / 2] * curIm;
        const bIm = re[i + j + len / 2] * curIm + im[i + j + len / 2] * curRe;
        re[i + j] = aRe + bRe;
        im[i + j] = aIm + bIm;
        re[i + j + len / 2] = aRe - bRe;
        im[i + j + len / 2] = aIm - bIm;
        const nextRe = curRe * wre - curIm * wim;
        curIm = curRe * wim + curIm * wre;
        curRe = nextRe;
      }
    }
  }
}

// ------------------------------------------------------------ chromagram ---

const FRAME_SIZE = 4096;
const HOP = 2048;
const MIN_FREQ = 55; // A1
const MAX_FREQ = 1600;

/** One 12-bin chroma vector per analysis frame, L2-normalized. */
export function chromagram(samples: Float32Array, sampleRate: number): Float32Array[] {
  const frames: Float32Array[] = [];
  const re = new Float32Array(FRAME_SIZE);
  const im = new Float32Array(FRAME_SIZE);
  const window = new Float32Array(FRAME_SIZE);
  for (let i = 0; i < FRAME_SIZE; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FRAME_SIZE - 1))); // Hann
  }
  for (let start = 0; start + FRAME_SIZE <= samples.length; start += HOP) {
    for (let i = 0; i < FRAME_SIZE; i++) {
      re[i] = samples[start + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    const chroma = new Float32Array(12);
    for (let bin = 1; bin < FRAME_SIZE / 2; bin++) {
      const freq = (bin * sampleRate) / FRAME_SIZE;
      if (freq < MIN_FREQ || freq > MAX_FREQ) continue;
      const magnitude = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]);
      const midi = 69 + 12 * Math.log2(freq / 440);
      const pitchClass = ((Math.round(midi) % 12) + 12) % 12;
      chroma[pitchClass] += magnitude;
    }
    let norm = 0;
    for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
    norm = Math.sqrt(norm);
    if (norm > 0) for (let i = 0; i < 12; i++) chroma[i] /= norm;
    frames.push(chroma);
  }
  return frames;
}

// --------------------------------------------------------- template match --

interface Template {
  name: string;
  vector: Float32Array;
}

function buildTemplates(): Template[] {
  const out: Template[] = [];
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const v = new Float32Array(12);
      v[root] = 1.0;
      v[(root + (minor ? 3 : 4)) % 12] = 0.8;
      v[(root + 7) % 12] = 0.6;
      let norm = 0;
      for (let i = 0; i < 12; i++) norm += v[i] * v[i];
      norm = Math.sqrt(norm);
      for (let i = 0; i < 12; i++) v[i] /= norm;
      out.push({ name: NOTE_NAMES[root] + (minor ? "m" : ""), vector: v });
    }
  }
  return out;
}

const TEMPLATES = buildTemplates();
const SEGMENT_SEC = 0.5;
const MIN_SIMILARITY = 0.5;

/**
 * Estimate the chord sequence of a mono signal. Chroma frames are averaged
 * into ~0.5s segments, each segment is matched against the 24 major/minor
 * triad templates, and consecutive equal winners merge into one entry.
 */
export function estimateChords(
  samples: Float32Array,
  sampleRate: number
): ChordEstimate[] {
  const frames = chromagram(samples, sampleRate);
  if (frames.length === 0) return [];
  const frameSec = HOP / sampleRate;
  const framesPerSegment = Math.max(1, Math.round(SEGMENT_SEC / frameSec));

  const winners: { chord: string | null; confidence: number }[] = [];
  for (let s = 0; s * framesPerSegment < frames.length; s++) {
    const avg = new Float32Array(12);
    let count = 0;
    for (let f = s * framesPerSegment; f < Math.min(frames.length, (s + 1) * framesPerSegment); f++) {
      for (let i = 0; i < 12; i++) avg[i] += frames[f][i];
      count++;
    }
    if (count === 0) break;
    let energy = 0;
    for (let i = 0; i < 12; i++) energy += avg[i];
    if (energy < 0.35 * count) {
      winners.push({ chord: null, confidence: 0 }); // near silence in this segment
      continue;
    }
    let best: Template | null = null;
    let bestScore = -1;
    for (const t of TEMPLATES) {
      let dot = 0;
      for (let i = 0; i < 12; i++) dot += avg[i] * t.vector[i];
      // avg is a sum of normalized vectors; divide by count for a mean, but
      // cosine similarity is scale-free, so compare against the raw sum and
      // normalize by its length instead.
      let len = 0;
      for (let i = 0; i < 12; i++) len += avg[i] * avg[i];
      const score = dot / (Math.sqrt(len) || 1);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    winners.push({
      chord: best && bestScore >= MIN_SIMILARITY ? best.name : null,
      confidence: bestScore,
    });
  }

  const segments: ChordEstimate[] = [];
  winners.forEach((w, i) => {
    if (!w.chord) return;
    const startSec = i * framesPerSegment * frameSec;
    const endSec = Math.min(
      samples.length / sampleRate,
      (i + 1) * framesPerSegment * frameSec + FRAME_SIZE / sampleRate
    );
    const last = segments[segments.length - 1];
    if (last && last.chord === w.chord && Math.abs(last.endSec - startSec) < frameSec * 2) {
      last.endSec = endSec;
      last.confidence = Math.max(last.confidence, w.confidence);
    } else {
      segments.push({ chord: w.chord, startSec, endSec, confidence: w.confidence });
    }
  });
  return segments;
}
