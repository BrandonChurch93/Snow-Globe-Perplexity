import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { joinCovers } from '../tools/lib/frames.mjs'
import { colourNamed, colourTags, decodedHashes, haveFfmpeg, join, parameterSets, scaleCopy, startsFast, topBoxes, videoSettings } from '../tools/lib/encode.mjs'
import { colourRow, indexRow, proveFile } from '../tools/lib/file-rows.mjs'
import { COLOUR_TAGS } from '../tools/lib/master.mjs'
import { currentSeasonHashes } from '../tools/lib/page.mjs'
import { engineHash, fileSha } from '../tools/lib/hashes.mjs'
import { readJson } from '../tools/lib/paths.mjs'

// Order 568. The pieces of a film come from several encodes, and each encode writes parameter sets of its own. Joined as
// they are, the film's header holds the first piece's sets and every later piece carries its own among its pictures: a
// player that takes the header's alone shows other pictures. The join of the films and of the loop now rewrites them
// into one set for the whole file. Nothing is drawn here: the pieces are stand-ins of twelve pictures made by ffmpeg,
// the second to another quality (its picture set differs) and the third without an aspect ratio (its sequence set differs).
const FPS = 30
const FRAMES = 12
const ENCODES: [string, number][] = [
  ['setsar=1/1', 18],
  ['setsar=1/1', 30],
  ['setsar=0', 18],
]

describe.skipIf(!haveFfmpeg())('one set of parameters for a film joined from several encodes (order 568)', () => {
  let dir = ''
  let files: string[] = []
  let wav = ''
  const at = (name: string): string => path.join(dir, name)
  const parts = () => files.map((file) => ({ file, frames: FRAMES }))
  const sound = (): never => ({ file: wav, offsetSeconds: 0 }) as never
  const pictures = (file: string): string[] => decodedHashes(file).frames.map((f: { hash: string }) => f.hash)
  const soundMd5 = (file: string): string => spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:a:0', '-c', 'copy', '-f', 'md5', '-'], { encoding: 'utf8' }).stdout.trim()

  /** What a player shows that takes the sets of the header alone: every set after the first of its kind is taken out. */
  function headerAlone(file: string): { hashes: string[]; said: string } {
    const stream = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-f', 'h264', '-'], { maxBuffer: 1 << 26 }).stdout
    const code = Buffer.from([0, 0, 1])
    const starts: number[] = []
    for (let i = stream.indexOf(code); i >= 0; i = stream.indexOf(code, i + 3)) starts.push(i)
    const seen = new Set<number>()
    const kept: Buffer[] = []
    starts.forEach((s, k) => {
      const type = stream[s + 3]! & 31
      const first = !seen.has(type)
      seen.add(type)
      if ((type === 7 || type === 8) && !first) return
      kept.push(stream.subarray(s, starts[k + 1] ?? stream.length))
    })
    const raw = `${file}.header-alone.h264`
    fs.writeFileSync(raw, Buffer.concat(kept))
    const shown = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-framerate', String(FPS), '-i', raw, '-f', 'framehash', '-hash', 'sha256', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 })
    const hashes = shown.stdout.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop()!.trim())
    return { hashes, said: shown.stderr.trim() }
  }

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-set-'))
    files = ENCODES.map(([filter, crf], i) => {
      const file = at(`piece-${i}.mp4`)
      const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=128x72:rate=${FPS}:duration=${FRAMES / FPS}`, '-frames:v', String(FRAMES), '-vf', filter, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-bf', '2', '-crf', String(crf), file], { encoding: 'utf8' })
      expect(made.status, `ffmpeg could not make the stand-in piece: ${made.stderr}`).toBe(0)
      return file
    })
    wav = at('sound.wav')
    const toned = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=48000:duration=${(FRAMES * ENCODES.length) / FPS}`, '-ac', '2', '-c:a', 'pcm_s16le', wav], { encoding: 'utf8' })
    expect(toned.status, `ffmpeg could not make the stand-in sound: ${toned.stderr}`).toBe(0)
    await join({ parts: parts(), out: at('plain.mp4'), container: 'mp4', fps: FPS, sound: sound() })
    await join({ parts: parts(), out: at('mended.mp4'), container: 'mp4', fps: FPS, sound: sound(), oneSet: true })
  }, 120_000)

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  })

  it('finds one sequence set and one picture set in each piece, and those in its header alone', async () => {
    for (const file of files) expect(await parameterSets(file)).toEqual({ header: { sequence: 1, picture: 1 }, sequence: 1, picture: 1, keyFrames: 1, withSets: 0, other: 0 })
  }, 60_000)

  it('finds two of each in a join as it was, and two of its three key frames with a set that is not the header\'s', async () => {
    expect(await parameterSets(at('plain.mp4'))).toEqual({ header: { sequence: 1, picture: 1 }, sequence: 2, picture: 2, keyFrames: 3, withSets: 3, other: 2 })
  }, 60_000)

  it('finds one of each in the mended join: the header\'s own at each of its three key frames', async () => {
    expect(await parameterSets(at('mended.mp4'))).toEqual({ header: { sequence: 1, picture: 1 }, sequence: 1, picture: 1, keyFrames: 3, withSets: 3, other: 0 })
  }, 60_000)

  it('changes no picture and no sound: the mended join decodes to the pictures of its pieces, its sound is the same packets, and its index stands at the front', () => {
    const own = files.flatMap((f) => pictures(f))
    expect(own.length).toBe(FRAMES * ENCODES.length)
    expect(pictures(at('plain.mp4'))).toEqual(own)
    expect(pictures(at('mended.mp4'))).toEqual(own)
    expect(decodedHashes(at('mended.mp4')).ok).toBe(true)
    expect(soundMd5(at('mended.mp4'))).toMatch(/^MD5=[0-9a-f]{32}$/)
    expect(soundMd5(at('mended.mp4'))).toBe(soundMd5(at('plain.mp4')))
    expect([startsFast(at('plain.mp4')), startsFast(at('mended.mp4'))]).toEqual([true, true])
  }, 60_000)

  it('shows a player that takes the header\'s sets alone the pictures of the film where the join is mended, and other pictures of the second piece where it is not', () => {
    const own = pictures(at('mended.mp4'))
    const mended = headerAlone(at('mended.mp4'))
    expect(mended.said).toBe('')
    expect(mended.hashes).toEqual(own)
    const plain = headerAlone(at('plain.mp4'))
    expect(plain.hashes.slice(0, FRAMES)).toEqual(own.slice(0, FRAMES))
    expect(plain.hashes.slice(FRAMES, 2 * FRAMES).filter((h, k) => h !== own[FRAMES + k]).length).toBe(FRAMES)
  }, 60_000)

  it('names the colours of the mended join as the standard does, on its stream and on its first decoded picture, and leaves the join as it was as its pieces name them', () => {
    expect(colourTags(at('mended.mp4'))).toEqual({ stream: COLOUR_TAGS, picture: COLOUR_TAGS })
    const plain = colourTags(at('plain.mp4'))
    expect(plain).toEqual(colourTags(files[0]!))
    expect([plain.stream === COLOUR_TAGS, plain.picture === COLOUR_TAGS]).toEqual([false, false])
  }, 60_000)

  it('proves a file by itself: the line on its colours holds for the mended join and fails for the join as it was, the line on its index holds for both, and the proof is kept beside the file', () => {
    const index = (name: string): string => `${name}: the index of the file stands before its pictures: the top boxes of the file are ${topBoxes(at(name)).join(', ')}`
    const colours = `the file names its colours ${COLOUR_TAGS} (matrix, primaries, transfer, range) in the colour box of its container and in its H.264 sequence header, each read by itself, and on its first decoded picture`
    const said: string[] = []
    const good = proveFile(at('mended.mp4'), (line: string) => said.push(line))
    expect(said).toEqual([`holds: mended.mp4: ${colours}: the colour box, the sequence header and the first decoded picture name them so`, `holds: ${index('mended.mp4')}`, 'the proof holds for mended.mp4'])
    expect(good.ok).toBe(true)
    expect(readJson(at('mended.mp4.proof.json'))).toMatchObject({ file: 'mended.mp4', sha256: fileSha(at('mended.mp4')), ok: true, rows: good.rows })
    const heard: string[] = []
    const bad = proveFile(at('plain.mp4'), (line: string) => heard.push(line))
    const seen = colourTags(at('plain.mp4'))
    expect(heard).toEqual([`FAILS: plain.mp4: ${colours}: the file has no colour box, the sequence header names ${seen.stream} and the first decoded picture ${seen.picture}`, `holds: ${index('plain.mp4')}`, 'the proof FAILS for plain.mp4'])
    expect(bad.ok).toBe(false)
    expect(readJson(at('plain.mp4.proof.json')).ok).toBe(false)
  }, 60_000)

  it('puts the index of a copy for the web before its pictures where it is asked to, and the copy of a mended join names the colours as the join does', async () => {
    const settings = videoSettings({ format: { id: 'web', width: 64, height: 36 }, fps: FPS, mbps: 0.2 as never })
    await scaleCopy({ src: at('mended.mp4'), settings, out: at('web.mp4'), front: true })
    await scaleCopy({ src: at('mended.mp4'), settings, out: at('web-as-it-was.mp4') })
    expect(topBoxes(at('web.mp4')).filter((kind: string) => kind === 'moov' || kind === 'mdat')).toEqual(['moov', 'mdat'])
    expect(topBoxes(at('web-as-it-was.mp4')).filter((kind: string) => kind === 'moov' || kind === 'mdat')).toEqual(['mdat', 'moov'])
    expect([indexRow(at('web.mp4')).ok, indexRow(at('web-as-it-was.mp4')).ok]).toEqual([true, false])
    expect(indexRow(at('web-as-it-was.mp4')).said).toMatch(/^the top boxes of the file are ftyp, .*mdat, moov$/)
    expect(pictures(at('web.mp4'))).toEqual(pictures(at('web-as-it-was.mp4')))
    expect(pictures(at('web.mp4')).length).toBe(FRAMES * ENCODES.length)
    expect(colourTags(at('web.mp4'))).toEqual({ stream: COLOUR_TAGS, picture: COLOUR_TAGS })
    expect(proveFile(at('web.mp4'), () => {}).ok).toBe(true)
  }, 120_000)

  it('joins a loop into one set where the join is asked for it, with a record that names the bytes of the mended file, and leaves every other join as it was', async () => {
    const seasons = currentSeasonHashes()
    const covers = [{ parts: files.map((file, i) => ({ file, first: i * FRAMES, last: i * FRAMES + FRAMES - 1, frames: FRAMES, record: { engineHash: engineHash(), seasonHashes: seasons, format: 'hd', tier: 'final', assets: 'full', diagnostic: '', browser: 'a stand-in browser', graphics: 'software', machine: `stand-in ${i}`, kind: 'loop', shot: 'stand-in', sha256: fileSha(file) } })) }]
    const loop = await joinCovers({ covers, out: at('loop.mp4'), container: 'mp4', fps: FPS, extra: { loop: true }, oneSet: true })
    expect(await parameterSets(at('loop.mp4'))).toEqual({ header: { sequence: 1, picture: 1 }, sequence: 1, picture: 1, keyFrames: 3, withSets: 3, other: 0 })
    expect(loop.record.sha256).toBe(fileSha(at('loop.mp4')))
    expect(readJson(at('loop.mp4.json')).sha256).toBe(fileSha(at('loop.mp4')))
    expect(pictures(at('loop.mp4'))).toEqual(files.flatMap((f) => pictures(f)))
    await joinCovers({ covers, out: at('as-it-was.mp4'), container: 'mp4', fps: FPS })
    expect(await parameterSets(at('as-it-was.mp4'))).toMatchObject({ sequence: 2, picture: 2, other: 2 })
  }, 240_000)

  it('writes no join that does not come to one set: a valid piece of another level with two reference pictures does not fit, the join says so and names the piece before it lays a file, and nothing of it is left (order 574, must 4)', async () => {
    const other = at('piece-other.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=128x72:rate=${FPS}:duration=${FRAMES / FPS}`, '-frames:v', String(FRAMES), '-vf', 'setsar=1/1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-bf', '2', '-crf', '18', '-level', '4.2', '-refs', '2', other], { encoding: 'utf8' })
    expect(made.status, `ffmpeg could not make the piece that does not fit: ${made.stderr}`).toBe(0)
    expect(await parameterSets(other)).toEqual({ header: { sequence: 1, picture: 1 }, sequence: 1, picture: 1, keyFrames: 1, withSets: 0, other: 0 })
    expect(decodedHashes(other).ok).toBe(true)
    const mixed = [files[0]!, other, files[2]!].map((file) => ({ file, frames: FRAMES }))
    const left = (name: string): string[] => fs.readdirSync(dir).filter((n) => n.startsWith(name))
    const refused = /^the join is not written: its parts do not come to one set of parameters\. Joined, the file carries 2 sequence sets and 2 picture sets, 1 and 1 of them in its header, and a player that takes the header's alone shows other pictures\. Sets that are not the header's stand in piece-other\.mp4\. /
    await expect(join({ parts: mixed, out: at('no-join.mp4'), container: 'mp4', fps: FPS, sound: sound(), oneSet: true })).rejects.toThrow(refused)
    expect(left('no-join')).toEqual([])
    const seasons = currentSeasonHashes()
    const covers = [{ parts: mixed.map(({ file }, i) => ({ file, first: i * FRAMES, last: i * FRAMES + FRAMES - 1, frames: FRAMES, record: { engineHash: engineHash(), seasonHashes: seasons, format: 'hd', tier: 'final', assets: 'full', diagnostic: '', browser: 'a stand-in browser', graphics: 'software', machine: `stand-in ${i}`, kind: 'loop', shot: 'stand-in', sha256: fileSha(file) } })) }]
    await expect(joinCovers({ covers, out: at('no-loop.mp4'), container: 'mp4', fps: FPS, extra: { loop: true }, oneSet: true })).rejects.toThrow(refused)
    expect(left('no-loop')).toEqual([])
    await join({ parts: mixed, out: at('not-asked.mp4'), container: 'mp4', fps: FPS, sound: sound() })
    expect(await parameterSets(at('not-asked.mp4'))).toMatchObject({ header: { sequence: 1, picture: 1 }, sequence: 3, picture: 2 })
    expect(left('not-asked')).toEqual(['not-asked.mp4'])
  }, 240_000)

  it('reads the colours of a file in its colour box and in its sequence header, each by itself: the line fails where the box is gone, where the box names other primaries and where the header names other colours, though a decoder still names the colours of the first two as the standard does (order 574, must 5)', () => {
    const box = Buffer.from('colrnclx', 'latin1')
    const changed = (name: string, change: (bytes: Buffer, at: number) => void): string => {
      const bytes = fs.readFileSync(at('mended.mp4'))
      const where = bytes.indexOf(box)
      expect([where > 0, bytes.indexOf(box, where + 1)]).toEqual([true, -1])
      expect([8, 10, 12].map((k) => bytes.readUInt16BE(where + k))).toEqual([1, 1, 1])
      change(bytes, where)
      fs.writeFileSync(at(name), bytes)
      return at(name)
    }
    const gone = changed('no-box.mp4', (bytes, where) => void bytes.write('free', where, 'latin1'))
    const other = changed('other-box.mp4', (bytes, where) => void bytes.writeUInt16BE(6, where + 8))
    for (const file of [gone, other]) expect(colourTags(file)).toEqual({ stream: COLOUR_TAGS, picture: COLOUR_TAGS })
    expect([at('mended.mp4'), gone, other].map((file) => proveFile(file, () => {}).ok)).toEqual([true, false, false])
    expect(colourNamed(at('mended.mp4'))).toEqual({ box: COLOUR_TAGS, boxKind: 'nclx', header: COLOUR_TAGS })
    expect(colourNamed(gone)).toEqual({ box: null, boxKind: null, header: COLOUR_TAGS })
    expect(colourRow(gone)).toMatchObject({ ok: false, said: `the file has no colour box, the sequence header names ${COLOUR_TAGS} and the first decoded picture ${COLOUR_TAGS}` })
    expect(colourNamed(other)).toEqual({ box: 'bt709 / smpte170m / bt709 / tv', boxKind: 'nclx', header: COLOUR_TAGS })
    expect(colourRow(other)).toMatchObject({ ok: false, said: `the colour box names bt709 / smpte170m / bt709 / tv, the sequence header names ${COLOUR_TAGS} and the first decoded picture ${COLOUR_TAGS}` })
    const header = at('other-header.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', at('mended.mp4'), '-map', '0', '-c', 'copy', '-bsf:v', 'h264_metadata=colour_primaries=6:transfer_characteristics=13:matrix_coefficients=5:video_full_range_flag=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', header], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    expect(colourNamed(header)).toEqual({ box: COLOUR_TAGS, boxKind: 'nclx', header: 'bt470bg / smpte170m / iec61966-2-1 / pc' })
    expect(colourRow(header)).toMatchObject({ ok: false, said: `the colour box names ${COLOUR_TAGS}, the sequence header names bt470bg / smpte170m / iec61966-2-1 / pc and the first decoded picture ${colourTags(header).picture}` })
  }, 120_000)
})
