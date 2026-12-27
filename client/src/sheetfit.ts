// Auto-fit math for the chord sheet (SheetView in App.tsx).
//
// Igor's rule (Dec 26, 2026): every line of the chart must fit whole on
// one line on the phone; the sheet's font shrinks automatically until
// the longest line fits the available width, and grows back on wider
// screens up to the base size (today's 14px is the ceiling, never
// above). The sheet is monospace, so a line's rendered width scales
// linearly with the font size: measure the widest line once at a
// reference size, then solve for the size that fits.
//
// Floor: the font never goes below SHEET_MIN_FONT_PX. A chart with an
// absurdly long line clamps at the floor and the sheet block keeps its
// contained horizontal scroll (overflow-x: auto in theme.css) for that
// extreme case only.

import { isChordLine } from "./chords";

/** Must match the .sheet font-family in theme.css. */
export const SHEET_FONT_STACK =
  'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Today's sheet size: the ceiling the fit never exceeds. */
export const SHEET_BASE_FONT_PX = 14;

/** Legibility floor: the fit never shrinks the sheet below this. */
export const SHEET_MIN_FONT_PX = 8;

/** Reference size the widest line is measured at. */
export const SHEET_REF_FONT_PX = 100;

/**
 * Measures one line's rendered width in px at a given font size and
 * weight. Injected so the math can be proven offline with a model
 * measurer; the browser uses domSheetMeasurer below.
 */
export type SheetLineMeasurer = (
  line: string,
  fontPx: number,
  weight: 400 | 600,
) => number;

/**
 * The widest rendered line of the sheet at the reference size. Chord
 * lines are measured at weight 600 as well, because SheetView renders
 * the chord tokens at 600; the wider of the two wins so the fit never
 * underestimates a chord line.
 */
export function widestSheetLinePx(
  text: string,
  measure: SheetLineMeasurer,
): number {
  let widest = 0;
  for (const line of text.split("\n")) {
    let w = measure(line, SHEET_REF_FONT_PX, 400);
    if (isChordLine(line)) {
      w = Math.max(w, measure(line, SHEET_REF_FONT_PX, 600));
    }
    if (w > widest) widest = w;
  }
  return widest;
}

/**
 * The font size (px) that makes a line measured widestAtRefPx wide at
 * the reference size fit availWidthPx: base size when it already fits
 * or nothing can be measured, floor when even the floor is not enough.
 * The result is stepped down in 0.05px increments so sub-pixel rounding
 * never leaves the longest line a hair too wide.
 */
export function fitSheetFontPx(
  widestAtRefPx: number,
  availWidthPx: number,
): number {
  if (!(widestAtRefPx > 0) || !(availWidthPx > 0)) return SHEET_BASE_FONT_PX;
  const raw = (SHEET_REF_FONT_PX * availWidthPx) / widestAtRefPx;
  const stepped = Math.floor(raw * 20) / 20;
  return Math.min(
    SHEET_BASE_FONT_PX,
    Math.max(SHEET_MIN_FONT_PX, stepped),
  );
}

// ------------------------------------------------------- browser measurer -

let ruler: HTMLSpanElement | null = null;

/**
 * Browser measurer: an off-screen ruler span in the sheet's own font.
 * Same rendering engine as the <pre> itself, so the widths are the
 * real ones for whatever monospace font the device actually uses.
 */
export function domSheetMeasurer(
  line: string,
  fontPx: number,
  weight: 400 | 600,
): number {
  if (typeof document === "undefined") return line.length * fontPx * 0.6;
  if (!ruler) {
    ruler = document.createElement("span");
    ruler.setAttribute("aria-hidden", "true");
    ruler.style.position = "absolute";
    ruler.style.left = "-99999px";
    ruler.style.top = "0";
    ruler.style.visibility = "hidden";
    ruler.style.whiteSpace = "pre";
    ruler.style.pointerEvents = "none";
    ruler.style.fontFamily = SHEET_FONT_STACK;
    document.body.appendChild(ruler);
  }
  ruler.style.fontSize = `${fontPx}px`;
  ruler.style.fontWeight = String(weight);
  ruler.textContent = line;
  return ruler.getBoundingClientRect().width;
}
