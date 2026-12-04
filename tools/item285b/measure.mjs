// node tools/item285b/measure.mjs --dist <built page> --name <tag> [--local] [--seasons winter,spring|plain] [--qualities low,medium,plain]
//      [--presses 5,30,ready|after|none] [--size 1280x720] [--limit 300] [--on] [--fresh] [--out out/work/item285b]
// Item 285, for measuring alone: nothing of the page is changed. Run from the root of a tree that has node_modules.
// The built page of --dist is served here and loaded once for every season, quality and press, one load after the other.
// Read by the page's own clock:
//   the name of the renderer the browser reports, and whether it links programs aside (KHR_parallel_shader_compile)
//   the first picture (the page's mark data-first-picture) and the mark data-made reading "ready"
//   every stand of 200 ms and more with its beginning: a timer of 20 ms inside the page, and each gap between two of
//     its ticks is a stand; the browser's own long tasks are kept beside it
//   the press: a real click on the SHAKE control. `5` and `30` send it that many seconds after the first picture,
//     by this tool's clock, so a page whose thread stands gets it when it is free again, as it gets a visitor's;
//     `ready` sends it 2 s after the mark reads "ready"; `none` sends none and waits for "ready";
//     `after` sends none before the reveal: it waits for "ready", for the canvas to have come in and 3 s more, sends
//     one press then and reads it to its landing. A page behind a pre-loader keeps its controls out of reach until then.
//   the season `plain` asks for the page at its plain address, with no season named: the season it stands in is read
//     from the page just before the press, and the landing is held against the season after that one
//   in ms of the page: the browser's first paint and first contentful paint, the beginning of the reveal (the mark
//     data-live on the canvas) and its end (the canvas's transition set to none), and where the page has a pre-loader
//     each step it names (its own marks pre:<step> in the browser's timeline) with the moment it is shown, goes and is gone
//   each stand with the part of the load it began in and the step the loader named then, and the same for every
//     time no frame came for 1 s and more, the whole load through
//   when the page took the press, when SHAKE went held, when and where the shake landed (the season mark that reads
//     pressed once SHAKE is free again), and the page's messages (errors, warnings, exceptions)
// --local opens the installed Chrome in a window with the machine's graphics card; without it the pinned browser draws
// with the software renderer of the build machines. --on lets a load with a press run on until "ready" as well.
// --pieces keeps as well every call of the card that takes 5 ms and more, with what it is (the program by the name its
// shaders carry, a picture by its size, a buffer by its bytes), and says for each stand how much of it those calls were
// and which were the longest. For that the calls that can wait are wrapped inside the page, the page's own code is not.
// --profile takes the browser's own record of what the page's thread ran (a sample every millisecond) and says for each
// stand the heaviest way down through the page's code and what ran longest at its end. The names are those of the
// built page: a page built with --minify false keeps the names of the source. It says the same for the first 5 s after
// the first picture and for the whole time from the press to the landing.
// Kept beside the stands: every time no frame came for 1 s and more and for three frames at rest. The picture can stand
// while the thread is free, where the browser cannot draw.
// A picture that is taken away: the browser's word that the context is lost or given back, each call of the page that
// gives the picture up by the browser's own means (with the way down to the call), every document of the load (a page
// that lost its picture may load itself once more), the requests that failed and each line the page said. A document's
// story is told to this tool as it happens, so that a document the page replaces keeps its own. What is read at the end
// is the last document. A load whose picture is gone for 60 s with no new document is ended there.
// What stood on the screen: a shot of the page 2 s and 10 s after each loss, and one at the end of every load, after
// everything else of the load is read (<name>-load<n>-lost<k>-2s.png, -10s.png, <name>-load<n>-end.png).
// --fresh begins a new browser for every load. --lose <s> is for trying this tool alone: it takes the picture away
// s seconds after the first picture, by the browser's own means. No measure uses it.
// --sheet hide|flat sets a style sheet of this tool into every document of the load before any script of the page has
// run, as a sheet the document adopts: no node and no line of the page is touched, and its rules, each marked
// important, win over the page's own sheets and over styles the page sets on a node. `hide` takes the root of the
// pre-loader (#pre) out of the drawing. `flat` leaves it shown and takes from it and from every node in it each filter,
// backdrop filter, mask, blend mode, animation and transition. `hide-visibility` and `hide-opacity` hide the root in
// the two milder ways. What the sheet did is read in the page at its first picture, in every document: the computed
// styles of the root and of the three largest nodes in it, and how many of its nodes still carry each of those things.
// `view` sets one rule alone: the canvas #view at opacity 1 from the beginning, where the page keeps it nearly out of
// sight until its reveal. The computed opacity of the canvas is read at the first picture and 5 s after it, and with
// that sheet a shot of the page is taken 5 s after the first picture (<name>-load<n>-first<k>-5s.png).
// --kind <letter> names the kind of the load in what is written. It changes nothing.
// The machine's free memory is read once a second while a load runs, by the machine's own command, with the time of
// each reading, so that it can be set on the clock of the page.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isReadbackNotice, launch } from '../lib/browser.mjs'
import { serve } from '../lib/server.mjs'

const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (!a.startsWith('--')) continue
  const next = process.argv[i + 1]
  if (next === undefined || next.startsWith('--')) args[a.slice(2)] = true
  else args[a.slice(2)] = process.argv[++i]
}
const str = (k, d) => (typeof args[k] === 'string' ? args[k] : d)
const dist = path.resolve(str('dist', 'dist'))
const name = str('name', 'measure')
const local = args.local === true
const seasons = str('seasons', 'winter,spring').split(',')
const qualities = str('qualities', 'low,medium,plain').split(',')
const presses = str('presses', '5,30,ready').split(',')
const [width, height] = str('size', '1280x720').split('x').map(Number)
const limitMs = Number(str('limit', '300')) * 1000
const out = path.resolve(str('out', 'out/work/item285b'))
const kind = str('kind', '')
const sheetAsked = str('sheet', 'none')
const LOADER = '#pre,#pre *,#pre::before,#pre::after,#pre *::before,#pre *::after'
const SHEETS = {
  none: '',
  hide: '#pre{display:none!important}',
  'hide-visibility': '#pre{visibility:hidden!important}',
  'hide-opacity': '#pre{opacity:0!important}',
  view: '#view{opacity:1!important}',
  flat: `${LOADER}{filter:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;-webkit-mask:none!important;mask:none!important;mix-blend-mode:normal!important;background-blend-mode:normal!important;animation:none!important;transition:none!important}`,
}
if (!Object.hasOwn(SHEETS, sheetAsked)) {
  console.error(`--sheet ${sheetAsked} is not known: ${Object.keys(SHEETS).join(', ')}`)
  process.exit(2)
}
const SETTLE_MS = 3000
const AFTER_READY_MS = 2000
const LOST_MS = 60000
fs.mkdirSync(out, { recursive: true })

const cfg = JSON.parse(fs.readFileSync(path.join(path.dirname(dist), 'config', 'showcase.json'), 'utf8'))
const nextOf = (s) => cfg.seasons[(cfg.seasons.indexOf(s) + 1) % cfg.seasons.length]
const files = new Map()
if (fs.existsSync(path.join(dist, 'assets', 'index.json')))
  for (const set of Object.values(JSON.parse(fs.readFileSync(path.join(dist, 'assets', 'index.json'), 'utf8')).sets ?? {}))
    for (const list of Object.values(set))
      for (const f of list) if (!(files.get(f.bytes) ?? []).includes(f.path)) files.set(f.bytes, [...(files.get(f.bytes) ?? []), f.path])
const named = (what) => String(what ?? '').replace(/file of (\d+) bytes/, (all, n) => files.get(Number(n))?.join(' or ') ?? all)
const build = fs.existsSync(path.join(dist, 'build.json')) ? fs.readFileSync(path.join(dist, 'build.json'), 'utf8').trim() : 'no build.json'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const utc = () => new Date().toISOString().slice(11, 19)

function watch([pieces, profile, sheetCss, sheetName]) {
  const w = (window.__m = { stands: [], long: [], frames: [], marks: [], busy: [], season: [], downs: [], steps: [], gl: null, rect: null, pieces: pieces ? [] : null, beacon: null, sheet: null })
  // A style sheet of this tool, where one is asked for: set here, before any script of the page has run, as a sheet the
  // document adopts. What stood then is kept: no script and no node of the page yet.
  let sheet = null
  if (sheetCss && window.top === window) {
    try {
      sheet = new CSSStyleSheet()
      sheet.replaceSync(sheetCss)
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
      w.sheet = { name: sheetName, rules: sheet.cssRules.length, at: Math.round(performance.now()), scriptsThen: document.scripts.length, stateThen: document.readyState, rootThen: !!document.getElementById('pre') }
    } catch (error) {
      w.sheet = { name: sheetName, failed: String(error) }
    }
  }
  if (profile) {
    // The profile's clock is not the page's. A function of a name nothing else has runs for a moment here, and where the
    // profile shows it is the page's time `beacon`.
    w.beacon = performance.now()
    ;(function __beacon285() {
      const end = performance.now() + 30
      while (performance.now() < end);
    })()
  }
  const tell = (kind, data) => {
    try {
      window.__tell?.(JSON.stringify({ kind, origin: performance.timeOrigin, at: performance.now(), ...data }))
    } catch {
      return
    }
  }
  // Each mark is kept here and told at once: the story of a document that the page replaces is not lost with it.
  const mark = (at, name, value) => {
    w.marks.push({ at, mark: name, value })
    tell('story', { what: name, value })
  }
  if (window.top === window) tell('document', { href: location.href })
  if (w.sheet) tell('story', { what: 'sheet', value: JSON.stringify(w.sheet) })
  // What the pre-loader's nodes are drawn with, by the browser's own computed styles: its root, the three nodes in it
  // with the largest boxes, and how many of all its nodes carry a filter, a mask, a blend mode, an animation, a transition.
  const view = () => {
    const canvas = document.getElementById('view')
    return canvas ? { opacity: getComputedStyle(canvas).opacity, live: canvas.dataset.live !== undefined, at: Math.round(performance.now()) } : null
  }
  const styles = () => {
    const root = document.getElementById('pre')
    const stands = sheet ? document.adoptedStyleSheets.includes(sheet) : null
    if (!root) return { sheetStands: stands, view: view(), root: null }
    const of = (el) => {
      const c = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return {
        node: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`,
        box: [Math.round(r.width), Math.round(r.height)],
        display: c.display,
        visibility: c.visibility,
        opacity: c.opacity,
        filter: c.filter,
        backdropFilter: c.backdropFilter ?? c.webkitBackdropFilter ?? 'not read',
        mask: c.maskImage ?? c.webkitMaskImage ?? 'not read',
        blend: c.mixBlendMode,
        animation: c.animationName,
        transition: c.transitionDuration,
        willChange: c.willChange,
      }
    }
    const inside = [...root.querySelectorAll('*')].map(of)
    const every = [of(root), ...inside]
    const count = (f) => every.filter(f).length
    return {
      sheetStands: stands,
      view: view(),
      hidden: root.hidden,
      pre: root.getAttribute('data-pre'),
      root: every[0],
      largest: [...inside].sort((a, b) => b.box[0] * b.box[1] - a.box[0] * a.box[1]).slice(0, 3),
      nodes: every.length,
      withFilter: count((x) => x.filter !== 'none'),
      withBackdropFilter: count((x) => x.backdropFilter !== 'none'),
      withMask: count((x) => x.mask !== 'none'),
      withBlend: count((x) => x.blend !== 'normal'),
      withAnimation: count((x) => x.animation !== 'none'),
      withTransition: count((x) => x.transition.split(',').some((d) => parseFloat(d) > 0)),
      withWillChange: count((x) => x.willChange !== 'auto'),
      animationsRunning: typeof document.getAnimations === 'function' ? document.getAnimations().filter((a) => a.effect?.target instanceof Element && root.contains(a.effect.target)).length : null,
    }
  }
  let styled = false
  let last = performance.now()
  let ticks = 0
  setInterval(() => {
    const t = performance.now()
    if (t - last >= 200) w.stands.push([Math.round(last), Math.round(t - last)])
    last = t
    if (++ticks % 10 || w.downs.length) return
    const b = document.querySelector('[data-control="shake"]')
    const r = b?.getBoundingClientRect()
    if (!r || !r.width) return
    const rect = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
    if (w.rect && w.rect[0] === rect[0] && w.rect[1] === rect[1]) return
    w.rect = rect
    tell('rect', { rect })
  }, 20)
  const frame = () => {
    w.frames.push(Math.round(performance.now()))
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.duration >= 200) w.long.push([Math.round(e.startTime), Math.round(e.duration)])
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    w.long = null
  }
  if (pieces) {
    // Each call of the card that takes 5 ms and more, with what it is: the program by the name its shaders carry, a
    // picture by its size, a buffer by its bytes. Only the calls that can wait are watched, none of the many small ones.
    const C = window.WebGL2RenderingContext.prototype
    const sources = new WeakMap()
    const attached = new WeakMap()
    const names = new WeakMap()
    let current = null
    const nameOf = (program) => {
      if (!program) return ''
      let n = names.get(program)
      if (n === undefined) {
        const all = (attached.get(program) ?? []).map((x) => sources.get(x) ?? '')
        const text = all.join('\n')
        const name = /#define SHADER_NAME (\S+)/.exec(text)?.[1] ?? 'no name'
        const marks = ['USE_INSTANCING', 'USE_SHADOWMAP', 'USE_SKINNING', 'DEPTH_PACKING', 'USE_MAP', 'USE_NORMALMAP', 'USE_ENVMAP', 'USE_TRANSMISSION'].filter((d) => text.includes(`#define ${d}`))
        n = `${name} (${all.map((x) => x.length).join('+')} chars${marks.length ? `, ${marks.join(' ')}` : ''})`
        names.set(program, n)
      }
      return n
    }
    const size = (x) => (x && typeof x === 'object' && 'width' in x ? `${x.width}x${x.height}` : '')
    // A picture is told by the bytes of the file it was decoded from: the list of assets turns the bytes into a path.
    const pictures = new WeakMap()
    const decode = window.createImageBitmap
    window.createImageBitmap = function (from, ...rest) {
      const o = rest.find((x) => x && typeof x === 'object')
      const of = from instanceof Blob ? `file of ${from.size} bytes` : (pictures.get(from) ?? from?.constructor?.name ?? '')
      const grown = o?.resizeWidth ? `, made ${o.resizeWidth}x${o.resizeHeight} from ${size(from)}` : ''
      return decode.apply(this, [from, ...rest]).then((bitmap) => {
        pictures.set(bitmap, `${of}${grown}`)
        return bitmap
      })
    }
    const picture = (x) => (x && typeof x === 'object' ? `, ${x.constructor?.name ?? ''}${pictures.has(x) ? ` of the ${pictures.get(x)}` : ''}` : '')
    const WHAT = {
      compileShader: (a) => `${(sources.get(a[0]) ?? '').length} chars`,
      linkProgram: (a) => nameOf(a[0]),
      getProgramParameter: (a) => nameOf(a[0]),
      getProgramInfoLog: (a) => nameOf(a[0]),
      getShaderParameter: (a) => `${(sources.get(a[0]) ?? '').length} chars`,
      getShaderInfoLog: (a) => `${(sources.get(a[0]) ?? '').length} chars`,
      getUniformLocation: (a) => nameOf(a[0]),
      getActiveUniform: (a) => nameOf(a[0]),
      getActiveAttrib: (a) => nameOf(a[0]),
      validateProgram: (a) => nameOf(a[0]),
      useProgram: (a) => nameOf(a[0]),
      drawElements: (a) => `${nameOf(current)}, ${a[1]} indices`,
      drawArrays: (a) => `${nameOf(current)}, ${a[2]} vertices`,
      drawElementsInstanced: (a) => `${nameOf(current)}, ${a[1]} indices x ${a[4]}`,
      drawArraysInstanced: (a) => `${nameOf(current)}, ${a[2]} vertices x ${a[3]}`,
      drawRangeElements: (a) => `${nameOf(current)}, ${a[3]} indices`,
      bufferData: (a) => `${typeof a[1] === 'number' ? a[1] : (a[1]?.byteLength ?? 0)} bytes`,
      bufferSubData: (a) => `${a[2]?.byteLength ?? 0} bytes`,
      texImage2D: (a) => (a.length >= 9 ? `${a[3]}x${a[4]}${picture(a[8])}` : `${size(a[5])}${picture(a[5])}`),
      texSubImage2D: (a) => (a.length >= 9 ? `${a[4]}x${a[5]}${picture(a[8])}` : `${size(a[6])}${picture(a[6])}`),
      texStorage2D: (a) => `${a[3]}x${a[4]}, ${a[1]} levels`,
      compressedTexImage2D: (a) => `${a[3]}x${a[4]}`,
      compressedTexSubImage2D: (a) => `${a[4]}x${a[5]}`,
      texImage3D: (a) => `${a[3]}x${a[4]}x${a[5]}`,
      texSubImage3D: (a) => `${a[5]}x${a[6]}x${a[7]}`,
      texStorage3D: (a) => `${a[3]}x${a[4]}x${a[5]}`,
      generateMipmap: () => '',
      renderbufferStorage: (a) => `${a[2]}x${a[3]}`,
      renderbufferStorageMultisample: (a) => `${a[3]}x${a[4]}, ${a[1]} samples`,
      blitFramebuffer: () => '',
      checkFramebufferStatus: () => '',
      clear: () => '',
      readPixels: (a) => `${a[2]}x${a[3]}`,
      finish: () => '',
      flush: () => '',
      clientWaitSync: () => '',
      getSyncParameter: () => '',
      getError: () => '',
      getParameter: () => '',
      getExtension: (a) => String(a[0]),
    }
    for (const key of Object.getOwnPropertyNames(C)) {
      const d = Object.getOwnPropertyDescriptor(C, key)
      if (!d || typeof d.value !== 'function') continue
      const real = d.value
      if (key === 'shaderSource')
        C[key] = function (shader, source) {
          sources.set(shader, String(source))
          return real.call(this, shader, source)
        }
      else if (key === 'attachShader')
        C[key] = function (program, shader) {
          const list = attached.get(program) ?? []
          list.push(shader)
          attached.set(program, list)
          return real.call(this, program, shader)
        }
      else if (WHAT[key]) {
        const what = WHAT[key]
        const use = key === 'useProgram'
        C[key] = function (...a) {
          if (use) current = a[0]
          const t = performance.now()
          try {
            return real.apply(this, a)
          } finally {
            const ms = performance.now() - t
            if (ms >= 5) {
              let name = ''
              try {
                name = what(a)
              } catch {
                name = ''
              }
              w.pieces.push([Math.round(t), Math.round(ms), key, name])
            }
          }
        }
      }
    }
  }
  if (pieces) {
    // The sound's own pieces: the making of its context, and each call of it that takes 5 ms and more.
    const note = (t, call, what) => {
      const ms = performance.now() - t
      if (ms >= 5) w.pieces.push([Math.round(t), Math.round(ms), call, what])
    }
    for (const name of ['AudioContext', 'webkitAudioContext']) {
      const Real = window[name]
      if (typeof Real !== 'function') continue
      window[name] = new Proxy(Real, {
        construct(target, a, newTarget) {
          const t = performance.now()
          try {
            return Reflect.construct(target, a, newTarget)
          } finally {
            note(t, `new ${name}`, '')
          }
        },
      })
    }
    const B = window.BaseAudioContext?.prototype
    if (B)
      for (const key of ['decodeAudioData', 'createBuffer', 'createBufferSource', 'createGain', 'createConvolver', 'createDynamicsCompressor', 'createBiquadFilter'])
        if (typeof B[key] === 'function') {
          const real = B[key]
          B[key] = function (...a) {
            const t = performance.now()
            try {
              return real.apply(this, a)
            } finally {
              note(t, key, key === 'decodeAudioData' ? `${a[0]?.byteLength ?? 0} bytes` : '')
            }
          }
        }
    const A = window.AudioContext?.prototype
    if (A && typeof A.resume === 'function') {
      const real = A.resume
      A.resume = function (...a) {
        const t = performance.now()
        try {
          return real.apply(this, a)
        } finally {
          note(t, 'resume', '')
        }
      }
    }
  }
  // A picture that is taken away. The browser's own word of it, and each call of the page that gives it up: the way
  // down to that call says whose hand it was.
  for (const type of ['webglcontextlost', 'webglcontextrestored'])
    window.addEventListener(type, (e) => mark(Math.round(performance.now()), type === 'webglcontextlost' ? 'lost' : 'restored', e.isTrusted ? 'the browser' : 'an event the page made'), true)
  const G = window.WebGL2RenderingContext?.prototype
  if (G) {
    const ask = G.getExtension
    G.getExtension = function (name) {
      const x = ask.call(this, name)
      if (x && String(name) === 'WEBGL_lose_context' && !Object.hasOwn(x, 'loseContext')) {
        try {
          const lose = x.loseContext
          x.loseContext = function () {
            const way = String(new Error('way').stack ?? '')
              .split('\n')
              .slice(2, 8)
              .map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//g, ''))
            mark(Math.round(performance.now()), 'lose', way.join(' < ').slice(0, 600))
            return lose.call(this)
          }
        } catch {
          // An object that cannot be watched is left as it is.
        }
      }
      return x
    }
  }
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const c = getContext.call(this, kind, ...rest)
    if (c && (kind === 'webgl2' || kind === 'webgl') && !w.gl) {
      const info = c.getExtension('WEBGL_debug_renderer_info')
      w.gl = {
        kind,
        renderer: String(info ? c.getParameter(info.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER)),
        vendor: String(info ? c.getParameter(info.UNMASKED_VENDOR_WEBGL) : c.getParameter(c.VENDOR)),
        parallel: (c.getSupportedExtensions() ?? []).includes('KHR_parallel_shader_compile'),
      }
    }
    return c
  }
  window.addEventListener(
    'pointerdown',
    (e) => {
      const on = e.target instanceof Element && !!e.target.closest('[data-control="shake"]')
      w.downs.push({ at: Math.round(performance.now()), stamp: Math.round(e.timeStamp), on, trusted: e.isTrusted })
    },
    true,
  )
  new MutationObserver((list) => {
    for (const m of list) {
      const el = m.target
      if (!(el instanceof Element)) continue
      const at = Math.round(performance.now())
      const value = el.getAttribute(m.attributeName ?? '')
      if (m.attributeName === 'data-first-picture' || m.attributeName === 'data-made' || m.attributeName === 'data-detail' || m.attributeName === 'data-audio') {
        mark(at, m.attributeName.slice(5), value)
        if (m.attributeName === 'data-first-picture') tell('first', {})
        if (m.attributeName === 'data-first-picture' && !styled && (sheet || document.getElementById('pre'))) {
          styled = true
          let read
          try {
            read = styles()
          } catch (error) {
            read = { failed: String(error) }
          }
          tell('story', { what: 'styles', value: JSON.stringify(read) })
          setTimeout(() => {
            try {
              tell('story', { what: 'view', value: JSON.stringify({ ...view(), sheetStands: sheet ? document.adoptedStyleSheets.includes(sheet) : null }) })
            } catch {
              return
            }
          }, 5000)
        }
        if (m.attributeName === 'data-made' && value === 'ready') tell('ready', {})
      } else if (m.attributeName === 'data-live') {
        // The reveal begins: the page sets this mark on its canvas, and the canvas comes in.
        mark(at, 'live', value)
        if (value !== null) tell('live', {})
      } else if (m.attributeName === 'data-pre' || m.attributeName === 'hidden') {
        // The pre-loader: shown by the page's first script, `on` while it works, `out` as it goes.
        if (el.matches('.pre')) mark(at, 'pre', m.attributeName === 'hidden' ? (value === null ? 'shown' : 'hidden') : value)
      } else if (m.attributeName === 'aria-disabled' && el.matches('[data-control="shake"]')) w.busy.push({ at, held: value === 'true' })
      else if (m.attributeName === 'aria-pressed' && value === 'true' && el.hasAttribute('data-season')) w.season.push({ at, season: el.getAttribute('data-season') })
    }
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-first-picture', 'data-made', 'data-detail', 'data-audio', 'data-live', 'data-pre', 'hidden', 'aria-disabled', 'aria-pressed'] })
  const canvasWatch = () => {
    const canvas = document.querySelector('canvas')
    if (canvas)
      new MutationObserver(() => {
        if (canvas.style.transition !== 'none' || w.marks.some((m) => m.mark === 'handed')) return
        mark(Math.round(performance.now()), 'handed', getComputedStyle(canvas).opacity)
        tell('handed', {})
      }).observe(canvas, { attributes: true, attributeFilter: ['style'] })
    // The pre-loader, where the page has one: the step it shows, each time it changes, and the moment it is taken away.
    const pre = document.querySelector('.pre')
    const step = pre?.querySelector('.pre-step')
    if (!pre || !step || !pre.parentNode) return
    const shown = () => {
      const text = step.textContent ?? ''
      if (w.steps.at(-1)?.[1] === text) return
      w.steps.push([Math.round(performance.now()), text])
      tell('story', { what: 'step', value: text })
    }
    shown()
    new MutationObserver(shown).observe(step, { childList: true, characterData: true, subtree: true })
    const gone = new MutationObserver(() => {
      if (pre.isConnected) return
      mark(Math.round(performance.now()), 'pre', 'gone')
      gone.disconnect()
    })
    gone.observe(pre.parentNode, { childList: true })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', canvasWatch, { once: true })
  else canvasWatch()
}

/**
 * What the page's thread ran, by the profile, between two of the page's times: the heaviest way down from the top, each
 * function with the time spent in it and below it, and the functions that ran longest themselves.
 */
function ran(profile, beaconAt) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
  const parent = new Map()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const times = []
  let t = profile.startTime
  for (let i = 0; i < profile.samples.length; i++) times.push((t += profile.timeDeltas[i]))
  const inBeacon = (id) => {
    for (let n = id; n !== undefined; n = parent.get(n)) if (nodes.get(n).callFrame.functionName === '__beacon285') return true
    return false
  }
  let at = profile.samples.length - 1
  while (at >= 0 && !inBeacon(profile.samples[at])) at--
  if (at < 0) return null
  while (at > 0 && inBeacon(profile.samples[at - 1])) at--
  const zero = times[at] / 1000 - beaconAt
  const label = (n) => {
    const f = n.callFrame
    const where = f.url ? ` ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}:${f.columnNumber + 1}` : ''
    return `${f.functionName || '(no name)'}${where}`
  }
  return (fromMs, forMs) => {
    const a = (fromMs + zero) * 1000
    const b = (fromMs + forMs + zero) * 1000
    const self = new Map()
    const whole = new Map()
    let all = 0
    for (let i = 0; i < times.length; i++) {
      if (times[i] < a || times[i] >= b) continue
      const ms = ((times[i + 1] ?? times[i] + 1000) - times[i]) / 1000
      all += ms
      const leaf = profile.samples[i]
      self.set(leaf, (self.get(leaf) ?? 0) + ms)
      for (let n = leaf; n !== undefined; n = parent.get(n)) whole.set(n, (whole.get(n) ?? 0) + ms)
    }
    const way = []
    let n = profile.nodes[0]
    for (;;) {
      const below = (n.children ?? []).map((c) => nodes.get(c)).filter((c) => whole.has(c.id)).sort((x, y) => whole.get(y.id) - whole.get(x.id))[0]
      if (!below || whole.get(below.id) < all * 0.05) break
      way.push(`${label(below)} ${Math.round(whole.get(below.id))}`)
      n = below
    }
    const bySelf = new Map()
    for (const [id, ms] of self) {
      const k = label(nodes.get(id))
      bySelf.set(k, (bySelf.get(k) ?? 0) + ms)
    }
    const longest = [...bySelf].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, ms]) => `${k} ${Math.round(ms)}`)
    return { sampledMs: Math.round(all), way, ranLongest: longest }
  }
}

/** The machine's free memory in percent: on a Mac by its own command memory_pressure, elsewhere by /proc/meminfo. */
const freeMemory = () =>
  new Promise((resolve) => {
    if (process.platform === 'darwin')
      execFile('memory_pressure', [], { timeout: 4000 }, (_error, stdout) => {
        const m = /free percentage:\s*(\d+)%/.exec(String(stdout ?? ''))
        resolve(m ? Number(m[1]) : null)
      })
    else {
      try {
        const text = fs.readFileSync('/proc/meminfo', 'utf8')
        const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(text)?.[1])
        resolve(Math.round((kb('MemAvailable') / kb('MemTotal')) * 100))
      } catch {
        resolve(null)
      }
    }
  })

let loadsBegun = 0

async function load(browser, base, season, quality, press) {
  const loadNo = ++loadsBegun
  const asked = [quality === 'plain' ? '' : `quality=${quality}`, season === 'plain' ? '' : `season=${season}`].filter(Boolean)
  const query = asked.length ? `?${asked.join('&')}` : ''
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const messages = []
  let counting = true
  page.on('console', (m) => {
    if (!counting || isReadbackNotice(m.type(), m.text())) return
    const from = m.location()?.url ?? ''
    // The page names its own icon. Only the document the profile is begun on makes the browser ask for this one.
    if (args.profile === true && from === `${base}favicon.ico`) return
    if (m.type() === 'error' || m.type() === 'warning') messages.push(`${m.type()}: ${m.text()}${from ? ` (${from})` : ''}`)
  })
  const clock = (wall) => new Date(wall).toISOString().slice(11, 23)
  // What stood on the screen: a shot of the page, kept as a file beside the table.
  const shots = []
  let open = true
  let losses = 0
  const shot = async (tag) => {
    if (!open) return
    const file = `${name}-load${loadNo}-${tag}.png`
    const wall = Date.now()
    try {
      await page.screenshot({ path: path.join(out, file), timeout: 25000 })
      shots.push({ tag, file, utc: clock(wall), tookMs: Date.now() - wall })
    } catch (error) {
      shots.push({ tag, utc: clock(wall), failed: String(error?.message ?? error).split('\n')[0].slice(0, 200) })
    }
  }
  // When the picture was last lost with no new document and no context given back since, by this tool's clock.
  let lostAt = null
  page.on('pageerror', (e) => {
    if (!counting) return
    messages.push(`pageerror: ${e.message}`)
    if (/no WebGL2/.test(e.message)) lostAt = Date.now()
  })
  const told = { first: null, ready: null, live: null, handed: null, rect: null }
  let sent = null
  // The story of every document of this load as the page tells it, and what the browser says beside it.
  const story = []
  const said = []
  const failedRequests = []
  const navigations = []
  let documentsBegun = 0
  page.on('console', (m) => counting && said.length < 400 && said.push({ wall: Date.now(), type: m.type(), text: m.text().slice(0, 300) }))
  page.on('requestfailed', (q) => counting && failedRequests.length < 200 && failedRequests.push({ wall: Date.now(), url: q.url(), why: q.failure()?.errorText ?? '' }))
  page.on('response', (s) => counting && s.status() >= 400 && failedRequests.length < 200 && failedRequests.push({ wall: Date.now(), url: s.url(), why: `answer ${s.status()}` }))
  page.on('framenavigated', (f) => f === page.mainFrame() && navigations.push({ wall: Date.now(), url: f.url() }))
  await page.exposeBinding('__tell', (_source, text) => {
    const m = JSON.parse(text)
    const wall = m.origin + m.at
    if (m.kind === 'rect') told.rect = m.rect
    else if (m.kind === 'document') {
      documentsBegun++
      // A new document: what was told belongs to the one before, and the new one has its own chance.
      story.push({ origin: Math.round(m.origin), at: Math.round(m.at), what: 'document', value: m.href })
      for (const k of Object.keys(told)) told[k] = null
      lostAt = null
    } else if (m.kind === 'story') {
      story.push({ origin: Math.round(m.origin), at: Math.round(m.at), what: m.what, value: m.value })
      if (m.what === 'lost') {
        lostAt = Date.now()
        const k = ++losses
        for (const s of [2, 10]) void sleep(s * 1000).then(() => shot(`lost${k}-${s}s`)).catch(() => undefined)
      }
      if (m.what === 'restored') lostAt = null
    } else {
      // With the canvas in full sight from the beginning: what stood on the screen 5 s after the first picture of each document.
      if (m.kind === 'first' && !told.first && sheetAsked === 'view') {
        const k = documentsBegun
        void sleep(5000).then(() => shot(`first${k}-5s`)).catch(() => undefined)
      }
      // Only for trying this tool: the picture of every document is taken away so long after its first picture.
      if (m.kind === 'first' && !told.first && typeof args.lose === 'string')
        void sleep(Number(args.lose) * 1000).then(() => page.evaluate(() => document.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()).catch(() => undefined))
      told[m.kind] ??= { wall, at: m.at, origin: m.origin }
    }
  })
  await page.addInitScript(watch, [args.pieces === true, args.profile === true, SHEETS[sheetAsked], sheetAsked])
  const cdp = await context.newCDPSession(page)
  let profiling = false
  if (args.profile === true) {
    try {
      // A page of the same origin first, so that the profile is begun in the process that will run the page.
      await page.goto(`${base}build.json`, { waitUntil: 'commit' })
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
      await cdp.send('Profiler.start')
      profiling = true
    } catch (error) {
      console.log(`no profile: ${error?.message ?? error}`)
    }
  }
  const mouse = (type, x, y, more = {}) => void cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...more }).catch(() => undefined)
  // The machine's free memory, once a second while the load runs, each reading with its time.
  const memory = []
  let reading = false
  const memoryTimer = setInterval(() => {
    if (reading) return
    reading = true
    const wall = Date.now()
    void freeMemory().then((free) => {
      memory.push([wall, free])
      reading = false
    })
  }, 1000)
  // A load that throws leaves this timer behind it: it does not keep the tool from ending.
  memoryTimer.unref()
  const began = Date.now()
  const beganUtc = utc()
  await page.goto(base + query, { waitUntil: 'commit' })
  const lostForLong = () => lostAt !== null && Date.now() - lostAt > LOST_MS
  const over = () => Date.now() - began > limitMs || lostForLong()
  const read = () =>
    page
      .evaluate(() => {
        const w = window.__m
        return { t: performance.now(), busy: w.busy, season: w.season, downs: w.downs, ready: w.marks.some((m) => m.mark === 'made' && m.value === 'ready') }
      })
      .catch(() => null)
  let ended = 'the limit'
  // The season the page stands in when it is pressed: the one asked for, or at the plain address the one the page shows.
  let stoodIn = season === 'plain' ? null : season
  let stood = null
  // The document the press was sent to, by its beginning: a page that loads itself anew is another document.
  let pressedIn = null
  const whole = () => !!(told.ready && told.live && told.handed)
  while (!told.first && !over()) await sleep(20)
  if (told.first && press !== 'none') {
    if (press === 'ready') {
      while (!told.ready && !over()) await sleep(50)
      if (told.ready) await sleep(Math.max(0, told.ready.wall + AFTER_READY_MS - Date.now()))
    } else if (press === 'after') {
      // No press before the reveal: the mark "ready", the canvas come in, and 3 s more.
      while (!whole() && !over()) await sleep(50)
      if (whole()) await sleep(Math.max(0, Math.max(told.ready.wall, told.handed.wall) + SETTLE_MS - Date.now()))
    } else await sleep(Math.max(0, told.first.wall + Number(press) * 1000 - Date.now()))
    while (!told.rect && !over()) await sleep(20)
    if (told.rect && (press !== 'ready' || told.ready) && (press !== 'after' || whole())) {
      // Just before the press: where SHAKE stands now, what lies on top there, and the season the page stands in.
      stood = await page
        .evaluate(() => {
          const b = document.querySelector('[data-control="shake"]')
          const r = b?.getBoundingClientRect()
          const at = r && r.width ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] : null
          const top = at ? document.elementFromPoint(at[0], at[1]) : null
          const named = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.split(' ')[0]}` : ''}`
          return {
            at: Math.round(performance.now()),
            rect: at,
            onTop: !top ? 'nothing' : top.closest('[data-control="shake"]') ? 'SHAKE' : named(top),
            held: b?.getAttribute('aria-disabled') === 'true',
            season: document.querySelector('[data-season][aria-pressed="true"]')?.getAttribute('data-season') ?? null,
          }
        })
        .catch(() => null)
      if (season === 'plain') stoodIn = stood?.season ?? null
      const [x, y] = stood?.rect ?? told.rect
      mouse('mouseMoved', x, y)
      mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
      sent = Date.now()
      pressedIn = told.first?.origin ?? null
      await sleep(60)
      mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 })
      let freeFrom = null
      while (!over()) {
        const now = await read()
        const sentAt = sent - (pressedIn ?? 0)
        if (told.first?.origin !== pressedIn) {
          // The page began a new document after the press: nothing more of this press can be read there.
          if (whole()) {
            await sleep(SETTLE_MS)
            ended = 'a new document after the press, come in whole'
            break
          }
        } else if (now) {
          const held = now.busy.find((b) => b.held && b.at >= sentAt - 50)
          const free = held && now.busy.at(-1) && !now.busy.at(-1).held
          if (free) {
            freeFrom ??= Date.now()
            if (Date.now() - freeFrom >= SETTLE_MS) {
              ended = 'the landing and 3 s of rest'
              break
            }
          } else freeFrom = null
        }
        await sleep(200)
      }
    }
  }
  if (told.first && (press === 'none' || args.on === true)) {
    while (!told.ready && !over()) await sleep(100)
    if (told.ready) {
      await sleep(SETTLE_MS)
      if (press === 'none') ended = 'the mark ready and 3 s'
    }
  }
  if (ended === 'the limit' && lostForLong()) ended = 'the picture gone for 60 s with no new document'
  const got = await page
    .evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0]
      return {
        ...window.__m,
        now: performance.now(),
        agent: navigator.userAgent,
        cores: navigator.hardwareConcurrency,
        live: document.querySelector('canvas')?.dataset.live !== undefined,
        // The browser's own first paints, the page's own marks of its pre-loader's steps, and the document's milestones.
        paints: performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)]),
        named: performance.getEntriesByType('mark').filter((e) => e.name.startsWith('pre:')).map((e) => [Math.round(e.startTime), e.name.slice(4)]),
        nav: nav ? { responseEnd: Math.round(nav.responseEnd), domContentLoaded: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd) } : null,
        seasonAtTheEnd: document.querySelector('[data-season][aria-pressed="true"]')?.getAttribute('data-season') ?? null,
      }
    })
    .catch(() => null)
  await shot('end')
  open = false
  // What the browser itself takes to make a sound context, the first and one more: the page's sound makes its own at the
  // first press. Only after a press, because a browser warns of one made before, and after everything else is read.
  counting = false
  const sound =
    sent === null
      ? null
      : await page
          .evaluate(async () => {
            const C = window.AudioContext ?? window.webkitAudioContext
            const made = []
            for (let i = 0; C && i < 2; i++) {
              const t = performance.now()
              const c = new C()
              made.push({ ms: Math.round(performance.now() - t), state: c.state, rate: c.sampleRate })
              await c.close().catch(() => undefined)
            }
            return made
          })
          .catch((error) => [{ failed: String(error?.message ?? error) }])
  const profile = profiling ? await cdp.send('Profiler.stop').then((r) => r.profile, () => null) : null
  clearInterval(memoryTimer)
  await context.close()
  const short = (url) => (url.startsWith(base) ? `/${url.slice(base.length)}` : url)
  // Each document of the load with its own story, in its own ms.
  const documents = []
  for (const e of story) {
    if (e.what === 'document') documents.push({ href: short(e.value), begunUtc: clock(e.origin), origin: e.origin, events: [] })
    else (documents.find((d) => d.origin === e.origin) ?? documents.at(-1))?.events.push({ at: e.at, what: e.what, value: e.value })
  }
  const beside = {
    documents,
    navigations: navigations.map((x) => ({ utc: clock(x.wall), url: short(x.url) })),
    failedRequests: failedRequests.map((x) => ({ utc: clock(x.wall), url: short(x.url), why: x.why })),
    said: said.map((x) => ({ utc: clock(x.wall), type: x.type, text: x.text })),
    shots,
    memory: memory.map(([wall, free]) => [clock(wall), wall, free]),
  }
  if (!got) return { name, season, quality, pressAsked: press, query, beganUtc, endedUtc: utc(), endedBy: ended, failed: 'the page gave nothing back', messages, ...beside }
  const first = got.marks.find((m) => m.mark === 'first-picture')?.at ?? null
  const rel = (t) => (t === null || t === undefined || first === null ? null : Math.round(t - first))
  const ready = got.marks.find((m) => m.mark === 'made' && m.value === 'ready')?.at ?? null
  const detail = got.marks.find((m) => m.mark === 'detail' && m.value === 'ready')?.at ?? null
  const sentByTool = sent === null || pressedIn === null || told.first?.origin !== pressedIn ? null : Math.round(sent - pressedIn)
  const down = sentByTool === null ? null : (got.downs.find((d) => d.on && d.at >= sentByTool - 50) ?? null)
  // the press's own time is the input's stamp, which the browser gives it when it comes in, however late the page takes it
  const sentAt = down ? down.stamp : sentByTool
  const handed = got.marks.find((m) => m.mark === 'handed')?.at ?? null
  const held = sentAt === null ? null : (got.busy.find((b) => b.held && b.at >= sentAt - 50)?.at ?? null)
  const freed = held === null ? null : (got.busy.find((b) => !b.held && b.at > held)?.at ?? null)
  const landedOn = freed === null ? null : (got.season.filter((s) => s.at <= freed + 50).at(-1)?.season ?? stoodIn)
  const wanted = press === 'none' || stoodIn === null ? null : nextOf(stoodIn)
  const paint = (which) => got.paints.find((p) => p[0] === which)?.[1] ?? null
  const live = got.marks.find((m) => m.mark === 'live' && m.value !== null)?.at ?? null
  const pre = (value) => got.marks.find((m) => m.mark === 'pre' && m.value === value)?.at ?? null
  // The steps the pre-loader named: its own marks in the browser's timeline, or else what its line was seen to show.
  const steps = got.named.length ? got.named : got.steps
  // Before the loader's first mark the step is the one its line holds from the start, once the loader is shown.
  const stepAt = (t) => steps.filter((s) => s[0] <= t).at(-1)?.[1] ?? (pre('shown') !== null && t >= pre('shown') ? (got.steps[0]?.[1] ?? null) : null)
  const partOf = (from) => {
    if (sentAt !== null && from >= sentAt) return freed !== null && from >= freed ? 'after the landing' : 'in the shake'
    if (live === null) return 'no reveal seen'
    if (from < live) return 'before the reveal'
    return handed !== null && from < handed ? 'in the reveal' : 'after the reveal'
  }
  const stands = got.stands.map(([from, ms]) => ({
    from: rel(from),
    ms,
    at: from,
    part: partOf(from),
    step: stepAt(from),
    stepAtItsEnd: stepAt(from + ms + 20),
    afterPress: sentAt === null ? null : from - sentAt,
    inShake: sentAt !== null && from >= sentAt && freed !== null && from < freed,
    overPress: sentAt !== null && from < sentAt && from + ms > sentAt,
  }))
  const pieces = got.pieces === null ? null : got.pieces.map(([from, ms, call, what]) => ({ from: rel(from), at: from, ms, call, what: named(what) }))
  if (pieces)
    for (const s of stands) {
      const from = s.from + (first ?? 0)
      const inside = pieces.filter((p) => p.at >= from - 2 && p.at < from + s.ms)
      s.cardMs = inside.reduce((sum, p) => sum + p.ms, 0)
      s.longest = [...inside].sort((a, b) => b.ms - a.ms).slice(0, 4).map((p) => `${p.call} ${p.ms} ms${p.what ? ` (${p.what})` : ''}`)
    }
  const windows = []
  if (profile && got.beacon !== null) {
    try {
      fs.writeFileSync(path.join(out, `${name}-${season}-${quality}-${press}.cpuprofile`), JSON.stringify(profile))
      const by = ran(profile, got.beacon)
      if (by) for (const s of stands) Object.assign(s, by(s.from + (first ?? 0), s.ms))
      if (by && first !== null) windows.push({ what: 'the first 5 s after the first picture', ...by(first, 5000) })
      if (by && sentAt !== null && freed !== null) windows.push({ what: 'from the press to the landing', ...by(sentAt, freed - sentAt) })
    } catch (error) {
      console.log(`the profile was not read: ${error?.message ?? error}`)
    }
  }
  const inShake = stands.filter((s) => s.inShake)
  // Every time no frame came for 1 s and more, in ms of the page and the whole load through, before the first picture too.
  const noFrameOfThePage = got.frames
    .slice(1)
    .map((f, i) => ({ at: got.frames[i], ms: f - got.frames[i] }))
    .filter((g) => g.ms >= 1000)
    .map((g) => ({ ...g, part: partOf(g.at), step: stepAt(g.at) }))
  const parts = ['before the reveal', 'in the reveal', 'after the reveal', 'in the shake', 'after the landing', 'no reveal seen']
    .map((part) => {
      const of = stands.filter((s) => s.part === part)
      const longest = of.reduce((m, s) => (m === null || s.ms > m.ms ? s : m), null)
      const still = noFrameOfThePage.filter((g) => g.part === part)
      const stillest = still.reduce((m, g) => (m === null || g.ms > m.ms ? g : m), null)
      return {
        part,
        stands: of.length,
        over2s: of.filter((s) => s.ms > 2000).length,
        togetherMs: of.reduce((sum, s) => sum + s.ms, 0),
        longestMs: longest?.ms ?? 0,
        longestFromMs: longest?.at ?? null,
        longestStep: longest?.step ?? null,
        longestStepAtItsEnd: longest?.stepAtItsEnd ?? null,
        noFrame: still.length,
        noFrameOver2s: still.filter((g) => g.ms > 2000).length,
        longestNoFrameMs: stillest?.ms ?? 0,
        longestNoFrameFromMs: stillest?.at ?? null,
        longestNoFrameStep: stillest?.step ?? null,
      }
    })
    .filter((p) => p.stands > 0 || (p.part === 'in the shake' || p.part === 'after the landing' ? sentAt !== null : p.part !== 'no reveal seen' && live !== null))
  const gaps = (from, to) => {
    const f = got.frames.filter((t) => t >= from && t <= to)
    const d = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b)
    return { frames: f.length, middleMs: d.length ? d[Math.floor(d.length / 2)] : null, longestMs: d.length ? d.at(-1) : null }
  }
  // The picture can stand while the thread is free: a frame that the browser does not ask the page for is no stand above.
  const atRest = first === null ? null : gaps(first, sentAt ?? got.now)
  const after = first === null ? [] : got.frames.filter((f) => f >= first)
  const noFrame = after
    .slice(1)
    .map((f, i) => ({ from: rel(after[i]), ms: f - after[i] }))
    .filter((g) => g.ms >= 1000 && g.ms >= 3 * (atRest?.middleMs ?? 0))
  // The sign of life of a loader: the frames the browser asked the page for from its first paint to the beginning of
  // the reveal, the gaps between two of them, and the whole time. The loop that keeps them stands in every load.
  let life = null
  try {
    const from = paint('first-paint')
    if (from !== null && live !== null) {
      const inside = got.frames.filter((f) => f >= from && f <= live)
      const between = inside.slice(1).map((f, i) => ({ from: inside[i], ms: f - inside[i] }))
      const long = between.filter((g) => g.ms > 2000)
      life = {
        fromMs: from,
        toMs: live,
        wholeMs: Math.round(live - from),
        frames: inside.length,
        gapsOver2000: long.length,
        longestGapMs: between.reduce((m, g) => Math.max(m, g.ms), 0),
        over2000: long.map((g) => [g.from, g.ms]),
      }
    }
  } catch (e) {
    life = { failed: String(e?.message ?? e) }
  }
  return {
    name,
    season,
    quality,
    pressAsked: press,
    query,
    beganUtc,
    endedUtc: utc(),
    endedBy: ended,
    build,
    renderer: got.gl?.renderer ?? null,
    vendor: got.gl?.vendor ?? null,
    linksAside: got.gl?.parallel ?? null,
    agent: got.agent,
    cores: got.cores,
    size: `${width}x${height}`,
    firstPictureMs: first,
    ofThePageMs: {
      firstPaint: paint('first-paint'),
      firstContentfulPaint: paint('first-contentful-paint'),
      firstPicture: first,
      ready,
      revealBegun: live,
      revealEnded: handed,
      loaderShown: pre('shown'),
      loaderGoing: pre('out'),
      loaderGone: pre('gone'),
      pressSent: sentAt,
      shakeHeld: held,
      landed: freed,
      read: Math.round(got.now),
      ...(got.nav ?? {}),
    },
    steps: steps.map(([at, step]) => ({ at, step })),
    stepsShown: got.steps.map(([at, step]) => ({ at, step })),
    parts,
    noFrameOfThePage,
    firstFrameAskedMs: got.frames[0] ?? null,
    stoodAtThePress: stood,
    seasonAtTheEnd: got.seasonAtTheEnd,
    liveMark: got.live,
    handedOverAfterFirstMs: rel(handed),
    marks: got.marks.map((m) => ({ ...m, at: rel(m.at) })),
    detailReadyAfterFirstMs: rel(detail),
    readyAfterFirstMs: rel(ready),
    press:
      sentAt === null
        ? null
        : {
            sentAfterFirstMs: rel(sentAt),
            sentAfterReadyMs: ready === null || ready > sentAt ? null : Math.round(sentAt - ready),
            madeAtThePress: ready !== null && ready <= sentAt ? 'ready' : 'making',
            takenAfterSentMs: down ? down.at - down.stamp : null,
            heldAfterSentMs: held === null ? null : held - sentAt,
            landedAfterSentMs: freed === null ? null : freed - sentAt,
            stoodIn,
            landedOn,
            wanted,
            right: wanted !== null && landedOn === wanted,
            framesInShake: freed === null ? null : gaps(sentAt, freed),
          },
    standsInShake: inShake.length,
    longestInShakeMs: inShake.reduce((m, s) => Math.max(m, s.ms), 0),
    standOverThePressMs: stands.find((s) => s.overPress)?.ms ?? 0,
    stands,
    longTasks: got.long === null ? null : got.long.map(([from, ms]) => ({ from: rel(from), ms })),
    pieces: pieces === null ? null : pieces.map(({ at: _at, ...p }) => p),
    framesAtRest: atRest,
    noFrame,
    life,
    frameTimesMs: got.frames,
    windows,
    soundContext: sound,
    messages,
    ...beside,
  }
}

const line = (r) => {
  if (r.failed) return `${r.season} ${r.quality} press ${r.pressAsked}: ${r.failed}`
  const p = r.press
  const s = (ms) => (ms === null || ms === undefined ? 'not read' : `${(ms / 1000).toFixed(2)} s`)
  const list = (xs) => (xs.length ? xs.map((x) => `${x.ms} ms from ${s(x.afterPress ?? x.from)}`).join(', ') : 'none')
  const head = `${r.season} ${r.quality} press ${r.pressAsked}: first picture ${s(r.firstPictureMs)} of the page, handed over ${s(r.handedOverAfterFirstMs)} after it, ready ${s(r.readyAfterFirstMs)} after it, a frame at rest ${r.framesAtRest?.middleMs ?? 'not read'} ms`
  if (!p) return `${head}, no press; stands of 200 ms and more: ${r.stands.length}, longest ${r.stands.reduce((m, x) => Math.max(m, x.ms), 0)} ms; messages ${r.messages.length}; ended by ${r.endedBy}`
  return `${head}; press sent ${s(p.sentAfterFirstMs)} after the first picture (mark ${p.madeAtThePress}), taken ${s(p.takenAfterSentMs)} later, SHAKE held ${s(p.heldAfterSentMs)}, landed ${s(p.landedAfterSentMs)} after the press on ${p.landedOn} (${p.right ? 'right' : `WRONG, wanted ${p.wanted}`}); a stand over the press: ${r.standOverThePressMs} ms; stands begun in the shake: ${list(r.stands.filter((x) => x.inShake))}; messages ${r.messages.length}; ended by ${r.endedBy}${r.soundContext?.length ? `; a sound context of the browser's own, made after all this: ${r.soundContext.map((c) => (c.failed ? `failed (${c.failed})` : `${c.ms} ms`)).join(', then ')}` : ''}`
}

/** The readings in ms of the page, a line for each part of the load and one for each stand. */
const more = (r) => {
  if (r.failed || !r.ofThePageMs) return []
  const t = r.ofThePageMs
  const ms = (x) => (x === null || x === undefined ? 'not read' : `${x}`)
  const said = (x) => (x === null || x === undefined ? 'none' : `"${x}"`)
  const lines = [
    `of the page, ms: the first frame asked for ${ms(r.firstFrameAskedMs)}, first paint ${ms(t.firstPaint)}, first contentful paint ${ms(t.firstContentfulPaint)}, first picture ${ms(t.firstPicture)}, ready ${ms(t.ready)}, reveal begun ${ms(t.revealBegun)}, reveal ended ${ms(t.revealEnded)}; the loader shown ${ms(t.loaderShown)}, going ${ms(t.loaderGoing)}, gone ${ms(t.loaderGone)}; document parsed ${ms(t.domContentLoaded)}, loaded ${ms(t.load)}; read at ${ms(t.read)}`,
  ]
  if (r.life && !r.life.failed) lines.push(`frames from the first paint to the beginning of the reveal: ${r.life.frames}, gaps of more than 2000 ms between two of them: ${r.life.gapsOver2000}, the longest gap ${r.life.longestGapMs} ms, the whole time ${r.life.wholeMs} ms`)
  if (r.press) lines.push(`the press, ms of the page: sent ${ms(t.pressSent)} with ${r.stoodAtThePress?.onTop ?? 'not read'} on top where SHAKE stood and the page in ${r.press.stoodIn ?? 'a season not read'}, SHAKE held ${ms(t.shakeHeld)}, landed ${ms(t.landed)} in ${r.press.landedOn ?? 'no season read'}; the season at the end ${r.seasonAtTheEnd ?? 'not read'}`)
  for (const p of r.parts) {
    lines.push(`stands of 200 ms and more ${p.part}: ${p.stands}, over 2 s: ${p.over2s}, together ${p.togetherMs} ms${p.stands ? `, the longest ${p.longestMs} ms from ${p.longestFromMs} with the step ${said(p.longestStep)}${p.longestStepAtItsEnd !== p.longestStep ? `, at its end ${said(p.longestStepAtItsEnd)}` : ''}` : ''}`)
    lines.push(`no frame for 1 s and more ${p.part}: ${p.noFrame}, over 2 s: ${p.noFrameOver2s}${p.noFrame ? `, the longest ${p.longestNoFrameMs} ms from ${p.longestNoFrameFromMs} with the step ${said(p.longestNoFrameStep)}` : ''}`)
  }
  for (const x of r.stands) lines.push(`a stand of ${x.ms} ms from ${x.at}, ${x.part}, step ${said(x.step)}${x.stepAtItsEnd !== x.step ? `, at its end ${said(x.stepAtItsEnd)}` : ''}`)
  for (const g of r.noFrameOfThePage) lines.push(`no frame for ${g.ms} ms from ${g.at} of the page, ${g.part}, step ${said(g.step)}`)
  if (r.steps.length) lines.push(`the steps the loader named, ms of the page: ${r.steps.map((x) => `${x.at} "${x.step}"`).join(', ')}`)
  return lines
}

/** The documents of a load, each with its own story, and the requests that failed. */
const told = (r) => {
  const lines = []
  for (const [i, d] of (r.documents ?? []).entries()) {
    const marks = d.events.filter((e) => !['step', 'sheet', 'styles', 'view'].includes(e.what)).map((e) => `${e.what}${e.value === null ? ' taken away' : e.value === '' ? '' : ` ${e.value}`} at ${e.at}`)
    const step = d.events.filter((e) => e.what === 'step').at(-1)
    lines.push(`document ${i + 1} of ${r.documents.length}, ${d.href}, begun ${d.begunUtc}: ${marks.join('; ') || 'nothing told'}${step ? `; the last step named: "${step.value}" at ${step.at}` : ''}`)
  }
  for (const [i, d] of (r.documents ?? []).entries())
    for (const e of d.events.filter((x) => ['sheet', 'styles', 'view'].includes(x.what)))
      lines.push(`document ${i + 1}, ${e.what === 'sheet' ? 'the style sheet of this tool as it was set' : e.what === 'view' ? 'the canvas 5 s after the first picture' : 'the styles of the pre-loader at the first picture'}, at ${e.at}: ${e.value}`)
  const free = (r.memory ?? []).filter((x) => x[2] !== null)
  if (free.length) {
    const low = free.reduce((m, x) => (x[2] < m[2] ? x : m))
    lines.push(`the machine's free memory, once a second: ${free.length} readings, the first ${free[0][2]}%, the lowest ${low[2]}% at ${low[0]}, the last ${free.at(-1)[2]}%`)
  }
  for (const q of r.failedRequests ?? []) lines.push(`a request that failed, ${q.utc}: ${q.url} (${q.why})`)
  for (const s of r.shots ?? []) lines.push(s.file ? `a shot of the page, ${s.tag}, asked for at ${s.utc}, taken in ${s.tookMs} ms: ${s.file}` : `a shot of the page, ${s.tag}, ${s.utc}, was not taken: ${s.failed}`)
  if (r.browserVersion) lines.push(`the browser of this load: version ${r.browserVersion}; ended by ${r.endedBy ?? 'not read'}`)
  return lines
}

const server = await serve({ dist, port: 0 })
// A page that stands for long with a press waiting is not to be offered for closing by the browser.
const begin = () => launch({ local, extraArgs: ['--disable-hang-monitor', ...(process.env.MEASURE_ARGS ?? '').split(' ').filter(Boolean)] })
let browser = await begin()
const results = []
const file = path.join(out, `${name}.json`)
const table = path.join(out, `${name}.txt`)
const version = typeof browser.version === 'function' ? browser.version() : 'not read'
fs.writeFileSync(table, `item 285, measure ${name}: ${dist}, ${build}, ${local ? 'the installed Chrome with the card' : 'the pinned browser, software'}, browser version ${version}, window ${width}x${height}, kind ${kind || 'not named'}, style sheet of this tool ${sheetAsked}, begun ${new Date().toISOString()}\n`)
let failed = 0
for (const season of seasons) {
  for (const quality of qualities) {
    for (const press of presses) {
      let r
      if (args.fresh === true && results.length) {
        await browser.close().catch(() => undefined)
        browser = await begin()
      }
      try {
        r = await load(browser, server.url, season, quality, press)
      } catch (error) {
        r = { name, season, quality, pressAsked: press, failed: `the load threw: ${error?.message ?? error}`, messages: [] }
      }
      r.load = results.length + 1
      r.kind = kind
      r.sheetAsked = sheetAsked
      r.browserVersion = typeof browser.version === 'function' ? browser.version() : 'not read'
      results.push(r)
      if (results.length === 1 && r.renderer) fs.appendFileSync(table, `renderer: ${r.renderer} · links aside: ${r.linksAside} · ${r.agent} · ${r.cores} processors\n`)
      if (r.failed || r.messages.length || (r.press && !r.press.right) || (press !== 'none' && !r.press)) failed++
      const text = `${utc()} load ${r.load}, ${line(r)}`
      console.log(text)
      fs.appendFileSync(table, `${text}\n`)
      for (const m of r.messages ?? []) fs.appendFileSync(table, `    message: ${m}\n`)
      for (const l of [...more(r), ...told(r)]) fs.appendFileSync(table, `    ${l}\n`)
      if (args.pieces === true || args.profile === true)
        for (const x of r.stands ?? []) {
          const card = x.cardMs === undefined ? '' : `: calls of the card ${x.cardMs} ms${x.longest.length ? `; ${x.longest.join('; ')}` : ''}`
          fs.appendFileSync(table, `    stand ${x.ms} ms from ${(x.from / 1000).toFixed(2)} s after the first picture${x.inShake ? ' (in the shake)' : x.overPress ? ' (over the press)' : ''}${card}\n`)
          if (x.way) fs.appendFileSync(table, `        by the profile (${x.sampledMs} ms sampled), the heaviest way down, ms in and below each: ${x.way.join(' > ')}\n        ran longest themselves, ms: ${x.ranLongest.join('; ')}\n`)
        }
      for (const g of r.noFrame ?? []) fs.appendFileSync(table, `    no frame for ${g.ms} ms from ${(g.from / 1000).toFixed(2)} s after the first picture\n`)
      for (const x of r.windows ?? []) fs.appendFileSync(table, `    ${x.what}, by the profile (${x.sampledMs} ms sampled): ran longest themselves, ms: ${x.ranLongest.join('; ')}\n`)
      fs.writeFileSync(file, JSON.stringify(results, null, 1))
    }
  }
}
await browser.close()
await server.close()
const last = `${name}: ${results.length} loads, ${failed} with a message, a wrong landing or no press taken`
console.log(last)
fs.appendFileSync(table, `${last}\n`)
