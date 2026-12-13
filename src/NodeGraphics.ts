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
// @effect-diagnostics-next-line nodeBuiltinImport:off -- the backend is Node: it reads font files to learn their faces.
import { readFileSync } from "node:fs"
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

/** A face of a family: its weight (100–900) and style. */
export interface FontFace {
  readonly weight: number
  readonly style: "normal" | "italic"
}

/**
 * The weight and style a TrueType or OpenType file declares for itself, from
 * its `OS/2` table (`usWeightClass`, and bit 0 of `fsSelection` for italic),
 * or `undefined` when it has none (a collection, or a file without the table).
 */
export const faceOf = (bytes: Uint8Array): FontFace | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < 12) return undefined
  const tables = view.getUint16(4)
  for (let i = 0; i < tables; i++) {
    const at = 12 + 16 * i
    if (at + 16 > bytes.byteLength) return undefined
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) !== "OS/2") continue
    const offset = view.getUint32(at + 8)
    if (offset + 64 > bytes.byteLength) return undefined
    const weight = view.getUint16(offset + 4)
    const italic = (view.getUint16(offset + 62) & 1) === 1
    return { weight: weight >= 1 && weight <= 1000 ? weight : 400, style: italic ? "italic" : "normal" }
  }
  return undefined
}

/** A font file for `fontFamily`; its weight and style are read from the file when not given. */
export interface FontFile {
  readonly path: string
  readonly family: string
  readonly weight?: number | undefined
  readonly style?: "normal" | "italic" | undefined
}

/**
 * Registers a font file under `family` as the face its weight and style name.
 * Skia picks the newest face of a family registered without them, so every
 * weight of the family would draw with the last file.
 */
const register = (font: FontFile) => {
  const bytes = readFileSync(font.path)
  const own = faceOf(bytes)
  const weight = font.weight ?? own?.weight
  const style = font.style ?? own?.style
  GlobalFonts.register(
    bytes,
    font.family,
    weight === undefined && style === undefined
      ? undefined
      : { ...(weight === undefined ? {} : { weight: String(weight) }), ...(style === undefined ? {} : { style }) },
  )
}

/**
 * Provides `Graphics` on `@napi-rs/canvas`. `fonts` registers font files
 * under a family name, for `fontFamily`: several files of one family are its
 * faces, chosen by `fontWeight` and `fontStyle` as with CSS `@font-face`.
 */
export const layer = (options?: { readonly fonts?: ReadonlyArray<FontFile> | undefined }): Layer.Layer<Graphics> =>
  Layer.sync(Graphics, () => {
    for (const family of ["sans-serif", "DejaVu Sans"]) {
      register({ path: bundled("DejaVuSans.ttf"), family })
      register({ path: bundled("DejaVuSans-Bold.ttf"), family })
    }
    for (const font of options?.fonts ?? []) register(font)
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
