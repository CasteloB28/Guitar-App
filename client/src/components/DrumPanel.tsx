import { useEffect, useRef, useState } from "react";
import type { PracticeSettings } from "../api";
import {
  DrumEngine,
  GROOVES,
  INSTRUMENT_LABELS,
  OnsetTrigger,
  getGroove,
  grooveInstruments,
  renderLoopWav,
  type RenderedLoop,
} from "../drums";

interface Props {
  /** The song's own BPM (from the tab or Deezer), before player adjustment. */
  songBpm: number | null;
  settings: PracticeSettings;
  onSettingsChange: (settings: PracticeSettings) => void;
  /** True when settings are being persisted (song is saved). */
  persisted: boolean;
}

export default function DrumPanel({ songBpm, settings, onSettingsChange, persisted }: Props) {
  const effectiveBpm = settings.bpm ?? songBpm ?? 96;
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(-1);
  const [triggerState, setTriggerState] = useState<"off" | "arming" | "armed">("off");
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const [loop, setLoop] = useState<RenderedLoop | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const engineRef = useRef<DrumEngine | null>(null);
  const triggerRef = useRef<OnsetTrigger | null>(null);

  if (!engineRef.current) {
    engineRef.current = new DrumEngine({
      grooveId: settings.groove,
      bpm: effectiveBpm,
      mixer: settings.mixer,
    });
    engineRef.current.onBeat = (b) => setBeat(b);
  }
  if (!triggerRef.current) triggerRef.current = new OnsetTrigger();

  // Keep the engine in sync with the settings the player is editing.
  useEffect(() => {
    engineRef.current?.setState({
      grooveId: settings.groove,
      bpm: effectiveBpm,
      mixer: settings.mixer,
    });
  }, [settings, effectiveBpm]);

  useEffect(
    () => () => {
      engineRef.current?.stop();
      triggerRef.current?.disarm();
    },
    []
  );

  const togglePlay = async () => {
    const engine = engineRef.current!;
    if (playing) {
      engine.stop();
      setPlaying(false);
    } else {
      await engine.start();
      setPlaying(true);
    }
  };

  const armTrigger = async () => {
    const trigger = triggerRef.current!;
    if (triggerState === "armed") {
      trigger.disarm();
      setTriggerState("off");
      return;
    }
    setTriggerError(null);
    setTriggerState("arming");
    const error = await trigger.arm(() => {
      setTriggerState("off");
      void engineRef.current!.start().then(() => setPlaying(true));
    });
    if (error) {
      setTriggerError(error + " Use the Play button instead.");
      setTriggerState("off");
    } else {
      setTriggerState("armed");
    }
  };

  const setGroove = (groove: string) => onSettingsChange({ ...settings, groove });
  const setBpm = (bpm: number | null) => onSettingsChange({ ...settings, bpm });
  const setMixer = (instrument: string, value: number) =>
    onSettingsChange({ ...settings, mixer: { ...settings.mixer, [instrument]: value } });

  const doRender = async () => {
    setRendering(true);
    setRenderError(null);
    try {
      if (loop) URL.revokeObjectURL(loop.url);
      const rendered = await renderLoopWav(settings.groove, effectiveBpm, settings.mixer, 4);
      setLoop(rendered);
    } catch (e) {
      setRenderError(e instanceof Error ? e.message : "Could not render the loop.");
    } finally {
      setRendering(false);
    }
  };

  const groove = getGroove(settings.groove);
  const mixerRows = grooveInstruments(groove);

  return (
    <section className="drums">
      <h3>Drums</h3>
      <div className="groove-row" role="tablist" aria-label="Groove">
        {GROOVES.map((g) => (
          <button
            key={g.id}
            className={settings.groove === g.id ? "active" : ""}
            onClick={() => setGroove(g.id)}
          >
            {g.name}
          </button>
        ))}
      </div>

      <div className="drum-transport">
        <button className="primary big" onClick={togglePlay}>
          {playing ? "Stop" : "Play"}
        </button>
        <div className="beat-dots" aria-hidden>
          {[0, 1, 2, 3].map((b) => (
            <span key={b} className={"dot" + (playing && beat === b ? " on" : "")} />
          ))}
        </div>
        <button onClick={armTrigger} className={triggerState === "armed" ? "active" : ""}>
          {triggerState === "armed"
            ? "Listening... play a note to start"
            : triggerState === "arming"
              ? "Opening mic..."
              : "Note-trigger start"}
        </button>
      </div>
      {triggerError && <p className="error">{triggerError}</p>}

      <div className="bpm-row">
        <label>
          Tempo
          <input
            type="number"
            min={40}
            max={208}
            value={effectiveBpm}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 20 && v <= 300) setBpm(v);
            }}
          />
          BPM
        </label>
        <input
          type="range"
          min={40}
          max={208}
          value={effectiveBpm}
          onChange={(e) => setBpm(Number(e.target.value))}
          aria-label="Tempo in BPM"
        />
        <button onClick={() => setBpm(Math.max(40, effectiveBpm - 1))}>-</button>
        <button onClick={() => setBpm(Math.min(208, effectiveBpm + 1))}>+</button>
        <button
          title="Half tempo"
          aria-label="Half tempo"
          onClick={() => setBpm(Math.max(40, Math.round(effectiveBpm / 2)))}
        >
          ÷2
        </button>
        <button
          title="Double tempo"
          aria-label="Double tempo"
          onClick={() => setBpm(Math.min(208, effectiveBpm * 2))}
        >
          ×2
        </button>
        {settings.bpm !== null && songBpm !== null && settings.bpm !== songBpm && (
          <button onClick={() => setBpm(null)}>Reset to {songBpm}</button>
        )}
        {songBpm === null && settings.bpm === null && (
          <span className="hint">No tempo found for this song; using 96 BPM. Set your own.</span>
        )}
      </div>

      <div className="mixer">
        {mixerRows.map((inst) => (
          <label key={inst} className="mixer-row">
            <span>{INSTRUMENT_LABELS[inst]}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((settings.mixer[inst] ?? 1) * 100)}
              onChange={(e) => setMixer(inst, Number(e.target.value) / 100)}
              aria-label={`${INSTRUMENT_LABELS[inst]} volume`}
            />
            <span className="mixer-value">{Math.round((settings.mixer[inst] ?? 1) * 100)}%</span>
          </label>
        ))}
      </div>

      <div className="loop-row">
        <button onClick={doRender} disabled={rendering}>
          {rendering ? "Rendering..." : "Render loop as WAV"}
        </button>
        <span className="hint">
          Renders 4 bars to a WAV file and plays it on loop, so practice keeps
          going with the screen locked as far as the browser allows.
        </span>
      </div>
      {renderError && <p className="error">{renderError}</p>}
      {loop && (
        <div className="loop-player">
          <audio controls loop src={loop.url} />
          <a href={loop.url} download={`drum-loop-${settings.groove}-${effectiveBpm}bpm.wav`}>
            Download the WAV ({Math.round(loop.seconds)}s, {loop.bars} bars)
          </a>
        </div>
      )}

      <p className="hint">
        {persisted
          ? "Groove, tempo and mixer are saved with this song and come back when you reopen it."
          : "Save the song to keep these drum settings for next time."}
      </p>
    </section>
  );
}
