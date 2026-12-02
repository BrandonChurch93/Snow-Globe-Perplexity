import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { loadConfig, rel } from './paths.mjs'

const cfg = loadConfig()

const GOP_SECONDS = 2
const PEAK_RATIO = 1.5
const BUFFER_SECONDS = 2
// The encoder's bytes depend on its thread count, so it is pinned.
const ENCODER_THREADS = 2
// With a rate cap (-maxrate and -bufsize) x264 on more than one thread gives other bytes on every run of the same frames:
// measured on two machines, where three codings of the same 150 pictures gave three files, the first pass's log differing
// from its 14th frame on, while one thread, or two threads without the cap, gave the same file every time. So a coding
// with a cap has one thread, and two machines that draw the same chunk give the same file.
const CAPPED_THREADS = 1
const SCALER = 'flags=lanczos+accurate_rnd+full_chroma_int'
const TO_VIDEO = `scale=in_range=full:out_range=tv:out_color_matrix=bt709:${SCALER}`
const TO_PICTURE = `scale=in_range=tv:out_range=full:in_color_matrix=bt709:${SCALER},format=rgb24`
const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
const X264_COLOUR = 'colorprim=bt709:transfer=bt709:colormatrix=bt709'
const SET_TAGS = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
const EXACT = ['-map_metadata', '-1', '-fflags', '+bitexact']
// The pieces of a film come from several encodes, and each wrote parameter sets of its own: joined as they are, the header
// holds the first piece's and every later piece carries its own among its pictures. These two rewrite them into one set
// for the whole file without touching a picture, so a player that takes the header's alone shows the same film.
const ONE_SET = 'h264_redundant_pps,h264_metadata=sample_aspect_ratio=1/1'
// The pieces name the matrix and the range of their colours and leave the primaries and the transfer open: the same copy names all three.
const COPY_TAGS = 'colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1'
const TIMING_SLACK_FRAMES = 0.02
// A sound track's start and its length are held against the picture's to a millisecond: a sample is far less, and a picture or a packet of sound far more.
export const SOUND_TRACK_SLACK_SECONDS = 0.001
const STILL_JPEG = { quality: 95, chromaSubsampling: '4:4:4' }

const VIDEO = {
  h264: {
    pixFmt: 'yuv420p',
    passes: 2,
    args: (s) => {
      const kbps = Math.round(s.mbps * 1000)
      const gop = String(Math.max(1, Math.round(s.fps * GOP_SECONDS)))
      return [
        '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
        '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * PEAK_RATIO)}k`, '-bufsize', `${Math.round(kbps * BUFFER_SECONDS)}k`,
        '-g', gop, '-keyint_min', gop, '-sc_threshold', '0', '-bf', '2', '-x264-params', 'aq-mode=3',
        '-threads', String(CAPPED_THREADS), '-flags:v', '+cgop+bitexact',
      ]
    },
  },
  prores_422_hq: {
    pixFmt: 'yuv422p10le',
    passes: 1,
    args: () => ['-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le', '-flags:v', '+bitexact'],
  },
}
const AUDIO = { aac: 'aac' }

export const stillJpeg = STILL_JPEG

/** The encoder's arguments for a film chunk at these settings, as `encodeFrames` hands them on. */
export const chunkVideoArgs = (settings) => VIDEO[settings.codec].args(settings)

export function videoSettings({ format, fps, local = false, mbps = null }) {
  const codec = local ? cfg.export.local.videoCodec : cfg.export.videoCodec
  if (!VIDEO[codec]) throw new Error(`no encoder for ${codec}`)
  const container = local ? cfg.export.local.container : cfg.export.container
  const rate = mbps ?? (format.id === cfg.formats.preview.id ? cfg.previewFilm.bitrateMbps : cfg.export.bitrateMbps)
  return { codec, container, fps, width: format.width, height: format.height, mbps: VIDEO[codec].passes > 1 ? rate : null, gopSeconds: VIDEO[codec].passes > 1 ? GOP_SECONDS : 0 }
}

export function tmpDir() {
  const dir = rel('out', 'work', 'tmp')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function ffmpeg(args, feed = null) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', ...(feed ? [] : ['-nostdin']), ...args], { stdio: [feed ? 'pipe' : 'ignore', 'ignore', 'pipe'] })
    let err = ''
    ff.stderr.on('data', (d) => (err = (err + d).slice(-4000)))
    ff.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? 'ffmpeg was not found on this machine' : e.message)))
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with code ${code}: ${err.trim()}`))))
    if (!feed) return
    ff.stdin.on('error', () => {})
    feed(ff.stdin).then(
      () => ff.stdin.end(),
      (e) => {
        ff.kill()
        reject(e)
      }
    )
  })
}

const feedFiles = (files) => async (stdin) => {
  for (const f of files) {
    if (!stdin.write(fs.readFileSync(f))) await new Promise((r) => stdin.once('drain', r))
  }
}

async function encode({ input, feed, filter, settings, out, audio = [], front = false }) {
  const codec = VIDEO[settings.codec]
  const video = [...codec.args(settings), ...TAGS]
  const tmp = `${out}.part`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const log = path.join(tmpDir(), `pass-${process.pid}-${path.basename(out)}`)
  try {
    if (codec.passes > 1) await ffmpeg([...input, '-an', '-vf', filter, ...video, '-pass', '1', '-passlogfile', log, '-f', 'null', '-'], feed)
    const pass = codec.passes > 1 ? ['-pass', '2', '-passlogfile', log] : []
    const index = front && (settings.container === 'mp4' || settings.container === 'mov') ? ['-movflags', '+faststart'] : []
    await ffmpeg([...input, ...(audio.length ? audio : ['-an']), '-vf', filter, ...video, ...pass, ...index, ...EXACT, '-f', settings.container, tmp], feed)
  } finally {
    for (const f of fs.readdirSync(path.dirname(log))) if (f.startsWith(path.basename(log))) fs.rmSync(path.join(path.dirname(log), f), { force: true })
  }
  fs.renameSync(tmp, out)
}

export async function encodeFrames({ files, settings, out }) {
  const codec = VIDEO[settings.codec]
  await encode({
    input: ['-f', 'image2pipe', '-framerate', String(settings.fps), '-c:v', 'png', '-i', 'pipe:0'],
    feed: feedFiles(files),
    filter: `${TO_VIDEO},format=${codec.pixFmt}`,
    settings,
    out,
  })
}

export async function scaleCopy({ src, settings, out, front = false }) {
  const codec = VIDEO[settings.codec]
  await encode({
    input: ['-i', src],
    filter: `scale=${settings.width}:${settings.height}:${SCALER},format=${codec.pixFmt}`,
    settings,
    out,
    audio: ['-c:a', 'copy'],
    front,
  })
}

export async function scaleEvery({ src, every, settings, out }) {
  const codec = VIDEO[settings.codec]
  await encode({
    input: ['-i', src],
    filter: `framestep=${every},scale=${settings.width}:${settings.height}:${SCALER},format=${codec.pixFmt}`,
    settings,
    out,
    audio: ['-c:a', 'copy'],
  })
}

export async function join({ parts, out, container, fps, sound = null, audioKbps = cfg.export.audioKbps, channels = null, oneSet = false }) {
  if (!parts.length) throw new Error('nothing to join')
  const list = path.join(tmpDir(), `join-${process.pid}-${path.basename(out)}.txt`)
  const seconds = parts.reduce((n, p) => n + p.frames, 0) / fps
  // Each part's length is given by its frame count, so the next part starts exactly on its frame.
  fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p.file).replace(/'/g, "'\\''")}'\nduration ${(p.frames / fps).toFixed(6)}`).join('\n') + '\n')
  const tmp = `${out}.part`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const args = ['-f', 'concat', '-safe', '0', '-i', list]
  // A part of one or two pictures names decode times that begin on its first picture, not before it as a longer part's do.
  // Copied as they are, the muxer lays the pictures after it a tick apart and the picture track ends that many pictures early.
  const evenDecode = ['-bsf:v', `setts=pts=PTS:dts=(N-${Math.max(0, ...parts.map((p) => heldBack(p.file)))})/(${fps}*TB)`]
  if (sound) {
    const encoder = AUDIO[cfg.export.audioCodec]
    if (!encoder) throw new Error(`no encoder for ${cfg.export.audioCodec}`)
    const d = seconds.toFixed(6)
    if (sound.offsetSeconds > 0) args.push('-ss', sound.offsetSeconds.toFixed(6))
    args.push('-i', sound.file, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', ...evenDecode, '-af', `apad=whole_dur=${d},atrim=duration=${d}`, '-c:a', encoder, '-b:a', `${audioKbps}k`, '-ar', String(cfg.audio.sampleRate), ...(channels ? ['-ac', String(channels)] : []))
  } else args.push('-map', '0:v:0', '-c:v', 'copy', ...evenDecode, '-an')
  const wrap = [...(container === 'mp4' || container === 'mov' ? ['-movflags', '+faststart'] : []), ...EXACT, '-f', container]
  try {
    await ffmpeg([...args, ...wrap, tmp])
    if (oneSet) {
      await ffmpeg(['-i', tmp, '-map', '0', '-c', 'copy', '-bsf:v', `${ONE_SET}:${COPY_TAGS}`, ...TAGS, ...wrap, `${tmp}.one`])
      const why = await notOneSet(`${tmp}.one`, parts)
      if (why) throw new Error(`the join is not written: ${why}`)
      fs.renameSync(`${tmp}.one`, tmp)
    }
    fs.renameSync(tmp, out)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  } finally {
    fs.rmSync(list, { force: true })
    fs.rmSync(`${tmp}.one`, { force: true })
  }
}

/** Why a joined file is not of one set of parameters, in words that name the parts whose sets are not the header's, or null where it is. */
async function notOneSet(file, parts) {
  const foreign = []
  const sets = await parameterSets(file, foreign)
  if (!sets) return 'the header of the joined file holds no parameter sets that could be read'
  if (sets.header.sequence === 1 && sets.header.picture === 1 && sets.sequence === 1 && sets.picture === 1) return null
  const many = (n, what) => `${n} ${what} ${n === 1 ? 'set' : 'sets'}`
  const odd = []
  let from = 0
  for (const p of parts) {
    if (foreign.some((at) => at >= from && at < from + p.frames)) odd.push(path.basename(p.file))
    from += p.frames
  }
  const names = odd.length ? `Sets that are not the header's stand in ${odd.slice(0, 4).join(', ')}${odd.length > 4 ? ` and ${odd.length - 4} more` : ''}. ` : ''
  return `its parts do not come to one set of parameters. Joined, the file carries ${many(sets.sequence, 'sequence')} and ${many(sets.picture, 'picture')}, ${sets.header.sequence} and ${sets.header.picture} of them in its header, and a player that takes the header's alone shows other pictures. ${names}A part that was encoded to other settings than the rest (its level, its reference pictures, its profile) does not fit: it has to be encoded again as the others were`
}

function movieBox(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(16)
    let at = 0
    while (at + 8 <= size) {
      fs.readSync(fd, head, 0, 16, at)
      let len = head.readUInt32BE(0)
      let skip = 8
      if (len === 1) {
        len = Number(head.readBigUInt64BE(8))
        skip = 16
      } else if (len === 0) len = size - at
      if (len < skip || at + len > size) return null
      if (head.toString('latin1', 4, 8) === 'moov') {
        const box = Buffer.alloc(len - skip)
        fs.readSync(fd, box, 0, box.length, at + skip)
        return box
      }
      at += len
    }
    return null
  } finally {
    fs.closeSync(fd)
  }
}

function boxesIn(buf, from, to) {
  const found = []
  let at = from
  while (at + 8 <= to) {
    let len = buf.readUInt32BE(at)
    let skip = 8
    if (len === 1 && at + 16 <= to) {
      len = Number(buf.readBigUInt64BE(at + 8))
      skip = 16
    } else if (len === 0) len = to - at
    if (len < skip || at + len > to) break
    found.push({ kind: buf.toString('latin1', at + 4, at + 8), from: at + skip, to: at + len })
    at += len
  }
  return found
}

const ENTRY_HEAD = 86

function headerSets(file) {
  const moov = movieBox(file)
  if (!moov) return null
  const first = (box, ...kinds) => kinds.reduce((b, kind) => b && boxesIn(moov, b.from, b.to).find((x) => x.kind === kind), box)
  for (const trak of boxesIn(moov, 0, moov.length).filter((b) => b.kind === 'trak')) {
    const stsd = first(trak, 'mdia', 'minf', 'stbl', 'stsd')
    const entry = stsd ? stsd.from + 8 : 0
    if (!stsd || entry + ENTRY_HEAD > stsd.to || !['avc1', 'avc3'].includes(moov.toString('latin1', entry + 4, entry + 8))) continue
    const inner = boxesIn(moov, entry + ENTRY_HEAD, Math.min(stsd.to, entry + moov.readUInt32BE(entry)))
    const c = inner.find((b) => b.kind === 'avcC')
    if (!c) continue
    const colours = inner.filter((b) => b.kind === 'colr').map((b) => moov.subarray(b.from, b.to))
    const sets = (at, count) => {
      const list = []
      for (let k = 0; k < count; k++) {
        const n = moov.readUInt16BE(at)
        list.push(moov.subarray(at + 2, at + 2 + n))
        at += 2 + n
      }
      return { list, at }
    }
    const sequence = sets(c.from + 6, moov[c.from + 5] & 31)
    const picture = sets(sequence.at + 1, moov[sequence.at])
    return { lengthSize: (moov[c.from + 4] & 3) + 1, sequence: sequence.list, picture: picture.list, colour: colours.find((b) => NAMING_BOXES.includes(b.toString('latin1', 0, 4))) ?? colours[0] ?? null }
  }
  return null
}

const NAMING_BOXES = ['nclx', 'nclc']
const COLOUR_NAMES = {
  matrix: { 0: 'gbr', 1: 'bt709', 2: 'unknown', 4: 'fcc', 5: 'bt470bg', 6: 'smpte170m', 7: 'smpte240m', 9: 'bt2020nc' },
  primaries: { 1: 'bt709', 2: 'unknown', 4: 'bt470m', 5: 'bt470bg', 6: 'smpte170m', 7: 'smpte240m', 9: 'bt2020', 12: 'smpte432' },
  transfer: { 1: 'bt709', 2: 'unknown', 4: 'gamma22', 5: 'gamma28', 6: 'smpte170m', 7: 'smpte240m', 8: 'linear', 13: 'iec61966-2-1', 16: 'smpte2084', 18: 'arib-std-b67' },
}
const colourLine = (c) => [...['matrix', 'primaries', 'transfer'].map((k) => (c[k] === null ? 'unknown' : (COLOUR_NAMES[k][c[k]] ?? `code ${c[k]}`))), c.full === null ? 'unknown' : c.full ? 'pc' : 'tv'].join(' / ')

/** The colour values that an H.264 sequence set names in its own bits, each null where the set does not name it. Null where the set cannot be read. */
function sequenceColours(nal) {
  const raw = []
  for (let i = 1; i < nal.length; i++) if (!(nal[i] === 3 && i >= 3 && nal[i - 1] === 0 && nal[i - 2] === 0)) raw.push(nal[i])
  let at = 0
  const bit = () => {
    if (at >> 3 >= raw.length) throw new Error('the set ends early')
    const v = (raw[at >> 3] >> (7 - (at & 7))) & 1
    at++
    return v
  }
  const bits = (n) => {
    let v = 0
    for (let k = 0; k < n; k++) v = v * 2 + bit()
    return v
  }
  const ue = () => {
    let zeros = 0
    while (bit() === 0) if (++zeros > 31) throw new Error('a count is too long')
    return 2 ** zeros - 1 + bits(zeros)
  }
  const none = { matrix: null, primaries: null, transfer: null, full: null }
  try {
    const profile = bits(8)
    bits(16)
    ue()
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
      const chroma = ue()
      if (chroma === 3) bit()
      ue()
      ue()
      bit()
      if (bit()) {
        for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) {
          if (!bit()) continue
          let last = 8
          let next = 8
          for (let j = 0; j < (i < 6 ? 16 : 64); j++) {
            if (next !== 0) {
              const k = ue()
              next = (last + (k & 1 ? (k + 1) / 2 : -k / 2) + 256) % 256
            }
            last = next === 0 ? last : next
          }
        }
      }
    }
    ue()
    const order = ue()
    if (order === 0) ue()
    else if (order === 1) {
      bit()
      ue()
      ue()
      for (let k = ue(); k > 0; k--) ue()
    }
    ue()
    bit()
    ue()
    ue()
    if (!bit()) bit()
    bit()
    if (bit()) for (let k = 0; k < 4; k++) ue()
    if (!bit()) return none
    if (bit() && bits(8) === 255) bits(32)
    if (bit()) bit()
    if (!bit()) return none
    bits(3)
    const full = bit()
    if (!bit()) return { ...none, full }
    return { primaries: bits(8), transfer: bits(8), matrix: bits(8), full }
  } catch {
    return null
  }
}

/**
 * The colours of an mp4 as two places of it name them, each read by itself and neither through a decoder: the colour box
 * of its container and the sequence header of its H.264 pictures. A line of matrix / primaries / transfer / range, or null
 * where the place is not there or names no values.
 */
export function colourNamed(file) {
  let head = null
  try {
    head = headerSets(file)
  } catch {
    head = null
  }
  if (!head) return { box: null, boxKind: null, header: null }
  const kind = head.colour ? head.colour.toString('latin1', 0, 4) : null
  const names = kind && NAMING_BOXES.includes(kind) && head.colour.length >= 10
  const box = names ? colourLine({ primaries: head.colour.readUInt16BE(4), transfer: head.colour.readUInt16BE(6), matrix: head.colour.readUInt16BE(8), full: kind === 'nclx' && head.colour.length >= 11 ? head.colour[10] >> 7 : null }) : null
  const lines = [...new Set(head.sequence.map((nal) => sequenceColours(nal)).map((c) => (c ? colourLine(c) : 'a set that could not be read')))]
  return { box, boxKind: kind, header: lines.length ? lines.join(' and ') : null }
}

function sampleUnits(file, size, each) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'data', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
    const len = Buffer.alloc(size)
    let err = ''
    let lenHave = 0
    let left = 0
    let have = 0
    let type = 0
    let second = 0
    let keep = null
    ff.stderr.on('data', (d) => (err = (err + d).slice(-4000)))
    ff.stdout.on('data', (chunk) => {
      let at = 0
      while (at < chunk.length) {
        if (!left) {
          const n = Math.min(size - lenHave, chunk.length - at)
          chunk.copy(len, lenHave, at, at + n)
          lenHave += n
          at += n
          if (lenHave < size) break
          left = len.readUIntBE(0, size)
          lenHave = 0
          have = 0
          continue
        }
        const n = Math.min(left, chunk.length - at)
        if (!have) {
          type = chunk[at] & 31
          second = 0
          keep = type === 7 || type === 8 ? [] : null
        }
        if (have < 2 && have + n >= 2) second = chunk[at + 1 - have]
        if (keep) keep.push(Buffer.from(chunk.subarray(at, at + n)))
        have += n
        left -= n
        at += n
        if (!left) each(type, second, keep ? Buffer.concat(keep) : null)
      }
    })
    ff.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? 'ffmpeg was not found on this machine' : e.message)))
    ff.on('close', (code) => (code === 0 && !left && !lenHave ? resolve() : reject(new Error(code === 0 ? `the pictures of ${file} do not end on the end of a unit` : `ffmpeg ended with code ${code}: ${err.trim()}`))))
  })
}

/**
 * The parameter sets of the h264 pictures of an mp4: those its header holds and those that stand among its pictures.
 * A player may take the header's alone, so the pictures are the same for every player only where both are one and the same.
 * Null where the file has no such header. A list that is given takes the place, counted in pictures, of every key frame with a set that is not the header's.
 */
export async function parameterSets(file, foreignAt = null) {
  let head = null
  try {
    head = headerSets(file)
  } catch {
    head = null
  }
  if (!head) return null
  const hex = (b) => b.toString('hex')
  const own = { 7: new Set(head.sequence.map(hex)), 8: new Set(head.picture.map(hex)) }
  const all = { 7: new Set(own[7]), 8: new Set(own[8]) }
  const count = { keyFrames: 0, withSets: 0, other: 0 }
  let carried = false
  let foreign = false
  let pictures = 0
  await sampleUnits(file, head.lengthSize, (type, second, bytes) => {
    if (bytes) {
      all[type].add(hex(bytes))
      carried = true
      if (!own[type].has(hex(bytes))) foreign = true
    } else if ((type === 1 || type === 5) && (second & 0x80) !== 0) {
      if (type === 5) {
        count.keyFrames++
        if (carried) count.withSets++
        if (foreign) count.other++
        if (foreign) foreignAt?.push(pictures)
      }
      pictures++
      carried = false
      foreign = false
    }
  })
  return { header: { sequence: head.sequence.length, picture: head.picture.length }, sequence: all[7].size, picture: all[8].size, ...count }
}

export function timing(file, fps) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const pts = r.stdout.split('\n').filter(Boolean).map(Number).sort((a, b) => a - b)
  let worst = 0
  for (let i = 0; i < pts.length; i++) worst = Math.max(worst, Math.abs(pts[i] - pts[0] - i / fps))
  return { packets: pts.length, start: pts[0] ?? 0, worstMs: worst * 1000, even: worst * fps < TIMING_SLACK_FRAMES }
}

/** How many pictures the first picture stream of a file may hold back before it shows one, as its header names it. */
function heldBack(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=has_b_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffprobe was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const n = Number(r.stdout.trim().split(/[\s,]/)[0])
  return Number.isInteger(n) && n > 0 ? n : 0
}

/**
 * The tracks of a file: what its container names for each, its start and its length, and how its samples stand in it,
 * the first and the last by their time of showing, where the last one ends, and the steps of their decode times.
 */
export function trackTimes(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=index,codec_type,codec_name,start_time,duration,sample_rate,channels:packet=stream_index,pts_time,dts_time,duration_time', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 29 })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffprobe was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const j = JSON.parse(r.stdout)
  const num = (v) => (v === undefined || v === null || v === 'N/A' || !Number.isFinite(Number(v)) ? null : Number(v))
  const all = new Map((j.streams ?? []).map((t) => [t.index, { kind: t.codec_type, codec: t.codec_name ?? '', start: num(t.start_time), seconds: num(t.duration), sampleRate: num(t.sample_rate), channels: num(t.channels), samples: 0, first: null, last: null, end: null, sampleSeconds: 0, stepMin: null, stepMax: null }]))
  const before = new Map()
  for (const p of j.packets ?? []) {
    const t = all.get(p.stream_index)
    if (!t) continue
    const pts = num(p.pts_time)
    const dts = num(p.dts_time)
    const lasts = num(p.duration_time) ?? 0
    t.samples++
    t.sampleSeconds = Math.max(t.sampleSeconds, lasts)
    if (pts !== null) {
      if (t.first === null || pts < t.first) t.first = pts
      if (t.last === null || pts > t.last) t.last = pts
      if (t.end === null || pts + lasts > t.end) t.end = pts + lasts
    }
    if (dts !== null) {
      const step = before.has(p.stream_index) ? dts - before.get(p.stream_index) : null
      if (step !== null && (t.stepMin === null || step < t.stepMin)) t.stepMin = step
      if (step !== null && (t.stepMax === null || step > t.stepMax)) t.stepMax = step
      before.set(p.stream_index, dts)
    }
  }
  const of = (kind) => [...all.values()].filter((t) => t.kind === kind)
  return { picture: of('video'), sound: of('audio'), other: all.size - of('video').length - of('audio').length }
}

const s6 = (v) => (v === null || v === undefined ? 'no time' : `${v.toFixed(6)} s`)

/**
 * What is not as it has to be in the tracks of a joined film, in words, apart for the picture and for the sound: one
 * picture track that starts with the file, steps evenly in decode time and ends with its last picture on the length of
 * its pictures, and one sound track that starts with the picture and ends with it, or none where the film is silent.
 */
export function trackFaults(seen, { frames, fps, sound }) {
  const picture = []
  const noise = []
  const seconds = frames / fps
  const slack = TIMING_SLACK_FRAMES / fps
  const off = (has, want, by) => has === null || Math.abs(has - want) > by + 1e-9
  const v = seen.picture[0]
  if (seen.picture.length !== 1) picture.push(`it holds ${seen.picture.length} picture tracks, where a film has one`)
  if (seen.other) picture.push(`it holds ${seen.other} ${seen.other === 1 ? 'track that is' : 'tracks that are'} neither picture nor sound`)
  if (v) {
    if (v.samples !== frames) picture.push(`its picture track holds ${v.samples} pictures, where the film has ${frames}`)
    if (off(v.start, 0, slack) || off(v.first, 0, slack)) picture.push(`its picture track starts at ${s6(v.start)} as the file names it and its first picture stands at ${s6(v.first)}, where a film starts at 0`)
    if (off(v.seconds, seconds, slack)) picture.push(`its picture track lasts ${s6(v.seconds)} as the file names it, where ${frames} pictures at ${fps} a second last ${s6(seconds)}`)
    if (off(v.last, (frames - 1) / fps, slack) || off(v.end, seconds, slack)) picture.push(`its last picture stands at ${s6(v.last)} and ends at ${s6(v.end)}, where the last of ${frames} pictures at ${fps} a second stands at ${s6((frames - 1) / fps)} and ends at ${s6(seconds)}`)
    if (frames > 1 && (off(v.stepMin, 1 / fps, slack) || off(v.stepMax, 1 / fps, slack))) picture.push(`its decode times step by ${v.stepMin === null ? 'no time' : `${(v.stepMin * 1000).toFixed(3)} ms`} at the least and ${v.stepMax === null ? 'no time' : `${(v.stepMax * 1000).toFixed(3)} ms`} at the most, where a picture lasts ${(1000 / fps).toFixed(3)} ms`)
  }
  const a = seen.sound[0]
  if (!sound) {
    if (seen.sound.length) noise.push(`it holds ${seen.sound.length} sound ${seen.sound.length === 1 ? 'track' : 'tracks'}, where the film is silent`)
    return { picture, sound: noise }
  }
  if (seen.sound.length !== 1) noise.push(seen.sound.length ? `it holds ${seen.sound.length} sound tracks, where a film has one` : 'it holds no sound track')
  if (a) {
    const by = SOUND_TRACK_SLACK_SECONDS
    if (off(a.start, 0, by) || a.first === null || a.first > by) noise.push(`its sound track starts at ${s6(a.start)} as the file names it and its first packet of sound stands at ${s6(a.first)}, where the sound starts with the picture at 0`)
    if (off(a.seconds, seconds, by)) noise.push(`its sound track lasts ${s6(a.seconds)} as the file names it, where the picture lasts ${s6(seconds)}`)
    if (a.end === null || a.end < seconds - by || a.end > seconds + a.sampleSeconds + by) noise.push(`its last packet of sound ends at ${s6(a.end)}, where the picture ends at ${s6(seconds)}`)
  }
  return { picture, sound: noise }
}

/** The tracks of a joined film in one line each, as they were measured. */
export function trackWords(seen, fps) {
  const v = seen.picture[0]
  const a = seen.sound[0]
  return {
    picture: v ? `${v.samples} pictures from ${s6(v.first)} to ${s6(v.end)}, ${s6(v.seconds)} as the file names it from ${s6(v.start)}, the last picture at ${s6(v.last)}, decode times ${v.stepMin === null ? 'of one picture' : `${(v.stepMin * 1000).toFixed(3)} ms to ${(v.stepMax * 1000).toFixed(3)} ms apart`}, where a picture lasts ${(1000 / fps).toFixed(3)} ms` : 'no picture track',
    sound: a ? `one track, ${a.codec} ${a.sampleRate} Hz ${a.channels} ch, ${s6(a.seconds)} as the file names it from ${s6(a.start)}, its ${a.samples} packets from ${s6(a.first)} to ${s6(a.end)}` : 'no sound track',
  }
}

/** The first sound track of a file that is laid under a film: null where it holds none, else its start and its length by its own samples. */
export function soundTrack(file) {
  const a = trackTimes(file).sound[0]
  if (!a) return null
  const start = a.first ?? a.start ?? 0
  return { start, seconds: a.end === null ? (a.seconds ?? 0) : a.end - start, named: a.seconds }
}

export async function framePicture({ file, n, out }) {
  fs.mkdirSync(path.dirname(out), { recursive: true })
  await ffmpeg(['-i', file, '-vf', `select=eq(n\\,${n}),${TO_PICTURE}`, '-frames:v', '1', '-fps_mode', 'passthrough', '-c:v', 'png', '-f', 'image2', out])
}

export function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,profile,pix_fmt,width,height,r_frame_rate,nb_read_frames,sample_rate,channels:format=duration,size,bit_rate', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffprobe was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const j = JSON.parse(r.stdout)
  const v = j.streams.find((s) => s.codec_type === 'video')
  const a = j.streams.find((s) => s.codec_type === 'audio')
  if (!v) throw new Error(`${file} holds no picture stream`)
  const [num, den] = v.r_frame_rate.split('/').map(Number)
  return {
    codec: v.codec_name,
    profile: v.profile ?? '',
    pixFmt: v.pix_fmt,
    width: v.width,
    height: v.height,
    fps: num / (den || 1),
    frames: Number(v.nb_read_frames),
    seconds: Number(j.format.duration),
    bytes: Number(j.format.size),
    mbps: Math.round(Number(j.format.bit_rate) / 10000) / 100,
    streams: j.streams.length,
    audio: a ? { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: a.channels } : null,
  }
}

export function probeLine(p) {
  const sound = p.audio ? `, sound ${p.audio.codec} ${p.audio.sampleRate} Hz ${p.audio.channels} ch` : ', no sound stream'
  return `${p.width} x ${p.height}, ${p.fps} fps, ${p.frames} frames, ${p.seconds.toFixed(3)} s, ${p.codec} ${p.pixFmt}, ${p.mbps} Mbps, ${(p.bytes / 1e6).toFixed(2)} MB${sound}`
}

export function soundSeconds(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  return Number(JSON.parse(r.stdout).format.duration)
}

export function haveFfmpeg() {
  for (const bin of ['ffmpeg', 'ffprobe']) {
    const r = spawnSync(bin, ['-version'], { encoding: 'utf8' })
    if (r.error || r.status !== 0) return false
  }
  return true
}

export function masterVideoArgs(video, gop) {
  if (video.codec !== 'libx264') throw new Error(`no master encoder for ${video.codec}`)
  const g = String(gop)
  return [
    '-c:v', 'libx264', '-preset', video.preset, '-profile:v', video.profile, '-level:v', video.level, '-pix_fmt', video.pixFmt,
    '-crf', String(video.crf),
    '-g', g, '-keyint_min', g, '-sc_threshold', '0', '-bf', '2', '-x264-params', `open-gop=0:${X264_COLOUR}`,
    '-threads', String(ENCODER_THREADS), '-flags:v', '+cgop+bitexact', ...TAGS,
  ]
}

export async function encodeMasterChunk({ files, video, fps, gop, out }) {
  const args = masterVideoArgs(video, gop)
  const tmp = `${out}.part`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  await ffmpeg(['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0', '-an', '-vf', `${TO_VIDEO},format=${video.pixFmt},${SET_TAGS}`, ...args, ...EXACT, '-video_track_timescale', String(fps * 256), '-f', 'mp4', tmp], feedFiles(files))
  fs.renameSync(tmp, out)
  return args
}

/**
 * The arguments of the one encode of a whole master: to a rate (two passes) or to a quality, never both.
 * @param {any} video
 * @param {any} final
 * @param {{ kbps?: number | null, crf?: number | null, params?: string, threads?: number }} [how]
 */
export function finalVideoArgs(video, final, { kbps = null, crf = null, params = '', threads = os.cpus().length } = {}) {
  if (video.codec !== 'libx264') throw new Error(`no master encoder for ${video.codec}`)
  if ((kbps === null) === (crf === null)) throw new Error('a final encode is to a rate or to a quality, one of the two')
  const x = [`aq-mode=${final.aqMode}`, final.params, params, 'open-gop=0', X264_COLOUR].filter(Boolean).join(':')
  return [
    '-c:v', 'libx264', '-preset', final.preset, '-profile:v', video.profile, '-level:v', video.level, '-pix_fmt', video.pixFmt,
    ...(crf === null ? ['-b:v', `${Math.round(kbps)}k`] : ['-crf', String(crf)]),
    '-maxrate', `${Math.round(video.maxrateMbps * 1000)}k`, '-bufsize', `${Math.round(video.bufsizeMbps * 1000)}k`,
    '-g', String(final.keyint), '-keyint_min', String(final.minKeyint), '-bf', String(final.bframes), '-refs', String(final.refs),
    '-x264-params', x, '-threads', String(threads), '-flags:v', '+cgop', ...TAGS,
  ]
}

function concatList(parts, fps, name) {
  const list = path.join(tmpDir(), `${name}-${process.pid}.txt`)
  fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p.file).replace(/'/g, "'\\''")}'\nduration ${(p.frames / fps).toFixed(6)}`).join('\n') + '\n')
  return list
}

/** One encode of the whole film from its chunks decoded in order: every frame is given its own place, 1/fps after the one before. */
export async function encodeFinal({ parts, args, out, fps, passes = 2, sound = null, audioKbps, channels = 2 }) {
  if (!parts.length) throw new Error('nothing to encode')
  const frames = parts.reduce((n, p) => n + p.frames, 0)
  const seconds = (frames / fps).toFixed(6)
  const list = concatList(parts, fps, 'final')
  const log = path.join(tmpDir(), `final-${process.pid}-${path.basename(out)}`)
  const tmp = `${out}.part`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const input = ['-f', 'concat', '-safe', '0', '-i', list]
  const picture = ['-vf', `settb=1/${fps},setpts=N,${SET_TAGS}`, '-fps_mode', 'cfr', '-r', String(fps), ...args]
  try {
    if (passes > 1) await ffmpeg([...input, '-map', '0:v:0', '-an', ...picture, '-pass', '1', '-passlogfile', log, '-f', 'null', '-'])
    const pass = passes > 1 ? ['-pass', '2', '-passlogfile', log] : []
    const audio = sound
      ? ['-i', sound.file, '-map', '0:v:0', '-map', '1:a:0', '-af', `apad=whole_dur=${seconds},atrim=duration=${seconds}`, '-c:a', 'aac', '-b:a', `${audioKbps}k`, '-ar', String(cfg.audio.sampleRate), '-ac', String(channels)]
      : ['-map', '0:v:0', '-an']
    await ffmpeg([...input, ...audio, ...picture, ...pass, '-movflags', '+faststart', '-map_metadata', '-1', '-video_track_timescale', String(fps * 256), '-f', 'mp4', tmp])
  } finally {
    fs.rmSync(list, { force: true })
    for (const f of fs.readdirSync(path.dirname(log))) if (f.startsWith(path.basename(log))) fs.rmSync(path.join(path.dirname(log), f), { force: true })
  }
  fs.renameSync(tmp, out)
}

function readPsnr(stats) {
  const out = []
  for (const line of fs.readFileSync(stats, 'utf8').split('\n')) {
    const m = /psnr_y:(\S+)/.exec(line)
    if (m) out.push(m[1] === 'inf' ? 100 : Math.min(100, Number(m[1])))
  }
  fs.rmSync(stats, { force: true })
  return out
}

/** The reference frames the stream's own header declares (max_num_ref_frames of its first sequence parameter set). ffprobe's `refs` does not say it. */
export function headerRefFrames(file) {
  const r = spawnSync('ffmpeg', ['-v', 'trace', '-i', file, '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-bsf:v', 'trace_headers', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  const m = /max_num_ref_frames\s+[01]+ = (\d+)/.exec(r.stderr ?? '')
  return m ? Number(m[1]) : null
}

/**
 * A file's path as a value inside a filter graph. A path of plain characters, as every path of a cloud machine is,
 * comes back as it is. A Windows path (C:\\Users\\...) or one with a space or a quote is written so that the graph reads
 * it whole: forward slashes, the colon and the quote escaped for the filter, the whole in quotes for the graph.
 */
export function filterPath(file, platform = process.platform) {
  const p = platform === 'win32' ? file.replace(/\\/g, '/') : file
  if (!/[\\:'\[\],;= ]/.test(p)) return p
  const forFilter = p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
  return `'${forFilter.replace(/'/g, "'\\''")}'`
}

const pngKind = (file) => {
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(13)
    fs.readSync(fd, head, 0, 13, 16)
    return head.toString('hex')
  } finally {
    fs.closeSync(fd)
  }
}

/** The luma PSNR of every frame of a file, in dB, against PNGs (made into video as the encoder is fed) or against other files decoded in order. With `places` it is the frames of the file at those places, in their order, against as many PNGs. */
export async function framePsnr({ file, files = null, parts = null, fps, pixFmt = 'yuv420p', frames = null, places = null }) {
  if (files && places) {
    // PNGs of two kinds in one pipe (the opening's are RGB, the cut's RGBA) make ffmpeg build its filters anew, and it then pairs the wrong pictures.
    const kinds = files.map(pngKind)
    if (new Set(kinds).size > 1) {
      const out = Array(files.length)
      for (const kind of new Set(kinds)) {
        const at = kinds.flatMap((k, i) => (k === kind ? [i] : []))
        const got = await framePsnr({ file, files: at.map((i) => files[i]), fps, pixFmt, places: at.map((i) => places[i]) })
        at.forEach((i, k) => (out[i] = got[k]))
      }
      return out
    }
  }
  const stats = path.join(tmpDir(), `psnr-${process.pid}-${path.basename(file)}.txt`)
  const place = `settb=1/${fps},setpts=N`
  const list = parts ? concatList(parts, fps, 'psnr') : null
  const other = files ? ['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0'] : ['-f', 'concat', '-safe', '0', '-i', list]
  const made = files ? `${TO_VIDEO},format=${pixFmt},${SET_TAGS},${place}` : `${SET_TAGS},${place}`
  try {
    const pick = places ? `select=${places.map((n) => `eq(n\\,${n})`).join('+')},` : ''
    await ffmpeg(['-i', file, ...other, '-lavfi', `[0:v]${pick}${SET_TAGS},${place}[a];[1:v]${made}[b];[a][b]psnr=stats_file=${filterPath(stats)}:shortest=1`, ...(frames ? ['-frames:v', String(frames)] : []), '-an', '-f', 'null', '-'], files ? feedFiles(files) : null)
    return readPsnr(stats)
  } finally {
    fs.rmSync(stats, { force: true })
    if (list) fs.rmSync(list, { force: true })
  }
}

/** Which frames of a file are key frames, by their place in presentation order. */
export function keyFrames(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts,flags', '-of', 'csv=p=0', file], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const packets = r.stdout.split('\n').filter(Boolean).map((l) => l.split(',')).map((p) => ({ pts: Number(p[0]), key: (p[1] ?? '').includes('K') }))
  return packets.sort((a, b) => a.pts - b.pts).map((p, i) => (p.key ? i : -1)).filter((i) => i >= 0)
}

/** The x264 inside an ffmpeg, read from the line the encoder writes into what it encodes: for systems without which and ldd. */
let coreSeen = null
export function x264FromEncode(bin = 'ffmpeg') {
  if (coreSeen !== null) return coreSeen
  const r = spawnSync(bin, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=1', '-frames:v', '1', '-c:v', 'libx264', '-f', 'h264', '-'], { encoding: 'latin1', maxBuffer: 1 << 22, windowsHide: true })
  const m = !r.error && r.status === 0 ? /x264 - core (\d+)/.exec(r.stdout) : null
  coreSeen = m ? `core ${m[1]}` : 'unknown'
  return coreSeen
}

export function toolVersions(platform = process.platform) {
  const v = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' })
  const ffmpegVersion = v.status === 0 ? (v.stdout.split(/\r?\n/)[0] ?? '').replace(/^ffmpeg version\s+/, '').replace(/\s+Copyright.*$/, '') : 'unknown'
  let x264 = 'unknown'
  if (platform === 'linux') {
    const which = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' })
    const ldd = which.status === 0 ? spawnSync('ldd', [which.stdout.trim()], { encoding: 'utf8' }) : null
    const lib = ldd && ldd.status === 0 ? /libx264\.so\.(\d+)/.exec(ldd.stdout) : null
    if (lib) x264 = `core ${lib[1]}`
  } else if (v.status === 0) x264 = x264FromEncode()
  return { ffmpeg: ffmpegVersion, x264 }
}

/** Decodes every picture of a file. Any line the decoder writes at the error level counts as a decode error. */
export function decodedHashes(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-f', 'framehash', '-hash', 'sha256', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffmpeg was not found on this machine' : r.error.message)
  let timeBase = 0
  const frames = []
  for (const line of r.stdout.split('\n')) {
    const tb = /^#tb 0: (\d+)\/(\d+)/.exec(line)
    if (tb) timeBase = Number(tb[1]) / Number(tb[2])
    if (!line || line.startsWith('#')) continue
    const f = line.split(',').map((x) => x.trim())
    frames.push({ pts: Number(f[2]), hash: f[5] })
  }
  return { ok: r.status === 0 && r.stderr.trim() === '', errors: r.stderr.trim().split('\n').filter(Boolean).slice(0, 5), timeBase, frames }
}

const FLAT_SPREAD = 4

export function frameLevels(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-vf', 'signalstats,metadata=mode=print:file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffmpeg was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffmpeg could not decode ${file}: ${String(r.stderr).trim()}`)
  const frames = []
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('frame:')) frames.push({})
    const m = /^lavfi\.signalstats\.([A-Z]+)=([0-9.]+)/.exec(line)
    if (m && frames.length) frames[frames.length - 1][m[1]] = Number(m[2])
  }
  return frames.map((f) => ({ flat: f.YMAX - f.YMIN <= FLAT_SPREAD && f.UMAX - f.UMIN <= FLAT_SPREAD && f.VMAX - f.VMIN <= FLAT_SPREAD, mean: f.YAVG, min: f.YMIN, max: f.YMAX }))
}

/** Decoded pictures by their place in the file, as rgb24 the size of the picture. */
export function decodedPictures(file, places, width, height) {
  const pick = places.map((n) => `eq(n\\,${n})`).join('+')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-vf', `select=${pick},${TO_PICTURE}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: width * height * 3 * places.length + 1024 })
  if (r.status !== 0) throw new Error(`ffmpeg could not decode ${file}: ${String(r.stderr).trim()}`)
  const size = width * height * 3
  if (r.stdout.length !== size * places.length) throw new Error(`${file} gave ${r.stdout.length / size} pictures, ${places.length} were asked for`)
  return places.map((_, k) => r.stdout.subarray(k * size, (k + 1) * size))
}

export function probeStreams(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,profile,level,refs,has_b_frames,pix_fmt,width,height,r_frame_rate,avg_frame_rate,nb_frames,duration,bit_rate,sample_rate,channels,color_range,color_space,color_primaries,color_transfer:format=duration,size,bit_rate', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffprobe was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const j = JSON.parse(r.stdout)
  return { video: j.streams.filter((s) => s.codec_type === 'video'), audio: j.streams.filter((s) => s.codec_type === 'audio'), format: j.format }
}

/** The four colour values of a file, matrix / primaries / transfer / range, as its stream names them and as its first decoded picture carries them. */
export function colourTags(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1', '-show_entries', 'stream=color_space,color_primaries,color_transfer,color_range:frame=color_space,color_primaries,color_transfer,color_range', '-of', 'json', file], { encoding: 'utf8' })
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'ffprobe was not found on this machine' : r.error.message)
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr}`)
  const j = JSON.parse(r.stdout)
  const line = (v) => (v ? [v.color_space, v.color_primaries, v.color_transfer, v.color_range].map((x) => x ?? 'unknown').join(' / ') : 'none')
  return { stream: line(j.streams?.[0]), picture: line(j.frames?.[0]) }
}

/** The kinds of the top boxes of an mp4 or a mov, in the order they stand in the file. */
export function topBoxes(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(16)
    const kinds = []
    let at = 0
    while (at + 8 <= size) {
      fs.readSync(fd, head, 0, 16, at)
      let len = head.readUInt32BE(0)
      if (len === 1) len = Number(head.readBigUInt64BE(8))
      kinds.push(head.toString('latin1', 4, 8))
      if (len === 0) break
      if (len < 8) break
      at += len
    }
    return kinds
  } finally {
    fs.closeSync(fd)
  }
}

/** True when the index of an mp4 comes before its pictures, so it can start playing before it has all arrived. */
export function startsFast(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(16)
    let at = 0
    while (at + 8 <= size) {
      fs.readSync(fd, head, 0, 16, at)
      let len = head.readUInt32BE(0)
      const kind = head.toString('latin1', 4, 8)
      if (len === 1) len = Number(head.readBigUInt64BE(8))
      if (kind === 'moov') return true
      if (kind === 'mdat') return false
      if (len < 8) return false
      at += len
    }
    return false
  } finally {
    fs.closeSync(fd)
  }
}
