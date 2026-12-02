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

  it('names what is broken and never acts on it', () => {
    const twoHeads = logOf('builder', entry('builder', 1, 'first'), `\n## BUILDER 2, ${TIME}\n\nSTOP\n`, entry('builder', 2, 'again'))
    const a = R.parseLog(twoHeads, 'builder')
    expect(a.entries.map((e) => [e.n, e.inOrder, e.body])).toEqual([[1, true, 'first'], [2, true, 'again']])
    expect(a.open).toBeNull()
    expect(a.faults).toEqual([{ line: 9, n: 2, why: 'BUILDER 2 at line 9 is broken: the head at line 13 follows before its end line.' }])
    expect(R.builderState(twoHeads).stop).toBeNull()

    const b = R.parseLog(logOf('builder', 'END OF ENTRY 4\n', `## BUILDER 1, ${TIME}\nbody\nEND OF ENTRY 2\n`), 'builder')
    expect(b.entries).toEqual([])
    expect(b.open).toEqual({ n: 1, line: 3 })
    expect(b.faults.map((f) => [f.line, f.n])).toEqual([[2, 4], [5, 2]])
    expect(b.faults[0].why).toBe('The end line at line 2 is broken: END OF ENTRY 4 has no head.')
    expect(b.faults[1].why).toBe('The end line at line 5 is broken: END OF ENTRY 2 stands under the head of entry 1.')

    const other = R.parseLog(logOf('builder', entry('pc', 1, 'STOP'), entry('builder', 1, 'mine')), 'builder')
    expect(numbers(other.entries)).toEqual([1])
    expect(other.entries[0].body).toBe('mine')
    expect(other.faults).toEqual([{ line: 3, n: 1, why: 'The head at line 3 is broken: a PC head does not belong in this log.' }])
    expect(R.builderState(logOf('builder', entry('pc', 1, 'STOP'))).stop).toBeNull()
  })

  it('keeps the count through numbers out of order: a gap, a number twice, a lower number', () => {
    const gap = R.parseLog(logOf('pc', entry('pc', 1, 'a'), entry('pc', 3, 'b'), entry('pc', 2, 'c')), 'pc')
    expect(gap.entries.map((e) => [e.n, e.inOrder, e.index])).toEqual([[1, true, 0], [3, false, 1], [2, true, 2]])
    expect(gap.faults).toEqual([{ line: 9, n: 3, why: 'PC 3 at line 9 is out of order: the number after 1 is 2.' }])

    const twice = logOf('builder', entry('builder', 1, 'a'), entry('builder', 1, 'GO render'), entry('builder', 2, 'c'))
    const lower = logOf('builder', entry('builder', 1, 'a'), entry('builder', 2, 'b'), entry('builder', 1, 'TOOL COMMIT ' + SHA))
    for (const text of [twice, lower]) {
      const state = R.builderState(text)
      expect(numbers(state.entries)).toEqual([1, 2])
      expect([state.last, state.go, state.commits.tool]).toEqual([2, {}, null])
      expect(state.faults).toHaveLength(1)
      expect(state.faults[0].why).toContain('is out of order')
      expect(R.nextNumber(text, 'builder')).toBe(3)
    }
  })
})

describe('the control lines', () => {
  it('reads every control line, each whole on a line of its own after trimming', () => {
    const body = ['Do this.', 'STOP', '  GO short-test  ', `TOOL COMMIT ${SHA}`, `RENDER PIN ${SHA}`, `SEND TOOLS ${SHA}`, 'THE JOB IS DONE'].join('\n')
    expect(R.controlsOf(body)).toEqual([
      { kind: 'stop' },
      { kind: 'go', step: 'short-test' },
      { kind: 'commit', role: 'tool', sha: SHA },
      { kind: 'commit', role: 'render', sha: SHA },
      { kind: 'commit', role: 'send', sha: SHA },
      { kind: 'done' },
    ])
    expect(R.controlsOf(body.replace(/\n/g, '\r\n'))).toEqual(R.controlsOf(body))
    const state = R.builderState(logOf('builder', entry('builder', 1, body)))
    expect(state.commits).toEqual({ tool: { sha: SHA, n: 1 }, render: { sha: SHA, n: 1 }, send: { sha: SHA, n: 1 } })
    expect([state.done, state.stop, state.go]).toEqual([1, { n: 1, index: 0 }, { 'short-test': { n: 1, index: 0 } }])
    expect(state.faults).toEqual([])
  })

  it('takes no line that is almost a control, and names it', () => {
    const almost = ['RENDER PIN abc', `RENDER PIN ${SHA.toUpperCase()}`, `TOOL COMMIT ${SHA}0`, `SEND TOOLS  ${SHA}`, 'STOP now', 'STOP.', 'GO', 'GO Render', 'GO 4k', 'GO render now', 'THE JOB IS DONE.']
    const plain = ['stop', 'Stop', 'STOPPED the render', 'GOOD morning', 'Please STOP', `the RENDER PIN ${SHA}`, 'GOING on']
    expect(R.controlsOf([...almost, ...plain].join('\n'))).toEqual([])
    const read = R.parseLog(logOf('builder', entry('builder', 1, [...almost, ...plain].join('\n'))), 'builder')
    expect(read.entries[0].controls).toEqual([])
    expect(read.faults.map((f) => f.line)).toEqual(almost.map((_, i) => 5 + i))
    expect(read.faults[0]).toEqual({ line: 5, n: 1, why: 'Line 5 of BUILDER 1 is no control: "RENDER PIN abc" begins like one and is not one whole.' })
    const state = R.builderState(logOf('builder', entry('builder', 1, almost.join('\n'))))
    expect([state.stop, state.go, state.done, state.commits]).toEqual([null, {}, null, { tool: null, render: null, send: null }])
  })

  it('names the newest of each control, and only from entries in order', () => {
    const other = 'f'.repeat(40)
    const text = logOf('builder', entry('builder', 1, `RENDER PIN ${SHA}\nGO render`), entry('builder', 2, `RENDER PIN ${other}`), entry('builder', 5, `RENDER PIN ${SHA}\nGO send\nTHE JOB IS DONE`), entry('builder', 3, 'GO render'))
    const state = R.builderState(text)
    expect(state.commits.render).toEqual({ sha: other, n: 2 })
    expect(state.go).toEqual({ render: { n: 3, index: 3 } })
    expect([state.done, state.last]).toEqual([null, 3])
    expect(R.answered(state, 'constructor', 0)).toBeNull()
    expect(R.stoppedFor(state, 'constructor')).toBeNull()
  })
})
