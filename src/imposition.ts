/**
 * Pure saddle-stitch imposition ordering. No PDF dependencies.
 *
 * A book is padded to a whole number of signatures; each signature is a stack of
 * nested sheets folded together. Sheet slots are 1-based source page numbers, or
 * `null` for a blank (padding). See docs/plan for the derivation.
 */

/** A single slot on a printed sheet: a 1-based source page, or null for blank. */
export type Slot = number | null;

/** One physical sheet: two slots per side, ordered [left, right]. */
export interface Sheet {
  front: [Slot, Slot];
  back: [Slot, Slot];
}

/**
 * Impose a book of `pageCount` pages into signatures of `perSignature` pages.
 *
 * @returns signatures, each an array of sheets ordered outermost -> innermost.
 */
export function imposeBook(pageCount: number, perSignature: number): Sheet[][] {
  if (!Number.isInteger(perSignature) || perSignature <= 0) {
    throw new Error(`signature size must be a positive integer, got ${perSignature}`);
  }
  if (perSignature % 4 !== 0) {
    throw new Error(`signature size must be a multiple of 4, got ${perSignature}`);
  }
  if (pageCount <= 0) return [];

  const signatureCount = Math.ceil(pageCount / perSignature);
  const sheetsPerSig = perSignature / 4;
  const signatures: Sheet[][] = [];

  for (let j = 0; j < signatureCount; j++) {
    const offset = j * perSignature;
    // Map a 1-based within-signature page number to a global source page, or
    // null when it falls beyond the real page count (padding).
    const page = (local: number): Slot => {
      const global = offset + local;
      return global <= pageCount ? global : null;
    };

    const sheets: Sheet[] = [];
    for (let i = 0; i < sheetsPerSig; i++) {
      sheets.push({
        front: [page(perSignature - 2 * i), page(2 * i + 1)],
        back: [page(2 * i + 2), page(perSignature - 1 - 2 * i)],
      });
    }
    signatures.push(sheets);
  }

  return signatures;
}
