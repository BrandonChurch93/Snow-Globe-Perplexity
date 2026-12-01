/** The words of a shot list and their checks, without the config, so that a plan in a file of its own is read by them too (cut/FORM.md). */
export const EASES = ['linear', 'in', 'out', 'inOut', 'pull'] as const
export type Ease = (typeof EASES)[number]
export const RIG_FIELDS = ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'apertureMm', 'focusShiftMm'] as const
export const AIM_FIELDS = ['aimXMm', 'aimZMm'] as const
export const SHAKEN_APART_MM = 240

export interface ShotRules {
  seasons: readonly string[]
  cameras: readonly string[]
  beatsPerBar: number
  globeMm: number
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isWhole = (v: unknown): v is number => Number.isInteger(v)
const under = (mm: number, limit: number): number => {
  for (let k = 10; k <= 1e6; k *= 10) if (Math.round(mm * k) / k < limit) return Math.round(mm * k) / k
  return mm
}

const CAMERA_KEYS = new Set<string>(['camera', ...RIG_FIELDS, ...AIM_FIELDS])
const PATH_KEYS = ['camera', 'from', 'via', 'to'] as const
const TAKE_KEYS = new Set<string>(['id', 'beats', 'shows', 'ease', ...PATH_KEYS])
const HOLD_KEYS = new Set<string>(['id', 'kind', 'season', 'bars', 'takes'])
const SHAKE_KEYS = new Set<string>(['id', 'kind', 'from', 'to', 'bars', 'camera'])
const GLOBES_KEYS = new Set<string>(['id', 'kind', 'bars', 'shows', 'room', 'music', 'ambience', 'takes', 'globes', 'ease', ...PATH_KEYS])
const GLOBE_KEYS = new Set<string>(['id', 'season', 'xMm', 'zMm', 'shake'])
const PLAN_KEYS = new Set<string>(['id', 'about', 'cameras', 'shots'])

export function cameraProblems(given: unknown, at: string, cameras: readonly string[]): string[] {
  if (typeof given === 'string') return cameras.includes(given) ? [] : [`${at} names a camera that does not exist: ${given}`]
  if (!isObject(given)) return [`${at} is not a camera: a name, a rig in full, or a name with the fields that differ`]
  const out: string[] = []
  for (const [k, v] of Object.entries(given)) {
    if (!CAMERA_KEYS.has(k)) out.push(`${at} has a field that is not a camera's: ${k}`)
    else if (k === 'camera') {
      if (!isText(v) || !cameras.includes(v)) out.push(`${at} names a camera that does not exist: ${String(v)}`)
    } else if (!isNumber(v)) out.push(`${at}.${k} is not a number`)
  }
  if (!('camera' in given)) for (const k of RIG_FIELDS) if (!(k in given)) out.push(`${at} names no camera, so it is a rig in full, and its ${k} is missing`)
  const n = (k: string): number | undefined => (isNumber(given[k]) ? (given[k] as number) : undefined)
  const fov = n('fovDeg')
  if (fov !== undefined && !(fov > 0 && fov < 180)) out.push(`${at}.fovDeg (${fov}) is not an angle between 0 and 180`)
  const distance = n('distanceMm')
  if (distance !== undefined && !(distance > 0)) out.push(`${at}.distanceMm (${distance}) is not above zero`)
  const pitch = n('pitchDeg')
  if (pitch !== undefined && !(Math.abs(pitch) < 90)) out.push(`${at}.pitchDeg (${pitch}) is not between -90 and 90`)
  const aperture = n('apertureMm')
  if (aperture !== undefined && aperture < 0) out.push(`${at}.apertureMm (${aperture}) is under zero`)
  const shift = n('focusShiftMm')
  if (distance !== undefined && distance > 0 && shift !== undefined && !(distance + shift > 0)) out.push(`${at} puts the focus at or behind the lens: distanceMm (${distance}) plus focusShiftMm (${shift}) is not above zero`)
  return out
}

function pathProblems(t: Record<string, unknown>, at: string, cameras: readonly string[]): string[] {
  const out: string[] = []
  const one = 'camera' in t
  const ends = 'from' in t || 'via' in t || 'to' in t
  if (one && ends) out.push(`${at} gives one camera for a take that stands still and a first, a middle or a last camera as well`)
  else if (!one && !('from' in t && 'to' in t)) out.push(`${at} gives neither one camera nor a first and a last camera`)
  for (const k of PATH_KEYS) if (k in t) out.push(...cameraProblems(t[k], `${at}: ${k}`, cameras))
  if ('ease' in t && !(typeof t.ease === 'string' && (EASES as readonly string[]).includes(t.ease))) out.push(`${at} names an easing that does not exist: ${String(t.ease)} (there are ${EASES.join(', ')})`)
  return out
}

const strays = (o: Record<string, unknown>, known: Set<string>, at: string, whose: string): string[] => Object.keys(o).filter((k) => !known.has(k)).map((k) => `${at} has a field that is not ${whose}: ${k}`)

function takesProblems(shot: Record<string, unknown>, at: string, without: string, rules: ShotRules, count: (id: string) => void): string[] {
  const out: string[] = []
  const takes = shot.takes
  if (!Array.isArray(takes) || takes.length === 0) return [`${at}: takes is not a list of takes; ${without}`]
  let sum = 0
  let counted = true
  takes.forEach((t: unknown, n) => {
    if (!isObject(t) || !isText(t.id)) {
      out.push(`${at}: take ${n} has no id`)
      counted = false
      return
    }
    count(t.id)
    const take = `take ${t.id}`
    out.push(...strays(t, TAKE_KEYS, take, "a take's"))
    if (!isWhole(t.beats) || t.beats < 1) {
      out.push(`${take} is not a whole number of beats, one or more: ${String(t.beats)}`)
      counted = false
    } else sum += Math.round(t.beats)
    if (!isText(t.shows)) out.push(`${take} does not say what it shows`)
    out.push(...pathProblems(t, take, rules.cameras))
  })
  const beats = rules.beatsPerBar
  if (counted && isWhole(shot.bars) && sum !== Math.round(shot.bars * beats)) out.push(`the takes of ${String(shot.id)} add up to ${sum} beats, not to its ${shot.bars} bars (${Math.round(shot.bars * beats)} beats)`)
  return out
}

export function shotProblems(input: unknown, rules: ShotRules): string[] {
  if (!Array.isArray(input) || input.length === 0) return ['the list of shots is missing or is an empty list']
  const out: string[] = []
  const shots = input as unknown[]
  const beats = rules.beatsPerBar
  const isSeason = (s: unknown): s is string => typeof s === 'string' && rules.seasons.includes(s)
  const ids = new Map<string, number>()
  const count = (id: string) => ids.set(id, (ids.get(id) ?? 0) + 1)
  const kindOf = (s: unknown): unknown => (isObject(s) ? s.kind : undefined)
  let running: string | null = null
  shots.forEach((shot, i) => {
    if (!isObject(shot) || !isText(shot.id)) {
      out.push(`shot ${i} has no id`)
      return
    }
    const id = shot.id
    count(id)
    if (!isWhole(shot.bars) || shot.bars < 1) out.push(`shot ${id} is not a whole number of bars, one or more: ${String(shot.bars)}`)
    const before = shots[i - 1]
    const after = shots[i + 1]
    if (shot.kind === 'hold') {
      out.push(...strays(shot, HOLD_KEYS, `hold ${id}`, "a hold's"))
      if (!isSeason(shot.season)) out.push(`shot ${id} names a season that does not exist: ${String(shot.season)}`)
      else {
        if (running !== null && kindOf(before) !== 'shake' && shot.season !== running) out.push(`hold ${id} is in ${shot.season} where the film is in ${running}: only a shake changes the season`)
        running = shot.season
      }
      if ('takes' in shot) out.push(...takesProblems(shot, `hold ${id}`, 'left out, the hold moves as the film always moved it', rules, count))
    } else if (shot.kind === 'shake') {
      out.push(...strays(shot, SHAKE_KEYS, `shake ${id}`, "a shake's"))
      if (!isSeason(shot.from)) out.push(`shot ${id} names a season that does not exist: ${String(shot.from)}`)
      if (!isSeason(shot.to)) out.push(`shot ${id} names a season that does not exist: ${String(shot.to)}`)
      if (kindOf(before) === 'globes') {
        if (running !== null && shot.from !== running) out.push(`shake ${id} starts from ${String(shot.from)} where the film is in ${running}: a globes shot does not change the season of the one globe`)
      } else if (!isObject(before) || before.kind !== 'hold' || before.season !== shot.from) out.push(`shake ${id} starts from ${String(shot.from)}, which is not the season of the hold before it`)
      if (after !== undefined && kindOf(after) !== 'globes' && (!isObject(after) || after.kind !== 'hold' || after.season !== shot.to)) out.push(`shake ${id} goes to ${String(shot.to)}, which is not the season of the hold after it`)
      if (shot.bars !== 1) out.push(`shake ${id} is not one bar long`)
      if ('camera' in shot) out.push(...cameraProblems(shot.camera, `shake ${id}: camera`, rules.cameras))
      if (isSeason(shot.to)) running = shot.to
    } else if (shot.kind === 'globes') {
      const at = `globes shot ${id}`
      out.push(...strays(shot, GLOBES_KEYS, at, "a globes shot's"))
      if (!isText(shot.shows)) out.push(`${at} does not say what it shows`)
      if (!isSeason(shot.room)) out.push(`${at} does not name its room, the season whose table, wall and light all its globes stand in: ${String(shot.room)}`)
      if (!isSeason(shot.music)) out.push(`${at} does not name its music, the season whose track plays under it: ${String(shot.music)}`)
      if ('ambience' in shot && !isSeason(shot.ambience)) out.push(`${at} names an ambience that is not a season's: ${String(shot.ambience)}; left out, the shot has none`)
      if ('takes' in shot) {
        if (['ease', ...PATH_KEYS].some((k) => k in shot)) out.push(`${at} gives takes and a camera of its own as well: a camera on the shot itself is for a shot of one take`)
        out.push(...takesProblems(shot, at, 'left out, the shot is one take with the camera it gives itself', rules, count))
      } else out.push(...pathProblems(shot, at, rules.cameras))
      const globes = shot.globes
      if (!Array.isArray(globes) || globes.length < 2) out.push(`${at} holds fewer than two globes`)
      else {
        const seen = new Set<string>()
        const placed: { id: string; x: number; z: number; beat: number | null }[] = []
        globes.forEach((g: unknown, n) => {
          if (!isObject(g) || !isText(g.id)) {
            out.push(`${at}: globe ${n} has no id`)
            return
          }
          const globe = `${at}: globe ${g.id}`
          if (seen.has(g.id)) out.push(`${globe} is there twice`)
          seen.add(g.id)
          out.push(...strays(g, GLOBE_KEYS, globe, "a globe's"))
          if (!isSeason(g.season)) out.push(`${globe} names a season that does not exist: ${String(g.season)}`)
          const spot = isNumber(g.xMm) && isNumber(g.zMm) ? { id: g.id, x: g.xMm, z: g.zMm, beat: null as number | null } : null
          if (spot) placed.push(spot)
          else out.push(`${globe} has no place on the table: xMm and zMm, in mm`)
          if ('shake' in g) {
            const s = g.shake
            if (!isObject(s) || !isWhole(s.beat) || s.beat < 0) out.push(`${globe}: its shake does not begin on a whole beat of the shot, 0 or later: ${String(isObject(s) ? s.beat : s)}`)
            else {
              if (spot) spot.beat = s.beat
              for (const k of Object.keys(s)) if (k !== 'beat' && k !== 'to') out.push(`${globe}: its shake has a field that is not a shake's: ${k}`)
              if (isWhole(shot.bars) && s.beat + beats > shot.bars * beats) out.push(`${globe}: its shake begins on beat ${s.beat} and is one bar long, so it does not land inside the ${shot.bars} bars of the shot`)
              if ('to' in s && !isSeason(s.to)) out.push(`${globe}: its shake goes to a season that does not exist: ${String(s.to)}`)
            }
          }
        })
        for (let a = 0; a < placed.length; a++) {
          for (let b = a + 1; b < placed.length; b++) {
            const [p, q] = [placed[a]!, placed[b]!]
            const d = Math.hypot(p.x - q.x, p.z - q.z)
            if (d < rules.globeMm) out.push(`${at}: globes ${p.id} and ${q.id} stand ${under(d, rules.globeMm)} mm apart, nearer than the ${rules.globeMm} mm one globe is wide`)
            else if (p.beat !== null && q.beat !== null && Math.abs(p.beat - q.beat) <= beats && d < SHAKEN_APART_MM)
              out.push(`${at}: globes ${p.id} and ${q.id} move in the same frames, shaken from beat ${p.beat} and from beat ${q.beat} for one bar each and rocking for less than a beat after the landing, and stand ${under(d, SHAKEN_APART_MM)} mm apart from axis to axis, nearer than the ${SHAKEN_APART_MM} mm that two globes moving at once keep`)
          }
        }
      }
    } else out.push(`shot ${id} has a kind that is neither hold nor shake nor globes: ${String(shot.kind)}`)
  })
  if (kindOf(shots[0]) !== 'hold') out.push('the film does not begin with a hold, and frame 0 is the macro camera on the one globe')
  for (const [id, n] of ids) if (n > 1) out.push(`two shots or takes share the id ${id}`)
  return out
}

/** The table of cameras beside a shot list, a plan's or the film's (`film.cameras`), and the names a take may name with it. */
export function tableProblems(table: unknown, cameras: readonly string[], of: 'plan' | 'film'): { problems: string[]; known: string[] } {
  const known = [...cameras]
  const one = (name: string): string => (of === 'plan' ? `the plan's camera ${name}` : `film.cameras.${name}`)
  if (!isObject(table)) return { problems: [of === 'plan' ? "the plan's cameras are not a table of names and cameras" : 'film.cameras is not a table of names and cameras'], known }
  const problems: string[] = []
  for (const [name, given] of Object.entries(table)) {
    if (cameras.includes(name)) problems.push(of === 'plan' ? `${one(name)} has the name of a camera of the config` : `${one(name)} has the name of a camera of the config's cameras, and that name is not given again`)
    problems.push(...cameraProblems(given, one(name), known))
    known.push(name)
  }
  return { problems, known }
}

export function planProblems(input: unknown, rules: ShotRules): string[] {
  if (!isObject(input)) return ['the plan is not an object with an id and a list of shots']
  const out: string[] = []
  if (!isText(input.id) || !/^[a-z0-9][a-z0-9-]*$/.test(input.id)) out.push(`the plan's id is missing, or is not small letters, digits and hyphens: ${String(input.id)}`)
  out.push(...strays(input, PLAN_KEYS, 'the plan', "a plan's"))
  const table = 'cameras' in input ? tableProblems(input.cameras, rules.cameras, 'plan') : { problems: [], known: [...rules.cameras] }
  out.push(...table.problems)
  out.push(...shotProblems(input.shots, { ...rules, cameras: table.known }))
  return out
}
