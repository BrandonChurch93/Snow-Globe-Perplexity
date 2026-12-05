import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { STEPS, stepText, UNNAMED, type StepName } from '../src/loader/look'

/**
 * What the pre-loader's step says and what it leaves unsaid (Order 694, W2 to W4): the step that measures the device
 * says what the visitor gets from it, no step names the storm, and a step neither begins nor ends with the dot.
 */

const root = path.resolve(__dirname, '..')
const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const
const KINDS = ['shaders', 'textures', 'draws'] as const
const DOT = '\u00b7'

describe('the step that measures the device (Order 694, W2)', () => {
  it('says what the visitor gets from it, in the longer of the two wordings the owner allows', () => {
    expect(STEPS.probe).toBe('Tuning the detail to your screen')
    expect(stepText('probe')).toBe('Tuning the detail to your screen')
    // It is the longest step the page can show, with any season a step is given: 32 letters. That it stands on one line
    // of a window 320 px wide in the step's own type is measured in the built page by tools/loaderfit.mjs, which names
    // the widest step and its width and counts the step's lines at every window.
    const shown = (Object.keys(STEPS) as StepName[]).flatMap((step) => SEASONS.map((season) => stepText(step, season)))
    const longest = Math.max(...shown.map((text) => text.length))
    expect(longest).toBe(32)
    expect(shown.filter((text) => text.length === longest)).toEqual(SEASONS.map(() => STEPS.probe))
  })
})

describe('a step and the storm (Order 694, W3)', () => {
  it('is not named: the three kinds of work on the storm give the step alone, without name and without dot', () => {
    for (const kind of KINDS) {
      const alone = STEPS[kind].replace(` ${DOT} %s`, '')
      expect(alone, kind).not.toContain(DOT)
      for (const word of [UNNAMED, 'storm', 'Storm', 'STORM', ' storm ']) {
        const text = stepText(kind, word)
        expect(text, `${kind} ${word}`).toBe(alone)
        expect(text, `${kind} ${word}`).not.toMatch(/storm/i)
        expect(text, `${kind} ${word}`).not.toContain(DOT)
      }
      // The step alone is what it says where it is told nothing.
      expect(stepText(kind), kind).toBe(alone)
    }
    expect([stepText('shaders', UNNAMED), stepText('textures', UNNAMED), stepText('draws', UNNAMED)]).toEqual(['Preparing the light', 'Adding detail', 'Warming up'])
  })

  it('leaves the four seasons their names', () => {
    for (const kind of KINDS) {
      for (const season of SEASONS) {
        const name = season.charAt(0).toUpperCase() + season.slice(1)
        expect(stepText(kind, season), `${kind} ${season}`).toBe(STEPS[kind].replace('%s', name))
        expect(stepText(kind, season), `${kind} ${season}`).toMatch(new RegExp(` ${DOT} ${name}$`))
      }
    }
    for (const season of SEASONS) expect(stepText('build', season)).toBe(`Building ${season.charAt(0).toUpperCase()}${season.slice(1)}`)
  })

  it('is the word the loader gives for what is no season, so that the storm reaches no step by another name', () => {
    // src/loader/index.ts names what a hand gives: a season by its name, and all else by one word. That word is the one
    // a step leaves out.
    const src = fs.readFileSync(path.join(root, 'src/loader/index.ts'), 'utf8')
    const given = [...src.matchAll(/seasons\.includes\(name\) \? name : '([^']+)'/g)].map((m) => m[1])
    expect(given).toEqual([UNNAMED])
    // And a step is shown only as stepText makes it: the loader writes no step's words of its own.
    expect(src).not.toMatch(/STEPS\s*[.[]/)
  })
})

describe('a step’s line (Order 694, W3 and W4)', () => {
  it('never begins with the dot and never ends in the dot or in a space, for any step and any name', () => {
    const names = ['', ' ', '   ', UNNAMED, 'Storm', ' storm', ...SEASONS, DOT, ` ${DOT} `, `${DOT}${DOT}`, `${DOT} winter`, `winter ${DOT}`, ' fall ', '\tspring\n', '\u00a0', 'high', '$&', "$'", '$`', '$1', '0']
    for (const step of Object.keys(STEPS) as StepName[]) {
      for (const name of names) {
        const text = stepText(step, name)
        const told = `${step} with ${JSON.stringify(name)} gives ${JSON.stringify(text)}`
        expect(text.length, told).toBeGreaterThan(0)
        expect(text, told).not.toMatch(/^[\s\u00b7]/)
        expect(text, told).not.toMatch(/[\s\u00b7]$/)
      }
    }
    // What a step is given stands in it as it was given, not as a pattern of the replacing.
    expect([stepText('build', '$&'), stepText('build', "$'"), stepText('build', '$`'), stepText('textures', '$1')]).toEqual(['Building $&', "Building $'", 'Building $`', `Adding detail ${DOT} $1`])
    // The table itself carries the dot only between a step's words and its name.
    for (const [step, text] of Object.entries(STEPS)) {
      expect(text, step).not.toMatch(/^[\s\u00b7]|[\s\u00b7]$/)
      if (text.includes(DOT)) expect(text, step).toMatch(/^[^\u00b7]+ \u00b7 %s$/)
    }
  })
})
