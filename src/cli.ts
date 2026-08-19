#!/usr/bin/env bun
/**
 * bookish — impose a PDF into printable sheets for a hand-bound booklet.
 *
 *   bookish impose <input.pdf> [--out DIR] [--signature 16]
 *                              [--flip long|short] [--margin PT] [--combined]
 *   bookish test [--out DIR] [--signature 16] [--flip long|short]
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { imposePdf, type OutputFile, type ReverseSides } from "./render.ts";
import { renderTestSheets } from "./testsheet.ts";
import { type Flip, type Margins } from "./layout.ts";
import { measureInk, unionInk, type Inset } from "./crop.ts";

const HELP = `bookish — booklet imposition for non-duplex printing

Usage:
  bookish impose <input.pdf> [options]   Impose a PDF into front/back sheets
  bookish test [options]                 Numbered calibration sheets

Options:
  --out DIR         Output directory (default: ./out)
  --signature N     Pages per signature, multiple of 4 (default: 16)
  --flip long|short Manual-duplex flip direction (default: long)
  --margin SPEC     Margins in points, CSS-style 1-4 values: "all",
                    "vert:horiz", "top:horiz:bottom", or
                    "top:outer:bottom:inner" (default: 0)
  --inner PT        Inner (gutter/fold-side) margin; overrides --margin
  --outer PT        Outer margin; overrides --margin
  --top PT          Top margin; overrides --margin
  --bottom PT       Bottom margin; overrides --margin
  --auto-crop       Crop source to its text ink (one uniform box, all pages) so
                    the book's own margins don't stack with the sheet margins
  --crop SPEC       Manual source crop, points trimmed per edge, CSS-style 1-4
                    values top:right:bottom:left; combines with --auto-crop
  --combined        Emit all-fronts.pdf + all-backs.pdf instead of per-signature
  --reverse SIDE    Emit sheets last-to-first for front|back|both
                    (use when the printer reverses that pass's output stacking)
  -h, --help        Show this help

Workflow: print the front PDF, flip the stack, print the back PDF onto it, then
fold and nest each signature's sheets. Run 'bookish test' once to discover which
--flip value your printer + flip needs.`;

interface Parsed {
  positionals: string[];
  out: string;
  signature: number;
  flip: Flip;
  marginSpec?: string;
  inner?: number;
  outer?: number;
  top?: number;
  bottom?: number;
  cropSpec?: string;
  autoCrop: boolean;
  combined: boolean;
  reverse?: ReverseSides;
}

function parse(argv: string[]): Parsed {
  const p: Parsed = {
    positionals: [],
    out: "out",
    signature: 16,
    flip: "long",
    autoCrop: false,
    combined: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    switch (a) {
      case "--out": p.out = required(argv, ++i, a); break;
      case "--signature": p.signature = intArg(argv, ++i, a); break;
      case "--margin": p.marginSpec = required(argv, ++i, a); break;
      case "--inner": p.inner = numArg(argv, ++i, a); break;
      case "--outer": p.outer = numArg(argv, ++i, a); break;
      case "--top": p.top = numArg(argv, ++i, a); break;
      case "--bottom": p.bottom = numArg(argv, ++i, a); break;
      case "--flip": p.flip = flipArg(argv, ++i, a); break;
      case "--crop": p.cropSpec = required(argv, ++i, a); break;
      case "--auto-crop": p.autoCrop = true; break;
      case "--combined": p.combined = true; break;
      case "--reverse": p.reverse = reverseArg(argv, ++i, a); break;
      default:
        if (a.startsWith("-")) throw new Error(`unknown option: ${a}`);
        p.positionals.push(a);
    }
  }
  return p;
}

function required(argv: string[], i: number, flag: string): string {
  const v = argv[i];
  if (v === undefined) throw new Error(`${flag} needs a value`);
  return v;
}
function intArg(argv: string[], i: number, flag: string): number {
  const n = Number(required(argv, i, flag));
  if (!Number.isInteger(n)) throw new Error(`${flag} must be an integer`);
  return n;
}
function numArg(argv: string[], i: number, flag: string): number {
  const n = Number(required(argv, i, flag));
  if (!Number.isFinite(n)) throw new Error(`${flag} must be a number`);
  return n;
}
function flipArg(argv: string[], i: number, flag: string): Flip {
  const v = required(argv, i, flag);
  if (v !== "long" && v !== "short") throw new Error(`${flag} must be long or short`);
  return v;
}
function reverseArg(argv: string[], i: number, flag: string): ReverseSides {
  const v = required(argv, i, flag);
  if (v !== "front" && v !== "back" && v !== "both") {
    throw new Error(`${flag} must be front, back, or both`);
  }
  return v;
}

/**
 * Parse a CSS-style 1-4 value shorthand into [top, right, bottom, left]:
 *   1 = all, 2 = vert:horiz, 3 = top:horiz:bottom, 4 = top:right:bottom:left.
 */
function parseBoxSpec(spec: string, flag: string): [number, number, number, number] {
  const parts = spec.split(":").map((s) => {
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`${flag} values must be numbers: ${spec}`);
    return n;
  });
  switch (parts.length) {
    case 1: { const [v] = parts as [number]; return [v, v, v, v]; }
    case 2: { const [v, h] = parts as [number, number]; return [v, h, v, h]; }
    case 3: { const [t, h, b] = parts as [number, number, number]; return [t, h, b, h]; }
    case 4: return parts as [number, number, number, number];
    default: throw new Error(`${flag} takes 1 to 4 colon-separated values`);
  }
}

/**
 * `--margin` shorthand. The 4-value order is top:outer:bottom:inner (CSS T-R-B-L,
 * with right=outer, left=inner, since a booklet's fold side is inner, not a
 * fixed left/right).
 */
function parseMarginSpec(spec: string): Margins {
  const [top, outer, bottom, inner] = parseBoxSpec(spec, "--margin");
  return { top, outer, bottom, inner };
}

/** `--crop` shorthand: plain source-page edges, top:right:bottom:left. */
function parseCropSpec(spec: string): Inset {
  const [top, right, bottom, left] = parseBoxSpec(spec, "--crop");
  return { top, right, bottom, left };
}

/** Per-edge margins: the --margin shorthand as a base, then per-edge overrides. */
function marginsFrom(p: Parsed): Margins {
  const base = p.marginSpec ? parseMarginSpec(p.marginSpec) : { inner: 0, outer: 0, top: 0, bottom: 0 };
  return {
    inner: p.inner ?? base.inner,
    outer: p.outer ?? base.outer,
    top: p.top ?? base.top,
    bottom: p.bottom ?? base.bottom,
  };
}

async function writeAll(dir: string, files: OutputFile[]): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const f of files) {
    await writeFile(join(dir, f.name), f.bytes);
    console.log(`  ${join(dir, f.name)}`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    console.log(HELP);
    return;
  }

  const [command, ...rest] = argv;
  const opts = parse(rest);

  if (command === "impose") {
    const input = opts.positionals[0];
    if (!input) throw new Error("impose requires an input PDF path");
    const srcBytes = new Uint8Array(await readFile(input));
    const crop = opts.cropSpec ? parseCropSpec(opts.cropSpec) : undefined;
    let ink = undefined;
    if (opts.autoCrop) {
      const inks = await measureInk(input);
      ink = unionInk(inks);
      if (ink) {
        console.log(
          `Auto-crop ink box: x ${ink.xMin.toFixed(0)}-${ink.xMax.toFixed(0)}, ` +
            `y ${ink.yMin.toFixed(0)}-${ink.yMax.toFixed(0)} (top-left origin)`,
        );
      } else {
        console.log("Auto-crop: no text found; using full page.");
      }
    }
    const result = await imposePdf(srcBytes, {
      perSignature: opts.signature,
      flip: opts.flip,
      margins: marginsFrom(opts),
      crop,
      ink,
      combined: opts.combined,
      reverse: opts.reverse,
    });
    console.log(
      `Imposed ${result.pageCount} pages -> ${result.signatureCount} signature(s) ` +
        `of ${result.sheetsPerSignature} sheet(s), flip=${opts.flip}:`,
    );
    await writeAll(opts.out, result.files);
    return;
  }

  if (command === "test") {
    const result = await renderTestSheets({
      perSignature: opts.signature,
      flip: opts.flip,
      reverse: opts.reverse,
    });
    console.log(
      `Calibration sheets for a ${opts.signature}-page signature, flip=${opts.flip}:`,
    );
    await writeAll(opts.out, result.files);
    console.log(
      "Print test-front.pdf, flip the stack, print test-back.pdf onto it, then " +
        "fold: numbers should read in order and never be upside down.",
    );
    return;
  }

  throw new Error(`unknown command: ${command} (try --help)`);
}

main().catch((err) => {
  console.error(`error: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
