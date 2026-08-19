import { expect, test, describe } from "bun:test";
import {
  unionInk,
  fullClip,
  inkToClip,
  applyInset,
  clipSize,
  resolveClip,
  type Ink,
} from "../src/crop.ts";

const letter = { width: 612, height: 792 };

describe("unionInk", () => {
  test("returns null with no pages", () => {
    expect(unionInk([])).toBeNull();
  });
  test("takes the outer extent across pages", () => {
    const a: Ink = { xMin: 50, yMin: 60, xMax: 500, yMax: 700 };
    const b: Ink = { xMin: 40, yMin: 70, xMax: 480, yMax: 740 };
    expect(unionInk([a, b])).toEqual({ xMin: 40, yMin: 60, xMax: 500, yMax: 740 });
  });
});

describe("inkToClip", () => {
  test("flips top-left ink to a bottom-left clip box, padded and clamped", () => {
    const ink: Ink = { xMin: 50, yMin: 50, xMax: 560, yMax: 740 };
    const box = inkToClip(ink, letter, 2);
    expect(box.left).toBeCloseTo(48, 5);
    expect(box.right).toBeCloseTo(562, 5);
    // top = H - (yMin - pad) = 792 - 48 ; bottom = H - (yMax + pad) = 792 - 742
    expect(box.top).toBeCloseTo(744, 5);
    expect(box.bottom).toBeCloseTo(50, 5);
  });
  test("clamps padding to the page edges", () => {
    const ink: Ink = { xMin: 1, yMin: 1, xMax: 611, yMax: 791 };
    const box = inkToClip(ink, letter, 10);
    expect(box.left).toBe(0);
    expect(box.right).toBe(612);
    expect(box.top).toBe(792);
    expect(box.bottom).toBe(0);
  });
});

describe("applyInset / clipSize", () => {
  test("inset trims each edge inward", () => {
    const box = applyInset(fullClip(letter), { top: 10, right: 20, bottom: 30, left: 40 });
    expect(box).toEqual({ left: 40, bottom: 30, right: 592, top: 782 });
    expect(clipSize(box)).toEqual({ width: 552, height: 752 });
  });
  test("inset never inverts the box", () => {
    const box = applyInset(fullClip(letter), { top: 500, right: 400, bottom: 400, left: 400 });
    expect(box.right).toBeGreaterThanOrEqual(box.left);
    expect(box.top).toBeGreaterThanOrEqual(box.bottom);
  });
});

describe("resolveClip", () => {
  test("full page when no ink and no inset", () => {
    expect(resolveClip({ size: letter })).toEqual(fullClip(letter));
  });
  test("auto ink then manual inset combine", () => {
    const ink: Ink = { xMin: 50, yMin: 50, xMax: 562, yMax: 742 };
    const box = resolveClip({ size: letter, ink, pad: 0, inset: { top: 5, right: 5, bottom: 5, left: 5 } });
    // ink box: left50 right562 top(792-50=742) bottom(792-742=50); then inset 5.
    expect(box).toEqual({ left: 55, bottom: 55, right: 557, top: 737 });
  });
});
