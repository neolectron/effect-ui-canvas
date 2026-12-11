import { Schema } from "effect"

/** An axis-aligned rectangle in surface pixels. */
export const Rect = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})
export type Rect = typeof Rect.Type

export const area = (r: Rect): number => r.width * r.height

export const isEmpty = (r: Rect): boolean => r.width <= 0 || r.height <= 0

export const equals = (a: Rect, b: Rect): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

export const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

export const intersection = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

export const intersects = (a: Rect, b: Rect): boolean => !isEmpty(intersection(a, b))

export const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

export const containsPoint = (r: Rect, x: number, y: number): boolean =>
  x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height

/** The smallest whole-pixel rectangle that covers `r`. */
export const snap = (r: Rect): Rect => {
  const x = Math.floor(r.x)
  const y = Math.floor(r.y)
  return {
    x,
    y,
    width: Math.ceil(r.x + r.width) - x,
    height: Math.ceil(r.y + r.height) - y,
  }
}

/** The pixels a union paints that neither rectangle needed. */
const waste = (a: Rect, b: Rect): number => area(union(a, b)) - area(a) - area(b) + area(intersection(a, b))

/** Joins rectangles, cheapest first, until there are at most `max` and no pair is free to join. */
const agglomerate = (rects: Array<Rect>, max: number): void => {
  while (rects.length > 1) {
    let best = Infinity
    let bi = 0
    let bj = 1
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const cost = waste(rects[i]!, rects[j]!)
        if (cost < best) {
          best = cost
          bi = i
          bj = j
        }
      }
    if (rects.length <= max && best > 0) return
    rects[bi] = union(rects[bi]!, rects[bj]!)
    rects.splice(bj, 1)
  }
}

/**
 * Merges damage into at most `max` rectangles that cover it, clipped to
 * `bounds`. Rectangles are first gathered into a few more than `max`, each
 * joining the one whose area grows least (Slint's partial renderer); then
 * the pair whose union wastes the fewest pixels is joined, again and again,
 * until `max` are left and no join is free (LVGL joins when the union costs
 * no more than both). When the result covers most of the surface, the
 * whole surface is cheaper to repaint in one go.
 */
export const merge = (rects: Iterable<Rect>, bounds: Rect, max: number): Array<Rect> => {
  const working = max * 4
  const out: Array<Rect> = []
  for (const raw of rects) {
    const rect = intersection(snap(raw), bounds)
    if (isEmpty(rect) || out.some((existing) => contains(existing, rect))) continue
    if (out.length < working) {
      out.push(rect)
      continue
    }
    let best = 0
    let growth = Infinity
    for (let i = 0; i < out.length; i++) {
      const grown = area(union(out[i]!, rect)) - area(out[i]!)
      if (grown < growth) {
        growth = grown
        best = i
      }
    }
    out[best] = union(out[best]!, rect)
  }
  agglomerate(out, max)
  const total = out.reduce((sum, r) => sum + area(r), 0)
  return out.length > 0 && total >= area(bounds) * 0.75 ? [bounds] : out
}
