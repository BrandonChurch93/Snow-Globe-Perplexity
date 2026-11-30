import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as lib from '../tools/lib/typingrecord.mjs'

// Order 352, M4. The record of the carried files of film A's opening and its entry in the ledger hold the fields of one
// list and no other. What left the tracked tree with that order: the path of each raw take, the tool's model and
// length setting, each file's time of day, the credits a file cost in the other film, and the line of the copy the
// files came in. A field outside the list fails here, in audio/kept/typing/set.json and in audio/RECORDS.json.
type SetFile = Record<string, unknown> & { name: string; use: string; bytes: number }
type TypingSet = { source: Record<string, string>; credits: { spentInThisProject: number; note: string }; files: SetFile[] } & Record<string, unknown>
type Lists = { set: string[]; source: string[]; credits: string[]; file: string[]; ledger: string[]; ledgerSource: string[] }
const T = lib as unknown as {
  TYPING_RECORD: Lists
  outsideTypingSet(set: unknown): string[]
  outsideTypingEntry(entry: unknown): string[]
  isLaid(file: unknown): boolean
  typingEntry(set: TypingSet, record: string): Record<string, unknown>
}
const SET = 'audio/kept/typing/set.json'
const setText = fs.readFileSync(SET, 'utf8')
const set = JSON.parse(setText) as TypingSet
const ledger = JSON.parse(fs.readFileSync('audio/RECORDS.json', 'utf8')) as { typing: Record<string, unknown> & { source: Record<string, string> } }

describe('the record of the carried files (order 352, M4)', () => {
  it('is one fixed list of fields', () => {
    expect(T.TYPING_RECORD.file).toEqual(['name', 'class', 'use', 'cue', 'bytes', 'sha256', 'sampleRate', 'channels', 'bits', 'samples', 'seconds', 'sourceLine', 'sound', 'prompt'])
    expect(T.TYPING_RECORD.source).toEqual(['film', 'repo', 'commit', 'folder', 'record', 'tool', 'made'])
    expect(T.TYPING_RECORD.credits).toEqual(['spentInThisProject', 'note'])
    expect(T.TYPING_RECORD.ledgerSource).toEqual(['repo', 'commit', 'folder'])
  })

  it('holds no field outside the list in audio/kept/typing/set.json, and every field of the list', () => {
    expect(T.outsideTypingSet(set)).toEqual([])
    expect(Object.keys(set)).toEqual(T.TYPING_RECORD.set)
    expect(Object.keys(set.source)).toEqual(T.TYPING_RECORD.source)
    expect(Object.keys(set.credits)).toEqual(T.TYPING_RECORD.credits)
    expect(set.files.length).toBe(12)
    for (const f of set.files) expect(Object.keys(f), f.name).toEqual(T.TYPING_RECORD.file)
  })

  it('holds no field outside the list in the entry typing of audio/RECORDS.json, which is what the writer writes', () => {
    expect(T.outsideTypingEntry(ledger.typing)).toEqual([])
    expect(Object.keys(ledger.typing)).toEqual(T.TYPING_RECORD.ledger)
    expect(Object.keys(ledger.typing.source)).toEqual(T.TYPING_RECORD.ledgerSource)
    expect(T.typingEntry(set, SET)).toEqual(ledger.typing)
  })

  it('says of the source the day and not a time of day, and of the credits that none was spent here and no more', () => {
    expect(set.source.made).toBe('2026-11-24, for that film')
    expect(set.source.record).toContain('lines 89 to 100')
    expect(set.credits.spentInThisProject).toBe(0)
    expect(set.credits.note).toBe('No call to ElevenLabs or to any other paid service was made for these files in this project.')
    // Nothing of what left is in the words either: a raw take, the model, a time of day of a file, the other film's
    // credits, the copy's line. The one time in the file is the record's own, of this project.
    expect(setText).not.toMatch(/rawTake|sound\/raw|\.pcm|eleven_|creditsInTheOtherFilm|HEAD\.txt|\d\d:\d\d:\d\d UTC|credits a file/)
    expect(setText.match(/\d\d:\d\d:\d\d/g)).toEqual([String(set.time).slice(11, 19)])
    const assets = fs.readFileSync('ASSETS.md', 'utf8')
    const rows = assets.split('\n').filter((l) => l.includes('`audio/kept/typing/') && l.startsWith('|'))
    expect(rows.length).toBe(12)
    for (const row of rows) {
      expect(row.split('|').length - 2, row.slice(0, 40)).toBe(7)
      expect(row).not.toMatch(/eleven_|\d\d:\d\d:\d\d/)
    }
  })

  // Decision 435: step-0 is laid in two places, and its use names both: "laid: " and then the places. It is counted
  // as laid, as the eleven that say the one word are, so the ledger still says twelve laid and none carried.
  // Decision 437: the second place is the frames on which the build steps tick off, opening.steps from the second on
  // and then opening.lastDone, and the use says so.
  it('counts a file whose use names its places as laid, and no other use (decisions 435 and 437)', () => {
    const step = set.files.find((f) => f.name === 'step-0.wav')!
    expect(step.use).toMatch(/^laid: .*level change.*ruling 335.*build steps.*step ticks off.*opening\.steps.*from the second on.*opening\.lastDone.*decisions 435 and 437/)
    expect(set.state).toMatch(/decision 330.*ruling 335.*decision 435.*step ticks off since decision 437$/)
    expect(set.files.filter((f) => f.use !== 'laid').map((f) => f.name)).toEqual(['step-0.wav'])
    expect(set.files.every((f) => T.isLaid(f))).toBe(true)
    expect([T.isLaid({ use: 'laid' }), T.isLaid({ use: 'laid: here and there' }), T.isLaid({ use: 'carried' }), T.isLaid({ use: 'laidback' }), T.isLaid({ use: 'not laid: x' }), T.isLaid({}), T.isLaid(null)]).toEqual([true, true, false, false, false, false, false])
    expect(T.typingEntry(set, SET)).toMatchObject({ files: 12, laid: 12, carried: 0 })
  })

  it('finds a field that is outside the list, wherever it is put', () => {
    const more = JSON.parse(setText) as TypingSet
    more.files[3]!.rawTake = 'a path'
    more.source.copy = 'a line'
    ;(more.credits as Record<string, unknown>).creditsInTheOtherFilm = 6
    more.model = 'a model'
    expect(T.outsideTypingSet(more)).toEqual(['model', 'source.copy', 'credits.creditsInTheOtherFilm', `files[${more.files[3]!.name}].rawTake`])
    expect(T.outsideTypingEntry({ ...ledger.typing, made: 'a time', source: { ...ledger.typing.source, copy: 'a line' } })).toEqual(['made', 'source.copy'])
    // The writer's entry takes nothing from a field outside the list, even where the record holds one.
    expect(T.typingEntry(more, SET)).toEqual(ledger.typing)
  })
})
