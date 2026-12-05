/**
 * The page's answer to a script that does not come (Order 693, M4), as the text of a script. The build writes it into
 * the page's first script (vite.config.ts, index.html), which is in the page itself: it is there where no other script
 * of the page is. Its words are the ones the page has for a globe that stopped (src/copy.ts, `lost`), set as
 * `showCannot` sets them (src/ui/cannot.ts), and the loader goes as it goes wherever the page stays
 * (src/loader/host.ts, `handOver`).
 *
 * The words and their looks stand here a second time. The build's own file cannot take them from those two files:
 * they hang on the page's config, which that file takes in another way, and this file takes nothing from any other.
 * tests/script-lost.test.ts holds the two equal: the words to src/copy.ts, and what this script writes into a page
 * to what `showCannot` writes into the same page, node for node. How long the loader takes to go is told by the one
 * who asks (`goMs`, in milliseconds; the build has it from src/loader/look.ts).
 *
 * What decides is an error the browser reports: of the page's own module script, which then never runs, or thrown out
 * of that script and its parts as they start. No clock runs before it: a script that is slow is waited for. Once the
 * page's script runs it gives its own last word (`lastWord`, src/main.ts) and takes it back when the app is there to
 * answer; from then on nothing is heard here. A page that has no way to ask for a still (a capture, a page given no
 * table of stills) is not the visitor's and has none of this.
 *
 * The text is in the manner of the page's first script, for a browser that knows no newer one.
 */
export function answer(goMs: number): string {
  return `      ;(function () {
        if (!window.stillOf) return
        var WORDS = ["The globe stopped drawing.","Reload the page to try again."]
        var LINE = "position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 0 max(28px, env(safe-area-inset-left)) 0 max(28px, env(safe-area-inset-right)); font-family: 'Jost', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 15px; font-weight: 400; line-height: 1.6; letter-spacing: 0.02em; text-align: center; text-wrap: balance; color: rgb(244 234 220 / 0.66); -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale"
        var FOOT = "position: absolute; inset: auto 0 0 0; height: 30%; display: grid; place-items: center; margin: 0; padding: 0 max(28px, env(safe-area-inset-left)) 0 max(28px, env(safe-area-inset-right)); font-family: 'Jost', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: clamp(17px, min(2.5vh, 4.4vw), 21px); font-weight: 400; line-height: 1.46; text-align: center; text-wrap: balance; color: rgb(255 242 222 / 0.86); -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale"
        var said = false
        function calm() {
          try {
            return window.matchMedia('(prefers-reduced-motion: reduce)').matches
          } catch (e) {
            return false
          }
        }
        function words() {
          var ui = document.getElementById('ui')
          if (!ui || document.documentElement.dataset.cannot !== undefined) return
          var pre = document.getElementById('pre')
          var foot = !!pre && !pre.hidden && pre.dataset.pre !== 'out'
          var line = document.createElement('p')
          var all = document.createElement('span')
          line.style.cssText = foot ? FOOT : LINE
          all.style.cssText = "max-width: 44em"
          line.setAttribute('role', 'status')
          for (var i = 0; i < WORDS.length; i++) {
            var part = document.createElement('span')
            part.style.cssText = "display: inline-block"
            part.textContent = WORDS[i]
            if (i) all.appendChild(document.createTextNode(' '))
            all.appendChild(part)
          }
          line.appendChild(all)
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
          try {
            if (foot && !calm()) line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 520, delay: 380, easing: 'ease', fill: 'backwards' })
          } catch (e) {}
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
          try {
            if (typeof window.lastWord === 'function') window.lastWord()
          } catch (e) {}
          try {
            if (!window.firstStill) window.stillOf()
          } catch (e) {}
          try {
            words()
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
