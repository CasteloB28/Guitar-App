// Offline proofs for the Solaris port. Run with: npx tsx scripts/run-proofs.ts
// Covers the parts that can be proven without a browser or a Songsterr
// connection: the chord estimator on synthetic audio, the intro-tab
// renderer on a fixture track, the WAV encoder's size/duration math, and
// the groove pattern data.

import { estimateChords } from "../client/src/estimator";
import { audioBufferToWav, getGroove, stepDuration, GROOVES } from "../client/src/drums";
import { extractIntroTab } from "../server/src/songsterr";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
}

// ---------------------------------------------------------- chord estimator -

function synthChord(freqs: number[], seconds: number, sampleRate: number): Float32Array {
  const n = Math.floor(seconds * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, i / (sampleRate * 0.02)) * Math.exp(-t * 0.7);
    let v = 0;
    for (const f of freqs) v += Math.sin(2 * Math.PI * f * t);
    out[i] = (v / freqs.length) * env * 0.8;
  }
  return out;
}

function concat(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

const SR = 22050;
// C major: C E G across three octaves. A minor: A C E. G major: G B D.
const cMaj = synthChord([130.81, 164.81, 196.0, 261.63, 329.63, 392.0], 1.6, SR);
const aMin = synthChord([110.0, 164.81, 220.0, 261.63, 329.63], 1.6, SR);
const gMaj = synthChord([98.0, 123.47, 146.83, 196.0, 246.94, 293.66], 1.6, SR);

const estC = estimateChords(cMaj, SR);
check("estimator: C major sines -> C", estC.length > 0 && estC[0].chord === "C",
  JSON.stringify(estC.map((e) => e.chord)));

const estAm = estimateChords(aMin, SR);
check("estimator: A minor sines -> Am", estAm.length > 0 && estAm[0].chord === "Am",
  JSON.stringify(estAm.map((e) => e.chord)));

const estSeq = estimateChords(concat(cMaj, gMaj), SR);
check(
  "estimator: C then G sequence",
  estSeq.length >= 2 && estSeq[0].chord === "C" && estSeq[estSeq.length - 1].chord === "G",
  JSON.stringify(estSeq.map((e) => `${e.chord}@${e.startSec.toFixed(1)}`))
);

// -------------------------------------------------------------- intro tab ---

// Fixture in the shape the Songsterr track reader already consumes:
// measures -> voices -> beats -> notes { string, fret }, string 0 = top
// line, tuning as MIDI numbers in string order.
const fixtureTrack = {
  tuning: [64, 59, 55, 50, 45, 40],
  measures: [
    {
      voices: [
        {
          beats: [
            { notes: [{ string: 0, fret: 0 }] },
            { notes: [{ string: 0, fret: 3 }] },
            { notes: [{ string: 1, fret: 1 }] },
            { notes: [{ string: 0, fret: 0 }, { string: 5, fret: 0 }] },
          ],
        },
      ],
    },
    {
      voices: [
        {
          beats: [
            { notes: [{ string: 2, fret: 0 }] },
            { notes: [{ string: 3, fret: 2 }] },
          ],
        },
      ],
    },
  ],
};

const intro = extractIntroTab(fixtureTrack);
// Hand-verified segment by segment: each beat renders as "-" + fret + "-",
// empty beats as "---", so adjacent segments share the visual dashes.
const expectedIntro = [
  "E|-0--3-----0-|",
  "B|-------1----|",
  "G|------------|",
  "D|------------|",
  "A|------------|",
  "E|----------0-|",
  "",
  "E|------|",
  "B|------|",
  "G|-0----|",
  "D|----2-|",
  "A|------|",
  "E|------|",
].join("\n");
check("intro tab: fixture renders the hand-computed tab",
  intro !== null && intro.text === expectedIntro,
  intro ? `measures=${intro.measures} beats=${intro.beats}` : "null");
if (intro && intro.text !== expectedIntro) {
  console.log("---- got ----\n" + intro.text + "\n---- expected ----\n" + expectedIntro);
}
check("intro tab: no notes -> null (section hidden)",
  extractIntroTab({ measures: [{ voices: [{ beats: [{ notes: [] }] }] }] }) === null);
check("intro tab: empty track -> null", extractIntroTab({}) === null);

// ------------------------------------------------------------------- WAV ----

const wavSeconds = 8;
const wavFrames = wavSeconds * 44100;
const fakeBuffer = {
  numberOfChannels: 2,
  sampleRate: 44100,
  length: wavFrames,
  getChannelData: (c: number) => {
    const data = new Float32Array(wavFrames);
    for (let i = 0; i < wavFrames; i++) data[i] = Math.sin(i / 20 + c) * 0.5;
    return data;
  },
};
const wav = audioBufferToWav(fakeBuffer);
const expectedBytes = 44 + wavFrames * 2 * 2;
check("wav: byte size matches PCM math", wav.size === expectedBytes,
  `${wav.size} bytes, expected ${expectedBytes}`);
const header = new DataView(await wav.arrayBuffer());
const riff = String.fromCharCode(...new Uint8Array(await wav.arrayBuffer(), 0, 4));
const sr = header.getUint32(24, true);
const dataSize = header.getUint32(40, true);
const duration = dataSize / (sr * 2 * 2);
check("wav: header parses, duration is exact",
  riff === "RIFF" && sr === 44100 && duration === wavSeconds,
  `sr=${sr} duration=${duration}s`);

// ---------------------------------------------------------------- grooves ---

check("grooves: step duration at 120 BPM is 0.125s", stepDuration(120) === 0.125);
check("grooves: step duration at 60 BPM is 0.25s", stepDuration(60) === 0.25);
check(
  "grooves: every pattern is 16 steps per instrument",
  GROOVES.every((g) =>
    (["kick", "snare", "hat", "cajon"] as const).every((i) => g.steps[i].length === 16)
  ),
  GROOVES.map((g) => g.id).join(", ")
);
const cajon = getGroove("cajon");
check(
  "grooves: cajón groove plays only the cajón voice",
  cajon.steps.cajon.some((v) => v > 0) &&
    ["kick", "snare", "hat"].every((i) =>
      cajon.steps[i as "kick" | "snare" | "hat"].every((v) => v === 0)
    )
);

console.log(failures === 0 ? "\nALL PROOFS PASSED" : `\n${failures} PROOF(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
