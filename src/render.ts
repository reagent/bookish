/**
 * The only module that touches pdf-lib. Turns a source PDF into imposed sheets
 * using the pure ordering (imposition.ts) and geometry (layout.ts).
 */

import { PDFDocument, degrees, type PDFEmbeddedPage } from "pdf-lib";
import { imposeBook, type Sheet, type Slot } from "./imposition.ts";
import {
  placeSlot,
  LETTER_LANDSCAPE,
  NO_MARGINS,
  type Flip,
  type Margins,
  type Side,
  type Size,
} from "./layout.ts";
import { resolveClip, clipSize, type ClipBox, type Ink, type Inset } from "./crop.ts";

export interface ImposeOptions {
  perSignature: number;
  flip: Flip;
  /** Per-edge margins in points. Defaults to none. */
  margins?: Margins;
  /** Target sheet, landscape. Defaults to Letter landscape. */
  sheet?: Size;
  /** One pair of front/back PDFs for the whole book instead of per-signature. */
  combined?: boolean;
  /**
   * Emit sheets last-to-first within each signature, for the chosen side(s).
   * Use when the printer's output stacking reverses order, so the printed stack
   * lands ready to reload/collate without hand-reordering. Many printers reverse
   * the front pass but not the back (or vice-versa), hence the per-side choice.
   */
  reverse?: ReverseSides;
  /** Manual source crop inset (points per edge), trimmed off before scaling. */
  crop?: Inset;
  /** Pre-measured union ink box (top-left origin) to auto-crop the source to. */
  ink?: Ink | null;
  /** Outward padding for the auto-crop ink box, in points (default 2). */
  cropPad?: number;
}

/** Which output side(s) to emit in reversed sheet order. */
export type ReverseSides = "front" | "back" | "both";

/** A named output PDF ready to write to disk. */
export interface OutputFile {
  name: string;
  bytes: Uint8Array;
}

export interface ImposeResult {
  pageCount: number;
  signatureCount: number;
  sheetsPerSignature: number;
  files: OutputFile[];
}

/** Distinct 0-based source page indices used by one side of a set of sheets. */
function sourceIndices(sheets: Sheet[], side: Side): number[] {
  const set = new Set<number>();
  for (const sheet of sheets) {
    for (const slot of sheet[side]) {
      if (slot != null) set.add(slot - 1);
    }
  }
  return [...set];
}

/** Render one side (front or back) of a list of sheets into a PDF. */
async function renderSide(
  srcDoc: PDFDocument,
  sheets: Sheet[],
  side: Side,
  cfg: { flip: Flip; margins: Margins; sheet: Size; source: Size; clip: ClipBox },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const indices = sourceIndices(sheets, side);
  const srcPages = srcDoc.getPages();
  // Embed each needed page clipped to the crop box; the embed's size then equals
  // the cropped region, which is what placeSlot scales into the cell.
  const byIndex = new Map<number, PDFEmbeddedPage>();
  for (const idx of indices) {
    byIndex.set(idx, await doc.embedPage(srcPages[idx]!, cfg.clip));
  }

  for (const sheet of sheets) {
    const page = doc.addPage([cfg.sheet.width, cfg.sheet.height]);
    (sheet[side] as Slot[]).forEach((slot, s) => {
      if (slot == null) return;
      const embed = byIndex.get(slot - 1)!;
      const p = placeSlot({
        slot: s as 0 | 1,
        side,
        flip: cfg.flip,
        sheet: cfg.sheet,
        source: cfg.source,
        margins: cfg.margins,
      });
      page.drawPage(embed, {
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotate: degrees(p.rotate),
      });
    });
  }

  return doc.save();
}

/** Impose an entire source PDF into printable front/back sheets. */
export async function imposePdf(
  srcBytes: Uint8Array,
  opts: ImposeOptions,
): Promise<ImposeResult> {
  const srcDoc = await PDFDocument.load(srcBytes);
  const pageCount = srcDoc.getPageCount();
  if (pageCount === 0) throw new Error("source PDF has no pages");

  const first = srcDoc.getPage(0);
  const pageSize: Size = { width: first.getWidth(), height: first.getHeight() };
  const sheet = opts.sheet ?? LETTER_LANDSCAPE;
  // Crop box: auto (measured ink) and/or manual inset. Source scaled = its size.
  const clip = resolveClip({ size: pageSize, ink: opts.ink, pad: opts.cropPad, inset: opts.crop });
  const source = clipSize(clip);
  const cfg = { flip: opts.flip, margins: opts.margins ?? NO_MARGINS, sheet, source, clip };

  const signatures = imposeBook(pageCount, opts.perSignature);
  const rev = opts.reverse;
  const reverseFront = rev === "front" || rev === "both";
  const reverseBack = rev === "back" || rev === "both";
  // Per-signature sheet order for each side (copy so we never mutate the source).
  const ordered = (sheets: Sheet[], flip: boolean) => (flip ? [...sheets].reverse() : sheets);
  const files: OutputFile[] = [];

  if (opts.combined) {
    const frontAll = signatures.flatMap((s) => ordered(s, reverseFront));
    const backAll = signatures.flatMap((s) => ordered(s, reverseBack));
    files.push(
      { name: "all-fronts.pdf", bytes: await renderSide(srcDoc, frontAll, "front", cfg) },
      { name: "all-backs.pdf", bytes: await renderSide(srcDoc, backAll, "back", cfg) },
    );
  } else {
    for (let j = 0; j < signatures.length; j++) {
      const sheets = signatures[j]!;
      const n = j + 1;
      files.push(
        { name: `sig${n}-front.pdf`, bytes: await renderSide(srcDoc, ordered(sheets, reverseFront), "front", cfg) },
        { name: `sig${n}-back.pdf`, bytes: await renderSide(srcDoc, ordered(sheets, reverseBack), "back", cfg) },
      );
    }
  }

  return {
    pageCount,
    signatureCount: signatures.length,
    sheetsPerSignature: opts.perSignature / 4,
    files,
  };
}
