/**
 * The browser backend: an `OffscreenCanvas` per surface. Show it by copying
 * each frame's damage onto a page `<canvas>` with `drawImage`.
 */
import { Effect, Layer } from "effect"
import { type Context2D, Graphics, GraphicsError, type Path, type Surface } from "./Graphics.ts"
import type { Bitmap } from "./Style.ts"

const surfaceOf = (width: number, height: number): Surface => {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext("2d") as unknown as Context2D | null
  if (context === null) throw new Error("effect-ui-canvas: OffscreenCanvas has no 2D context")
  return {
    width,
    height,
    canvas,
    context,
    png: Effect.tryPromise({
      try: () => canvas.convertToBlob({ type: "image/png" }).then((blob) => blob.arrayBuffer()),
      catch: (cause) => new GraphicsError({ message: "PNG encoding failed", cause }),
    }).pipe(Effect.map((buffer) => new Uint8Array(buffer))),
  }
}

/** Provides `Graphics` on `OffscreenCanvas`. */
export const layer: Layer.Layer<Graphics> = Layer.succeed(
  Graphics,
  Graphics.of({
    make: surfaceOf,
    decodeImage: (bytes) =>
      Effect.tryPromise({
        try: () => createImageBitmap(new Blob([bytes.slice()])) as Promise<Bitmap>,
        catch: (cause) => new GraphicsError({ message: "image decoding failed", cause }),
      }),
    path: (d) => new Path2D(d) as Path,
  }),
)
