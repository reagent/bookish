# bookish

Impose a PDF into printable sheets for a hand-bound booklet on a **non-duplex**
printer. Two source pages print side-by-side in landscape; you print all fronts,
flip the stack, print all backs, then fold and nest each signature and sew the
signatures into a book.

## Usage

```sh
# Impose a book: half-letter booklet, 16 pages per signature (default)
bun run src/cli.ts impose "book.pdf" --out out

# One-time flip calibration (see below)
bun run src/cli.ts test --out out-test

bun run src/cli.ts --help
```

Options: `--out DIR`, `--signature N` (multiple of 4), `--flip long|short`,
`--margin PT`, `--inner PT`, `--outer PT`, `--top PT`, `--bottom PT`,
`--auto-crop`, `--crop SPEC`, `--combined`, `--reverse front|back|both`.

Margins are in points (72 = 1"). `--margin` takes a CSS-style shorthand of 1-4
colon-separated values; `--inner` (gutter/fold-side), `--outer`, `--top`,
`--bottom` override individual edges.

### Cropping the source (most text on the page)

A book PDF carries its own page margins, so scaling the whole page into a
half-letter cell stacks those margins on top of yours — the finished text ends
up small. Crop the source first:

- `--auto-crop` measures the text ink with `pdftotext -bbox` (poppler) and crops
  every page to one uniform box, so text stays the same size page-to-page and
  fills the cell. Needs poppler on PATH (`brew install poppler`).
- `--crop SPEC` trims a manual inset — same CSS 1-4 shorthand, but plain
  `top:right:bottom:left` (source-page edges, no fold semantics). Combines with
  `--auto-crop` (auto first, then trim further).

Because auto-crop leaves almost no white, add margins back for the fold gutter
and the printer's unprintable edge:

```sh
bun run src/cli.ts impose "book.pdf" --out out --auto-crop --margin 18:14:18:22
```

On the reference book this widened the printed text from ~330pt to ~392pt in the
396pt cell (~19% bigger) before margins.

```
--margin 36                 all four edges = 36
--margin 40:24              vertical:horizontal (top=bottom=40, inner=outer=24)
--margin 40:24:36           top:horizontal:bottom
--margin 40:24:36:54        top:outer:bottom:inner
--margin 40:24:36:54 --inner 72   shorthand base, then override inner
```

The 4-value order is CSS T-R-B-L with right=outer and left=inner, because a
booklet's fold side is inner (it flips per page), not a fixed left/right. Margins
are defined in reading orientation and stay consistent through the flip, so
`--inner` always adds a binding gutter on the finished page.

`--reverse SIDE` emits that side's sheets last-to-first within each signature —
use it when your printer's output stacking reverses order, so the printed stack
is ready to reload/collate without hand-reordering. Front and back are chosen
independently because many printers reverse one pass but not the other (e.g.
`--reverse front`).

Output is one front + back PDF per signature (`sig1-front.pdf`, `sig1-back.pdf`,
…), or `all-fronts.pdf` + `all-backs.pdf` with `--combined`.

## Printing a signature

1. Print `sigN-front.pdf` (landscape, actual size / 100%, no scaling).
2. Flip the printed stack and re-feed it.
3. Print `sigN-back.pdf` onto the same sheets.
4. Fold each sheet in half and nest the four sheets into a signature.
5. Repeat per signature, then sew the signatures together.

## Flip calibration

Manual duplex depends on how your printer re-feeds a flipped stack. Run
`bookish test` once: it prints numbered sheets with a **top bar** and a
**bottom-left square** as orientation marks. Print the fronts, flip, print the
backs. The `--flip` value is correct when the marks and page numbers stay
upright and the numbers read in order after folding. Use that value for real
runs (`--flip long` is the default).

## Design

- `src/imposition.ts` — pure saddle-stitch page ordering (unit-tested).
- `src/layout.ts` — pure placement geometry + flip transforms (unit-tested).
- `src/render.ts` — the only pdf-lib code: embed + draw pages.
- `src/testsheet.ts` — calibration generator (runs the real pipeline).
- `src/cli.ts` — argument parsing and file output.

Run `bun test` for the ordering and geometry suites.
