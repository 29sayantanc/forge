// Bundles the libraries scenes may import, and copies fonts and icons, so reels never touch the network.
import { rolldown } from 'rolldown'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const out = 'runtime/vendor'
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true })

const entries = {
  gsap: `
    import { gsap } from 'gsap'
    import { SplitText } from 'gsap/SplitText'
    import { MorphSVGPlugin } from 'gsap/MorphSVGPlugin'
    import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin'
    import { MotionPathPlugin } from 'gsap/MotionPathPlugin'
    import { CustomEase } from 'gsap/CustomEase'
    import { CustomBounce } from 'gsap/CustomBounce'
    import { CustomWiggle } from 'gsap/CustomWiggle'
    import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin'
    import { Physics2DPlugin } from 'gsap/Physics2DPlugin'
    import { Flip } from 'gsap/Flip'
    import { ExpoScaleEase, RoughEase, SlowMo } from 'gsap/EasePack'
    gsap.registerPlugin(SplitText, MorphSVGPlugin, DrawSVGPlugin, MotionPathPlugin, CustomEase, CustomBounce, CustomWiggle, ScrambleTextPlugin, Physics2DPlugin, Flip, ExpoScaleEase, RoughEase, SlowMo)
    export { gsap, SplitText, MorphSVGPlugin, DrawSVGPlugin, MotionPathPlugin, CustomEase, CustomBounce, CustomWiggle, Flip }
    export default gsap`,
  d3: `export * from 'd3'`,
  rough: `import rough from 'roughjs'; export default rough; export { rough }`,
  noise: `export { createNoise2D, createNoise3D, createNoise4D } from 'simplex-noise'`,
}
await Promise.all(Object.entries(entries).map(async ([name, code]) => {
  const id = '\0entry-' + name
  const b = await rolldown({ input: id, plugins: [{ name: 'v', resolveId: (s) => s === id ? s : null, load: (s) => s === id ? { code, moduleType: 'js' } : null }], cwd: root })
  await b.write({ file: `${out}/${name}.js`, format: 'esm', minify: true })
}))

// three: keep its own files so addons can share one copy of the core
fs.mkdirSync(`${out}/three`, { recursive: true })
for (const f of fs.readdirSync('node_modules/three/build')) if (/^three\.(module|core)(\.min)?\.js$/.test(f)) fs.copyFileSync(`node_modules/three/build/${f}`, `${out}/three/${f}`)
fs.cpSync('node_modules/three/examples/jsm', `${out}/three/addons`, { recursive: true, filter: (s) => !/libs[\\/](draco|basis|ammo|mediapipe|rhino)/.test(s) })

// icons
fs.mkdirSync(`${out}/icons`, { recursive: true })
for (const f of fs.readdirSync('node_modules/lucide-static/icons')) if (f.endsWith('.svg')) fs.copyFileSync(`node_modules/lucide-static/icons/${f}`, `${out}/icons/${f}`)

// fonts
fs.rmSync('runtime/fonts', { recursive: true, force: true }); fs.mkdirSync('runtime/fonts', { recursive: true })
const V = '@fontsource-variable', S = '@fontsource'
const fonts = [
  ['Inter', V, 'inter', 'wght', '100 900'], ['Schibsted Grotesk', V, 'schibsted-grotesk', 'wght', '400 900'],
  ['Bricolage Grotesque', V, 'bricolage-grotesque', 'wght', '200 800'], ['Space Grotesk', V, 'space-grotesk', 'wght', '300 700'],
  ['Outfit', V, 'outfit', 'wght', '100 900'], ['Unbounded', V, 'unbounded', 'wght', '200 900'],
  ['Big Shoulders Display', V, 'big-shoulders-display', 'wght', '100 900'], ['Fraunces', V, 'fraunces', 'wght', '100 900'],
  ['Caveat', V, 'caveat', 'wght', '400 700'], ['JetBrains Mono', V, 'jetbrains-mono', 'wght', '100 800'],
  ['Anton', S, 'anton', [400]], ['Archivo Black', S, 'archivo-black', [400]], ['Bebas Neue', S, 'bebas-neue', [400]],
  ['Instrument Serif', S, 'instrument-serif', [400]], ['Patrick Hand', S, 'patrick-hand', [400]],
  ['Martian Mono', S, 'martian-mono', [400, 600]],
  ['Baloo 2', S, 'baloo-2', [400, 600, 800], ['latin', 'devanagari']], ['Hind', S, 'hind', [400, 600, 700], ['latin', 'devanagari']],
]
const range = { latin: 'U+0000-024F,U+0300-036F,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-218F,U+2190-22FF', devanagari: 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+25CC,U+A830-A839,U+A8E0-A8FF' }
let css = ''
const add = (family, file, src, weight, style, sub) => {
  if (!fs.existsSync(src)) { console.warn('missing', src); return }
  fs.copyFileSync(src, `runtime/fonts/${file}`)
  css += `@font-face{font-family:"${family}";src:url("/runtime/fonts/${file}") format("woff2");font-weight:${weight};font-style:${style};font-display:block;unicode-range:${range[sub]}}\n`
}
for (const [family, scope, slug, w, extra] of fonts) {
  const dir = `node_modules/${scope}/${slug}/files`
  if (scope === V) for (const [sub, tag] of [['latin', 'latin']]) {
    add(family, `${slug}-${tag}.woff2`, `${dir}/${slug}-${tag}-${w}-normal.woff2`, extra, 'normal', sub)
    if (fs.existsSync(`${dir}/${slug}-${tag}-${w}-italic.woff2`)) add(family, `${slug}-${tag}-i.woff2`, `${dir}/${slug}-${tag}-${w}-italic.woff2`, extra, 'italic', sub)
  } else for (const sub of extra || ['latin']) for (const n of w) {
    add(family, `${slug}-${sub}-${n}.woff2`, `${dir}/${slug}-${sub}-${n}-normal.woff2`, n, 'normal', sub)
    if (fs.existsSync(`${dir}/${slug}-${sub}-${n}-italic.woff2`)) add(family, `${slug}-${sub}-${n}-i.woff2`, `${dir}/${slug}-${sub}-${n}-italic.woff2`, n, 'italic', sub)
  }
}
fs.writeFileSync('runtime/fonts.css', css)
fs.writeFileSync('runtime/fonts.json', JSON.stringify(fonts.map(([family, , , , sub]) => ({ family, hindi: Array.isArray(sub) && sub.includes('devanagari') })), null, 1))
console.log('vendor ready:', fs.readdirSync(out).join(', '), '·', fs.readdirSync('runtime/fonts').length, 'font files')
