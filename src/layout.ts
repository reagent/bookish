/**
 * Pure page-placement geometry. No PDF dependencies. All coordinates are PDF
 * points with origin at the bottom-left (the pdf-lib convention).
 *
 * Two source pages sit side-by-side on a landscape target sheet: slot 0 = left,
 * slot 1 = right (reading order). Fronts are always upright. Backs are arranged
 * for one of two manual-duplex flips (see `Flip`), so that after the user flips
 * the printed stack, each back page lands physically behind the correct front.
 *
 * Imposition semantics (see imposition.ts): a sheet's back-left page belongs
 * physically behind its front-right page, and vice-versa.
 *  - flip "long"  (flip about the vertical/fold axis): back slot s -> cell s,   no rotation.
 *  - flip "short" (flip about the horizontal axis):     back slot s -> cell 1-s, rotated 180.
 */

export type Flip = "long" | "short";
export type Side = "front" | "back";

export interface Size {
  width: number;
  height: number;
}

/** Placement for pdf-lib `page.drawPage`: anchor, drawn size, rotation (deg). */
export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotate: 0 | 180;
}

/** US Letter, landscape — the default target sheet. */
export const LETTER_LANDSCAPE: Size = { width: 792, height: 612 };

/**
 * Per-edge margins in points, relative to how the page reads upright in the book:
 *  - `inner`  = binding edge, toward the centre fold (a gutter).
 *  - `outer`  = away from the fold.
 *  - `top` / `bottom` as usual.
 */
export interface Margins {
  inner: number;
  outer: number;
  top: number;
  bottom: number;
}

export const NO_MARGINS: Margins = { inner: 0, outer: 0, top: 0, bottom: 0 };

export interface PlaceOpts {
  slot: 0 | 1;
  side: Side;
  flip: Flip;
  sheet: Size;
  source: Size;
  margins: Margins;
}

export function placeSlot(opts: PlaceOpts): Placement {
  const { slot, side, flip, sheet, source, margins } = opts;
  const halfW = sheet.width / 2;

  // 1. Lay the page out upright ("long-flip" frame): slot 0 = left cell, slot 1 =
  //    right cell. Inner margin is the edge toward the centre fold.
  const cellX0 = slot * halfW;
  const leftInset = slot === 0 ? margins.outer : margins.inner;
  const rightInset = slot === 0 ? margins.inner : margins.outer;

  const boxX = cellX0 + leftInset;
  const boxY = margins.bottom;
  const boxW = halfW - leftInset - rightInset;
  const boxH = sheet.height - margins.top - margins.bottom;

  const scale = Math.min(boxW / source.width, boxH / source.height);
  const drawnW = source.width * scale;
  const drawnH = source.height * scale;

  // Centre the page within its margin box.
  let px = boxX + (boxW - drawnW) / 2;
  let py = boxY + (boxH - drawnH) / 2;
  let rotate: 0 | 180 = 0;

  // 2. A short-edge flip is just the whole upright layout rotated 180 about the
  //    sheet centre. This keeps margins (gutter included) consistent after the
  //    physical flip. pdf-lib rotates about (x, y), so anchor at the box's
  //    (now) top-right corner: (W - px, H - py).
  if (side === "back" && flip === "short") {
    px = sheet.width - px;
    py = sheet.height - py;
    rotate = 180;
  }

  return { x: px, y: py, width: drawnW, height: drawnH, rotate };
}
