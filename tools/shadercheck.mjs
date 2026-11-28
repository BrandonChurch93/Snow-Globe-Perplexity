#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, launch, outWork } from './lib/browser.mjs'
import { parseArgs, rel } from './lib/paths.mjs'
import { serve } from './lib/server.mjs'
import { breakOneShader, keepShaderCheck } from './lib/shaders.mjs'

/**
 * Who hears of a shader that does not compile. One shader is broken on purpose in the browser (tools/lib/shaders.mjs),
 * and the built site is opened five ways:
 *
 *   capture   a capture page, as the render tools open it, drawing one still: three's line must be in the console
 *   poster    the live route of the first stills, as tools/poster.mjs opens it, with the tool's mark: three's line
 *             must be in the console
 *   visitor   the same live route as a visitor opens it: three's line must not be there (the page asks nothing)
 *   address   the visitor's route with the mark's name written into the address in three ways: three's line must not
 *             be there, since no address carries the mark
 *   whole     the poster's route with the mark and no shader broken: no line at all
 *
 * What the browser itself says of a program that is not valid is counted apart: it is not the page's question.
 *
 *   node tools/shadercheck.mjs [--dist dist] [--name shadercheck] [--only capture,poster]
 *
 * Exit 0 when every way reads as wanted. Files: out/work/shadercheck/<name>/lines.txt and result.json.
 */

const args = parseArgs(process.argv.slice(2))
const dist = path.resolve(typeof args.dist === 'string' ? args.dist : rel('dist'))
const name = typeof args.name === 'string' ? args.name : 'shadercheck'
const only = typeof args.only === 'string' ? args.only.split(',') : null
const cfg = JSON.parse(fs.readFileSync(rel('config', 'showcase.json'), 'utf8'))
const TOP = Object.keys(cfg.live.quality)[0]
const THREES = /THREE\.WebGLProgram: Shader Error/
const WAIT_MS = 90_000

const WAYS = [
  { id: 'capture', broken: true, mark: false, query: '?mode=capture&format=hd', want: true },
  { id: 'poster', broken: true, mark: true, query: `?season=winter&quality=${TOP}`, want: true },
  { id: 'visitor', broken: true, mark: false, query: `?season=winter&quality=${TOP}`, want: false },
  { id: 'address', broken: true, mark: false, query: `?season=winter&quality=${TOP}&shaderCheck=true&shadercheck=1&check=shaders`, want: false },
  { id: 'whole', broken: false, mark: true, query: `?season=winter&quality=${TOP}`, want: false },
]

const out = ensureDir(path.join(outWork(), 'shadercheck', name))
const server = await serve({ dist })
const browser = await launch({})
const lines = []
const say = (s) => {
  lines.push(s)
  console.log(s)
}
say(`shader check, ${name}: ${path.relative(process.cwd(), dist) || dist} (${fs.readFileSync(path.join(dist, 'build.json'), 'utf8').trim()})`)

const results = []
for (const way of WAYS) {
  if (only && !only.includes(way.id)) continue
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const heard = []
  page.on('console', (m) => heard.push({ type: m.type(), text: m.text() }))
  page.on('pageerror', (e) => heard.push({ type: 'pageerror', text: e.message }))
  if (way.mark) await keepShaderCheck(page)
  if (way.broken) await breakOneShader(page)
  const began = Date.now()
  await page.goto(`${server.url}${way.query}`)
  const threes = () => heard.filter((h) => THREES.test(h.text))
  let drew = ''
  if (way.id === 'capture') {
    await page.waitForFunction(() => !!window.showcase, null, { timeout: WAIT_MS })
    drew = await page
      .evaluate(async () => {
        const sc = window.showcase
        await sc.ready
        await sc.setFormat('hd')
        await sc.renderStill({ season: 'winter', state: 'rest', camera: 'hero', tier: 'draft' })
        return 'the still was drawn'
      })
      .catch((e) => `the still failed: ${String(e.message).split('\n')[0]}`)
  } else {
    // Until the page has its first picture and two seconds more, or until three has spoken.
    const first = page.waitForFunction(() => document.documentElement.dataset.firstPicture === '1', null, { timeout: WAIT_MS, polling: 100 }).then(
      () => 'the first picture came',
      () => 'no first picture',
    )
    drew = await first
    const until = Date.now() + 2000
    while (Date.now() < until && !threes().length) await page.waitForTimeout(100)
  }
  const broken = await page.evaluate(() => window.brokenShader ?? null).catch(() => null)
  const mark = await page.evaluate(() => window.shaderCheck === true).catch(() => null)
  await context.close()
  const three = threes()
  const browsers = heard.filter((h) => !THREES.test(h.text) && /WebGL: |GL_INVALID|INVALID_OPERATION/.test(h.text))
  const others = heard.filter((h) => !THREES.test(h.text) && !browsers.includes(h))
  const ok = three.length > 0 === way.want && (way.broken ? broken !== null : broken === null && heard.length === 0)
  results.push({ ...way, seconds: (Date.now() - began) / 1000, drew, broken, mark, three: three.length, browsers: browsers.length, others: others.map((h) => `${h.type}: ${h.text.split('\n')[0]}`), ok })
  say(`${ok ? 'as wanted' : 'NOT AS WANTED'}  ${way.id.padEnd(8)} ${way.query}`)
  say(`      the tool's mark on the window: ${mark}; the shader broken: ${broken ?? 'none'}; ${drew}`)
  say(`      three's line of a shader that does not compile: ${three.length} (wanted ${way.want ? 'at least 1' : '0'}); the browser's own lines of a program that is not valid: ${browsers.length}; other lines: ${others.length}`)
  if (three.length) say(`      it begins: ${three[0].type}: ${three[0].text.split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, 200)}`)
  for (const h of others.slice(0, 3)) say(`      other: ${h.type}: ${h.text.split('\n')[0].slice(0, 200)}`)
}
await browser.close()
await server.close()
const good = results.filter((r) => r.ok).length
say(`${good} of ${results.length} ways as wanted`)
fs.writeFileSync(path.join(out, 'lines.txt'), lines.join('\n') + '\n')
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ name, dist, results }, null, 2) + '\n')
process.exit(good === results.length ? 0 : 1)
