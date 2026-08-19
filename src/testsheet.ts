/**
 * Calibration generator. Builds a synthetic source PDF whose pages are just big
 * numbers with a "TOP" marker, then runs it through the real imposition pipeline
 * for a single signature. Print the fronts, flip the stack, print the backs, and
 * read off which --flip value (and no upside-down text) lines the numbers up.
 */

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { imposePdf, type ImposeResult, type ReverseSides } from "./render.ts";
import { type Flip, type Size } from "./layout.ts";

const LETTER_PORTRAIT: Size = { width: 612, height: 792 };

async function buildNumberedSource(pages: number, size: Size): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([size.width, size.height]);

    page.drawRectangle({
      x: 18,
      y: 18,
      width: size.width - 36,
      height: size.height - 36,
      borderColor: rgb(0.7, 0.7, 0.7),
      borderWidth: 1,
    });

    // Vector orientation marks (render even without embedded fonts): a solid bar
    // along the TOP edge and a small square in the BOTTOM-LEFT corner. Together
    // they break symmetry, so a 180 rotation or mirror is unmistakable.
    page.drawRectangle({
      x: 40,
      y: size.height - 40,
      width: size.width - 80,
      height: 14,
      color: rgb(0, 0, 0),
    });
    page.drawRectangle({ x: 30, y: 30, width: 26, height: 26, color: rgb(0, 0, 0) });

    const numText = String(i);
    const numSize = 180;
    const numWidth = font.widthOfTextAtSize(numText, numSize);
    page.drawText(numText, {
      x: (size.width - numWidth) / 2,
      y: (size.height - numSize) / 2,
      size: numSize,
      font,
    });

    const topText = "^ TOP";
    const topSize = 28;
    const topWidth = font.widthOfTextAtSize(topText, topSize);
    page.drawText(topText, {
      x: (size.width - topWidth) / 2,
      y: size.height - 70,
      size: topSize,
      font,
    });
  }

  return doc.save();
}

/** Generate one signature of numbered calibration sheets. */
export async function renderTestSheets(opts: {
  perSignature: number;
  flip: Flip;
  reverse?: ReverseSides;
  sheet?: Size;
  source?: Size;
}): Promise<ImposeResult> {
  const source = opts.source ?? LETTER_PORTRAIT;
  const srcBytes = await buildNumberedSource(opts.perSignature, source);
  const result = await imposePdf(srcBytes, {
    perSignature: opts.perSignature,
    flip: opts.flip,
    sheet: opts.sheet,
    reverse: opts.reverse,
  });
  // Rename sig1-* to test-* for clarity.
  for (const f of result.files) {
    f.name = f.name.replace(/^sig1-/, "test-");
  }
  return result;
}
