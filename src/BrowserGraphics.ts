/**
 * The browser backend: an `OffscreenCanvas` per surface, or the page's own
 * `<canvas>` with `layerFor`, so the host paints straight into it.
 */
import { Effect, Layer } from "effect"
import { type Context2D, Graphics, GraphicsError, type Path, type Surface } from "./Graphics.ts"
import type { Bitmap } from "./Style.ts"

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

const failed = (cause: unknown) => new GraphicsError({ message: "PNG encoding failed", cause })

const blobOf = (canvas: AnyCanvas): Effect.Effect<Blob, GraphicsError> =>
  "convertToBlob" in canvas
    ? Effect.tryPromise({ try: () => canvas.convertToBlob({ type: "image/png" }), catch: failed })
    : Effect.callback<Blob, GraphicsError>((resume) =>
        canvas.toBlob(
          (blob) => resume(blob === null ? Effect.fail(failed("toBlob gave no blob")) : Effect.succeed(blob)),
          "image/png",
        ),
      )

const surfaceOf = (canvas: AnyCanvas, width: number, height: number): Surface => {
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d") as unknown as Context2D | null
  if (context === null) throw new Error("effect-ui-canvas: no 2D context")
  return {
    width,
    height,
    canvas,
    context,
    png: blobOf(canvas).pipe(
      Effect.flatMap((blob) => Effect.tryPromise({ try: () => blob.arrayBuffer(), catch: failed })),
      Effect.map((buffer) => new Uint8Array(buffer)),
    ),
  }
}

const make = (canvas: (width: number, height: number) => AnyCanvas): Graphics["Service"] =>
  Graphics.of({
    make: (width, height) => surfaceOf(canvas(width, height), width, height),
    decodeImage: (bytes) =>
      Effect.tryPromise({
        try: () => createImageBitmap(new Blob([bytes.slice()])) as Promise<Bitmap>,
        catch: (cause) => new GraphicsError({ message: "image decoding failed", cause }),
      }),
    path: (d) => new Path2D(d) as Path,
  })

/** Provides `Graphics` on `OffscreenCanvas`. */
export const layer: Layer.Layer<Graphics> = Layer.sync(Graphics, () =>
  make((width, height) => new OffscreenCanvas(width, height)),
)

/** Provides `Graphics` that paints into `canvas`, resized to the surface. Mount one surface on it. */
export const layerFor = (canvas: HTMLCanvasElement): Layer.Layer<Graphics> =>
  Layer.sync(Graphics, () => make(() => canvas))
