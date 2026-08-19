import { expect, test, describe } from "bun:test";
import { imposeBook, type Sheet } from "../src/imposition.ts";

describe("imposeBook", () => {
  test("single full 16-page signature matches the saddle-stitch table", () => {
    const sigs = imposeBook(16, 16);
    expect(sigs.length).toBe(1);
    expect(sigs[0]!).toEqual([
      { front: [16, 1], back: [2, 15] },
      { front: [14, 3], back: [4, 13] },
      { front: [12, 5], back: [6, 11] },
      { front: [10, 7], back: [8, 9] },
    ] satisfies Sheet[]);
  });

  test("64 pages -> 4 signatures with j*16 offset applied", () => {
    const sigs = imposeBook(64, 16);
    expect(sigs.length).toBe(4);
    // signature 3 (0-based j=2) is offset by 32
    expect(sigs[2]![0]).toEqual({ front: [48, 33], back: [34, 47] });
    // last signature (j=3) offset by 48, innermost sheet
    expect(sigs[3]![3]).toEqual({ front: [58, 55], back: [56, 57] });
  });

  test("55 pages pads to 64: blanks land on innermost pages of last signature", () => {
    const sigs = imposeBook(55, 16);
    expect(sigs.length).toBe(4);
    // signature 4 (j=3), pages 49..64; anything >55 is blank (null)
    expect(sigs[3]![0]).toEqual({ front: [null, 49], back: [50, null] });
    expect(sigs[3]![1]).toEqual({ front: [null, 51], back: [52, null] });
    expect(sigs[3]![2]).toEqual({ front: [null, 53], back: [54, null] });
    expect(sigs[3]![3]).toEqual({ front: [null, 55], back: [null, null] });
    // earlier signatures are fully populated
    expect(sigs[0]![0]).toEqual({ front: [16, 1], back: [2, 15] });
    expect(sigs[2]![3]).toEqual({ front: [42, 39], back: [40, 41] });
  });

  test("supports a 4-page (single sheet) signature size", () => {
    const sigs = imposeBook(4, 4);
    expect(sigs).toEqual([[{ front: [4, 1], back: [2, 3] }]]);
  });

  test("partial last signature only pads within that signature", () => {
    // 20 pages, 16 per sig -> sig1 full, sig2 covers 17..32 with 21..32 blank
    const sigs = imposeBook(20, 16);
    expect(sigs.length).toBe(2);
    expect(sigs[1]![0]).toEqual({ front: [null, 17], back: [18, null] });
    expect(sigs[1]![1]).toEqual({ front: [null, 19], back: [20, null] });
    expect(sigs[1]![2]).toEqual({ front: [null, null], back: [null, null] });
  });

  test("zero pages yields no signatures", () => {
    expect(imposeBook(0, 16)).toEqual([]);
  });

  test("throws when signature size is not a multiple of 4", () => {
    expect(() => imposeBook(16, 6)).toThrow();
  });

  test("throws on non-positive signature size", () => {
    expect(() => imposeBook(16, 0)).toThrow();
  });
});
