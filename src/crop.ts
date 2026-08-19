/**
 * Source cropping. A book PDF usually carries its own page margins, so scaling
 * the *whole* page into a cell double-margins the result. Cropping to the ink
 * (auto) or a manual inset shrinks the effective source so text fills the cell.
 *
 * Pure geometry lives here (unit-tested); `measureInk` shells out to poppler's
 * `pdftotext -bbox` and is the only impure part.
 */

import { type Size } from "./layout.ts";

/** A clip box in PDF user space (origin bottom-left). right>left, top>bottom. */
export interface ClipBox {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

/** Points to trim from each edge of the source page. */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSET: Inset = { top: 0, right: 0, bottom: 0, left: 0 };

/** Text ink extent from `pdftotext -bbox` — top-left origin (y grows downward). */
export interface Ink {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

/** Tightest box containing every page's ink, or null if there is none. */
export function unionInk(inks: Ink[]): Ink | null {
  let u: Ink | null = null;
  for (const k of inks) {
    if (!u) {
      u = { ...k };
    } else {
      u.xMin = Math.min(u.xMin, k.xMin);
      u.yMin = Math.min(u.yMin, k.yMin);
      u.xMax = Math.max(u.xMax, k.xMax);
      u.yMax = Math.max(u.yMax, k.yMax);
    }
  }
  return u;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Whole page as a clip box. */
export function fullClip(size: Size): ClipBox {
  return { left: 0, bottom: 0, right: size.width, top: size.height };
}

/**
 * Convert top-left ink extent to a bottom-left clip box, padded outward by
 * `pad` points and clamped to the page. `pad` keeps descenders/edges from being
 * shaved by measurement rounding.
 */
export function inkToClip(ink: Ink, size: Size, pad: number): ClipBox {
  const left = clamp(ink.xMin - pad, 0, size.width);
  const right = clamp(ink.xMax + pad, 0, size.width);
  // top-left y measures down from the top; flip to bottom-left origin.
  const top = size.height - clamp(ink.yMin - pad, 0, size.height);
  const bottom = size.height - clamp(ink.yMax + pad, 0, size.height);
  return { left, bottom, right, top };
}

/** Trim a clip box further by a per-edge inset (does not go inside-out). */
export function applyInset(box: ClipBox, inset: Inset): ClipBox {
  const left = Math.min(box.left + inset.left, box.right);
  const right = Math.max(box.right - inset.right, left);
  const bottom = Math.min(box.bottom + inset.bottom, box.top);
  const top = Math.max(box.top - inset.top, bottom);
  return { left, bottom, right, top };
}

/** Width/height of a clip box, for feeding source dimensions to placeSlot. */
export function clipSize(box: ClipBox): Size {
  return { width: box.right - box.left, height: box.top - box.bottom };
}

/**
 * Resolve the effective source clip box: start from the ink box (if auto-crop
 * measured any) else the full page, then trim by the manual inset.
 */
export function resolveClip(opts: {
  size: Size;
  ink?: Ink | null;
  pad?: number;
  inset?: Inset;
}): ClipBox {
  const base = opts.ink ? inkToClip(opts.ink, opts.size, opts.pad ?? 2) : fullClip(opts.size);
  return applyInset(base, opts.inset ?? NO_INSET);
}

/**
 * Measure per-page text ink via `pdftotext -bbox`. Text-only (misses pure
 * image/vector pages), which suits text books; throws if poppler is missing.
 */
export async function measureInk(pdfPath: string): Promise<Ink[]> {
  const { $ } = await import("bun");
  let html: string;
  try {
    html = await $`pdftotext -bbox ${pdfPath} -`.text();
  } catch (err) {
    throw new Error(
      "auto-crop needs poppler's `pdftotext` on PATH (brew install poppler): " +
        (err instanceof Error ? err.message : String(err)),
    );
  }
  const inks: Ink[] = [];
  // Each <page ...> block holds <word xMin=".." yMin=".." xMax=".." yMax="..">.
  for (const pageBlock of html.split(/<page\b/).slice(1)) {
    let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
    const re = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pageBlock))) {
      xMin = Math.min(xMin, Number(m[1]));
      yMin = Math.min(yMin, Number(m[2]));
      xMax = Math.max(xMax, Number(m[3]));
      yMax = Math.max(yMax, Number(m[4]));
    }
    if (Number.isFinite(xMin)) inks.push({ xMin, yMin, xMax, yMax });
  }
  return inks;
}
