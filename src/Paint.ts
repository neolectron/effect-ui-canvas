import { Edge } from "yoga-layout"
import type { Context2D, Surface } from "./Graphics.ts"
import * as Rect from "./Rect.ts"
import type { Bitmap, LinearGradient } from "./Style.ts"
import * as TextLayout from "./TextLayout.ts"
import { clips, type Element, stacked } from "./Tree.ts"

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

const shape = (ctx: Context2D, r: Rect.Rect, radius: number) => {
  ctx.beginPath()
  if (radius > 0) ctx.roundRect(r.x, r.y, r.width, r.height, Math.min(radius, r.width / 2, r.height / 2))
  else ctx.rect(r.x, r.y, r.width, r.height)
}

const gradient = (ctx: Context2D, g: LinearGradient, r: Rect.Rect) => {
  // CSS angles: 0deg points up, 90deg right; the line spans the box's projection on it.
  const rad = (g.angle * Math.PI) / 180
  const dx = Math.sin(rad)
  const dy = -Math.cos(rad)
  const half = (Math.abs(r.width * dx) + Math.abs(r.height * dy)) / 2
  const cx = r.x + r.width / 2
  const cy = r.y + r.height / 2
  const out = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)
  for (const [offset, color] of g.stops) out.addColorStop(offset, color)
  return out
}

/** Paints the lines from the top of the content, each aligned within its width. */
const paintText = (ctx: Context2D, element: Element, content: Rect.Rect) => {
  const style = element.style
  const { lines } = TextLayout.lines(element, content.width, ctx)
  if (lines.length === 0) return
  const lineHeight = TextLayout.lineHeightOf(style)
  ctx.font = TextLayout.fontOf(style)
  ctx.letterSpacing = `${TextLayout.letterSpacingOf(style)}px`
  ctx.fillStyle = (style.color as string | undefined) ?? "black"
  ctx.textBaseline = "middle"
  ctx.textAlign = "left"
  const align = (style.textAlign as string | undefined) ?? "left"
  lines.forEach((line, i) => {
    const room = content.width - line.width
    const x = content.x + (align === "center" ? room / 2 : align === "right" ? room : 0)
    ctx.fillText(line.text, x, content.y + i * lineHeight + lineHeight / 2)
  })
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
  ctx.drawImage(
    image,
    0,
    0,
    image.width,
    image.height,
    content.x + (content.width - w) / 2,
    content.y + (content.height - h) / 2,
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
  if (style.fill !== undefined) {
    ctx.fillStyle = style.fill
    ctx.fill(path)
  }
  if (style.stroke !== undefined) {
    ctx.strokeStyle = style.stroke
    ctx.lineWidth = (style.strokeWidth as number | undefined) ?? 1
    ctx.lineCap = (style.lineCap as string | undefined) ?? "butt"
    ctx.lineJoin = (style.lineJoin as string | undefined) ?? "miter"
    ctx.stroke(path)
  }
}

/** Paints what the element itself shows, clipped to its box. */
const paintOwn = (ctx: Context2D, element: Element, box: Rect.Rect) => {
  const style = element.style
  const radius = (style.borderRadius as number | undefined) ?? 0
  const background = style.background as string | LinearGradient | undefined
  if (background !== undefined) {
    ctx.fillStyle = typeof background === "string" ? background : gradient(ctx, background, box)
    shape(ctx, box, radius)
    ctx.fill()
  }
  const border = (style.borderWidth as number | undefined) ?? 0
  if (border > 0 && style.borderColor !== undefined) {
    ctx.strokeStyle = style.borderColor
    ctx.lineWidth = border
    const inset = border / 2
    shape(
      ctx,
      { x: box.x + inset, y: box.y + inset, width: box.width - border, height: box.height - border },
      Math.max(0, radius - inset),
    )
    ctx.stroke()
  }
  if (element.tag === "box") return
  const content = contentOf(element, box)
  // Rounded images and paths stay inside the rounded box.
  if (radius > 0) {
    shape(ctx, box, radius)
    ctx.clip()
  }
  if (element.tag === "text") paintText(ctx, element, content)
  else if (element.tag === "image") paintImage(ctx, element, content)
  else if (element.tag === "path") paintPath(ctx, element, content)
}

const clipTo = (ctx: Context2D, r: Rect.Rect) => {
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.width, r.height)
  ctx.clip()
}

/**
 * Whether the element's own paint is drawn once into a bitmap of its own and
 * blitted. Skia blends curved edges (paths, rounded corners) and the seams of
 * a scaled image differently when a clip cuts near them, even a clip on whole
 * pixels; a whole-pixel blit of a bitmap comes out the same under any clip.
 * A border of a fractional width half covers a row of pixels, which Skia
 * blends differently too when a clip edge falls on that pixel (by one level
 * of alpha). Square borders of whole pixels cover whole pixels and are drawn
 * directly. The oracle test fails when any of the kinds kept here is drawn
 * directly.
 */
const rastered = (element: Element): boolean => {
  if (element.tag === "path" || element.tag === "image") return true
  const style = element.style
  if (((style.borderRadius as number | undefined) ?? 0) > 0) return true
  const border = (style.borderWidth as number | undefined) ?? 0
  return style.borderColor !== undefined && !Number.isInteger(border)
}

/** The element's own paint at the size of `box`, in a surface of its own. */
export const rasterize = (
  make: (width: number, height: number) => Surface,
  element: Element,
  box: Rect.Rect,
): Surface => {
  const surface = make(box.width, box.height)
  paintOwn(surface.context, element, { x: 0, y: 0, width: box.width, height: box.height })
  return surface
}

/** Gives the bitmap of an element whose paint is rastered: cached by the host, fresh for a reference paint. */
export type Raster = (element: Element, box: Rect.Rect) => Surface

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
): void => {
  // Another layer's: painted on its own canvas.
  if (element !== layer && isLayer(element)) return
  const box = element.box
  // Nothing it or its descendants paint reaches the area.
  if (box === undefined || (element.bounds !== undefined && !Rect.intersects(element.bounds, clip))) return
  const opacity = alpha * ((element.style.opacity as number | undefined) ?? 1)
  if (opacity <= 0) return
  if (Rect.intersects(box, clip)) {
    ctx.save()
    clipTo(ctx, box)
    ctx.globalAlpha = opacity
    if (rastered(element)) {
      const bitmap = raster(element, box).canvas as Bitmap
      ctx.drawImage(bitmap, 0, 0, box.width, box.height, box.x, box.y, box.width, box.height)
    } else {
      paintOwn(ctx, element, box)
    }
    ctx.restore()
  }
  if (clips(element)) {
    const inner = Rect.intersection(clip, box)
    if (Rect.isEmpty(inner)) return
    ctx.save()
    clipTo(ctx, box)
    for (const child of stacked(element)) paintElement(ctx, child, inner, opacity, raster, layer)
    ctx.restore()
  } else {
    for (const child of stacked(element)) paintElement(ctx, child, clip, opacity, raster, layer)
  }
}

/**
 * Repaints `rect`, grown to whole pixels, from scratch on one canvas: clears
 * it, then paints every element that reaches into it, back to front. The
 * base canvas (`layer` undefined) gets every element outside the layers; a
 * layer's canvas gets the layer's element and everything inside it but other
 * layers, with what its ancestors do to it: their opacity, and the clip of
 * those that hide their overflow. Every element paints only inside its own
 * box, and nothing it paints depends on where `rect` cuts it, so the pixels
 * come out exactly as a full paint makes them.
 */
export const repaint = (ctx: Context2D, root: Element, rect: Rect.Rect, raster: Raster, layer?: Element): void => {
  // Whole pixels only: a clip partway through a pixel would blend the old pixel with the new.
  const area = Rect.snap(rect)
  ctx.save()
  clipTo(ctx, area)
  ctx.clearRect(area.x, area.y, area.width, area.height)
  if (layer === undefined) paintElement(ctx, root, area, 1, raster, undefined)
  else {
    let alpha = 1
    let clip = area
    for (let at = layer.parent; at !== undefined; at = at.parent) {
      alpha *= (at.style.opacity as number | undefined) ?? 1
      if (clips(at) && at.box !== undefined) clip = Rect.intersection(clip, at.box)
    }
    if (!Rect.isEmpty(clip) && alpha > 0) {
      clipTo(ctx, clip)
      paintElement(ctx, layer, clip, alpha, raster, layer)
    }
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
