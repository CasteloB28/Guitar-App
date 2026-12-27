import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  api,
  GpChordDiagram as GpChordDiagramData,
  PracticeSettings,
  ProviderStatus,
  SavedSong,
  SearchResult,
  SongDetails,
} from "./api";
import {
  TUNINGS,
  VOICINGS,
  extractChords,
  isChordLine,
  isChordToken,
  sheetFromLyrics,
  transposeChord,
  transposeSheet,
} from "./chords";
import {
  SHEET_BASE_FONT_PX,
  SHEET_MIN_FONT_PX,
  domSheetMeasurer,
  fitSheetFontPx,
  widestSheetLinePx,
} from "./sheetfit";
import DrumPanel from "./components/DrumPanel";
import Editor from "./components/Editor";

type Route =
  | { name: "home" }
  | { name: "saved" }
  | { name: "editor" }
  | {
      name: "song";
      title: string;
      artist: string;
      songId?: number | null;
      gpId?: number | null;
    };

type OpenSong = (
  title: string,
  artist: string,
  songId?: number | null,
  gpId?: number | null
) => void;

interface SearchState {
  query: string;
  results: SearchResult[];
  note: string | null;
}

const DEFAULT_PRACTICE: PracticeSettings = { groove: "simple", bpm: null, mixer: {} };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  // Search state lives at the top so going into a song and coming back
  // keeps the query and its results exactly as they were.
  const [search, setSearch] = useState<SearchState>({ query: "", results: [], note: null });

  useEffect(() => {
    api.providerStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  const openSong: OpenSong = (title, artist, songId, gpId) =>
    setRoute({ name: "song", title, artist, songId: songId ?? null, gpId: gpId ?? null });

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => setRoute({ name: "home" })}>
          Guitar Tab Finder
        </button>
      </header>

      {route.name === "home" && (
        <Home onOpenSong={openSong} status={status} search={search} setSearch={setSearch} />
      )}
      {route.name === "saved" && <SavedList onOpenSong={openSong} />}
      {route.name === "editor" && <Editor />}
      {route.name === "song" && (
        <PracticeView
          key={route.title + route.artist}
          title={route.title}
          artist={route.artist}
          songId={route.songId ?? null}
          gpId={route.gpId ?? null}
          onBack={() => setRoute({ name: "home" })}
        />
      )}

      <footer className="footer">
        {status ? (
          <span>
            LISTEN (AudD): {status.audd.configured ? "ready" : "needs AUDD_API_TOKEN in .env"} ·
            Lyrics: {status.lyrics.provider} · Search: {status.search.provider}
          </span>
        ) : (
          <span>Provider status unavailable. Is the server running?</span>
        )}
      </footer>

      <nav className="bottomnav" aria-label="Main">
        <button
          className={route.name === "home" || route.name === "song" ? "active" : ""}
          onClick={() => setRoute({ name: "home" })}
        >
          Buscar
        </button>
        <button
          className={route.name === "saved" ? "active" : ""}
          onClick={() => setRoute({ name: "saved" })}
        >
          Salvas
        </button>
        <button
          className={route.name === "editor" ? "active" : ""}
          onClick={() => setRoute({ name: "editor" })}
        >
          Editor
        </button>
      </nav>
    </div>
  );
}

// --------------------------------------------------------------------- home -

function Home({
  onOpenSong,
  status,
  search,
  setSearch,
}: {
  onOpenSong: OpenSong;
  status: ProviderStatus | null;
  search: SearchState;
  setSearch: (s: SearchState) => void;
}) {
  return (
    <main className="home">
      <section className="panel">
        <p className="eyebrow">KNOW THE NAME?</p>
        <h2>Search tabs</h2>
        <SearchBox onOpenSong={onOpenSong} search={search} setSearch={setSearch} />
      </section>
      <section className="panel listen-panel">
        <p className="eyebrow">HEAR IT · FIND IT · PLAY IT</p>
        <h1>Catch the song. Grab the right part.</h1>
        <p className="sub">Hold your phone near the music for eight seconds.</p>
        <ListenButton onIdentified={onOpenSong} auddReady={!!status?.audd.configured} />
      </section>
    </main>
  );
}

function ListenButton({
  onIdentified,
  auddReady,
}: {
  onIdentified: (title: string, artist: string) => void;
  auddReady: boolean;
}) {
  const [state, setState] = useState<"idle" | "recording" | "working">("idle");
  const [secondsLeft, setSecondsLeft] = useState(8);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const stopTimers = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const start = async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Microphone access was denied.");
      return;
    }
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream);
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      stopTimers();
      setState("working");
      try {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const song = await api.identify(blob);
        onIdentified(song.title, song.artist);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Identification failed.");
        setState("idle");
      }
    };
    recorder.start();
    setState("recording");
    setSecondsLeft(8);
    timerRef.current = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          recorder.stop();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  return (
    <div className="listen">
      <button
        className={"mic" + (state === "recording" ? " recording" : "")}
        onClick={() => state === "idle" && start()}
        disabled={state !== "idle"}
        aria-label="Listen for 8 seconds"
      >
        {state === "recording" ? secondsLeft : state === "working" ? "..." : "LISTEN"}
      </button>
      <p className="mic-caption">
        {state === "recording"
          ? "Listening..."
          : state === "working"
            ? "Identifying the song..."
            : "8 second clip"}
      </p>
      {!auddReady && (
        <p className="hint">LISTEN needs an AudD token: set AUDD_API_TOKEN in .env and restart.</p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function SearchBox({
  onOpenSong,
  search,
  setSearch,
}: {
  onOpenSong: OpenSong;
  search: SearchState;
  setSearch: (s: SearchState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    const query = search.query.trim();
    if (!query) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.search(query);
      setSearch({ query: search.query, results: data.results, note: data.searchNote ?? null });
      if (data.results.length === 0) setError("No songs found for that search.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="label" htmlFor="search-input">
        Song or artist
      </label>
      <div className="search-row">
        <input
          id="search-input"
          value={search.query}
          onChange={(e) => setSearch({ ...search, query: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && run()}
          placeholder="e.g. Everlong Foo Fighters"
        />
        <button className="go" onClick={run} disabled={busy} aria-label="Search">
          {busy ? "..." : "→"}
        </button>
      </div>
      {search.note && <p className="hint">{search.note}</p>}
      {error && <p className="error">{error}</p>}
      <ul className="results">
        {search.results.map((r, i) => (
          <li key={i}>
            <button
              className="result"
              onClick={() =>
                onOpenSong(r.title, r.artist, r.songsterrId ?? null, r.guitarPartyId ?? null)
              }
            >
              {r.artworkUrl && <img src={r.artworkUrl} alt="" />}
              <span>
                <strong>{r.title}</strong>
                <small>
                  {r.artist}
                  {r.album ? ` · ${r.album}` : ""}
                  {r.source === "songsterr"
                    ? " · Songsterr chart"
                    : r.source === "guitarparty"
                      ? " · GuitarParty chart"
                      : ""}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// -------------------------------------------------------------------- saved -

function SavedList({ onOpenSong }: { onOpenSong: OpenSong }) {
  const [songs, setSongs] = useState<SavedSong[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .listSaved()
      .then((d) => setSongs(d.songs))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load saved songs."));
  }, []);

  useEffect(load, [load]);

  const remove = async (id: number) => {
    await api.deleteSaved(id).catch(() => undefined);
    load();
  };

  return (
    <main className="page">
      <h1>Saved songs</h1>
      {error && <p className="error">{error}</p>}
      {songs.length === 0 && <p className="sub">Nothing saved yet. Find a song and hit Save.</p>}
      <ul className="results">
        {songs.map((s) => (
          <li key={s.id} className="saved-row">
            <button
              className="result"
              onClick={() =>
                onOpenSong(s.title, s.artist, s.songsterr_id ?? null, s.guitarparty_id ?? null)
              }
            >
              {s.artwork_url && <img src={s.artwork_url} alt="" />}
              <span>
                <strong>{s.title}</strong>
                <small>
                  {s.artist} · {s.tuning}
                  {s.bpm ? ` · ${s.bpm} BPM` : ""}
                </small>
              </span>
            </button>
            <button className="danger" onClick={() => remove(s.id)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

// ------------------------------------------------------------ sheet render -

/**
 * The one place the chord sheet is rendered, shared by every chart source
 * (GuitarParty, Songsterr, the editable sheet): chord symbols on chord
 * lines get the .chord-sym highlight (red, via the --chord theme variable);
 * lyric lines and everything else render as plain text. The line is split
 * on whitespace with the separators kept, so chord alignment over the
 * lyrics never shifts.
 *
 * Auto-fit (sheetfit.ts): the font shrinks until the longest line fits
 * the sheet's width whole on one line, and grows back up to the base
 * size on wider screens; it recalculates on resize/rotation without a
 * reload. Below the legibility floor an absurd line keeps the block's
 * contained horizontal scroll instead.
 */
function SheetView({ text }: { text: string }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [fontPx, setFontPx] = useState(SHEET_BASE_FONT_PX);
  const widestAtRef = useMemo(
    () => widestSheetLinePx(text, domSheetMeasurer),
    [text],
  );

  // Recompute when the sheet's width actually changes (first layout,
  // rotation, window resize). Height changes from the font steps below
  // are ignored on purpose, so the two effects never fight.
  useLayoutEffect(() => {
    const pre = preRef.current;
    if (!pre) return;
    let lastWidth = -1;
    const update = () => {
      const w = pre.clientWidth;
      if (w === lastWidth) return;
      lastWidth = w;
      setFontPx(fitSheetFontPx(widestAtRef, w));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(pre);
    return () => ro.disconnect();
  }, [widestAtRef]);

  // Self-check against the real rendered sheet: if the longest line
  // still overflows by a hair (font metrics can differ slightly from
  // the ruler), step the size down until it fits or the floor is hit.
  useLayoutEffect(() => {
    const pre = preRef.current;
    if (!pre) return;
    if (pre.scrollWidth > pre.clientWidth && fontPx > SHEET_MIN_FONT_PX) {
      setFontPx((px) => Math.max(SHEET_MIN_FONT_PX, px - 0.25));
    }
  }, [fontPx, text]);

  return (
    <pre ref={preRef} className="sheet" style={{ fontSize: fontPx }}>
      {text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 ? "\n" : null}
          {isChordLine(line)
            ? line
                .split(/(\s+)/)
                .map((part, j) =>
                  isChordToken(part) ? (
                    <span key={j} className="chord-sym">
                      {part}
                    </span>
                  ) : (
                    part
                  ),
                )
            : line}
        </Fragment>
      ))}
    </pre>
  );
}

// ----------------------------------------------------------------- practice -

function PracticeView({
  title,
  artist,
  songId,
  gpId,
  onBack,
}: {
  title: string;
  artist: string;
  songId?: number | null;
  gpId?: number | null;
  onBack: () => void;
}) {
  const [details, setDetails] = useState<SongDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"basic" | "advanced">("basic");
  const [tuning, setTuning] = useState("Standard");
  const [bpm, setBpm] = useState<string>("");
  const [sheet, setSheet] = useState<string>("");
  const [editingSheet, setEditingSheet] = useState(false);
  const [progression, setProgression] = useState("");
  const [transpose, setTranspose] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [practice, setPractice] = useState<PracticeSettings>(DEFAULT_PRACTICE);
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const practiceLoadedFor = useRef<number | null>(null);
  const practiceSaveTimer = useRef<number | null>(null);

  useEffect(() => {
    api
      .song(title, artist, songId ?? null, gpId ?? null)
      .then((d) => {
        setDetails(d);
        setTuning(d.tuning);
        setBpm(d.bpm ? String(d.bpm) : "");
        setSheet(d.chordSheet ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the song."));
  }, [title, artist, songId, gpId]);

  const savedId = details?.savedId ?? null;

  // Load the per-song drum settings once the song is known to be saved.
  useEffect(() => {
    if (!savedId || practiceLoadedFor.current === savedId) return;
    practiceLoadedFor.current = savedId;
    api
      .getPractice(savedId)
      .then((d) => setPractice(d.settings))
      .catch(() => setPractice(DEFAULT_PRACTICE));
  }, [savedId]);

  const updatePractice = (next: PracticeSettings) => {
    setPractice(next);
    if (!savedId || practiceLoadedFor.current !== savedId) return;
    if (practiceSaveTimer.current) window.clearTimeout(practiceSaveTimer.current);
    practiceSaveTimer.current = window.setTimeout(() => {
      api.putPractice(savedId, next).catch(() => undefined);
    }, 400);
  };

  if (error) {
    return (
      <main className="page">
        <button className="back" onClick={onBack}>
          ← Back
        </button>
        <p className="error">{error}</p>
      </main>
    );
  }
  if (!details) {
    return (
      <main className="page">
        <p className="sub">Loading...</p>
      </main>
    );
  }

  const shownSheet = transposeSheet(sheet, transpose);
  const chordsUsed = extractChords(shownSheet);

  const ensureSaved = async (): Promise<number | null> => {
    if (savedId) return savedId;
    const res = await api.save({
      title: details.title,
      artist: details.artist,
      album: details.album,
      artworkUrl: details.artworkUrl,
      tuning,
      bpm: bpm ? Number(bpm) : null,
      chordSheet: sheet || null,
      source: details.chordSource ?? "search",
      songsterrId: details.songsterrId ?? songId ?? null,
      guitarPartyId: details.guitarPartyId ?? gpId ?? null,
    });
    setDetails({ ...details, savedId: res.song.id });
    // Whatever drum setup the player dialed in before saving sticks too.
    practiceLoadedFor.current = res.song.id;
    api.putPractice(res.song.id, practiceRef.current).catch(() => undefined);
    return res.song.id;
  };

  const saveSong = async () => {
    const id = await ensureSaved();
    if (id) {
      await api.patchSaved(id, {
        tuning,
        bpm: bpm ? Number(bpm) : null,
        chordSheet: sheet || null,
      });
      setNotice("Saved.");
    }
  };

  const saveSheet = async () => {
    const id = await ensureSaved();
    if (id) {
      const finalSheet = transpose !== 0 ? shownSheet : sheet;
      await api.patchSaved(id, { chordSheet: finalSheet || null });
      setSheet(finalSheet);
      setTranspose(0);
      setEditingSheet(false);
      setNotice("Chord sheet saved.");
    }
  };

  const buildFromLyrics = () => {
    if (!details.lyrics) return;
    const prog = progression
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    setSheet(sheetFromLyrics(details.lyrics, prog));
    setEditingSheet(true);
  };

  return (
    <main className="page">
      <button className="back" onClick={onBack}>
        ← Back
      </button>
      <div className="song-head">
        {details.artworkUrl && <img src={details.artworkUrl} alt="" />}
        <div>
          <h1>{details.title}</h1>
          <p className="sub">
            {details.artist}
            {details.album ? ` · ${details.album}` : ""}
          </p>
          {(details.chordSource || details.capo || details.musicalKey || details.bpmSource) && (
            <p className="hint">
              {details.chordSource === "songsterr"
                ? "Chord chart: Songsterr"
                : details.chordSource === "guitarparty"
                  ? "Chord chart: GuitarParty"
                  : ""}
              {details.capo ? ` · Capo ${details.capo}` : ""}
              {details.musicalKey ? ` · Key ${details.musicalKey}` : ""}
              {details.bpmSource ? ` · Tempo via ${details.bpmSource}` : ""}
              {details.sections && details.sections.length > 0
                ? ` · ${details.sections.join(" / ")}`
                : ""}
            </p>
          )}
          {details.chordError && <p className="hint">{details.chordError}</p>}
          <div className="meta-row">
            <label>
              Tuning
              <select value={tuning} onChange={(e) => setTuning(e.target.value)}>
                {TUNINGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tempo (BPM)
              <input
                type="number"
                min={20}
                max={300}
                value={bpm}
                onChange={(e) => setBpm(e.target.value)}
                placeholder="e.g. 158"
              />
            </label>
            <button className="primary" onClick={saveSong}>
              {savedId ? "Update saved song" : "Save song"}
            </button>
          </div>
          {notice && <p className="hint">{notice}</p>}
        </div>
      </div>

      {details.introTab && details.introTab.text && (
        <section className="sheet-wrap intro-wrap">
          <h3>Intro tab</h3>
          <pre className="sheet tabblock">{details.introTab.text}</pre>
          <p className="hint">
            The opening {details.introTab.measures}{" "}
            {details.introTab.measures === 1 ? "measure" : "measures"} of the Songsterr tab,
            string order as written in the tab.
          </p>
        </section>
      )}

      <div className="tabs">
        <button className={tab === "basic" ? "active" : ""} onClick={() => setTab("basic")}>
          Basic
        </button>
        <button className={tab === "advanced" ? "active" : ""} onClick={() => setTab("advanced")}>
          Advanced
        </button>
      </div>

      {sheet && !editingSheet ? (
        <section className="sheet-wrap">
          <div className="sheet-tools">
            <span>
              Transpose
              <button onClick={() => setTranspose((t) => t - 1)}>-</button>
              <strong>{transpose > 0 ? `+${transpose}` : transpose}</strong>
              <button onClick={() => setTranspose((t) => t + 1)}>+</button>
            </span>
            <button onClick={() => setEditingSheet(true)}>Edit sheet</button>
            {transpose !== 0 && <button onClick={saveSheet}>Apply transpose and save</button>}
          </div>
          <SheetView text={shownSheet} />
          {tab === "advanced" &&
            transpose === 0 &&
            details.chordDiagrams &&
            details.chordDiagrams.length > 0 && (
              <div className="diagrams">
                {details.chordDiagrams.map((d) => (
                  <GpChordDiagram key={d.name} diagram={d} />
                ))}
              </div>
            )}
          {tab === "advanced" &&
            chordsUsed.length > 0 &&
            !(
              transpose === 0 &&
              details.chordDiagrams &&
              details.chordDiagrams.length > 0
            ) && (
              <div className="diagrams">
                {chordsUsed.map((c) => (
                  <ChordDiagram key={c} name={transposeChord(c, 0)} />
                ))}
              </div>
            )}
          {tab === "advanced" &&
            details.timedEvents &&
            details.timedEvents.length > 0 && (
              <div>
                <h3>Timed chord changes (from the tab)</h3>
                <p className="hint">
                  {details.timedEvents.slice(0, 80).map((ev) => {
                    const m = Math.floor(ev.time / 60);
                    const s = String(Math.floor(ev.time % 60)).padStart(2, "0");
                    return `${m}:${s} ${ev.chord}`;
                  }).join("  ·  ")}
                  {details.timedEvents.length > 80 ? "  ·  ..." : ""}
                </p>
              </div>
            )}
          {tab === "basic" && (
            <p className="hint">
              Basic view: the chord sheet with chords above the lyric lines. Switch to Advanced
              for chord diagrams.
            </p>
          )}
        </section>
      ) : (
        <section className="sheet-wrap">
          {details.lyrics ? (
            <>
              <h3>Lyrics</h3>
              <pre className="sheet lyrics">{details.lyrics}</pre>
              <p className="hint">
                Lyrics via {details.lyricsProvider}, free. No chord chart is loaded for this
                song right now, so the editable sheet below is the fallback: build it here and
                it is saved with the song.
              </p>
            </>
          ) : (
            <p className="error">{details.lyricsError ?? "No lyrics found for this song."}</p>
          )}
          <h3>Chord sheet</h3>
          <label className="label">
            Progression (optional, one chord per lyric line, cycled)
            <input
              value={progression}
              onChange={(e) => setProgression(e.target.value)}
              placeholder="e.g. G D Em C"
            />
          </label>
          <button onClick={buildFromLyrics} disabled={!details.lyrics}>
            Build sheet from lyrics
          </button>
          <textarea
            className="sheet-editor"
            value={sheet}
            onChange={(e) => setSheet(e.target.value)}
            rows={16}
            placeholder={"Put each chord on the line above the lyric it belongs to:\n\nG              D\nHello, I've waited here for you"}
          />
          <div className="sheet-tools">
            <button className="primary" onClick={saveSheet}>
              Save chord sheet
            </button>
            {editingSheet && (
              <button onClick={() => setEditingSheet(false)}>Cancel editing</button>
            )}
          </div>
        </section>
      )}

      <DrumPanel
        songBpm={bpm ? Number(bpm) : details.bpm}
        settings={practice}
        onSettingsChange={updatePractice}
        persisted={!!savedId}
      />
    </main>
  );
}

// ------------------------------------------------------------- chord diagram -

/** A chord diagram as delivered by GuitarParty: their own SVG fingering. */
function GpChordDiagram({ diagram }: { diagram: GpChordDiagramData }) {
  return (
    <figure className="diagram">
      <figcaption>{diagram.name}</figcaption>
      {diagram.svg ? (
        <div
          className="gp-diagram"
          role="img"
          aria-label={`Chord diagram for ${diagram.name}`}
          dangerouslySetInnerHTML={{ __html: diagram.svg }}
        />
      ) : (
        <p className="hint">{diagram.fingering}</p>
      )}
      <p className="hint">
        {diagram.fingering}
        {diagram.fret > 1 ? ` · ${diagram.fret}fr` : ""}
      </p>
    </figure>
  );
}

function ChordDiagram({ name }: { name: string }) {
  const v = VOICINGS[name];
  if (!v) {
    return (
      <figure className="diagram">
        <figcaption>{name}</figcaption>
        <p className="hint">No fingering in the built-in library.</p>
      </figure>
    );
  }
  const base = v.baseFret ?? 1;
  const W = 90;
  const H = 108;
  const left = 16;
  const top = 22;
  const stringGap = (W - left - 8) / 5;
  const fretGap = (H - top - 10) / 4;
  return (
    <figure className="diagram">
      <figcaption>{name}</figcaption>
      <svg width={W} height={H} role="img" aria-label={`Chord diagram for ${name}`}>
        {base > 1 && <text x={2} y={top + fretGap - 4} fontSize={10}>{base}fr</text>}
        {[0, 1, 2, 3, 4].map((f) => (
          <line
            key={f}
            x1={left}
            x2={left + stringGap * 5}
            y1={top + f * fretGap}
            y2={top + f * fretGap}
            stroke="currentColor"
            strokeWidth={f === 0 && base === 1 ? 3 : 1}
          />
        ))}
        {[0, 1, 2, 3, 4, 5].map((s) => (
          <line
            key={s}
            x1={left + s * stringGap}
            x2={left + s * stringGap}
            y1={top}
            y2={top + fretGap * 4}
            stroke="currentColor"
            strokeWidth={1}
          />
        ))}
        {v.frets.map((fret, s) => {
          const x = left + s * stringGap;
          if (fret === -1)
            return (
              <text key={s} x={x - 3} y={top - 6} fontSize={10}>
                x
              </text>
            );
          if (fret === 0)
            return <circle key={s} cx={x} cy={top - 9} r={3.2} fill="none" stroke="currentColor" />;
          const rel = fret - base + 1;
          if (rel < 1 || rel > 4) return null;
          return (
            <circle key={s} cx={x} cy={top + (rel - 0.5) * fretGap} r={5.4} fill="currentColor" />
          );
        })}
      </svg>
    </figure>
  );
}
