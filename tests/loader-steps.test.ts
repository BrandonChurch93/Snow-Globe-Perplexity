import { describe, expect, it } from 'vitest'
import { STEPS, stepText, type StepName } from '../src/loader/look'

/**
 * What the pre-loader's step says (Order 694, W2): the step that measures the device says what the visitor gets from it.
 */

const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const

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
