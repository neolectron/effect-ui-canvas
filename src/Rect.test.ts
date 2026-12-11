import { assert, describe, it } from "@effect/vitest"
import * as Rect from "./Rect.ts"

const bounds = { x: 0, y: 0, width: 1000, height: 1000 }
const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

describe("Rect.merge", () => {
  it("keeps disjoint rectangles under the cap as they are", () => {
    assert.deepStrictEqual(Rect.merge([r(0, 0, 10, 10), r(100, 100, 10, 10)], bounds, 4), [
      r(0, 0, 10, 10),
      r(100, 100, 10, 10),
    ])
  })

  it("drops a rectangle inside another, and joins overlapping ones that cost no more together", () => {
    assert.deepStrictEqual(Rect.merge([r(0, 0, 50, 50), r(10, 10, 5, 5)], bounds, 4), [r(0, 0, 50, 50)])
    // Old and new box of an element that moved by a pixel: one rectangle.
    assert.deepStrictEqual(Rect.merge([r(10, 10, 40, 20), r(11, 10, 40, 20)], bounds, 4), [r(10, 10, 41, 20)])
  })

  it("over the cap, merges into the rectangle whose area grows least", () => {
    const merged = Rect.merge([r(0, 0, 10, 10), r(500, 0, 10, 10), r(0, 500, 10, 10), r(520, 0, 10, 10)], bounds, 3)
    assert.deepStrictEqual(merged, [r(0, 0, 10, 10), r(500, 0, 30, 10), r(0, 500, 10, 10)])
  })

  it("clips to the surface, snaps to whole pixels and skips empty rectangles", () => {
    assert.deepStrictEqual(Rect.merge([r(-5, -5, 10.5, 10.2), r(990, 990, 50, 50), r(3, 3, 0, 9)], bounds, 4), [
      r(0, 0, 6, 6),
      r(990, 990, 10, 10),
    ])
  })

  it("repaints the whole surface when the damage covers most of it", () => {
    assert.deepStrictEqual(Rect.merge([r(0, 0, 1000, 400), r(0, 500, 1000, 400)], bounds, 4), [bounds])
    assert.deepStrictEqual(Rect.merge([], bounds, 4), [])
  })

  it("never returns more rectangles than the cap, and covers every input", () => {
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    for (let round = 0; round < 200; round++) {
      const input = Array.from({ length: 1 + Math.floor(random() * 12) }, () =>
        r(
          Math.floor(random() * 900),
          Math.floor(random() * 900),
          1 + Math.floor(random() * 80),
          1 + Math.floor(random() * 80),
        ),
      )
      const max = 1 + Math.floor(random() * 4)
      const out = Rect.merge(input, bounds, max)
      assert.isAtMost(out.length, max)
      for (const rect of input)
        assert.isTrue(
          out.some((o) => Rect.contains(o, rect)),
          "an input escapes the damage",
        )
    }
  })
})
