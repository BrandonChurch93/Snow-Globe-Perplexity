import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import raw from './config/showcase.json' with { type: 'json' }
import { existsSync, readFileSync } from 'node:fs'
import { configProblems } from './src/configCheck.ts'
import { CSS as PRE_CSS, FACE as PRE_FACE, html as preNodes } from './src/loader/look.ts'
import { GO_MS, SAYS } from './src/loader/look.ts'
import { reader } from './src/app/mark.ts'
import { answer } from './src/ui/answer.ts'
import { offLine, oldLine, said } from './src/ui/old.ts'
import { grids } from './tools/lib/grids.mjs'
import { approvedPresent, engineHash, packageVersions, writeAssetIndex } from './tools/lib/hashes.mjs'
import { SAYS_CSS } from './src/loader/look.ts'

const present: string[] = approvedPresent()
const problems = configProblems(raw, present)
if (problems.length) throw new Error(`config/showcase.json is not valid:\n- ${problems.join('\n- ')}`)

const versions = packageVersions() as Record<string, string>

const audioIndex = (): unknown => {
  const file = new URL('./public/audio/index.json', import.meta.url)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * The pre-loader is part of the page from its first paint (src/loader/look.ts): its sheet, its nodes and its face are
 * written into the page here. The face is the page's own file, carried in the page under a name of its own: a face that
 * is asked for comes after the first paint, and the loader would stand in the browser's own until then.
 */
const preSheet = (): string => {
  const face = readFileSync(new URL('./public/fonts/jost-latin-wght-normal.woff2', import.meta.url)).toString('base64')
  return `<style id="pre-css">@font-face{font-family:'${PRE_FACE}';font-style:normal;font-weight:100 900;font-display:block;src:url(data:font/woff2;base64,${face}) format('woff2')}${PRE_CSS.trim()}</style><style id="says-css">${SAYS_CSS.trim()}</style>`
}

const page = (): Plugin => ({
  name: 'showcase-page',
  buildStart() {
    writeAssetIndex()
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ engineHash: engineHash() }) + '\n' })
  },
  transformIndexHtml: (html) =>
    html
      .replaceAll('%NAME%', raw.name)
      .replace('<!--pre:css-->', () => preSheet())
      .replace('<!--pre:nodes-->', () => preNodes())
      // The page's line for a browser with its scripts switched off (Order 693, M8): in the page itself, behind the
      // loader's nodes, in the names of the notice's one sheet and with the words as src/copy.ts has them.
      .replace('<!--no:script-->', () => offLine(said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'noscript'), PRE_FACE, SAYS))
      // Whether a document is the one load the page made by itself after a lost drawing (Order 693, M5).
      .replace('/*again:mark*/', () => reader().trim())
      // The page's answer to a script that does not come (Order 693, M4): in the page's first script, in the page itself,
      // with the words for a browser that cannot draw as src/copy.ts has them.
      .replace('/*lost:script*/', () => answer(GO_MS, said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'cannot')).trim())
      // The page's word for a browser that knows no module scripts (Order 693, M8): a script of its own behind the first,
      // with the words for a browser that cannot draw as src/copy.ts has them.
      .replace('<!--no:module-->', () => oldLine(said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'cannot'), PRE_FACE)),
})

export default defineConfig({
  base: './',
  plugins: [page(), grids()],
  define: {
    __ENGINE_HASH__: JSON.stringify(engineHash()),
    __APPROVED_PRESENT__: JSON.stringify(present),
    __VERSIONS__: JSON.stringify({ three: versions.three, gsap: versions.gsap, vite: versions.vite, typescript: versions.typescript }),
    __AUDIO_INDEX__: JSON.stringify(audioIndex()),
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { main: 'index.html' } },
  },
  server: { host: '127.0.0.1' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
})
