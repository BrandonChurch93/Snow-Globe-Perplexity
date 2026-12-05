/**
 * The page's answer to a script that does not come (Order 693, M4), as the text of a script. The build writes it into
 * the page's first script (vite.config.ts, index.html), which is in the page itself: it is there where no other script
 * of the page is. Its words are the ones the page has for a globe that stopped (src/copy.ts, `lost`, and `reload` on
 * the one button), in the nodes that `showCannot` makes for them (src/ui/cannot.ts), and the loader goes as it goes
 * wherever the page stays (src/loader/host.ts, `handOver`).
 *
 * Before it says them, and only then, it asks the page's own question (src/core/gl.ts): is a canvas given a context
 * for WebGL2 at all. It asks a canvas of its own, with what the page asks with, once. Where none is given, a second
 * load would end the same: it says the words of a browser that cannot draw, in the nodes `showCannot` makes for
 * those, with no button, and asks for no still where none lies. Those words are handed in by the one who asks
 * (`cannot`; the build reads them out of src/copy.ts, so a new wording follows by itself). It does not ask where the
 * page's later script was given its context already (`lastWord` is there to be called, src/main.ts) or where words
 * stand in the page: a context that was given and then lost is a globe that stopped.
 *
 * Their look is not here. It is the notice's one sheet, which the build writes into the head of every page behind
 * the loader's (src/loader/look.ts, `SAYS_CSS`) and which stays when the loader's sheet goes: this script gives its
 * nodes the names of that sheet and no style of their own. Where the loader's nodes are in the page and shown, on
 * their way out too, the line carries the name by which the sheet holds the words back until the loader's words have
 * gone. No timer and no animation of this script does it, so the words come in any case.
 *
 * The words of a globe that stopped and the names stand here a second time. The build's own file cannot take them
 * from those files: they hang on the page's config, which that file takes in another way, and this file takes nothing
 * from any other. tests/script-lost.test.ts holds the two equal: the words to src/copy.ts, and what this script writes
 * into a page to what `showCannot` writes into the same page, node for node and name for name, and what it asks a
 * canvas with to what src/core/gl.ts asks with. How long the loader takes to go is told by the one who asks (`goMs`,
 * in milliseconds; the build has it from src/loader/look.ts).
 *
 * What decides is an error the browser reports: of the page's own module script, which then never runs, or thrown out
 * of that script and its parts as they start. No clock runs before it: a script that is slow is waited for. Once the
 * page's script runs it gives its own last word (`lastWord`, src/main.ts) and takes it back when the app is there to
 * answer; from then on nothing is heard here. A page that has no way to ask for a still (a capture, a page given no
 * table of stills) is not the visitor's and has none of this.
 *
 * The text is in the manner of the page's first script, for a browser that knows no newer one.
 */
export function answer(goMs: number, cannot: string): string {
  // The sentences, parted as src/ui/cannot.ts parts them: behind every full stop that a space follows.
  const sentences = cannot.split('. ').map((part, i, all) => (i < all.length - 1 ? `${part}.` : part))
  // As a script in a page holds them: they end no script of the page.
  const quoted = JSON.stringify(sentences)
    .replace(/</g, '\\x3c')
    .replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`)
  return `      ;(function () {
        if (!window.stillOf) return
        var WORDS = ["The globe stopped drawing.","Reload the page to try again."]
        var CANNOT = ${quoted}
        var AGAIN = "Reload"
        var said = false
        function calm() {
          try {
            return window.matchMedia('(prefers-reduced-motion: reduce)').matches
          } catch (e) {
            return false
          }
        }
        function draws() {
          try {
            return !!document.createElement('canvas').getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' })
          } catch (e) {
            return false
          }
        }
        function words(ui, lost) {
          var pre = document.getElementById('pre')
          var wait = !!pre && !pre.hidden
          var line = document.createElement('p')
          var all = document.createElement('span')
          var parts = lost ? WORDS : CANNOT
          line.className = 'says' + (lost ? ' says-lost' : '') + (wait ? ' says-wait' : '')
          all.className = 'says-words'
          line.setAttribute('role', 'status')
          for (var i = 0; i < parts.length; i++) {
            var part = document.createElement('span')
            part.textContent = parts[i]
            if (i) all.appendChild(document.createTextNode(' '))
            all.appendChild(part)
          }
          line.appendChild(all)
          if (lost) {
            var again = document.createElement('button')
            again.className = 'says-again'
            again.setAttribute('type', 'button')
            again.textContent = AGAIN
            again.onclick = function () {
              window.location.reload()
            }
            line.appendChild(again)
          }
          try {
            var has = false
            document.fonts.forEach(function (f) {
              if (f.family.replace(/['"]/g, '') === 'Jost') has = true
            })
            if (!has) document.fonts.add(new window.FontFace('Jost', 'url(' + JSON.stringify(new URL('fonts/jost-latin-wght-normal.woff2', document.baseURI).href) + ") format('woff2')", { weight: '100 900', style: 'normal', display: 'swap' }))
          } catch (e) {}
          while (ui.firstChild) ui.removeChild(ui.firstChild)
          ui.appendChild(line)
          document.documentElement.dataset.cannot = '1'
        }
        function leave() {
          var pre = document.getElementById('pre')
          var css = document.getElementById('pre-css')
          function gone() {
            if (pre && pre.parentNode) pre.parentNode.removeChild(pre)
            if (css && css.parentNode) css.parentNode.removeChild(css)
          }
          if (!pre || pre.hidden || calm()) return gone()
          if (pre.dataset.pre === 'out') return
          pre.setAttribute('aria-hidden', 'true')
          pre.dataset.pre = 'out'
          window.setTimeout(gone, ${goMs + 60})
        }
        function stay() {
          if (said || window.lastWord === null) return
          said = true
          var given = typeof window.lastWord === 'function'
          try {
            if (given) window.lastWord()
          } catch (e) {}
          var ui = null
          var told = true
          var lost = true
          try {
            ui = document.getElementById('ui')
            told = !ui || document.documentElement.dataset.cannot !== undefined
            lost = given || told || draws()
          } catch (e) {}
          try {
            if (lost && !window.firstStill) window.stillOf()
          } catch (e) {}
          try {
            if (!told) words(ui, lost)
          } catch (e) {}
          try {
            leave()
          } catch (e) {}
        }
        window.addEventListener(
          'error',
          function (e) {
            var t = e.target
            if (t && t.tagName === 'SCRIPT' && t.type === 'module' && t.src) return stay()
            if (t !== window || typeof e.filename !== 'string' || !e.filename) return
            var own = document.querySelectorAll('script[type="module"][src]')
            for (var i = 0; i < own.length; i++) if (e.filename.indexOf(own[i].src.slice(0, own[i].src.lastIndexOf('/') + 1)) === 0) return stay()
          },
          true
        )
      })()
`
}
