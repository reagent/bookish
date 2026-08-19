import { expect, test, describe } from "bun:test";
import { placeSlot, LETTER_LANDSCAPE, NO_MARGINS, type PlaceOpts } from "../src/layout.ts";

const source = { width: 612, height: 792 }; // letter portrait
const base = {
  sheet: LETTER_LANDSCAPE,
  source,
  margins: NO_MARGINS,
} satisfies Partial<PlaceOpts>;

describe("placeSlot", () => {
  test("scales a portrait page to fill the half-width cell, centred", () => {
    const p = placeSlot({ ...base, slot: 0, side: "front", flip: "long" });
    // scale = min(396/612, 612/792) = 396/612
    expect(p.width).toBeCloseTo(396, 5);
    expect(p.height).toBeCloseTo(792 * (396 / 612), 4); // 512.571...
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.y).toBeCloseTo((612 - 792 * (396 / 612)) / 2, 4);
    expect(p.rotate).toBe(0);
  });

  test("front right slot sits in the right half", () => {
    const p = placeSlot({ ...base, slot: 1, side: "front", flip: "long" });
    expect(p.x).toBeCloseTo(396, 5);
    expect(p.rotate).toBe(0);
  });

  test("long flip: back keeps its cell, upright", () => {
    const front = placeSlot({ ...base, slot: 0, side: "front", flip: "long" });
    const back = placeSlot({ ...base, slot: 0, side: "back", flip: "long" });
    expect(back).toEqual(front);
  });

  test("short flip: back rotates 180 and lands mirrored across the sheet centre", () => {
    const p = placeSlot({ ...base, slot: 0, side: "back", flip: "short" });
    expect(p.rotate).toBe(180);
    const drawnW = 396;
    const drawnH = 792 * (396 / 612);
    // 180 about sheet centre: anchor at (W - px, H - py) of the upright box.
    const px = 0;
    const py = (612 - drawnH) / 2;
    expect(p.x).toBeCloseTo(792 - px, 4);
    expect(p.y).toBeCloseTo(612 - py, 4);
  });

  test("uniform margin shrinks the drawn page", () => {
    const m = { inner: 18, outer: 18, top: 18, bottom: 18 };
    const p = placeSlot({ ...base, margins: m, slot: 0, side: "front", flip: "long" });
    const scale = Math.min((396 - 36) / 612, (612 - 36) / 792);
    expect(p.width).toBeCloseTo(612 * scale, 4);
    expect(p.height).toBeCloseTo(792 * scale, 4);
  });

  test("inner gutter pushes the page away from the fold, per cell side", () => {
    const m = { inner: 72, outer: 0, top: 0, bottom: 0 };
    // left cell: inner edge is on the RIGHT (toward centre fold at x=396)
    const left = placeSlot({ ...base, margins: m, slot: 0, side: "front", flip: "long" });
    // right cell: inner edge is on the LEFT
    const right = placeSlot({ ...base, margins: m, slot: 1, side: "front", flip: "long" });

    // Box width per cell = 396 - 72 = 324; height unconstrained -> width-limited.
    const boxW = 396 - 72;
    const scale = Math.min(boxW / 612, 612 / 792);
    const drawnW = 612 * scale;

    // Left page hugs the left (outer) edge: starts at 0.
    expect(left.x).toBeCloseTo(0 + (boxW - drawnW) / 2, 4);
    // Right page is pushed right by the gutter: box starts at 396 + 72.
    expect(right.x).toBeCloseTo(396 + 72 + (boxW - drawnW) / 2, 4);
  });
});
