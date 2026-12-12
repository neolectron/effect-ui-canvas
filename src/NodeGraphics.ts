/**
 * The Node backend: `@napi-rs/canvas` (Skia). It registers the bundled
 * DejaVu Sans as `sans-serif`, the default font, so text looks the same on
 * every machine, plus any fonts you pass.
 *
 * Text is broken into lines by Pretext, which measures with a global
 * `OffscreenCanvas`. Node has none, so the layer installs one whose 2D
 * context is Skia's: lines are measured with the very fonts they're painted in.
 */
import { createCanvas, GlobalFonts, loadImage, Path2D } from "@napi-rs/canvas"
import { Effect, Layer } from "effect"
import { fileURLToPath } from "node:url"
import { type Context2D, Graphics, GraphicsError, type Path } from "./Graphics.ts"
import type { Bitmap } from "./Style.ts"

/** `new OffscreenCanvas(w, h)` for Pretext: a Skia canvas, whose context measures text. */
class SkiaOffscreenCanvas {
  constructor(width: number, height: number) {
    // oxlint-disable-next-line no-constructor-return -- Pretext only calls `getContext("2d")` on it, which Skia's canvas has.
    return createCanvas(width, height)
  }
}

const bundled = (file: string) => fileURLToPath(new URL(`../fonts/${file}`, import.meta.url))

/**
 * Provides `Graphics` on `@napi-rs/canvas`. `fonts` registers font files
 * under a family name, for `fontFamily`.
 */
export const layer = (options?: {
  readonly fonts?: ReadonlyArray<{ readonly path: string; readonly family: string }> | undefined
}): Layer.Layer<Graphics> =>
  Layer.sync(Graphics, () => {
    for (const family of ["sans-serif", "DejaVu Sans"]) {
      GlobalFonts.registerFromPath(bundled("DejaVuSans.ttf"), family)
      GlobalFonts.registerFromPath(bundled("DejaVuSans-Bold.ttf"), family)
    }
    for (const font of options?.fonts ?? []) GlobalFonts.registerFromPath(font.path, font.family)
    globalThis.OffscreenCanvas ??= SkiaOffscreenCanvas as unknown as typeof OffscreenCanvas
    return Graphics.of({
      make: (width, height) => {
        const canvas = createCanvas(width, height)
        return {
          width,
          height,
          canvas,
          // Skia's context has every method `Context2D` names; its own types differ only in nominal details.
          context: canvas.getContext("2d") as unknown as Context2D,
          png: Effect.tryPromise({
            try: () => canvas.encode("png"),
            catch: (cause) => new GraphicsError({ message: "PNG encoding failed", cause }),
          }),
        }
      },
      decodeImage: (bytes) =>
        Effect.tryPromise({
          try: () => loadImage(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)) as Promise<Bitmap>,
          catch: (cause) => new GraphicsError({ message: "image decoding failed", cause }),
        }),
      path: (d) => new Path2D(d) as Path,
    })
  })
