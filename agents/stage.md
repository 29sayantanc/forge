# The stage: how a reel is built in code

A reel is a folder. You write JavaScript modules; Forge plays them in the browser, in the editor and in the export. Every frame is a pure function of time, so scrubbing, preview and export always match.

This page is the whole manual. You can open files only inside the reel's folder; the runtime's own source is not there and cannot be read, so do not search for it. If something is unclear, write a small version and `look` at it.

```
look.md            the visual rules for this reel (lead producer owns it)
kit.js             shared characters, props, helpers (lead producer owns it)
backdrop.js        optional: one continuous ground behind every scene
scenes/<id>.js     one file per scene
assets/            pictures the person supplied, if any
```

Frame: 1080 × 1920, 30 fps. Forge itself draws the captions (centred on y = 1400), the brand tag (y ≈ 204), the progress bar and the sign-off scene. Never draw those, and never write files for a sign-off scene.

## A scene file

```js
import { gsap, el, svg, camera, reveal, count, clamp, map, ease } from 'forge'
import { hero } from '../kit.js'

export default async function (ctx) {
  const { root, tl, cue, duration, colors } = ctx
  const cam = camera(ctx)
  const title = el('div', { parent: cam.world, text: 'Nine months', style: { position: 'absolute', left: 72, top: 420, width: 936, font: '900 210px/0.9 var(--display)', color: 'var(--ink)' } })
  const said = cue('nine months')                    // when the voice says it
  tl.add(reveal(title, { by: 'words' }), said - 0.1)
  tl.to(cam, { zoom: 1.25, y: 700, duration: duration - said, ease: 'power2.inOut' }, said)
  return (t) => { /* optional: draw anything else from t, in seconds */ }
}
```

`ctx` gives you:
- `root` an empty full-frame box, `tl` a paused GSAP timeline whose zero is the scene's first frame.
- `duration` scene length in seconds. `tail` extra time the scene stays visible under the next transition: keep the last pose alive through it.
- `cue(phrase, { nth, edge: 'start' | 'end', offset, or })` the local time a word or phrase of this scene's voiceover is spoken. It takes words as displayed or as spoken. If the scene has no voiceover, use fractions of `duration`.
- `words` this scene's words `[{ w, t0, t1 }]`, `speaking(t)`, `mouth(t)` 0..1 for lip sync.
- `colors` the brand colours: bg, surface, ink, muted, c1, c2, c3, good, bad. In CSS: `var(--c1)`; text on a colour: `var(--on-c1)`.
- Fonts in CSS: `var(--display)`, `var(--body)`.
- `safe` = { top: 290, bottom: 1290, left: 72, right: 1008 }. Words and faces stay inside. Pictures may fill the frame.
- `rand()` seeded random, `uid(k)` unique ids for gradients and clip paths, `css(text)` styles scoped to this scene.
- `onFrame((t) => …)`, `afterFrame`, `onDispose`.
- `await icon('truck', { size, stroke, color })` an SVG from the Lucide set (ask the `icons` tool for names). `asset('photo.jpg')` a URL in assets/.
- `index`, `count`, `reel.title`, `W`, `H`, `id`.

From `'forge'`:
- `el(tag, { style, class, text, html, parent, ...attributes }, ...children)` for HTML and SVG. Bare numbers in `style` are px. `svg(parent)` a full-frame SVG in stage pixels.
- `camera(ctx, { perspective })` → `cam`: put things in `cam.world` or `cam.layer(depth)` (depth < 1 far, > 1 near), then tween `x`, `y` (the stage point it looks at; 540, 960 is centre), `zoom`, `tiltX`, `tiltY`, `roll`, `shake`.
- `reveal(node, { by: 'words' | 'lines' | 'chars', duration, stagger, y, rotate, ease })` masked type. `count(node, from, to, { prefix, suffix, digits, duration })`. `fmt`.
- `canvas(ctx, (g, t) => …)` a 2D canvas redrawn from t. `await three(ctx, { fov, z, exposure })` → `{ THREE, scene, camera, renderer }`, lit, tone-mapped and rendered for you; add your own key light with `castShadow`.
- `gsap`, `SplitText`, `MorphSVGPlugin`, `DrawSVGPlugin` (`drawSVG: '0% 100%'`), `MotionPathPlugin`, `CustomEase`, `Flip`. Extra eases: `snap`, `glide`, `settle`, `anticipate`, `shake`, `drop`.
- `clamp lerp map ease rng noise2 noise3`.
Also importable: `d3`, `roughjs`, `simplex-noise`, `three`, `three/addons/...`.

## Rules the stage enforces

1. **Time comes only from `tl` and `t`.** No setTimeout, setInterval, requestAnimationFrame, Date, performance.now, CSS transitions, or `repeat: -1`. CSS `@keyframes` are allowed (the stage scrubs them). `Math.random` is seeded, but use `ctx.rand`.
2. **Anchor to words, not to seconds.** Write `cue('nine months')`, `duration * 0.6`, `cue('x') + 0.3`. The voice can be re-recorded at any speed and the picture must still land. Never hard-code a time beyond the first 0.4 s.
3. Seeking must work in any order. State belongs in the timeline or is computed from `t`, never accumulated between frames.
4. No network: no remote images, fonts, scripts or fetch.
5. Scenes paint over `backdrop.js`. If a scene is its own world, give it a full-bleed ground of its own as the first child of `root`.
6. `fromTo` and `from` on something hidden until later: set the start state too (`immediateRender` is GSAP's default for `from`; when two tweens touch one property, use `fromTo` with `immediateRender: false` on the later one).
7. Three.js: reuse geometry and materials, stay under ~150k triangles, one renderer per scene.
