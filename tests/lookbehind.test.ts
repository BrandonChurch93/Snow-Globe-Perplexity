import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy'
import { LIGHT_FRAG_PARS, litRoom } from '../src/core/chunks/light'
import { ROOM_GLSL } from '../src/scene/room'
import { sentences } from '../src/ui/cannot'

/**
 * NO LOOKBEHIND IN WHAT THE BROWSER GETS (Order 694, N5). An expression that looks behind itself is refused by an
 * engine that does not know it, and with it the whole script that holds it: a visitor with such a browser would get
 * neither the globe nor the line that says why. The page's source had two of them. Each is written another way, and
 * this file holds that the other way gives the same, letter for letter. The old expressions stay here, where no
 * browser reads them.
 */

/** The way the notice parted its words before: at every space behind a full stop, found by looking behind. */
const lookingBehind = (words: string): string[] => words.split(/(?<=\.) /)

/** Every text that src/copy.ts holds, whatever its place there. */
function texts(of: unknown): string[] {
  if (typeof of === 'string') return [of]
  if (Array.isArray(of)) return of.flatMap(texts)
  if (of !== null && typeof of === 'object') return Object.values(of).flatMap(texts)
  return []
}

/** Every text of at most `most` letters out of these letters. */
function everyText(letters: string[], most: number): string[] {
  let last = ['']
  const all = ['']
  for (let n = 1; n <= most; n++) {
    last = last.flatMap((t) => letters.map((l) => t + l))
    all.push(...last)
  }
  return all
}

describe('the notice parts its words into sentences without looking behind (Order 694, N5 a)', () => {
  it('parts both of its lines as before: each sentence with its full stop, the space between them gone', () => {
    for (const which of ['cannot', 'lost'] as const) {
      const parts = sentences(copy[which])
      expect(parts, which).toEqual(lookingBehind(copy[which]))
      expect(parts, which).toHaveLength(2)
      expect(parts.join(' '), which).toBe(copy[which])
      for (const part of parts) expect(part.endsWith('.') && !part.startsWith(' ') && !part.includes('. '), part).toBe(true)
    }
  })

  it('parts every text of src/copy.ts as before', () => {
    const all = texts(copy)
    expect(all).toContain(copy.cannot)
    expect(all).toContain(copy.lost)
    expect(all.length).toBeGreaterThan(20)
    for (const text of all) expect(sentences(text), text).toEqual(lookingBehind(text))
  })

  it('parts every short text of full stops, spaces and letters as before, wherever the full stops stand', () => {
    const all = everyText(['.', ' ', 'a', 'B'], 7)
    expect(all).toHaveLength(21845)
    const differing = all.filter((text) => JSON.stringify(sentences(text)) !== JSON.stringify(lookingBehind(text)))
    expect(differing).toEqual([])
    // And the list is no empty promise: most of these texts do part, some into many sentences.
    expect(all.filter((text) => sentences(text).length > 1).length).toBeGreaterThan(5000)
    expect(Math.max(...all.map((text) => sentences(text).length))).toBe(4)
  })
})

/**
 * The way the light made the room's names its own before: a name that stands behind no full stop and inside no longer
 * name gets the ending, found by looking behind.
 */
const litLookingBehind = (source: string, names: readonly string[]): string => names.reduce((src, name) => src.replace(new RegExp(`(?<![.\\w])${name}\\b`, 'g'), `${name}Lit`), source)

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

describe('the light makes the room’s names its own without looking behind (Order 694, N5 b)', () => {
  it('makes the same text as before from the same source and the same names, byte for byte', () => {
    const before = Buffer.from(litLookingBehind(ROOM_GLSL, litRoom.names), 'utf8')
    const now = Buffer.from(litRoom.text, 'utf8')
    expect(now.length).toBe(before.length)
    expect(sha256(now)).toBe(sha256(before))
    expect(now.equals(before)).toBe(true)
  })

  it('is no empty promise: the names are many, each stands in the room’s text, and each got its ending', () => {
    expect(litRoom.names.length).toBeGreaterThan(20)
    for (const name of litRoom.names) {
      expect(new RegExp(`\\b${name}\\b`).test(ROOM_GLSL), name).toBe(true)
      expect(new RegExp(`\\b${name}Lit\\b`).test(litRoom.text), name).toBe(true)
    }
    // The text grew by the ending, three letters, at every place where a name stood.
    const grown = litRoom.text.length - ROOM_GLSL.length
    expect(grown % 3).toBe(0)
    expect(grown / 3).toBeGreaterThan(litRoom.names.length)
  })

  it('goes to the browser inside the light’s own shader text', () => {
    expect(LIGHT_FRAG_PARS.includes(litRoom.text)).toBe(true)
  })
})
