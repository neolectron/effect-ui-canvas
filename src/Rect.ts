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

/**
 * Merges damage into at most `max` rectangles that cover it, clipped to
 * `bounds`. Each rectangle joins the one whose area grows least (Slint's
 * partial renderer); rectangles whose union costs no more than both apart
 * are merged (LVGL). When the result covers most of the surface, the whole
 * surface is cheaper to repaint in one go.
 */
export const merge = (rects: Iterable<Rect>, bounds: Rect, max: number): Array<Rect> => {
  const out: Array<Rect> = []
  for (const raw of rects) {
    let rect = intersection(snap(raw), bounds)
    if (isEmpty(rect)) continue
    if (out.some((existing) => contains(existing, rect))) continue
    // Absorb neighbours that are cheaper to paint together.
    for (let i = out.length - 1; i >= 0; i--) {
      const joined = union(out[i]!, rect)
      if (area(joined) <= area(out[i]!) + area(rect)) {
        rect = joined
        out.splice(i, 1)
      }
    }
    if (out.length < max) {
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
  const total = out.reduce((sum, r) => sum + area(r), 0)
  return total >= area(bounds) * 0.75 ? (out.length === 0 ? [] : [bounds]) : out
}
