/**
 * Multi-line text, broken into lines by [Pretext](https://github.com/chenglou/pretext).
 *
 * Pretext splits the text at its break opportunities and measures each piece
 * once (`prepare`); breaking it at a width is arithmetic over those widths
 * (`layout`). So an element keeps its prepared text until its text, font or
 * white-space changes, and its lines until its width changes too.
 */
import { layoutWithLines, prepareWithSegments, type PreparedTextWithSegments } from "@chenglou/pretext"
import { Schema } from "effect"
import type { Context2D } from "./Graphics.ts"
import type { LetterSpacing, LineHeight } from "./Style.ts"
import type { Element } from "./Tree.ts"
import { textOf } from "./Tree.ts"

const defaultFont = { size: 14, family: "sans-serif" }

export const fontSizeOf = (style: Record<string, unknown>): number =>
  (style.fontSize as number | undefined) ?? defaultFont.size

/** The canvas font of a text style. */
export const fontOf = (style: Record<string, unknown>): string =>
  `${style.fontStyle ?? "normal"} ${style.fontWeight ?? "normal"} ${fontSizeOf(style)}px ${
    (style.fontFamily as string | undefined) ?? defaultFont.family
  }`

const words = new Intl.Segmenter(undefined, { granularity: "word" })

/**
 * The text as `textTransform` shows it, as CSS: every letter in upper or
 * lower case, or the first letter of each word in upper case.
 */
export const transform = (text: string, textTransform: unknown): string => {
  switch (textTransform) {
    case "uppercase":
      return text.toUpperCase()
    case "lowercase":
      return text.toLowerCase()
    case "capitalize": {
      let out = ""
      for (const { segment, isWordLike } of words.segment(text))
        out += isWordLike ? segment.replace(/\p{L}/u, (letter) => letter.toUpperCase()) : segment
      return out
    }
    default:
      return text
  }
}

/**
 * The height of one line, as CSS computes `line-height`: a number times the
 * font size, `"20px"` as it is, and `"normal"` (the default) 1.25 × the font
 * size rounded up.
 */
export const lineHeightOf = (style: Record<string, unknown>): number => {
  const lineHeight = (style.lineHeight as LineHeight | undefined) ?? "normal"
  if (lineHeight === "normal") return Math.ceil(fontSizeOf(style) * 1.25)
  return typeof lineHeight === "number" ? lineHeight * fontSizeOf(style) : Number.parseFloat(lineHeight)
}

/** The letter spacing of a text style in pixels: `em` times the font size. */
export const letterSpacingOf = (style: Record<string, unknown>): number => {
  const letterSpacing = (style.letterSpacing as LetterSpacing | undefined) ?? 0
  return typeof letterSpacing === "number" ? letterSpacing : Number.parseFloat(letterSpacing) * fontSizeOf(style)
}

/** One line as it is painted: its text, and its width without the spaces that hang past its end. */
export const Line = Schema.Struct({ text: Schema.String, width: Schema.Number })
export type Line = typeof Line.Type

/** The lines of a text element at one width: `width` is the widest line's, `height` the lines' together. */
export const Lines = Schema.Struct({
  lines: Schema.Array(Line),
  width: Schema.Number,
  height: Schema.Number,
})
export type Lines = typeof Lines.Type

/** What an element keeps between commits: the prepared text, and the lines at the last width. */
export interface Cache {
  prepared?: { readonly key: string; readonly value: PreparedTextWithSegments } | undefined
  lines?: { readonly key: string; readonly value: Lines } | undefined
}

const whiteSpaceOf = (style: Record<string, unknown>) =>
  (style.whiteSpace as "normal" | "nowrap" | "pre-wrap" | undefined) ?? "normal"

/** The text prepared for its case, font and white-space; prepared again only when one of them changes. */
export const prepared = (element: Element): PreparedTextWithSegments => {
  const text = transform(textOf(element), element.style.textTransform)
  const font = fontOf(element.style)
  const whiteSpace = whiteSpaceOf(element.style) === "pre-wrap" ? "pre-wrap" : "normal"
  const letterSpacing = letterSpacingOf(element.style)
  const key = `${font}\u0000${whiteSpace}\u0000${letterSpacing}\u0000${text}`
  const cache = element.typeset
  if (cache.prepared?.key !== key) {
    cache.prepared = { key, value: prepareWithSegments(text, font, { whiteSpace, letterSpacing }) }
    cache.lines = undefined
  }
  return cache.prepared.value
}

const segmenter = new Intl.Segmenter()

/**
 * The longest start of `text` that, followed by `…`, fits `width`. Cut at
 * graphemes, so an emoji or an accented letter is never split.
 */
const ellipsize = (ctx: Context2D, text: string, width: number): Line => {
  const graphemes = Array.from(segmenter.segment(text.trimEnd()), (s) => s.segment)
  const measure = (n: number) => ctx.measureText(graphemes.slice(0, n).join("").trimEnd() + "…").width
  let lo = 0
  let hi = graphemes.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(mid) <= width) lo = mid
    else hi = mid - 1
  }
  const shown = graphemes.slice(0, lo).join("").trimEnd() + "…"
  return { text: shown, width: ctx.measureText(shown).width }
}

/**
 * The element's lines when its content is `maxWidth` wide (`Infinity` for
 * its natural width). `whiteSpace: "nowrap"` never breaks a line; with
 * `maxLines`, the lines past it are dropped and the last one shown ends in
 * `…`, as does a line wider than `maxWidth`. `ctx` measures the ellipsis.
 */
export const lines = (element: Element, maxWidth: number, ctx: Context2D): Lines => {
  const text = prepared(element)
  const style = element.style
  const maxLines = style.maxLines as number | undefined
  const lineHeight = lineHeightOf(style)
  const whiteSpace = whiteSpaceOf(style)
  const width = whiteSpace === "nowrap" ? Infinity : maxWidth
  const key = `${maxWidth}\u0000${whiteSpace}\u0000${maxLines}\u0000${lineHeight}`
  const cache = element.typeset
  if (cache.lines?.key === key) return cache.lines.value
  const all: Array<Line> = layoutWithLines(text, width, lineHeight).lines.map((line) => ({
    text: line.text,
    width: line.width,
  }))
  let shown = all
  if (maxLines !== undefined && maxLines >= 0) {
    shown = all.slice(0, maxLines)
    const last = shown.length - 1
    if (last >= 0 && (all.length > shown.length || shown[last]!.width > maxWidth)) {
      ctx.save()
      ctx.font = fontOf(style)
      ctx.letterSpacing = `${letterSpacingOf(style)}px`
      shown[last] = ellipsize(ctx, shown[last]!.text, maxWidth)
      ctx.restore()
    }
  }
  const value: Lines = {
    lines: shown,
    width: shown.reduce((widest, line) => Math.max(widest, line.width), 0),
    height: shown.length * lineHeight,
  }
  cache.lines = { key, value }
  return value
}
