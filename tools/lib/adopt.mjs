import fs from 'node:fs'
import path from 'node:path'
import { rel, readJson } from './paths.mjs'
import { engineHash, fileSha, sha256 } from './hashes.mjs'
import { cutDifference, frameName, headOf, planCut, readPlan } from './drawn.mjs'
import { otherCompositor } from './globes-hash.mjs'
import { withSource } from './source.mjs'

// Order 534. A plan that changes some takes of another changes the picture of their frames alone. A frame that was drawn
// under the plan before is taken over only where the two cut lists say the same of it and the film's own code gives it
// the same inputs under both plans, and no frame is taken over on the word of a range: cut/FORM.md, "Frames that a
// changed plan keeps".

export const ADOPT_SWITCHES = ['plan', 'from', 'frames', 'into', 'link']

// A probe of the pace asks a little before its frame and a spread a little after it: the camera is read on both sides of the shutter too.
const SHUTTER_SHARES = [-1, -0.5, 0, 0.25, 0.5, 0.75, 1, 1.5]
// A record's camera is rounded to a thousandth by the page that drew it: the last place may fall either way on another arithmetic.
const CAMERA_SLACK = 0.0015

const few = (list, n = 12) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`
const place = (file) => {
  const r = path.relative(rel(), path.resolve(file))
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : path.resolve(file)
}

function writeRecord(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const part = `${file}.part`
  const fd = fs.openSync(part, 'w')
  try {
    fs.writeSync(fd, `${JSON.stringify(value, null, 2)}\n`)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(part, file)
}

/** The frames of a list as stretches without a gap, each with its first and its last frame. */
export function rangesOf(frames) {
  const out = []
  for (const i of [...frames].sort((a, b) => a - b)) {
    const now = out.at(-1)
    if (now && i === now[1] + 1) now[1] = i
    else out.push([i, i])
  }
  return out
}
const rangeWords = (frames) => rangesOf(frames).map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`))

const made = new Map()

/**
 * All that decides the picture of every frame of a plan, as the film's own code works it out, one string a frame: the shot,
 * the take with the cameras it is given and the way it goes, the take before where that one goes on into it, the camera
 * round the shutter, the season, the globe's pose, the shake and the last landing, and in a shot of several globes the
 * room, the globes, their timelines and their poses. `film` is what holds for every frame: the rate, the shutter, the
 * run-up and every event of the one globe's timeline. `cameras` and `shots` are what a frame's record names.
 * @param {Record<string, any>} plan
 * @returns {Promise<{ film: string, frames: string[], cameras: number[][], shots: string[] }>}
 */
export function pictureInputs(plan) {
  const key = sha256(JSON.stringify(plan))
  if (!made.has(key)) {
    made.set(
      key,
      withSource(['/src/config.ts', '/src/film/cut.ts', '/src/film/moves.ts', '/src/film/timeline.ts', '/src/film/globetime.ts'], ({ config }, cutOf, moves, time, way) => {
        cutOf.usePlan(plan)
        const cut = cutOf.filmCut()
        const fps = cut.fps
        const shutter = config.film.shutterDegrees / 360 / fps
        const tl = time.filmTimeline(cut)
        const rigs = moves.takeCameras(cut)
        const told = (take) => ({ id: take.id, kind: take.kind, shot: take.shot, first: take.first, last: take.last, given: take.given ?? null })
        const frames = []
        const cameras = []
        const shots = []
        for (let f = 0; f < cut.frameCount; f++) {
          const span = cut.spans.find((s) => f >= s.first && f <= s.last)
          const take = moves.takeAt(cut, f)
          const k = cut.takes.indexOf(take)
          const before = k > 0 && moves.joinsNext(cut, k - 1) ? cut.takes[k - 1] : null
          const sec = f / fps
          const at = time.prerollSeconds + sec
          const several = cut.globes.find((g) => f >= g.first && f <= g.last) ?? null
          const record = moves.cameraNumbers(moves.framePose(cut, f, sec)).map((v) => Math.round(v * 1000) / 1000)
          cameras.push(record)
          shots.push(span.shot.id)
          frames.push(
            JSON.stringify({
              shot: { ...span.shot, takes: undefined },
              span: [span.first, span.last],
              take: { ...told(take), rig: rigs.find((r) => r.id === take.id) ?? null, goesOn: moves.joinsNext(cut, k), cutsIn: moves.cutsIn(cut, k) },
              before: before && { ...told(before), rig: rigs.find((r) => r.id === before.id) ?? null },
              camera: SHUTTER_SHARES.map((u) => moves.frameRig(cut, f, sec + u * shutter)),
              lens: [0, 0.5, 1].map((u) => moves.cameraNumbers(moves.framePose(cut, f, sec + u * shutter))),
              probe: before && f === take.first ? [-1, -0.5].map((u) => moves.cameraNumbers(moves.framePose(cut, take.first - 1, sec + u * shutter))) : null,
              record,
              season: [0, 0.5, 1].map((u) => time.seasonAt(tl, at + u * shutter)),
              globe: [0, 0.5, 1].map((u) => time.globePoseAt(tl, at + u * shutter)),
              event: [0, 1].map((u) => time.eventAt(tl, at + u * shutter) ?? null),
              landed: time.lastLandingBefore(tl, at) ?? null,
              globes: several && {
                ...several,
                timelines: several.globes.map((g) => way.shotTimeline(cut, several, g)),
                poses: way.shotPoses(cut, several).map((p) => [p.id, p.at, way.SHUTTER_READ.map((u) => p.pose(f, u))]),
              },
            }),
          )
        }
        // The timeline's id names the plan, and under it the simulation's marks are kept: it is the name of a store, and no picture is drawn from it.
        return { film: JSON.stringify({ fps, shutter, preroll: time.prerollSeconds, startSeason: tl.startSeason, events: tl.events }), frames, cameras, shots }
      }),
    )
  }
  return made.get(key)
}

// What a cut list says of single takes. The plan's name is no part of a picture; all else of a list holds for the whole film.
const OF_TAKES = ['plan', 'takes', 'shots', 'globes', 'cameraKeys', 'cues', 'cuts']

/**
 * All that a cut list says of every frame, one string a frame: its take with its cameras and its ease, the take before
 * where no cut lies between them, its shot and the plan's words for the take, the globes of a shot of several, and the
 * camera keys, the cues and the cuts that fall on the take. `film` is the rest of the list, which holds for every frame:
 * the grid, the bars, the shakes, the landings, the sections, the opening and the loop.
 * @param {Record<string, any>} list
 * @returns {{ film: string, frames: (string | undefined)[] }}
 */
export function listInputs(list) {
  const film = JSON.stringify(Object.fromEntries(Object.entries(list).filter(([k]) => !OF_TAKES.includes(k))))
  const frames = Array.from({ length: list.frameCount }, () => undefined)
  const takes = Array.isArray(list.takes) ? list.takes : []
  takes.forEach((take, k) => {
    const shot = (list.shots ?? []).find((s) => s.id === take.shot) ?? null
    const within = (c) => c.frame >= take.first && c.frame <= take.last
    const words = JSON.stringify({
      take,
      before: k > 0 && !take.cut ? takes[k - 1] : null,
      shot: shot && { ...shot, takes: undefined },
      told: shot?.takes?.find((t) => t.id === take.id) ?? null,
      globes: (list.globes ?? []).filter((g) => g.first <= take.last && g.last >= take.first),
      keys: (list.cameraKeys ?? []).filter(within),
      cues: (list.cues ?? []).filter(within),
      cuts: (list.cuts ?? []).filter((c) => c.frame === take.first || c.frame === take.last + 1),
    })
    for (let f = take.first; f <= take.last && f < frames.length; f++) frames[f] = frames[f] === undefined ? words : `${frames[f]} and ${words}`
  })
  return { film, frames }
}

/** The frames that two sets of inputs decide alike, and the others. Where what holds for the whole film differs, no frame is alike. */
export function alikeFrames(a, b) {
  const alike = []
  const other = []
  const n = Math.max(a.frames.length, b.frames.length)
  for (let i = 0; i < n; i++) (a.film === b.film && a.frames[i] !== undefined && a.frames[i] === b.frames[i] ? alike : other).push(i)
  return { alike, other }
}

/**
 * The frames whose picture a plan leaves as the plan before it had it, proved twice and a frame at a time: from the two
 * cut lists, and from what the film's own code gives the frame under either plan. A frame is kept only where both hold.
 * @param {Record<string, any>} from
 * @param {Record<string, any>} to
 */
export async function keptFrames(from, to) {
  const lists = alikeFrames(listInputs(await planCut(from)), listInputs(await planCut(to)))
  const code = alikeFrames(await pictureInputs(from), await pictureInputs(to))
  const both = new Set(code.alike)
  const alike = lists.alike.filter((i) => both.has(i))
  const kept = new Set(alike)
  const other = [...new Set([...lists.other, ...code.other])].filter((i) => !kept.has(i)).sort((x, y) => x - y)
  return { alike, other, byLists: lists.other, byCode: code.other }
}

const sameCamera = (has, want) => Array.isArray(has) && Array.isArray(want) && has.length === want.length && has.every((v, i) => typeof v === 'number' && Math.abs(v - want[i]) <= CAMERA_SLACK)

/**
 * Takes the frames of a folder that was drawn under one plan over into a folder of another plan, a frame at a time, and
 * only a frame whose picture both plans decide alike, whose bytes are the ones its record names and whose record names
 * the shot and the camera that the new plan gives the frame. The new folder's record is the one a draw of the new plan
 * writes, so the draw goes on into it and pieces are made of it. Nothing is drawn, and the folder that is read is not written to.
 * @param {{ from: { plan: Record<string, any>, sha: string }, to: { plan: Record<string, any>, sha: string }, dir: string, into: string, link?: boolean, engine?: string, say?: (line: string) => void }} options
 */
export async function adoptFrames({ from, to, dir, into, link = false, engine = engineHash(), say = console.log }) {
  const src = path.resolve(dir)
  const out = path.resolve(into)
  if (src === out) throw new Error(`${place(out)} is the folder that the frames lie in: --into names another folder, and the one that is read stays as it is`)
  if (sameFolder(src, out)) throw new Error(`${place(out)} leads to ${place(src)}, the folder that the frames lie in: --into names another folder, and the one that is read stays as it is`)
  const file = path.join(src, 'frames.json')
  if (!fs.existsSync(file)) throw new Error(`${place(src)} holds no frames.json, the record of its frames: none of its frames is taken over`)
  let record
  try {
    record = readJson(file)
  } catch (err) {
    throw new Error(`the frames.json of ${place(src)} cannot be read (${err.message}): none of its frames is taken over`)
  }
  if (typeof record !== 'object' || record === null || typeof record.frames !== 'object' || record.frames === null || typeof record.list !== 'object' || record.list === null) throw new Error(`the frames.json of ${place(src)} is not the record of a folder of drawn frames: none of its frames is taken over`)
  const off = []
  if (record.plan !== from.plan.id || record.planSha256 !== from.sha) off.push(`another plan (${record.plan} ${String(record.planSha256).slice(0, 16)}, where --from names ${from.plan.id} ${from.sha.slice(0, 16)})`)
  if (record.engineHash !== engine) off.push(`another engine (${record.engineHash}, where this checkout's is ${engine}, and the film's code that is asked here has to be the code that drew the frames)`)
  if (off.length) throw new Error(`${place(src)} is of ${off.join(' and ')}: none of its frames is taken over`)
  const oldList = await planCut(from.plan)
  const newList = await planCut(to.plan)
  const cut = cutDifference(record.list, oldList)
  if (cut) throw new Error(`${place(src)} is of another cut: its record's cut list is not the one of the plan that --from names: ${cut}. None of its frames is taken over`)
  const b = await pictureInputs(to.plan)
  const { alike, other, byLists, byCode } = await keptFrames(from.plan, to.plan)
  const keeps = new Set(alike)

  const head = headOf({ ...record, plan: to.plan.id, planSha256: to.sha, fps: newList.fps, frameCount: newList.frameCount })
  const target = path.join(out, 'frames.json')
  let next = null
  if (fs.existsSync(target)) {
    try {
      next = readJson(target)
    } catch (err) {
      throw new Error(`the frames.json of ${place(out)} cannot be read (${err.message}): nothing is taken over into it. Remove it, or name another folder with --into.`)
    }
    if (typeof next !== 'object' || next === null || typeof next.frames !== 'object' || next.frames === null) throw new Error(`the frames.json of ${place(out)} is not the record of a folder of drawn frames: nothing is taken over into it. Remove it, or name another folder with --into.`)
    const has = headOf(next)
    const not = Object.keys(head).filter((k) => JSON.stringify(has[k]) !== JSON.stringify(head[k]))
    if (not.length) throw new Error(`${place(out)} is not taken over into: its frames are another film's, by ${not.map((k) => `${k} (${has[k] === undefined ? 'not named' : has[k]} in its record, ${head[k]} here)`).join(', ')}. Remove it, or name another folder with --into.`)
    const d = cutDifference(next.list, newList)
    if (d) throw new Error(`${place(out)} is not taken over into: its record's cut list is not the plan's own: ${d}. Remove it, or name another folder with --into.`)
  }
  next ??= { ...head, list: newList, frames: {} }
  fs.mkdirSync(out, { recursive: true })

  const st = { listed: 0, taken: 0, linked: 0, thereAlready: 0, namedThere: 0, changed: [], notInTheFolder: [], otherBytesThanRecorded: [], otherRecord: [], otherCompositor: [], otherBytesThere: [], notNamedThere: [] }
  const seen = new Map()
  const keys = Object.keys(record.frames).sort((x, y) => Number(x) - Number(y))
  for (const key of keys) {
    const entry = record.frames[key]
    st.listed++
    const i = Number(key)
    const png = path.join(src, frameName(i))
    if (!Number.isInteger(i) || i < 0 || String(i) !== key || !fs.existsSync(png)) {
      st.notInTheFolder.push(key)
      continue
    }
    if (!keeps.has(i)) {
      st.changed.push(i)
      continue
    }
    if (entry?.shot !== b.shots[i] || !sameCamera(entry?.camera, b.cameras[i])) {
      st.otherRecord.push(i)
      continue
    }
    const bytes = fileSha(png)
    if (bytes !== entry.sha256) {
      st.otherBytesThanRecorded.push(i)
      continue
    }
    if (otherCompositor(newList.shots, i, entry)) {
      st.otherCompositor.push(i)
      continue
    }
    const dst = path.join(out, frameName(i))
    const there = next.frames[i]
    const has = bytesAt(dst)
    seen.set(i, has)
    if (there && there.sha256 !== bytes) {
      st.otherBytesThere.push(i)
      continue
    }
    if (has !== null && has !== bytes) {
      if (!there) st.notNamedThere.push(i)
      continue
    }
    if (there && has === bytes) {
      st.thereAlready++
      continue
    }
    if (has === null) {
      if (lay(png, dst, link, bytes)) st.linked++
      seen.set(i, bytes)
      st.taken++
    } else st.namedThere++
    if (there) continue
    const { adopted, ...own } = entry
    const drawnUnder = adopted ?? { plan: record.plan, planSha256: record.planSha256 }
    next.frames[i] = drawnUnder.planSha256 === to.sha ? own : { ...own, adopted: drawnUnder }
    if ((st.taken + st.namedThere) % 500 === 0) writeRecord(target, next)
  }
  const sources = new Map()
  for (const entry of Object.values(next.frames)) if (entry?.adopted) sources.set(entry.adopted.planSha256, entry.adopted)
  if (sources.size) next.adoptedFrom = [...sources.values()]
  else delete next.adoptedFrom
  writeRecord(target, next)

  const held = new Set()
  st.notInTheNewFolder = []
  st.otherBytesThanRecordedThere = []
  for (let i = 0; i < newList.frameCount; i++) {
    const entry = next.frames[i]
    if (!entry) continue
    const has = seen.has(i) ? seen.get(i) : bytesAt(path.join(out, frameName(i)))
    if (has === entry.sha256) held.add(i)
    else (has === null ? st.notInTheNewFolder : st.otherBytesThanRecordedThere).push(i)
  }
  st.held = held.size

  const faults = st.notInTheFolder.length + st.otherBytesThanRecorded.length + st.otherRecord.length + st.otherCompositor.length + st.otherBytesThere.length + st.notNamedThere.length + st.otherBytesThanRecordedThere.length
  const more = [
    st.thereAlready ? `${st.thereAlready} there already with the same bytes` : '',
    st.namedThere ? `${st.namedThere} that lay there with the same bytes and without a line in its record, left as they lay and named in it now` : '',
    st.changed.length ? `${st.changed.length} not taken over, because the plan ${to.plan.id} changes their picture (${rangeWords(st.changed).join(', ')})` : '',
    st.notInTheFolder.length ? `${st.notInTheFolder.length} named in its record and not in the folder (${few(st.notInTheFolder)})` : '',
    st.otherBytesThanRecorded.length ? `${st.otherBytesThanRecorded.length} whose bytes are not the ones its record names, left out (${few(st.otherBytesThanRecorded)})` : '',
    st.otherRecord.length ? `${st.otherRecord.length} whose record names another shot or camera than the plan ${to.plan.id} gives the frame, left out (${few(st.otherRecord)})` : '',
    st.otherCompositor.length ? `${st.otherCompositor.length} of several globes whose record names another compositor than this checkout's, or none, left out (${few(st.otherCompositor)})` : '',
    st.otherBytesThere.length ? `${st.otherBytesThere.length} that ${place(out)} holds already with other bytes, kept as they were (${few(st.otherBytesThere)})` : '',
    st.notNamedThere.length ? `${st.notNamedThere.length} that ${place(out)} holds with other bytes and without a line in its record, kept as they were and not taken over (${few(st.notNamedThere)})` : '',
  ].filter(Boolean)
  const how = !link ? '' : st.linked === st.taken ? ' as links' : `, ${st.linked} as links and ${st.taken - st.linked} as copies, since a link could not be laid there`
  say(`${place(src)}: ${st.listed} frames in its record of the plan ${record.plan}, ${st.taken} taken over into ${place(out)} for the plan ${to.plan.id}${how}${more.length ? `, ${more.join(', ')}` : ''}`)
  say(
    other.length
      ? `the plan ${to.plan.id} changes the picture of ${other.length} of its ${newList.frameCount} frames against the plan ${from.plan.id}: ${rangeWords(other).join(', ')}. No frame of these is taken over from any folder: they are drawn. ${
          JSON.stringify(byLists) === JSON.stringify(byCode) ? 'The two cut lists and the code of the film name the same frames.' : `The two cut lists name ${byLists.length} frames (${rangeWords(byLists).join(', ') || 'none'}) and the code of the film ${byCode.length} (${rangeWords(byCode).join(', ') || 'none'}): a frame that either names is not taken over.`
        }`
      : `the plan ${to.plan.id} changes no picture against the plan ${from.plan.id}, by the two cut lists and by the code of the film`,
  )
  const lack = []
  for (let i = 0; i < newList.frameCount; i++) if (!held.has(i)) lack.push(i)
  const away = [
    st.notInTheNewFolder.length ? `; ${st.notInTheNewFolder.length} of these ${st.notInTheNewFolder.length === 1 ? 'is' : 'are'} named in its record and not in the folder (${few(st.notInTheNewFolder)})` : '',
    st.otherBytesThanRecordedThere.length ? `; ${st.otherBytesThanRecordedThere.length} of these ${st.otherBytesThanRecordedThere.length === 1 ? 'lies' : 'lie'} there with other bytes than its record names, kept as ${st.otherBytesThanRecordedThere.length === 1 ? 'it was' : 'they were'} (${few(st.otherBytesThanRecordedThere)})` : '',
  ].join('')
  say(lack.length ? `${place(out)} holds ${held.size} of the ${newList.frameCount} frames of the plan ${to.plan.id}; not there yet: ${rangeWords(lack).slice(0, 24).join(', ')}${rangesOf(lack).length > 24 ? ' and more' : ''}${away}` : `${place(out)} holds all ${newList.frameCount} frames of the plan ${to.plan.id}`)
  return { dir: out, record: next, stats: st, changed: rangesOf(other), byLists: rangesOf(byLists), byCode: rangesOf(byCode), lack: rangesOf(lack), faults }
}

function lay(from, to, link, bytes) {
  if (link) {
    try {
      fs.linkSync(from, to)
      return true
    } catch (err) {
      if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EMLINK'].includes(err.code)) throw err
    }
  }
  const part = `${to}.part`
  fs.copyFileSync(from, part)
  if (fileSha(part) !== bytes) {
    fs.rmSync(part, { force: true })
    throw new Error(`the copy of ${place(from)} beside ${place(to)} does not hold the bytes of the picture: it is taken away, and nothing was laid in its place`)
  }
  fs.renameSync(part, to)
  return false
}

/** The sha256 of the file at a place, null where nothing lies there, and no hash where what lies there is no file of its own. */
function bytesAt(file) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!st) return null
  return st.isFile() ? fileSha(file) : ''
}

/** Whether two paths lead to one folder: by the paths without their links, and by the folder itself. */
function sameFolder(a, b) {
  const [x, y] = [a, b].map((d) => fs.statSync(d, { throwIfNoEntry: false }))
  if (!x || !y) return false
  return fs.realpathSync(a) === fs.realpathSync(b) || (x.dev === y.dev && x.ino === y.ino)
}

/** `node tools/adopt.mjs`, as cut/FORM.md says it. */
export async function adoptLine(args, say = console.log) {
  for (const k of ['plan', 'from', 'frames', 'into']) if (typeof args[k] !== 'string') throw new Error(`--${k} ${args[k] === true ? 'is given without its value' : 'is not given'}: node tools/adopt.mjs --plan <the new plan> --from <the plan the frames were drawn under> --frames <their folder> --into <the new plan's folder>`)
  if (args.link !== undefined && args.link !== true) throw new Error(`--link stands alone: ${args.link}`)
  const got = await adoptFrames({ from: readPlan(args.from), to: readPlan(args.plan), dir: args.frames, into: args.into, link: args.link === true, say })
  if (got.faults) process.exitCode = 1
  return got
}
