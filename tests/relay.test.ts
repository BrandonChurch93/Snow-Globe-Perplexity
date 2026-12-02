// The channel's tool, held to tools/relay/SPEC.md: the rules without files, then git against bare repositories in a
// temporary folder. No network, and no real waiting: the clock and the sleep of the waiting word are handed in.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import * as R from '../tools/lib/relay.mjs'

type Who = 'builder' | 'pc'
const TIME = '1:34 PM Mountain, December 2'
const SHA = '0123456789abcdef0123456789abcdef01234567'
const entry = (who: Who, n: number, body: string) => R.formatEntry({ who, n, time: TIME, body })
const logOf = (who: Who, ...parts: string[]) => `${R.HEADS[who]}\n${parts.join('')}`
const numbers = (list: { n: number }[]) => list.map((e) => e.n)

describe('the grammar of an entry', () => {
  it('reads whole entries with every name the page gives them', () => {
    const text = logOf('builder', entry('builder', 1, 'first\nsecond line'), entry('builder', 2, 'GO short-test'))
    const { entries, open, faults } = R.parseLog(text, 'builder')
    expect(open).toBeNull()
    expect(faults).toEqual([])
    expect(entries).toEqual([
      { who: 'builder', n: 1, time: TIME, head: `## BUILDER 1, ${TIME}`, body: 'first\nsecond line', line: 3, index: 0, inOrder: true, controls: [] },
      { who: 'builder', n: 2, time: TIME, head: `## BUILDER 2, ${TIME}`, body: 'GO short-test', line: 10, index: 1, inOrder: true, controls: [{ kind: 'go', step: 'short-test' }] },
    ])
    expect(R.parseLog(logOf('pc', entry('pc', 1, 'STOP')), 'pc').entries[0].controls).toEqual([])
  })

  it('does not act on a half written entry, and reads it whole at the next reading', () => {
    const half = logOf('builder', entry('builder', 1, 'first'), `\n## BUILDER 2, ${TIME}\n\nSTOP\nGO render\n`)
    const read = R.parseLog(half, 'builder')
    expect(numbers(read.entries)).toEqual([1])
    expect(read.open).toEqual({ n: 2, line: 9 })
    expect(read.faults).toEqual([])
    const state = R.builderState(half)
    expect([state.last, state.stop, state.go, state.open]).toEqual([1, null, {}, { n: 2, line: 9 }])
    expect(R.stoppedFor(state, 'render')).toBeNull()
    expect(R.nextNumber(half, 'builder')).toBe(2)

    const whole = R.builderState(`${half}\nEND OF ENTRY 2\n`)
    expect([whole.last, whole.open, whole.stop]).toEqual([2, null, { n: 2, index: 1 }])
    expect(R.stoppedFor(whole, 'render')).toEqual({ n: 2 })
  })
})
