import { useRef, useState } from "react";
import { estimateChords, type ChordEstimate } from "../estimator";

// Separate editor: estimate the chords of your own playing, locally.
// Audio never leaves the device; the estimator is a chromagram matched
// against major/minor triad templates, so treat the result as a draft.

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function Editor() {
  const [results, setResults] = useState<ChordEstimate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  const analyze = async (data: ArrayBuffer, name: string) => {
    setBusy(true);
    setError(null);
    setResults(null);
    try {
      if (!ctxRef.current) ctxRef.current = new AudioContext();
      const buffer = await ctxRef.current.decodeAudioData(data.slice(0));
      const channel = buffer.getChannelData(0);
      // Mix down to mono when the clip is stereo.
      let samples = channel;
      if (buffer.numberOfChannels > 1) {
        const right = buffer.getChannelData(1);
        samples = new Float32Array(channel.length);
        for (let i = 0; i < channel.length; i++) samples[i] = (channel[i] + right[i]) / 2;
      }
      const estimates = estimateChords(samples, buffer.sampleRate);
      setResults(estimates);
      setSourceName(name);
      if (estimates.length === 0) {
        setError("No chords stood out. Try a cleaner recording, one chord at a time.");
      }
    } catch {
      setError("Could not read that audio. Try a WAV, MP3 or M4A clip.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    await analyze(await file.arrayBuffer(), file.name);
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
  };

  const startRecording = async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Microphone access was denied. You can still load an audio file.");
      return;
    }
    streamRef.current = stream;
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream);
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (timerRef.current) window.clearInterval(timerRef.current);
      setRecording(false);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      await analyze(await blob.arrayBuffer(), "Microphone recording");
    };
    recorder.start();
    setRecording(true);
    setRecordSeconds(0);
    timerRef.current = window.setInterval(() => {
      setRecordSeconds((s) => {
        if (s >= 29) {
          recorder.stop();
          return 30;
        }
        return s + 1;
      });
    }, 1000);
  };

  return (
    <main className="page">
      <h1>Chord editor</h1>
      <p className="sub">
        Play a few chords and let the editor guess them, right here on your
        device. It listens for major and minor triads only, so read the result
        as a starting draft, not the final word.
      </p>

      <section className="panel editor-panel">
        <div className="editor-actions">
          <button
            className={"primary" + (recording ? " recording-btn" : "")}
            onClick={() => (recording ? stopRecording() : startRecording())}
            disabled={busy}
          >
            {recording ? `Stop (${recordSeconds}s)` : "Record from microphone"}
          </button>
          <label className="file-button">
            Load an audio file
            <input
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </label>
        </div>
        {busy && <p className="hint">Listening to the clip and matching chords...</p>}
        {error && <p className="error">{error}</p>}
        {results && results.length > 0 && (
          <div>
            <h3>{sourceName ? `Chords in ${sourceName}` : "Chords found"}</h3>
            <ol className="chord-sequence">
              {results.map((r, i) => (
                <li key={i}>
                  <strong>{r.chord}</strong>
                  <span>
                    {formatTime(r.startSec)} - {formatTime(r.endSec)}
                  </span>
                  <span className="hint">{Math.round(r.confidence * 100)}% match</span>
                </li>
              ))}
            </ol>
            <p className="hint">
              Sequence: {results.map((r) => r.chord).join("  ·  ")}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
