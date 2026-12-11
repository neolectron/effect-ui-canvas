# effect-ui-canvas

Render an [effect/ui](https://effect.website) app straight to pixels. No HTML, no CSS, no browser engine:
a retained tree, [Yoga](https://www.yogalayout.dev/) for flexbox, and a 2D canvas to paint on.

It tracks damage for free. After every update you get only the rectangles that changed, and their pixels.
That's what a Stream Deck touch strip, an e-ink panel or any slow display wants: send the few pixels that
changed, not the whole screen.

![The dashboard example in Chrome, with each frame's damage rectangles flashing in red](docs/screenshot.png)

_The [browser example](examples/browser): a live dashboard. Red boxes flash where each frame repainted;
the counter shows about 11% of the pixels a full repaint would touch._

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
  host.pointer("pointerdown", 20, 20)
  host.pointer("pointerup", 20, 20)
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
- **Style** with `.style({...})`, typed per element:
  - layout (Yoga): `width`, `height`, `min/max*`, `flexDirection`, `flexGrow/Shrink/Basis`, `flexWrap`, `gap`,
    `padding`, `margin`, `alignItems`, `alignSelf`, `justifyContent`, `position: "absolute"` with
    `top/right/bottom/left`, `overflow: "hidden"`, `borderWidth`. Numbers are pixels; `"50%"` and `"auto"` work.
  - paint: `background` (a colour or `{ angle, stops }` linear gradient), `borderRadius`, `borderColor`,
    `opacity` (applies to the subtree).
  - text: `color`, `fontSize`, `fontWeight`, `fontFamily`, `lineHeight`, `textAlign`, `ellipsis`.
  - image: `src` (encoded bytes, decoded once, or a decoded image) and `fit: "contain" | "cover" | "fill"`.
  - path: SVG `d`, `viewBox`, `fill`, `stroke`, `strokeWidth`, `lineCap`, `lineJoin`.
- **Frames**: `host.frames` is a `Stream<Frame>`; `Frame = { damage: Rect[], patches: { rect, rgba }[] }`.
  The first frame is the whole surface, so a late subscriber can draw everything once.
- **Input**: `host.pointer("pointerdown" | "pointerup", x, y)` hit-tests the point and runs the innermost
  element's handler (`pointerdown`, `pointerup`, `click`), like a click in a browser.
- **Snapshots**: `host.snapshot` (RGBA) and `host.png`.
- **Backends**: `NodeGraphics.layer()` on [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) (Skia), with
  DejaVu Sans bundled as the default font so text looks the same everywhere; `BrowserGraphics.layer` on
  `OffscreenCanvas`. Both implement one small `Graphics` service, so another backend is a Layer.

## How damage tracking works

effect/ui already tells a host exactly what changed: it diffs each view and calls the host only for real
changes. The host just has to remember what each call invalidates.

```
 message ─▶ update ─▶ view ─▶ effect/ui diff
                                 │  setProp / setText / insert / remove   (only real changes)
                                 ▼
                     mark the element:  paint-only │ layout │ whole subtree (opacity, overflow)
                                 │
                       commit()  ▼
   1. layout, if marked: Yoga computes boxes; every element whose box moved adds old ∪ new box
   2. paint marks add the element's box; removed elements add where they were
   3. merge into ≤ 4 rectangles (join the pair that wastes fewest pixels; whole surface if ≥ 75%)
   4. for each rectangle: clip, clear, repaint the elements that reach into it, back to front
   5. publish Frame { damage, patches }
```

Two rules keep it exact:

- **Every element paints only inside its own box** (it is clipped to it, borders are drawn inset). So a pixel can
  only change inside the old or new box of an element that changed: those boxes are the damage.
- **Nothing an element paints depends on where the damage cuts it.** Skia shades anti-aliased edges (paths,
  rounded corners, strokes) a little differently when a clip cuts through them. So elements with such edges
  are drawn once into a small bitmap of their own and blitted, which comes out the same under any clip. The
  bitmap is kept until the element's paint or size changes, which also makes unchanged shapes cheap.

The proof is a test, not this paragraph: [CanvasHost.oracle.test.ts](src/CanvasHost.oracle.test.ts) runs 24
seeded random trees through 40 random mutations each (style changes, text, inserts, removals, reorders, moves).
After every commit, the incrementally painted surface must equal a fresh full paint of the same tree **pixel for
pixel**, and so must a device-side copy built only from the frames' patches. Breaking the damage on purpose
(dropping the old box of a moved element, shrinking every rectangle by 1 px, forgetting removed elements, or
keeping a stale bitmap) makes it fail.

## Numbers

`pnpm bench`, on @napi-rs/canvas 1.2.1 (Skia, CPU), Node 26, AMD Ryzen 5 3600. The surface is filled with a grid
of metric cards (rounded corners, a label, a value, a progress bar with a gradient): 8 cards on 800×100, 48 on
1200×800. Each update goes through effect/ui; then, on the same tree, we time a damaged repaint against a full one
(median of 200–500 runs after warm-up).

| Surface  | Update             | Damage | Pixels | Paint: damaged | Paint: full | Speed-up | + read-back: damaged | + read-back: full | Speed-up |
| -------- | ------------------ | ------ | -----: | -------------: | ----------: | -------: | -------------------: | ----------------: | -------: |
| 800×100  | one number changes | 75×25  |   2.3% |       0.042 ms |    0.360 ms |       9× |             0.084 ms |          0.469 ms |       6× |
| 800×100  | progress bar ticks | 53×6   |   0.4% |       0.044 ms |    0.378 ms |       9× |             0.083 ms |          0.516 ms |       6× |
| 1200×800 | one number changes | 175×25 |   0.5% |       0.041 ms |    2.157 ms |      53× |             0.229 ms |          3.986 ms |      17× |
| 1200×800 | progress bar ticks | 122×6  |   0.1% |       0.042 ms |    2.158 ms |      51× |             0.211 ms |          4.104 ms |      19× |

"Read-back" adds reading the pixels out (`getImageData`), which a device needs. On Skia, the first read after a
draw costs about 0.15 ms at 1200×800 whatever the size of the rectangle, which is why that column gains less. The
whole update, from message to frame, took 0.4 ms (800×100) and 1.3–1.5 ms (1200×800); most of that is effect/ui
diffing the benchmark's whole tree, which re-renders from one root.

And what actually matters for a device: the bytes to send. One number changing on the strip is 75×25 pixels,
2.3% of a full 800×100 frame.

## Examples

- `pnpm dev`: the [browser dashboard](examples/browser) (clock, counters, progress bars, a list that reorders,
  a clickable card), with a toggle that flashes every damage rectangle and a live count of pixels repainted.
- `pnpm example:node`: the same dashboard in Node; writes each frame to `out/frame-NN.png` and prints its damage.

## Limitations

- Text is one line: no wrapping. Long text is clipped, or ends in `…` with `ellipsis: true`.
- Yoga's defaults apply, not CSS's: `flexDirection` is `"column"` and `flexShrink` is `0`.
- `opacity` multiplies the alpha of each element below it; overlapping children are not composited as a group.
- Paths are clipped to their box: give a stroke room with the `viewBox` or padding.
- No style inheritance: set `color` and `fontSize` on each `text`.
- At most 4 damage rectangles per commit (`maxRects`): many scattered changes merge into larger rectangles.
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
