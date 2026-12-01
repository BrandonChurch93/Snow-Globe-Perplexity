import sharp from 'sharp'
import { formatById, refuseFlat } from './page.mjs'
import { bodyColours, laid } from './globes.mjs'
import { shotRules } from './globes-shot.mjs'

// A frame of the film that lies in a `globes` shot (order 462). One call of the page draws one globe
// (window.showcase.dev.placed.film, src/capture/globes.ts): each globe of the frame is drawn by itself from the frame's
// own camera, and the pictures are laid together here as tools/globes.mjs lays a trial's. What the shot does not say
// follows from it by the rules of tools/lib/globes-shot.mjs. Nothing of it is a switch.

/** The `globes` shot that a frame lies in, out of a cut list's shots or the page's `film().shots`, or null. */
export const globesShotAt = (shots, i) => shots.find((s) => s.kind === 'globes' && i >= s.first && i <= s.last) ?? null

const bodies = new WeakMap()

async function globe(session, page, call, parts, count) {
  const r = await page.evaluate(
    async ({ call, parts, count }) => {
      const sc = window.showcase
      sc.setDiagnostic(parts ? 'ids' : 'none')
      const before = sc.dev.timings().samples
      let state = null
      try {
        state = await sc.dev.placed.film(call)
      } finally {
        sc.setDiagnostic('none')
      }
      return { state, samples: sc.dev.timings().samples - before, sanity: count ? (sc.dev.sanity?.() ?? null) : null }
    },
    { call, parts, count },
  )
  return { ...r, png: await session.grab(page) }
}

/**
 * The picture of one frame of the film that lies in a `globes` shot, as a png, at the page's format and the asked tier.
 * With `count` the answer's `sanity` is what the page counted, summed over the globes' own pictures: the values that are
 * no number, the values looked at, and the first place of one (null where the page cannot count). `globes` names each
 * globe with the season it shows as the shutter opens and the seconds it took, and `seasons` is those seasons in the
 * shot's order, as one line.
 */
export async function globesFrame({ session, page, index, tier, format, count = false }) {
  const { width, height } = formatById(format)
  const shot = await page.evaluate((i) => window.showcase.dev.placed.shot(i), index)
  if (!shot) throw new Error(`frame ${index} lies in no globes shot`)
  const rules = shotRules({ id: shot.shot, room: shot.room, moves: shot.moves, globes: shot.globes })
  if (!bodies.has(page)) bodies.set(page, bodyColours(await page.evaluate(() => window.showcase.dev.parts())))
  const body = bodies.get(page)
  const drawn = []
  const globes = []
  let sanity = count ? { invalid: 0, pixels: 0, first: null } : null
  for (let k = 0; k < shot.globes.length; k++) {
    const t0 = Date.now()
    const call = { frame: index, globe: k, room: rules.room, lamps: rules.lamps }
    // The parts first: their picture is of the moment the shutter opens, and drawn after the frame it would take the
    // simulation back and forward again.
    const parts = await globe(session, page, { ...call, tier: 'draft' }, true, false)
    const own = await globe(session, page, { ...call, tier }, false, count)
    const what = `globe ${shot.globes[k].id} of frame ${index}, in the globes shot ${shot.shot}`
    for (const png of [parts.png, own.png]) {
      const m = await sharp(png).metadata()
      if (m.width !== width || m.height !== height) throw new Error(`${what}, came back ${m.width} x ${m.height}, not ${width} x ${height}`)
    }
    await refuseFlat(own.png, what)
    if (count) sanity = sanity === null || typeof own.sanity?.invalid !== 'number' ? null : { invalid: sanity.invalid + own.sanity.invalid, pixels: sanity.pixels + own.sanity.pixels, first: sanity.first ?? own.sanity.first ?? null }
    drawn.push({ png: own.png, samples: own.samples, parts: parts.png, body })
    globes.push({ id: shot.globes[k].id, season: own.state.season, seconds: (Date.now() - t0) / 1000 })
  }
  const out = await laid({ globes: shot.globes, camera: shot.camera, width, height, softness: rules.softness, soften: rules.soften, even: rules.even === 'yes', drawn, what: `frame ${index}, in the globes shot ${shot.shot}` })
  return { png: out.png, sanity, shot: shot.shot, room: rules.room, seasons: globes.map((g) => g.season).join(', '), globes }
}
