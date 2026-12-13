# effect-ui-canvas

Render an [effect/ui](https://effect.website) app straight to pixels. No HTML, no CSS, no browser engine:
a retained tree, [Yoga](https://www.yogalayout.dev/) for flexbox, and a 2D canvas to paint on.

It tracks damage for free. After every update you get only the rectangles that changed, and their pixels.
That's what a Stream Deck touch strip, an e-ink panel or any slow display wants: send the few pixels that
changed, not the whole screen.

![The dashboard example in Chrome, with each frame's damage rectangles flashing in red](docs/screenshot.png)

_The [browser example](examples/browser), in Chrome: a live dashboard with a wrapped paragraph, a scrolled
list (its damage stays in the viewport), a button under the pointer (radial gradient, shadow, dashed outline on
hover), uppercase labels, an italic paragraph and a spinner on a layer of its own. Every look is plain CSS
through [yumcss](#styles-from-yumcss). Red boxes flash where each frame repainted; the counter shows about 4% of
the pixels a full repaint would touch._

## Example

```ts
import { Effect, Fiber, Layer, Schema, Stream } from "effect"
import { UiSchema } from "effect/ui"
import { Canvas, CanvasHost } from "@neolectron/effect-ui-canvas"
import * as NodeGraphics from "@neolectron/effect-ui-canvas/node"

const Message = UiSchema.TaggedEnum({ Pressed: {} })

const Counter = Canvas.component({ name: "Counter", model: Schema.Int, message: Message }).make({
  init: () => 0,
  update: { Pressed: ($) => $.set($.model + 1) },
  view: (h, count) =>
    h.box
      .style({ width: 200, height: 100, padding: 16, background: "#0f172a", borderRadius: 16 })
      .on("click", Message.Pressed())
      .children(h.text.style({ color: "#38bdf8", fontSize: 40 }).children(String(count))),
})

const program = Effect.gen(function* () {
  const host = yield* CanvasHost.CanvasHost
  yield* CanvasHost.mount(Counter, {})
  // The whole surface first, then only what each commit changed: send each patch to the device.
  const frames = yield* host.frames.pipe(Stream.take(2), Stream.runCollect, Effect.forkScoped)
  yield* Effect.yieldNow
  // A key press on the device: a pointer down and up at the same spot.
  host.pointer("down", 20, 20)
  host.pointer("up", 20, 20)
  return yield* Fiber.join(frames) // the second frame: one rectangle, the number
})

program.pipe(
  Effect.scoped,
  Effect.provide(CanvasHost.layer({ width: 200, height: 100 }).pipe(Layer.provide(NodeGraphics.layer()))),
  Effect.runPromise,
)
```

This exact code is a test ([Readme.test.ts](src/Readme.test.ts)). In the browser, provide
`BrowserGraphics.layer` (from `@neolectron/effect-ui-canvas/browser`) instead.

## What you get

- **Elements**: `box`, `text`, `image`, `path`, defined as an effect/ui vocabulary, so `h.box` & co. are typed in
  any `Canvas.component`.
- **Style** with `.style({...})`, typed per element (Schemas in [Style.ts](src/Style.ts)):
  - layout (Yoga): `width`, `height`, `min/max*`, `flexDirection`, `flexGrow/Shrink/Basis`, `flexWrap`,
    `alignItems`, `alignSelf`, `justifyContent`, `position: "absolute"` with `top/right/bottom/left`,
    `overflow: "hidden" | "scroll"`, `borderWidth`, `alignContent`, `aspectRatio`, `display: "flex" | "none"`,
    `boxSizing`, `direction: "ltr" | "rtl"`. Numbers are pixels; `"50%"` and `"auto"` work.
  - spacing, with CSS's names and precedence (below): `padding` and `margin` (one value, `[vertical, horizontal]`
    or `[top, right, bottom, left]`), their sides `paddingTop/Right/Bottom/Left`, `marginTop/Right/Bottom/Left`,
    their logical pairs `paddingInline`/`paddingBlock`, `marginInline`/`marginBlock`; `gap`, `rowGap`,
    `columnGap`. A margin side or pair also takes `"auto"`.
  - paint: `background` (a colour, a `{ angle, stops }` linear gradient, or a `{ type: "radial" | "conic", ... }`
    one), `borderRadius` (1 to 4 values) and `borderTopLeftRadius`…, `borderColor`, `borderStyle`, `boxShadow`,
    `outlineWidth/Color/Style/Offset`, `visibility`, `opacity` (applies to the subtree), `layer: true` (a canvas
    of its own, below), `zIndex` (order among siblings, below). See [Paint effects](#paint-effects).
  - states: `hover: {...}` and `active: {...}` take paint (`background`, `borderColor`, `borderRadius`,
    `opacity`, `color`, `fill`, `stroke`, `boxShadow`, `outlineColor`) shown while the pointer is over the element or presses it.
  - text: `color`, `fontSize`, `fontWeight`, `fontStyle`, `fontFamily`, `textTransform`, `textDecoration`
    (+ `textDecorationColor`), `textShadow`, `lineHeight` (`1.5` × `fontSize`, `"20px"` or
    `"normal"`), `letterSpacing` (pixels, or `"0.05em"`), `textAlign`, `whiteSpace: "normal" | "nowrap" | "pre-wrap"`, `maxLines`.
  - image: `src` (encoded bytes, decoded once, or a decoded image), `fit: "contain" | "cover" | "fill"` and
    `objectPosition` (`[x, y]` in pixels or percentages of the room left over).
  - path: SVG `d`, `viewBox`, `fill`, `stroke` (`"none"` paints nothing, as in SVG), `strokeWidth`, `lineCap`,
    `lineJoin`.
- **Frames**: `host.frames` is a `Stream<Frame>`; `Frame = { damage: Rect[], patches: { rect, rgba }[] }`.
  The first frame is the whole surface, so a late subscriber can draw everything once. Commits are coalesced
  into at most `maxFps` frames a second (`CanvasHost.layer({ width, height, maxFps })`, 60 by default);
  `host.flush` paints what is pending at once.
- **Input**: `host.pointer("move" | "down" | "up" | "leave" | "cancel", x, y)` drives `hover` and `active`, and
  runs the innermost element's handler (`pointerdown`, `pointerup`, `click`, `pointercancel`) like a click in a
  browser. `host.dispatch(elementOrPoint, event, payload)` fires any event on an element, or the element under a
  point, or the nearest one around it with a handler: `contextmenu` (`{ x, y }`) and `keydown` (`{ key, code,
shiftKey, ctrlKey, altKey, metaKey }`) are typed for `.on(...)`, and the page decides when they happen.
  `host.wheel(x, y, dx, dy)` scrolls the `overflow: "scroll"` containers under the point.
- **Snapshots**: `host.snapshot` (RGBA), `host.png`, and `host.canvases()` (the base and each layer).
- **Backends**: `NodeGraphics.layer()` on [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) (Skia), with
  DejaVu Sans bundled as the default font so text looks the same everywhere, and your own files with
  `NodeGraphics.layer({ fonts: [{ path, family }] })`: several files of one family are its faces, picked by
  `fontWeight` and `fontStyle` (read from each file, or given as `weight` and `style`); `BrowserGraphics.layer` on
  `OffscreenCanvas`. Both implement one small `Graphics` service, so another backend is a Layer.

### Spacing, line height and stacking

| Property                                    | Means                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `padding`, `margin`                         | all sides; `[vertical, horizontal]`; `[top, right, bottom, left]`               |
| `paddingInline`, `marginInline`             | left and right (horizontal, left-to-right text)                                 |
| `paddingBlock`, `marginBlock`               | top and bottom                                                                  |
| `paddingTop` … `paddingLeft`, `marginTop` … | one side                                                                        |
| `gap`; `rowGap`, `columnGap`                | between items both ways; between rows (vertical) or columns only                |
| `lineHeight: 1.5`                           | 1.5 × `fontSize`, as CSS's unitless `line-height`                               |
| `lineHeight: "20px"`                        | 20 pixels                                                                       |
| `lineHeight: "normal"`, or none             | 1.25 × `fontSize`, rounded up to a whole pixel                                  |
| `letterSpacing: 2`                          | 2 pixels after each character, as the canvas's `letterSpacing` draws it         |
| `letterSpacing: "0.05em"`                   | 0.05 × `fontSize` pixels                                                        |
| `zIndex: 1`                                 | paints over, and is hit before, siblings with a lower one; ties keep tree order |

A more specific property wins whatever order it is set in: a side over its pair, a pair over the shorthand,
`rowGap`/`columnGap` over `gap`. Removing the specific one brings back the one it overrode.

`lineHeight` follows CSS: a bare number is a multiple of the font size, which is what a design system's
line-height tokens (`1.5`, `1.25`) mean, and it stays right when the font size changes. Pixels are a string,
`"20px"`, so a number is never ambiguous. The cost: a fixed pixel height is spelled as a string, and a
multiple can give a fractional line (14 × 1.5 = 21, but 13 × 1.5 = 19.5), which is laid out and painted as is.

`zIndex` orders siblings only. Every element stacks its own children, as if each were a CSS stacking context:
a child never paints below its parent or above its parent's siblings, whatever its `zIndex`. Layers are
composited in the same order.

### Paint effects

| Property                                                        | Means                                                                                           |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `borderRadius: 8` / `[8, 0]` / `[8, 0, 4]` / 4                  | CSS order: all; TL+BR, TR+BL; TL, TR+BL, BR; TL, TR, BR, BL. `borderTopLeftRadius`… win over it |
| `borderStyle: "solid" \| "dashed" \| "dotted"`                  | dashes 3 × the width with equal gaps; dots round, 2 × the width apart                           |
| `boxShadow: [{ offsetX, offsetY, blur, spread, color, inset }]` | as CSS; the first is on top; outer ones never under the box, inset ones in the padding box      |
| `outlineWidth`, `outlineColor`, `outlineStyle`, `outlineOffset` | outside the border box (inside with a negative offset), rounded corners grow with it            |
| `visibility: "hidden"`                                          | keeps its room, paints and hits nothing; inherited, a child can set `"visible"` again           |
| `display: "none"`                                               | no layout, no paint, no hits, for it and everything inside; damages where it was                |
| `{ type: "radial", shape, size, at, stops }`                    | CSS `radial-gradient`: ellipse or circle, `closest-side`… or a radius in pixels                 |
| `{ type: "conic", from, at, stops }`                            | CSS `conic-gradient`: clockwise from `from` degrees, 0 = up                                     |
| `textDecoration: "underline" \| "line-through"`                 | per wrapped line, as wide as the line, from the font's metrics                                  |
| `textShadow: [{ offsetX, offsetY, blur, color }]`               | under the glyphs and their decoration                                                           |
| `textTransform`, `fontStyle: "italic"`                          | applied before the text is measured and broken into lines                                       |

Dashes and dots differ from Chrome at the corners: the canvas runs one dash pattern once around the whole box from
its top-left corner, so a corner may fall in a gap, where Chrome lays each side out on its own and puts a dash or
dot on every corner.

## How damage tracking works

effect/ui already tells a host exactly what changed: it diffs each view and calls the host only for real
changes. The host just has to remember what each call invalidates.

```
 message ─▶ update ─▶ view ─▶ effect/ui diff                      pointer / wheel (no view runs)
                                 │  setProp / setText / insert / remove        │ hover, active, scroll
                                 ▼                                             ▼
                     mark the element:  paint-only │ layout │ whole subtree │ boxes moved (scroll)
                                 │
                       commit()  ▼   wakes the painter; the commits of this tick ride along,
                                     and it paints no sooner than 1000 / maxFps ms after the last frame
   1. layout, if marked: Yoga computes boxes; then every box is placed, less the scroll of its containers
   2. every element whose box moved adds its old and new paint bounds; paint marks add its old and new paint
      bounds; removed and `display: "none"` elements add where they painted. Each rectangle is cut by the element's clipping ancestors and goes to
      the canvas the element paints on: the base, or its layer
   3. merge into ≤ 4 rectangles (join the pair that wastes fewest pixels; whole surface if ≥ 75%)
   4. each canvas repaints its own rectangles, grown to whole pixels: clip, clear, paint the elements that
      reach into them, back to front
   5. with layers, composite the frame's rectangles: base, then each layer in tree order (whole-pixel blits)
   6. publish Frame { damage, patches }
```

Two rules keep it exact:

- **Every element paints only inside its paint bounds**: its box, grown by its outer shadows (spread, offset and
  twice the blur), its outline (offset and width) and, for text, its decorations and shadows
  (`Paint.paintBounds`). It is clipped to them. So a pixel can only change inside the old or new paint bounds of
  an element that changed: those are the damage. Skia's blur reaches 1.5 × the blur radius at most (measured from
  1 to 16 px); twice is kept, and a test checks the blur never leaves the bounds. A restyle that grows an
  element's bounds grows its ancestors' too, so a later repaint that only touches the shadow still finds it.
- **Nothing an element paints depends on where the damage cuts it.** Repaint rectangles are whole pixels
  (snapped outward, as Leafer's `ceilPartPixel`). But Skia blends curved edges and the seams of a scaled image
  differently when a clip cuts near them, even a whole-pixel clip. So paths, rounded corners, images and borders
  of a fractional width are drawn once into a bitmap of their own and blitted, which comes out the same under any
  clip; the bitmap is kept until the element's paint or size changes. Square borders of whole pixels cover whole
  pixels, are clip-stable and drawn directly. Each kind was taken out of the cache and the oracle run: paths fail
  at seed 1, rounded corners at seed 61, images at seed 40 (they weren't cached before: a real bug). A 1.5 px
  border was once thought stable (400 seeds passed), until new sequences put a repaint's edge on the pixel its
  edge half covers: Skia blended it one alpha level apart (seed 24). It is cached now, and a unit test pins that
  case. The bitmap is the size of the paint bounds, so it holds shadows and outlines too. Dashed and dotted lines,
  and outlines of a fractional width or offset, are cached as well: a clip sweep (every 1–3 px strip across every
  row and column, in [Effects.test.ts](src/Effects.test.ts)) found round dots and 3 px dashes blending
  differently under a clip. Shadows come out the same under any clip (Skia blurs the whole shape, then clips; the
  sweep passes with them drawn directly), but they are cached anyway, as blurring each repaint is costly.

The proof is a test, not this paragraph: [CanvasHost.oracle.test.ts](src/CanvasHost.oracle.test.ts) runs 64
seeded random trees through 40 random steps each: style changes (layers, scroll containers, states, fractional
borders, padding and margin sides and pairs, auto margins, row and column gaps, `zIndex`, line heights as
multiples and pixels, letter spacing, per-corner radii, dashed and dotted borders, outer and inset shadows,
outlines, radial and conic gradients, `visibility`, `display: "none"`, `aspectRatio`, `alignContent`,
`boxSizing`, `direction`, italics, case, decorations, text shadows and `objectPosition` included; each of the
newer ones is on screen in at least 5% of the steps), long, multi-line, CJK and emoji text, inserts, removals,
reorders, moves, and, for a quarter of the steps, wheel and pointer input at random elements. After every step:

- every element's Yoga style must equal a fresh node's given the element's whole style at once, so a
  property removed without bringing back the one it overrode shows;
- the layout must equal a fresh one, with every text measured anew, and every element's kept paint bounds must
  equal fresh ones (trees with a percentage height of an auto-height parent, or an `aspectRatio` that makes a
  fractional size, are skipped: Yoga rounds those differently depending on history; seed 329 found the latter);
- the incrementally painted surface must equal a fresh paint **pixel for pixel**: every canvas painted from
  scratch, with lines broken anew and bitmaps drawn anew, then composited;
- so must a device-side copy built only from the frames' patches.

A second oracle does the same at 60 fps under `TestClock`, with 1 to 4 updates per frame (831 commits in 282
frames). `SEEDS=400 pnpm vitest run src/CanvasHost.oracle.test.ts` runs longer; 400 seeds pass. Breaking things
on purpose makes it fail: a stale lines cache, a missing re-measure, an image or path drawn without its bitmap, a
commit that forgets earlier damage, a throttle that drops commits, damage sent to the wrong canvas, a new layer
not erased from the base, a subtree whose damage is cut by its own new clip, state changes without damage, a
wheel that doesn't move the boxes, a restyle or a move that damages only the new paint bounds, a shadow or text
shadow left out of the paint bounds, `display: "none"` that keeps the boxes. (Each of these was tried; the unit tests catch the rest: no snapping, no
re-clamping, damage not clipped to the viewport, hit-testing out of layer order.)

## Text

Text wraps to its width with [Pretext](https://github.com/chenglou/pretext): break opportunities, CJK, emoji and
long words (cut between graphemes) as a browser breaks them, over widths measured with the backend's own canvas.
Each element prepares its text once per text, font and white-space; a new width only breaks the prepared text
again, which is arithmetic. Yoga's measure function uses the lines: a fixed width keeps it, a capped width shrinks
to the widest line, an open width takes the natural one; the height is the lines'. Both are rounded up to whole
pixels: lines sit at their exact (possibly fractional) line height, but Yoga only sees whole-pixel text boxes, as
it rounds a fractional one differently depending on what it laid out before (400 seeds found it). `maxLines` cuts the rest and
ends the last line in `…`. Pretext measures with a global `OffscreenCanvas`: the browser's, or in Node one whose
context is Skia's, which `NodeGraphics.layer` installs, so lines are measured in the fonts they are painted in.
Each line sits in its line box as CSS places it: the font's ascent and descent centred, the half-leading split
above and below. A test checks the ink rows against headless Chrome's for twelve sizes and line heights.

## Layers

`layer: true` paints the element and everything inside it on a full-size canvas of its own, kept between frames,
like zrender's `zlevel`. A change inside it damages and repaints only that canvas; the frame is composited again
from all canvases where it changed. In the example the spinner's frames repaint its 24 × 24 pixels on its layer and
never touch the base (a test counts the base canvas's clears). A layer sits over everything outside it, in tree
order, keeps its ancestors' opacity and clip, and pointer input hit-tests in that order too.

## Scrolling, hover and active

`overflow: "hidden"` clips the children to the padding box and its rounded corners (each corner's own radius, less
the border), as CSS. A rounded clip is a mask, rastered once per shape and applied on a scratch surface with
whole-pixel blits, so a partial repaint still matches a full one pixel for pixel. `overflow: "scroll"` clips like
`"hidden"`; `host.wheel` scrolls the containers under the point, innermost first,
each as far as its content reaches, and hands the rest to the one around it. Offsets are whole pixels. The
offset shifts the boxes of everything inside, so damage, painting and hit-testing simply follow; the damage is cut
to the viewport, which is repainted (no blit: the oracle proves the simple way exact). `hover` and `active` are
applied by the host from pointer input, from the style the view declared, without running any view, and damage
only the elements whose paint changed.

## Numbers

`pnpm bench`, on @napi-rs/canvas 1.2.1 (Skia, CPU), Node 24.22, AMD Ryzen 5 3600. The surface is filled with a
grid of metric cards (rounded corners, a label, a value, a progress bar with a gradient): 8 cards on 800×100, 48 on
1200×800. Each update goes through effect/ui (uncapped, `maxFps: Infinity`, so waiting for a frame isn't timed);
then, on the same tree, we time a damaged repaint against a full one (median of 200–500 runs after warm-up).

| Surface  | Update             | Damage | Pixels | Paint: damaged | Paint: full | Speed-up | + read-back: damaged | + read-back: full | Speed-up | Whole update | Cached bitmaps |
| -------- | ------------------ | ------ | -----: | -------------: | ----------: | -------: | -------------------: | ----------------: | -------: | -----------: | -------------: |
| 800×100  | one number changes | 75×25  |   2.3% |       0.059 ms |    0.511 ms |       9× |             0.105 ms |          0.615 ms |       6× |     0.497 ms |    24 (261 KB) |
| 800×100  | progress bar ticks | 53×6   |   0.4% |       0.054 ms |    0.546 ms |      10× |             0.096 ms |          0.661 ms |       7× |     0.405 ms |    24 (261 KB) |
| 1200×800 | one number changes | 175×25 |   0.5% |       0.055 ms |    2.683 ms |      49× |             0.243 ms |          6.896 ms |      28× |     1.104 ms |   144 (3.5 MB) |
| 1200×800 | progress bar ticks | 122×6  |   0.1% |       0.048 ms |    2.518 ms |      53× |             0.233 ms |          6.377 ms |      27× |     1.118 ms |   144 (3.5 MB) |

"Read-back" adds reading the pixels out (`getImageData`), which a device needs. On Skia, the first read after a
draw costs about 0.15 ms at 1200×800 whatever the size of the rectangle, which is why that column gains less. The
whole update, from message to frame, is mostly effect/ui diffing the benchmark's whole tree, which re-renders from
one root. "Cached bitmaps" are the elements drawn once into a bitmap of their own (here every card, track and bar
has rounded corners).

Measured the same way before these features (single-line text, every soft edge cached), the same rows took
0.041–0.047 ms damaged and 0.38–0.40 / 2.10–2.25 ms full: damaged repaints are unchanged, full ones are 4–12%
slower (lines are now looked up per text element, and painting goes through the canvas list). Dropping the bitmap
for square borders, measured on the same grid with square bordered cards instead of rounded ones: 48 bitmaps
(3.2 MB) before, none after on 1200×800, and 8 (239 KB) before, none after on 800×100; a full repaint draws the
borders directly and costs 2.8 → 3.0 ms, a damaged one is unchanged.

Shadows, outlines, per-corner radii, gradients and text effects, measured against the commit before them in
the same session (the bench draws none of them, so this is what they cost everything else): damaged repaints
0.043–0.054 → 0.048–0.059 ms, full repaints 0.42–0.48 → 0.51–0.55 ms on 800×100 and 2.35–2.66 → 2.52–2.68 ms on
1200×800, the whole update unchanged within noise. The cost is each element's paint bounds and its radii, looked
up on every paint; the paint bounds are kept with the box, and elements without effects take a fast path.

In the browser example (Chrome, 800×480, ticking 4 times a second, the spinner 10 times), the frames repaint about
4% of the pixels full repaints would; a spinner frame is 24 × 24 pixels, 0.1%.

## Styles from yumcss

[yumcss](https://github.com/astahmer/yumcss) resolves plain CSS (shorthands, units, gradients, shadow lists,
`_hover` / `_active`) into its canvas paint format, a library-neutral style object any canvas renderer can read.
`@neolectron/effect-ui-canvas/yumcss` reads it into `.style()` props. `yumcss` is an optional peer:

```sh
pnpm add yumcss
```

```ts
import { createCss } from "yumcss/canvas"
import { fromPaintStyle, fromPaintStyles } from "@neolectron/effect-ui-canvas/yumcss"

const css = createCss()
const s = fromPaintStyles(
  css.create({
    button: {
      padding: "8px 16px",
      borderRadius: "6px",
      backgroundColor: "#3182ce",
      boxShadow: "0 6px 14px -2px rgba(49, 130, 206, 0.45)",
      _hover: { backgroundColor: "#2b6cb0" },
      _active: { backgroundColor: "#2a4365" },
    },
    label: { color: "#ffffff", fontSize: "14px", fontWeight: "600" },
    // A style function: called with the view's values, it returns props.
    meter: (percent: number) => ({
      width: `${percent}%`,
      height: "8px",
      background: "linear-gradient(90deg, #3182ce, #e53e3e)",
    }),
  }),
)

h.box.style(s.button).on("click", Message.Pressed()).children(h.text.style(s.label).children("Press"))
h.box.style(s.meter(40))
// One style: fromPaintStyle(css({ color: "red" })).
```

The [browser dashboard](examples/Dashboard.ts) takes every look from `css.create` this way.

Everything the format carries is drawn: Yoga layout, every gradient, shadow lists with spread and `inset`,
outlines, text effects, and `hover` / `active` as the host's own paint states. `textOverflow: "ellipsis"` becomes
`maxLines: 1`, CSS's ellipsis on text that does not wrap. `adapter` is the same mapping as a yumcss
`CanvasAdapter`, for tools that pick a renderer from yumcss's adapter registry. `src/Yumcss.test.ts` paints yumcss
styles on Skia and checks the pixels, including the scene yumcss's Konva example paints:

![yumcss's Konva scene, painted by effect-ui-canvas](docs/yumcss/konva-scene.png)

## Examples

- `pnpm dev`: the [browser dashboard](examples/browser) (clock, counters, progress bars, a wrapped paragraph, a
  scrolling list that reorders and lights up under the pointer, a button with hover and pressed looks, a spinner
  on a layer), with a toggle that flashes every damage rectangle and a live count of pixels repainted.
- `pnpm example:node`: the same dashboard in Node; writes each frame to `out/frame-NN.png` and prints its damage.

## Limitations

- Text is one style per element: no spans, no bidi reordering (a line of mixed-direction text is drawn as Canvas
  draws it), no hyphenation beyond soft hyphens. Lines start at the top of the text's box (no vertical align).
- Yoga's defaults apply, not CSS's: `flexDirection` is `"column"` and `flexShrink` is `0`. A percentage height of a
  parent whose height depends on its children comes out as Yoga lays it out, which can depend on history.
- `boxShadow` and `textShadow` take pixels only; a blur is Skia's (or the browser's) Gaussian, which matches
  CSS closely but not to the pixel. `textShadow` has no spread, as in CSS.
- `direction: "rtl"` mirrors flex layout only: text is still drawn left to right and aligned by `textAlign`.
- `visibility` and `display` change layout or paint as they would in CSS but not in `hover`/`active` states.
- Underline position and thickness come from the font's descent and size (`fontSize / 14`, at least a pixel,
  on whole pixels), not from the font's own underline table, which canvas doesn't expose.
- `opacity` multiplies the alpha of each element below it; overlapping children are not composited as a group.
- Paths are clipped to their box: give a stroke room with the `viewBox` or padding.
- No style inheritance: set `color` and `fontSize` on each `text`.
- Logical properties (`paddingInline`, `marginBlock`…) assume horizontal, left-to-right text: inline is left and
  right. Padding and margin take pixels (and `"auto"` for margins), not percentages.
- `lineHeight: "normal"` is a fixed 1.25 × `fontSize` rounded up, not the font's own metrics. Without
  inheritance, `em` and multiples are of the element's own `fontSize`. The canvas adds `letterSpacing` after the
  last character too, so it counts in the text's width.
- `zIndex` orders siblings within their parent; there is no CSS stacking-context escape (no negative `zIndex`
  under the parent's background, no child over its parent's siblings). `hover` and `active` can't change it.
- At most 4 damage rectangles per frame (`maxRects`): many scattered changes merge into larger rectangles.
- A layer is a full-size canvas (width × height × 4 bytes) and the surface becomes a composite of all of them:
  use layers for the few parts that animate, not for everything.
- `hover` and `active` change paint only, not layout. Scrolling has no scroll bars, momentum or programmatic
  scroll; offsets are whole pixels. Scrolling repaints the viewport rather than blitting it.
- Between a commit and its frame (up to `1000 / maxFps` ms), `host.snapshot` and hit-testing see the last frame;
  `host.flush` paints at once.
- Pixel-exact incremental paint is proven on @napi-rs/canvas. The browser backend runs the same code (checked in
  Chrome), but browsers may rasterise on the GPU, where the same guarantee isn't tested.
- Text measuring uses the backend's fonts: the browser example uses the browser's `sans-serif`, so it looks a
  little different from Node, which uses the bundled DejaVu Sans.

## Development

```sh
nix develop          # Node and pnpm
pnpm install
pnpm check           # typecheck, lint, format, tests
pnpm bench
```

MIT. The bundled DejaVu fonts have [their own licence](fonts/LICENSE).
