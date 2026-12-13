import { Context, type Effect, Schema } from "effect"
import type { Bitmap } from "./Style.ts"

/** A gradient made by the 2D context. */
export interface Gradient {
  addColorStop(offset: number, color: string): void
}

/** A parsed SVG path. */
export interface Path {
  readonly "~Path"?: unknown
}

/**
 * The part of the HTML canvas 2D context the painter uses. The browser's
 * `CanvasRenderingContext2D` and `OffscreenCanvasRenderingContext2D`, and
 * `@napi-rs/canvas`'s context, all have it.
 */
export interface Context2D {
  save(): void
  restore(): void
  beginPath(): void
  rect(x: number, y: number, width: number, height: number): void
  /** `radii`: one for all corners, or top-left, top-right, bottom-right, bottom-left. */
  roundRect(x: number, y: number, width: number, height: number, radii: number | Array<number>): void
  clip(fillRule?: "nonzero" | "evenodd"): void
  clearRect(x: number, y: number, width: number, height: number): void
  fillRect(x: number, y: number, width: number, height: number): void
  fill(pathOrRule?: Path | "nonzero" | "evenodd"): void
  stroke(path?: Path): void
  translate(x: number, y: number): void
  scale(x: number, y: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): {
    readonly width: number
    /** From the `textBaseline` line up to the alphabetic baseline (negative: below it). */
    readonly alphabeticBaseline: number
    readonly fontBoundingBoxAscent: number
    readonly fontBoundingBoxDescent: number
    readonly actualBoundingBoxAscent: number
  }
  setLineDash(segments: Array<number>): void
  drawImage(
    image: Bitmap,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Gradient
  /** `startAngle` in radians from the positive x axis, clockwise. */
  createConicGradient(startAngle: number, x: number, y: number): Gradient
  getImageData(x: number, y: number, width: number, height: number): { readonly data: Uint8ClampedArray<ArrayBuffer> }
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  lineCap: string
  lineJoin: string
  globalAlpha: number
  globalCompositeOperation: string
  shadowColor: string
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  font: string
  textAlign: string
  textBaseline: string
  /** CSS `letter-spacing`, such as `"2px"`. */
  letterSpacing: string
}

/** A pixel surface and its 2D context. */
export interface Surface {
  readonly width: number
  readonly height: number
  /** The backend's canvas: an `HTMLCanvasElement`, an `OffscreenCanvas` or a `@napi-rs/canvas` `Canvas`. */
  readonly canvas: unknown
  readonly context: Context2D
  /** The whole surface as PNG. */
  readonly png: Effect.Effect<Uint8Array, GraphicsError>
}

export class GraphicsError extends Schema.TaggedError<GraphicsError>()("GraphicsError", {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

/**
 * The 2D drawing backend: `NodeGraphics.layer` (`@napi-rs/canvas`) or
 * `BrowserGraphics.layer` (`OffscreenCanvas` or a page's `<canvas>`).
 * Text lines are broken by Pretext, which measures with the global
 * `OffscreenCanvas`: the browser's own, or Skia's, which `NodeGraphics.layer`
 * installs. A backend for another runtime installs one too.
 */
export class Graphics extends Context.Service<
  Graphics,
  {
    /** A transparent surface of `width` × `height` pixels. */
    readonly make: (width: number, height: number) => Surface
    /** Decodes PNG, JPEG or WebP bytes. */
    readonly decodeImage: (bytes: Uint8Array) => Effect.Effect<Bitmap, GraphicsError>
    readonly path: (d: string) => Path
  }
>()("@neolectron/effect-ui-canvas/Graphics") {}
