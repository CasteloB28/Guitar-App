// Drum machine: synthesized grooves (no samples, no licensed assets), a
// lookahead scheduler for live playback, an OfflineAudioContext loop
// renderer that produces a real WAV, and a microphone onset trigger.
//
// Grooves are 16-step patterns (one bar of 16th notes). Velocities are
// 0..1 per step; 0 = rest. The cajón voice changes timbre with velocity:
// strong hits sound as the bass tone, soft hits as the slap.

export type DrumInstrument = "kick" | "snare" | "hat" | "cajon";

export const INSTRUMENTS: DrumInstrument[] = ["kick", "snare", "hat", "cajon"];

export const INSTRUMENT_LABELS: Record<DrumInstrument, string> = {
  kick: "Kick",
  snare: "Snare",
  hat: "Hat",
  cajon: "Cajón",
};

export interface GrooveDef {
  id: string;
  name: string;
  steps: Record<DrumInstrument, number[]>;
}

const S = (
  kick: number[],
  snare: number[],
  hat: number[],
  cajon: number[]
): Record<DrumInstrument, number[]> => ({ kick, snare, hat, cajon });

export const GROOVES: GrooveDef[] = [
  {
    id: "simple",
    name: "Simple",
    steps: S(
      [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      [0.7, 0, 0.45, 0, 0.7, 0, 0.45, 0, 0.7, 0, 0.45, 0, 0.7, 0, 0.45, 0],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    ),
  },
  {
    id: "acoustic",
    name: "Acoustic",
    steps: S(
      [1, 0, 0, 0, 0, 0, 0, 0.55, 1, 0, 0.65, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0.35],
      [0.8, 0, 0.5, 0, 0.8, 0, 0.5, 0.35, 0.8, 0, 0.5, 0, 0.8, 0, 0.5, 0.35],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    ),
  },
  {
    id: "rock",
    name: "Rock",
    steps: S(
      [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0.6, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      [0.85, 0, 0.6, 0, 0.85, 0, 0.6, 0, 0.85, 0, 0.6, 0, 0.85, 0, 0.6, 0.4],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    ),
  },
  {
    id: "pop",
    name: "Pop",
    steps: S(
      [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      [0, 0, 0.75, 0, 0, 0, 0.75, 0, 0, 0, 0.75, 0, 0, 0, 0.75, 0.5],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    ),
  },
  {
    id: "cajon",
    name: "Cajón",
    steps: S(
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      // Strong = bass tone, soft = slap. Bass on 1 and the "and" of 3,
      // slaps on 2 and 4, ghost taps in between.
      [1, 0, 0, 0.4, 0.55, 0, 0, 0, 1, 0, 0.95, 0.4, 0.55, 0, 0.4, 0]
    ),
  },
];

export function getGroove(id: string): GrooveDef {
  return GROOVES.find((g) => g.id === id) ?? GROOVES[0];
}

/** Seconds per 16th-note step at a tempo. */
export function stepDuration(bpm: number): number {
  return 60 / bpm / 4;
}

/** Which instruments a groove actually uses (drives the mixer rows). */
export function grooveInstruments(groove: GrooveDef): DrumInstrument[] {
  return INSTRUMENTS.filter((inst) => groove.steps[inst].some((v) => v > 0));
}

// ------------------------------------------------------------ synth voices -

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (buf) return buf;
  buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffers.set(ctx, buf);
  return buf;
}

function playNoise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  duration: number,
  gainValue: number,
  filterType: BiquadFilterType,
  frequency: number,
  q = 1
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainValue, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
  src.connect(filter).connect(gain).connect(dest);
  src.start(time, Math.random() * 0.4);
  src.stop(time + duration + 0.02);
}

function playTone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  fromFreq: number,
  toFreq: number,
  duration: number,
  gainValue: number,
  type: OscillatorType = "sine"
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(fromFreq, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, toFreq), time + duration * 0.6);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainValue, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
  osc.connect(gain).connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.02);
}

/** Play one drum hit. Works on both AudioContext and OfflineAudioContext. */
export function playHit(
  ctx: BaseAudioContext,
  dest: AudioNode,
  instrument: DrumInstrument,
  time: number,
  velocity: number
) {
  if (velocity <= 0) return;
  switch (instrument) {
    case "kick":
      playTone(ctx, dest, time, 155, 43, 0.26, 0.95 * velocity);
      break;
    case "snare":
      playNoise(ctx, dest, time, 0.16, 0.55 * velocity, "bandpass", 1800, 0.9);
      playTone(ctx, dest, time, 195, 150, 0.09, 0.35 * velocity, "triangle");
      break;
    case "hat":
      playNoise(ctx, dest, time, 0.055, 0.32 * velocity, "highpass", 7600);
      break;
    case "cajon":
      if (velocity >= 0.75) {
        // Bass tone: low thump with a fingertip click.
        playTone(ctx, dest, time, 105, 54, 0.19, 0.9 * velocity);
        playNoise(ctx, dest, time, 0.03, 0.18 * velocity, "bandpass", 900, 1);
      } else {
        // Slap / tap: brighter, shorter.
        playNoise(ctx, dest, time, 0.09, 0.5 * velocity, "bandpass", 1150, 1.1);
        playTone(ctx, dest, time, 250, 170, 0.06, 0.22 * velocity, "triangle");
      }
      break;
  }
}

/** Schedule a full pattern pass of `bars` bars starting at `startTime`. */
export function scheduleGroove(
  ctx: BaseAudioContext,
  dest: AudioNode,
  groove: GrooveDef,
  bpm: number,
  mixer: Record<string, number>,
  startTime: number,
  bars: number
) {
  const stepDur = stepDuration(bpm);
  const gains = new Map<DrumInstrument, GainNode>();
  for (const inst of INSTRUMENTS) {
    const g = ctx.createGain();
    const v = mixer[inst];
    g.gain.value = typeof v === "number" ? v : 1;
    g.connect(dest);
    gains.set(inst, g);
  }
  for (let bar = 0; bar < bars; bar++) {
    for (let step = 0; step < 16; step++) {
      const t = startTime + (bar * 16 + step) * stepDur;
      for (const inst of INSTRUMENTS) {
        const velocity = groove.steps[inst][step] ?? 0;
        if (velocity > 0) playHit(ctx, gains.get(inst)!, inst, t, velocity);
      }
    }
  }
}

// ------------------------------------------------------------ live engine --

export interface DrumState {
  grooveId: string;
  bpm: number;
  mixer: Record<string, number>;
}

export class DrumEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: number | null = null;
  private currentStep = 0;
  private nextStepTime = 0;
  private state: DrumState;
  /** Called on each quarter-note beat while playing (0..3), for the UI. */
  onBeat: ((beat: number) => void) | null = null;

  constructor(state: DrumState) {
    this.state = state;
  }

  setState(state: DrumState) {
    this.state = state;
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  async start() {
    if (this.timer !== null) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    await this.ctx.resume();
    this.currentStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.06;
    const tick = () => {
      if (!this.ctx || !this.master) return;
      const groove = getGroove(this.state.grooveId);
      const stepDur = stepDuration(this.state.bpm);
      while (this.nextStepTime < this.ctx.currentTime + 0.12) {
        const step = this.currentStep % 16;
        for (const inst of INSTRUMENTS) {
          const velocity = groove.steps[inst][step] ?? 0;
          if (velocity <= 0) continue;
          const g = this.ctx.createGain();
          const v = this.state.mixer[inst];
          g.gain.value = typeof v === "number" ? v : 1;
          g.connect(this.master);
          playHit(this.ctx, g, inst, this.nextStepTime, velocity);
        }
        if (step % 4 === 0 && this.onBeat) this.onBeat(step / 4);
        this.nextStepTime += stepDur;
        this.currentStep++;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 25);
  }

  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.ctx) void this.ctx.suspend();
    if (this.onBeat) this.onBeat(-1);
  }
}

// ------------------------------------------------------------- WAV render --

/** Minimal shape of an AudioBuffer, so the WAV writer is testable anywhere. */
export interface WavBufferLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/** Encode an audio buffer as a 16-bit PCM WAV blob. */
export function audioBufferToWav(buffer: WavBufferLike): Blob {
  const channels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const frames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);
  const channelData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) channelData.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.max(-1, Math.min(1, channelData[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}

export interface RenderedLoop {
  blob: Blob;
  url: string;
  seconds: number;
  bars: number;
}

/**
 * Render the groove to a WAV loop with OfflineAudioContext. Playing the
 * resulting file with an <audio loop> element keeps going with the screen
 * locked as far as the browser allows background audio.
 */
export async function renderLoopWav(
  grooveId: string,
  bpm: number,
  mixer: Record<string, number>,
  bars = 4
): Promise<RenderedLoop> {
  const groove = getGroove(grooveId);
  const seconds = bars * 16 * stepDuration(bpm);
  const sampleRate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  scheduleGroove(ctx, master, groove, bpm, mixer, 0.05, bars);
  const rendered = await ctx.startRendering();
  const blob = audioBufferToWav(rendered);
  return { blob, url: URL.createObjectURL(blob), seconds, bars };
}

// ---------------------------------------------------------- onset trigger --

/**
 * Note-trigger start: arm the microphone and fire `onTrigger` on the first
 * clear onset (a sharp energy rise, e.g. the first strum or tap). Returns
 * an error string when the microphone cannot be used, so the UI can offer
 * the plain Play button as the fallback.
 */
export class OnsetTrigger {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private raf = 0;

  get armed(): boolean {
    return this.stream !== null;
  }

  async arm(onTrigger: () => void): Promise<string | null> {
    if (!navigator.mediaDevices?.getUserMedia) {
      return "This browser cannot open the microphone here.";
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return "Microphone access was denied.";
    }
    this.ctx = new AudioContext();
    const source = this.ctx.createMediaStreamSource(this.stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let baseline = 0;
    let frames = 0;
    let lastTrigger = 0;
    const loop = () => {
      if (!this.stream) return;
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      frames++;
      if (frames < 12) {
        baseline = Math.max(baseline, rms);
      } else {
        baseline = baseline * 0.96 + rms * 0.04;
        const threshold = Math.max(0.045, baseline * 2.4);
        const now = performance.now();
        if (rms > threshold && now - lastTrigger > 400) {
          lastTrigger = now;
          this.disarm();
          onTrigger();
          return;
        }
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return null;
  }

  disarm() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.ctx) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }
}
