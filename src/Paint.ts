import { Edge } from "yoga-layout"
import type { Context2D, Surface } from "./Graphics.ts"
import * as Rect from "./Rect.ts"
import type { Bitmap, LinearGradient } from "./Style.ts"
import { type Element, textOf } from "./Tree.ts"

const defaultFont = { size: 14, family: "sans-serif" }

export const fontOf = (style: Record<string, unknown>): string =>
  `${style.fontWeight ?? "normal"} ${(style.fontSize as number | undefined) ?? defaultFont.size}px ${
    (style.fontFamily as string | undefined) ?? defaultFont.family
  }`

export const lineHeightOf = (style: Record<string, unknown>): number =>
  (style.lineHeight as number | undefined) ??
  Math.ceil(((style.fontSize as number | undefined) ?? defaultFont.size) * 1.25)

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

/** The longest start of `text` that fits `width` with an ellipsis after it. */
const ellipsize = (ctx: Context2D, text: string, width: number): string => {
  if (ctx.measureText(text).width <= width) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(text.slice(0, mid) + "…").width <= width) lo = mid
    else hi = mid - 1
  }
  return lo === 0 ? "" : text.slice(0, lo).trimEnd() + "…"
}

const paintText = (ctx: Context2D, element: Element, content: Rect.Rect) => {
  const style = element.style
  const text = textOf(element)
  if (text === "") return
  ctx.font = fontOf(style)
  ctx.fillStyle = (style.color as string | undefined) ?? "black"
  ctx.textBaseline = "middle"
  const shown = style.ellipsis === true ? ellipsize(ctx, text, content.width) : text
  const align = (style.textAlign as string | undefined) ?? "left"
  ctx.textAlign = align
  const x =
    align === "center" ? content.x + content.width / 2 : align === "right" ? content.x + content.width : content.x
  ctx.fillText(shown, x, content.y + content.height / 2)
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
 * Whether the element's own paint has anti-aliased geometry: a path, rounded
 * corners or a border. Skia shades such edges differently when a clip cuts
 * through them, so they are drawn once into the element's own bitmap and
 * blitted, which comes out the same under any clip.
 */
const rastered = (element: Element): boolean =>
  element.tag === "path" ||
  ((element.style.borderRadius as number | undefined) ?? 0) > 0 ||
  (((element.style.borderWidth as number | undefined) ?? 0) > 0 && element.style.borderColor !== undefined)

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

const paintElement = (ctx: Context2D, element: Element, clip: Rect.Rect, alpha: number, raster: Raster): void => {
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
  if (element.style.overflow === "hidden") {
    const inner = Rect.intersection(clip, box)
    if (Rect.isEmpty(inner)) return
    ctx.save()
    clipTo(ctx, box)
    for (const child of element.children) if (child._tag === "Element") paintElement(ctx, child, inner, opacity, raster)
    ctx.restore()
  } else {
    for (const child of element.children) if (child._tag === "Element") paintElement(ctx, child, clip, opacity, raster)
  }
}

/**
 * Repaints `area` from scratch: clears it, then paints every element that
 * reaches into it, back to front. Every element paints only inside its own
 * box, and nothing it paints depends on where `area` cuts it, so the area's
 * pixels come out exactly as a full paint makes them.
 */
export const repaint = (ctx: Context2D, root: Element, area: Rect.Rect, raster: Raster): void => {
  ctx.save()
  clipTo(ctx, area)
  ctx.clearRect(area.x, area.y, area.width, area.height)
  paintElement(ctx, root, area, 1, raster)
  ctx.restore()
}
