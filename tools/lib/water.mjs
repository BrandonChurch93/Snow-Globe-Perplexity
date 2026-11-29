// What the built page hands the card loop's water (order 355, addition S8 b).
//
// The tests of the loop's clocks read functions and the spelling of the lines that call them. A line can stay as it is spelled
// and the page can still hand the water something else: the time can be brought round before it enters the loop, and a later
// line can write over a clock. So G14 asks the built page, after each frame it draws by the capture's own road, what the loop
// was handed for that frame's last sample (`dev.loopHanded`, a reply that only reads), and this file holds the answers to what
// the order says of them:
// - the loop is handed the frame's own time, not a time brought round (S2);
// - the trickle's clock runs through the seam in steps of one frame and folds once, at the landing (S3);
// - the pool's clock is the trickle's times the one factor with which its rings turn a whole number of times in the loop, and
//   its rings are whole at the seam and nothing at the fold (S3, S5).
//
// What it does not hold: it reads the last sample of each frame it is given, not every sample and not every frame, and it
// reads what the materials hold, not what the graphics card was sent.

/**
 * Spring's water as the page hands it to the shaders (src/seasons/spring/base.ts and slab.ts): the trickle's uniform holds the
 * clock second of four, the pool's holds the clock third and the strength of its rings fourth. `ringRate` is the rate of the
 * pool's rings in radians a second, a second writing of the typed constant `POOL_RING_RATE` in src/seasons/spring/slab.ts: a
 * tool cannot read that file, so tests/card-clocks.test.ts holds the two equal. Nothing reads the rate out of a shader's text.
 */
export const SPRING_WATER = { season: 'spring', trickle: 'uWater', trickleClock: 1, pool: 'uPoolIn', poolClock: 2, poolRings: 3, ringRate: 8.5 }

/** The names of the uniforms the gate asks the page for. */
export const WATER_UNIFORMS = [SPRING_WATER.trickle, SPRING_WATER.pool]

/** Seconds two clocks may lie apart and count as one; also how near the landing a time counts as on either side of it. */
export const CLOCK_EDGE = 1e-9

/** The factor nearest to 1 by which a clock is stretched so that what turns `rate` radians a second turns a whole number of times in `period` seconds (as `wholeTurns` in src/seasons/spring/arrival.ts). */
export function wholeTurns(rate, period) {
  const turns = (rate * period) / (2 * Math.PI)
  return Math.max(1, Math.round(turns)) / turns
}

/** A time brought round into the loop, as `wrapLoop` in src/film/loop.ts does it. */
export const broughtRound = (t, period) => ((t % period) + period) % period

/**
 * The water's clock for a time as it came: the time brought round, and less the period from the landing on. So it runs
 * through 0 at the seam and folds at the landing. Within `CLOCK_EDGE` of the landing either side counts (`both`).
 */
export function foldedClock(raw, period, landing) {
  const u = broughtRound(raw, period)
  const landed = u >= landing
  return { clock: landed ? u - period : u, other: landed ? u : u - period, landed, both: Math.abs(u - landing) <= CLOCK_EDGE }
}

/**
 * How many things a failing line names before it counts the rest. One wrong line of the page shows at every frame that is
 * read, so a failing line names the first few and says how many more there are; `problems` keeps every one.
 */
export const NAMED_AT_MOST = 3

const four = (x) => (Object.is(x, -0) ? 0 : x).toFixed(4)
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : (items[0] ?? ''))

/**
 * Holds what the page said it handed the loop.
 *
 * `rows`: one for each frame drawn, `{ name, index, part, handed }`. `name` is the card's frame as it is printed, `index` the
 * page's frame as it was asked for, `part` is `seam` or `landing`, and `handed` is the reply after the frame was drawn, or null.
 * The seam's rows come in the order they are played: the last frame but one, the last, the frame one past the last (drawn at
 * its own time, the loop's length and on), the first and the second. The landing's rows come in the order of their frames and
 * lie on both sides of the landing.
 *
 * `o`: `period`, `landing`, `frame` (one frame of the card) and `shutter` in seconds, `fps` of the page's frames, `season`.
 */
export function loopWater(rows, o) {
  const { period, landing, frame, shutter, fps, season } = o
  const problems = []
  const fail = () => ({ pass: false, problems, line: problems.length > NAMED_AT_MOST ? `${problems.slice(0, NAMED_AT_MOST).join(', ')} and ${problems.length - NAMED_AT_MOST} more of the kind (${problems.length} in all)` : list(problems) })
  const past = (row) => row.index / fps >= period
  const times = []
  if (!rows.some((row) => row.handed)) {
    problems.push('the page does not say what the loop was handed')
    return fail()
  }
  for (const row of rows) {
    const own = row.index / fps
    const h = row.handed
    if (!h) {
      problems.push(`the page does not say what the loop was handed at the card's frame ${row.name}`)
      continue
    }
    const asked = [
      ['particle paths were', h.paths],
      ['moment was', h.moment],
    ]
    const silent = asked.find(([, raw]) => typeof raw !== 'number')
    if (silent) {
      problems.push(`the page does not say which time the loop's ${silent[0]} asked for at the card's frame ${row.name}`)
      continue
    }
    let inShutter = 0
    for (const [who, raw] of asked) {
      if (raw >= own - CLOCK_EDGE && raw <= own + shutter + CLOCK_EDGE) {
        inShutter++
        continue
      }
      const rounds = Math.round((own - raw) / period)
      const round = rounds !== 0 && raw + rounds * period >= own - CLOCK_EDGE && raw + rounds * period <= own + shutter + CLOCK_EDGE
      problems.push(`the loop's ${who} asked for ${four(raw)} s at the card's frame ${row.name}, whose own time is ${four(own)} to ${four(own + shutter)} s${round ? ': the time is brought round before it enters the loop' : ''}`)
    }
    // One sample has one time: the paths and the moment are asked for the same.
    if (inShutter === 2 && h.paths !== h.moment) problems.push(`at the card's frame ${row.name} the loop's particle paths were asked for ${h.paths} s and its moment for ${h.moment} s`)
    times.push({ ...row, raw: h.paths, want: foldedClock(h.paths, period, landing) })
  }
  if (problems.length) return fail()
  const beyond = times.find(past)
  const one = `the loop is handed each frame's own time, not a time brought round (${beyond ? `${four(beyond.raw)} s for the frame one past the last` : `${times.length} frames read`})`
  if (season !== SPRING_WATER.season) return { pass: true, problems, line: `${one}; the water's clocks are ${SPRING_WATER.season}'s and none is read for ${season}` }

  const pairs = (set) => set.slice(1).map((b, i) => ({ a: set[i], b }))
  const seam = times.filter((c) => c.part === 'seam')
  const land = times.filter((c) => c.part === 'landing')
  // The one pair of the landing's frames between which the time passes the landing: there the clock folds.
  const due = pairs(land).filter(({ a, b }) => !a.want.landed && b.want.landed)
  if (due.length !== 1) {
    problems.push(`the frames read at the landing (${list(land.map((c) => c.name)) || 'none'}) do not lie on both sides of it once`)
    return fail()
  }
  const fold = due[0]
  // The rings are nothing from the frame before the fold on, as far as the frames read go (S5: no water reaches the pool there).
  const calm = (row) => row.part === 'landing' && row.index >= fold.a.index

  // The clocks as the materials that are drawn hold them.
  const read = (row, name, at) => (row.handed.uniforms?.[name] ?? []).filter((u) => u.drawn > 0 && typeof u.value?.[at] === 'number').map((u) => u.value)
  const factor = wholeTurns(SPRING_WATER.ringRate, period)
  for (const row of times) {
    const want = row.want
    const near = (x, scale) => Math.abs(x - want.clock * scale) <= CLOCK_EDGE || (want.both && Math.abs(x - want.other * scale) <= CLOCK_EDGE)
    const trickle = read(row, SPRING_WATER.trickle, SPRING_WATER.trickleClock)
    const pool = read(row, SPRING_WATER.pool, SPRING_WATER.poolRings)
    if (!trickle.length) problems.push(`at the card's frame ${row.name} no material that is drawn holds ${SPRING_WATER.trickle}, the trickle's clock`)
    if (!pool.length) problems.push(`at the card's frame ${row.name} no material that is drawn holds ${SPRING_WATER.pool}, the pool's clock`)
    if (!trickle.length || !pool.length) continue
    const t = trickle.map((v) => v[SPRING_WATER.trickleClock])
    const wrongT = t.find((x) => !near(x, 1))
    if (wrongT !== undefined) problems.push(`the trickle's clock is ${four(wrongT)} s at the card's frame ${row.name}, where the time ${four(row.raw)} s ${want.landed ? 'from the landing on' : 'before the landing'} makes it ${four(want.clock)} s`)
    const p = pool.map((v) => v[SPRING_WATER.poolClock])
    const wrongP = p.find((x) => !near(x, factor))
    if (wrongP !== undefined) problems.push(`the pool's clock is ${four(wrongP)} s at the card's frame ${row.name}, where the trickle's clock times ${factor.toFixed(6)} makes it ${four(want.clock * factor)} s`)
    const rings = pool.map((v) => v[SPRING_WATER.poolRings])
    const whole = row.part === 'seam'
    const wrongR = rings.find((x) => (whole ? x !== 1 : calm(row) ? x !== 0 : !(x >= 0 && x <= 1)))
    if (wrongR !== undefined) problems.push(`the pool's rings have the strength ${four(wrongR)} at the card's frame ${row.name}, ${whole ? 'beside the seam, where they are whole (1)' : calm(row) ? 'at the fold of their clock, where they are nothing (0)' : 'which is no share of 0 to 1'}`)
    row.clock = t[0]
    row.pool = p[0]
    row.rings = rings[0]
  }
  if (problems.length) return fail()
  // Through the seam: every step of the trickle's clock is one frame of the card, and the frame one past the last has the clock of the first.
  for (const { a, b } of pairs(seam)) {
    const step = b.clock - a.clock
    if (past(a) && !past(b)) {
      if (Math.abs(step) > CLOCK_EDGE) problems.push(`the trickle's clock is ${four(a.clock)} s at the frame one past the last and ${four(b.clock)} s at frame 0`)
    } else if (Math.abs(step - (b.raw - a.raw)) > CLOCK_EDGE) problems.push(`the trickle's clock steps by ${four(step)} s from the card's frame ${a.name} to ${b.name}, where the time steps by ${four(b.raw - a.raw)} s: it does not run through the seam`)
    else if (Math.abs(step - frame) > CLOCK_EDGE) problems.push(`the last samples of the card's frames ${a.name} and ${b.name} lie ${four(b.raw - a.raw)} s apart, not one frame (${four(frame)} s): the clock's steps beside the seam cannot be held to one frame`)
  }
  // At the landing: one fold, where the time passes the landing, and it takes the clock back by the period less the step of the time.
  for (const { a, b } of pairs(land)) {
    const step = b.clock - a.clock
    const want = b.raw - a.raw - (a === fold.a ? period : 0)
    if (Math.abs(step - want) <= CLOCK_EDGE) continue
    problems.push(a === fold.a ? `the trickle's clock steps by ${four(step)} s from the card's frame ${a.name} to ${b.name}, across the landing, where its fold makes the step ${four(want)} s: it does not fold at the landing` : `the trickle's clock steps by ${four(step)} s from the card's frame ${a.name} to ${b.name}, where no landing lies and the time steps by ${four(want)} s`)
  }
  if (problems.length) return fail()
  const played = seam.filter((c) => !past(c))
  const two = `the trickle's clock runs through the seam in steps of one frame (${list(played.map((c) => four(c.clock)))} s at the card's frames ${list(played.map((c) => c.name))}${beyond ? `, ${four(beyond.clock)} s one past the last` : ''})`
  const three = `and folds once, from ${four(fold.a.clock)} to ${four(fold.b.clock)} s between the card's frames ${fold.a.name} and ${fold.b.name}`
  const fourth = `the pool's clock is the trickle's times ${factor.toFixed(6)} at all ${times.length} frames read, its rings whole beside the seam and nothing at the card's frames ${list(land.filter(calm).map((c) => c.name))}`
  return { pass: true, problems, line: `${one}; ${two} ${three}; ${fourth}`, rows: times }
}
