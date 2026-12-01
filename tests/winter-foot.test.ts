import { expect, it } from 'vitest'
import { foot, trunkAxis, trunkSkin } from '../src/miniature/trunk'
import { snowTop, tree } from '../src/scene/layout'
import { footLift } from '../src/seasons/winter/mini/footsnow'

const RAD = Math.PI / 180
const ROOT = { fromDeg: 160, toDeg: 186, stepDeg: 0.25, lowMm: -0.6, highMm: 2, stepMm: 0.02, showsToMm: 7.3, underMm: 0.3 }

it("buries the end of the root that runs out toward winter's lamp in the snow", () => {
  const end = { reach: 0, under: 0, deg: 0 }
  const shows = { reach: 0, deg: 0, mm: 0 }
  for (let deg = ROOT.fromDeg; deg <= ROOT.toDeg; deg += ROOT.stepDeg) {
    for (let h = ROOT.lowMm; h <= ROOT.highMm + 1e-9; h += ROOT.stepMm) {
      const [ax, az] = trunkAxis(h)
      const reach = trunkSkin(deg * RAD, h)
      const x = tree.x + ax + reach * Math.cos(deg * RAD)
      const z = tree.z + az + reach * Math.sin(deg * RAD)
      const over = snowTop(x, z) + footLift(x, z) - (foot[1] + h)
      if (Math.abs(h) < ROOT.stepMm / 2 && reach > end.reach) Object.assign(end, { reach, under: over, deg })
      if (over < 0 && reach > shows.reach) Object.assign(shows, { reach, deg, mm: h })
    }
  }
  expect(end.reach, 'how far the root runs out at the level of the ground, mm from the axis').toBeGreaterThan(7.5)
  expect.soft(end.under, `the snow over the end of the root (${end.reach.toFixed(2)} mm out at ${end.deg} degrees), mm`).toBeGreaterThanOrEqual(ROOT.underMm)
  expect.soft(shows.reach, `the farthest wood of the root that stands over the snow (at ${shows.deg} degrees, ${shows.mm.toFixed(2)} mm over the ground), mm from the axis`).toBeLessThanOrEqual(ROOT.showsToMm)
})
