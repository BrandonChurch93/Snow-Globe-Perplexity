import * as THREE from 'three'
import { config } from '../../config'
import type { KitMoment } from '../kit'
import { FLOW, trickle, waterClock } from './base'
import { POOL_RING_RATE, poolFill, setJump, setPool } from './slab'

export const HELD = 1e3
/** The petals on the table start their jump on the landing's own frame: the jump's clock runs this far ahead of the landing, seconds, so that frame already shows the first small burst beside the base. */
export const JUMP_LEAD = 0.05

export async function prepare(): Promise<void> {}

export function arrival(): THREE.Object3D {
  return new THREE.Group()
}

export function landingClock(moment: KitMoment): number {
  // A shake that keeps its season brought nothing. The petals on the table and the pool lay there before it and lie there still,
  // as at rest: the clock of their arrival stays held through the shake and after its landing.
  if (moment.kept) return HELD
  const f = moment.frame
  const swap = config.shake.swapWindow
  const shaking = moment.beat !== null && moment.beat >= swap.fromBeat
  const two = f.from !== f.to && f.change > 0 && f.change < 1
  const through = shaking ? (moment.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat) : 0
  if ((two && shaking && moment.arrived < 1) || (!two && shaking && through >= 1)) return 0
  return moment.sinceLanding < Infinity ? Math.min(Math.max(0, moment.sinceLanding), HELD) : HELD
}

/** The factor nearest to 1 by which a clock is stretched so that what turns `rate` radians a second turns a whole number of times in `period` seconds. */
export function wholeTurns(rate: number, period: number): number {
  const turns = (rate * period) / (2 * Math.PI)
  return Math.max(1, Math.round(turns)) / turns
}

/**
 * The clock of the pool's rings. Outside the loop it is the moment's time. In a moment that keeps its season and has a period
 * (the card loop) it is the water's clock (base.ts, `waterClock`), which folds at the landing and runs through the seam, times
 * the one factor with which the rings turn a whole number of times in the period: so they stand after the fold as they stood
 * before it.
 */
export function poolClock(moment: Pick<KitMoment, 'time' | 'period' | 'sinceLanding' | 'kept'>): number {
  if (!moment.kept || !(moment.period > 0)) return moment.time
  return waterClock(moment) * wholeTurns(POOL_RING_RATE, moment.period)
}

export function update(moment: KitMoment): void {
  const since = landingClock(moment)
  const landed = moment.sinceLanding >= 0 && since >= Math.min(moment.sinceLanding, HELD)
  setJump(landed ? since + JUMP_LEAD : since)
  const reached = since >= FLOW.startSeconds + 0.9 * FLOW.runSeconds ? 1 : 0
  setPool(trickle.foot, since >= HELD ? 1 : poolFill(since), poolClock(moment), reached)
}
