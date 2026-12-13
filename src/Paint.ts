import { Edge } from "yoga-layout"
import type { Context2D, Gradient, Surface } from "./Graphics.ts"
import * as Rect from "./Rect.ts"
import type {
  Background,
  Bitmap,
  BoxShadow,
  LinearGradient,
  LineStyle,
  Position,
  RadialGradient,
  Radius,
  TextShadow,
} from "./Style.ts"
import * as TextLayout from "./TextLayout.ts"
import { clips, type Element, inheritedShows, shows, stacked } from "./Tree.ts"

/** The box less its border and padding. */
const contentOf = (element: Element, box: Rect.Rect): Rect.Rect => {
  const y = element.yoga
  const left = y.getComputedBorder(Edge.Left) + y.getComputedPadding(Edge.Left)
  const top = y.getComputedBorder(Edge.Top) + y.getComputedPadding(Edge.Top)
  const right = y.getComputedBorder(Edge.Right) + y.getComputedPadding(Edge.Right)
  const bottom = y.getComputedBorder(Edge.Bottom) + y.getComputedPadding(Edge.Bottom)
  return {
    x: box.x + left,
    y: box.y + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top - bottom),
  }
}

/** Radii of the four corners: top-left, top-right, bottom-right, bottom-left. */
export type Corners = readonly [number, number, number, number]

/** Each corner's radius as CSS resolves `borderRadius` (1 to 4 values) and the corners' own properties, which win. */
const square: Corners = [0, 0, 0, 0]

export const radiiOf = (style: Readonly<Record<string, unknown>>): Corners => {
  const r = style.borderRadius as Radius | undefined
  if (
    r === undefined &&
    style.borderTopLeftRadius === undefined &&
    style.borderTopRightRadius === undefined &&
    style.borderBottomRightRadius === undefined &&
    style.borderBottomLeftRadius === undefined
  )
    return square
  const all: Corners =
    r === undefined
      ? [0, 0, 0, 0]
      : typeof r === "number"
        ? [r, r, r, r]
        : r.length === 2
          ? [r[0], r[1], r[0], r[1]]
          : r.length === 3
            ? [r[0], r[1], r[2], r[1]]
            : r
  return [
    (style.borderTopLeftRadius as number | undefined) ?? all[0],
    (style.borderTopRightRadius as number | undefined) ?? all[1],
    (style.borderBottomRightRadius as number | undefined) ?? all[2],
    (style.borderBottomLeftRadius as number | undefined) ?? all[3],
  ]
}

const isRounded = (radii: Corners) => radii[0] > 0 || radii[1] > 0 || radii[2] > 0 || radii[3] > 0

/** The radii `r` uses: scaled down together until no two corners overlap on a side, as CSS does. */
const fit = (r: Rect.Rect, radii: Corners): Corners => {
  const [tl, tr, br, bl] = radii.map((v) => Math.max(0, v)) as unknown as Corners
  if (tl === tr && tr === br && br === bl) {
    const v = Math.min(tl, r.width / 2, r.height / 2)
    return [v, v, v, v]
  }
  let f = 1
  const side = (length: number, a: number, b: number) => {
    if (a + b > length) f = Math.min(f, length / (a + b))
  }
  side(r.width, tl, tr)
  side(r.height, tr, br)
  side(r.width, br, bl)
  side(r.height, bl, tl)
  return [tl * f, tr * f, br * f, bl * f]
}

/** Adds the outline of `r` with its corners to the current path. */
const trace = (ctx: Context2D, r: Rect.Rect, radii: Corners) => {
  if (!isRounded(radii) || r.width <= 0 || r.height <= 0) {
    ctx.rect(r.x, r.y, Math.max(0, r.width), Math.max(0, r.height))
    return
  }
  const [tl, tr, br, bl] = fit(r, radii)
  ctx.roundRect(r.x, r.y, r.width, r.height, tl === tr && tr === br && br === bl ? tl : [tl, tr, br, bl])
}

const shape = (ctx: Context2D, r: Rect.Rect, radii: Corners) => {
  ctx.beginPath()
  trace(ctx, r, radii)
}

const grow = (r: Rect.Rect, by: number): Rect.Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: Math.max(0, r.width + 2 * by),
  height: Math.max(0, r.height + 2 * by),
})

/** A point of the box along one axis: pixels, or a percentage of `length`. */
const along = (p: Position, length: number): number =>
  typeof p === "number" ? p : (Number.parseFloat(p) / 100) * length

const addStops = (out: Gradient, stops: ReadonlyArray<readonly [number, string]>) => {
  for (const [offset, color] of stops) out.addColorStop(Math.min(1, Math.max(0, offset)), color)
  return out
}

const linear = (ctx: Context2D, g: LinearGradient, r: Rect.Rect) => {
  // CSS angles: 0deg points up, 90deg right; the line spans the box's projection on it.
  const rad = (g.angle * Math.PI) / 180
  const dx = Math.sin(rad)
  const dy = -Math.cos(rad)
  const half = (Math.abs(r.width * dx) + Math.abs(r.height * dy)) / 2
  const cx = r.x + r.width / 2
  const cy = r.y + r.height / 2
  return addStops(ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half), g.stops)
}

/** The radii of a radial gradient's ending shape, centred at `cx`, `cy` in `r`, as CSS sizes it. */
const radialSize = (g: RadialGradient, r: Rect.Rect, cx: number, cy: number): readonly [number, number] => {
  const size = g.size ?? "farthest-corner"
  if (typeof size === "number") return [size, size]
  const dx = [Math.abs(cx - r.x), Math.abs(r.x + r.width - cx)] as const
  const dy = [Math.abs(cy - r.y), Math.abs(r.y + r.height - cy)] as const
  const closest = size.startsWith("closest")
  const pick = closest ? Math.min : Math.max
  const circle = g.shape === "circle"
  if (size.endsWith("side")) {
    if (circle) {
      const v = pick(dx[0], dx[1], dy[0], dy[1])
      return [v, v]
    }
    return [pick(dx[0], dx[1]), pick(dy[0], dy[1])]
  }
  // A corner: the closest or farthest one from the centre.
  const corners = [
    [dx[0], dy[0]],
    [dx[1], dy[0]],
    [dx[1], dy[1]],
    [dx[0], dy[1]],
  ] as const
  let [kx, ky] = corners[0]
  for (const [x, y] of corners)
    if (closest ? Math.hypot(x, y) < Math.hypot(kx, ky) : Math.hypot(x, y) > Math.hypot(kx, ky)) [kx, ky] = [x, y]
  if (circle) {
    const v = Math.hypot(kx, ky)
    return [v, v]
  }
  // An ellipse keeps the aspect ratio the side keyword would give it, and passes through the corner.
  const sx = pick(dx[0], dx[1])
  const sy = pick(dy[0], dy[1])
  const ratio = sx > 0 && sy > 0 ? sx / sy : 1
  const rx = Math.hypot(kx, ky * ratio)
  return [rx, rx / ratio]
}

/** Fills the current path with the background: a colour, or a gradient spanning `r`. */
const fillBackground = (ctx: Context2D, background: Background, r: Rect.Rect) => {
  if (typeof background === "string") {
    ctx.fillStyle = background
    ctx.fill()
    return
  }
  if (!("type" in background)) {
    ctx.fillStyle = linear(ctx, background, r)
    ctx.fill()
    return
  }
  const [px, py] = background.at ?? ["50%", "50%"]
  const cx = r.x + along(px, r.width)
  const cy = r.y + along(py, r.height)
  if (background.type === "conic") {
    // CSS turns from the top, the canvas from the right: both clockwise.
    const from = (((background.from ?? 0) - 90) * Math.PI) / 180
    ctx.fillStyle = addStops(ctx.createConicGradient(from, cx, cy), background.stops)
    ctx.fill()
    return
  }
  // A radial gradient of radius 1 around the origin, scaled to the ending shape; the path was traced before the scale.
  const [rx, ry] = radialSize(background, r, cx, cy)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(Math.max(rx, 0.01), Math.max(ry, 0.01))
  ctx.fillStyle = addStops(ctx.createRadialGradient(0, 0, 0, 0, 0, 1), background.stops)
  ctx.fill()
  ctx.restore()
}

/** Dashes and dots for a stroke `width` wide: dashes 3 × as long as wide with gaps as long, round dots a width apart. */
const dash = (ctx: Context2D, style: LineStyle | undefined, width: number) => {
  if (style === "dashed") ctx.setLineDash([3 * width, 3 * width])
  else if (style === "dotted") {
    ctx.setLineDash([0, 2 * width])
    ctx.lineCap = "round"
  }
}

/**
 * A corner's radius once a shadow spreads its shape by `by` (negative:
 * shrinks it), as CSS: the spread is added, floored at zero, but a radius
 * smaller than a growing spread grows less, so small radii stay sharp.
 */
const spreadCorner = (radius: number, by: number): number => {
  if (radius <= 0) return 0
  if (by > 0 && radius < by) return radius + by * (1 + (radius / by - 1) ** 3)
  return Math.max(0, radius + by)
}

const shadowsOf = (style: Readonly<Record<string, unknown>>) =>
  (style.boxShadow as ReadonlyArray<BoxShadow> | undefined) ?? []

const textShadowsOf = (style: Readonly<Record<string, unknown>>) =>
  (style.textShadow as ReadonlyArray<TextShadow> | undefined) ?? []

/** How far a shadow's blur reaches past its shape: Skia's reaches 1.5 × the blur radius at most (measured); twice is kept. */
const blurReach = (blur: number | undefined) => 2 * Math.max(0, blur ?? 0)

/**
 * Casts the shadow of the current shape, which `draw` traces `far` pixels to
 * the left: the shape lands outside the clip and only its shadow, shifted
 * back by `far`, shows. That's how a spread shape, or a ring for an inset
 * shadow, casts a shadow without painting itself.
 */
const cast = (
  ctx: Context2D,
  shadow: {
    readonly offsetX: number
    readonly offsetY: number
    readonly blur?: number | undefined
    readonly color: string
  },
  far: number,
  draw: () => void,
) => {
  ctx.save()
  ctx.shadowColor = shadow.color
  ctx.shadowBlur = Math.max(0, shadow.blur ?? 0)
  ctx.shadowOffsetX = shadow.offsetX + far
  ctx.shadowOffsetY = shadow.offsetY
  ctx.fillStyle = "#000000"
  draw()
  ctx.restore()
}

/** Outer shadows, the last first, around the box only: CSS clips them out of the border box. */
const outerShadows = (ctx: Context2D, box: Rect.Rect, radii: Corners, shadows: ReadonlyArray<BoxShadow>) => {
  const outer = shadows.filter((s) => s.inset !== true)
  if (outer.length === 0) return
  const reach = Math.max(
    ...outer.map((s) => Math.abs(s.spread ?? 0) + blurReach(s.blur) + Math.abs(s.offsetX) + Math.abs(s.offsetY)),
  )
  ctx.save()
  ctx.beginPath()
  trace(ctx, grow(box, reach + 1), [0, 0, 0, 0])
  trace(ctx, box, radii)
  ctx.clip("evenodd")
  const used = fit(box, radii)
  for (let i = outer.length - 1; i >= 0; i--) {
    const s = outer[i]!
    const spread = s.spread ?? 0
    const r = grow(box, spread)
    const far = Math.ceil(r.width + 2 * reach) + 2
    cast(ctx, s, far, () => {
      ctx.beginPath()
      trace(ctx, { ...r, x: r.x - far }, used.map((v) => spreadCorner(v, spread)) as unknown as Corners)
      ctx.fill()
    })
  }
  ctx.restore()
}

/** Inset shadows, the last first, inside the padding box: the shadow a ring around it casts inwards. */
const innerShadows = (ctx: Context2D, padding: Rect.Rect, radii: Corners, shadows: ReadonlyArray<BoxShadow>) => {
  const inner = shadows.filter((s) => s.inset === true)
  if (inner.length === 0 || padding.width <= 0 || padding.height <= 0) return
  ctx.save()
  shape(ctx, padding, radii)
  ctx.clip()
  for (let i = inner.length - 1; i >= 0; i--) {
    const s = inner[i]!
    const spread = s.spread ?? 0
    const reach = Math.abs(spread) + blurReach(s.blur) + Math.abs(s.offsetX) + Math.abs(s.offsetY) + 1
    const outside = grow(padding, reach)
    const hole = grow(padding, -spread)
    const far = Math.ceil(outside.width + 2 * reach) + 2
    cast(ctx, s, far, () => {
      ctx.beginPath()
      trace(ctx, { ...outside, x: outside.x - far }, [0, 0, 0, 0])
      if (hole.width > 0 && hole.height > 0)
        trace(ctx, { ...hole, x: hole.x - far }, radii.map((v) => spreadCorner(v, -spread)) as unknown as Corners)
      ctx.fill("evenodd")
    })
  }
  ctx.restore()
}

/** The outline: its width, colour, style and offset, when it is drawn. */
const outlineOf = (style: Readonly<Record<string, unknown>>) => {
  const width = (style.outlineWidth as number | undefined) ?? 0
  const color = style.outlineColor as string | undefined
  if (width <= 0 || color === undefined) return undefined
  return {
    width,
    color,
    style: style.outlineStyle as LineStyle | undefined,
    offset: (style.outlineOffset as number | undefined) ?? 0,
  }
}

/**
 * Where text decorations of a font are, from its metrics and the line's
 * alphabetic baseline: the underline a third of the descent below the
 * baseline, the line-through in the baseline of the x-height, both
 * `fontSize / 14` thick (at least a pixel).
 */
const decorationOf = (ctx: Context2D, style: Readonly<Record<string, unknown>>, baseline: number) => {
  const decoration = style.textDecoration
  if (decoration !== "underline" && decoration !== "line-through") return undefined
  const x = ctx.measureText("x")
  const thickness = Math.max(1, Math.round(TextLayout.fontSizeOf(style) / 14))
  const center =
    decoration === "underline"
      ? baseline + (x.fontBoundingBoxDescent + x.alphabeticBaseline) / 3 + thickness / 2
      : baseline - (x.actualBoundingBoxAscent - x.alphabeticBaseline) / 2
  // Whole pixels: a fractional edge would blend differently under a clip.
  return { top: Math.round(center - thickness / 2), thickness, over: decoration === "line-through" }
}

/**
 * How far text decorations can reach past the line box of `lineHeight`,
 * above and below, for any font: no font puts its alphabetic baseline more
 * than half an em below the baseline of the line, or its descent past half an
 * em more.
 */
const decorationReach = (style: Readonly<Record<string, unknown>>) => {
  const decoration = style.textDecoration
  if (decoration !== "underline" && decoration !== "line-through") return { top: 0, bottom: 0 }
  const size = TextLayout.fontSizeOf(style)
  const half = TextLayout.lineHeightOf(style) / 2
  const thickness = Math.max(1, Math.round(size / 14))
  return {
    top: decoration === "line-through" ? Math.max(0, size / 2 + thickness - half) : 0,
    bottom: Math.max(0, 0.75 * size + 2 * thickness - half),
  }
}

/**
 * The area the element's own paint covers when its box is `box`: the box,
 * grown by its outer shadows (offset, spread and twice the blur), its
 * outline (offset and width), and for text, its decorations and shadows.
 * Whole pixels. Every element paints only inside it: it is what an element
 * damages, and what its bitmap holds.
 */
export const paintBounds = (element: Element, box: Rect.Rect): Rect.Rect => {
  const style = element.style
  if (
    style.boxShadow === undefined &&
    style.outlineWidth === undefined &&
    style.textDecoration === undefined &&
    style.textShadow === undefined
  )
    return box
  let top = 0
  let right = 0
  let bottom = 0
  let left = 0
  const reach = (t: number, r: number, b: number, l: number) => {
    top = Math.max(top, t)
    right = Math.max(right, r)
    bottom = Math.max(bottom, b)
    left = Math.max(left, l)
  }
  for (const s of shadowsOf(style))
    if (s.inset !== true) {
      const e = (s.spread ?? 0) + blurReach(s.blur)
      reach(e - s.offsetY, e + s.offsetX, e + s.offsetY, e - s.offsetX)
    }
  const outline = outlineOf(style)
  if (outline !== undefined) {
    const e = outline.offset + outline.width
    reach(e, e, e, e)
  }
  if (element.tag === "text") {
    const decoration = decorationReach(style)
    reach(decoration.top, 0, decoration.bottom, 0)
    for (const s of textShadowsOf(style)) {
      const e = blurReach(s.blur)
      reach(decoration.top + e - s.offsetY, e + s.offsetX, decoration.bottom + e + s.offsetY, e - s.offsetX)
    }
  }
  if (top === 0 && right === 0 && bottom === 0 && left === 0) return box
  const t = Math.ceil(top)
  const l = Math.ceil(left)
  return {
    x: box.x - l,
    y: box.y - t,
    width: box.width + l + Math.ceil(right),
    height: box.height + t + Math.ceil(bottom),
  }
}

/**
 * How far below the top of its line box a line's alphabetic baseline is, as
 * CSS places it: the font's ascent and descent (whole pixels, as Chromium
 * rounds them) centred in the line box, the half-leading split above and
 * below (the half above rounded down), then the ascent.
 */
const leadingOf = (ctx: Context2D, lineHeight: number): number => {
  const m = ctx.measureText("")
  const ascent = Math.round(m.fontBoundingBoxAscent)
  const descent = Math.round(m.fontBoundingBoxDescent)
  return Math.floor((lineHeight - (ascent + descent)) / 2) + ascent
}

/**
 * Paints the lines from the top of the content, each aligned within its
 * width: their shadows, an underline, the glyphs (inside the box, and its
 * corners), a line-through.
 */
const paintText = (ctx: Context2D, element: Element, box: Rect.Rect, content: Rect.Rect, radii: Corners) => {
  const style = element.style
  const { lines } = TextLayout.lines(element, content.width, ctx)
  if (lines.length === 0) return
  const lineHeight = TextLayout.lineHeightOf(style)
  ctx.font = TextLayout.fontOf(style)
  ctx.letterSpacing = `${TextLayout.letterSpacingOf(style)}px`
  const color = (style.color as string | undefined) ?? "black"
  ctx.textBaseline = "alphabetic"
  ctx.textAlign = "left"
  const align = (style.textAlign as string | undefined) ?? "left"
  const lead = leadingOf(ctx, lineHeight)
  const placed = lines.map((line, i) => {
    const room = content.width - line.width
    const x = content.x + (align === "center" ? room / 2 : align === "right" ? room : 0)
    const baseline = content.y + i * lineHeight + lead
    const decoration = content.y + i * lineHeight < box.y + box.height ? decorationOf(ctx, style, baseline) : undefined
    // As wide as the line, and no wider than the box.
    const x0 = Math.max(box.x, Math.round(x))
    const x1 = Math.min(box.x + box.width, Math.round(x + line.width))
    return { line, x, baseline, decoration, x0, x1 }
  })
  const decorate = (over: boolean, dx: number) => {
    ctx.fillStyle = (style.textDecorationColor as string | undefined) ?? color
    for (const { decoration, x0, x1 } of placed)
      if (decoration !== undefined && decoration.over === over && x1 > x0)
        ctx.fillRect(x0 - dx, decoration.top, x1 - x0, decoration.thickness)
  }
  const shadows = textShadowsOf(style)
  if (shadows.length > 0) {
    const reach = Math.max(...shadows.map((s) => blurReach(s.blur) + Math.abs(s.offsetX) + Math.abs(s.offsetY)))
    const far = Math.ceil(box.width + 2 * reach + 4 * TextLayout.fontSizeOf(style)) + 2
    for (let i = shadows.length - 1; i >= 0; i--)
      cast(ctx, shadows[i]!, far, () => {
        ctx.fillStyle = color
        for (const { line, x, baseline } of placed) ctx.fillText(line.text, x - far, baseline)
        decorate(false, far)
        decorate(true, far)
      })
  }
  decorate(false, 0)
  // The glyphs stay in the box and its corners. Without decorations or shadows the paint bounds are the box,
  // which the caller has already clipped to.
  const own = shadows.length > 0 || placed.some((p) => p.decoration !== undefined) || isRounded(radii)
  if (own) {
    ctx.save()
    clipTo(ctx, box)
    if (isRounded(radii)) {
      shape(ctx, box, radii)
      ctx.clip()
    }
  }
  ctx.fillStyle = color
  for (const { line, x, baseline } of placed) ctx.fillText(line.text, x, baseline)
  if (own) ctx.restore()
  decorate(true, 0)
}

const paintImage = (ctx: Context2D, element: Element, content: Rect.Rect) => {
  const image = element.bitmap
  if (image === undefined || image.width === 0 || image.height === 0) return
  const fit = element.style.fit ?? "contain"
  if (fit === "fill") {
    ctx.drawImage(image, 0, 0, image.width, image.height, content.x, content.y, content.width, content.height)
    return
  }
  const scale = (fit === "cover" ? Math.max : Math.min)(content.width / image.width, content.height / image.height)
  const w = image.width * scale
  const h = image.height * scale
  const [px, py] = (element.style.objectPosition as readonly [Position, Position] | undefined) ?? ["50%", "50%"]
  ctx.drawImage(
    image,
    0,
    0,
    image.width,
    image.height,
    content.x + along(px, content.width - w),
    content.y + along(py, content.height - h),
    w,
    h,
  )
}

const paintPath = (ctx: Context2D, element: Element, content: Rect.Rect) => {
  const path = element.path
  if (path === undefined) return
  const style = element.style
  const [vx, vy, vw, vh] = (style.viewBox as readonly [number, number, number, number] | undefined) ?? [
    0,
    0,
    content.width,
    content.height,
  ]
  const scale = vw > 0 && vh > 0 ? Math.min(content.width / vw, content.height / vh) : 1
  ctx.translate(content.x + (content.width - vw * scale) / 2, content.y + (content.height - vh * scale) / 2)
  ctx.scale(scale, scale)
  ctx.translate(-vx, -vy)
  // `"none"`, as SVG: nothing. The canvas would ignore it and keep the last colour, black.
  if (style.fill !== undefined && style.fill !== "none") {
    ctx.fillStyle = style.fill
    ctx.fill(path)
  }
  if (style.stroke !== undefined && style.stroke !== "none") {
    ctx.strokeStyle = style.stroke
    ctx.lineWidth = (style.strokeWidth as number | undefined) ?? 1
    ctx.lineCap = (style.lineCap as string | undefined) ?? "butt"
    ctx.lineJoin = (style.lineJoin as string | undefined) ?? "miter"
    ctx.stroke(path)
  }
}

/** Strokes a line `width` wide along the inside of `r`'s edge, with its corners: a border or an outline. */
const strokeEdge = (
  ctx: Context2D,
  r: Rect.Rect,
  radii: Corners,
  width: number,
  color: string,
  style: LineStyle | undefined,
) => {
  const inset = width / 2
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  dash(ctx, style, width)
  shape(
    ctx,
    { x: r.x + inset, y: r.y + inset, width: r.width - width, height: r.height - width },
    fit(r, radii).map((v) => Math.max(0, v - inset)) as unknown as Corners,
  )
  ctx.stroke()
  ctx.restore()
}

/**
 * Paints what the element itself shows, back to front: outer shadows,
 * background, inset shadows, border, outline, then its text, image or path
 * inside the box and its corners. Nothing reaches past its paint bounds.
 */
const paintOwn = (ctx: Context2D, element: Element, box: Rect.Rect) => {
  const style = element.style
  const radii = radiiOf(style)
  const shadows = shadowsOf(style)
  if (shadows.length > 0) outerShadows(ctx, box, radii, shadows)
  const background = style.background as Background | undefined
  if (background !== undefined) {
    shape(ctx, box, radii)
    fillBackground(ctx, background, box)
  }
  const border = (style.borderWidth as number | undefined) ?? 0
  if (shadows.length > 0) {
    const padding = grow(box, -border)
    innerShadows(ctx, padding, fit(box, radii).map((v) => Math.max(0, v - border)) as unknown as Corners, shadows)
  }
  if (border > 0 && style.borderColor !== undefined)
    strokeEdge(ctx, box, radii, border, style.borderColor as string, style.borderStyle as LineStyle | undefined)
  const outline = outlineOf(style)
  if (outline !== undefined) {
    // Its outer edge is `offset + width` past the box; rounded corners grow with it, square ones stay square.
    const reach = outline.offset + outline.width
    const corners = fit(box, radii).map((v) => (v > 0 ? Math.max(0, v + reach) : 0)) as unknown as Corners
    strokeEdge(ctx, grow(box, reach), corners, outline.width, outline.color, outline.style)
  }
  if (element.tag === "box") return
  const content = contentOf(element, box)
  if (element.tag === "text") {
    paintText(ctx, element, box, content, radii)
    return
  }
  // Rounded images and paths stay inside the rounded box.
  ctx.save()
  clipTo(ctx, box)
  if (isRounded(radii)) {
    shape(ctx, box, radii)
    ctx.clip()
  }
  if (element.tag === "image") paintImage(ctx, element, content)
  else if (element.tag === "path") paintPath(ctx, element, content)
  ctx.restore()
}

function clipTo(ctx: Context2D, r: Rect.Rect) {
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.width, r.height)
  ctx.clip()
}

/** The padding box and its corners (less the border) of an element that hides its overflow: where CSS shows its children. */
const overflowShape = (element: Element, box: Rect.Rect) => {
  const border = (element.style.borderWidth as number | undefined) ?? 0
  const radii = radiiOf(element.style)
  return {
    padding: grow(box, -border),
    radii: isRounded(radii) ? (fit(box, radii).map((v) => Math.max(0, v - border)) as unknown as Corners) : square,
    border,
  }
}

/**
 * Whether the element's overflow clip is a plain whole-pixel rectangle. A
 * rounded one, or one inset by a fractional border, is anti-aliased, and
 * Skia's anti-aliased clip blends its edge differently depending on where
 * another clip cuts it (by up to 35 levels at a corner, measured): such a
 * clip is a mask, rastered once and blitted on whole pixels.
 */
const plainOverflow = (element: Element): boolean =>
  !isRounded(radiiOf(element.style)) && Number.isInteger((element.style.borderWidth as number | undefined) ?? 0)

/** The element's overflow clip as an opaque mask the size of its box, kept with the element until its shape changes. */
const maskOf = (make: Raster["make"], element: Element, box: Rect.Rect): Surface => {
  const { padding, radii } = overflowShape(element, box)
  const key = `${box.width} ${box.height} ${padding.x - box.x} ${radii.join(" ")}`
  if (element.clipMask?.key === key) return element.clipMask.surface
  const surface = make(box.width, box.height)
  if (padding.width > 0 && padding.height > 0) {
    shape(surface.context, { ...padding, x: padding.x - box.x, y: padding.y - box.y }, radii)
    surface.context.fillStyle = "#000000"
    surface.context.fill()
  }
  element.clipMask = { key, surface }
  return surface
}

/** Scratch surfaces, one per depth of nested masked clips, reused between repaints. */
const scratches = new WeakMap<Raster["make"], Array<Surface>>()

const scratchOf = (make: Raster["make"], depth: number, width: number, height: number): Surface => {
  let pool = scratches.get(make)
  if (pool === undefined) scratches.set(make, (pool = []))
  const have = pool[depth]
  if (have !== undefined && have.width >= width && have.height >= height) return have
  const surface = make(Math.max(width, have?.width ?? 0), Math.max(height, have?.height ?? 0))
  pool[depth] = surface
  return surface
}

/**
 * Paints `area` (whole pixels) through the overflow clips of `clippers`: a
 * plain one clips directly. Masked ones get the paint on a scratch surface
 * covering their boxes, cut by each whole mask with a `destination-in` blit,
 * then the part in `area` is blitted over. The masks are always blitted
 * whole, at the same place: Skia's `destination-in` rounds a pixel
 * differently depending on the run it's blitted in (by up to 4 levels,
 * measured), so a blit cut to `area` would not paint the same under any cut.
 */
const throughClips = (
  ctx: Context2D,
  area: Rect.Rect,
  clippers: ReadonlyArray<Element>,
  raster: Raster,
  depth: number,
  paint: (ctx: Context2D, depth: number) => void,
) => {
  const masked = clippers.filter((at) => !plainOverflow(at))
  ctx.save()
  for (const at of clippers) if (plainOverflow(at)) clipTo(ctx, overflowShape(at, at.box!).padding)
  if (masked.length === 0) {
    paint(ctx, depth)
    ctx.restore()
    return
  }
  // Where every mask shows: their boxes, together, which no repaint moves.
  const frame = masked.map((at) => at.box!).reduce((r, box) => Rect.intersection(r, box))
  const inside = Rect.intersection(area, frame)
  if (Rect.isEmpty(inside)) {
    ctx.restore()
    return
  }
  const scratch = scratchOf(raster.make, depth, frame.width, frame.height)
  const sc = scratch.context
  sc.save()
  sc.clearRect(0, 0, frame.width, frame.height)
  sc.translate(-frame.x, -frame.y)
  clipTo(sc, inside)
  for (const at of clippers) if (plainOverflow(at)) clipTo(sc, overflowShape(at, at.box!).padding)
  paint(sc, depth + 1)
  sc.restore()
  sc.save()
  sc.globalCompositeOperation = "destination-in"
  for (const at of masked) {
    const box = at.box!
    const mask = maskOf(raster.make, at, box)
    sc.drawImage(
      mask.canvas as Bitmap,
      0,
      0,
      box.width,
      box.height,
      box.x - frame.x,
      box.y - frame.y,
      box.width,
      box.height,
    )
  }
  sc.restore()
  // Whole too, at the same place; it is transparent outside `inside`, and the clip keeps the rest.
  clipTo(ctx, inside)
  ctx.drawImage(scratch.canvas as Bitmap, 0, 0, frame.width, frame.height, frame.x, frame.y, frame.width, frame.height)
  ctx.restore()
}

/** Whether a square line `width` wide covers whole pixels: solid, of a whole width and offset. */
const crisp = (width: number, style: unknown, offset = 0) =>
  Number.isInteger(width) && Number.isInteger(offset) && (style === undefined || style === "solid")

/**
 * Whether the element's own paint is drawn once into a bitmap of its own and
 * blitted. Skia blends curved edges (paths, rounded corners, round dots) and
 * the seams of a scaled image differently when a clip cuts near them, even a
 * clip on whole pixels; a whole-pixel blit of a bitmap comes out the same
 * under any clip. A border or outline of a fractional width or offset half
 * covers a row of pixels, which Skia blends differently too when a clip edge
 * falls on that pixel (by one level of alpha), and so do the ends of dashes
 * (3 px dashes failed the clip sweep). Solid square lines of whole pixels
 * are drawn directly.
 * Shadows come out the same under any clip (Skia blurs the whole shape, then
 * clips), but blurring is costly, so they are kept in the bitmap too. The
 * oracle and the clip sweep in Effects.test.ts fail when a kind kept here
 * for exactness is drawn directly.
 */
const rastered = (element: Element): boolean => {
  if (element.tag === "path" || element.tag === "image") return true
  const style = element.style
  if (isRounded(radiiOf(style))) return true
  if (shadowsOf(style).length > 0) return true
  if (element.tag === "text" && textShadowsOf(style).length > 0) return true
  const outline = outlineOf(style)
  if (outline !== undefined && !crisp(outline.width, outline.style, outline.offset)) return true
  const border = (style.borderWidth as number | undefined) ?? 0
  return style.borderColor !== undefined && border > 0 && !crisp(border, style.borderStyle)
}

/** The element's own paint, for its `box`, in a surface of its own the size of its paint bounds. */
export const rasterize = (
  make: (width: number, height: number) => Surface,
  element: Element,
  box: Rect.Rect,
): Surface => {
  const bounds = paintBounds(element, box)
  const surface = make(bounds.width, bounds.height)
  paintOwn(surface.context, element, { x: box.x - bounds.x, y: box.y - bounds.y, width: box.width, height: box.height })
  return surface
}

/** Where the paint of rastered elements, and the surfaces masked clips need, come from. */
export interface Raster {
  /** The bitmap of an element whose paint is rastered: cached by the host, fresh for a reference paint. */
  readonly own: (element: Element, box: Rect.Rect) => Surface
  /** A transparent surface: for clip masks and the scratch surfaces masked clips paint through. */
  readonly make: (width: number, height: number) => Surface
}

/** Rasters every element's paint anew: for a reference paint. */
export const fresh = (make: Raster["make"]): Raster => ({ own: (element, box) => rasterize(make, element, box), make })

/** Whether the element starts a layer: it and everything inside it paint on a canvas of their own. */
export const isLayer = (element: Element): boolean => element.style.layer === true

/** The elements that start a layer under `root`, in paint order: the order they are composited in, over the base. */
export const layersOf = (root: Element): Array<Element> => {
  const out: Array<Element> = []
  const walk = (element: Element) => {
    if (element !== root && isLayer(element)) out.push(element)
    for (const child of stacked(element)) walk(child)
  }
  walk(root)
  return out
}

const paintElement = (
  ctx: Context2D,
  element: Element,
  clip: Rect.Rect,
  alpha: number,
  raster: Raster,
  layer: Element | undefined,
  parentShows: boolean,
  depth = 0,
): void => {
  // Another layer's: painted on its own canvas.
  if (element !== layer && isLayer(element)) return
  const box = element.box
  // Nothing it or its descendants paint reaches the area.
  if (box === undefined || (element.bounds !== undefined && !Rect.intersects(element.bounds, clip))) return
  const opacity = alpha * ((element.style.opacity as number | undefined) ?? 1)
  if (opacity <= 0) return
  const visible = shows(element, parentShows)
  // The host keeps it with the box; a tree that isn't hosted computes it.
  const own = visible ? (element.paintBounds ?? paintBounds(element, box)) : undefined
  if (own !== undefined && Rect.intersects(own, clip)) {
    ctx.save()
    clipTo(ctx, own)
    ctx.globalAlpha = opacity
    if (rastered(element)) {
      const bitmap = raster.own(element, box).canvas as Bitmap
      ctx.drawImage(bitmap, 0, 0, own.width, own.height, own.x, own.y, own.width, own.height)
    } else {
      paintOwn(ctx, element, box)
    }
    ctx.restore()
  }
  if (clips(element)) {
    const inner = Rect.intersection(clip, box)
    if (Rect.isEmpty(inner)) return
    throughClips(ctx, inner, [element], raster, depth, (c, d) => {
      for (const child of stacked(element)) paintElement(c, child, inner, opacity, raster, layer, visible, d)
    })
  } else {
    for (const child of stacked(element)) paintElement(ctx, child, clip, opacity, raster, layer, visible, depth)
  }
}

/**
 * Repaints `rect`, grown to whole pixels, from scratch on one canvas: clears
 * it, then paints every element that reaches into it, back to front. The
 * base canvas (`layer` undefined) gets every element outside the layers; a
 * layer's canvas gets the layer's element and everything inside it but other
 * layers, with what its ancestors do to it: their opacity, and the clip of
 * those that hide their overflow, and the visibility it inherits. Every
 * element paints only inside its own paint bounds, and nothing it paints
 * depends on where `rect` cuts it, so the pixels come out exactly as a full
 * paint makes them.
 */
export const repaint = (ctx: Context2D, root: Element, rect: Rect.Rect, raster: Raster, layer?: Element): void => {
  // Whole pixels only: a clip partway through a pixel would blend the old pixel with the new.
  const area = Rect.snap(rect)
  ctx.save()
  clipTo(ctx, area)
  ctx.clearRect(area.x, area.y, area.width, area.height)
  if (layer === undefined) paintElement(ctx, root, area, 1, raster, undefined, true)
  else {
    let alpha = 1
    let clip = area
    const clippers: Array<Element> = []
    for (let at = layer.parent; at !== undefined; at = at.parent) {
      alpha *= (at.style.opacity as number | undefined) ?? 1
      if (clips(at) && at.box !== undefined) {
        clip = Rect.intersection(clip, at.box)
        clippers.push(at)
      }
    }
    if (!Rect.isEmpty(clip) && alpha > 0)
      throughClips(ctx, clip, clippers, raster, 0, (c, d) =>
        paintElement(c, layer, clip, alpha, raster, layer, inheritedShows(layer), d),
      )
  }
  ctx.restore()
}

/** Puts `rect` of the canvases together, the first at the bottom: whole-pixel blits, so any cut gives the same pixels. */
export const composite = (ctx: Context2D, layers: ReadonlyArray<Surface>, rect: Rect.Rect): void => {
  const r = Rect.snap(rect)
  ctx.clearRect(r.x, r.y, r.width, r.height)
  for (const layer of layers)
    ctx.drawImage(layer.canvas as Bitmap, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height)
}
