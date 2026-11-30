import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as L from '../tools/lib/handoff.mjs'
import * as A from '../tools/lib/handoff-approve.mjs'
import * as S from '../tools/lib/handoff-shaders.mjs'
import { planPack, planProblems, stamp as makeStamp } from '../tools/lib/handoff-stamp.mjs'
import * as Pack from '../tools/lib/handoff-pack.mjs'
import { openPack } from '../tools/lib/openingpack.mjs'
import { engineHash, sha256 } from '../tools/lib/hashes.mjs'
import { openingPlan } from '../src/film/opening'
import { readManifest } from '../src/film/openingPack'
import { crc32, zipRead, zipWrite } from '../tools/lib/handoff-zip.mjs'
import * as WinFs from '../tools/lib/handoff-win-fs.mjs'
import * as Machine from '../tools/lib/handoff-machine.mjs'
import * as Work from '../tools/lib/handoff-work.mjs'
import { JOINS as MASTER_JOINS, approvedChunks, heartbeat as filmToolLine, heldRanges, readChunks } from '../tools/lib/master.mjs'
import { rel, readJson } from '../tools/lib/paths.mjs'
import * as Place from '../tools/lib/handoff-place.mjs'
import { openingPlaces, openingTruth, writeOpeningPlaces } from '../tools/lib/handoff-opening.mjs'
import { chooseGuideLine, guideCommands, planGuideLine } from '../.github/handoff-proof/guide-lines.mjs'
import { FAILS } from '../tools/lib/handoff-fails.mjs'
import { parseAst } from 'vite'

// The render handoff: the parts that need no browser. What is drawn is proven on real machines by
// .github/workflows/handoff-proof.yml; here are the rules those runs follow.

// The opening's numbers in this file, in one place (order 340). The frames are also read from the pack that is drawn,
// so a pack of another length makes the pin red; `node tools/handoff-opening.mjs --write` mends this line and the
// other places that carry these numbers. No other line of this file names them.
const OPENING_PIN = { frames: 738, refFrame: 250, commit: '91454816e427625f864aa8a8a8804e2ff584f90c', soundA: 'd70c956380a7d0f7d2b8f8a97a66c43361f6ebe3169f2a7aa451b4ba1890efa9' }
const FILM_B_FRAMES = 3600
const LOOP_FRAMES = 480
const FILM_A_FRAMES = FILM_B_FRAMES + OPENING_PIN.frames
const FRAMES = { 'film-b': FILM_B_FRAMES, loop: LOOP_FRAMES, opening: OPENING_PIN.frames, 'film-a': FILM_A_FRAMES }

type Stamp = Record<string, unknown> & { releasedForFinalRender: boolean; engineHash: string; stillToDraw?: string[] }
const HASH = '0123456789abcdef'
const SHA = (c: string) => c.repeat(64)
const stamp = (over: Partial<Stamp> = {}): Stamp => ({
  version: 1,
  releasedForFinalRender: true,
  engineHash: HASH,
  references: [{ what: 'film-b', frame: 120 }],
  sound: { 'film-a': SHA('a'), 'film-b': SHA('b') },
  opening: { files: { 'opening.bin': SHA('c'), 'manifest.json': SHA('d') } },
  frames: { ...FRAMES },
  ...over,
})
const goodRun = { engineHash: HASH, doctor: { pass: true, why: '' }, test: { pass: true, engineHash: HASH, machine: 'm1', small: false }, sound: [{ ok: true, why: '' }], freeGb: 500, needGb: 20, machine: 'm1' }
const NVIDIA = { name: 'NVIDIA GeForce RTX 5080' }
const RADEON = { name: 'AMD Radeon(TM) Graphics' }

describe('the names of the delivered files', () => {
  it('are the four names of the order, with the size in them', () => {
    expect(L.deliveryNames(3840, 2160)).toEqual({
      'film-a': 'Snow Globe Seasons - With Prompt - 3840x2160.mp4',
      'film-b': 'Snow Globe Seasons - Without Prompt - 3840x2160.mp4',
      loop: 'Snow Globe Seasons - Portfolio Looping Video - 3840x2160.mp4',
      still: 'Snow Globe Seasons - Portfolio Screenshot - 3840x2160.png',
    })
    expect(L.testFilmName(3840, 2160)).toBe('Snow Globe Seasons - Test - 3840x2160.mp4')
    expect(L.deliveryFolder()).toBe('Snow Globe Seasons')
  })
  it('gives a run of the tool tests another folder, so that it never passes for the film', () => {
    expect(L.deliveryFolder(true)).not.toBe(L.deliveryFolder(false))
  })
  it('knows no fifth file', () => {
    expect(() => L.deliveryName('poster', 3840, 2160)).toThrow()
  })
})

describe('the command line', () => {
  it('takes one word and nothing else', () => {
    for (const w of ['setup', 'doctor', 'test', 'render', 'check', 'deliver', 'clean']) expect(L.argProblem([w])).toBe('')
    expect(L.argProblem([])).not.toBe('')
    expect(L.argProblem(['render', '--force'])).toContain('one word')
    expect(L.argProblem(['render', '--procs', '4'])).toContain('one word')
    expect(L.argProblem(['shutdown'])).toContain('one word')
    expect(L.argProblem(['test', 'render'])).toContain('one word')
  })
  it('lets the background worker and the stamp through', () => {
    expect(L.argProblem(['render', '--worker'])).toBe('')
    expect(L.argProblem(['stamp', '--only', 'film-b:120'])).toBe('')
  })
  it('refuses a switch the stamp does not know, before anything is drawn', () => {
    for (const ok of [[], ['--proof'], ['--again'], ['--local'], ['--released', 'true'], ['--released', 'false'], ['--only', `film-b:120,film-b:720,loop:0,opening:${OPENING_PIN.refFrame}`, '--proof'], ['--only', 'loop:0', '--again', '--local']]) expect(L.argProblem(['stamp', ...ok])).toBe('')
    expect(L.argProblem(['stamp', '--help'])).toContain('knows no "--help"')
    expect(L.argProblem(['stamp', '--release', 'true'])).toContain('knows no "--release"')
    expect(L.argProblem(['stamp', 'released'])).toContain('knows no "released"')
    expect(L.argProblem(['stamp', '--released'])).toContain('true or false')
    expect(L.argProblem(['stamp', '--released', 'yes'])).toContain('true or false')
    expect(L.argProblem(['stamp', '--only'])).toContain('what:frame')
    expect(L.argProblem(['stamp', '--only', '--proof'])).toContain('what:frame')
    expect(L.argProblem(['stamp', '--only', 'film-b'])).toContain('what:frame')
    expect(L.argProblem(['stamp', '--proof', 'true'])).toContain('takes no value')
  })
  it('reads the test switches from one variable and refuses a word it does not know', () => {
    const t = L.testSwitches('software, small,tones,angle=d3d11,refs=film-b:120+loop:0,stretch=720-721/1,fast-watch')
    expect(t).toMatchObject({ software: true, small: true, tones: true, angle: 'd3d11', refs: 'film-b:120+loop:0', stretch: '720-721/1', fastWatch: true, linux: false, inline: false })
    expect(L.anyTestSwitch(t)).toBe(true)
    expect(L.anyTestSwitch(L.testSwitches(''))).toBe(false)
    expect(L.anyTestSwitch(L.testSwitches(undefined))).toBe(false)
    expect(() => L.testSwitches('released')).toThrow(/no switch/)
    expect(() => L.testSwitches('angle=d3d11 --no-sandbox')).toThrow(/no switch/)
    expect(() => L.testSwitches('small=yes')).toThrow(/no switch/)
  })
  it('ends every command with PASS, FAIL or RUNNING on one line', () => {
    expect(L.verdictLine('PASS', 'all\n  good')).toBe('PASS: all good')
    expect(L.verdictLine('FAIL', 'no')).toBe('FAIL: no')
    expect(() => L.verdictLine('MAYBE', 'x')).toThrow()
    expect(L.EXIT).toEqual({ PASS: 0, FAIL: 1, RUNNING: 3 })
  })
})

describe('what draws', () => {
  const soft = [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'ANGLE (Mesa, Vulkan 1.4.335 (llvmpipe (LLVM 21.1.8 256 bits) (0x00000000)), llvmpipe)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Unknown, lavapipe, Vulkan)',
    'Google SwiftShader',
    'D3D11 WARP adapter',
    'Mesa OffScreen',
    'Some Software Rasterizer',
  ]
  it('names software by every name it goes under', () => {
    for (const r of soft) expect(L.softwareName(r), r).not.toBe('')
  })
  it('takes no card for software', () => {
    for (const r of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x000013C0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)', 'ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Warpaint 3000']) expect(L.softwareName(r), r).toBe('')
  })
  it('refuses software by name, and lets it through only by the switch of the tests', () => {
    const v = L.drawVerdict({ renderer: soft[0], cards: [NVIDIA] })
    expect(v).toMatchObject({ ok: false, software: true })
    expect(v.why).toContain('swiftshader')
    expect(L.drawVerdict({ renderer: soft[0], cards: [NVIDIA], allowSoftware: true })).toMatchObject({ ok: true, software: true })
  })
  it('wants the NVIDIA card where a machine has one beside a built in card', () => {
    expect(L.wantedCard([RADEON, NVIDIA])).toEqual({ vendor: 'NVIDIA', name: NVIDIA.name, others: [] })
    expect(L.wantedCard([RADEON])).toEqual({ vendor: 'AMD', name: RADEON.name, others: [] })
    expect(L.wantedCard([{ name: 'Apple M4 Pro' }])?.vendor).toBe('Apple')
    expect(L.wantedCard([{ name: 'Microsoft Hyper-V Video' }])).toBeNull()
    expect(L.wantedCard([])).toBeNull()
  })
  it('fails a page that draws on the small card of a machine with a large one', () => {
    const v = L.drawVerdict({ renderer: 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x000013C0) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: [RADEON, NVIDIA] })
    expect(v.ok).toBe(false)
    expect(v.software).toBe(false)
    expect(v.why).toContain('NVIDIA GeForce RTX 5080')
  })
  it('passes the NVIDIA card, the Apple card, and a machine whose cards have no known maker', () => {
    expect(L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: [RADEON, NVIDIA] }).ok).toBe(true)
    expect(L.drawVerdict({ renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)', cards: [{ name: 'Apple M4 Pro' }] }).ok).toBe(true)
    expect(L.drawVerdict({ renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770, D3D11)', cards: [{ name: 'Intel(R) UHD Graphics 770' }] }).ok).toBe(true)
  })
  it('of two cards of one maker wants the one with more memory of its own', () => {
    const small = { name: 'NVIDIA GeForce GTX 1050', memoryBytes: 2 * 1024 ** 3 }
    const large = { name: 'NVIDIA GeForce RTX 5080', memoryBytes: 16 * 1024 ** 3 }
    expect(L.wantedCard([small, large])).toEqual({ vendor: 'NVIDIA', name: large.name, others: [small.name] })
    expect(L.wantedCard([large, small])).toEqual({ vendor: 'NVIDIA', name: large.name, others: [small.name] })
    // with no memory read, the first the system names
    expect(L.wantedCard([{ name: 'NVIDIA A' }, { name: 'NVIDIA B' }])?.name).toBe('NVIDIA A')
  })
  it('reads the words of a name that tell one model from another', () => {
    expect(L.modelWords('NVIDIA GeForce RTX 5080')).toEqual(['nvidia', 'geforce', 'rtx', '5080'])
    expect(L.modelWords('AMD Radeon(TM) Graphics')).toEqual(['amd', 'radeon'])
    expect(L.modelWords('')).toEqual([])
    const page = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)'
    expect(L.wordsMissing(page, 'NVIDIA GeForce RTX 5080')).toEqual([])
    expect(L.wordsMissing(page, 'NVIDIA GeForce RTX 5080 Laptop GPU')).toEqual(['laptop'])
    expect(L.wordsMissing(page, 'NVIDIA GeForce RTX 5090')).toEqual(['5090'])
    // a part of a word is not the word: 508 is not 5080
    expect(L.wordsMissing('NVIDIA GeForce RTX 5080', 'NVIDIA GeForce RTX 508')).toEqual(['508'])
  })
  it('holds the page to the model of the stronger card where a machine has two of one maker', () => {
    const small = { name: 'NVIDIA GeForce GTX 1050', memoryBytes: 2 * 1024 ** 3 }
    const large = { name: 'NVIDIA GeForce RTX 5080', memoryBytes: 16 * 1024 ** 3 }
    const onSmall = L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 (0x00001C81) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: [RADEON, small, large] })
    expect(onSmall.ok).toBe(false)
    expect(onSmall.why).toContain('more than one NVIDIA card')
    expect(onSmall.why).toContain('rtx 5080')
    const onLarge = L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: [RADEON, small, large] })
    expect(onLarge).toMatchObject({ ok: true, card: large.name })
    expect(onLarge.look).toBeUndefined()
  })
  it('passes the one card of its maker under another wording of its name, and says so as a thing to look at', () => {
    const v = L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: [RADEON, { name: 'NVIDIA GeForce RTX 5080 Founders Edition' }] })
    expect(v.ok).toBe(true)
    expect(v.look).toContain('founders edition')
    // two cards of the same model are one model: no rival, a look
    const twin = L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA RTX 5080, D3D11)', cards: [NVIDIA, NVIDIA] })
    expect(twin.ok).toBe(true)
    expect(twin.look).toContain('geforce')
  })
  it('fails a page with no WebGL', () => {
    expect(L.drawVerdict({ renderer: '', cards: [NVIDIA] }).ok).toBe(false)
    expect(L.drawVerdict({ renderer: 'no WebGL', cards: [] }).ok).toBe(false)
  })
  it('names the software renderer the Windows test machines draw with, as their doctor read it', () => {
    // MEASURED: handoff proof run 46090113975, windows-winget-lines
    expect(L.softwareName('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('basic render')
  })
})

describe("the card's load while frames are drawn", () => {
  it('asks nvidia-smi one line a reading and reads it', () => {
    expect(L.SMI_ARGS).toEqual(['--query-gpu=utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'])
    expect(L.parseSmi('97, 6143, 16303')).toEqual({ busy: 97, usedMb: 6143, totalMb: 16303 })
    expect(L.parseSmi(' 0 , 512 , 16303 \r')).toEqual({ busy: 0, usedMb: 512, totalMb: 16303 })
    expect(L.parseSmi('utilization.gpu [%], memory.used [MiB], memory.total [MiB]')).toBeNull()
    expect(L.parseSmi('[N/A], 512, 16303')).toBeNull()
    expect(L.parseSmi('')).toBeNull()
  })
  it('keeps the busiest reading and the most memory in use', () => {
    expect(L.smiSummary(['3, 900, 16303', 'noise', '98, 7000, 16303', '41, 7400, 16303'])).toEqual({ readings: 3, busiest: 98, mostMb: 7400, totalMb: 16303 })
    expect(L.smiSummary([])).toEqual({ readings: 0, busiest: 0, mostMb: 0, totalMb: 0 })
    expect(L.smiSummary(undefined)).toEqual({ readings: 0, busiest: 0, mostMb: 0, totalMb: 0 })
  })
  it('says nothing to look at for a busy card, and asks for a look at an idle one', () => {
    const busy = L.loadVerdict({ readings: 40, busiest: 98, mostMb: 7400, totalMb: 16303 }, { wantNvidia: true, found: true })
    expect(busy).toEqual({ text: 'busiest 98 %, most memory in use 7400 of 16303 MiB, 40 readings two seconds apart', look: '' })
    const idle = L.loadVerdict({ readings: 40, busiest: L.IDLE_PERCENT - 1, mostMb: 600, totalMb: 16303 }, { wantNvidia: true, found: true })
    expect(idle.look).toContain('stayed idle')
    expect(L.loadVerdict({ readings: 40, busiest: L.IDLE_PERCENT, mostMb: 600, totalMb: 16303 }, { wantNvidia: true, found: true }).look).toBe('')
  })
  it('asks for a look where an NVIDIA card is there and its load cannot be read, and for none where there is no such card', () => {
    const none = L.loadVerdict({ readings: 0, busiest: 0, mostMb: 0, totalMb: 0 }, { wantNvidia: false, found: false })
    expect(none.look).toBe('')
    expect(none.text).toContain('no NVIDIA card')
    const lost = L.loadVerdict({ readings: 0, busiest: 0, mostMb: 0, totalMb: 0 }, { wantNvidia: true, found: false })
    expect(lost.look).toContain('could not be read')
    const silent = L.loadVerdict({ readings: 0, busiest: 0, mostMb: 0, totalMb: 0 }, { wantNvidia: true, found: true })
    expect(silent.look).toContain('gave no reading')
  })
})

describe('the seam of the loop', () => {
  it('passes the loop as it was measured, and fails one that jumps at its seam', () => {
    // MEASURED on the whole loop at preview size: the four steps on each side, and the seam
    const steps = [0.3827, 0.4659, 0.4522, 0.4136, 1.08, 10.56, 6.6, 0.4637, 0.4466, 0.4297, 0.4136]
    expect(L.besideSeam(steps)).toBeCloseTo(0.4659, 4)
    expect(L.seamOk({ seam: 0.6562, beside: L.besideSeam(steps) })).toBe(true)
    expect(L.seamOk({ seam: 1.5, beside: L.besideSeam(steps) })).toBe(false)
    expect(L.seamOk({ seam: 10.5, beside: L.besideSeam(steps) })).toBe(false)
  })
  it('lets a still loop pass: under one level is no jump', () => {
    expect(L.seamOk({ seam: 0.9, beside: 0.01 })).toBe(true)
    expect(L.seamOk({ seam: 1.1, beside: 0.01 })).toBe(false)
  })
})

describe('what the page wrote', () => {
  // the wording of the shader compiler of Direct3D, as the doctor read it on Windows in handoff proof run 46090113975
  const warnA = 'warning: THREE.WebGLProgram: Program Info Log: (1185,1): warning X4000: use of potentially uninitialized variable (f_glassSeen_int)\n(1203,1): warning X4000: use of potentially uninitialized variable (f_glassSeen_int)'
  const warnB = 'warning: THREE.WebGLProgram: Program Info Log: (503,12-121): warning X3595: gradient instruction used in a loop with varying iteration; partial derivatives may have undefined value'
  const warnB2 = warnB.replace('(503,12-121)', '(500,12-121)')
  it('takes a warning of the shader compiler as a warning, each different one once with its count', () => {
    const m = L.pageMessages([warnA, warnB, warnB2, warnB])
    expect(m.errors).toEqual([])
    expect(m.warnings.map((w) => w.times)).toEqual([1, 3])
    expect(m.warnings[1].text).toBe(warnB)
  })
  it('takes a shader that does not compile, an error of the page and a script that throws as errors', () => {
    const errors = ['error: THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false', 'pageerror: x is not defined', 'error: THREE.WebGLShader: gl.getShaderInfoLog() fragment ERROR: 0:12']
    const m = L.pageMessages([warnA, ...errors, errors[0]])
    expect(m.errors).toEqual(errors)
    expect(m.warnings).toHaveLength(1)
  })
  it('takes a line it does not know as an error', () => {
    expect(L.pageMessages(['something else']).errors).toEqual(['something else'])
    expect(L.pageMessages().errors).toEqual([])
  })
})

describe('where the machine is, and its tools', () => {
  it('lets Windows and macOS through and refuses a Linux layer inside Windows', () => {
    expect(L.placeProblem({ platform: 'win32' })).toBe('')
    expect(L.placeProblem({ platform: 'darwin' })).toBe('')
    expect(L.placeProblem({ platform: 'linux', release: '5.15.153.1-microsoft-standard-WSL2' })).toContain('WSL')
    expect(L.placeProblem({ platform: 'linux', env: { WSL_DISTRO_NAME: 'Ubuntu' } })).toContain('WSL')
    expect(L.placeProblem({ platform: 'linux', procVersion: 'Linux version 5.10 (Microsoft@Microsoft.com)' })).toContain('WSL')
  })
  it('refuses the Linux layer even with the switch that lets the tool tests run on Linux', () => {
    expect(L.placeProblem({ platform: 'linux', env: { WSL_INTEROP: '/run/WSL/1_interop' }, allowLinux: true })).toContain('WSL')
    expect(L.placeProblem({ platform: 'linux', release: '6.1.0' })).not.toBe('')
    expect(L.placeProblem({ platform: 'linux', release: '6.1.0', allowLinux: true })).toBe('')
  })
  it('takes the Node versions the build takes', () => {
    for (const v of ['v20.19.0', 'v20.20.2', 'v22.12.0', 'v22.23.5', 'v24.1.0', 'v26.0.0']) expect(L.nodeOk(v), v).toBe(true)
    for (const v of ['v18.20.0', 'v20.18.3', 'v22.11.0', 'v21.7.0', '', 'node']) expect(L.nodeOk(v), v).toBe(false)
  })
  it('reads the version of an ffmpeg build, numbered or dated', () => {
    expect(L.ffmpegVersion('ffmpeg version 8.0.1-full_build-www.gyan.dev Copyright (c) 2000-2025 the FFmpeg developers')).toMatchObject({ numbers: [8, 0, 1], dated: false })
    expect(L.ffmpegVersion('ffmpeg version n7.1 Copyright')).toMatchObject({ numbers: [7, 1, 0], dated: false })
    expect(L.ffmpegVersion('ffmpeg version 2025-11-20-git-abcdef-full_build Copyright')?.dated).toBe(true)
    expect(L.ffmpegVersion('ffprobe version 6.1.1 Copyright')).toMatchObject({ numbers: [6, 1, 1] })
    expect(L.ffmpegVersion('command not found')).toBeNull()
    expect(L.atLeast([6, 1, 1], L.LEAST.ffmpeg)).toBe(false)
    expect(L.atLeast([7, 0, 0], L.LEAST.ffmpeg)).toBe(true)
    expect(L.atLeast(null, L.LEAST.git)).toBe(false)
  })
  it('gives the exact install line of each tool for Windows and for macOS', () => {
    expect(L.installLine('git', 'win32')).toMatch(/^winget install --id Git\.Git -e /)
    expect(L.installLine('node', 'win32')).toMatch(/^winget install --id OpenJS\.NodeJS\.LTS -e /)
    expect(L.installLine('ffmpeg', 'win32')).toMatch(/^winget install --id Gyan\.FFmpeg -e /)
    expect(L.installLine('chrome', 'win32')).toMatch(/^winget install --id Google\.Chrome -e /)
    for (const t of ['git', 'node', 'ffmpeg', 'chrome'] as const) expect(L.installLine(t, 'darwin')).toMatch(/^brew install /)
  })
  it('finds a tool in the first folder that holds it, and reads the path variable under any spelling', () => {
    const has = (p: fs.PathLike) => String(p) === path.join('b', 'ffmpeg.exe')
    expect(L.findIn(['a', 'b', 'c'], ['ffmpeg.exe', 'ffmpeg'], has)).toBe(path.join('b', 'ffmpeg.exe'))
    expect(L.findIn(['a'], ['ffmpeg'], has)).toBe('')
    expect(L.pathDirs({ Path: 'C:\\a;C:\\b b;' }, 'win32')).toEqual(['C:\\a', 'C:\\b b'])
    expect(L.pathDirs({ PATH: '/usr/bin:/opt/homebrew/bin' }, 'darwin')).toEqual(['/usr/bin', '/opt/homebrew/bin'])
  })
})

describe('the gate of the full render', () => {
  it('refuses while the stamp is not released, before anything else and in the words of the order', () => {
    const r = L.renderRefusals({ ...goodRun, stamp: stamp({ releasedForFinalRender: false }) })
    expect(r).toEqual(['the film is not released for its final render yet; step 1 only'])
    // nothing else can open it: not a passed doctor and test, and no missing field either
    expect(L.renderRefusals({ stamp: stamp({ releasedForFinalRender: false }), engineHash: 'ffffffffffffffff', doctor: null, test: null, sound: [], freeGb: 0, needGb: 0 })).toEqual([L.NOT_RELEASED])
  })
  it('takes only true for released', () => {
    for (const v of ['true', 1, 'yes', null]) {
      const r = L.renderRefusals({ ...goodRun, stamp: stamp({ releasedForFinalRender: v as unknown as boolean }) })
      expect(r.length).toBeGreaterThan(0)
    }
  })
  it('refuses a stamp that still lacks references, released or not', () => {
    const r = L.renderRefusals({ ...goodRun, stamp: stamp({ stillToDraw: ['film-b:675'] }) })
    expect(r).toHaveLength(1)
    expect(r[0]).toContain(L.NOT_RELEASED)
    expect(r[0]).toContain('film-b:675')
  })
  it('lets a released stamp through when everything holds', () => {
    expect(L.renderRefusals({ ...goodRun, stamp: stamp() })).toEqual([])
  })
  it('refuses on another engine hash, a failed doctor, a missing, failed or foreign test, a wrong mix and a full disk', () => {
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), engineHash: 'ffffffffffffffff' }).join(' ')).toContain('the stamp was made for')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), doctor: { pass: false, why: 'chrome is missing' } }).join(' ')).toContain('chrome is missing')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), test: null }).join(' ')).toContain('has not been run')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), test: { ...goodRun.test, pass: false } }).join(' ')).toContain('did not pass')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), test: { ...goodRun.test, engineHash: 'ffffffffffffffff' } }).join(' ')).toContain("the build changed since the test: run step 1's test again, give Brandon its report, stop")
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), test: { ...goodRun.test, machine: 'm2' } }).join(' ')).toContain('another machine')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), test: { ...goodRun.test, small: true } }).join(' ')).toContain("tool's own tests")
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), sound: [{ ok: false, why: 'the sound of film-a is not here' }] })).toEqual(['the sound of film-a is not here'])
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), freeGb: 10, needGb: 20 }).join(' ')).toContain('needs 20 GB')
  })
  it('refuses a stamp that is not whole and says what it lacks', () => {
    expect(L.stampProblems(null)).toEqual(['render/STAMP.json is not a stamp'])
    expect(L.stampProblems(stamp())).toEqual([])
    expect(L.stampProblems(stamp({ engineHash: 'short' })).join(' ')).toContain('engine hash')
    expect(L.stampProblems(stamp({ frames: { ...FRAMES, 'film-a': FILM_A_FRAMES - 1 } })).join(' ')).toContain('do not add up')
    expect(L.stampProblems(stamp({ releasedForFinalRender: 'false' as unknown as boolean })).join(' ')).toContain('released')
    expect(L.renderRefusals({ ...goodRun, stamp: stamp({ references: [] }) })[0]).toContain('Nothing was drawn')
  })
  it('lets the small run of the tool tests past the release and nothing else', () => {
    const closed = stamp({ releasedForFinalRender: false })
    expect(L.renderRefusals({ ...goodRun, stamp: closed, small: true, test: { ...goodRun.test, small: true } })).toEqual([])
    expect(L.renderRefusals({ ...goodRun, stamp: closed, small: true, test: null }).join(' ')).toContain('has not been run')
  })
  it('judges a mix by its sha256', () => {
    expect(L.soundVerdict('film-a', 'audio/final/film-a.wav', '', SHA('a'))).toMatchObject({ ok: false })
    expect(L.soundVerdict('film-a', 'audio/final/film-a.wav', '', SHA('a')).why).toContain('not in the public repo')
    expect(L.soundVerdict('film-a', 'audio/final/film-a.wav', SHA('b'), SHA('a')).ok).toBe(false)
    expect(L.soundVerdict('film-a', 'audio/final/film-a.wav', SHA('a'), SHA('a')).ok).toBe(true)
  })
})

describe('the tracked stamp of this branch', () => {
  const file = rel('render', 'STAMP.json')
  const s = readJson(file) as Stamp & { references: { what: string; frame: number; half: { file: string; sha256: string; width: number; height: number }; cuts: { file: string; sha256: string; w: number; h: number }[]; glass: unknown[] }[]; sound: Record<string, string>; opening: { files: Record<string, string>; folder: string; commit: string }; delivery: { names: Record<string, string>; folder: string; test: string }; frames: Record<string, number>; floors: Record<string, number>; samples: Record<string, [number, number][]> }
  it('is whole, and the render refuses it until it is released: only /root sets that, at the freeze', () => {
    expect(L.stampProblems(s)).toEqual([])
    expect(typeof s.releasedForFinalRender).toBe('boolean')
    const refusals = L.renderRefusals({ ...goodRun, engineHash: s.engineHash, test: { ...goodRun.test, engineHash: s.engineHash }, stamp: s })
    if (s.releasedForFinalRender) {
      // after the freeze: a released stamp holds every reference of the plan, and nothing in it stands in the render's way
      expect(s.stillToDraw ?? []).toEqual([])
      expect(refusals).toEqual([])
    } else {
      expect(refusals[0]).toContain(L.NOT_RELEASED)
    }
  })
  it('names the two final mixes by the sha256 of the order', () => {
    expect(s.sound['film-a']).toBe(OPENING_PIN.soundA)
    expect(s.sound['film-b']).toBe('3edd8ff579404fce8d62a041b2172306a6b26eb9a31d59e0b90d82315337bf23')
  })
  it('holds the opening pack by the sha256 of its two tracked files', () => {
    expect(s.opening.commit).toBe(OPENING_PIN.commit)
    for (const name of ['opening.bin', 'manifest.json']) expect(L.sha256File(rel(s.opening.folder, name)), name).toBe(s.opening.files[name])
    expect(s.opening.folder.startsWith('public')).toBe(false)
  })
  it('holds every reference file it names, lossless, and no file near the size GitHub refuses', () => {
    let total = 0
    for (const r of s.references) {
      expect(r.half.width).toBe(1920)
      expect(r.half.height).toBe(1080)
      for (const f of [r.half, ...r.cuts]) {
        const p = rel('render', 'refs', f.file)
        expect(L.sha256File(p), f.file).toBe(f.sha256)
        const size = fs.statSync(p).size
        expect(size).toBeLessThan(45e6)
        total += size
      }
      for (const c of r.cuts) expect([c.w, c.h]).toEqual([960, 540])
      if (r.what !== 'opening') expect(r.glass.length).toBeGreaterThan(0)
    }
    expect(total).toBeLessThanOrEqual(40e6)
    for (const d of ['render', 'render/refs', 'render/opening-pack']) for (const n of fs.readdirSync(rel(d))) expect(fs.statSync(rel(d, n)).size, n).toBeLessThan(45e6)
  })
  it('names the delivered files and the frame counts of the order', () => {
    expect(s.delivery.names).toEqual(L.deliveryNames(3840, 2160))
    expect(s.delivery.folder).toBe('Snow Globe Seasons')
    expect(s.frames).toEqual(FRAMES)
    expect(L.countsOf(s.samples['film-b'])).toHaveLength(3600)
    expect(L.countsOf(s.samples.loop)).toHaveLength(480)
  })
  it('agrees with its plan', () => {
    const plan = readJson(rel('render', 'PLAN.json'))
    expect(planProblems(plan, { width: 3840, height: 2160 })).toEqual([])
    expect(s.sound).toEqual(plan.sound)
    expect(s.floors).toEqual(plan.floors)
    const made = s.references.map((r) => `${r.what}:${r.frame}`)
    const wanted = (plan.frames as { what: string; frame: number }[]).map((f) => `${f.what}:${f.frame}`)
    expect([...made, ...(s.stillToDraw ?? [])].sort()).toEqual([...wanted].sort())
  })
})

describe('the plan of the stamp', () => {
  const plan = () => JSON.parse(fs.readFileSync(rel('render', 'PLAN.json'), 'utf8'))
  const format = { width: 3840, height: 2160 }
  it('refuses a box outside the picture, a frame named twice and a frame with no glass region', () => {
    const a = plan()
    a.frames[0].cuts[0].x = 3000
    expect(planProblems(a, format).join(' ')).toContain('does not lie inside')
    const b = plan()
    b.frames.push({ ...b.frames[0] })
    expect(planProblems(b, format).join(' ')).toContain('named twice')
    const c = plan()
    c.frames[0].glass = []
    expect(planProblems(c, format).join(' ')).toContain('no glass region')
    const d = plan()
    d.sound['film-a'] = 'x'
    expect(planProblems(d, format).join(' ')).toContain('sha256')
    expect(planProblems(null, format)).toHaveLength(1)
  })
})

describe('the plan of a render and of what a second run still has to do', () => {
  it('cuts chunks as the master tool does', () => {
    expect(L.chunkLines(0, 89, 30)).toEqual([{ first: 0, last: 29 }, { first: 30, last: 59 }, { first: 60, last: 89 }])
    expect(L.chunkLines(0, 479, 30)).toHaveLength(16)
    expect(L.chunkLines(0, 3599, 30)).toHaveLength(120)
    expect(L.chunkLines(0, OPENING_PIN.frames - 1, 30).at(-1)).toEqual({ first: Math.floor((OPENING_PIN.frames - 1) / 30) * 30, last: OPENING_PIN.frames - 1 })
    expect(L.chunkFile('film-b', { first: 30, last: 59 })).toBe('film-b-000030-000059')
  })
  it('makes batches of whole chunks', () => {
    const b = L.batchesOf(3600, 30, 6)
    expect(b).toHaveLength(20)
    expect(b[0]).toEqual({ first: 0, last: 179 })
    expect(b.at(-1)).toEqual({ first: 3420, last: 3599 })
    expect(L.batchesOf(480, 30, 6).at(-1)).toEqual({ first: 360, last: 479 })
  })
  it('draws nothing again that is finished, and carries on in the batch that was stopped', () => {
    const finished = new Set(['film-b:0', 'film-b:30', 'film-b:60', 'film-b:90', 'film-b:120', 'film-b:150', 'film-b:180'])
    const done = (what: string, c: { first: number }) => finished.has(`${what}:${c.first}`)
    const [b, loop] = L.resumePlan({ parts: [{ what: 'film-b', first: 0, last: 3599 }, { what: 'loop', first: 0, last: 479 }], chunkFrames: 30, batchChunks: 6, done })
    expect(b.finished).toBe(7)
    expect(b.framesDone).toBe(210)
    expect(b.batches).toHaveLength(19)
    expect(b.batches[0]).toEqual({ first: 180, last: 359 })
    expect(loop.finished).toBe(0)
    expect(loop.batches).toHaveLength(3)
    const all = L.resumePlan({ parts: [{ what: 'loop', first: 0, last: 479 }], chunkFrames: 30, batchChunks: 6, done: () => true })
    expect(all[0].batches).toEqual([])
    expect(all[0].framesDone).toBe(480)
  })
  it('cuts the stretch of the short test into the chunks one process and two processes draw', () => {
    const s = L.stretchPlan('', { first: 660, last: 779 }, 30)
    expect(s).toMatchObject({ first: 660, last: 779, size: 30 })
    expect(s.one).toEqual([{ first: 660, last: 689 }, { first: 690, last: 719 }])
    expect(s.two).toEqual([{ first: 720, last: 749 }, { first: 750, last: 779 }])
    const t = L.stretchPlan('720-721/1', { first: 660, last: 779 }, 30)
    expect(t.size).toBe(1)
    expect(t.one).toEqual([{ first: 720, last: 720 }])
    expect(t.two).toEqual([{ first: 721, last: 721 }])
    expect(() => L.stretchPlan('700-779', { first: 660, last: 779 }, 30)).toThrow(/whole chunks/)
  })
  it('keeps the sample count of every frame short and reads it back', () => {
    const counts = [24, 24, 96, 96, 96, 81, 24]
    const runs = L.runsOf(counts)
    expect(runs).toEqual([[24, 2], [96, 3], [81, 1], [24, 1]])
    expect(L.countsOf(runs)).toEqual(counts)
    expect(L.tally(counts)).toEqual({ 24: 3, 96: 3, 81: 1 })
    expect(L.tally(counts, 2, 4)).toEqual({ 96: 3 })
  })
})

describe('time, processes and disk', () => {
  it('fits the cost of a frame and of a sample', () => {
    const frames = [24, 24, 48, 96, 96].map((samples) => ({ samples, seconds: 0.5 + samples * 0.05 }))
    const c = L.fitCost(frames)!
    expect(c.each).toBeCloseTo(0.5, 6)
    expect(c.perSample).toBeCloseTo(0.05, 6)
    expect(c.counts).toBe(3)
    const one = L.fitCost([{ samples: 24, seconds: 2.4 }, { samples: 24, seconds: 2.4 }])!
    expect(one).toMatchObject({ each: 0, counts: 1 })
    expect(one.perSample).toBeCloseTo(0.1, 9)
    expect(L.fitCost([])).toBeNull()
    // a fit that would make a frame cost less than nothing puts everything on the samples
    const odd = L.fitCost([{ samples: 24, seconds: 1 }, { samples: 96, seconds: 9 }])!
    expect(odd.each).toBe(0)
    expect(odd.perSample).toBeGreaterThan(0)
  })
  it('uses two processes only when they pay and the memory holds them', () => {
    expect(L.procsRule({ one: 1, two: 1.6, memoryHolds: 15 }).procs).toBe(2)
    expect(L.procsRule({ one: 1, two: 1.3, memoryHolds: 2 }).procs).toBe(2)
    expect(L.procsRule({ one: 1, two: 1.29, memoryHolds: 15 }).procs).toBe(1)
    expect(L.procsRule({ one: 1, two: 1.9, memoryHolds: 1 }).procs).toBe(1)
    expect(L.procsRule({ one: 1, two: 0, memoryHolds: 15 }).procs).toBe(1)
    expect(L.procsRule({ one: 0, two: 2, memoryHolds: 15 }).procs).toBe(1)
    for (const r of [L.procsRule({ one: 1, two: 1.6, memoryHolds: 15 }), L.procsRule({ one: 1, two: 1.1, memoryHolds: 15 }), L.procsRule({ one: 1, two: 1.9, memoryHolds: 1 })]) expect(r.why.length).toBeGreaterThan(20)
  })
  it('projects the hours of film B and the loop from the samples of every frame', () => {
    const p = L.projection({ counts: { 24: 1000, 96: 2000 }, cost: { each: 1, perSample: 0.1 }, gain: 2, encodeSeconds: 600, startSeconds: 20, batches: 10, chunkSeconds: 3, chunks: 100 })
    expect(p.frames).toBe(3000)
    const draw = (1000 * (1 + 2.4) + 2000 * (1 + 9.6) + 300) / 2
    expect(p.drawSeconds).toBeCloseTo(draw, 6)
    expect(p.seconds).toBeCloseTo(draw + 600 + 200, 6)
    expect(L.TOO_LONG_HOURS).toBe(10)
  })
  it('plans the disk at its fullest', () => {
    const d = L.diskPlan({ chunkBytes: 27e6, frames: { 'film-b': FILM_B_FRAMES, loop: LOOP_FRAMES, opening: OPENING_PIN.frames }, chunkFrames: 30, pngBytes: 16e6, procs: 2, finalBytes: [500e6, 500e6, 400e6, 30e6], spare: 3 * 1024 ** 3 })
    expect(d.chunks).toBe(120 + 16 + Math.ceil(OPENING_PIN.frames / 30))
    expect(d.intermediates).toBe(d.chunks * 27e6)
    expect(d.inFlight).toBe(16e6 * 30 * 2)
    expect(d.copies).toBe(d.finals)
    expect(d.total).toBe(d.intermediates + d.inFlight + d.finals + d.encodeRoom + d.copies + d.spare)
    expect(L.gb(d.total)).toBeGreaterThan(9)
    expect(L.gb(d.total)).toBeLessThan(20)
  })
  it('says a length in seconds, minutes or hours', () => {
    expect(L.hoursText(42)).toBe('42 s')
    expect(L.hoursText(600)).toBe('10.0 min')
    expect(L.hoursText(4 * 3600)).toBe('4.0 h')
  })
  it('writes a heartbeat line with the frames done and left, the pace and the expected end', () => {
    const line = L.heartbeatLine({ done: 1200, total: FILM_B_FRAMES + LOOP_FRAMES + OPENING_PIN.frames, secondsAFrame: 2.5, leftSeconds: 9000, now: new Date(2026, 0, 1, 10, 0, 0).getTime(), phase: 'film-b frames 1200 to 1379' })
    expect(line).toBe(`heartbeat: film-b frames 1200 to 1379, 1200 of ${FILM_B_FRAMES + LOOP_FRAMES + OPENING_PIN.frames} frames done, ${FILM_B_FRAMES + LOOP_FRAMES + OPENING_PIN.frames - 1200} left, 2.50 s a frame, expected end about 12:30 (2.5 h from now)`)
    expect(L.heartbeatLine({ done: 0, total: 10, secondsAFrame: 0, leftSeconds: 0 })).toContain('no pace yet')
    expect(L.secondsLeft([24, 96, 24], (i: number) => i === 0, { each: 1, perSample: 0.1 }, 2)).toBeCloseTo((1 + 9.6 + 1 + 2.4) / 2, 9)
  })
})

describe('the measures of a picture', () => {
  const W = 64
  const Hh = 32
  const picture = (f: (x: number, y: number, c: number) => number) => {
    const b = Buffer.alloc(W * Hh * 3)
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) b[(y * W + x) * 3 + c] = Math.max(0, Math.min(255, Math.round(f(x, y, c))))
    return b
  }
  const scene = picture((x, y, c) => 128 + 100 * Math.sin(x / 9 + c) * Math.cos(y / 7))
  it('halves by the mean of each 2 x 2 block, rounded half up', () => {
    const b = Buffer.from([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 10, 20, 30, 10, 20, 30, 10, 20, 31, 11, 21, 31])
    // two pictures of 2 x 2 side by side would be 4 x 2; this is one of 4 x 2: blocks (0,1 | 10,10) and (2,3 | 10,11)
    const h = L.half(b, 4, 2)
    expect([h.width, h.height]).toEqual([2, 1])
    expect([...h.data]).toEqual([5, 10, 15, 7, 12, 17])
    expect(L.half(scene, W, Hh).data).toHaveLength((W / 2) * (Hh / 2) * 3)
  })
  it('cuts a box out of a picture', () => {
    const cut = L.crop(scene, W, { x: 10, y: 4, w: 16, h: 8 })
    expect(cut).toHaveLength(16 * 8 * 3)
    expect(cut[0]).toBe(scene[(4 * W + 10) * 3])
    expect(cut[cut.length - 1]).toBe(scene[(11 * W + 25) * 3 + 2])
  })
  it('measures PSNR, and says identical pictures are identical', () => {
    expect(L.psnr(scene, scene)).toEqual({ psnr: Infinity, maxDiff: 0 })
    const off = Buffer.from(scene)
    for (let i = 0; i < off.length; i++) off[i] = Math.min(255, off[i] + 2)
    const p = L.psnr(scene, off)
    expect(p.maxDiff).toBe(2)
    expect(p.psnr).toBeGreaterThan(41)
    expect(p.psnr).toBeLessThan(43)
    expect(() => L.psnr(scene, scene.subarray(3))).toThrow()
  })
  it('has a coarser measure that forgives a shift of one pixel and does not forgive another picture', () => {
    const shifted = picture((x, y, c) => 128 + 100 * Math.sin((x - 1) / 9 + c) * Math.cos(y / 7))
    const other = picture((x, y, c) => 128 + 100 * Math.sin(x / 4 + c) * Math.cos(y / 3))
    const fine = L.psnr(scene, shifted).psnr
    const coarse = L.coarsePsnr(scene, shifted, W, Hh)
    expect(coarse).toBeGreaterThan(fine + 0.5)
    expect(L.coarsePsnr(scene, other, W, Hh)).toBeLessThan(coarse - 8)
    expect(L.coarsePsnr(scene, scene, W, Hh)).toBe(Infinity)
    expect(L.blockMeans(scene, W, Hh)).toHaveLength((W / 8) * (Hh / 8) * 3)
  })
  it('catches a glass that came out white', () => {
    const box = { x: 16, y: 8, w: 32, h: 16 }
    const good = L.glassStats(scene, W, box)
    const white = Buffer.from(scene)
    for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) white.fill(255, (y * W + x) * 3, (y * W + x) * 3 + 3)
    const bad = L.glassStats(white, W, box)
    expect(bad.meanLuma).toBeCloseTo(1, 9)
    expect(bad.nearWhite).toBe(1)
    expect(good.meanLuma).toBeGreaterThan(0.2)
    expect(good.meanLuma).toBeLessThan(0.8)
    expect(good.nearWhite).toBeLessThan(0.1)
  })
  it('refuses a flat picture and a picture of the wrong size', () => {
    expect(L.pictureProblem(Buffer.alloc(W * Hh * 3, 7), W, Hh)).toContain('flat')
    expect(L.pictureProblem(Buffer.alloc(W * Hh * 3, 255), W, Hh)).toContain('flat')
    expect(L.pictureProblem(scene, W, Hh)).toBe('')
    expect(L.pictureProblem(scene.subarray(3), W, Hh)).toContain('bytes')
  })
  it('compares a frame with its reference: whole, cuts and glass, each against its floor', () => {
    const floors = { psnrWhole: 40, coarseWhole: 42, psnrCut: 38, coarseCut: 40, glassLuma: 0.02, glassWhite: 0.01 }
    const cutBox = { name: 'middle', x: 16, y: 8, w: 32, h: 16 }
    const glassBox = { name: 'glass', x: 16, y: 8, w: 32, h: 16 }
    const ref = { half: L.half(scene, W, Hh), cuts: [{ ...cutBox, data: L.crop(scene, W, cutBox) }], glass: [{ ...glassBox, ...L.glassStats(scene, W, glassBox) }] }
    const same = L.compareFrame({ here: scene, width: W, height: Hh, ref, floors })
    expect(same.pass).toBe(true)
    expect(same.rows.map((r) => r.check)).toEqual(['a picture', 'whole picture, half size', 'whole picture, blocks', 'whole picture, how far apart', 'cut middle, full size', 'cut middle, blocks', 'cut middle, how far apart', 'glass glass, mean luma', 'glass glass, near white'])
    // how far apart is noted and holds nothing: the floors hold the test
    expect(same.rows.filter((r) => r.pass === null).map((r) => r.check)).toEqual(['whole picture, how far apart', 'cut middle, how far apart'])
    expect(same.numbers.apart).toMatchObject({ largest: 0, mean: 0, over: 0, box: null })
    const white = Buffer.from(scene)
    for (let y = 8; y < 24; y++) for (let x = 16; x < 48; x++) white.fill(255, (y * W + x) * 3, (y * W + x) * 3 + 3)
    const bad = L.compareFrame({ here: white, width: W, height: Hh, ref, floors })
    expect(bad.pass).toBe(false)
    expect(bad.rows.filter((r) => r.pass === false).map((r) => r.check)).toContain('glass glass, near white')
    const flat = L.compareFrame({ here: Buffer.alloc(W * Hh * 3), width: W, height: Hh, ref, floors })
    expect(flat.pass).toBe(false)
    expect(flat.rows).toHaveLength(1)
  })
  it('says how far two pictures stand apart, and where', () => {
    const W = 64
    const Hh = 32
    const a = Buffer.alloc(W * Hh * 3, 100)
    const b = Buffer.from(a)
    // one pixel 40 levels off in one channel, and a block of 4 x 2 pixels 9 levels off, in the lower right
    b[(3 * W + 5) * 3 + 1] = 140
    for (let y = 28; y < 30; y++) for (let x = 56; x < 60; x++) b[(y * W + x) * 3] = 109
    // and one pixel exactly at the threshold, which does not count
    b[(10 * W + 10) * 3 + 2] = 100 + L.APART.levels
    const m = L.apart(a, b, W, Hh)
    expect(m.largest).toBe(40)
    expect(m.largestAt).toEqual({ x: 5, y: 3 })
    expect(m.over).toBe(9)
    expect(m.share).toBeCloseTo(9 / (W * Hh), 9)
    expect(m.mean).toBeCloseTo((40 + 8 * 9 + L.APART.levels) / (W * Hh * 3), 9)
    expect(m.box).toEqual({ x: 5, y: 3, w: 55, h: 27 })
    expect(m.cells[0]).toEqual({ column: 8, row: 4, pixels: 8 })
    expect(m.cells[1]).toEqual({ column: 1, row: 1, pixels: 1 })
    const text = L.apartText(m, { scale: 2 })
    expect(text).toContain('largest 40 of 255 at x 10 y 6')
    expect(text).toContain(`9 pixels (${((9 / (W * Hh)) * 100).toFixed(3)} %) over ${L.APART.levels}`)
    expect(text).toContain('x 10 to 119, y 6 to 59')
    expect(text).toContain('most in column 8 row 4: 8, column 1 row 1: 1')
    expect(L.apartText(L.apart(a, a, W, Hh))).toBe(`largest 0 of 255, mean 0.000, 0 pixels (0.000 %) over ${L.APART.levels}`)
    // a cut says its places in the pixels of the full picture
    expect(L.apartText(m, { x: 1000, y: 500 })).toContain('at x 1005 y 503')
    const pic = L.apartPicture(a, b, W, Hh)
    expect(pic[(3 * W + 5) * 3]).toBe(255)
    expect(pic[(28 * W + 56) * 3 + 2]).toBe(144)
    expect(pic[0]).toBe(0)
  })
  it('writes a table with ok, FAILS and noted', () => {
    const text = L.tableText([{ check: 'a', found: 'x', wanted: 'x', pass: true }, { check: 'b', found: 'y', wanted: 'z', pass: false }, { check: 'c', found: 'w', wanted: '', pass: null }])
    expect(text.split('\n')).toHaveLength(5)
    expect(text).toMatch(/a\s+x\s+x\s+ok/)
    expect(text).toMatch(/b\s+y\s+z\s+FAILS/)
    expect(text).toMatch(/c\s+w\s+noted/)
  })
})

describe('what the shader compiler wrote', () => {
  const fragment = ['#version 300 es', '#define SHADER_NAME GlobeGlass', '#define USE_FOG 1', 'precision highp float;', 'uniform float uTime;', 'float glassSeen(int k) {', '  float x;', '  if (k > 0) x = 1.0;', '  return x;', '}', 'void main() {}'].join('\n')
  const other = fragment.replace('#define USE_FOG 1', '#define USE_FOG 0')
  const vertex = '#define SHADER_NAME GlobeGlass\nvoid main() {}'
  const translated = Array.from({ length: 30 }, (_, k) => `// translated line ${k + 1}`).join('\n')
  const program = (log: string, frag = fragment) => ({ log, askedBy: 'the page', shaders: [{ stage: 'vertex', source: vertex, translated: '' }, { stage: 'fragment', source: frag, translated }] })
  it('reads a message of the Direct3D compiler: place, kind, code and text', () => {
    expect(S.parseMessage('(1185,1): warning X4000: use of potentially uninitialized variable (f_glassSeen_int)')).toEqual({ line: 1185, column: 1, columnEnd: null, kind: 'warning', code: 'X4000', text: 'use of potentially uninitialized variable (f_glassSeen_int)' })
    expect(S.parseMessage('(503,12-121): warning X3595: gradient instruction used in a loop with varying iteration; partial derivatives may have undefined value')).toMatchObject({ line: 503, column: 12, columnEnd: 121, code: 'X3595' })
    expect(S.parseMessage('C:\\fakepath(12,3-9): error X3004: undeclared identifier')).toMatchObject({ kind: 'error', code: '' })
    expect(S.parseMessage('(7,2): error X3004: undeclared identifier x')).toMatchObject({ kind: 'error', code: 'X3004', line: 7 })
    expect(S.parseMessage('   ')).toBeNull()
    expect(S.parseMessage('something else went wrong')).toMatchObject({ kind: 'warning', line: null })
  })
  it("finds a translated name in the shader's own source", () => {
    expect(S.ownNames('f_glassSeen_int')).toEqual(['glassSeen_int', 'glassSeen'])
    expect(S.ownNames('f_stageGone')).toEqual(['stageGone'])
    expect(S.ownNames('_uTime')).toEqual(['uTime'])
    expect(S.whereWritten(fragment, 'glassSeen')).toEqual({ line: 6, text: 'float glassSeen(int k) {' })
    expect(S.whereWritten(fragment, 'glassSeen_int')).toBeNull()
    expect(S.whereWritten(fragment, 'uTime')).toBeNull()
  })
  it('lists each different program once, with its log in full and the place of each message', () => {
    const log = '(12,1): warning X4000: use of potentially uninitialized variable (f_glassSeen_int)\n(20,1): warning X4000: use of potentially uninitialized variable (f_glassSeen_int)'
    const seen = { linked: 9, logs: [program(log), program(log.replace('(12,1)', '(14,1)').replace('(20,1)', '(22,1)'), other), program('(3,5-9): warning X3577: value cannot be NaN, isnan() may not be necessary.  /Gis may force isnan() to be performed')] }
    const entries = S.sortLogs(seen)
    // the same two shaders with another switch are one entry; another message is another
    expect(entries.map((e) => e.programs)).toEqual([2, 1])
    expect(entries[0]).toMatchObject({ fragment: 'GlobeGlass', vertex: 'GlobeGlass', others: ['(14,1) (22,1)'] })
    const text = S.shaderList(seen, ['the head'])
    expect(text.startsWith('the head\n')).toBe(true)
    expect(text).toContain('programs linked by the page: 9; programs whose log is not empty: 3; different ones (other shaders or other messages): 2; messages that are errors: 0')
    expect(text).toContain(`== 1. fragment shader "GlobeGlass" (${fragment.split('\n').length} lines), vertex shader "GlobeGlass" (2 lines): 2 programs with these messages (asked by the page) ==`)
    // every different message once at the top, with the function it is about and how many programs carry it
    expect(text).toContain('the different messages, each once (2), with the function each is about and how many programs carry it:')
    expect(text).toContain('   2 programs  warning X4000: use of potentially uninitialized variable (f_glassSeen_int)\n                 in glassSeen, not written under src: the library has it')
    expect(text).toContain('this browser marks no compiler input in its translation, so read the line as near, not as exact.')
    for (const l of log.split('\n')) expect(text).toContain(`  ${l}`)
    expect(text).toContain('the same messages in the other program (the same two shaders with other switches) stand at: (14,1) (22,1)')
    expect(text).toContain('"f_glassSeen_int" is glassSeen of the fragment shader\'s own source, line 6: float glassSeen(int k) {')
    expect(text).toContain('line 12 of the fragment shader as the compiler read it: // translated line 12')
    expect(text).toContain('- warning X3577 at (3,5-9): value cannot be NaN')
    expect(S.briefLogs(seen)[0]).toEqual({ fragment: 'GlobeGlass', vertex: 'GlobeGlass', programs: 2, messages: entries[0]!.messages })
  })
  it('counts an error as an error, says when a shader has no name, and says when nothing was written', () => {
    const seen = { linked: 1, logs: [{ log: '(7,2): error X3004: undeclared identifier x', askedBy: 'this tool', shaders: [{ stage: 'fragment', source: 'precision highp float;\nuniform sampler2D tDiffuse;\nvoid main() {}', translated: '' }] }] }
    const text = S.shaderList(seen)
    expect(text).toContain('messages that are errors: 1')
    expect(text).toContain('fragment shader "no name" (3 lines), vertex shader "none" (0 lines)')
    // the library writes the line with nothing behind it for a material without a name: the next line is no name
    expect(S.sortLogs({ linked: 1, logs: [{ log: 'x', askedBy: 'the page', shaders: [{ stage: 'fragment', source: '#define SHADER_NAME \n#define USE_FOG 1\nvoid main() {}', translated: '' }] }] })[0]!.fragment).toBe('no name')
    expect(text).toContain('the browser gave back no translated shader')
    expect(S.shaderList({ linked: 4, logs: [] })).toContain('no program wrote a message')
    expect(S.shaderList(null)).toContain('the watch did not run on this page')
  })
  // the translation as Chrome gives it back under Direct3D: once as it began, once as the compiler read it
  const hlsl = [
    '// INITIAL HLSL BEGIN',
    'float f_far(in float _tx)',
    '{',
    'return _tx;',
    '}',
    '// INITIAL HLSL END',
    '',
    '// COMPILER INPUT HLSL BEGIN',
    '',
    'struct PS_INPUT',
    '{',
    '    float4 dx_Position : SV_Position;',
    '};',
    'float4 gl_texture2D(uint samplerIndex, float2 t)',
    '{',
    '    return textures2D[samplerIndex].Sample(samplers2D[samplerIndex], float2(t.x, t.y));',
    '}',
    'float f_stageShade(in float _tx)',
    '{',
    'for (int _ti = 0; (_ti < 4); (_ti++))',
    '{',
    '(_tx += gl_texture2D(_usMap, float2(_tx, _tx)).x);',
    '}',
    'return _tx;',
    '}',
    'static float _tflat = {1.0};',
    'PS_OUTPUT main(PS_INPUT input){',
    'float _tv = f_stageShade(1.0);',
    'return generateOutput();',
    '}',
    '// COMPILER INPUT HLSL END',
  ].join('\n')
  it("counts the compiler's lines from the mark of its input, and finds the function a line lies in", () => {
    const got = S.compilerInput(hlsl)
    expect(got.marked).toBe(true)
    expect(got.lines[0]).toBe('struct PS_INPUT')
    expect(got.lines.at(-1)).toBe('}')
    expect(S.compilerInput('float a;\nfloat b;')).toEqual({ lines: ['float a;', 'float b;'], marked: false })
    expect(S.functionsOf(got.lines)).toEqual([
      { name: 'gl_texture2D', from: 5, to: 8 },
      { name: 'f_stageShade', from: 9, to: 16 },
      { name: 'main', from: 18, to: 21 },
    ])
    expect(S.enclosing(hlsl, 7)).toBe('gl_texture2D')
    expect(S.enclosing(hlsl, 13)).toBe('f_stageShade')
    expect(S.enclosing(hlsl, 17)).toBe('')
    expect(S.enclosing(hlsl, 2)).toBe('')
    expect(S.enclosing('', 3)).toBe('')
    expect(S.callersOf(hlsl, 'gl_texture2D')).toEqual(['f_stageShade'])
    expect(S.callersOf(hlsl, 'f_stageShade')).toEqual(['main'])
    expect(S.callersOf(hlsl, 'nothing')).toEqual([])
  })
  it('says where in the tree a function of a shader is written, and names the caller of a helper the browser wrote', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-src-'))
    try {
      const src = path.join(dir, 'src')
      fs.mkdirSync(path.join(src, 'core'), { recursive: true })
      fs.writeFileSync(path.join(src, 'core', 'light.ts'), ['export const light = /* glsl */ `', 'uniform sampler2D sMap;', '  float stageShade(float x) {', '    return x;', '  }', '`', 'function stageShade(x) {}'].join('\n'))
      fs.writeFileSync(path.join(src, 'core', 'light.test.ts'), 'float stageShade(float x) {')
      fs.writeFileSync(path.join(src, 'core', 'glass.ts'), 'const g = `\nvec3 glassSeen(vec3 o) {\n  return o;\n}`')
      expect(S.whereInTree(src, 'stageShade')).toEqual(['src/core/light.ts:3'])
      expect(S.whereInTree(src, 'nothing')).toEqual([])
      expect(S.whereInTree('', 'stageShade')).toEqual([])
      const own = ['#define SHADER_NAME Stage', 'uniform sampler2D sMap;', 'float stageShade(float x) {', '  return x;', '}', 'void main() {}'].join('\n')
      const seen = { linked: 1, logs: [{ log: '(7,12-80): warning X3595: gradient instruction used in a loop with varying iteration; partial derivatives may have undefined value', askedBy: 'the page', shaders: [{ stage: 'fragment', source: own, translated: hlsl }] }] }
      const text = S.shaderList(seen, [], { srcDir: src })
      expect([...S.filesOf(own, src).entries()]).toEqual([['src/core/light.ts', ['stageShade']]])
      // of two programs, the file only one of them holds comes first
      const two = [{ frag: { source: own } }, { frag: { source: `${own}\nvec3 glassSeen(vec3 o) {\n  return o;\n}` } }]
      expect(S.toldApart(two, src)).toEqual([['src/core/light.ts (stageShade)'], ['src/core/glass.ts (glassSeen)', 'src/core/light.ts (stageShade)']])
      expect(text).toContain('its fragment shader holds functions written in: src/core/light.ts (stageShade)')
      expect(text).toContain('counted from the mark COMPILER INPUT HLSL BEGIN of the translation')
      expect(text).toContain('   1 program   warning X3595: gradient instruction used in a loop with varying iteration; partial derivatives may have undefined value\n                 in gl_texture2D, a helper the browser wrote; called by stageShade, written at src/core/light.ts:3')
      expect(text).toContain('line 7 of the fragment shader as the compiler read it: return textures2D[samplerIndex].Sample(samplers2D[samplerIndex], float2(t.x, t.y));')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
  it('reads one answer of the maths probe', () => {
    const lines = ['pow(0, 0) 0.00', '0 / 0 nan', 'isnan(nan) 1.00']
    expect(S.mathsAnswer(lines, 'isnan(nan)')).toBe('1.00')
    expect(S.mathsAnswer(lines, '0 / 0')).toBe('nan')
    expect(S.mathsAnswer(lines, 'sqrt(-1)')).toBeNull()
    expect(S.mathsAnswer(undefined, 'isnan(nan)')).toBeNull()
  })
  it('draws the frames of every season and of the loop, so that every program is compiled', () => {
    const cfg = readJson(rel('config', 'showcase.json'))
    expect(Object.keys(S.WALK)).toEqual(['film-b', 'loop'])
    expect(Math.max(...S.WALK['film-b'])).toBe(3599)
    expect(Math.max(...S.WALK.loop)).toBeLessThan(480)
    expect(cfg.formats.preview.id).toBe('preview')
    expect(S.SHADER_WATCH).toContain('WEBGL_debug_shaders')
    // the watch is one expression that a page can run before its own scripts
    expect(() => new Function(S.SHADER_WATCH)).not.toThrow()
  })
})

describe('the work in the background', () => {
  const job = { id: 'render-1', cmd: 'render', state: 'running', pid: 100 }
  it('starts when nothing runs, follows what runs, and shows a result nobody has seen', () => {
    expect(L.jobStep({ job: null, cmd: 'render', alive: false, age: 0 })).toEqual({ do: 'start' })
    expect(L.jobStep({ job, cmd: 'render', alive: true, age: 5 })).toEqual({ do: 'follow' })
    expect(L.jobStep({ job: { ...job, state: 'done' }, cmd: 'render', alive: false, age: 5 })).toEqual({ do: 'show' })
    expect(L.jobStep({ job: { ...job, state: 'done', shown: true }, cmd: 'render', alive: false, age: 5 })).toEqual({ do: 'start' })
  })
  it('does not start a second long command beside a running one', () => {
    const s = L.jobStep({ job, cmd: 'check', alive: true, age: 5 })
    expect(s.do).toBe('busy')
    expect(s.why).toContain('node tools/handoff.mjs render')
  })
  it('carries on after a stop: a job whose process is gone, or that gave no sign for too long, is started again', () => {
    expect(L.jobStep({ job, cmd: 'render', alive: false, age: 30 })).toMatchObject({ do: 'start', stopped: true })
    expect(L.jobStep({ job, cmd: 'render', alive: true, age: L.STALE_SECONDS + 1 })).toMatchObject({ do: 'start', stopped: true })
    expect(L.jobStep({ job, cmd: 'check', alive: false, age: 30 })).toMatchObject({ do: 'start', stopped: false })
  })
})

describe('the handoff file and the tools it names', () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const blocks = [...md.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1])
  const lines = blocks.flatMap((b) => b.split('\n')).map((l) => l.trim()).filter(Boolean)
  const commands = lines.filter((l) => /^(node|git|winget|brew|cd) /.test(l))
  it('holds commands, and each is one of the few kinds the order allows', () => {
    expect(commands.length).toBeGreaterThan(10)
    for (const c of commands) expect(c, c).toMatch(/^(node tools\/handoff\.mjs (setup|doctor|test|render|check|deliver|upload|clean|status|approve render <his words>|approve upload <his words>)|winget install --id (Git\.Git|OpenJS\.NodeJS\.LTS|Gyan\.FFmpeg|Google\.Chrome|GitHub\.cli) -e --source winget --accept-package-agreements --accept-source-agreements|brew install (git|node|ffmpeg|gh)|brew install --cask google-chrome|git clone --filter=blob:none --single-branch --branch \S+ https:\/\/github\.com\/BrandonChurch93\/Snow-Globe-Perplexity\.git Snow-Globe-Perplexity|cd Snow-Globe-Perplexity|git pull --ff-only|node --version|git --version|brew --version)$/)
  })
  it('names the floors of the plan, and the plan says what they were measured on', () => {
    const plan = readJson(rel('render', 'PLAN.json')) as { floors: Record<string, number>; floorsFrom: string }
    const f = plan.floors
    const text = md.replace(/\s+/g, ' ')
    expect(text).toContain(`${f.psnrWhole} dB for the whole picture and ${f.coarseWhole} dB for it in blocks, ${f.psnrCut} dB for a cut and ${f.coarseCut} dB for it in blocks`)
    expect(text).toContain(`may lie ${f.glassLuma} from its reference in brightness`)
    expect(f.glassWhite).toBe(0.005)
    expect(text).toContain('may hold half a percentage point more of near white (of every 1,000 pixels of the region, 5 more than in the reference)')
    // the floors lie under every right picture measured and over the wrong one, as floorsFrom tells it
    const right = { psnrWhole: 40.51, coarseWhole: 43.17, psnrCut: 43.13, coarseCut: 47.96 }
    const wrong = { psnrWhole: 36.83, coarseWhole: 38.44, psnrCut: 38.42, coarseCut: 40.68 }
    // decision 274: each floor is the midpoint, rounded to a whole dB, between the wrong picture and the careful
    // case, a third renderer as far from one test renderer as the other is, on top of the measured distance
    const careful = { psnrWhole: 39.15, coarseWhole: 42.08, psnrCut: 41.84, coarseCut: 46.99 }
    const measured = { psnrWhole: [40.51, 44.86], coarseWhole: [43.17, 48.63], psnrCut: [43.13, 47.75], coarseCut: [47.96, 53.98] }
    const mse = (db: number) => 65025 / 10 ** (db / 10)
    const names = { psnrWhole: 'the whole picture', coarseWhole: 'the whole picture in blocks', psnrCut: 'a cut', coarseCut: 'a cut in blocks' }
    for (const k of Object.keys(right) as (keyof typeof right)[]) {
      expect(f[k], k).toBeLessThan(right[k])
      expect(f[k], k).toBeGreaterThan(wrong[k])
      expect(plan.floorsFrom).toContain(String(right[k]))
      expect(plan.floorsFrom).toContain(String(wrong[k]))
      const [toReference, betweenTheTwo] = measured[k]
      expect(10 * Math.log10(65025 / (mse(toReference) + mse(betweenTheTwo))), k).toBeCloseTo(careful[k], 1)
      expect(careful[k], k).toBeLessThan(right[k])
      const midpoint = (wrong[k] + careful[k]) / 2
      expect(f[k], k).toBe(Math.round(midpoint))
      expect(plan.floorsFrom).toContain(`(${wrong[k]} + ${careful[k]}) / 2 = ${midpoint.toFixed(2)}, so ${f[k]}`)
      expect(plan.floorsFrom).toContain(`${toReference} and ${betweenTheTwo} give ${careful[k]}`)
      expect(md).toContain(`| ${names[k]} | ${wrong[k]} | ${careful[k]} | ${midpoint.toFixed(2)} | ${f[k]} |`)
    }
    expect(text).toContain('Each of the four floors in dB is the midpoint, rounded to a whole dB, between a wrong picture and the careful case of a right one')
    // what differs from the cloud's pictures and is expected, and what is not, stands where the sheet is looked at
    const report = md.slice(md.indexOf('### 1.6 Report and STOP'), md.indexOf('## Step 2'))
    expect(report.length).toBeGreaterThan(500)
    const said = report.replace(/\s+/g, ' ')
    for (const expected of ["where the runs of water stand on spring's glass", 'the fine grain of the moss', 'the lumps on the table', 'the sparkles']) expect(said).toContain(expected)
    for (const not of ['stripes or blocks in that grain', 'an area that is flat or blank', 'a thing that is missing', 'a colour cast']) expect(said).toContain(not)
    expect(said).toContain('If Brandon says he sees one of the four, do not go on to step 2')
    expect(plan.floorsFrom).not.toMatch(/NOT SET/)
    expect(plan.floorsFrom).toMatch(/run \d{8,}/)
    // what was never measured stays said, in the plan and in the file
    const drawn = (readJson(rel('render', 'PLAN.json')) as { frames: { what: string }[] }).frames.filter((x) => x.what !== 'opening')
    expect(drawn.length).toBe(10)
    expect(text).toContain('so no NVIDIA card was measured')
    // no count of frames is written by hand in the file: the test prints them from the stamp, and the file says so
    expect(text).not.toMatch(/Of the ten single frames|The other seven were compared/)
    expect(text).toContain('begin `references kept:` and `what a pass of this test rests on:`')
    expect(text).toContain('Put no number of your own in their place')
    expect(text).toContain('film B frame 120, film B frame 720, and the first frame of the loop on macOS alone')
    expect(text).toContain('No real graphics card has drawn a reference of this film yet')
    expect(plan.floorsFrom).toContain('Not measured: any real graphics card, and the other seven frames of film B in the plan on any renderer but Linux')
  })
  it('gives the same winget lines the doctor prints', () => {
    for (const t of ['git', 'node', 'ffmpeg', 'chrome'] as const) expect(md).toContain(L.installLine(t, 'win32'))
  })
  it('never calls npm, npx, a shell or a switch of the tests', () => {
    for (const c of commands) {
      expect(c).not.toMatch(/\bnpm\b|\bnpx\b|\bbash\b|\bsudo\b|&&|\|/)
      expect(c).not.toMatch(/--(?!version|id|source|accept|filter|single|branch|cask|ff-only)[a-z]/)
    }
    expect(md).not.toContain(L.TEST_VARIABLE)
    expect(md).not.toMatch(/HANDOFF_/)
  })
  it('names every word of the tool, and no word the tool does not have', () => {
    const words = new Set(commands.map((c) => /^node tools\/handoff\.mjs (\S+)( (render|upload) <his words>)?$/.exec(c)?.[1]).filter(Boolean))
    expect([...words].sort()).toEqual([...L.COMMANDS].sort())
    // approve alone carries more than its word: which yes it is, and the place for Brandon's own words
    const approves = commands.filter((c) => c.startsWith('node tools/handoff.mjs approve'))
    expect(new Set(approves)).toEqual(new Set([A.approveLine('render'), A.approveLine('upload')]))
    expect(approves.length).toBe(4)
  })
  it('is written in plain signs: no em dash, no exclamation point, only signs of the keyboard', () => {
    for (const f of ['RENDER-ON-YOUR-PC.md', 'render/README.md', 'tools/handoff.mjs', 'tools/lib/handoff.mjs', 'tools/lib/handoff-work.mjs', 'tools/lib/handoff-machine.mjs', 'tools/lib/handoff-stamp.mjs', '.github/workflows/handoff-proof.yml']) {
      const text = fs.readFileSync(rel(f), 'utf8')
      expect(text.includes('\u2014') || text.includes('\u2013'), `${f} holds a dash that is no hyphen`).toBe(false)
      if (f.endsWith('.md')) expect(/!(?!\[)/.test(text), `${f} holds an exclamation point`).toBe(false)
    }
  })
  it('tells the agent the rules at the top and the two stops', () => {
    const head = md.slice(0, 4000)
    expect(head).toMatch(/do not edit/i)
    expect(head).toMatch(/do not commit/i)
    expect(md).toMatch(/STOP/)
    expect(md).toContain(L.NOT_RELEASED)
    expect(md).toContain('RUNNING')
  })
})

describe('the upload: where it sends and under which names', () => {
  it('reads owner and name of the repo from the origin of a clone, and nothing from any other address', () => {
    for (const url of ['https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git', 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity', 'https://someone@github.com/BrandonChurch93/Snow-Globe-Perplexity.git\n', 'git@github.com:BrandonChurch93/Snow-Globe-Perplexity.git', 'ssh://git@github.com/BrandonChurch93/Snow-Globe-Perplexity.git/']) {
      expect(L.repoOf(url), url).toEqual({ owner: 'BrandonChurch93', repo: 'Snow-Globe-Perplexity', slug: 'BrandonChurch93/Snow-Globe-Perplexity' })
    }
    for (const url of ['', null, 'https://gitlab.com/a/b.git', 'https://github.com/a', 'https://github.com/a/b/c', 'file:///tmp/repo', 'https://github.com/a/b?x=1']) expect(L.repoOf(url), String(url)).toBeNull()
  })
  it('sends a file under the name GitHub would give it, and keeps the true name as its label', () => {
    expect(L.assetName('Snow Globe Seasons - With Prompt - 3840x2160.mp4')).toBe('Snow.Globe.Seasons.-.With.Prompt.-.3840x2160.mp4')
    for (const kind of L.KINDS) expect(L.assetName(L.deliveryName(kind, 3840, 2160))).toMatch(/^[A-Za-z0-9._-]+$/)
    expect(L.assetName(L.recordsName())).toBe('Snow.Globe.Seasons.-.Render.Records.zip')
    expect(L.assetName(L.sumsName())).toBe('Snow.Globe.Seasons.-.Render.Sums.txt')
    expect(new Set([...L.KINDS.map((k) => L.assetName(L.deliveryName(k, 3840, 2160))), L.assetName(L.recordsName()), L.assetName(L.sumsName())]).size).toBe(L.KINDS.length + 2)
  })
  it('names the draft for the render: its day, its engine hash and the machine', () => {
    const n = L.releaseNames({ date: '2026-12-01T03:04:05.000Z', engineHash: HASH, machine: "Brandon's PC (5080)" })
    expect(n.tag).toBe(`render-20261201-${HASH}-Brandon-s-PC-5080`)
    expect(n.title).toBe(`Snow Globe Seasons render, 2026-12-01, engine ${HASH}, Brandon-s-PC-5080`)
    expect(n.tag).toMatch(/^[A-Za-z0-9-]+$/)
    const small = L.releaseNames({ date: '2026-12-01', engineHash: HASH, machine: 'm', small: true })
    expect(small.tag).toMatch(/-tool-test$/)
    expect(small.title).toContain('no film')
    expect(L.releaseNames({ date: '2026-12-01', engineHash: HASH, machine: '' }).tag).toBe(`render-20261201-${HASH}-machine`)
  })
  it('marks every draft of its own test, and never a render with that mark', () => {
    const t = L.testReleaseNames({ time: '2026-11-28T02:21:21.123Z', machine: 'space sandbox' })
    expect(t.tag).toBe('handoff-upload-test-20261128022121-space-sandbox')
    expect(t.tag.startsWith(L.UPLOAD_TEST_MARK)).toBe(true)
    expect(t.title).toContain('stand-in')
    expect(L.releaseNames({ date: '2026-12-01', engineHash: HASH, machine: L.UPLOAD_TEST_MARK }).tag.startsWith(L.UPLOAD_TEST_MARK)).toBe(false)
  })
  it('has stand-ins of a few bytes whose names carry the word test and are no name of a delivered file', () => {
    const real = L.KINDS.map((k) => L.deliveryName(k, 3840, 2160))
    const names = [...L.STAND_INS.map((x) => x.label), L.STAND_IN_RECORDS, L.STAND_IN_SUMS]
    expect(names.length).toBe(6)
    expect(new Set(names.map(L.assetName)).size).toBe(6)
    for (const n of names) {
      expect(n).toMatch(/Test/)
      expect(real).not.toContain(n)
      expect([L.recordsName(), L.sumsName()]).not.toContain(n)
    }
    for (const x of L.STAND_INS) expect(Buffer.byteLength(x.text)).toBeLessThan(200)
  })
  it('knows the kind of each file it sends', () => {
    expect(L.contentType('a.mp4')).toBe('video/mp4')
    expect(L.contentType('a.PNG')).toBe('image/png')
    expect(L.contentType('a.zip')).toBe('application/zip')
    expect(L.contentType('a.txt')).toMatch(/^text\/plain/)
    expect(L.contentType('a')).toBe('application/octet-stream')
  })
  it('lets no file of 2,000 MB or more through, and none whose size is not known', () => {
    expect(L.UPLOAD_LIMIT_BYTES).toBe(2_000_000_000)
    expect(L.tooLarge([{ bytes: 1 }, { bytes: 1_999_999_999 }])).toEqual([])
    expect(L.tooLarge([{ bytes: 2_000_000_000 }, { bytes: 5 }, { bytes: undefined }, { bytes: NaN }]).length).toBe(3)
  })
})

describe('the upload: carrying on after a dropped connection', () => {
  const w = (name: string, bytes: number, c = 'a') => ({ name, bytes, sha256: SHA(c), label: name.replace(/\./g, ' ') })
  const asset = (id: number, name: string, size: number, over: Record<string, unknown> = {}) => ({ id, name, size, state: 'uploaded', ...over })
  const wanted = [w('a.mp4', 100, 'a'), w('b.mp4', 200, 'b'), w('c.png', 300, 'c')]
  it('sends everything to an empty release', () => {
    const p = L.uploadPlan(wanted, [])
    expect(p.send.map((x) => x.name)).toEqual(['a.mp4', 'b.mp4', 'c.png'])
    expect(p.keep).toEqual([])
    expect(p.drop).toEqual([])
  })
  it('keeps what is whole, removes what is short and sends only what is missing or short', () => {
    const p = L.uploadPlan(wanted, [asset(1, 'a.mp4', 100, { digest: `sha256:${SHA('a')}` }), asset(2, 'b.mp4', 150)])
    expect(p.keep.map((x) => x.name)).toEqual(['a.mp4'])
    expect(p.keep[0].id).toBe(1)
    expect(p.drop).toEqual([{ id: 2, name: 'b.mp4', why: '150 bytes where 200 are wanted' }])
    expect(p.send.map((x) => x.name)).toEqual(['b.mp4', 'c.png'])
  })
  it('removes a file GitHub has not finished, whatever size it names', () => {
    const p = L.uploadPlan(wanted, [asset(7, 'a.mp4', 100, { state: 'starter' }), asset(8, 'b.mp4', 0, { state: 'open' })])
    expect(p.drop.map((d) => d.id)).toEqual([7, 8])
    expect(p.drop[0].why).toContain('starter')
    expect(p.send.length).toBe(3)
  })
  it('does not keep a file that is as long and not the same', () => {
    const p = L.uploadPlan(wanted, [asset(1, 'a.mp4', 100, { digest: `sha256:${SHA('f')}` })])
    expect(p.keep).toEqual([])
    expect(p.drop).toEqual([{ id: 1, name: 'a.mp4', why: 'as long as the file and not the file (its sum differs)' }])
    expect(p.send.map((x) => x.name)).toContain('a.mp4')
  })
  it('keeps a whole file whose sum GitHub does not name', () => {
    expect(L.uploadPlan(wanted, [asset(1, 'a.mp4', 100, { digest: null })]).keep.map((x) => x.name)).toEqual(['a.mp4'])
  })
  it('sends nothing a second time when all is there, and leaves what others put on the release', () => {
    const all = [asset(1, 'a.mp4', 100), asset(2, 'b.mp4', 200), asset(3, 'c.png', 300), asset(4, 'notes.txt', 9)]
    const p = L.uploadPlan(wanted, all)
    expect(p.send).toEqual([])
    expect(p.drop).toEqual([])
    expect(p.others).toEqual(['notes.txt'])
  })
  it('keeps one of two files of the same name and removes the other', () => {
    const p = L.uploadPlan(wanted, [asset(1, 'a.mp4', 40), asset(2, 'a.mp4', 100)])
    expect(p.keep.map((x) => x.id)).toEqual([2])
    expect(p.drop.map((x) => x.id)).toEqual([1])
  })
})

describe('the upload: the release read back', () => {
  const wanted = [
    { name: 'a.mp4', bytes: 100, sha256: SHA('a'), label: 'a film.mp4' },
    { name: 'b.zip', bytes: 50, sha256: SHA('b'), label: 'b records.zip' },
  ]
  const good = {
    draft: true,
    assets: [
      { name: 'a.mp4', size: 100, state: 'uploaded', label: 'a film.mp4', digest: `sha256:${SHA('a')}` },
      { name: 'b.zip', size: 50, state: 'uploaded', label: 'b records.zip', digest: `sha256:${SHA('b')}` },
    ],
  }
  const failing = (release: unknown) => L.readBackRows(wanted, release as never).filter((r: { pass: boolean | null }) => r.pass === false).map((r: { check: string }) => r.check)
  it('passes when names, bytes, sums and labels are those that were sent, on a draft', () => {
    expect(failing(good)).toEqual([])
    expect(L.readBackRows(wanted, good as never).length).toBe(4)
  })
  it('fails on a missing file, a short one, another sum, another label, an unfinished one', () => {
    expect(failing({ ...good, assets: good.assets.slice(1) })).toEqual(['on the release: a.mp4'])
    expect(failing({ ...good, assets: [{ ...good.assets[0], size: 99 }, good.assets[1]] })).toEqual(['on the release: a.mp4'])
    expect(failing({ ...good, assets: [good.assets[0], { ...good.assets[1], digest: `sha256:${SHA('0')}` }] })).toEqual(['on the release: b.zip'])
    expect(failing({ ...good, assets: [{ ...good.assets[0], label: '' }, good.assets[1]] })).toEqual(['on the release: a.mp4'])
    expect(failing({ ...good, assets: [{ ...good.assets[0], state: 'starter' }, good.assets[1]] })).toEqual(['on the release: a.mp4'])
  })
  it('fails when the release is no draft, and when it could not be read', () => {
    expect(failing({ ...good, draft: false })).toEqual(['on the release: a draft'])
    expect(failing(null).length).toBe(3)
  })
  it('names what else is on the release without failing on it', () => {
    const rows = L.readBackRows(wanted, { ...good, assets: [...good.assets, { name: 'other.txt', size: 1, state: 'uploaded' }] } as never)
    expect(rows.at(-1).found).toContain('other.txt')
    expect(rows.at(-1).pass).toBeNull()
  })
})

describe('the upload: the sums file and the answers of gh', () => {
  it('writes one line a file with its sum, bytes, frames, seconds and size in pixels', () => {
    const text = L.sumsText({
      title: 'T',
      tag: 'render-x',
      made: '2026-12-01T00:00:00.000Z',
      engineHash: HASH,
      commit: 'c'.repeat(40),
      machine: 'm1',
      files: [
        { sha256: SHA('a'), bytes: 123, frames: FILM_A_FRAMES, seconds: FILM_A_FRAMES / 60, pixels: '3840x2160', name: 'A.mp4', label: 'A film.mp4' },
        { sha256: SHA('b'), bytes: 9, frames: 1, seconds: null, pixels: '3840x2160', name: 'S.png', label: 'S shot.png' },
        { sha256: SHA('c'), bytes: 7, name: 'R.zip', label: 'R records.zip' },
      ],
    })
    const lines = text.split('\n')
    expect(text.endsWith('\n')).toBe(true)
    expect(lines).toContain(`engine\t${HASH}`)
    expect(lines).toContain(['sha256', 'bytes', 'frames', 'seconds', 'pixels', 'name on the release', 'name of the file'].join('\t'))
    expect(lines).toContain([SHA('a'), 123, FILM_A_FRAMES, (FILM_A_FRAMES / 60).toFixed(3), '3840x2160', 'A.mp4', 'A film.mp4'].join('\t'))
    expect(lines).toContain([SHA('b'), 9, 1, '-', '3840x2160', 'S.png', 'S shot.png'].join('\t'))
    expect(lines).toContain([SHA('c'), 7, '-', '-', '-', 'R.zip', 'R records.zip'].join('\t'))
  })
  it('reads what gh answers: no sign in, a repo it does not see, a name that is there already', () => {
    expect(L.ghSays({ code: 0, out: '{}', err: '' })).toEqual({ ok: true, kind: '' })
    expect(L.ghSays({ code: 4, out: '', err: 'To get started with GitHub CLI, please run:  gh auth login\n' }).kind).toBe('sign in')
    expect(L.ghSays({ code: 1, out: '{"message":"Bad credentials"}', err: 'gh: Bad credentials (HTTP 401)\n' }).kind).toBe('sign in')
    expect(L.ghSays({ code: 1, out: '{"message":"Not Found"}', err: 'gh: Not Found (HTTP 404)\n' }).kind).toBe('not found')
    expect(L.ghSays({ code: 1, out: '{"errors":[{"code":"already_exists"}]}', err: 'gh: Validation Failed (HTTP 422)\n' }).kind).toBe('there already')
    expect(L.ghSays({ code: 1, out: '{"message":"Resource not accessible by integration"}', err: 'gh: Resource not accessible by integration (HTTP 403)\n' }).kind).toBe('not allowed')
    const other = L.ghSays({ code: 1, out: '', err: 'error connecting to api.github.com\ncheck your internet connection\n' })
    expect(other.kind).toBe('other')
    expect(other.said).toBe('check your internet connection')
  })
  it('names the one line for each thing only Brandon or an install can mend', () => {
    expect(L.SIGN_IN_LINE).toBe('gh auth login')
    expect(L.notSignedIn()).toContain('gh auth login')
    expect(L.notPrivate('a/b')).toContain('a/b is not private')
    expect(L.mayNotWrite('a/b')).toContain('may not write to the repo a/b')
    expect(L.mayNotWrite('a/b')).toContain('gh auth login')
    expect(L.ghMissing('win32')).toContain('winget install --id GitHub.cli -e --source winget --accept-package-agreements --accept-source-agreements')
    expect(L.ghMissing('darwin')).toContain('brew install gh')
  })
  it('takes the upload as a word of the file, and the word of its own test without naming it', () => {
    expect(L.COMMANDS).toContain('upload')
    expect(L.COMMANDS).not.toContain(L.UPLOAD_TEST_WORD)
    expect(L.argProblem(['upload'])).toBe('')
    expect(L.argProblem([L.UPLOAD_TEST_WORD])).toBe('')
    for (const argv of [['upload', 'out/deliver/film.mp4'], [L.UPLOAD_TEST_WORD, 'C:\\film.mp4'], ['upload', '--public'], [L.UPLOAD_TEST_WORD, '--keep']]) {
      const said = L.argProblem(argv)
      expect(said, argv.join(' ')).toMatch(/one word and nothing else/)
      expect(said).not.toContain(`${L.UPLOAD_TEST_WORD},`)
    }
    expect(fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')).not.toContain(L.UPLOAD_TEST_WORD)
  })
})

describe('the records zip', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'handoff zip '))
  it('counts the check sum of a zip as every zip reader does', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
    expect(crc32(Buffer.alloc(0))).toBe(0)
  })
  it('writes files and texts and reads them back byte for byte', () => {
    const dir = tmp()
    const big = path.join(dir, 'a log with spaces.txt')
    fs.writeFileSync(big, 'line of a log\n'.repeat(5000))
    const bin = path.join(dir, 'bytes.json')
    fs.writeFileSync(bin, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) & 255)))
    const out = path.join(dir, 'records.zip')
    const made = zipWrite(out, [{ name: 'out/work/handoff/a log with spaces.txt', file: big }, { name: 'bytes.json', file: bin }, { name: 'note/über.txt', data: 'a text\n' }, { name: 'empty.txt', data: '' }])
    expect(made.entries).toBe(4)
    expect(made.bytes).toBe(fs.statSync(out).size)
    expect(made.bytes).toBeLessThan(20000)
    const back = zipRead(out)
    expect(back.map((e: { name: string }) => e.name)).toEqual(['out/work/handoff/a log with spaces.txt', 'bytes.json', 'note/über.txt', 'empty.txt'])
    expect(back[0].data.equals(fs.readFileSync(big))).toBe(true)
    expect(back[1].data.equals(fs.readFileSync(bin))).toBe(true)
    expect(back[2].data.toString('utf8')).toBe('a text\n')
    expect(back[3].data.length).toBe(0)
    expect(fs.readdirSync(dir).filter((n) => n.includes('.tmp'))).toEqual([])
    fs.rmSync(dir, { recursive: true, force: true })
  })
  it('writes a zip that the zip reader of this machine opens, when there is one', () => {
    const dir = tmp()
    const out = path.join(dir, 'records.zip')
    zipWrite(out, [{ name: 'render/STAMP.json', data: '{"a":1}\n' }, { name: 'out/report.txt', data: 'report\n'.repeat(300) }])
    const r = spawnSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("|".join(z.namelist()));print(len(z.read("out/report.txt")))', out], { encoding: 'utf8' })
    if (!r.error && r.status !== null && !/No module|not found/i.test(r.stderr ?? '')) {
      expect(r.status, r.stderr).toBe(0)
      expect(r.stdout.trim().split('\n')).toEqual(['render/STAMP.json|out/report.txt', '2100'])
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  it('refuses a zip that is cut short', () => {
    const dir = tmp()
    const out = path.join(dir, 'records.zip')
    zipWrite(out, [{ name: 'a.txt', data: 'abc\n'.repeat(100) }])
    const whole = fs.readFileSync(out)
    fs.writeFileSync(out, whole.subarray(0, whole.length - 30))
    expect(() => zipRead(out)).toThrow()
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('Windows: a file that another program holds', () => {
  const held = (code: string) => Object.assign(new Error(code), { code })
  it('tries a rename again while the file is held, and gives the answer when it is let go', () => {
    let calls = 0
    let clock = 0
    const naps: number[] = []
    const rename = WinFs.patient(
      (a: string, b: string) => {
        if (++calls < 4) throw held(WinFs.HELD[(calls - 1) % 3])
        return `${a}>${b}`
      },
      { nap: ((ms: number) => (naps.push(ms), (clock += ms))) as any, now: () => clock },
    )
    expect(rename('x', 'y')).toBe('x>y')
    expect(calls).toBe(4)
    expect(naps).toEqual([10, 20, 40])
  })
  it('gives up after its time and throws what the system said', () => {
    let clock = 0
    let calls = 0
    const rename = WinFs.patient(
      () => {
        calls++
        throw held('EPERM')
      },
      { waitMs: 1000, nap: ((ms: number) => (clock += ms)) as any, now: () => clock },
    )
    expect(() => rename('x', 'y')).toThrow('EPERM')
    expect(clock).toBeGreaterThanOrEqual(1000)
    expect(clock).toBeLessThan(1300)
    expect(calls).toBeGreaterThan(4)
  })
  it('throws every other error at once', () => {
    let calls = 0
    const rename = WinFs.patient(
      () => {
        calls++
        throw held('ENOENT')
      },
      { nap: () => expect.unreachable('it waited for a file that is not there'), now: () => 0 },
    )
    expect(() => rename('x', 'y')).toThrow('ENOENT')
    expect(calls).toBe(1)
  })
  it('gives the removal of a folder its tries and changes nothing a caller set', () => {
    expect(WinFs.rmOptions({ recursive: true, force: true })).toEqual({ maxRetries: 20, retryDelay: 250, recursive: true, force: true })
    expect(WinFs.rmOptions({ recursive: true, maxRetries: 2 })).toEqual({ maxRetries: 2, retryDelay: 250, recursive: true })
    expect(WinFs.rmOptions({ force: true })).toEqual({ force: true })
    expect(WinFs.rmOptions(undefined)).toBeUndefined()
  })
  it('changes nothing and sets nothing on a machine that is not Windows', () => {
    const env: Record<string, string> = {}
    expect(WinFs.install('linux', env)).toMatch(/^not Windows/)
    expect(WinFs.install('darwin', env)).toMatch(/^not Windows/)
    expect(env).toEqual({})
    if (process.platform !== 'win32') expect(process.env.NODE_OPTIONS ?? '').not.toContain('handoff-win-fs')
  })
})

describe('a file on the Desktop that a player holds open', () => {
  it('knows the errors of a held file and no other', () => {
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) expect(L.heldOpen(Object.assign(new Error(code), { code }))).toBe(true)
    expect(L.heldOpen(Object.assign(new Error('gone'), { code: 'ENOENT' }))).toBe(false)
    expect(L.heldOpen(new Error('no code'))).toBe(false)
    expect(L.heldOpen(null)).toBe(false)
  })
  it('names the second copy beside the first, with the same ending', () => {
    expect(L.besideName('Snow Globe Seasons - Test - 3840x2160.mp4')).toBe('Snow Globe Seasons - Test - 3840x2160 (new).mp4')
    expect(L.besideName('Snow Globe Seasons - Test - Contact Sheet.jpg')).toBe('Snow Globe Seasons - Test - Contact Sheet (new).jpg')
    expect(L.besideName('a.b.mp4')).toBe('a.b (new).mp4')
    expect(L.besideName('plain')).toBe('plain (new)')
  })
  it('says in one sentence who must do what', () => {
    const said = L.heldSentence('Snow Globe Seasons - With Prompt - 3840x2160.mp4')
    expect(said).toContain('another program holds it open')
    expect(said).toContain('Brandon closes that program, then the same line is run again')
    expect(said).not.toMatch(/[—!]/)
  })
})

describe('a browser that updated itself between the test and the render, as the tool makes it up for its own test', () => {
  it('does nothing without the switch', () => {
    expect(L.browserMovedPretend({ on: false, seen: null, testTime: '2026-11-28T02:00:00Z' })).toEqual({ pretend: false, mark: false })
    expect(L.testSwitches('small').browserMoved).toBe(false)
    expect(L.testSwitches('small,browser-moved').browserMoved).toBe(true)
    expect(() => L.testSwitches('browser-moved=1')).toThrow(/no switch/)
  })
  it('stops the first render that looks, and keeps the time of that look', () => {
    expect(L.browserMovedPretend({ on: true, seen: null, testTime: '2026-11-28T02:00:00Z' })).toEqual({ pretend: true, mark: true })
  })
  it('goes on stopping until a short test has been started after that look', () => {
    const seen = '2026-11-28T02:10:00.000Z'
    expect(L.browserMovedPretend({ on: true, seen, testTime: '2026-11-28T02:00:00.000Z' })).toEqual({ pretend: true, mark: false })
    expect(L.browserMovedPretend({ on: true, seen, testTime: seen })).toEqual({ pretend: true, mark: false })
    expect(L.browserMovedPretend({ on: true, seen, testTime: undefined })).toEqual({ pretend: true, mark: false })
    expect(L.browserMovedPretend({ on: true, seen, testTime: '2026-11-28T02:10:00.001Z' })).toEqual({ pretend: false, mark: false })
  })
  it('marks the made up version in plain words, so that no report reads as a real update', () => {
    expect(L.MADE_UP_UPDATE).toContain("the tool's own test made up")
  })
  it('is met with chunks on disk: a start that finds no finished frame draws first and is not stopped', () => {
    expect(L.browserMovedPretend({ on: true, seen: null, testTime: '2026-11-28T02:00:00Z', framesDone: 0 })).toEqual({ pretend: false, mark: false })
    expect(L.browserMovedPretend({ on: true, seen: null, testTime: '2026-11-28T02:00:00Z', framesDone: 12 })).toEqual({ pretend: true, mark: true })
  })
})

describe('the calibration picture: drawn once for a build on the machine and kept', () => {
  const want = { engineHash: 'e1', renderer: 'card', machine: 'pc · 16 x cpu · 65536 MB' }
  const rec = { sha256: 'a'.repeat(64), engineHash: 'e1', renderer: 'card', machine: want.machine, seconds: 4 }
  const chunk = (calibration: string | null, more = {}) => ({ what: 'film-b', frames: 30, engineHash: 'e1', renderer: 'card', machine: want.machine, calibration, ...more })
  it('takes a record by the rule the renderer itself has: this build, this renderer, this machine, a sha256', () => {
    expect(L.calibrationKept(rec, want)).toBe(true)
    expect(L.calibrationKept(null, want)).toBe(false)
    expect(L.calibrationKept({ ...rec, engineHash: 'e0' }, want)).toBe(false)
    expect(L.calibrationKept({ ...rec, renderer: 'swiftshader' }, want)).toBe(false)
    expect(L.calibrationKept({ ...rec, machine: 'another' }, want)).toBe(false)
    expect(L.calibrationKept({ ...rec, sha256: undefined }, want)).toBe(false)
  })
  it('keeps a record that is valid, whatever lies on disk: no test and no render replaces it', () => {
    expect(L.calibrationStep({ record: rec, chunks: [], want })).toEqual({ do: 'keep', sha256: rec.sha256 })
    expect(L.calibrationStep({ record: rec, chunks: [chunk('b'.repeat(64))], want })).toEqual({ do: 'keep', sha256: rec.sha256 })
  })
  it('writes a lost record again from the finished chunks of this machine and build, and draws nothing', () => {
    const b = 'b'.repeat(64)
    expect(L.calibrationStep({ record: null, chunks: [chunk(b), chunk(b, { what: 'loop', frames: 6 })], want })).toEqual({ do: 'restore', sha256: b, chunks: 2, frames: 36 })
    // a record of another build is no record of this one
    expect(L.calibrationStep({ record: { ...rec, engineHash: 'e0' }, chunks: [chunk(b)], want }).do).toBe('restore')
  })
  it('draws when there is no record and no chunk of this machine and build names a picture', () => {
    const b = 'b'.repeat(64)
    expect(L.calibrationStep({ record: null, chunks: [], want })).toEqual({ do: 'draw', sha256: null })
    for (const other of [{ engineHash: 'e0' }, { machine: 'another' }, { renderer: 'swiftshader' }, { what: 'opening' }, { calibration: null }]) expect(L.calibrationStep({ record: null, chunks: [chunk(b, other)], want }).do).toBe('draw')
  })
  it('takes the picture that the most frames name where finished chunks name two', () => {
    const b = 'b'.repeat(64)
    const c = 'c'.repeat(64)
    expect(L.calibrationOfChunks([chunk(c), chunk(b), chunk(b)], want).map((x) => [x.sha256[0], x.chunks, x.frames])).toEqual([['b', 2, 60], ['c', 1, 30]])
    expect(L.calibrationStep({ record: null, chunks: [chunk(c), chunk(b), chunk(b)], want }).sha256).toBe(b)
  })
  it('counts a finished chunk only when it names this build and the kept picture, so the join never finds two', () => {
    const kept = { what: 'film-b', engineHash: 'e1', calibration: rec.sha256 }
    expect(L.chunkCounts({ engineHash: 'e1', calibration: rec.sha256 }, kept)).toBe(true)
    expect(L.chunkCounts({ engineHash: 'e1', calibration: 'b'.repeat(64) }, kept)).toBe(false)
    expect(L.chunkCounts({ engineHash: 'e0', calibration: rec.sha256 }, kept)).toBe(false)
    expect(L.chunkCounts({ engineHash: 'e1' }, kept)).toBe(false)
    expect(L.chunkCounts(null, kept)).toBe(false)
    // before a picture is kept, no chunk of the engine counts
    expect(L.chunkCounts({ engineHash: 'e1', calibration: rec.sha256 }, { ...kept, calibration: null })).toBe(false)
    // the opening is no drawing of the engine and names no picture
    expect(L.chunkCounts({ engineHash: '' }, { ...kept, what: 'opening' })).toBe(true)
  })
  it('counts the pixels that differ between two drawings and the largest difference in any channel', () => {
    const a = Uint8Array.from([10, 20, 30, 40, 50, 60, 70, 80, 90])
    expect(L.pixelsApart(a, Uint8Array.from(a))).toEqual({ pixels: 0, most: 0, total: 3 })
    expect(L.pixelsApart(a, Uint8Array.from([10, 20, 30, 41, 50, 57, 70, 80, 90]))).toEqual({ pixels: 1, most: 3, total: 3 })
    expect(L.pixelsApart(a, Uint8Array.from([11, 20, 30, 40, 50, 60, 70, 80, 95]))).toEqual({ pixels: 2, most: 5, total: 3 })
    expect(L.pixelsApart(a, Uint8Array.from([1, 2, 3]))).toBe(null)
  })
  it('says it in one line of the report, with no dash and no shout, and as no pass and no fail', () => {
    const same = L.twiceLine({ pixels: 0, most: 0, total: 2073600 })
    const not = L.twiceLine({ pixels: 1234, most: 3, total: 2073600 })
    expect(same).toBe('the same twice: a second drawing differs from the kept one in 0 of 2,073,600 pixels, the largest difference in any channel is 0 levels')
    expect(not).toBe('not the same twice: a second drawing differs from the kept one in 1,234 of 2,073,600 pixels, the largest difference in any channel is 3 of 255 levels')
    expect(L.twiceLine({ same: false })).toMatch(/^not the same twice by the sha256 of the file/)
    expect(L.twiceLine({ same: true })).toMatch(/^the same twice by the sha256 of the file/)
    expect(L.twiceLine({ why: 'the second picture could not be drawn: no browser' })).toBe('not compared: the second picture could not be drawn: no browser')
    for (const t of [same, not, L.twiceLine({ same: false }), L.twiceLine(null)]) expect(t).not.toMatch(/[—!]/)
  })
  it('is proven with chunks on disk: both flows run the short test in the middle of the render, and the made up update comes after it', () => {
    for (const f of ['flow.sh', 'flow.ps1']) {
      const text = fs.readFileSync(rel('.github', 'handoff-proof', f), 'utf8')
      const first = text.indexOf('render-first-call')
      const mid = text.indexOf('test-in-mid-render')
      const on = text.indexOf('render-carries-on')
      expect(first, f).toBeGreaterThan(0)
      expect(mid, f).toBeGreaterThan(first)
      expect(on, f).toBeGreaterThan(mid)
      expect(text, f).toContain('PROBLEM: the test in the middle of the render replaced the kept calibration picture')
    }
    const sh = fs.readFileSync(rel('.github', 'handoff-proof', 'flow.sh'), 'utf8')
    expect(sh.indexOf("line render-stops-for-browser 1 'node tools/handoff.mjs render' 'the browser was updated'")).toBeGreaterThan(sh.indexOf('line test-in-mid-render'))
  })
})

describe('the browser versions a render drew with', () => {
  it('names one version plainly', () => {
    expect(L.browsersUsed([{ browser: '158.0.8127.37' }, { browser: '158.0.8127.37' }], '158.0.8127.37')).toEqual(['158.0.8127.37'])
    expect(L.browsersLine([{ browser: '158.0.8127.37' }], '158.0.8127.37')).toBe('Google Chrome 158.0.8127.37')
  })
  it('names both versions in the order of the starts when the browser was updated on the way', () => {
    const sessions = [{ browser: '158.0.8127.37' }, { browser: '158.0.8127.37' }, { browser: '158.0.8127.38' }]
    expect(L.browsersUsed(sessions, '158.0.8127.38')).toEqual(['158.0.8127.37', '158.0.8127.38'])
    const line = L.browsersLine(sessions, '158.0.8127.38')
    expect(line).toContain('158.0.8127.37, then 158.0.8127.38')
    expect(line).toContain('each version passed the short test before it drew a frame')
  })
  it('falls back to the newest short test for a render whose starts kept no version, and says so when nothing is known', () => {
    expect(L.browsersUsed([{}, { browser: null }], '158.0.8127.38')).toEqual(['158.0.8127.38'])
    expect(L.browsersLine(undefined, undefined)).toBe('Google Chrome, version not recorded')
  })
})

describe('a short test that failed: the one folder for the build thread', () => {
  it('has a switch of the tool\'s own tests that raises the floors out of reach, and nothing else', () => {
    const floors = { psnrWhole: 39, coarseWhole: 41, psnrCut: 40, coarseCut: 44, glassLuma: 0.01, glassWhite: 0.005 }
    expect(L.floorsOfTest(floors, false)).toBe(floors)
    expect(L.floorsOfTest(floors, true)).toEqual({ psnrWhole: 99, coarseWhole: 99, psnrCut: 99, coarseCut: 99, glassLuma: 0.01, glassWhite: 0.005 })
    expect(floors.psnrWhole).toBe(39)
    const t = L.testSwitches('software,floors-high')
    expect(t.floorsHigh).toBe(true)
    expect(L.testSwitches('software').floorsHigh).toBe(false)
    // the report of such a run says that it is no run of the film
    expect(L.anyTestSwitch(L.testSwitches('floors-high'))).toBe(true)
    expect(() => L.testSwitches('floors-high=40')).toThrow(/no switch/)
    expect(L.MADE_UP_FAILURE).toContain('made up')
  })
  it('names no switch of the tool\'s tests in the file an agent follows', () => {
    const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    for (const word of ['HANDOFF_TEST', 'floors-high', 'browser-moved', 'fast-watch']) expect(md).not.toContain(word)
    expect(md).toContain('Snow Globe Seasons - Test - Failed')
    expect(md).toContain(L.failedTestName())
  })
  type Picked = { from: string; as: string; bytes: number; picture: boolean }
  const since = Date.parse('2026-11-28T04:00:00Z')
  const have = [
    { path: 'test.json', ms: since + 9e5, bytes: 4000 },
    { path: 'doctor.json', ms: since - 6e5, bytes: 3000 },
    { path: 'report-doctor.txt', ms: since - 6e5, bytes: 2000 },
    { path: 'shader-messages-test.txt', ms: since + 6e4, bytes: 9000 },
    { path: 'test/contact-sheet.jpg', ms: since + 5e5, bytes: 800000 },
    { path: 'compared/film-b-000120-here-half.webp', ms: since + 4e5, bytes: 1800000 },
    { path: 'compared/film-b-000120-apart-half.png', ms: since + 4e5, bytes: 380000 },
    { path: 'compared/deeper/x.png', ms: since + 4e5, bytes: 1 },
    { path: 'render-state.json', ms: since + 4e5, bytes: 1 },
  ]
  it('takes the numbers, what the doctor found, the sheet and the pictures, flat and in order', () => {
    const picked = L.failedTestPick(have, since) as Picked[]
    expect(picked.map((f) => f.as)).toEqual(['contact-sheet.jpg', 'doctor.json', 'film-b-000120-apart-half.png', 'film-b-000120-here-half.webp', 'report-doctor.txt', 'shader-messages-test.txt', 'test.json'])
    expect(picked.filter((f) => f.picture).map((f) => f.as)).toEqual(['contact-sheet.jpg', 'film-b-000120-apart-half.png', 'film-b-000120-here-half.webp'])
    expect(picked.find((f) => f.as === 'contact-sheet.jpg')?.from).toBe('test/contact-sheet.jpg')
  })
  it('leaves out the pictures of an earlier test, which would pass for this one\'s', () => {
    const old = have.map((f) => (f.path.startsWith('compared/') || f.path.startsWith('test/') || f.path.startsWith('shader') ? { ...f, ms: since - 36e5 } : f))
    expect((L.failedTestPick(old, since) as Picked[]).map((f) => f.as)).toEqual(['doctor.json', 'report-doctor.txt', 'test.json'])
  })
  it('says in the report what to send, where it lies and where it is ruled on', () => {
    expect(L.toSendLines(null)).toEqual([])
    const lines = L.toSendLines({ folder: 'C:\\Users\\b\\Desktop\\Snow Globe Seasons - Test - Failed', files: 7, bytes: 2.9e6, pictures: 3 })
    // the test did draw frames, so it does not say that nothing is rendered: it says what was not started
    expect(lines[0]).toBe('TO SEND. The short test failed. No full render was started and no floor is changed on this machine.')
    expect(lines[1]).toBe('  folder   C:\\Users\\b\\Desktop\\Snow Globe Seasons - Test - Failed')
    expect(lines[2]).toBe('  holds    this report, the numbers (test.json), the sheet of pictures and what this machine drew (3 picture files): 8 files, 2.9 MB')
    expect(lines[3]).toBe('  Brandon brings that folder into the build thread. The floors are ruled on there.')
    expect(L.toSendLines({ folder: 'x', files: 2, bytes: 5000, pictures: 0 })[2]).toBe('  holds    this report, the numbers (test.json), no picture, since the test drew none: 3 files, 0.0 MB')
  })
  it('leaves a Desktop folder of unknown ownership and keeps the failed test inside the work folder', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'failed test '))
    try {
      const H = path.join(tmp, 'work')
      const desktop = path.join(tmp, 'the Desktop')
      fs.mkdirSync(path.join(H, 'compared'), { recursive: true })
      fs.mkdirSync(path.join(H, 'test'), { recursive: true })
      fs.mkdirSync(desktop)
      const time = new Date(Date.now() - 1000).toISOString()
      for (const [n, text] of [['test.json', '{}'], ['doctor.json', '{}'], ['compared/a-here-half.webp', 'aa'], ['test/contact-sheet.jpg', 'sheet'], ['heartbeat.json', '{}']]) fs.writeFileSync(path.join(H, n), text)
      const notes: string[] = []
      const ctx = { H, note: (t: string) => notes.push(t) }
      const folder = path.join(desktop, L.failedTestName())
      fs.mkdirSync(folder)
      fs.writeFileSync(path.join(folder, 'of an earlier test.png'), 'old')
      const kept = Work.keepFailedTest(ctx, { time, desktop })
      expect(kept).toEqual({ folder: path.join(H, 'test-failed'), files: 4, bytes: 11, pictures: 2 })
      expect(fs.readdirSync(folder)).toEqual(['of an earlier test.png'])
      fs.writeFileSync(path.join(folder, 'report-test.txt'), 'FAIL: made up')
      Work.dropFailedTest(ctx, { desktop })
      expect(fs.readdirSync(folder).sort()).toEqual(['of an earlier test.png', 'report-test.txt'])
      expect(fs.existsSync(path.join(H, 'test-failed'))).toBe(false)
      // no Desktop that can be written: the folder lies in the work folder
      const noDesk = path.join(tmp, 'a file, no folder')
      fs.writeFileSync(noDesk, '')
      const inside = Work.keepFailedTest(ctx, { time, desktop: noDesk })
      expect(inside?.folder).toBe(path.join(H, 'test-failed'))
      expect(fs.readdirSync(path.join(H, 'test-failed'))).toHaveLength(4)
      expect(notes.some((n) => n.includes('could not be written'))).toBe(true)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
  it('is named in the handoff file as the tool names it, with what the agent says to Brandon', () => {
    const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8').replace(/\s+/g, ' ')
    expect(L.failedTestName()).toBe('Snow Globe Seasons - Test - Failed')
    expect(md).toContain(`one folder on the Desktop, \`${L.failedTestName()}\``)
    // the folder is given to Brandon by the whole path the tool printed, never by a name he has to look for
    expect(md).toContain('printed its whole path in the line `THE FOLDER TO SEND`')
    expect(md).toContain('"The short test failed. No full render was started. Please bring this folder into the build thread: ...')
    expect(md).toContain('Change no floor and no file. Do not run the test again to see whether it passes.')
    expect(md).not.toContain('Render nothing.')
    expect(md).toContain('block `TO SEND`')
    expect(md).toContain('`out/work/handoff/test-failed`')
  })
})

describe('the proof workflow', () => {
  const yml = fs.readFileSync(rel('.github', 'workflows', 'handoff-proof.yml'), 'utf8')
  const code = yml.split('\n').filter((l) => !/^\s*#/.test(l))
  it('starts by hand, has no timer, and a push starts it on no branch but the handoff\'s own, in one line', () => {
    expect(code).toContain('  workflow_dispatch:')
    expect(code.join('\n')).not.toMatch(/schedule|cron|pull_request|workflow_run/)
    const push = code.filter((l) => /^\s+push\b/.test(l))
    // one line while the handoff is proven, none in what reaches main
    expect(push.length).toBeLessThanOrEqual(1)
    for (const l of push) expect(l).toBe('  push: { branches: [agent/p6-handoff] }')
    expect(code.join('\n')).not.toMatch(/branches:\s*\n/)
  })
  it('uses no secret, and gives leave to write to one job only', () => {
    expect(yml).not.toMatch(/secrets\./)
    const text = code.join('\n')
    expect(text).toMatch(/\npermissions:\n  contents: read\n/)
    expect(text.match(/contents: write/g)).toHaveLength(1)
    const job = text.slice(text.indexOf('\n  upload-test:'))
    expect(job).toMatch(/\n    permissions:\n      contents: write\n/)
    // the token of the run reaches two steps of that job through their environment, and nothing else
    const before = text.slice(0, text.indexOf('\n  upload-test:'))
    expect(before).not.toMatch(/GH_TOKEN|github\.token|GITHUB_TOKEN/)
    expect(job.match(/GH_TOKEN: \$\{\{ github\.token \}\}/g)).toHaveLength(2)
    expect(job.match(/github\.token|GITHUB_TOKEN/g)).toHaveLength(2)
    expect(text).toMatch(/persist-credentials: false/)
  })
  it('leaves the render line out on a test machine once the stamp is released, in both shells and in the verdict', () => {
    // the 3840 jobs prove the refusal of an unreleased stamp. With a released one the same line would start the real render.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff released '))
    const ask = () => spawnSync(process.execPath, [rel('.github', 'handoff-proof', 'released.mjs'), dir], { encoding: 'utf8' }).stdout.trim()
    try {
      expect(ask()).toBe('no')
      fs.mkdirSync(path.join(dir, 'render'))
      for (const [value, want] of [[true, 'yes'], [false, 'no'], ['true', 'no']] as const) {
        fs.writeFileSync(path.join(dir, 'render', 'STAMP.json'), JSON.stringify({ releasedForFinalRender: value }))
        expect(ask(), String(value)).toBe(want)
      }
      fs.writeFileSync(path.join(dir, 'render', 'STAMP.json'), 'no json')
      expect(ask()).toBe('no')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const line = "'node tools/handoff.mjs render' 'not released for its final render yet'"
    for (const f of ['flow.sh', 'flow.ps1']) {
      const text = fs.readFileSync(rel('.github', 'handoff-proof', f), 'utf8')
      const at = text.indexOf(line)
      expect(at, f).toBeGreaterThan(0)
      expect(text.indexOf(line, at + 1), `${f} runs the line at one place`).toBe(-1)
      const before = text.slice(0, at).split('\n').slice(-5).join('\n')
      expect(before, f).toContain('released.mjs')
      expect(before, f).toContain('is not run on a test machine')
    }
    const verdict = fs.readFileSync(rel('.github', 'handoff-proof', 'verdict.mjs'), 'utf8')
    expect(verdict).toContain("name === 'render-refuses-unreleased' && released")
  })
})

describe('the tool on the command line', () => {
  const tool = rel('tools', 'handoff.mjs')
  const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [tool, ...args], { cwd: rel(), encoding: 'utf8', env: { ...process.env, HANDOFF_TEST: '', ...env } })
  it('refuses a second word or a switch, with FAIL as its last line and exit code 1', () => {
    for (const args of [['render', '--force'], ['test', '--samples', '2'], [], ['help']]) {
      const r = run(args)
      expect(r.status).toBe(1)
      expect(r.stdout.trim().split('\n').at(-1)).toMatch(/^FAIL: this tool takes one word and nothing else/)
    }
  })
  it('refuses a test switch it does not know', () => {
    const r = run(['doctor'], { HANDOFF_TEST: 'released' })
    expect(r.status).toBe(1)
    expect(r.stdout.trim().split('\n').at(-1)).toMatch(/^FAIL: HANDOFF_TEST holds released/)
  })
  it('never starts npm, npx or a .cmd by a bare name, and never calls which, ldd, df, cp, rm or bash', () => {
    for (const f of ['tools/handoff.mjs', 'tools/lib/handoff.mjs', 'tools/lib/handoff-work.mjs', 'tools/lib/handoff-machine.mjs', 'tools/lib/handoff-stamp.mjs', 'tools/lib/handoff-upload.mjs', 'tools/lib/handoff-zip.mjs', 'tools/lib/handoff-win-fs.mjs']) {
      const text = fs.readFileSync(rel(f), 'utf8')
      const calls = [...text.matchAll(/\b(?:spawn|spawnSync|execFile|execFileSync|execSync|exec)\(\s*(['"`])([^'"`]+)\1/g)].map((m) => m[2])
      for (const c of calls) expect(['git', 'ffmpeg', 'ffprobe', 'sysctl', 'sw_vers', 'system_profiler', 'pmset', 'caffeinate', 'pkill', 'pgrep'], `${f} starts ${c}`).toContain(path.posix.basename(c))
      expect(text).not.toMatch(/shell:\s*true/)
    }
  })
})

describe('the root .gitattributes', () => {
  it('keeps git from changing a line ending on any machine', () => {
    expect(fs.readFileSync(rel('.gitattributes'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))).toEqual(['* -text'])
  })
  it('is honoured by git for the files the engine hash is made from', () => {
    const r = spawnSync('git', ['check-attr', 'text', '--', 'src/main.ts', 'config/showcase.json', 'package-lock.json'], { cwd: rel(), encoding: 'utf8' })
    if (r.status !== 0) return
    for (const l of r.stdout.trim().split('\n')) expect(l).toMatch(/: text: unset$/)
  })
})

describe('order 312: where the files are, what a pass rests on, and where the work stands', () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const text = md.replace(/\s+/g, ' ')
  const stamp = readJson(rel('render', 'STAMP.json')) as { references: { what: string; frame: number; pack?: unknown }[]; stillToDraw: string[]; releasedForFinalRender: boolean; sound: Record<string, string> }
  const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
  const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')

  it('prints the whole path of every file the reader is to open or to send, label and path on one line', () => {
    const lines = L.whereLines([{ label: 'THE REPORT', path: 'C:\\clone\\out\\work\\handoff\\report-test.txt' }, { label: 'THE SHEET OF PICTURES', path: 'C:\\Users\\b\\Desktop\\sheet (new).jpg' }, { label: 'NOT THERE', path: '' }, null])
    expect(lines).toEqual(['THE REPORT              C:\\clone\\out\\work\\handoff\\report-test.txt', 'THE SHEET OF PICTURES   C:\\Users\\b\\Desktop\\sheet (new).jpg'])
    expect(L.whereLines()).toEqual([])
    // the tool prints them above its last line and writes them into the report, and the test names film and sheet
    expect(tool).toContain("label: 'THE REPORT'")
    expect(tool).toContain("label: 'THE FOLDER TO SEND'")
    expect(tool).toContain("label: 'THE DELIVERED FILES'")
    expect(work).toContain("label: 'THE TEST FILM'")
    expect(work).toContain("label: 'THE SHEET OF PICTURES'")
    for (const label of ['THE REPORT', 'THE TEST FILM', 'THE SHEET OF PICTURES', 'THE FOLDER TO SEND']) expect(md).toContain(`\`${label}\``)
    expect(text).toContain('give him the path as it was printed. Never give a name or a folder you assume')
  })
  it('fails the test when the sheet of pictures could not be put on the Desktop, and says which', () => {
    expect(work).toMatch(/row\('sheet of pictures: on the Desktop'/)
    expect(text).toContain('If the test could not put the test film or the sheet of pictures where it names them, it ends in `FAIL:` and says which one')
  })
  it('counts the references from the stamp: kept, still to be drawn, and what a pass rests on', () => {
    const [first, second] = L.referencesLines(stamp)
    const kept = stamp.references.length
    const still = stamp.stillToDraw.length
    expect(first.startsWith(`references kept: ${kept} of ${kept + still} (`)).toBe(true)
    for (const r of stamp.references) expect(first).toContain(L.frameWords(r.what, r.frame))
    expect(first).toContain(`still to be drawn: ${still}`)
    for (const k of stamp.stillToDraw) expect(first).toContain(L.frameWords(...(k.split(':') as [string, string])))
    expect(second.startsWith('what a pass of this test rests on: ')).toBe(true)
    if (still) expect(second).toContain(`The other ${still} `)
    // a stamp that lacks nothing says so, and one reference is one reference
    const whole = L.referencesLines({ references: stamp.references, stillToDraw: [] })
    expect(whole[0]).toContain('still to be drawn: 0')
    expect(whole[1]).toBe(`what a pass of this test rests on: all ${kept} references and the stretch of film B`)
    expect(L.referencesLines({ references: [{ what: 'loop', frame: 0 }], stillToDraw: ['film-b:5'] })).toEqual([
      'references kept: 1 of 2 (the loop frame 0); still to be drawn: 1 (film B frame 5)',
      'what a pass of this test rests on: the 1 kept reference and the stretch of film B. The other 1 frame was compared nowhere yet, and the full render is refused until the remote team has drawn it',
    ])
    expect(L.referencesLines(null)[0]).toBe('references kept: 0 of 0 (none); still to be drawn: 0')
    // the test prints both lines, and the file sends the reader to them
    expect(work).toContain('L.referencesLines(stamp)')
    expect(text).toContain('begin `references kept:` and `what a pass of this test rests on:`')
  })
  it('holds the words of the file against the stamp: no count of references in its prose, and the frames it names are kept ones', () => {
    expect(text).not.toMatch(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven) (of the )?(references|reference pictures|single frames)\b/i)
    const kept = stamp.references.map((r) => `${r.what}:${r.frame}`)
    // the frames the file says were measured on the test machines
    for (const k of ['film-b:120', 'film-b:720', 'loop:0']) expect(kept).toContain(k)
    expect(text).toContain('film B frame 120, film B frame 720, and the first frame of the loop on macOS alone')
    // while the stamp is not released or lacks references, the file says which answer of the test to expect
    expect(text).toContain('Before the remote team has released the film this is the answer to expect')
    expect(stamp.releasedForFinalRender).toBe(false)
  })
  it('names the run, the commit and the engine the test machines last ran, and ties what that proves to the hash setup prints', () => {
    const m = /What was run where\. The Windows and macOS test machines last ran the commands of this file in run (\d{8,}) of the workflow `handoff-proof`, at commit ([0-9a-f]{8}) of the repo, whose engine hash is ([0-9a-f]{16})\./.exec(text)
    expect(m, 'the bullet What was run where').not.toBeNull()
    expect(text).toContain('If it prints that same hash, this very build ran there. If it prints another, this clone holds a newer build, which was drawn and compared on Linux only and ran on no Windows and no macOS test machine')
  })
  it('opens the report of a test with three plain lines: passed or failed, what it means, what Brandon does next', () => {
    const where = [{ label: 'THE TEST FILM', path: 'D:\\Desk\\film.mp4' }, { label: 'THE SHEET OF PICTURES', path: 'D:\\Desk\\sheet.jpg' }]
    const pass = L.inShortLines({ pass: true, renderer: 'a card', where })
    expect(pass).toHaveLength(3)
    expect(pass[0]).toBe('IN SHORT   The short test PASSED on a card. No full render was started.')
    expect(pass[1].startsWith('IT MEANS   ')).toBe(true)
    expect(pass[2]).toContain('D:\\Desk\\film.mp4')
    expect(pass[2]).toContain('D:\\Desk\\sheet.jpg')
    expect(pass[2]).toContain('only when you say so in your own words')
    const notReady = L.inShortLines({ pass: true, renderer: 'a card', notReady: ['the film is not released for its final render yet'], where })
    expect(notReady[1]).toContain('The full render cannot start yet: the film is not released for its final render yet.')
    const fail = L.inShortLines({ pass: false, firstFail: 'film B frame 720, whole picture is 37 dB, wanted 38 dB', toSend: 'D:\\Desk\\Snow Globe Seasons - Test - Failed' })
    expect(fail[0]).toBe('IN SHORT   The short test FAILED: film B frame 720, whole picture is 37 dB, wanted 38 dB. No full render was started.')
    expect(fail[2]).toBe('NEXT       Bring this folder into the build thread: D:\\Desk\\Snow Globe Seasons - Test - Failed')
    expect(L.inShortLines({ pass: false })[2]).toBe('NEXT       Bring this report into the build thread.')
    for (const l of [...pass, ...notReady, ...fail]) expect(l).not.toMatch(/nothing (is|was) rendered/i)
    expect(tool).toContain('L.inShortLines(')
    expect(text).toContain('Its first three lines say in plain words whether the test passed, what that means and what he does next')
  })
  it('says after a test whose picture passed why the render is not ready: no plain pass while a mix is missing or the film is not released', () => {
    const ok = [{ which: 'film-a', ok: true, why: '' }, { which: 'film-b', ok: true, why: '' }]
    const missing = [L.soundVerdict('film-a', 'audio/final/film-a.wav', '', SHA('a')), L.soundVerdict('film-b', 'audio/final/film-b.wav', SHA('c'), SHA('b'))]
    expect(L.notReadyReasons({ stamp: { releasedForFinalRender: true, stillToDraw: [] }, sound: ok })).toEqual([])
    const all = L.notReadyReasons({ stamp: { releasedForFinalRender: false, stillToDraw: ['film-b:5', 'film-b:9'] }, sound: missing })
    expect(all).toHaveLength(4)
    expect(all[0]).toBe('the film is not released for its final render yet')
    expect(all[1]).toBe('2 references are still to be drawn by the remote team')
    expect(all[2]).toContain('audio/final/film-a.wav is missing')
    expect(all[3]).toContain('is not the final mix the stamp names')
    expect(L.notReadyReasons({ stamp: { releasedForFinalRender: true, stillToDraw: [] }, sound: missing })).toHaveLength(2)
    // the made up sound of the tool's own tests asks for no mix, and a small run is no film
    expect(L.notReadyReasons({ stamp: { releasedForFinalRender: false, stillToDraw: ['x:1'] }, sound: missing, tones: true })).toEqual([])
    expect(L.notReadyReasons({ stamp: { releasedForFinalRender: false, stillToDraw: ['x:1'] }, sound: missing, small: true })).toEqual([])
    // nobody is asked to put a mix into the clone by hand: the remote team brings them with the repository
    expect(missing[0].why).not.toMatch(/by hand/)
    expect(missing[0].why).toContain('the remote team puts them into the repository when it releases the film')
    expect(work).toContain("notReady.length ? 'the picture passed' : 'the short test passed'")
    expect(work).toContain('and the render is not ready: ')
    expect(work).toMatch(/row\(`the final mix of \$\{name\}`/)
    expect(text).toContain('`PASS: the picture passed on <the graphics card>: ... and the render is not ready: ...`')
    expect(text).toContain('You never ask Brandon to put a file into the clone, and you put none there yourself')
    expect(text).not.toMatch(/put (them|both|the two (final )?mixes) into the clone by/)
  })
  it('gives each term of the report a plain meaning, once, above the tables', () => {
    const lines = L.plainWordsLines()
    expect(lines[0]).toBe('THE WORDS OF THIS REPORT, in plain words:')
    const said = lines.join('\n')
    for (const term of ['PSNR', 'blocks', 'mean luma', 'near white', 'ANGLE', 'X4000', 'maths probe', 'engine hash', "the stamp's", 'calibration picture', 'chunk', 'sample', 'time estimate', 'worker', 'h264', 'yuv420p', 'kbps', 'LOOK', 'noted']) expect(said, term).toContain(term)
    expect(new Set(L.PLAIN_WORDS.map(([w]: string[]) => w)).size).toBe(L.PLAIN_WORDS.length)
    expect(tool).toContain('L.plainWordsLines()')
    // the words the readers named are gone from what the tool prints
    for (const gone of ['uses --procs', 'with --procs', 'by the fit', '(the fit:', 'what drew the chunks']) {
      expect(work).not.toContain(gone)
      expect(tool).not.toContain(gone)
    }
    expect(work).toContain('the picture encoder libx264')
    expect(work).toContain('the sound encoder aac')
    expect(L.hashCause()).not.toContain('git status')
    expect(L.hashCause()).toContain('stop and report')
  })
  it('says where in the tree a shader function is written, in both lists the tool writes', () => {
    const calls = work.match(/S\.shaderList\([^\n]*/g) ?? []
    expect(calls).toHaveLength(2)
    for (const c of calls) expect(c).toContain("{ srcDir: rel('src') }")
  })

  const E = 'aaaaaaaaaaaaaaaa'
  const at = (state: string, minute: number, engineHash = E, more = {}) => ({ state, why: 'made up', time: `2026-11-28T10:${String(minute).padStart(2, '0')}:00.000Z`, engineHash, ...more })
  const base = { packages: true, engineHere: E, engineBuilt: E }
  it('finds the stage that was reached from the records, and names the one line that carries on', () => {
    expect(L.statusPlan({ packages: false, engineHere: E, engineBuilt: '' })).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    expect(L.statusPlan({ packages: true, engineHere: E, engineBuilt: 'bbbbbbbbbbbbbbbb' })).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1) } })).toMatchObject({ stage: 'doctor', next: 'node tools/handoff.mjs doctor' })
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('PASS', 2) } })).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    // a word that passed for another build has not passed for this one
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('PASS', 2, 'cccccccccccccccc') } }).next).toBe('node tools/handoff.mjs doctor')
    const step1 = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3) }
    const done = { ...step1, render: at('PASS', 10) }
    expect(L.statusPlan({ ...base, ended: done })).toMatchObject({ stage: 'check', next: 'node tools/handoff.mjs check' })
    expect(L.statusPlan({ ...base, ended: { ...done, check: at('PASS', 11) } })).toMatchObject({ stage: 'deliver', next: 'node tools/handoff.mjs deliver' })
    expect(L.statusPlan({ ...base, ended: { ...done, check: at('PASS', 11), deliver: at('PASS', 12) } })).toMatchObject({ stage: 'clean', next: 'node tools/handoff.mjs clean' })
    expect(L.statusPlan({ ...base, ended: { ...done, check: at('PASS', 11), deliver: at('PASS', 12), clean: at('PASS', 13) } })).toMatchObject({ stage: 'all is done', next: '' })
    // a check that passed before the last render is no check of this render
    expect(L.statusPlan({ ...base, ended: { ...done, check: at('PASS', 5) } }).next).toBe('node tools/handoff.mjs check')
  })
  it('never names the render or the setup by default: after step 1 it names no line, and a failed test is not run again', () => {
    const step1 = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3) }
    const after = L.statusPlan({ ...base, ended: step1 })
    expect(after).toMatchObject({ stage: 'step 1 is done', next: '' })
    expect(after.why).toContain('only on his word')
    const failed = L.statusPlan({ ...base, ended: { ...step1, test: at('FAIL', 3) } })
    expect(failed).toMatchObject({ stage: 'test', next: '' })
    expect(failed.why).toContain('It is not run a second time')
    expect(L.statusPlan({ ...base, ended: { ...step1, setup: at('FAIL', 4) } })).toMatchObject({ stage: 'setup', next: '' })
    // a render that was refused: its line is not named, and the status says the refusal in the line's own words
    // (order 430 f, Two: it does not say that the line drew nothing, since the doctor of the line may have drawn its probe)
    const refused = L.statusPlan({ ...base, ended: { ...step1, render: at('FAIL', 9, E, { refused: true }) } })
    expect(refused).toMatchObject({ stage: 'render', next: '' })
    expect(refused.why.startsWith('the render line was refused: '), refused.why).toBe(true)
    expect(refused.why).not.toContain('drew nothing')
    // the render line is named only when the records say that a render was begun here
    expect(L.statusPlan({ ...base, ended: step1, renderBegun: true })).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    // every case in which nothing was begun: the next line is never the render's
    for (const ended of [{}, { setup: at('PASS', 1) }, { setup: at('PASS', 1), doctor: at('PASS', 2) }, step1, { ...step1, test: at('FAIL', 3) }]) {
      expect(L.statusPlan({ ...base, ended }).next).not.toBe('node tools/handoff.mjs render')
    }
  })
  it('follows work that runs, and carries on a word that was stopped, before anything else', () => {
    const step1 = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3) }
    expect(L.statusPlan({ ...base, ended: step1, job: { cmd: 'render', state: 'running', alive: true } })).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(L.statusPlan({ ...base, ended: {}, job: { cmd: 'setup', state: 'starting', alive: false } })).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    const stopped = L.statusPlan({ ...base, ended: step1, job: { cmd: 'render', state: 'running', alive: false }, renderBegun: true })
    expect(stopped).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(stopped.why).toContain('was stopped before it ended')
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('PASS', 2) }, job: { cmd: 'test', state: 'stopped', alive: false } })).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    // a word that has passed since it was stopped is not carried on
    expect(L.statusPlan({ ...base, ended: step1, job: { cmd: 'test', state: 'stopped', alive: false } })).toMatchObject({ stage: 'step 1 is done', next: '' })
  })
  it('prints how each word last ended, the stage and the next line', () => {
    const plan = { stage: 'test', next: 'node tools/handoff.mjs test', why: '"test" has not been run in this clone yet' }
    const lines = L.statusLines({ clone: '/c', engineHere: E, engineBuilt: E, engineStamp: E, released: false, ended: { setup: at('PASS', 1), doctor: at('PASS', 2, 'cccccccccccccccc') }, job: null, plan })
    expect(lines[0]).toBe('the clone   /c')
    expect(lines.find((l: string) => l.startsWith('the film'))).toContain('not released for its final render yet: step 1 only')
    expect(lines.find((l: string) => l.trim().startsWith('doctor'))).toContain('on another build (engine cccccccccccccccc)')
    expect(lines.find((l: string) => l.trim().startsWith('render'))).toContain('not run in this clone yet')
    expect(lines.at(-2)).toBe('WHERE THE WORK STANDS: test. "test" has not been run in this clone yet')
    expect(lines.at(-1)).toBe('NEXT LINE: node tools/handoff.mjs test')
    expect(L.statusLines({ clone: '/c', engineHere: E, engineBuilt: '', engineStamp: '', released: true, plan: { stage: 'x', next: '', why: 'y' } }).at(-1)).toBe('NEXT LINE: none')
  })
  it('takes status as a word that reads only, alone on its line, and answers in the clone with PASS and the folder', () => {
    expect(L.COMMANDS).toContain('status')
    expect(L.argProblem(['status'])).toBe('')
    expect(L.argProblem(['status', '--worker'])).not.toBe('')
    const r = spawnSync(process.execPath, [rel('tools', 'handoff.mjs'), 'status'], { encoding: 'utf8', cwd: rel() })
    const last = r.stdout.trim().split(/\r?\n/).at(-1) ?? ''
    expect(r.status).toBe(0)
    expect(last.startsWith(`PASS: this is the clone of the film, at ${rel()}. `)).toBe(true)
    expect(r.stdout).toMatch(/^NEXT LINE: /m)
    expect(r.stdout).toMatch(/^THE REPORT\s+\S.*report-status\.txt$/m)
  })
  it('keeps how each word last ended in one record that the clean word does not take away', () => {
    expect(tool).toContain("const endedBefore = readOr(file('ended.json'), {})")
    // since order 392 the entry is made once and written into one of two records: a refusal has a record of its own
    expect(tool).toContain('const entry = { state, why:')
    expect(tool).toMatch(/else writeJson\(file\('ended\.json'\), \{ \.\.\.endedBefore, \[cmd\]: \{ \.\.\.entry/)
    expect(tool).toMatch(/if \(refused\) writeJson\(file\(REFUSED\), \{ \.\.\.readOr\(file\(REFUSED\), \{\}\), \[cmd\]: \{ \.\.\.entry, refused: true/)
  })
  it('has in the file one table of stop and recovery with a row for every word, and one line for a new agent', () => {
    const table = md.slice(md.indexOf('### Stop and recovery, one rule'), md.indexOf('## If you are started in the middle'))
    expect(table.length).toBeGreaterThan(800)
    for (const w of L.COMMANDS) expect(table, w).toContain(w === 'approve' ? `| \`approve\` | \`${A.approveLine('render')}\` or \`${A.approveLine('upload')}\`` : `| \`${w}\` | \`node tools/handoff.mjs ${w}\``)
    expect(table).toContain('| word | its line | at which stop the sentence names no line | stop and report also when |')
    const line = 'Read the file RENDER-ON-YOUR-PC.md in this folder. Do what its part If you are started in the middle says, and nothing else.'
    expect(text.split(line).length - 1).toBe(2)
    const middle = md.slice(md.indexOf('## If you are started in the middle'), md.indexOf('## Step 1 on Windows'))
    expect(middle).toContain('node tools/handoff.mjs status')
    expect(middle).toContain('Start nothing by a guess: not the render, not the setup')
    // the one sentence that is a FAIL and no stop is the same in the tool and in every table of the file
    expect(tool.split('is still at work in the background').length - 1).toBeGreaterThanOrEqual(3)
    expect(tool).not.toMatch(/" is at work in the background and holds/)
    expect(md.split('`"<word>" is still at work in the background`').length - 1).toBeGreaterThanOrEqual(2)
  })
  it('judges the clone by its exit code and by the tool standing in the folder, and says what to do with a folder that is not whole', () => {
    const clone = md.slice(md.indexOf('### 1.2 The clone'), md.indexOf('### 1.3 Setup'))
    const said = clone.replace(/\s+/g, ' ')
    expect(clone).toContain('git clone --filter=blob:none --single-branch --branch main https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git Snow-Globe-Perplexity')
    expect(said).toContain('the clone line ends with exit code 0')
    expect(said).toContain('the status line ends with `PASS: this is the clone of the film, at ...`')
    expect(said).toContain('The clone is not judged by the words git prints')
    expect(said).toContain('Stop and report. Delete nothing and do not clone again')
    expect(said).toContain('You delete nothing; a broken folder is for Brandon to remove')
    expect(md.split('--branch main').length - 1).toBe(2)
  })
  it('opens the Mac part with what a prepared Mac has, each with its check and its install line, and what of Windows does not hold', () => {
    const mac = md.slice(md.indexOf('## macOS: the fallback'))
    const said = mac.replace(/\s+/g, ' ')
    for (const thing of ['the Command Line Tools of macOS', 'Homebrew', 'Node', 'ffmpeg with the picture encoder libx264 and the sound encoder aac', 'Google Chrome']) expect(said, thing).toContain(thing)
    for (const line of ['git --version', 'brew --version', 'node --version', 'brew install node', 'brew install ffmpeg', 'brew install --cask google-chrome', 'brew install git']) expect(mac, line).toContain(line)
    for (const t of ['git', 'node', 'ffmpeg', 'chrome'] as const) expect(mac).toContain(L.installLine(t, 'darwin'))
    expect(said).toContain('That is a system prompt, and it is for Brandon')
    expect(said).toContain("Installing it is Brandon's own act, with his password, and you do not run its install line")
    expect(said).toContain('https://brew.sh')
    expect(said).toContain('Close this Terminal window, open a new one, start the agent again')
    expect(said).toContain('an older copy on this Mac comes first')
    expect(mac).toContain('### What of the Windows part does not hold on the Mac')
    for (const not of ['the winget lines', '`Connect to GitHub`', 'the rows for WSL and for a Windows graphics setting', '`nvidia-smi`', 'Windows updates', '`brew install gh`']) expect(said, not).toContain(not)
    // no line of the file runs Homebrew's installer: it is given to Brandon in words alone
    expect(md).not.toMatch(/^\/bin\/bash/m)
    expect(md).not.toContain('install.sh')
  })
})

describe("order 312, the guards: Brandon's yes, the build of the test, and the chunks that count", () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const text = md.replace(/\s+/g, ' ')
  const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
  const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
  const up = fs.readFileSync(rel('tools', 'lib', 'handoff-upload.mjs'), 'utf8')
  const E = '0123456789abcdef'
  const stampOf = { references: [{ what: 'film-b', frame: 120, sha256: SHA('1') }], floors: { psnrWhole: 30 } }
  const id = A.identityOf({ engineHash: E, stamp: stampOf, calibration: SHA('c'), renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11)', driver: '32.0.15.6094 of 2026-10-01 (NVIDIA GeForce RTX 5080)', chrome: '147.0.7727.15' })
  const BUILD = "the build changed since the test: run step 1's test again, give Brandon its report, stop"

  // M2 b, M10 a: the new word
  it('takes the approve word only with render or upload and with words of letters, digits and spaces', () => {
    expect(L.COMMANDS).toContain('approve')
    expect(A.approveArgs(['approve', 'render', 'yes', 'the', 'full', 'render', 'may', 'start'])).toEqual({ what: 'render', words: 'yes the full render may start' })
    expect(A.approveArgs(['approve', 'upload', 'yes'])).toEqual({ what: 'upload', words: 'yes' })
    expect(L.argProblem(['approve', 'render', 'yes', 'go'])).toBe('')
    expect(L.argProblem(['approve', 'upload', 'ok', '2'])).toBe('')
    // no word of the agent's own stands in for his: a line without words is refused, and so is any other sign
    expect(L.argProblem(['approve', 'render'])).toContain('it was given none. The agent never writes these words for him')
    expect(L.argProblem(['approve'])).toContain('approve wants the word render or the word upload after it')
    expect(L.argProblem(['approve', 'film', 'yes'])).toContain('approve wants the word render or the word upload after it')
    expect(L.argProblem(['approve', 'render', 'yes;', 'go'])).toContain('letters, digits and spaces only, and "yes;" is not')
    expect(L.argProblem(['approve', 'render', '--force'])).toContain('letters, digits and spaces only')
    for (const w of ['render', 'upload', 'test', 'clean']) expect(L.argProblem([w, 'yes'])).toContain('one word')
    expect(A.approveLine('render')).toBe('node tools/handoff.mjs approve render <his words>')
    expect(A.approveLine('upload')).toBe('node tools/handoff.mjs approve upload <his words>')
    expect(tool).toContain("if (cmd === 'approve') return Work.approve(ctx)")
  })

  // M2 a
  it('knows the build a test passed on by engine, stamp, calibration, renderer, driver and Chrome, and says what changed', () => {
    expect(Object.keys(id).sort()).toEqual(['calibration', 'chrome', 'driver', 'engineHash', 'pack', 'renderer', 'stamp'])
    expect(A.identityDiff(id, { ...id })).toEqual([])
    expect(A.BUILD_CHANGED).toBe(BUILD)
    const moved: [string, string, string][] = [
      ['engineHash', 'ffffffffffffffff', 'the engine is now ffffffffffffffff'],
      ['renderer', 'ANGLE (AMD, Radeon)', 'the graphics card the page draws on is now ANGLE (AMD, Radeon)'],
      ['driver', '32.0.15.7000 of 2026-11-20 (NVIDIA GeForce RTX 5080)', "the card's driver is now 32.0.15.7000"],
      ['chrome', '148.0.1.2', 'Chrome is now 148.0.1.2'],
      ['calibration', SHA('d'), 'the calibration picture kept on this machine is now'],
    ]
    for (const [key, value, said] of moved) {
      const diff = A.identityDiff(id, { ...id, [key]: value })
      expect(diff, key).toHaveLength(1)
      expect(diff[0], key).toContain(said)
      expect(A.buildChanged(diff)).toContain(`${BUILD}. What changed: `)
    }
    // other references or other floors in the stamp are another build too
    expect(A.stampMark(stampOf)).toBe(id.stamp)
    expect(A.stampMark({ ...stampOf, floors: { psnrWhole: 29 } })).not.toBe(id.stamp)
    expect(A.stampMark({ ...stampOf, references: [] })).not.toBe(id.stamp)
    expect(A.identityDiff(id, { ...id, stamp: A.stampMark({ ...stampOf, floors: { psnrWhole: 29 } }) })[0]).toContain("the stamp's references and floors")
    // a calibration picture that is not drawn yet is no other picture
    expect(A.identityDiff(id, { ...id, calibration: '' })).toEqual([])
    // a record of a test that names no build is no ground for a render
    expect(A.NO_IDENTITY).toContain(BUILD)
    expect(work).toContain('if (!test.identity) return fail(`${A.NO_IDENTITY}. ${A.NOT_STARTED}`, { refused: true }, A.NO_IDENTITY)')
    expect(work).toContain('if (changed.length) return fail(`${A.buildChanged(changed)}. ${A.NOT_STARTED}`, { refused: true }, A.buildChanged(changed))')
    // the test writes what it passed on, and takes away a yes that was given for an older test
    expect(work).toMatch(/result\.identity = A\.identityOf\(/)
    // order 422, point 2: each of the three is taken away by the rule of a place of the tool, and only where it is a plain file
    expect(work).toContain("for (const f of ['test.json', A.APPROVAL_FILES.render, A.APPROVAL_FILES.asked]) Place.takeAway(path.join(ctx.H, f))")
  })
  it("reads the driver's version on Windows, takes the system for it on a Mac, and says when it could not be read", () => {
    const cards = [{ name: 'Intel(R) UHD Graphics', driverVersion: '31.0.101.5186' }, { name: 'NVIDIA GeForce RTX 5080', driverVersion: '32.0.15.6094', driverDate: '2026-10-01' }]
    expect(A.driverText({ platform: 'win32', cards, wanted: cards[1] })).toEqual({ text: '32.0.15.6094 of 2026-10-01 (NVIDIA GeForce RTX 5080)', missing: false })
    expect(A.driverText({ platform: 'win32', cards: [{ name: 'NVIDIA GeForce RTX 5080' }], wanted: null })).toEqual({ text: 'not read', missing: true })
    expect(A.driverText({ platform: 'win32', cards: [], wanted: null }).missing).toBe(true)
    expect(A.driverText({ platform: 'darwin', os: 'macOS 15.1 (24B83)' })).toEqual({ text: 'a part of the system, macOS 15.1 (24B83)', missing: false })
    expect(A.driverText({ platform: 'darwin', os: '' }).missing).toBe(true)
    expect(A.driverText({ platform: 'linux' })).toEqual({ text: 'none is read on this system', missing: false })
    // a driver that cannot be read is a LOOK line that his yes must cover: it stops nothing and hides nothing
    expect(A.longRunLines({ driverMissing: true }).map((l) => l.kind)).toEqual(['driver'])
  })
  it("refuses a render on a test of another engine as a changed build, and after a run of the tool's own tests asks for no mix", () => {
    const r = L.renderRefusals({ ...goodRun, stamp: stamp(), test: { ...goodRun.test, engineHash: 'ffffffffffffffff' } })
    expect(r).toEqual([`${BUILD}. What changed: the engine is now ${HASH}, and the test passed on ffffffffffffffff`])
    const gone = [{ ok: false, why: 'the sound of film-a is not here' }]
    // M3: a test that carried a switch of the tool's own tests passes without the mixes. It stands for no film
    const own = L.renderRefusals({ ...goodRun, stamp: stamp(), sound: gone, test: { ...goodRun.test, switches: L.testSwitches('tones'), notReady: [], mixes: [] } })
    expect(own).toHaveLength(1)
    expect(own[0]).toContain("the short test here was a run of the tool's own tests, not the real one")
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), sound: gone, test: { ...goodRun.test, small: true } })).toHaveLength(1)
  })
  // M3 b
  it('never refuses a render for a mix after a plain pass: a mix that is gone then is said as a build that changed', () => {
    const ok = [{ which: 'film-a', ok: true, why: '' }, { which: 'film-b', ok: true, why: '' }]
    const missing = [{ which: 'film-a', ok: false, why: 'the sound of film-a is not here: audio/final/film-a.wav is missing' }, ok[1]]
    // the test without the tones switch that finds a mix missing is no plain pass
    expect(L.notReadyReasons({ stamp: stamp(), sound: missing })).toEqual([missing[0].why])
    expect(L.notReadyReasons({ stamp: stamp(), sound: ok })).toEqual([])
    // after such a test the render names the mix as what it is
    const after = L.renderRefusals({ ...goodRun, stamp: stamp(), sound: missing, test: { ...goodRun.test, notReady: [missing[0].why], mixes: missing } })
    expect(after).toEqual([missing[0].why])
    // after a plain pass both mixes were the stamp's: the same finding is then no refusal for a mix
    const plain = { ...goodRun.test, notReady: [], mixes: ok }
    expect(L.renderRefusals({ ...goodRun, stamp: stamp(), sound: ok, test: plain })).toEqual([])
    const changed = L.renderRefusals({ ...goodRun, stamp: stamp(), sound: missing, test: plain })
    expect(changed).toHaveLength(1)
    expect(changed[0]).toContain(`${BUILD}. What changed: a final mix that the test found is not that mix now`)
    expect(changed[0]).not.toMatch(/^the sound of/)
    // the test prints one line for each mix with its sha256, and its report names which the test film carries
    expect(work).toMatch(/ctx\.say\(`the final mix of \$\{name\}: /)
    expect(work).toContain('The test film carries its own piece of the final mix of film B')
    expect(work).toContain('result.mixes = mixes.map(')
  })

  // M2 b c
  const testRec = { time: '2026-11-28T10:00:00.000Z' }
  const yes = (over: Record<string, unknown> = {}) =>
    A.renderApproval({
      words: 'yes the full render may start',
      time: '2026-11-28T11:00:00.000Z',
      machine: 'm1',
      identity: id,
      test: { time: testRec.time, report: { path: 'C:\\clone\\out\\work\\handoff\\report-test.txt', sha256: SHA('r') }, film: { path: 'C:\\Users\\b\\Desktop\\test film.mp4', sha256: SHA('f') }, sheet: { path: 'C:\\Users\\b\\Desktop\\sheet.jpg', sha256: SHA('s') } },
      projection: { seconds: 43200, procs: 2 },
      disk: { needBytes: 40 * 1024 ** 3, freeBytes: 500 * 1024 ** 3 },
      longRun: A.longRunLines({ projectionSeconds: 43200 }),
      look: ['the card stayed idle for 3 s'],
      ...over,
    })
  const fits = (over: Record<string, unknown> = {}) => A.renderApprovalProblems({ approval: yes().record, machine: 'm1', identity: id, test: testRec, reportSha: SHA('r'), longRun: A.longRunLines({ projectionSeconds: 43200 }), ...over })
  it('prints what a yes for the full render covers, and writes a record tied to it', () => {
    const made = yes()
    const said = made.lines.join('\n')
    expect(made.lines[0]).toBe('WHAT THIS YES COVERS. Brandon\'s words, as they were copied into the line: "yes the full render may start"')
    for (const part of ['the machine      m1', `the card         ${id.renderer}`, `its driver       ${id.driver}`, 'the browser      Chrome 147.0.7727.15', `the engine       ${E}`, 'the short test   passed, begun at 2026-11-28T10:00:00.000Z', 'report-test.txt', `sha256 ${SHA('r')}`, 'test film.mp4', `sha256 ${SHA('f')}`, 'sheet.jpg', `sha256 ${SHA('s')}`, 'projected        12.0 h with 2 workers', '40.0 GB are needed for what is still to do, and 500.0 GB are free now']) expect(said, part).toContain(part)
    // every LOOK line of the test that is still open is quoted: the ones that bear on a run of hours, and the others
    expect(said).toContain('still open now and bearing on a run of hours, covered by this yes, 1:')
    expect(said).toContain('LOOK  the full render is projected at 12.0 h on this machine, which is more than 10 hours')
    expect(said).toContain('marked LOOK in the report of the test beside these, for the remote team, 1:')
    expect(said).toContain('LOOK  the card stayed idle for 3 s')
    expect(made.record).toMatchObject({ what: 'render', words: 'yes the full render may start', machine: 'm1', identity: id, test: { time: testRec.time, report: { sha256: SHA('r') }, film: { sha256: SHA('f') }, sheet: { sha256: SHA('s') } }, longRun: [{ kind: 'hours' }] })
    expect(yes({ longRun: [], look: [] }).lines.join('\n')).toContain('still open now   nothing that bears on a run of hours')
  })
  it('refuses a render without a yes that fits this machine, this build and this test', () => {
    expect(fits()).toEqual([])
    const none = fits({ approval: null })
    expect(none).toHaveLength(1)
    expect(none[0]).toContain(`the full render is not approved on this machine. ${A.NOT_STARTED}. It starts only after`)
    expect(none[0]).not.toContain('nothing was drawn')
    expect(none[0]).toContain('node tools/handoff.mjs approve render <his words>')
    // a record of another kind is no yes for a render
    expect(fits({ approval: { ...yes().record, what: 'upload' } })[0]).toContain('the full render is not approved on this machine')
    expect(fits({ machine: 'm2' })[0]).toContain('the yes that is recorded here was given for another machine')
    expect(fits({ identity: { ...id, chrome: '148.0.1.2' } })[0]).toContain('was given for another build than the one that is here now (Chrome is now 148.0.1.2')
    expect(fits({ identity: { ...id, driver: 'other' } })[0]).toContain("the card's driver is now other")
    // any new test needs a new yes: by its time and by the sha256 of its report
    expect(fits({ test: { time: '2026-11-28T12:00:00.000Z' } })[0]).toContain('the short test was run again since his yes')
    expect(fits({ reportSha: SHA('x') })[0]).toContain('the short test was run again since his yes, or its report is not the one his yes names')
    expect(fits({ test: null })[0]).toContain('the short test was run again since his yes')
    for (const r of [fits({ machine: 'm2' }), fits({ reportSha: SHA('x') })]) {
      expect(r).toHaveLength(1)
      expect(r[0].startsWith('the full render is not started: '), r[0]).toBe(true)
      expect(r[0]).toContain(`. ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here.`)
      expect(r[0]).not.toContain('nothing was drawn')
      expect(r[0]).toContain('If he says that the full render may start, copy his words into this line')
    }
    // the render asks for the yes after the gate of the stamp and before its first frame
    expect(work.indexOf('const notApproved = A.renderApprovalProblems(')).toBeGreaterThan(work.indexOf('if (changed.length) return fail(A.buildChanged(changed), { refused: true })'))
    expect(work.indexOf('const notApproved = A.renderApprovalProblems(')).toBeLessThan(work.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    expect(text).toContain('You never write these words for him')
    expect(text).toContain('Do not run this line on a yes he gave before the test of 2.1')
  })
  it('sends a line that bears on a long run back to Brandon when it is new since his yes', () => {
    const now = A.longRunLines({ projectionSeconds: 43200, pendingRestart: 'Windows Update has installed something that needs one' })
    expect(now.map((l) => l.kind)).toEqual(['hours', 'restart'])
    const r = fits({ longRun: now })
    expect(r).toHaveLength(1)
    expect(r[0]).toContain('this is new since his yes, and his yes does not cover it: Windows waits for a restart (Windows Update has installed something that needs one)')
    // a line his yes covered stays covered when its numbers move: it is known by its kind
    expect(fits({ longRun: A.longRunLines({ projectionSeconds: 50000 }) })).toEqual([])
    expect(A.freshLines(now, [{ kind: 'hours', text: 'older words' }]).map((l) => l.kind)).toEqual(['restart'])
    expect(A.freshLines(now, now)).toEqual([])
    // each kind is one line: hours, disk, power, restart, a Desktop in the cloud, the driver, staying awake, a second render
    const all = A.longRunLines({ projectionSeconds: 43200, freeBytes: 110, needBytes: 100, onBattery: true, power: 'on battery, 80 %', pendingRestart: 'the servicing of the system needs one', cloud: 'the Desktop is in a cloud', driverMissing: true, awakeFailed: 'nothing keeps this system awake', again: A.againText('2026-11-28T09:00:00.000Z') })
    expect(all.map((l) => l.kind)).toEqual(['hours', 'disk', 'power', 'restart', 'cloud', 'driver', 'awake', 'again'])
    expect(A.longRunLines({ projectionSeconds: 3600, freeBytes: 500, needBytes: 100 })).toEqual([])
    // the approve word prints such a line first and records no yes: the same line a second time, with his words, does
    expect(work).toContain('this is new since the test, and the report Brandon read does not say it')
    expect(work).toMatch(/const fresh = A\.freshLines\(now\.lines, covered\)/)
  })
  // M6 b
  it('does not begin the film again from nothing after a clean without saying so and asking', () => {
    const cleaned = '2026-11-28T12:00:00.000Z'
    const again = A.longRunLines({ again: A.againText(cleaned) })
    expect(again[0].text).toContain('the film was rendered, delivered and cleaned on this machine already (the clean passed at 2026-11-28T12:00:00.000Z). The render line would begin the whole film again from nothing')
    // a yes from before the clean covered the render that is done
    const old = fits({ cleanTime: cleaned, longRun: again })
    expect(old).toHaveLength(1)
    expect(old[0]).toContain('his yes was given before the film was rendered, delivered and cleaned here')
    // a yes given after the clean that saw the line fits
    const after = yes({ time: '2026-11-28T13:00:00.000Z', longRun: again }).record
    expect(A.renderApprovalProblems({ approval: after, machine: 'm1', identity: id, test: testRec, reportSha: SHA('r'), longRun: again, cleanTime: cleaned })).toEqual([])
    // and one given after the clean that did not see it does not
    const blind = yes({ time: '2026-11-28T13:00:00.000Z', longRun: [] }).record
    expect(A.renderApprovalProblems({ approval: blind, machine: 'm1', identity: id, test: testRec, reportSha: SHA('r'), longRun: again, cleanTime: cleaned })[0]).toContain('this is new since his yes')
    // a line about one clean does not cover the next: the film that was rendered and cleaned once more is asked for again
    const later = A.longRunLines({ again: A.againText('2026-11-28T15:00:00.000Z') })
    expect(A.freshLines(later, again)).toEqual(later)
    expect(A.freshLines(again, again)).toEqual([])
    const power = A.longRunLines({ onBattery: true, power: 'on its battery' })
    expect(A.freshLines(power, A.longRunLines({ onBattery: true, power: 'on its battery, 40 percent' }))).toEqual([])
    // the status word names no render line of its own after a clean
    const at = (state: string, n: number) => ({ state, why: '', engineHash: E, time: new Date(Date.UTC(2026, 10, 28, 10, n)).toISOString() })
    const done = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3), render: at('PASS', 10), check: at('PASS', 11), deliver: at('PASS', 12), clean: at('PASS', 13) }
    expect(L.statusPlan({ packages: true, engineHere: E, engineBuilt: E, ended: done })).toMatchObject({ stage: 'all is done', next: '' })
    expect(text).toContain('After it the render line does not begin the film again from nothing by itself')
  })

  // M10 a
  it('refuses the upload before the delivery, and without a yes that names the repository as private and the files', () => {
    const files = [
      { kind: 'film-a', name: 'Snow Globe Seasons - Film A.mp4', file: 'C:\\Users\\b\\Desktop\\Snow Globe Seasons\\Snow Globe Seasons - Film A.mp4', bytes: 400_000_000, sha256: SHA('a') },
      { kind: 'film-b', name: 'Snow Globe Seasons - Film B.mp4', file: 'C:\\Users\\b\\Desktop\\Snow Globe Seasons\\Snow Globe Seasons - Film B.mp4', bytes: 300_000_000, sha256: SHA('b') },
    ]
    const repo = { owner: 'BrandonChurch93', name: 'Snow-Globe-Perplexity', slug: 'BrandonChurch93/Snow-Globe-Perplexity' }
    const made = A.uploadApproval({ words: 'yes send them', time: '2026-11-28T14:00:00.000Z', repo, isPrivate: true, files, deliverTime: '2026-11-28T13:00:00.000Z' })
    const said = made.lines.join('\n')
    expect(said).toContain('the repository   BrandonChurch93/Snow-Globe-Perplexity (owner BrandonChurch93, name Snow-Globe-Perplexity)')
    expect(said).toContain('it is            private: GitHub was asked now')
    for (const f of files) {
      expect(said).toContain(f.name)
      expect(said).toContain(`${f.bytes} bytes, sha256 ${f.sha256}`)
    }
    expect(made.record).toMatchObject({ what: 'upload', words: 'yes send them', repo: { owner: 'BrandonChurch93', name: 'Snow-Globe-Perplexity', private: true } })
    const delivered = { pass: true, files }
    const ask = (over: Record<string, unknown> = {}) => A.uploadApprovalProblems({ approval: made.record, delivered, repo, ...over })
    expect(ask()).toEqual([])
    // before the delivery has passed it refuses, whatever yes is here
    for (const d of [null, { pass: false, files }]) {
      const r = ask({ delivered: d })
      expect(r).toHaveLength(1)
      expect(r[0]).toContain('the four files are not delivered to the Desktop yet, so nothing is sent')
      expect(r[0]).toContain('node tools/handoff.mjs deliver')
    }
    // a delivery of an earlier render is no delivery of the files that were checked last
    const checkOf = (list: typeof files) => ({ pass: true, files: Object.fromEntries(list.map((f) => [f.kind, { bytes: f.bytes, sha256: f.sha256 }])) })
    expect(ask({ checked: checkOf(files) })).toEqual([])
    expect(A.deliveryStands(delivered, checkOf(files))).toBe(true)
    const other = ask({ checked: checkOf([files[0], { ...files[1], sha256: SHA('y') }]) })
    expect(other[0]).toContain('the four files are not delivered to the Desktop yet as they were checked last (the delivery on record is of other files)')
    expect(ask({ checked: { pass: false, files: {} } })[0]).toContain('are not delivered to the Desktop yet')
    expect(ask({ checked: null })[0]).toContain('are not delivered to the Desktop yet')
    expect(work).toContain("checked: readOr(path.join(ctx.H, 'check.json')), pack: readStamp()?.opening?.files ?? null })[0] ?? ''")
    const none = ask({ approval: null })
    expect(none[0]).toContain('the upload is not approved on this machine, and nothing is sent')
    expect(none[0]).toContain('node tools/handoff.mjs approve upload <his words>')
    // a yes for the render is no yes for the upload
    expect(ask({ approval: yes().record })[0]).toContain('the upload is not approved on this machine')
    expect(ask({ repo: { slug: 'someone/else' } })[0]).toContain('his yes names the repository BrandonChurch93/Snow-Globe-Perplexity, and this clone belongs to someone/else')
    expect(ask({ repo: null })[0]).toContain('this clone belongs to no repository the tool knows')
    expect(ask({ approval: { ...made.record, repo: { ...made.record.repo, private: false } } })[0]).toContain('his yes does not say that the repository is private')
    expect(ask({ delivered: { pass: true, files: [files[0], { ...files[1], sha256: SHA('x') }] } })[0]).toContain('the files that were delivered are not the files his yes names by size and sha256')
    expect(ask({ delivered: { pass: true, files: [files[0]] } })[0]).toContain('are not the files his yes names')
    // the refusal is the first thing the upload does, before anything is read or sent
    const body = up.slice(up.indexOf('export async function upload(ctx) {'))
    const first = body.split('\n').slice(1).filter((l) => l.trim() && !l.trim().startsWith('//'))
    expect(first[0].trim()).toBe('const notApproved = W.uploadGate(ctx, whichRepo())')
    expect(first[1].trim()).toBe('if (notApproved) return { pass: false, why: notApproved, refused: true }')
    expect(work).toContain('export function uploadGate(ctx, repo) {')
  })

  // M7
  it('counts for a render that carries on only the work that remains', () => {
    const G = 1024 ** 3
    const plan = { chunks: 100, intermediates: 50 * G, inFlight: 4 * G, finals: 3 * G, encodeRoom: 6 * G, spare: 5 * G }
    const whole = A.diskRemaining(plan)
    expect(whole.total).toBe((50 + 4 + 3 + 6 + 3 + 5) * G)
    expect(whole.leftChunks).toBe(100)
    // 80 of 100 chunks are finished: a fifth of the chunks is left to write
    const part = A.diskRemaining(plan, { chunksFinished: 80 })
    expect(part.intermediates).toBeCloseTo(10 * G, 3)
    expect(part.total).toBeCloseTo((10 + 4 + 3 + 6 + 3 + 5) * G, 3)
    // every chunk is finished: no chunk and no frames in work, the encodes and the copies still
    const drawn = A.diskRemaining(plan, { chunksFinished: 100 })
    expect(drawn).toMatchObject({ leftChunks: 0, intermediates: 0, inFlight: 0, finals: 3 * G, encodeRoom: 6 * G, copies: 3 * G })
    // the films are encoded: the copies for the Desktop are what is left
    const encoded = A.diskRemaining(plan, { chunksFinished: 100, finalsBytes: 3 * G })
    expect(encoded).toMatchObject({ finals: 0, encodeRoom: 0, copies: 3 * G, total: 8 * G })
    // delivered: the spare alone
    expect(A.diskRemaining(plan, { chunksFinished: 100, finalsBytes: 3 * G, deliveredBytes: 3 * G }).total).toBe(5 * G)
    // more finished than planned never counts below nothing
    expect(A.diskRemaining(plan, { chunksFinished: 120 }).leftChunks).toBe(0)
    expect(A.remainingText(whole)).toContain('71.0 GB for what is still to do: 100 chunks 50.0')
    expect(A.remainingText(part)).toContain('the 20 of 100 chunks that are not on disk yet 10.0')
    // the doctor, the test, the approval and the render ask with what is on disk, not with a whole new render
    expect(work.match(/A\.diskRemaining\(/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
    expect(work).toContain("else fail('free disk', text, want, `${text}, and ${left.leftChunks === left.chunks ? 'the render needs' : 'what is still to do of the render needs'}")
  })
  it("checks the Desktop's own drive where the Desktop is written", () => {
    const G = 1024 ** 3
    const plan = { chunks: 10, intermediates: 50 * G, inFlight: 4 * G, finals: 3 * G, encodeRoom: 6 * G, spare: 5 * G }
    // a Desktop on another drive: its copies are not asked of the clone's drive, and are asked of its own
    const apart = A.diskRemaining(plan, { sameDrive: false })
    expect(apart.copies).toBe(0)
    expect(apart.desktop).toBe(3 * G)
    expect(apart.total).toBe(A.diskRemaining(plan).total - 3 * G)
    expect(A.diskRemaining(plan, { sameDrive: false, deliveredBytes: 3 * G }).desktop).toBe(0)
    expect(A.DESKTOP_SPARE).toBe(256 * 1024 ** 2)
    // the doctor has a row of its own for that drive, and the deliver word asks it before its first copy
    expect(work).toContain(`row("free on the Desktop's drive"`)
    expect(work).toContain(`fail("free on the Desktop's drive"`)
    expect(work).toContain('export function desktopRoom(ctx) {')
    expect(tool.indexOf('const room = Work.desktopRoom(ctx)')).toBeGreaterThan(-1)
    expect(tool.indexOf('if (room) return { pass: false, why: room, refused: true }')).toBeLessThan(tool.indexOf('return Work.deliver(ctx, '))
    expect(tool.indexOf('const room = Work.desktopRoom(ctx)')).toBeLessThan(tool.indexOf('if (room) return { pass: false, why: room, refused: true }'))
    expect(text).toContain('| `the drive of the Desktop ... has ... free, and the four files and their report need ...` | stop and report. Nothing was copied.')
  })

  // M8
  it("takes a finished chunk only as the approved test's build with its own bytes", () => {
    const record = { engineHash: E, calibration: id.calibration, graphics: id.renderer, browser: 'Chrome 147.0.7727.15', sha256: SHA('9'), bytes: 1000, time: '2026-11-28T11:30:00.000Z' }
    const key = 'film-b/film-b-000000-000059'
    const drawn = { driver: id.driver, chrome: id.chrome, renderer: id.renderer }
    const ask = (over: Record<string, unknown> = {}) => A.chunkProblem({ what: 'film-b', record, bytesSha: SHA('9'), identity: id, calibration: id.calibration, drawn, rejected: [], key, ...over })
    expect(ask()).toBe('')
    expect(ask({ record: null })).toBe('it left no record')
    expect(ask({ bytesSha: SHA('8') })).toContain('its bytes are not the ones its record names')
    expect(ask({ record: { ...record, engineHash: 'ffffffffffffffff' } })).toContain('it was drawn by engine ffffffffffffffff, and the approved test passed on')
    expect(ask({ record: { ...record, calibration: SHA('d') } })).toBe('it names another calibration picture than the one the approved test saw')
    expect(ask({ calibration: '' })).toBe('it names another calibration picture than the one the approved test saw')
    expect(ask({ record: { ...record, graphics: 'ANGLE (AMD, Radeon)' } })).toContain('it was drawn on "ANGLE (AMD, Radeon)", and the approved test passed on')
    expect(ask({ record: { ...record, browser: 'Chrome 148.0.1.2' } })).toContain('it was drawn by browser version 148.0.1.2, and the approved test passed on 147.0.7727.15')
    // the driver is not in the chunk's own record: the tool's ledger says which one was read before its first frame
    expect(ask({ drawn: null })).toBe('the tool holds no record of the driver that was read before its first frame')
    expect(ask({ drawn: { driver: '32.0.15.7000 (NVIDIA GeForce RTX 5080)' } })).toContain('the driver read before its first frame was 32.0.15.7000')
    // a chunk of the opening is read from the pack and drawn by no card: its bytes are held, and the build and the
    // pack it was made from (order 340, addition 2; the tests of that are at the end of this file)
    const pack = { 'opening.bin': SHA('1'), 'manifest.json': SHA('2') }
    const opening = { ...record, graphics: 'none', browser: '', pack }
    expect(A.chunkProblem({ what: 'opening', record: opening, bytesSha: SHA('9'), identity: id, calibration: id.calibration, drawn: null, rejected: [], key: 'opening/x', pack })).toBe('')
    expect(A.chunkProblem({ what: 'opening', record: opening, bytesSha: SHA('8'), identity: id, calibration: id.calibration, drawn: null, rejected: [], key: 'opening/x', pack })).toContain('its bytes are not the ones its record names')
  })
  it('never takes a chunk again that the tool rejected once', () => {
    const record = { engineHash: E, calibration: id.calibration, graphics: id.renderer, browser: 'Chrome 147.0.7727.15', sha256: SHA('9'), bytes: 1000, time: '2026-11-28T11:30:00.000Z' }
    const key = 'film-b/film-b-000000-000059'
    const drawn = { driver: id.driver }
    const rejected = [{ key, time: record.time, sha256: record.sha256 }]
    // the very same chunk, whole and of the right build, put back by any hand
    expect(A.chunkProblem({ what: 'film-b', record, bytesSha: SHA('9'), identity: id, calibration: id.calibration, drawn, rejected, key })).toBe('the tool rejected this very chunk before, and a rejected chunk is never taken again')
    // the same frames drawn anew are another chunk: another time and other bytes
    const anew = { ...record, time: '2026-11-28T12:30:00.000Z', sha256: SHA('7') }
    expect(A.chunkProblem({ what: 'film-b', record: anew, bytesSha: SHA('7'), identity: id, calibration: id.calibration, drawn, rejected, key })).toBe('')
    expect(A.chunkProblem({ what: 'opening', record, bytesSha: SHA('9'), identity: id, calibration: id.calibration, drawn: null, rejected: [{ key: 'opening/x', time: record.time, sha256: record.sha256 }], key: 'opening/x' })).toContain('never taken again')
    // what was rejected leaves the folder of the chunks, so that no later step joins it, and is written into the ledger first
    expect(A.APPROVAL_FILES.ledger).toBe('chunk-ledger.json')
    const reject = work.slice(work.indexOf('function rejectChunk('), work.indexOf('\n}\n', work.indexOf('function rejectChunk(')))
    expect(reject).toContain('ledger.rejected.push(')
    expect(reject.indexOf('writeJson(ledgerFile(ctx), ledger)')).toBeGreaterThan(-1)
    expect(reject.indexOf('writeJson(ledgerFile(ctx), ledger)')).toBeLessThan(reject.indexOf('fs.rmSync('))
    expect(reject.indexOf('fs.rmSync(')).toBeGreaterThan(-1)
  })
  it("reads the card, its driver and the browser before the first frame of every part, and holds them against the test's", () => {
    const render = work.slice(work.indexOf('export async function fullRender('), work.indexOf('export async function check('))
    expect(render.length).toBeGreaterThan(4000)
    const loop = render.slice(render.indexOf('for (const b2 of plan.batches) {'))
    // the guard comes first in the loop of the batches, of every part, and a stop there draws nothing
    expect(loop.indexOf('const stop = await guard()')).toBeGreaterThan(-1)
    expect(loop.indexOf('const stop = await guard()')).toBeLessThan(loop.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    expect(loop.indexOf('if (stop) return end(fail(stop))')).toBeLessThan(loop.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    // what it reads: the driver from the machine, the renderer and the browser from a page it opens
    const guard = render.slice(render.indexOf('const guard = async () => {'), render.indexOf('const encodeGuard = () => {'))
    for (const part of ['driver = driverNow()', 'if (driver !== expected.driver) return', 'seen = await readRenderer(mode)', 'if (seen.renderer !== expected.renderer) return', 'if (seen.browser !== expected.browser) return', 'read = { driver, chrome: seen.browser, renderer: seen.renderer']) expect(guard, part).toContain(part)
    expect(render).toContain('const expected = { renderer: test.identity.renderer, browser: test.identity.chrome, driver: test.identity.driver }')
    expect(render).toContain('const m = X.readMachine()')
    // what was read is written down for each chunk before its first frame, and the driver is read again after the batch
    expect(loop.indexOf('ledger.drawn[key] = { ...read }')).toBeLessThan(loop.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    expect(loop.indexOf('writeJson(ledgerFile(ctx), ledger)')).toBeLessThan(loop.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    expect(loop.indexOf('driverAfter = driverNow()')).toBeGreaterThan(loop.indexOf("const r = await runTool(ctx, 'master.mjs', args"))
    // every chunk of the batch is judged by its own record, and one that does not count ends the render
    expect(loop).toContain('const v = judge(part.what, c)')
    expect(loop).toContain('It is not taken a second time, and what the tool rejected is listed in')
    // the room is asked again before each encode
    expect(render).toContain('const noRoom = encodeGuard()')
    expect(text).toContain('Before the first frame of every part it draws, the tool reads the card, its driver and the browser from the machine again')
  })

  // M6 c
  it('gives a last line and a report to a worker that died and to a word that hangs', () => {
    expect(L.testSwitches('short-limit=2').stop).toBe(2)
    expect(L.testSwitches('').stop).toBe(0)
    expect(() => L.testSwitches('short-limit=0')).toThrow()
    expect(tool).toContain('const SHORT_SECONDS = 540')
    expect(Number(/const WATCH_SECONDS = (\d+)/.exec(tool)?.[1])).toBeLessThan(600)
    expect(Number(/const SHORT_SECONDS = (\d+)/.exec(tool)?.[1])).toBeLessThan(600)
    // a word in the foreground that has not ended inside the limit is ended with a report and a FAIL
    expect(tool).toContain('const limit = T.stop > 0 ? T.stop : SHORT_SECONDS')
    expect(tool).toMatch(/const why = `"\$\{cmd\}" did not end within /)
    expect(tool).toMatch(/deathReport\(cmd, why, \{ died: false, lines: ctx\.lines \}\)/)
    // a worker that never started, that could not be started, or that could not be told for sure leaves a FAIL with the report's path
    expect(tool.match(/end\('FAIL', why, await deathReport\(cmd, why/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
    // a worker that is gone leaves one too, whether the line was following it or found it gone at its start. Order
    // 430 c: and where the process under its number went between two looks, or is shown to be another one before
    // the line says that the work is alive
    expect(tool.match(/await stopEnd\(cmd, job, 'gone'\)/g)?.length ?? 0).toBe(4)
    // order 430 c: the silence is said as an end only after the process was looked at and found gone
    expect(tool).toContain("if (closed.is === 'ended') await stopEnd(cmd, job, 'silent', minutes)")
    // order 396: every stop is recorded on one road, the one that work which ended itself for standing still goes too
    expect(tool).toContain('const stop = await stopRecord(cmd, job, how, { minutes })')
    expect(tool).toContain("end('FAIL', stop.why, stop.where)")
    expect(tool).toContain("const where = await deathReport(cmd, v.why, how === 'still' ?")
    expect(tool).not.toContain('carrying on from there')
    expect(tool).not.toContain('it is ended and started again')
    const death = tool.slice(tool.indexOf('async function deathReport('), tool.indexOf('async function deathReport(') + 2600)
    expect(death).toContain('ENDED WITHOUT A REPORT OF ITS OWN')
    expect(death).toContain("label: 'THE REPORT'")
    expect(death).toMatch(/died/)
    // the status word knows a word that died from one that failed: its line is run once more
    const at = (state: string, n: number, over: Record<string, unknown> = {}) => ({ state, why: 'x', engineHash: E, time: new Date(Date.UTC(2026, 10, 28, 10, n)).toISOString(), ...over })
    const base = { packages: true, engineHere: E, engineBuilt: E }
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('FAIL', 2, { died: true }) } })).toMatchObject({ stage: 'doctor', next: 'node tools/handoff.mjs doctor' })
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('FAIL', 2) } })).toMatchObject({ stage: 'doctor', next: '' })
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('FAIL', 3, { died: true }) } })).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    expect(L.statusPlan({ ...base, ended: { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3), render: at('FAIL', 4, { died: true }) } })).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(text).toContain('Every start of the tool ends with one last line, `RUNNING:`, `PASS:` or `FAIL:`, inside ten minutes')
    expect(text).toContain('has not ended after 9 minutes ends itself with `FAIL: "<word>" did not end within 9 minutes ...`')
  })

  // S10, R2, R3
  it('says every stop of a word as a FAIL of its own, counts the stops in a row itself, and names no line after the last', () => {
    const line = 'node tools/handoff.mjs test'
    const first = A.stopVerdict({ cmd: 'test', stops: 1, how: 'gone', line })
    expect(first.again).toBe(true)
    expect(first.why).toContain('"test" was stopped before it ended')
    expect(first.why).toContain(`Run the same line again and it carries on: ${line}`)
    // the test, the setup and the check are run once more and no more
    for (const cmd of ['setup', 'test', 'check']) {
      const second = A.stopVerdict({ cmd, stops: 2, how: 'gone', line })
      expect(second.again).toBe(false)
      expect(second.why).toContain(`"${cmd}" was stopped before it ended`)
      expect(second.why).toContain('This is stop 2 in a row')
      expect(second.why).toContain('Do not run the line again: stop and give Brandon the report')
      expect(second.why).not.toContain('Run the same line again')
    }
    // a render carries on after every stop that came after more frames, and not after two stops with none between
    expect(A.stopVerdict({ cmd: 'render', stops: 5, how: 'gone', line, made: true }).again).toBe(true)
    expect(A.stopVerdict({ cmd: 'render', stops: 1, how: 'gone', line, made: false }).again).toBe(true)
    const stuck = A.stopVerdict({ cmd: 'render', stops: 2, how: 'gone', line, made: false })
    expect(stuck.again).toBe(false)
    expect(stuck.why).toContain('no more frames were done since the stop before')
    // an upload is sent up to two more times
    expect(A.stopVerdict({ cmd: 'upload', stops: 2, how: 'gone', line }).again).toBe(true)
    expect(A.stopVerdict({ cmd: 'upload', stops: 3, how: 'gone', line }).again).toBe(false)
    // work that gave no sign and was ended by the line is a stop like the others, and says how it came
    const silent = A.stopVerdict({ cmd: 'check', stops: 1, how: 'silent', minutes: 16, line })
    expect(silent.why).toContain('"check" was stopped before it ended: it gave no sign of life for 16 min and was ended here')
    // the line counts: the count is carried into the next start, two lines that follow one work count one stop,
    // and frames done are counted on disk at the stop (order 418 a), not read from the last heartbeat of the work
    const stopEnd = tool.slice(tool.indexOf('async function stopEnd('), tool.indexOf('async function foreground('))
    expect(stopEnd).toContain('const stops = (job.stops ?? 0) + 1')
    expect(stopEnd).toContain("onRecord?.id === job.id && onRecord.state === 'stopped'")
    expect(stopEnd).toContain('const done = await framesAtStop(cmd, lying)')
    expect(stopEnd).not.toContain('beat.framesDone')
    expect(stopEnd).toContain('final: !v.again')
    expect(tool).toContain("const carried = job?.cmd === cmd && job.state === 'stopped' && job.stops ? { stops: job.stops, doneBefore: job.doneBefore ?? null } : {}")
    expect(tool).toContain('startWorker(cmd, carried)')
    // a line that sees the work gone takes the record on disk before it says so: another start is not marked as stopped
    expect(tool).toContain("if (job.id !== dead || job.state !== 'running' || X.alive(job.pid)) continue")
    // work whose record names another start by now ends itself and leaves the record alone
    expect(tool).toContain('if (onRecord?.id && onRecord.id !== id) {')
    expect(tool).toContain('if (!ownRecord?.id || ownRecord.id === id) writeJson(jobFile(),')
    // the status word names no line for a word that was stopped as often as it may be
    const at = (state: string, n: number, over: Record<string, unknown> = {}) => ({ state, why: 'x', engineHash: E, time: new Date(Date.UTC(2026, 10, 28, 10, n)).toISOString(), ...over })
    const base = { packages: true, engineHere: E, engineBuilt: E }
    const ended = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('FAIL', 3, { died: true }) }
    expect(L.statusPlan({ ...base, ended, job: { cmd: 'test', state: 'stopped', alive: false, stops: 1, final: false } })).toMatchObject({ stage: 'test', next: line })
    const last = L.statusPlan({ ...base, ended, job: { cmd: 'test', state: 'stopped', alive: false, stops: 2, final: true } })
    expect(last).toMatchObject({ stage: 'test', next: '' })
    expect(last.why).toContain('was stopped 2 times in a row')
    expect(last.why).toContain('Stop and give Brandon the report')
    // the file says the same: the sentence that ends a word's line for good, and that it rules
    expect(md).toContain('Do not run the line again: stop and give Brandon the report')
  })
  it('says in one LOOK line each that the Desktop lies in a cloud folder and that Windows waits for a restart', () => {
    const one = A.desktopInCloud({ platform: 'win32', desktop: 'C:\\Users\\b\\OneDrive\\Desktop', env: { OneDrive: 'C:\\Users\\b\\OneDrive' } })
    expect(one).toContain('the Desktop of this machine is inside OneDrive (C:\\Users\\b\\OneDrive\\Desktop)')
    // known by its name too, where the variable is not set, and with the name of a firm behind it
    expect(A.desktopInCloud({ platform: 'win32', desktop: 'D:\\Users\\b\\OneDrive - Contoso\\Desktop', env: {} })).toContain('is inside OneDrive')
    expect(A.desktopInCloud({ platform: 'win32', desktop: 'C:\\Users\\b\\Desktop', env: { OneDrive: 'C:\\Users\\b\\OneDrive' } })).toBe('')
    expect(A.desktopInCloud({ platform: 'win32', desktop: 'C:\\Users\\b\\OneDriveBackup\\Desktop', env: { OneDrive: 'C:\\Users\\b\\OneDrive' } })).toBe('')
    expect(A.desktopInCloud({ platform: 'darwin', desktop: '/Users/b/Desktop', icloudDesktop: true })).toContain('the Desktop of this Mac is kept in iCloud Drive (/Users/b/Desktop)')
    expect(A.desktopInCloud({ platform: 'darwin', desktop: '/Users/b/Desktop', icloudDesktop: false })).toBe('')
    expect(A.desktopInCloud({ platform: 'linux', desktop: '/home/b/Desktop' })).toBe('')
    expect(A.longRunLines({ cloud: one })).toEqual([{ kind: 'cloud', text: one }])
    const restart = A.longRunLines({ pendingRestart: 'Windows Update has installed something that needs one' })
    expect(restart).toHaveLength(1)
    expect(restart[0]).toMatchObject({ kind: 'restart' })
    expect(restart[0].text).toContain('Windows waits for a restart (Windows Update has installed something that needs one). A restart in the middle stops the render')
    // the doctor reads both and changes nothing: the two marks of Windows, read with Test-Path alone
    expect(work).toContain('WindowsUpdate\\\\Auto Update\\\\RebootRequired')
    expect(work).toContain('Component Based Servicing\\\\RebootPending')
    const script = work.slice(work.indexOf('const RESTART_SCRIPT = `'), work.indexOf('export function pendingRestart()'))
    expect(script).not.toMatch(/Set-|Remove-|New-Item|Restart-/)
    if (process.platform !== 'win32') expect(Work.pendingRestart()).toEqual({ read: false, why: '', said: 'not read on this system (the tool reads it on Windows alone)' })
    expect(work).toContain('for (const l of out.longRun) look.push(l.text)')
    for (const line of ['`Windows waits for a restart ...`', '`the Desktop of this machine is inside OneDrive ...`', '`this machine runs on its battery now ...`', "`the version of the card's driver could not be read ...`"]) expect(text, line).toContain(line)
  })

  it('has in the file a row with one named act for every refusal of the approve word and of the guards', () => {
    const render = md.slice(md.indexOf("### 2.2 Brandon's yes, then the render"), md.indexOf('### 2.3 Check the four files'))
    const upload = md.slice(md.indexOf('### 2.5 Send the files'), md.indexOf('### 2.6 Clean up'))
    expect(render).toContain('```\nnode tools/handoff.mjs approve render <his words>\n```')
    expect(upload).toContain('```\nnode tools/handoff.mjs approve upload <his words>\n```')
    // the approve line stands above the line it opens
    expect(render.indexOf('node tools/handoff.mjs approve render <his words>')).toBeLessThan(render.indexOf('```\nnode tools/handoff.mjs render\n```'))
    expect(upload.indexOf('node tools/handoff.mjs approve upload <his words>')).toBeLessThan(upload.indexOf('```\nnode tools/handoff.mjs upload\n```'))
    for (const row of [
      '| `this is new since the test, and the report Brandon read does not say it: ...` |',
      "| `the build changed since the test: run step 1's test again, give Brandon its report, stop` |",
      '| `the full render is not approved on this machine ...` |',
      '| `the full render is not started: ...`',
      '| `the chunk ... that was just drawn is not taken: ...` | stop and report. Do not run the render line again |',
      '| `Chrome is now version ...: the browser was updated` |',
    ]) expect(render, row).toContain(row)
    for (const row of ['| `the four files are not delivered to the Desktop yet ...` |', '| `the upload is not approved on this machine ...` |', '| `the upload is not started, and nothing is sent: ...`']) expect(upload, row).toContain(row)
    // every sentence the rows quote is one the tool can say
    const rules = fs.readFileSync(rel('tools', 'lib', 'handoff-approve.mjs'), 'utf8')
    for (const said of ['the full render is not approved on this machine', 'the full render is not started: ', 'the upload is not approved on this machine', 'the upload is not started, and nothing is sent', 'the four files are not delivered to the Desktop yet']) expect(rules, said).toContain(said)
    expect(work).toContain('that was just drawn is not taken')
    // no row of these tables is without an act
    for (const table of [render, upload]) {
      const rows = table.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| ---') && !l.startsWith('| the FAIL says'))
      expect(rows.length).toBeGreaterThan(8)
      for (const r of rows) expect(r.split(' | ')[1]?.replace(/\|\s*$/, '').trim().length ?? 0, r).toBeGreaterThan(12)
    }
    // the rules of the agent name the one place where a line is not run as written
    expect(text).toContain('Two lines hold the place `<his words>`, the approve lines of 2.2 and 2.5')
    // the approve line is in the Mac part too, above the line it opens
    const mac = md.slice(md.indexOf('## macOS: the fallback'))
    expect(mac.indexOf('node tools/handoff.mjs approve render <his words>')).toBeLessThan(mac.indexOf('node tools/handoff.mjs render\n'))
    expect(mac.indexOf('node tools/handoff.mjs approve upload <his words>')).toBeLessThan(mac.indexOf('node tools/handoff.mjs upload\n'))
  })
})

describe('order 312, the join: the two parts on one head, and a run that nobody can read as a pass by its colour', () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const text = md.replace(/\s+/g, ' ')
  const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
  const yml = fs.readFileSync(rel('.github', 'workflows', 'handoff-proof.yml'), 'utf8')
  const help = (f: string) => rel('.github', 'handoff-proof', f)
  const src = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8')

  // what stands in the way of "every job ends green, and each carries a verdict that always runs"
  const greenProblems = (workflow: string): string[] => {
    const problems: string[] = []
    const code = workflow.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
    const jobsAt = code.indexOf('\njobs:\n')
    const parts = code.slice(jobsAt + 7).split(/\n(?=  [a-z][a-z-]*:\n)/)
    const jobs = parts.map((p) => ({ id: p.match(/^\s*([a-z][a-z-]*):/)![1], body: p }))
    if (jobs.length < 3) problems.push('fewer than three jobs were read')
    const stepsOf = (body: string) => body.slice(body.indexOf('\n    steps:\n')).split(/\n(?=      - name: )/).slice(1)
    for (const j of jobs) {
      const steps = stepsOf(j.body)
      if (!steps.length) problems.push(`${j.id}: no steps were read`)
      // a step that can end its job red: one without continue-on-error: true
      for (const st of steps) if (!/\n        continue-on-error: true\n/.test(st + '\n')) problems.push(`${j.id}: the step "${st.match(/- name: (.*)/)![1]}" can end its job red`)
      const verdict = steps.filter((st) => /^      - name: the verdict\b/.test(st) && /verdicts?\.mjs/.test(st))
      if (verdict.length !== 1) problems.push(`${j.id}: ${verdict.length} verdict steps`)
      for (const v of verdict) if (!/\n        if: always\(\)/.test(v)) problems.push(`${j.id}: its verdict step does not always run`)
      if (/fail-fast: true/.test(j.body)) problems.push(`${j.id}: one job can cancel the others`)
    }
    const last = jobs.at(-1)!
    const needs = (last.body.match(/\n    needs: \[([^\]]*)\]/)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean).sort()
    const others = jobs.slice(0, -1).map((j) => j.id).sort()
    if (JSON.stringify(needs) !== JSON.stringify(others)) problems.push(`the last job needs [${needs}] and the other jobs are [${others}]`)
    if (!/\n    if: always\(\)\n/.test(last.body)) problems.push('the last job does not always run')
    if (!/verdicts\.mjs/.test(last.body)) problems.push('the last job does not gather the verdicts')
    // the table names every job that writes a verdict: the ids of the matrix and the job of the upload's own test
    const ids = [...code.matchAll(/\n          - id: ([a-z0-9-]+)/g)].map((m) => m[1])
    const named = [...code.matchAll(/\n    name: ([a-z0-9-]+)\n/g)].map((m) => m[1])
    const listed = (last.body.match(/\n      PROOF_JOBS: (.*)/)?.[1] ?? '').split(',').map((s) => s.trim())
    if (JSON.stringify(listed) !== JSON.stringify([...ids, ...named])) problems.push(`the table lists [${listed}] and the jobs are [${[...ids, ...named]}]`)
    if (!/fail-fast: false/.test(code)) problems.push('fail-fast is not false')
    return problems
  }

  it('keeps every job of the proof green, gives each a verdict step that always runs, and lets the last job need all the others', () => {
    expect(greenProblems(yml)).toEqual([])
    // the same reading fails on a workflow without the mend, in each of the three ways the ruling names
    const noAlways = yml.replace("      - name: the verdict\n        if: always()\n", '      - name: the verdict\n')
    expect(noAlways).not.toBe(yml)
    expect(greenProblems(noAlways).join(' | ')).toContain('upload-test: its verdict step does not always run')
    const noVerdict = yml.replace('verdict.mjs" "$RUNNER_TEMP/proof-out" windows-upload-test upload-test', 'after.mjs" "$RUNNER_TEMP/proof-out" last')
    expect(greenProblems(noVerdict).join(' | ')).toContain('upload-test: 0 verdict steps')
    const needsOne = yml.replace('needs: [proof, upload-test]', 'needs: [proof]')
    expect(greenProblems(needsOne).join(' | ')).toContain('the last job needs [proof] and the other jobs are [proof,upload-test]')
    const red = yml.replace("        if: always() && env.PROOF_LEFT_OUT != 'true'\n        continue-on-error: true\n        shell: bash\n        run: |\n          node \"$GITHUB_WORKSPACE/_proof/.github/handoff-proof/after.mjs\"", "        if: always() && env.PROOF_LEFT_OUT != 'true'\n        shell: bash\n        run: |\n          node \"$GITHUB_WORKSPACE/_proof/.github/handoff-proof/after.mjs\"")
    expect(red).not.toBe(yml)
    expect(greenProblems(red).join(' | ')).toContain('proof: the step "the verdict" can end its job red')
    const oneLess = yml.replace('PROOF_JOBS: windows-powershell-small,', 'PROOF_JOBS: ')
    expect(greenProblems(oneLess).join(' | ')).toContain('the table lists')
    // the words above the jobs say what a green run means
    expect(yml).toContain('# Every job ends green whatever happens, the last one too: a red run sends a mail. So a green run means only that')
    expect(yml).not.toMatch(/job ends red|decides the job/)
  })

  it('gathers the verdicts into one table: a missing or broken verdict is a row NOT RUN, never a PASS', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff verdicts '))
    try {
      const put = (job: string, body: string) => {
        fs.mkdirSync(path.join(dir, `verdict-${job}`))
        fs.writeFileSync(path.join(dir, `verdict-${job}`, 'verdict.txt'), body)
      }
      put('one', '===== VERDICT of one =====\n\nVERDICT: PASS, MEASURED 24 lines ran as wanted\n===== END OF VERDICT of one =====\n')
      put('two', '===== VERDICT of two =====\n\nVERDICT: FAIL, MEASURED 2 problems:\n  - test: exit code 1, wanted 0 | and a bar\n  - a second one\n===== END OF VERDICT of two =====\n')
      // cut off before its end, and the verdict of another job under this job's name
      put('four', '===== VERDICT of four =====\n\nVERDICT: PASS, MEASURED 3 lines ran as wanted\n')
      put('five', '===== VERDICT of one =====\n\nVERDICT: PASS, MEASURED 24 lines ran as wanted\n===== END OF VERDICT of one =====\n')
      const table = path.join(dir, 'out', 'verdicts.md')
      const summary = path.join(dir, 'summary.md')
      const r = spawnSync(process.execPath, [help('verdicts.mjs'), dir, 'one,two,three,four,five', table], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } })
      expect(r.status).toBe(0)
      const out = r.stdout.split('\n')
      expect(out[0]).toBe('A green run means only that the machines ran. The verdict is this table.')
      expect(out).toContain('MEASURED by the verdict of each job: 1 PASS, 1 FAIL, 3 NOT RUN, of 5 jobs.')
      expect(out).toContain('| one | PASS | MEASURED 24 lines ran as wanted |')
      expect(out).toContain('| two | FAIL | test: exit code 1, wanted 0 / and a bar |')
      expect(out).toContain('| three | NOT RUN | no verdict was written |')
      expect(out).toContain('| four | NOT RUN | its verdict is not whole or is of another job |')
      expect(out).toContain('| five | NOT RUN | its verdict is not whole or is of another job |')
      // the same table is in the file for the artifact and in the summary of the run
      for (const f of [table, summary]) expect(fs.readFileSync(f, 'utf8'), f).toContain('| two | FAIL | test: exit code 1, wanted 0 / and a bar |')
      // with no verdict at all every row is NOT RUN and the program still ends with 0
      const none = spawnSync(process.execPath, [help('verdicts.mjs'), path.join(dir, 'nothing here'), 'one,two'], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } })
      expect(none.status).toBe(0)
      expect(none.stdout).toContain('0 PASS, 0 FAIL, 2 NOT RUN, of 2 jobs.')
      expect(none.stdout).not.toMatch(/\| PASS \|/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes PASS or FAIL with the first failing line into the summary of the job, and wants the note of the other browser', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff verdict '))
    try {
      const run = (mode: string, notes = '') => {
        const out = fs.mkdtempSync(path.join(dir, 'job '))
        if (notes) fs.writeFileSync(path.join(out, 'notes.txt'), notes)
        const r = spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: mode, GITHUB_STEP_SUMMARY: path.join(out, 'summary.md') } })
        return { status: r.status, summary: fs.readFileSync(path.join(out, 'summary.md'), 'utf8'), verdict: fs.readFileSync(path.join(out, 'verdict.txt'), 'utf8'), log: r.stdout }
      }
      const small = run('small')
      expect(small.summary.split('\n')[0]).toMatch(/^### job-x: FAIL\. The first failing line: \S/)
      expect(small.summary).toContain('A green job means only that the machine ran. The verdict is this.')
      expect(small.summary).toContain('===== END OF VERDICT of job-x =====')
      expect(small.log).toContain('VERDICT: FAIL')
      const want = "the other browser: no note says that a browser that is not the handoff's own outlived the sweep"
      for (const mode of ['small', 'uhd']) expect(run(mode).verdict, mode).toContain(want)
      // the note of a pass takes that problem away, a note of a problem is a problem of its own
      expect(run('small', 'the other browser: PASS on win32. MEASURED: made up for this test\n').verdict).not.toContain(want)
      expect(run('small', 'PROBLEM: the other browser: the other browser does not answer any more\n').verdict).toContain('  - the other browser: the other browser does not answer any more')
      // the installs, the shader list and the upload's own test start no browser of the film
      for (const mode of ['installs', 'shaders', 'upload']) expect(run(mode).verdict, mode).not.toContain('the other browser')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('runs the check of the other browser in both flows after the doctor, in the clone whose path holds a space', () => {
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1')
    expect(sh).toContain('line doctor 0 doctor\n\n# A browser that is not the handoff\'s own outlives the handoff\'s sweep')
    expect(sh).toContain('note "$(node "$HELP/other-browser.mjs" . "$PROOF_OUT/other-browser.txt")"')
    expect(ps.replace(/\r\n/g, '\n')).toContain("Line 'doctor' '0' 'doctor'\n\n# A browser that is not the handoff's own outlives the handoff's sweep")
    expect(ps).toContain("Note ((node (Join-Path $Help 'other-browser.mjs') . (Join-Path $env:PROOF_OUT 'other-browser.txt')) -join ' ')")
    for (const f of [sh, ps]) expect(f.indexOf('other-browser.mjs')).toBeLessThan(f.indexOf('test-fails'))
    // the clone of the proof lies in a folder with a space, and the check says whether its path holds one
    expect(sh).toMatch(/render proof/)
    expect(ps).toMatch(/render proof/)
    const check = src('.github', 'handoff-proof', 'other-browser.mjs')
    // the sweep runs before the handoff's own browser is started, and after it is started and recorded
    expect(check.match(/X\.stopLeftBrowsers\(work\)/g)!.length).toBeGreaterThanOrEqual(3)
    expect(check.indexOf('X.stopLeftBrowsers(work)')).toBeLessThan(check.indexOf("// 3. the handoff's own browser"))
    expect(check).toContain('the other browser has the same start token after that sweep')
    expect(check).toContain("the other browser's profile lies outside the clone's own profile root")
    expect(check).toMatch(/the clone's path holds (a|no) space|its path holds/)
    expect(check).toContain('PROBLEM: the other browser: ')
  })

  it('433 3, the verdict of a small job and of a 3840 job wants the note of the Chrome that does not close: no note is a problem, the note of a pass takes it away, a note of a problem is a problem of its own, and the note of the other browser does not stand for it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff verdict '))
    try {
      const run = (mode: string, notes = '') => {
        const out = fs.mkdtempSync(path.join(dir, 'job '))
        if (notes) fs.writeFileSync(path.join(out, 'notes.txt'), notes)
        spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: mode, GITHUB_STEP_SUMMARY: path.join(out, 'summary.md') } })
        return fs.readFileSync(path.join(out, 'verdict.txt'), 'utf8')
      }
      const want = "  - the Chrome that does not close: no note says that the tool ended it itself and that the library's forced path was never reached"
      for (const mode of ['small', 'uhd']) expect(run(mode), mode).toContain(want)
      expect(run('small', 'the Chrome that does not close: PASS on win32. MEASURED: made up for this test\n')).not.toContain(want)
      const reached = "the Chrome that does not close: through the seam: the library's forced path was reached (the stand-in wrote down: taskkill /pid 4242 /T /F)"
      const bad = run('small', `PROBLEM: ${reached}\n`)
      expect(bad).toContain(`  - ${reached}`)
      expect(bad).toContain(want)
      expect(run('small', 'the other browser: PASS on win32. MEASURED: made up for this test\n')).toContain(want)
      // the installs, the shader list and the upload's own test do not reach the place where the flows run it
      for (const mode of ['installs', 'shaders', 'upload']) expect(run(mode), mode).not.toContain('the Chrome that does not close')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('433 3, both flows run the check of the Chrome that does not close after the check of the other browser and before the first short test, as a note and as no line of the handoff file; the check has a control with the library alone, and the lines of the flows that end a process of the proof by its number are as they were', () => {
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1').replace(/\r\n/g, '\n')
    expect(sh).toContain('\nnote "$(node "$HELP/chrome-stays.mjs" . "$PROOF_OUT/chrome-stays.txt")"\n')
    expect(ps).toContain("\nNote ((node (Join-Path $Help 'chrome-stays.mjs') . (Join-Path $env:PROOF_OUT 'chrome-stays.txt')) -join ' ')\n")
    for (const f of [sh, ps]) {
      expect(f.indexOf("other-browser.mjs")).toBeGreaterThan(0)
      expect(f.indexOf('other-browser.txt')).toBeLessThan(f.indexOf('chrome-stays.mjs'))
      expect(f.indexOf('chrome-stays.txt')).toBeLessThan(f.indexOf('test-fails'))
    }
    // the lines of the proof's own scripts that end a process by its number (order 430, point 5) are as they were
    expect(ps).toContain('\n  taskkill /PID $Job.pid /T /F\n')
    expect(sh).toContain('\n    [ -n "$WINPID" ] && MSYS_NO_PATHCONV=1 taskkill /PID "$WINPID" /F > /dev/null 2>&1\n')
    expect(sh).toContain('\n    MSYS_NO_PATHCONV=1 taskkill /PID "$PID" /F\n')
    const check = src('.github', 'handoff-proof', 'chrome-stays.mjs')
    // the stand-in stands in front of both calls of the forced path, and the control wants the one call written down
    expect(check).toContain("\"  if (typeof pid === 'number' && pid < 0) fs.appendFileSync(rec, 'group ' + pid + ' ' + sig + '\\\\n')\",")
    expect(check).toContain("\"  if (/^taskkill /i.test(String(file))) fs.appendFileSync(rec, file + '\\\\n')\",")
    expect(check).toContain('const wanted = WIN ? `taskkill /pid ${c.pid} /T /F` : `group -${c.pid} SIGKILL`')
    expect(check.indexOf("run('control', { deaf: true, how: 'close', seam: false })")).toBeGreaterThan(0)
    expect(check.indexOf("run('control', { deaf: true, how: 'close', seam: false })")).toBeLessThan(check.indexOf("run('close', { deaf: true, how: 'close', seam: true })"))
    // through the seam: the variable the handoff sets, and the tool's own launch
    expect(check).toContain('if (seam) env[P.PROFILE_ENV] = root')
    expect(check).toContain("\"const { launch } = await import(pathToFileURL(path.join(clone, 'tools', 'lib', 'browser.mjs')).href)\",")
    expect(check).toContain('PROBLEM: the Chrome that does not close: ')
    expect(src('.github', 'handoff-proof', 'README.md')).toContain('| `chrome-stays.mjs` | opens a Chrome as every tool under the handoff does')
    expect(src('RENDER-ON-YOUR-PC.md')).not.toContain('chrome-stays')
  })

  it('follows a word that answers RUNNING, as the file says: no row of the proof asks long work for its refusal in one call', () => {
    // run 46161915190, job windows-gitbash-small: the render line without a yes answered RUNNING first, because it
    // reads the machine and opens the page before it can refuse, and the row had asked for the refusal in one call
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1').replace(/\r\n/g, '\n')
    const onceOf = (flow: string, shell: 'sh' | 'ps') => flow.split('\n').filter((l) => !/^\s*#/.test(l)).flatMap((l) => {
      const m = shell === 'sh' ? /ONCE=1 line "?([$\w-]+)"? (\S+) (\S+)/.exec(l) : /Line '([\w-]+)' '(\w+)' '([\w-]+)'.* -Once\b/.exec(l)
      return m ? [{ name: m[1], want: m[2], word: m[3] }] : []
    })
    // the words that do their work inside the line itself answer in one call; long work is asked once only for
    // the first call of the render, which is wanted to come back RUNNING
    const inOneCall = (r: { want: string; word: string }) => ['status', 'doctor'].includes(r.word) || (r.word === 'render' && r.want === '3')
    for (const [flow, shell] of [[sh, 'sh'], [ps, 'ps']] as const) {
      const once = onceOf(flow, shell)
      expect(once.length, `rows asked once in the ${shell} flow`).toBeGreaterThanOrEqual(4)
      expect(once.filter((r) => !inOneCall(r)).map((r) => r.name)).toEqual([])
    }
    expect(sh).toContain("\n    line render-refuses-unapproved 1 render 'the full render is not approved on this machine'\n")
    expect(ps).toContain("\n    Line 'render-refuses-unapproved' '1' 'render' 'the full render is not approved on this machine'\n")
    // the row as it stood in that run is found by the same reading
    const old = onceOf("    ONCE=1 line render-refuses-unapproved 1 render 'the full render is not approved on this machine'", 'sh')
    expect(old.filter((r) => !inOneCall(r)).map((r) => r.name)).toEqual(['render-refuses-unapproved'])
    const oldPs = onceOf("    Line 'render-refuses-unapproved' '1' 'render' 'the full render is not approved on this machine' -Once", 'ps')
    expect(oldPs.filter((r) => !inOneCall(r)).map((r) => r.name)).toEqual(['render-refuses-unapproved'])
    // and the tool does read the machine before it holds the yes against the build
    const work = src('tools', 'lib', 'handoff-work.mjs')
    // (order 410, MUST 9: the refusals of the render that come before anything is drawn are one function, the
    // guard, which stands right before the render and is handed the doctor by it)
    const full = work.slice(work.indexOf('export async function renderGuard(ctx'))
    for (const read of ['const doc = await see(mode)', 'await renderGuard(ctx, { see: () => doctor(ctx) })']) {
      expect(full.indexOf(read), read).toBeGreaterThan(0)
      expect(full.indexOf(read), read).toBeLessThan(full.indexOf('A.renderApprovalProblems('))
    }
  })

  it('ends what a stopped word left only by a record with a start token, never by a bare process number', async () => {
    const P = await import('../tools/lib/handoff-processes.mjs')
    // the worker's restart call, the short word's watchdog and the sweep all pass a record. Order 430 c: to the one
    // road that reads who lives under the number before the end is sent, and looks until the process is gone
    expect(tool).not.toMatch(/killTree\(/)
    expect(tool).not.toMatch(/stopVerifiedProcess\(/)
    const calls = [...tool.matchAll(/endRecorded\(([^)]*)\)/g)].map((m) => m[1])
    expect(calls.sort()).toEqual(['{ pid: job.pid, started: job.processStart ?? null }'])
    // order 410, MUST 1: the sweep ends the tool of a record with all that it had started, by the one road of trees
    expect([...tool.matchAll(/endRecordedTree\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['child, { spare }'])
    const watchdog = tool.slice(tool.indexOf('if (!LONG.includes(cmd)) {'), tool.indexOf('}, limit * 1000).unref()'))
    expect(watchdog).toContain('left = sweepLeftovers(ctx)')
    const swept = tool.slice(tool.indexOf('function sweepLeftovers(ctx) {'), tool.indexOf('const jobWho = '))
    expect(swept).toContain("const kids = readOr(file('children.json'), [])")
    expect(swept).toContain('const tree = endRecordedTree(child, { spare })')
    expect(swept).toContain('const r = tree.root')
    expect(swept).toContain('const browsers = sweepBrowsers(ctx.H, ')
    // a live process of this test: a bare number and a wrong start token end nothing; its own token ends it
    const child = spawnSync(process.execPath, ['-e', 'const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid)'], { encoding: 'utf8' })
    const pid = Number(child.stdout.trim())
    const lives = () => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    try {
      expect(pid).toBeGreaterThan(0)
      expect(lives()).toBe(true)
      expect(P.stopVerifiedProcess(pid as never)).toBe(false)
      expect(P.stopVerifiedProcess({ pid })).toBe(false)
      expect(P.stopVerifiedProcess({ pid, started: 'another start' })).toBe(false)
      expect(lives()).toBe(true)
      const started = P.processStart(pid)
      expect(typeof started).toBe('string')
      expect(P.stopVerifiedProcess({ pid, started })).toBe(true)
    } finally {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
  })

  it('gives PowerShell half a minute to read a process on a machine that draws with all it has', async () => {
    const P = await import('../tools/lib/handoff-processes.mjs')
    expect(P.WINDOWS_PROCESS_MS).toBe(30000)
    const code = src('tools', 'lib', 'handoff-processes.mjs')
    const at = code.indexOf('function windowsProcess(script) {')
    expect(code.slice(at, at + 600)).toContain('timeout: WINDOWS_PROCESS_MS')
    expect(code.slice(at, at + 600)).not.toMatch(/timeout: \d/)
  })

  it("says in the block of the upload yes what the draft is named by and what the records can still name, and sends no record of Brandon's yes", async () => {
    const R = await import('../tools/lib/handoff-record-privacy.mjs')
    const block = A.uploadApproval({ words: 'yes send them', time: '2026-11-28T10:00:00.000Z', repo: { owner: 'o', name: 'n', slug: 'o/n' }, isPrivate: true, files: [{ kind: 'film-a', name: 'a.mp4', bytes: 10, sha256: SHA('a') }], deliverTime: '2026-11-28T09:00:00.000Z' }).lines
    expect(block).toContain('  the draft is named by the day, the engine, the platform and the graphics card when it is known, not by the name of this computer')
    expect(block).toContain('  the records can still name the computer, the card, its driver, the browser and folders outside the home folder')
    expect(block).toContain("  in the records the home folder is written as ~, and the records of Brandon's yes stay on this machine and are not sent")
    // the records of his yes, and the report and the job of the approve word, are in no zip that is sent
    for (const name of [A.APPROVAL_FILES.render, A.APPROVAL_FILES.upload, A.APPROVAL_FILES.asked, 'job-approve.json', 'report-approve.txt', `handoff/${A.APPROVAL_FILES.upload}`]) expect(R.privateRecord(name), name).toBe(true)
    for (const name of ['report-test.txt', 'report-render.txt', 'upload.json', A.APPROVAL_FILES.ledger]) expect(R.privateRecord(name), name).toBe(false)
    // the name of the draft holds the platform and the card, never the name of the computer
    expect(R.releaseMachine({ platform: 'win32', cards: [{ name: 'NVIDIA GeForce RTX 5080' }], renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0, D3D11)' })).toBe('Windows NVIDIA GeForce RTX 5080')
    expect(R.releaseMachine({ platform: 'win32', cards: [{ name: 'NVIDIA GeForce RTX 5080' }], renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0, D3D11)' })).not.toContain(os.hostname() || 'no name')
    // the file asks Brandon with the same facts, and says that his yes is in no file that is sent
    expect(text).toContain('Its name and description use the platform and the graphics card when known, not the computer name.')
    expect(text).toContain('The records can still name the computer, card, driver, browser and folders outside your home.')
    expect(text).toContain('The record of his yes stays on this computer: it is in no file that is sent.')
  })

  it("holds the second builder's passages in the file with the tool's own lines, letter for letter", () => {
    const work = src('tools', 'lib', 'handoff-work.mjs')
    const up = src('tools', 'lib', 'handoff-upload.mjs')
    const owned = src('tools', 'lib', 'handoff-owned-files.mjs')
    const shot = src('tools', 'lib', 'handoff-screenshot.mjs')
    // a sentence the file quotes is one the tool can say: each is in the file and in the source that prints it
    for (const [said, source] of [
      ['left by the handoff', tool],
      ['alone: it has other or changed files', owned],
      ['It contains other or changed files', work],
      ['the release read back is not what was sent (', up],
      ['the earlier draft has an old or changed name or description. It is left alone and nothing is sent', up],
      ['does not match the last delivery by SHA-256, so the work files stay. Run the delivery again', work],
      ['the last delivery does not name all the checked files', work],
      ['nothing is deleted before the delivery has passed', work],
      ['the stamp is older than the plan and must be made again by the remote team', work],
      ["screenshot: against the loop film's first frame", shot],
      ['dB in luma (brightness)', shot],
    ] as const) {
      expect(text, said).toContain(said)
      expect(source, said).toContain(said)
    }
    // the PASS of the upload: the file quotes its beginning, and the tool's line goes on with what was measured
    expect(text).toContain('Good: `PASS: the draft release "..." holds the files`.')
    expect(up).toContain('holds the files. MEASURED: all ${wanted.length} were downloaded and their SHA-256 sums matched: ${release.html_url}')
    expect(text).not.toContain('named for the day, the engine hash and this machine')
    expect(text).not.toContain('each read back by its name, its bytes and its sum')
    // the row of the screenshot keeps the drawn work and does not call the render bad
    const check = md.slice(md.indexOf('### 2.3 Check the four files'), md.indexOf('### 2.4 '))
    const row = check.split('\n').find((l) => l.startsWith('| ') && l.includes("`screenshot: against the loop film's first frame is MEASURED: ... dB in luma (brightness)`"))!
    expect(row).toBeTruthy()
    expect(row).toContain('this does not say that the render is bad')
    expect(row).toContain('Everything that was drawn is kept.')
    expect(row).toContain('Do not run the clean line, delete nothing and do not render again')
    expect(row).toContain('Give Brandon the report of the check')
    expect(check.replace(/\s+/g, ' ')).toContain('What the screenshot row measures')
    // every row of the tables of 2.3, 2.4 and 2.6 ends in an act
    for (const [from, to] of [['### 2.3 Check the four files', '### 2.4 '], ['### 2.4 ', '### 2.5 Send the files'], ['### 2.6 Clean up', '### 2.7 Report']] as const) {
      const part = md.slice(md.indexOf(from), md.indexOf(to))
      const rows = part.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| ---') && !l.startsWith('| the FAIL says') && !l.startsWith('| the last line'))
      expect(rows.length, from).toBeGreaterThan(2)
      for (const r of rows) expect(r.split(' | ').at(-1)!.replace(/\|\s*$/, '').trim().length, r).toBeGreaterThan(12)
    }
    // the agent closes no browser that is not the handoff's own
    expect(text).toContain('Do not close another Chrome window or process yourself')
    // the stamp of this head carries the floor of the screenshot: measured less the stated margin
    const stamp = readJson(rel('render', 'STAMP.json')) as { screenshot: { measuredDb: number; marginDb: number; floorDb: number; width: number; height: number } }
    const plan = readJson(rel('render', 'PLAN.json')) as { screenshot: { measuredDb: number; marginDb: number; floorDb: number } }
    expect(stamp.screenshot.floorDb).toBe(44.74)
    expect(stamp.screenshot.floorDb).toBeCloseTo(stamp.screenshot.measuredDb - stamp.screenshot.marginDb, 6)
    expect([stamp.screenshot.measuredDb, stamp.screenshot.marginDb, stamp.screenshot.floorDb]).toEqual([plan.screenshot.measuredDb, plan.screenshot.marginDb, plan.screenshot.floorDb])
    expect([stamp.screenshot.width, stamp.screenshot.height]).toEqual([3840, 2160])
  })

  it('says beside a lost drawing what holds on the machine it happened on: dmesg on Linux only', async () => {
    const Lost = await import('../tools/lib/lost-context.mjs')
    // Linux keeps its words, letter for letter
    expect(Lost.lostHint('linux')).toBe('the graphics process may have been killed for memory: look at dmesg')
    expect(Lost.goneHint('linux')).toBe('the machine may be out of memory: look at dmesg')
    expect(Lost.flatHint('linux')).toBe('The graphics process may have been killed for memory: look at dmesg.')
    expect(Lost.flatFrameHint('linux')).toBe('Look at dmesg for a killed chrome process.')
    expect(Lost.goOnHint(' than 3', 'linux')).toBe(' A lost context is most often a browser killed for memory (dmesg says so): if it was, go on with a smaller --procs than 3.')
    // his machines are told what holds there: no dmesg, and the four things to do
    for (const platform of ['win32', 'darwin'] as const) {
      for (const said of [Lost.lostHint(platform), Lost.goneHint(platform), Lost.flatHint(platform), Lost.flatFrameHint(platform), Lost.goOnHint(' than 3', platform)]) {
        expect(said, platform).not.toMatch(/dmesg|--procs/)
        expect(said, platform).toContain('close other programs that use the card and run the same line again, it carries on where it stopped; if it happens twice in a row, stop and give Brandon the report')
      }
      expect(Lost.lostHint(platform)).toMatch(/^the graphics card dropped the drawing: /)
    }
    // no tool that draws says dmesg by itself any more
    for (const f of [['tools', 'lib', 'page.mjs'], ['tools', 'master.mjs']]) expect(src(...f), f.join('/')).not.toContain('dmesg')
    expect(src('tools', 'lib', 'page.mjs').match(/\$\{lostHint\(\)\}/g)).toHaveLength(3)
    // the row of the file quotes the words his machine prints, and names one act
    const row = md.split('\n').find((l) => l.includes('the WebGL context was lost'))!
    expect(row).toContain(`(${Lost.lostHint('win32')})`)
    expect(row).toContain('Run the same line again, once. The words of that sentence on where the line goes on are those of the program that draws, and they hold only where the line is let through.')
    expect(row).toContain('If the context is lost twice in a row, stop and give Brandon the report.')
    expect(row).toContain('close none yourself')
    expect(md).not.toContain('dmesg')
  })

  it('names the hosted run by its verdicts, read from the table or the artifacts and never from the colour', () => {
    expect(text).toContain('A green run there means only that the machines ran. The verdicts named here are read from the table of the run or from the reports of its jobs, never from its colour.')
  })
})

describe("order 326: the clone is found before the pull, and Brandon's words are taken with or without quotes", () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const text = md.replace(/\s+/g, ' ')
  const help = (f: string) => rel('.github', 'handoff-proof', f)
  const src = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8').replace(/\r\n/g, '\n')
  const fences = (part: string) => [...part.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1].trim().split('\n').map((l) => l.trim()))
  const tool = rel('tools', 'handoff.mjs')
  const PROOF_WORDS = 'Approval for hosted proof only'
  const temporary = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), name))
  const rowsOf = (out: string) => fs.readFileSync(path.join(out, 'results.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t'))

  // MUST 1, the file
  it('begins step 2.1 with the line that finds the clone, on Windows and on macOS, before any pull', () => {
    const win = md.slice(md.indexOf('### 2.1 Bring the clone up to date'), md.indexOf('### 2.2 '))
    const blocks = fences(win)
    expect(blocks[0]).toEqual(['node tools/handoff.mjs status'])
    expect(blocks[1]).toEqual(['cd Snow-Globe-Perplexity'])
    expect(blocks[2]).toEqual(['git pull --ff-only', 'node tools/handoff.mjs setup', 'node tools/handoff.mjs doctor', 'node tools/handoff.mjs test'])
    const said = win.replace(/\s+/g, ' ')
    expect(said).toContain('It ends with `PASS: this is the clone of the film, at ...`: you are inside the clone. Go on with the four lines below.')
    expect(said).toContain('node answers `Cannot find module` with a path that ends in `tools\\handoff.mjs` or `tools/handoff.mjs`: you are not inside the clone. Run the line below once, then the status line again')
    expect(said).toContain('The `cd` line fails because there is no such folder: the clone of step 1 is not in the folder you were started in. Stop and tell Brandon so. Do not clone here')
    expect(said).toContain('The status line answers `Cannot find module` inside that folder too: the folder is no whole clone. Stop and report. Delete nothing.')
    expect(said).toContain('if its line `at work` names a word and does not say `nothing`, work is going on here already. Then do not pull')
    // the line the tool prints is the line the file names
    expect(L.statusLines({ clone: 'c', engineHere: 'e', engineBuilt: 'e', engineStamp: 'e', released: false, plan: { stage: 's', next: '', why: 'w' } })).toContain('at work     nothing')
    const mac = md.slice(md.indexOf('## macOS: the fallback'))
    const step2 = fences(mac).find((b) => b.includes('git pull --ff-only'))!
    expect(step2.slice(0, 2)).toEqual(['node tools/handoff.mjs status', 'git pull --ff-only'])
    expect(mac.replace(/\s+/g, ' ')).toContain('It begins, as 2.1 does, with the status line that finds the clone. If node answers `Cannot find module` there, you are not inside the clone: run `cd Snow-Globe-Perplexity` once and the status line again, and only then the pull.')
    // every pull of the file comes after a status line: nowhere is it the first line an agent is given for step 2
    const all = fences(md)
    for (const [i, b] of all.entries()) {
      if (!b.includes('git pull --ff-only')) continue
      const before = [...all.slice(0, i).flat(), ...b.slice(0, b.indexOf('git pull --ff-only'))].slice(-2)
      expect(before, b.join(' | ')).toContain('node tools/handoff.mjs status')
    }
  })

  // MUST 1, the proof: the small jobs begin step 2 in the outer folder
  it('begins step 2 of the proof in the outer folder in both flows, and the verdict wants those three rows', () => {
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1')
    const inOrder = (flow: string, marks: string[]) => {
      let at = -1
      for (const m of marks) {
        const next = flow.indexOf(m, at + 1)
        expect(next, m).toBeGreaterThan(at)
        at = next
      }
    }
    inOrder(sh, ['line test 0 test\n', 'cd "$ROOT" || exit 1\n', "ONCE=1 line status-step2-outside 1 status 'Cannot find module'\n  [ \"$LAST_OK\" = yes ] || exit 1\n", 'line cd-step2 0 cd\n  [ "$LAST_OK" = yes ] || exit 1\n',
      "ONCE=1 line status-step2 0 status '^PASS: this is the clone of the film'\n  [ \"$LAST_OK\" = yes ] || exit 1\n", "line pull 0 pull 'Already up to date'\n"])
    inOrder(ps, ["Line 'test' '0' 'test'\n", 'Set-Location -LiteralPath $Root\n', "Line 'status-step2-outside' '1' 'status' 'Cannot find module' -Once\n  if (-not $script:LastOk) { exit 1 }\n", "Line 'cd-step2' '0' 'cd'\n  if (-not $script:LastOk) { exit 1 }\n",
      "Line 'status-step2' '0' 'status' '(?m)^PASS: this is the clone of the film' -Once\n  if (-not $script:LastOk) { exit 1 }\n", "Line 'pull' '0' 'pull' 'Already up to date'\n"])
    const out = temporary('handoff 326 verdict ')
    try {
      const r = spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: 'small', GITHUB_STEP_SUMMARY: '' } })
      for (const name of ['status-step2-outside', 'cd-step2', 'status-step2']) expect(r.stdout, name).toContain(`  - ${name}: never ran (the job stopped before it)`)
      const uhd = spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: 'uhd', GITHUB_STEP_SUMMARY: '' } })
      expect(uhd.stdout).not.toContain('status-step2')
    } finally {
      fs.rmSync(out, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('runs those rows through the Bash runner from an outer folder: no module there, the cd line, then the clone is found', () => {
    const root = temporary('handoff 326 outer ')
    try {
      const clone = path.join(root, 'Snow-Globe-Perplexity')
      const out = path.join(root, 'proof-out')
      fs.mkdirSync(path.join(clone, 'tools'), { recursive: true })
      fs.mkdirSync(out)
      fs.writeFileSync(path.join(clone, 'tools', 'handoff.mjs'), "console.log('PASS: this is the clone of the film, at ' + process.cwd())\n")
      const guide = path.join(clone, 'RENDER-ON-YOUR-PC.md')
      fs.writeFileSync(guide, ['```', 'node tools/handoff.mjs status', '```', '', '```', 'cd Snow-Globe-Perplexity', '```', '', '```', 'git pull --ff-only', '```', ''].join('\n'))
      fs.writeFileSync(path.join(out, 'clone-path.txt'), clone)
      const script = ['HELP="$1"', '. "$HELP/proof.sh"', 'cd "$ROOT" || exit 9', "ONCE=1 line status-step2-outside 1 status 'Cannot find module'", '[ "$LAST_OK" = yes ] || exit 1', 'line cd-step2 0 cd', '[ "$LAST_OK" = yes ] || exit 1',
        "ONCE=1 line status-step2 0 status '^PASS: this is the clone of the film'", '[ "$LAST_OK" = yes ] || exit 1', 'pwd -P'].join('\n')
      const ran = spawnSync('bash', ['-c', script, 'proof', rel('.github', 'handoff-proof')], { cwd: clone, encoding: 'utf8', env: { ...process.env, ROOT: root, PROOF_GUIDE: guide, PROOF_GUIDE_SOURCE: 'clone', PROOF_OUT: out, PROOF_BRANCH: '', HANDOFF_TEST: '' } })
      expect(ran.status, ran.stdout + ran.stderr).toBe(0)
      expect(ran.stdout.trim().split('\n').at(-1)).toBe(fs.realpathSync(clone))
      const rows = rowsOf(out)
      expect(rows.map((r) => [r[0], r[1], r[2], r[4]])).toEqual([
        ['status-step2-outside', 'node tools/handoff.mjs status', '1', 'yes'],
        ['cd-step2', 'cd Snow-Globe-Perplexity', '0', 'yes'],
        ['status-step2', 'node tools/handoff.mjs status', '0', 'yes'],
      ])
      expect(fs.readFileSync(path.join(out, 'status-step2-outside.out.txt'), 'utf8')).toContain('Cannot find module')
      // a pull given there, as the file had it before, is what stopped the agent: exit 128 and no row for it
      const pull = spawnSync('git', ['pull', '--ff-only'], { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(root) } })
      expect(pull.status).toBe(128)
      expect(pull.stderr).toContain('not a git repository')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  // MUST 2, the tool
  it('takes words that came inside quotes, as one item, like words that came one by one, and writes the same record of them', () => {
    const one = A.approveArgs(['approve', 'render', 'Yes start it'])
    expect(one).toEqual({ what: 'render', words: 'Yes start it' })
    expect(one).toEqual(A.approveArgs(['approve', 'render', 'Yes', 'start', 'it']))
    expect(A.approveArgs(['approve', 'upload', 'yes send them'])).toEqual(A.approveArgs(['approve', 'upload', 'yes', 'send', 'them']))
    expect(A.approveArgs(['approve', 'render', 'Yes start', 'it now'])).toEqual({ what: 'render', words: 'Yes start it now' })
    expect(L.argProblem(['approve', 'render', 'Yes start it'])).toBe('')
    expect(L.argProblem(['approve', 'upload', 'yes send them'])).toBe('')
    // the record and the printed block are made of the words that were read, so they are the same for both
    const words = (argv: string[]) => (A.approveArgs(argv) as { words: string }).words
    const yes = (said: string) =>
      A.renderApproval({
        words: said,
        time: '2026-11-28T11:00:00.000Z',
        machine: 'm1',
        identity: { engineHash: HASH, renderer: 'a card', driver: 'a driver', chrome: '147.0.7727.15' },
        test: { time: '2026-11-28T10:00:00.000Z', report: { path: 'report-test.txt', sha256: SHA('r') }, film: { path: 'test film.mp4', sha256: SHA('f') }, sheet: { path: 'sheet.jpg', sha256: SHA('s') } },
        projection: { seconds: 43200, procs: 2 },
        disk: { needBytes: 40 * 1024 ** 3, freeBytes: 500 * 1024 ** 3 },
        longRun: A.longRunLines({ projectionSeconds: 43200 }),
        look: [],
      })
    const quoted = yes(words(['approve', 'render', 'Yes start it']))
    const plain = yes(words(['approve', 'render', 'Yes', 'start', 'it']))
    expect(quoted).toEqual(plain)
    expect(quoted.record.words).toBe('Yes start it')
    expect(quoted.lines[0]).toBe('WHAT THIS YES COVERS. Brandon\'s words, as they were copied into the line: "Yes start it"')
  })

  it('joins words with a line break or a tab inside one item to one line, with one space between them', () => {
    expect(A.approveArgs(['approve', 'render', 'Yes\nstart it'])).toEqual({ what: 'render', words: 'Yes start it' })
    expect(A.approveArgs(['approve', 'render', 'Yes', 'start\r\nit\n'])).toEqual({ what: 'render', words: 'Yes start it' })
    expect(A.approveArgs(['approve', 'upload', '  yes \t send   them  '])).toEqual({ what: 'upload', words: 'yes send them' })
    expect(L.argProblem(['approve', 'render', 'Yes\nstart it'])).toBe('')
    // white space alone is no word of his
    expect(L.argProblem(['approve', 'render', ' \n '])).toContain('it was given none. The agent never writes these words for him')
  })

  it('still refuses a sign that is not allowed, inside quotes too: FAIL, exit code 1, and nothing is written', () => {
    expect(L.argProblem(['approve', 'render', 'Yes, start it'])).toContain('letters, digits and spaces only, and "Yes," is not')
    expect(L.argProblem(['approve', 'upload', 'yes; rm -rf x'])).toContain('letters, digits and spaces only, and "yes;" is not')
    expect(L.argProblem(['approve', 'render', 'yes --force'])).toContain('letters, digits and spaces only, and "--force" is not')
    expect(L.argProblem(['approve', 'render', 'yes\n$(date)'])).toContain('letters, digits and spaces only, and "$(date)" is not')
    const H = rel('out', 'work', 'handoff')
    const state = () => (fs.existsSync(H) ? fs.readdirSync(H).sort().map((n) => { const s = fs.statSync(path.join(H, n)); return `${n} ${s.size} ${s.mtimeMs}` }) : null)
    const before = state()
    for (const argv of [['approve', 'render', 'Yes; start it'], ['approve', 'upload', 'yes, send them'], ['approve', 'render', 'Yes', 'start it?']]) {
      const r = spawnSync(process.execPath, [tool, ...argv], { cwd: rel(), encoding: 'utf8', env: { ...process.env, HANDOFF_TEST: '' } })
      expect(r.status, argv.join(' ')).toBe(1)
      const last = r.stdout.trim().split('\n').at(-1)!
      expect(last).toMatch(new RegExp(`^FAIL: the words after "approve ${argv[1]}" are letters, digits and spaces only, and "[^" ]+" is not`))
      expect(r.stdout).not.toContain('WHAT THIS YES COVERS')
    }
    expect(state()).toEqual(before)
  })

  // MUST 2, the file
  it('says in the file how the words go into the line: one line, no quotes, one space, a second line joined to the first', () => {
    const rule = 'The words go on one line, with no quotes around them and one space between them. If he wrote them on two lines, join the second line to the first with a space.'
    const render = md.slice(md.indexOf("### 2.2 Brandon's yes"), md.indexOf('### 2.3 ')).replace(/\s+/g, ' ')
    const upload = md.slice(md.indexOf('### 2.5 '), md.indexOf('### 2.6 ')).replace(/\s+/g, ' ')
    for (const part of [render, upload]) {
      expect(part).toContain('Leave out every sign that is no letter, no digit and no space. ' + rule)
      expect(part.indexOf(rule)).toBeLessThan(part.indexOf('node tools/handoff.mjs approve '))
    }
    expect(md.slice(md.indexOf('## macOS: the fallback')).replace(/\s+/g, ' ')).toContain('Each approve line is run only with the words Brandon wrote in the chat, as in 2.2 and in 2.5: on one line, with no quotes around them.')
    // the line itself is as it was: the place for his words carries no quotes
    for (const w of ['render', 'upload']) expect(md).toContain(`\nnode tools/handoff.mjs approve ${w} <his words>\n`)
    expect(md).not.toMatch(/approve (render|upload) ["']/)
  })

  // MUST 2, the proof
  it('gives the proof words inside quotes on one row of each flow, and the verdict wants such a row to have passed', async () => {
    const G = await import('../.github/handoff-proof/guide-lines.mjs')
    const commands = G.guideCommands(md)
    for (const w of ['render', 'upload']) {
      const plain = G.planGuideLine(commands, `approve-${w}`, 'clone')
      const quoted = G.planGuideLine(commands, `approve-${w}-quoted`, 'clone')
      expect(plain.actual).toBe(`node tools/handoff.mjs approve ${w} ${PROOF_WORDS}`)
      expect(quoted.actual).toBe(`node tools/handoff.mjs approve ${w} "${PROOF_WORDS}"`)
      expect(quoted.original).toBe(plain.original)
      expect(quoted.change).toContain('inside double quotes, as one item')
      expect(plain.change).not.toContain('quotes')
    }
    expect(() => G.planGuideLine(commands, 'status-quoted', 'clone')).toThrow('unknown guide command selector')
    expect(() => G.planGuideLine(commands, 'approve-render-quoted', 'clone', { words: 'yes" ; echo' })).toThrow('letters, digits and spaces')
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1')
    expect(sh).toContain('approve_render approve-render-after-mid-test approve-render-quoted\n')
    expect(ps).toContain("Approve-Render 'approve-render-after-mid-test' 'approve-render-quoted'\n")
    expect(sh).toContain("line approve-upload-refuses 1 approve-upload-quoted 'is not signed in on this machine'\n")
    expect(ps).toContain("Line 'approve-upload-refuses' '1' 'approve-upload-quoted' 'is not signed in on this machine'\n")
    // the record of the yes given inside quotes is read back and held against the proof words
    expect(sh).toContain(`[ "$recorded" = '${PROOF_WORDS}' ] || note 'PROBLEM: the words given inside quotes were not recorded as the same words given one by one'`)
    expect(ps).toContain(`if ($Recorded -cne '${PROOF_WORDS}') { Note 'PROBLEM: the words given inside quotes were not recorded as the same words given one by one' }`)
    // the verdict of a small job: a problem while no quoted row passed, none of that kind when one did
    const clone = temporary('handoff 326 clone ')
    const out = temporary('handoff 326 out ')
    try {
      fs.writeFileSync(path.join(clone, 'RENDER-ON-YOUR-PC.md'), ['```', 'node tools/handoff.mjs approve render <his words>', 'node tools/handoff.mjs approve upload <his words>', '```', ''].join('\n'))
      fs.writeFileSync(path.join(out, 'clone-path.txt'), clone)
      const fixture = G.guideCommands(fs.readFileSync(path.join(clone, 'RENDER-ON-YOUR-PC.md'), 'utf8'))
      const row = (name: string, selector: string, code: string, want: string) => {
        const plan = G.planGuideLine(fixture, selector, 'clone')
        fs.appendFileSync(path.join(out, 'results.tsv'), [name, plan.actual, code, want, 'yes', '1', 'made up for this test', JSON.stringify(plan)].join('\t') + '\n')
      }
      const verdict = () => spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: 'small', PROOF_BRANCH: '', GITHUB_STEP_SUMMARY: '' } }).stdout
      const R = '  - approve render: no line passed with the words inside quotes'
      const U = '  - approve upload: no line ran as wanted with the words inside quotes'
      row('approve-render-before-first', 'approve-render', '0', '0')
      row('approve-upload-before-deliver', 'approve-upload', '1', '1')
      let said = verdict()
      expect(said).toContain(R)
      expect(said).toContain(U)
      row('approve-render-after-mid-test', 'approve-render-quoted', '0', '0')
      row('approve-upload-refuses', 'approve-upload-quoted', '1', '1')
      said = verdict()
      expect(said).not.toContain(R)
      expect(said).not.toContain(U)
      expect(said).toContain(`line   node tools/handoff.mjs approve render "${PROOF_WORDS}"   (changed for this proof: replaced <his words> with proof-only words inside double quotes`)
      expect(said).not.toContain('does not match the guide or a permitted proof substitution')
    } finally {
      fs.rmSync(clone, { recursive: true, force: true })
      fs.rmSync(out, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('hands the quoted proof words to the tool as one item through the Bash runner', () => {
    const clone = temporary('handoff 326 quoted ')
    const out = temporary('handoff 326 quoted out ')
    try {
      fs.mkdirSync(path.join(clone, 'tools'))
      fs.writeFileSync(path.join(clone, 'tools', 'handoff.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))\n')
      const guide = path.join(clone, 'RENDER-ON-YOUR-PC.md')
      fs.writeFileSync(guide, ['```', 'node tools/handoff.mjs approve render <his words>', '```', ''].join('\n'))
      const script = 'HELP="$1"; . "$HELP/proof.sh"; line quoted 0 approve-render-quoted; line plain 0 approve-render'
      const ran = spawnSync('bash', ['-c', script, 'proof', rel('.github', 'handoff-proof')], { cwd: clone, encoding: 'utf8', env: { ...process.env, PROOF_GUIDE: guide, PROOF_GUIDE_SOURCE: 'clone', PROOF_OUT: out, PROOF_BRANCH: '' } })
      expect(ran.status, ran.stdout + ran.stderr).toBe(0)
      expect(JSON.parse(fs.readFileSync(path.join(out, 'quoted.out.txt'), 'utf8'))).toEqual(['approve', 'render', PROOF_WORDS])
      expect(JSON.parse(fs.readFileSync(path.join(out, 'plain.out.txt'), 'utf8'))).toEqual(['approve', 'render', ...PROOF_WORDS.split(' ')])
      // and the tool reads both as the same words
      const read = (f: string) => A.approveArgs(JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')))
      expect(read('quoted.out.txt')).toEqual({ what: 'render', words: PROOF_WORDS })
      expect(read('quoted.out.txt')).toEqual(read('plain.out.txt'))
    } finally {
      fs.rmSync(clone, { recursive: true, force: true })
      fs.rmSync(out, { recursive: true, force: true })
    }
  })

  // SHOULD, the words alone
  it('tells Brandon at 1.6 what step 2 does first, and says RUNNING and the one retry where they apply', () => {
    const report = md.slice(md.indexOf('### 1.6 Report and STOP'), md.indexOf('## Step 2')).replace(/\s+/g, ' ')
    expect(report).toContain('"When you tell me to do step 2, the render does not start at once. I first bring the clone up to date and run the checks and the short test once more, which takes about as long as it did just now. Then I stop and ask you whether the full render may start. No frame of the full render is drawn before you have written yes to that."')
    const setup = md.slice(md.indexOf('### 1.3 Setup'), md.indexOf('### 1.4 '))
    expect(setup.replace(/\s+/g, ' ')).toContain('While it works it answers `RUNNING:`: run the same line again each time, until its last line is `PASS:` or `FAIL:`.')
    expect(setup).toContain('| `FAIL: "setup" was stopped before it ended` (sleep, a restart, a closed window), or your command was cut off | a stop: "Stop and recovery, one rule" is the whole rule for it |')
    const deliver = md.slice(md.indexOf('### 2.4 Deliver'), md.indexOf('### 2.5 '))
    expect(deliver).toContain('| your command was cut off before a last line came | "Stop and recovery, one rule" says what holds for a line that was cut off, and its table has the row of this word |')
    const clean = md.slice(md.indexOf('### 2.6 Clean up'), md.indexOf('### 2.7 '))
    expect(clean).toContain('| your command was cut off before a last line came | "Stop and recovery, one rule" says what holds for a line that was cut off, and its table has the row of this word |')
    for (const part of [deliver, clean]) expect(part).toContain('This line does its work inside itself and does not answer `RUNNING:`.')
    // the rows say what the one table of stops says
    const stops = md.slice(md.indexOf('### Stop and recovery, one rule'), md.indexOf('## If you are started in the middle'))
    for (const w of ['setup', 'deliver', 'clean']) expect(stops, w).toContain('| `' + w + '` | `node tools/handoff.mjs ' + w + '` | ' + (w === 'setup' ? 'the second in a row' : 'it works inside the line and has no stop sentence. Cut off: run it again, once'))
  })

  it('says how the winget line of gh is judged, and names the three things that can stop a render of hours', () => {
    const upload = md.slice(md.indexOf('### 2.5 '), md.indexOf('### 2.6 ')).replace(/\s+/g, ' ')
    expect(upload).toContain('This winget line is judged as those of 1.1 are.')
    expect(upload).toContain('(gh was there already; winget ends with an exit code that is not 0 then, and that is no failure). After a good line run the same line of 2.5 again, in the same terminal: the tool looks in the places winget installs to, and its answer decides.')
    expect(upload).toContain('do not install a second time: stop and report')
    expect(text).toContain('Do not switch off or unplug a monitor while it renders. Do not close and reopen your own Chrome windows while it renders.')
    const test = md.slice(md.indexOf('### 1.5 The short test'), md.indexOf('### 1.6 ')).replace(/\s+/g, ' ')
    expect(test).toContain('you can set them to application controlled, or back to their defaults, and tell me. Then I run the short test once more."')
    expect(test).toContain('This is the one case in which a failed test is run again, and only on his word. It was tried on no test machine: none has an NVIDIA card.')
    // the rule that a failed test is not run again to see whether it passes stands as it stood
    expect(test).toContain('Change no floor and no file. Do not run the test again to see whether it passes.')
    expect(md).toContain('A test that ended in any other `FAIL:` is not run again, but for the one case 1.5 names, and then only on Brandon\'s word |')
  })

  it("glosses, in the report's own list of words, the lines a reader named as jargon", () => {
    const words = new Map(L.PLAIN_WORDS.map(([w, m]: string[]) => [w, m]))
    for (const term of ['WebGL, largest texture', 'checkpoints', 'nan, +inf, -inf', 'sha256', 'test film: frames, rate', 'read with', 'awake']) expect(words.get(term), term).toMatch(/\S{3}/)
    expect(words.get('sha256')).toContain('the same file, byte for byte')
    expect(words.get('awake')).toContain('It changes no power setting')
    // the list keeps its width: no new term is longer than the longest that stood there
    expect(Math.max(...L.PLAIN_WORDS.map(([w]: string[]) => w.length))).toBe('WebGL renderer, ANGLE (...)'.length)
    // each gloss names a line the report prints
    const work = src('tools', 'lib', 'handoff-work.mjs')
    for (const printed of ['largest texture ${gl.maxTexture}', 'the checkpoints of the simulation are made', 'ctx.say(`read with  ${machine.readWith}`)', 'ctx.say(`awake: ${awake.how}', "'test film: frames'"]) expect(work, printed).toContain(printed)
    for (const line of L.plainWordsLines()) expect(line).not.toMatch(/[\u2014!]/)
  })
})

describe('order 340: the three things the third reader asked for, and the opening in one place', () => {
  const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const said = md.replace(/\s+/g, ' ')
  const src = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8').replace(/\r\n/g, '\n')
  const G = 1024 ** 3
  const page = (card: string) => `ANGLE (${card.split(' ')[0].replace('(R)', '')}, ${card} (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)`

  // SHOULD 1
  it('says after a failed short test what the file says: not run again, but for the one case of 1.5, on his word', () => {
    const E = 'aaaaaaaaaaaaaaaa'
    const at = (state: string, minute: number) => ({ state, why: 'made up', time: `2026-11-28T10:${String(minute).padStart(2, '0')}:00.000Z`, engineHash: E })
    const failed = L.statusPlan({ packages: true, engineHere: E, engineBuilt: E, ended: { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('FAIL', 3) } })
    expect(failed).toMatchObject({ stage: 'test', next: '' })
    expect(failed.why).toContain("It is not run a second time to see whether it passes, but for the one case 1.5 names, and then only on Brandon's word")
    expect(failed.why).toContain('Stop and give Brandon the report')
    // the same rule in the same words, in the table of the stops and in 1.5
    expect(said).toContain("is not run again, but for the one case 1.5 names, and then only on Brandon's word")
    expect(said).toContain('This is the one case in which a failed test is run again, and only on his word')
  })

  // SHOULD 2
  it('gives the line for gh on the Mac as a command of its own, and the file holds 27 different commands', () => {
    const fenced = (part: string) => [...part.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter((l) => /^(node|git|winget|brew|cd) /.test(l))
    const all = new Set(fenced(md))
    expect(all.size).toBe(27)
    expect(all.has('brew install gh')).toBe(true)
    const at = md.indexOf('## macOS: the fallback')
    expect(fenced(md.slice(0, at))).not.toContain('brew install gh')
    expect(fenced(md.slice(at)).filter((l) => l === 'brew install gh')).toHaveLength(1)
    const mac = md.slice(at).replace(/\s+/g, ' ')
    expect(mac).toContain('The line for `gh` on the Mac, in the place of the winget line of 2.5:')
    expect(mac).toContain('it is good when it ends with exit code 0, and it ends so too when `gh` was on the Mac already')
    expect(mac).toContain('If it says again that gh is not on this machine, do not install a second time: stop and report.')
    // the block stands after the list of what does not hold on the Mac and before the sign in
    expect(md.indexOf('brew install gh\n```')).toBeGreaterThan(md.indexOf('- 2.5: the winget line for `gh`.'))
    expect(md.indexOf('brew install gh\n```')).toBeLessThan(md.indexOf('The sign in on the MacBook, if the repo is private'))
  })
  it('runs that line once on the Mac of the hosted proof, and the verdict asks for its row', () => {
    const guide = guideCommands(md)
    expect(chooseGuideLine(guide, 'brew-gh')).toBe('brew install gh')
    expect(planGuideLine(guide, 'brew-gh', 'clone')).toMatchObject({ original: 'brew install gh', actual: 'brew install gh', change: '' })
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const rows = sh.split('\n').filter((l) => l.includes('brew-gh'))
    expect(rows).toEqual(['  if [ "$WIN" = no ] && [ "$(guide_has brew-gh)" = yes ]; then line install-gh 0 brew-gh; fi'])
    // in the small flow, after the deliver line and before the lines of the upload
    expect(sh.indexOf(rows[0])).toBeGreaterThan(sh.indexOf('  line deliver 0 deliver'))
    expect(sh.indexOf(rows[0])).toBeLessThan(sh.indexOf('line approve-upload-refuses 1'))
    expect(src('.github', 'handoff-proof', 'flow.ps1')).not.toContain('brew-gh')
    const verdict = src('.github', 'handoff-proof', 'verdict.mjs')
    expect(verdict).toContain("if (job.startsWith('macos-') && chooseGuideLine(written.clone, 'brew-gh', true)) expect.add('install-gh')")
    expect(verdict.indexOf("expect.add('install-gh')")).toBeGreaterThan(verdict.indexOf("if (mode === 'small') {"))
  })

  // SHOULD 3
  it('ranks Intel graphics last: wanted where they are alone, never before an NVIDIA, AMD or Apple card', () => {
    const INTEL = { name: 'Intel(R) UHD Graphics 770' }
    const ARC = { name: 'Intel(R) Arc(TM) A770 Graphics', memoryBytes: 16 * G }
    expect(L.wantedCard([INTEL])).toEqual({ vendor: 'Intel', name: INTEL.name, others: [] })
    expect(L.wantedCard([INTEL, ARC])).toEqual({ vendor: 'Intel', name: ARC.name, others: [INTEL.name] })
    expect(L.wantedCard([INTEL, NVIDIA])!.vendor).toBe('NVIDIA')
    expect(L.wantedCard([INTEL, RADEON])!.vendor).toBe('AMD')
    expect(L.wantedCard([INTEL, { name: 'Apple M4 Pro' }])!.vendor).toBe('Apple')
    expect(L.wantedCard([{ name: 'Microsoft Hyper-V Video' }])).toBeNull()
    // alone, the page that draws on them passes and names them
    expect(L.drawVerdict({ renderer: page(INTEL.name), cards: [INTEL] })).toMatchObject({ ok: true, software: false, card: INTEL.name })
    // of two Intel cards the page is held to the stronger one, as with any other maker
    const small = L.drawVerdict({ renderer: page(INTEL.name), cards: [INTEL, ARC] })
    expect(small.ok).toBe(false)
    expect(small.why).toContain('more than one Intel card')
    // a page that draws on hardware of another maker is not failed for the sake of Intel graphics: it is said, and it passes
    const other = L.drawVerdict({ renderer: page(NVIDIA.name), cards: [INTEL] })
    expect(other).toMatchObject({ ok: true, software: false })
    expect(other.look).toContain('it is not held to it')
    // software stays refused on such a machine
    expect(L.drawVerdict({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', cards: [INTEL] }).ok).toBe(false)
  })
  it('leaves the two machines Brandon names as they were: the same card, the same words, nothing to look at', () => {
    const pc = [{ name: 'NVIDIA GeForce RTX 5080', memoryBytes: 16 * G }, { name: 'AMD Radeon(TM) Graphics', memoryBytes: G / 2 }]
    expect(L.wantedCard(pc)).toEqual({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 5080', others: [] })
    expect(L.drawVerdict({ renderer: page('NVIDIA GeForce RTX 5080'), cards: pc })).toEqual({ ok: true, software: false, card: 'NVIDIA GeForce RTX 5080', why: 'the page draws on the NVIDIA card, and its name holds the model words of NVIDIA GeForce RTX 5080' })
    expect(L.drawVerdict({ renderer: page('AMD Radeon(TM) Graphics'), cards: pc }).ok).toBe(false)
    const mac = [{ name: 'Apple M4 Pro' }]
    expect(L.wantedCard(mac)).toEqual({ vendor: 'Apple', name: 'Apple M4 Pro', others: [] })
    expect(L.drawVerdict({ renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)', cards: mac })).toEqual({ ok: true, software: false, card: 'Apple M4 Pro', why: 'the page draws on the Apple card, and its name holds the model words of Apple M4 Pro' })
  })
  it('tells two cards of one name apart by their place and their memory, and says so as a thing to look at', () => {
    const name = 'NVIDIA GeForce RTX 3060'
    const unlike = [{ name, memoryBytes: 8 * G }, { name, memoryBytes: 12 * G }]
    // the card with more memory is the wanted one, the other is counted, and neither is lost as "another card"
    expect(L.wantedCard(unlike)).toEqual({ vendor: 'NVIDIA', name, others: [], sameName: { count: 2, memoryBytes: [12 * G, 8 * G] } })
    const v = L.drawVerdict({ renderer: page(name), cards: unlike })
    expect(v).toMatchObject({ ok: true, card: name })
    expect(v.sameName).toContain(`this machine has 2 NVIDIA cards with the one name "${name}", and the page's name cannot say which of them draws`)
    expect(v.sameName).toContain('different memory for them (12.0 GB, 8.0 GB)')
    expect(v.sameName).toContain('if it is longer than Brandon expects of the larger card, the smaller one draws')
    // two of one model: said too, and said to make no difference
    const alike = L.drawVerdict({ renderer: page(name), cards: [{ name, memoryBytes: 12 * G }, { name, memoryBytes: 12 * G }] })
    expect(alike.sameName).toContain('the same memory for each (12.0 GB), so they are taken as one model')
    // three of one name beside a card of another model: the twins are counted, the other card stays another card
    const three = L.wantedCard([{ name, memoryBytes: 12 * G }, { name: 'NVIDIA GeForce GT 710', memoryBytes: 2 * G }, { name, memoryBytes: 12 * G }, { name, memoryBytes: 12 * G }])!
    expect(three.others).toEqual(['NVIDIA GeForce GT 710'])
    expect(three.sameName).toEqual({ count: 3, memoryBytes: [12 * G, 12 * G, 12 * G] })
    // a name of the page that lacks a model word no longer says "the only one this machine has" of two cards
    const loose = L.drawVerdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)', cards: unlike })
    expect(loose.ok).toBe(true)
    expect(loose.look).toContain('this machine has 2 of one name')
    expect(loose.look).not.toContain('the only one this machine has')
    // one card: no such line
    expect(L.sameNameLook(L.wantedCard([NVIDIA]))).toBe('')
    expect(L.drawVerdict({ renderer: page(NVIDIA.name), cards: [NVIDIA] }).sameName).toBeUndefined()
    // the doctor prints each of them with its place, and puts the line into the block TO LOOK AT
    const work = src('tools', 'lib', 'handoff-work.mjs')
    expect(work).toContain('with this name)')
    expect(work).toContain('if (verdict.ok && verdict.sameName) look.push(verdict.sameName)')
    expect(said).toContain('Intel graphics stand last: the page is held to them only on a machine that has no NVIDIA, AMD or Apple card.')
    expect(said).toContain('Where two cards carry one name, the doctor counts them one by one and says so in a `LOOK` line')
  })

  // the opening, ready to change in one go
  it('reads the frames of the opening from the pack that is drawn, and the pins of this file agree with it', () => {
    const t = openingTruth(rel())
    expect(t.frames).toBe((readJson(rel('render', 'opening-pack', 'manifest.json')) as { frameCount: number }).frameCount)
    expect(OPENING_PIN.frames).toBe(t.frames)
    expect(OPENING_PIN.refFrame).toBe(t.refFrame)
    expect(OPENING_PIN.commit).toBe(t.commit)
    expect(FILM_A_FRAMES).toBe(t.filmA)
    expect(t.filmB).toBe(FILM_B_FRAMES)
    expect(t.cuts).toEqual(['prompt', 'send'])
    expect(t.refFrame).toBeLessThan(t.frames)
  })
  // Film A's sound is the one value that may wait for the final mix (order 340, 3e): this test alone reads it
  it("names film A's sound of the plan in the pins of this file", () => {
    expect(OPENING_PIN.soundA).toBe(openingTruth(rel()).soundA)
  })
  it("holds the opening's numbers in every place that carries them", () => {
    const places = openingPlaces(rel())
    expect(places.length).toBe(20)
    expect(places.filter((p) => !p.ok).map((p) => `${p.file}: ${p.what}: holds ${p.has}, wanted ${p.want}`)).toEqual([])
    // each place of words is found once, at a line of its file
    for (const p of places.filter((q) => !q.madeBy)) expect(p.line, p.file).toBeGreaterThan(0)
  })
  it('mends every place of words in one go when the pack and the plan change, and leaves the stamp to the stamp', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-places-'))
    try {
      const files = ['RENDER-ON-YOUR-PC.md', 'tools/briefs/p6/master.md', 'tools/README.md', 'render/README.md', 'tools/lib/handoff.mjs', 'tests/handoff.test.ts', 'tests/master.test.ts', 'render/PLAN.json', 'render/STAMP.json', 'render/opening-pack/manifest.json', 'render/opening-pack/opening.bin']
      for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
        fs.copyFileSync(rel(f), path.join(root, f))
      }
      fs.mkdirSync(path.join(root, 'render', 'refs'))
      for (const f of fs.readdirSync(rel('render', 'refs')).filter((n) => n.startsWith('opening-'))) fs.copyFileSync(rel('render', 'refs', f), path.join(root, 'render', 'refs', f))
      const before = openingTruth(root)
      expect(openingPlaces(root).every((p) => p.ok)).toBe(true)
      // a made up opening of another length, another reference frame, another commit and another sound
      const edit = (f: string, change: (o: any) => void) => {
        const o = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'))
        change(o)
        fs.writeFileSync(path.join(root, f), JSON.stringify(o))
      }
      edit('render/opening-pack/manifest.json', (o) => { o.frameCount = before.frames - 129 })
      edit('render/PLAN.json', (o) => {
        o.frames.find((f: { what: string }) => f.what === 'opening').frame = 300
        o.opening.commit = 'c'.repeat(40)
        o.sound['film-a'] = 'd'.repeat(64)
      })
      const old = openingPlaces(root).filter((p) => !p.ok)
      expect(old.filter((p) => !p.madeBy)).toHaveLength(9)
      const wrote = writeOpeningPlaces(root)
      expect(wrote).toHaveLength(9)
      const after = openingPlaces(root)
      expect(after.filter((p) => !p.madeBy && !p.ok)).toEqual([])
      // what the stamp makes is not written by this tool: it stays old until the stamp is made again
      expect(after.filter((p) => p.madeBy && !p.ok).length).toBeGreaterThan(5)
      const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8')
      const filmA = FILM_B_FRAMES + before.frames - 129
      expect(read('RENDER-ON-YOUR-PC.md')).toContain(`the film with its opening, ${filmA.toLocaleString('en-US')} frames, with sound`)
      expect(read('tests/handoff.test.ts')).toContain(`const OPENING_PIN = { frames: ${before.frames - 129}, refFrame: 300, commit: '${'c'.repeat(40)}', soundA: '${'d'.repeat(64)}' }`)
      expect(read('render/README.md')).toContain('loop:0,opening:300')
      expect(read('tests/master.test.ts')).toContain(`{ wanted: ${before.frames - 129}, found: ${before.frames - 130} }`)
      // nothing else of the file Brandon's agent reads moved: the same lines but the one
      const was = md.split('\n')
      const now = read('RENDER-ON-YOUR-PC.md').split('\n')
      expect(now.length).toBe(was.length)
      expect(now.filter((l, i) => l !== was[i])).toHaveLength(1)
      // a second go writes nothing
      expect(writeOpeningPlaces(root)).toEqual([])
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('order 340, addition 2: a pack is asked before it is used, and what is taken again was made from it', () => {
  const reader = { readManifest, plan: openingPlan() }
  const real = rel('render', 'opening-pack')
  const hd = rel('public', 'opening')
  type Manifest = { frameCount: number; frames: number[]; states: { typed: number }[] }
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pack-340-'))
  /** A pack made from the one in `from`: the same pictures, and a manifest that `change` may alter. */
  const packOf = (from: string, dir: string, change: (m: Manifest) => void = () => {}, tail = '') => {
    fs.mkdirSync(dir, { recursive: true })
    const m = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8')) as Manifest
    change(m)
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m) + tail)
    fs.copyFileSync(path.join(from, 'opening.bin'), path.join(dir, 'opening.bin'))
    return dir
  }
  // the reader's stale pack: the count and the rate of the film, and key 12 one frame late
  const late = (m: Manifest) => {
    m.states[reader.plan.keyTaps[11]!]!.typed = 11
  }
  const shorter = (m: Manifest) => {
    m.frameCount -= 1
    m.frames.pop()
    m.states.pop()
  }
  const treeOf = (dir: string) => fs.readdirSync(dir).sort().map((n) => `${n} ${L.sha256File(path.join(dir, n))}`)

  it('b, the stamp: a stale pack of the same count can not become its own reference or its own stamp', async () => {
    const t = tmp()
    try {
      const plan = readJson(rel('render', 'PLAN.json'))
      const before = { stamp: L.sha256File(rel('render', 'STAMP.json')), refs: treeOf(rel('render', 'refs')), pack: treeOf(real) }
      const stale = packOf(real, path.join(t, 'stale'), late)
      const show = (dir: string) => (name: string) => fs.readFileSync(path.join(dir, name))
      // the stamp itself, with the stale pack in place of the one the plan's commit holds
      const said: string[] = []
      const r = await makeStamp(['--released', 'false'], (l: string) => said.push(l), { plan, show: show(stale), into: path.join(t, 'into'), work: path.join(t, 'work'), reader, built: { engineHash: engineHash() } })
      expect(r.pass).toBe(false)
      expect(r.why).toContain(`${plan.opening.path} at commit ${plan.opening.commit}`)
      expect(r.why).toMatch(/does not fit the film of this commit: the opening pack was drawn for another timing: on frame \d+ the pack shows characters typed 11, and the film's opening has characters typed 12 there/)
      expect(r.why).toContain('Nothing was copied to')
      expect(r.why).toContain('no reference and no stamp was made from it')
      expect(r.why).toContain('then run the stamp again')
      // nothing of it reached the folder of the pack, the references or the stamp
      expect(fs.existsSync(path.join(t, 'into'))).toBe(false)
      expect({ stamp: L.sha256File(rel('render', 'STAMP.json')), refs: treeOf(rel('render', 'refs')), pack: treeOf(real) }).toEqual(before)
      // a pack of another count is named by its count
      const short = await planPack(plan, { show: show(packOf(real, path.join(t, 'short'), shorter)), into: path.join(t, 'into2'), work: path.join(t, 'work2'), reader })
      expect(short.why).toContain(`the opening pack holds ${OPENING_PIN.frames - 1} frames`)
      expect(fs.existsSync(path.join(t, 'into2'))).toBe(false)
      // and the pack the plan names is taken, through the page's reader as it is loaded from the source
      const good = await planPack(plan, { show: show(real), into: path.join(t, 'into3'), work: path.join(t, 'work3') })
      expect(good.why).toBeUndefined()
      expect(good.files).toEqual(readJson(rel('render', 'STAMP.json')).opening.files)
      expect(treeOf(path.join(t, 'into3'))).toEqual(treeOf(real))
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 120_000)

  it('b, the short test and the render: a pack that is not the one the stamp names, or does not fit the film, is refused in words', async () => {
    const t = tmp()
    try {
      const named = Pack.packIdentity(real)
      expect(named).toEqual(readJson(rel('render', 'STAMP.json')).opening.files)
      expect(await Pack.packProblem(real, { named, where: 'render/opening-pack', reader })).toBe('')
      // the same pictures under another manifest: not the pack the stamp names
      const other = packOf(real, path.join(t, 'other'), () => {}, ' \n \n')
      expect(await Pack.packProblem(other, { named, where: 'render/opening-pack', reader })).toMatch(/^the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names b63aaf26c913$/)
      // a stale pack that became its own stamp: its own sha256 are named, and it still does not fit the film
      const stale = packOf(real, path.join(t, 'stale'), late)
      expect(await Pack.packProblem(stale, { named: Pack.packIdentity(stale), where: 'render/opening-pack', reader })).toMatch(/^the opening pack in render\/opening-pack \(opening\.bin 949f420cb28d, manifest\.json [0-9a-f]{12}\) does not fit the film of this commit: the opening pack was drawn for another timing: on frame \d+ the pack shows characters typed 11/)
      expect(await Pack.packProblem(packOf(real, path.join(t, 'short'), shorter), { where: 'render/opening-pack', reader })).toContain(`the opening pack holds ${OPENING_PIN.frames - 1} frames`)
      expect(await Pack.packProblem(path.join(t, 'none'), { named, where: 'render/opening-pack', reader })).toBe('there is no opening pack in render/opening-pack (its two files are opening.bin and manifest.json)')
      // where the tool asks: in the short test before a frame is compared, in the render before a chunk on disk is
      // set aside, a small pack is made or the master is run, and with the stamp's own two sha256 both times
      const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
      // (since order 373 the pack is opened once there and held: P.openHeld in place of P.packProblem and openPack)
      const ask = 'await P.openHeld(PACK_DIR, { named: stamp.opening?.files, where: short(PACK_DIR) })'
      const askTest = 'await P.openHeld(PACK_DIR, { named: named.opening?.files, where: short(PACK_DIR) })'
      const test = work.slice(work.indexOf('async function shortTestOnce('), work.indexOf('function addTally('))
      expect(test.indexOf(askTest)).toBeGreaterThan(0)
      expect(test).not.toContain('openPack(')
      for (const use of ['const pack = held.pack', "'--pack', PACK_DIR]", 'await loadReference(', 'await keptCalibration(', 'await fillSimcache(']) {
        expect(test.indexOf(use), use).toBeGreaterThan(0)
        expect(test.indexOf(askTest), use).toBeLessThan(test.indexOf(use))
      }
      // (order 410, MUST 9: the pack is asked by the guard of the render, which the render asks first)
      const render = work.slice(work.indexOf('export async function renderGuard('))
      expect(render.indexOf('const guarded = await renderGuard(ctx, { see: () => doctor(ctx) })')).toBeGreaterThan(render.indexOf(ask))
      expect(render.indexOf(ask)).toBeGreaterThan(0)
      for (const use of ['rejectChunk(ctx, mode, ledger, part.what, c, v)', 'await smallPack(ctx, mode', "await runTool(ctx, 'master.mjs', args"]) {
        expect(render.indexOf(use), use).toBeGreaterThan(0)
        expect(render.indexOf(ask), use).toBeLessThan(render.indexOf(use))
      }
      expect(render).toContain('`the full render is refused: ${heldPack.why}. ${A.NOT_STARTED}. ${PACK_NEXT}`')
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 120_000)

  it('b and c, the small pack: one on disk that was made from another pack is not used again, and a stale pack is never made small', async () => {
    const t = tmp()
    try {
      const said: string[] = []
      const ctx = { H: path.join(t, 'H'), say: (l: string) => said.push(l) }
      const mode = { format: { width: 96, height: 54 } }
      const from = packOf(hd, path.join(t, 'from'))
      const opts = { from, named: Pack.packIdentity(from), hash: 'e'.repeat(16), reader }
      const dir = await Work.smallPack(ctx, mode, opts)
      const small = await openPack(dir)
      expect([small.width, small.height, small.frameCount]).toEqual([96, 54, OPENING_PIN.frames])
      const made = treeOf(dir)
      const times = () => fs.readdirSync(dir).sort().map((n) => fs.statSync(path.join(dir, n)).mtimeMs)
      const at = times()
      // started again with nothing changed: the same small pack, not written again, and not a word
      expect(await Work.smallPack(ctx, mode, opts)).toBe(dir)
      expect(times()).toEqual(at)
      expect(said).toEqual([])
      // the pack is exchanged for another one that fits the film: the small pack is made again, and the line says why
      packOf(hd, from, () => {}, ' \n \n')
      const opts2 = { ...opts, named: Pack.packIdentity(from) }
      await Work.smallPack(ctx, mode, opts2)
      expect(said).toHaveLength(1)
      expect(said[0]).toMatch(new RegExp(`^the small pack in .*small-pack is made again, all ${OPENING_PIN.frames} frames of it: it was made from another pack \\(opening\\.bin [0-9a-f]{12}, manifest\\.json [0-9a-f]{12}\\), and this run reads opening\\.bin [0-9a-f]{12}, manifest\\.json [0-9a-f]{12} with build e{16}$`))
      expect(readJson(path.join(dir, Pack.SMALL_RECORD)).from).toEqual(opts2.named)
      // another build makes it again too, and so does a small pack that does not say what it was made from
      expect(Pack.smallPackProblem(dir, { from: opts2.named, engineHash: 'f'.repeat(16), width: 96, height: 54 })).toBe(`it was made with another build (${'e'.repeat(16)})`)
      fs.rmSync(path.join(dir, Pack.SMALL_RECORD))
      expect(Pack.smallPackProblem(dir, { from: opts2.named, engineHash: opts.hash, width: 96, height: 54 })).toBe('it does not say which pack it was made from')
      said.length = 0
      await Work.smallPack(ctx, mode, opts2)
      expect(said[0]).toContain('it does not say which pack it was made from')
      expect(treeOf(dir).filter((l) => !l.startsWith(Pack.SMALL_RECORD))).toEqual(made.filter((l) => !l.startsWith(Pack.SMALL_RECORD)))
      // a pack that is not the one named, and a stale pack of the same count, are refused before anything is made small
      await expect(Work.smallPack(ctx, mode, opts)).rejects.toThrow(/is not the pack the stamp names/)
      packOf(hd, from, late)
      const kept = times()
      await expect(Work.smallPack(ctx, mode, { ...opts, named: Pack.packIdentity(from) })).rejects.toThrow(/does not fit the film of this commit: the opening pack was drawn for another timing/)
      expect(times()).toEqual(kept)
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 240_000)

  it('c, the render: a chunk of the opening counts only when this build made it from the pack this render reads', () => {
    const id = { engineHash: 'e1', renderer: 'r', driver: 'd', chrome: 'c', calibration: SHA('a') }
    const pack = { 'opening.bin': SHA('1'), 'manifest.json': SHA('2') }
    const record = { what: 'opening', first: 0, last: 29, engineHash: 'e1', sha256: SHA('9'), time: 't', pack }
    const ask = (over: Record<string, unknown> = {}) => A.chunkProblem({ what: 'opening', record, bytesSha: SHA('9'), identity: id, calibration: id.calibration, drawn: null, rejected: [], key: 'opening/x', pack, ...over })
    expect(ask()).toBe('')
    expect(ask({ pack: { ...pack, 'manifest.json': SHA('3') } })).toBe(`it was made from another opening pack (opening.bin ${'1'.repeat(12)}, manifest.json ${'2'.repeat(12)}) than the one this render reads (opening.bin ${'1'.repeat(12)}, manifest.json ${'3'.repeat(12)})`)
    expect(ask({ record: { ...record, pack: undefined } })).toBe(`its record does not name the opening pack it was made from, and this render reads opening.bin ${'1'.repeat(12)}, manifest.json ${'2'.repeat(12)}`)
    expect(ask({ record: { ...record, engineHash: 'e0' } })).toBe('it was made by engine e0, and the approved test passed on e1')
    expect(ask({ pack: null })).toContain('than the one this render reads (no pack)')
    // the render hands the judge the pack it reads: the stamp's, or in the tool's own small run the small pack
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain("const packNow = () => renderPack(mode, stamp, path.join(ctx.H, 'small-pack'), hash)")
    expect(work).toContain("pack: what === 'opening' ? k.pack?.() ?? null : null })")
  })

  const haveFfmpeg = !spawnSync('ffmpeg', ['-version']).error
  describe('c, the master of the opening on real runs', () => {
    const tool = rel('tools', 'master.mjs')
    const out = rel('out', 'master', 'test', 'opening')
    const work = rel('out', 'work', 'master', 'test', 'opening')
    const stem = (first: number) => `opening-${String(first).padStart(6, '0')}-${String(first + 1).padStart(6, '0')}`
    const framesDir = (first: number) => path.join(work, `frames-${String(first).padStart(6, '0')}-${String(first + 1).padStart(6, '0')}`)
    // the tool writes a test's chunks into the clone's own test folders: this test takes away what it wrote, and no more
    const sweep = (firsts: number[]) => {
      for (const f of firsts) {
        for (const dir of [out, work]) for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (n.startsWith(stem(f))) fs.rmSync(path.join(dir, n), { force: true })
        fs.rmSync(framesDir(f), { recursive: true, force: true })
      }
    }
    const run = (pack: string, first: number, last: number, ...more: string[]) => {
      const r = spawnSync(process.execPath, [tool, '--what', 'opening', '--format', 'hd', '--chunk', '2', '--first', String(first), '--last', String(last), '--pack', pack, ...more], { encoding: 'utf8', cwd: rel() })
      return { code: r.status, text: `${r.stdout}\n${r.stderr}` }
    }
    const fileFacts = (first: number) => ['mp4', 'json'].map((e) => fs.statSync(path.join(out, `${stem(first)}.${e}`))).map((s) => `${s.size} ${s.mtimeMs}`)

    it.runIf(haveFfmpeg)('a run started again with nothing changed draws no finished chunk twice, and a finished chunk is not taken after the pack is exchanged', () => {
      const t = tmp()
      sweep([146, 148])
      try {
        const pack = packOf(hd, path.join(t, 'pack'))
        const first = run(pack, 146, 149)
        expect(first.code, first.text).toBe(0)
        expect(first.text).toContain('0 chunks are finished, 2 to do, 4 frames to render')
        expect(first.text).not.toContain('drawn again')
        const record = readJson(path.join(out, `${stem(146)}.json`))
        const facts = [fileFacts(146), fileFacts(148)]
        // nothing changed: both chunks are taken as they are, no frame is read and no chunk is encoded
        const again = run(pack, 146, 149)
        expect(again.code, again.text).toBe(0)
        expect(again.text).toContain('2 chunks are finished, 0 to do, 0 frames to render')
        expect(again.text).not.toMatch(/drawn again|^finished opening-| · frame \d+ · /m)
        expect([fileFacts(146), fileFacts(148)]).toEqual(facts)
        // the pack is exchanged for a stale one of the same count: the finished chunks are not taken, and the stale
        // pack stops the run before a frame of it is read. Nothing is drawn again, so no line says so (addition 3),
        // and the two chunks stay on disk as they were
        packOf(hd, pack, late)
        const stale = run(pack, 146, 149)
        expect(stale.code, stale.text).not.toBe(0)
        // the pack is refused before the chunks on disk are counted, so the refused run prints no progress line
        expect(stale.text).not.toMatch(/chunks? (is|are) finished, \d+ to do/)
        expect(stale.text).not.toContain('drawn again')
        expect([fileFacts(146), fileFacts(148)]).toEqual(facts)
        expect(stale.text).toContain('the opening pack was drawn for another timing')
        expect(stale.text).not.toMatch(/^finished opening-/m)
        // a chunk names the pack and the build it was made from
        expect(record.pack).toEqual(Pack.packIdentity(packOf(hd, path.join(t, 'same'))))
        expect(record.engineHash).toBe(engineHash())
        // exchanged for a pack that fits the film: both chunks are made again from it and name it
        packOf(hd, pack, () => {}, ' \n \n')
        const other = run(pack, 146, 149)
        expect(other.code, other.text).toBe(0)
        expect(other.text).toMatch(/drawn again: 2 finished chunks of the opening, made from another opening pack/)
        expect(other.text.match(/^finished opening-/gm)).toHaveLength(2)
        expect(readJson(path.join(out, `${stem(146)}.json`)).pack).toEqual(Pack.packIdentity(pack))
        // a chunk made before chunks named their pack is drawn again once
        const file = path.join(out, `${stem(148)}.json`)
        const old = readJson(file)
        delete old.pack
        fs.writeFileSync(file, JSON.stringify(old, null, 2))
        const unnamed = run(pack, 146, 149)
        expect(unnamed.code, unnamed.text).toBe(0)
        expect(unnamed.text).toContain('1 chunk is finished, 1 to do')
        expect(unnamed.text).toContain('drawn again: 1 finished chunk of the opening, made from a pack that their record does not name.')
      } finally {
        sweep([146, 148])
        fs.rmSync(t, { recursive: true, force: true })
      }
    }, 300_000)

    it.runIf(haveFfmpeg)('a pack that is refused deletes nothing: the PNGs in work that a good pack made stay, and nothing is said to be drawn again', () => {
      const t = tmp()
      sweep([150])
      try {
        const pack = packOf(hd, path.join(t, 'pack'))
        // a run that stops after its PNGs are written leaves them in work
        expect(run(pack, 150, 151, '--min-psnr', '1000').code).not.toBe(0)
        const dir = framesDir(150)
        const listing = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).sort().map((n) => `${n} ${fs.statSync(path.join(dir, n)).size} ${fs.statSync(path.join(dir, n)).mtimeMs} ${L.sha256File(path.join(dir, n))}`)
        const before = listing()
        expect(before.filter((l) => /^\d{6}\.png /.test(l))).toHaveLength(2)
        // the pack is exchanged for a stale one of the same count: refused in the reader's words, and the folder of
        // the PNGs is as it was, file for file
        packOf(hd, pack, late)
        const stale = run(pack, 150, 151)
        expect(stale.code, stale.text).toBe(1)
        expect(stale.text).toContain('master: the opening pack was drawn for another timing')
        expect(listing()).toEqual(before)
        expect(stale.text).not.toContain('drawn again')
        expect(fs.existsSync(path.join(out, `${stem(150)}.mp4`))).toBe(false)
        // a pack of another size than the run asks for: refused by the master's own line, and nothing is deleted
        packOf(hd, pack)
        const size = spawnSync(process.execPath, [tool, '--what', 'opening', '--chunk', '2', '--first', '150', '--last', '151', '--pack', pack], { encoding: 'utf8', cwd: rel() })
        expect(size.status, `${size.stdout}\n${size.stderr}`).toBe(1)
        expect(`${size.stdout}\n${size.stderr}`).toMatch(/master: the opening pack is 1920 x 1080, the master is \d+ x \d+/)
        expect(listing()).toEqual(before)
        // the good pack is back: its PNGs are taken as they are, none was lost to the two refusals
        const back = run(pack, 150, 151, '--min-psnr', '1000')
        expect(back.text).toContain('chunk 000150-000151: 2 of its 2 frames were on disk and were not rendered again')
        expect(back.text).not.toContain('drawn again')
      } finally {
        sweep([150])
        fs.rmSync(t, { recursive: true, force: true })
      }
    }, 300_000)

    it.runIf(haveFfmpeg)('a PNG of frame 152 at the place of frame 153 is not encoded: the frame is drawn again from the pack', async () => {
      const t = tmp()
      sweep([152])
      try {
        const pack = packOf(hd, path.join(t, 'pack'))
        const opened = await openPack(pack)
        const sha = async (i: number) => sha256(await opened.frame(i))
        expect(await sha(152)).not.toBe(await sha(153))
        // a run that stops after its PNGs are written (a floor no encode can pass) leaves them in work
        const stopped = run(pack, 152, 153, '--min-psnr', '1000')
        expect(stopped.code).not.toBe(0)
        const dir = framesDir(152)
        expect(fs.readdirSync(dir).filter((n) => n.endsWith('.png')).sort()).toEqual(['000152.png', '000153.png'])
        const key = readJson(path.join(dir, 'frames.json'))
        // started again with nothing changed: both PNGs are taken as they are
        const again = run(pack, 152, 153, '--min-psnr', '1000')
        expect(again.text).toContain('0 frames to render (2 more are on disk as PNGs)')
        expect(again.text).toContain('chunk 000152-000153: 2 of its 2 frames were on disk and were not rendered again')
        expect(again.text).not.toContain('drawn again')
        // the reader's probe: the pixels of frame 152 at the place of frame 153, beside the record of 153
        fs.copyFileSync(path.join(dir, '000152.png'), path.join(dir, '000153.png'))
        const probe = run(pack, 152, 153)
        expect(probe.code, probe.text).toBe(0)
        expect(probe.text).toContain('chunk 000152-000153: 1 of its 2 frames were on disk and were not rendered again')
        expect(probe.text).toContain("chunk 000152-000153: drawn again from the pack: 1 frame whose PNG in work was not the pack's picture for that frame (frame 153)")
        const record = readJson(path.join(out, `${stem(152)}.json`))
        expect(record.frameHashes).toEqual([await sha(152), await sha(153)])
        // what was encoded is two pictures, not frame 152 twice
        expect(record.decodedHashes[0]).not.toBe(record.decodedHashes[1])
        // the folder of the PNGs names the pack and the build they were made from
        expect(key).toMatchObject({ engineHash: engineHash(), pack: Pack.packIdentity(pack) })
        // PNGs made from another pack are dropped whole, and the line says how many and why
        sweep([152])
        run(pack, 152, 153, '--min-psnr', '1000')
        packOf(hd, pack, () => {}, ' \n \n')
        const other = run(pack, 152, 153)
        expect(other.code, other.text).toBe(0)
        expect(other.text).toMatch(/drawn again: 2 PNGs in work of the opening, made from another opening pack \(opening\.bin [0-9a-f]{12}, manifest\.json [0-9a-f]{12}\)\./)
        expect(other.text).not.toContain('were on disk and were not rendered again')
      } finally {
        sweep([152])
        fs.rmSync(t, { recursive: true, force: true })
      }
    }, 300_000)
  })

  describe('e, the workflow and its scripts', () => {
    it('pins every action of the proof workflow to a full commit, with its version behind it', () => {
      const yml = fs.readFileSync(rel('.github', 'workflows', 'handoff-proof.yml'), 'utf8')
      const uses = yml.split('\n').filter((l) => /^\s*(- )?uses:/.test(l)).map((l) => l.trim().replace(/^- /, ''))
      expect(uses).toHaveLength(9)
      for (const u of uses) expect(u, u).toMatch(/^uses: actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
      const count = (name: string) => uses.filter((u) => u.startsWith(`uses: actions/${name}@`)).length
      expect([count('checkout'), count('setup-node'), count('upload-artifact'), count('download-artifact')]).toEqual([2, 1, 5, 1])
      // one commit an action, wherever it is used
      expect(new Set(uses).size).toBe(4)
    })

    it.skipIf(process.platform === 'win32')('refuses a branch name with a space, a semicolon and a dollar sign in words, and runs nothing', () => {
      const t = tmp()
      try {
        const help = path.join(t, 'help')
        const bin = path.join(t, 'bin')
        fs.mkdirSync(help)
        fs.mkdirSync(bin)
        for (const n of ['shaders.sh', 'proof.sh']) fs.copyFileSync(rel('.github', 'handoff-proof', n), path.join(help, n))
        // git, node and npm of this test write down how they were called and do nothing else
        for (const n of ['git', 'node', 'npm']) {
          fs.writeFileSync(path.join(bin, n), `#!/bin/sh\nprintf '%s' "${n}" >> "$FAKE_LOG"\nfor a in "$@"; do printf ' [%s]' "$a" >> "$FAKE_LOG"; done\nprintf '\\n' >> "$FAKE_LOG"\nif [ "${n}" = git ] && [ "$1" = clone ]; then for last in "$@"; do :; done; mkdir -p "$last"; fi\nexit 0\n`)
          fs.chmodSync(path.join(bin, n), 0o755)
        }
        const sha = 'ab12'.repeat(10)
        const go = (name: string, { branch = 'agent/ok', other = '' } = {}) => {
          const o = path.join(t, name)
          fs.mkdirSync(path.join(o, 'out'), { recursive: true })
          fs.writeFileSync(path.join(help, 'other-head.txt'), `# the head\n${other}\n`)
          const log = path.join(o, 'calls.txt')
          const r = spawnSync('bash', [path.join(help, 'shaders.sh')], { encoding: 'utf8', cwd: o, env: { PATH: `${bin}:${process.env.PATH}`, HOME: o, RUNNER_TEMP: o, PROOF_OUT: path.join(o, 'out'), PROOF_ROOT: path.join(o, 'root'), PROOF_BRANCH: branch, GITHUB_SHA: sha, FAKE_LOG: log } })
          const read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')
          return { code: r.status, notes: read(path.join(o, 'out', 'notes.txt')), calls: read(log), ran: fs.existsSync(path.join(o, 'out', 'ran')), rows: read(path.join(o, 'out', 'results.tsv')) }
        }
        const refusedBranch = 'PROBLEM: the branch whose shaders were to be listed is not a plain branch name (letters, digits, and _ . / - after the first character). Nothing was cloned and no line was run.\n'
        // the branch of the push itself, with a space, a semicolon and a dollar sign
        const a = go('a', { branch: 'x y;touch "$PROOF_OUT/ran";$(touch "$PROOF_OUT/ran")' })
        expect(a).toEqual({ code: 0, notes: `other-head.txt names no head: the shaders of this push are listed\n${refusedBranch}`, calls: '', ran: false, rows: '' })
        // the same through other-head.txt, where a space ends the name
        const b = go('b', { other: `x;touch\${IFS}"$PROOF_OUT/ran";$(touch\${IFS}"$PROOF_OUT/ran") ${sha}` })
        expect(b).toEqual({ code: 0, notes: refusedBranch, calls: '', ran: false, rows: '' })
        // a commit that is not 40 hex characters
        const c = go('c', { other: 'agent/ok 1234;touch${IFS}"$PROOF_OUT/ran"' })
        expect(c).toEqual({ code: 0, notes: 'PROBLEM: the commit whose shaders were to be listed is not 40 hex characters. Nothing was cloned and no line was run.\n', calls: '', ran: false, rows: '' })
        // a plain branch and a full commit run the lines, each as one word of its command
        const d = go('d', { other: `agent/p6-ok_1.2 ${sha}` })
        expect(d.code).toBe(0)
        expect(d.notes).toContain(`the head whose shaders are listed: branch agent/p6-ok_1.2, commit ${sha}`)
        expect(d.notes).not.toContain('PROBLEM')
        expect(d.calls).toContain('git [clone] [--filter=blob:none] [--single-branch] [--branch] [agent/p6-ok_1.2] [https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git] [shaders]\n')
        expect(d.calls).toContain(`git [checkout] [--quiet] [--detach] [${sha}]\n`)
        expect(d.ran).toBe(false)
      } finally {
        fs.rmSync(t, { recursive: true, force: true })
      }
    }, 60_000)
  })

  it('f, the file: the new refusal is named once, where the file lists what stops a render, and no command is added', () => {
    const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const rows = md.split('\n').filter((l) => l.includes('is not the pack the stamp names'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatch(/^\| `the opening pack in render\/opening-pack is not the pack the stamp names \.\.\.` or `\.\.\. does not fit the film of this commit \.\.\.` .*\| stop and report, with those words\./)
    expect(md.split('does not fit the film of this commit').length - 1).toBe(1)
    const lines = md.split('\n')
    const at = lines.indexOf(rows[0]!)
    expect(lines[at + 1]).toBe('| anything else | stop and report |')
    expect(lines.slice(0, at).reverse().find((l) => !l.startsWith('|') && l.trim() !== '')).toBe('Bad, each with the one thing to do:')
    // the words of the row are the words the tool says
    const pack = fs.readFileSync(rel('tools', 'lib', 'handoff-pack.mjs'), 'utf8')
    expect(pack).toContain('is not the pack the stamp names: ')
    expect(pack).toContain('does not fit the film of this commit: ')
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')).toContain("on disk is not taken: ${v.why}. Its film is deleted and it is drawn again")
    // no command of the file changed and none was added
    expect(guideCommands(md).size).toBe(27)
  })
})

describe('order 373: what is joined into a film is what passed, and every record names the opening pack it rests on', () => {
  const reader = { readManifest, plan: openingPlan() }
  const real = rel('render', 'opening-pack')
  const hd = rel('public', 'opening')
  const haveFfmpeg = !spawnSync('ffmpeg', ['-version']).error
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'order-373-'))
  const pad = (n: number) => String(n).padStart(6, '0')
  const E = engineHash()
  // the pack the stamp of this clone names, and another one: the same pictures under another manifest
  const HERE = readJson(rel('render', 'STAMP.json')).opening.files as Record<string, string>
  const OTHER = { ...HERE, 'manifest.json': SHA('e') }
  const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
  /** A pack made from the one in `from`: the same pictures, and `tail` behind the manifest. */
  const packOf = (from: string, dir: string, tail = '') => {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'manifest.json'), fs.readFileSync(path.join(from, 'manifest.json'), 'utf8') + tail)
    fs.copyFileSync(path.join(from, 'opening.bin'), path.join(dir, 'opening.bin'))
    return dir
  }

  // MUST 1, test a: the reader's fixture on a real run of the film tool
  it.runIf(haveFfmpeg)('a, the join: an older holder of an opening chunk with the same recorded frame hashes and another MP4 is not joined, and the film names the bytes and the pack it was made of', () => {
    const t = tmp()
    const tool = rel('tools', 'master.mjs')
    const out = rel('out', 'master', 'test', 'opening')
    const frames = rel('out', 'work', 'master', 'test', 'opening')
    const olderRoot = rel('out', 'master', 'a-373-older')
    const older = path.join(olderRoot, 'test', 'opening')
    const filmB = rel('out', 'master', 'test', 'film-b')
    const films = rel('out', 'work', 'master', 'test')
    const file = (dir: string, what: string, first: number, ext: string) => path.join(dir, `${what}-${pad(first)}-${pad(first + 1)}.${ext}`)
    const node = (...a: string[]) => {
      const r = spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8', cwd: rel() })
      return { code: r.status, text: `${r.stdout}\n${r.stderr}` }
    }
    // the tool writes into the clone's own test folders: this test takes away what it wrote, and no more
    const sweep = () => {
      for (const dir of [out, frames]) for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if ([160, 162].some((f) => n.includes(`${pad(f)}-${pad(f + 1)}`))) fs.rmSync(path.join(dir, n), { recursive: true, force: true })
      for (const n of fs.existsSync(filmB) ? fs.readdirSync(filmB) : []) if (n.startsWith(`film-b-${pad(600)}-${pad(601)}`)) fs.rmSync(path.join(filmB, n), { force: true })
      fs.rmSync(olderRoot, { recursive: true, force: true })
    }
    // a test film that lay there before stands aside and comes back
    const top = () => (fs.existsSync(films) ? fs.readdirSync(films).filter((n) => fs.statSync(path.join(films, n)).isFile()) : [])
    const kept = path.join(t, 'films')
    fs.mkdirSync(kept)
    for (const n of top()) fs.copyFileSync(path.join(films, n), path.join(kept, n))
    sweep()
    try {
      const pack = packOf(hd, path.join(t, 'pack'))
      const made = node('--what', 'opening', '--format', 'hd', '--chunk', '2', '--first', '160', '--last', '163', '--pack', pack)
      expect(made.code, made.text).toBe(0)
      const canon = readJson(file(out, 'opening', 160, 'json'))
      const next = readJson(file(out, 'opening', 162, 'json'))
      expect(canon.sha256).toBe(L.sha256File(file(out, 'opening', 160, 'mp4')))
      expect(next.sha256).not.toBe(canon.sha256)
      expect(canon.pack).toEqual(Pack.packIdentity(pack))
      // the reader's fixture: an older holder of frames 160 to 161 under out/master, whose record tells the same
      // frame hashes for another MP4 (the pictures of frames 162 to 163), made from another pack
      fs.mkdirSync(older, { recursive: true })
      fs.copyFileSync(file(out, 'opening', 162, 'mp4'), file(older, 'opening', 160, 'mp4'))
      fs.writeFileSync(file(older, 'opening', 160, 'json'), JSON.stringify({ ...canon, sha256: next.sha256, bytes: next.bytes, pack: { ...canon.pack, 'manifest.json': SHA('e') } }, null, 2))
      // what a scan of out/master makes of the two, as the direct road of the film tool does: they tell the same
      // build and the same pixels, so they count as one, and the first by name is taken, which is the older one
      const scanned = heldRanges(readChunks([rel('out', 'master')]).filter((c: { record: { what: string; first: number } }) => c.record.what === 'opening' && c.record.first === 160))
      expect(scanned).toHaveLength(1)
      expect(scanned[0].holders).toHaveLength(2)
      expect(scanned[0].taken.file).toBe(file(older, 'opening', 160, 'mp4'))
      // a film needs frames of film B too: a test chunk of two frames, made up from the second chunk
      fs.mkdirSync(filmB, { recursive: true })
      fs.copyFileSync(file(out, 'opening', 162, 'mp4'), file(filmB, 'film-b', 600, 'mp4'))
      const { pack: _pack, ...bare } = next
      fs.writeFileSync(file(filmB, 'film-b', 600, 'json'), JSON.stringify({ ...bare, what: 'film-b', first: 600, last: 601, total: FILM_B_FRAMES, frameSamples: [1, 1], calibration: { sha256: SHA('c') } }, null, 2))
      // the list of what passed, as the render handoff writes it: the canonical chunks, by the sha256 of their bytes
      const entry = (dir: string, what: string, first: number) => {
        const r = readJson(file(dir, what, first, 'json'))
        return { what, first, last: first + 1, file: path.relative(rel(), file(dir, what, first, 'mp4')).split(path.sep).join('/'), sha256: L.sha256File(file(dir, what, first, 'mp4')), engineHash: r.engineHash, ...(what === 'opening' ? { pack: r.pack } : {}) }
      }
      const list = path.join(t, 'approved-chunks.json')
      fs.writeFileSync(list, JSON.stringify({ engineHash: E, pack: canon.pack, chunks: [entry(out, 'opening', 160), entry(out, 'opening', 162), entry(filmB, 'film-b', 600)] }))
      const wav = path.join(t, 'sound.wav')
      expect(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-ac', '2', '-t', '0.1', wav]).status).toBe(0)
      const t0 = Date.now()
      const enc = node('--encode', 'film-a', '--test', '--gaps', '--only', list, '--sound', wav, '--chunk', '2', '--target-mb', '1')
      const rec = top().filter((n) => n.endsWith('.mp4.json')).map((n) => readJson(path.join(films, n))).find((r) => r.which === 'film-a' && Date.parse(r.time) >= t0 - 2000)
      expect(rec, enc.text).toBeTruthy()
      // the opening of the film is the canonical chunk and not the older holder: the record names the bytes joined
      expect(rec.chunks.map((c: { what: string; first: number; sha256: string }) => `${c.what} ${c.first} ${c.sha256}`)).toEqual([`opening 160 ${canon.sha256}`, `opening 162 ${next.sha256}`, `film-b 600 ${next.sha256}`])
      expect(rec.chunks[0].from).toBe('master/test/opening/opening-000160-000161.mp4')
      expect(enc.text).toContain('only the 3 chunks that')
      expect(enc.text).toContain('and no other holder of a range')
      expect(enc.text).not.toContain('a-373-older')
      // and the pack: of the film, and of each chunk of the opening
      expect(rec.pack).toEqual(canon.pack)
      expect(rec.chunks.filter((c: { what: string }) => c.what === 'opening').map((c: { pack: unknown }) => c.pack)).toEqual([canon.pack, canon.pack])
      expect(rec.chunks[2].pack).toBeUndefined()
      expect(rec.approved).toMatchObject({ sha256: L.sha256File(list), chunks: 3 })
      // the handoff holds a film to its list by that record
      const approved = JSON.parse(fs.readFileSync(list, 'utf8')).chunks
      expect(Work.filmOfApproved('film-a', rec, approved, canon.pack)).toBe('')
      // the check before the encode, as the render handoff runs it: it takes the list too, and names no other holder
      const col = node('--collect', path.join(t, 'collect'), '--no-branches', '--only', list)
      expect(col.code, col.text).toBe(0)
      expect(col.text).toContain('only the 3 chunks that')
      expect(col.text).toContain('no flat frame in 3 chunks')
      expect(col.text).not.toContain('a-373-older')
      // a list that names the older holder for the canonical record is refused before anything is joined
      const wrong = path.join(t, 'wrong.json')
      fs.writeFileSync(wrong, JSON.stringify({ engineHash: E, pack: canon.pack, chunks: [{ ...entry(older, 'opening', 160), pack: canon.pack }] }))
      const refused = node('--encode', 'film-a', '--test', '--gaps', '--only', wrong, '--sound', wav, '--chunk', '2', '--target-mb', '1')
      expect(refused.code).not.toBe(0)
      expect(refused.text).toContain('does not name the opening pack the approved chunk was made from')
    } finally {
      sweep()
      for (const n of top()) if (!fs.existsSync(path.join(kept, n)) || L.sha256File(path.join(kept, n)) !== L.sha256File(path.join(films, n))) fs.rmSync(path.join(films, n), { force: true })
      for (const n of fs.readdirSync(kept)) if (!fs.existsSync(path.join(films, n))) fs.copyFileSync(path.join(kept, n), path.join(films, n))
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 300_000)

  it('a, the list: a chunk that is not the approved one is refused by name, whatever lies beside it', () => {
    const t = tmp()
    const root = rel('out', 'master', 'order-373-list')
    try {
      const dir = path.join(root, 'test', 'opening')
      fs.mkdirSync(dir, { recursive: true })
      const name = 'opening-000000-000001'
      const record = { what: 'opening', first: 0, last: 1, engineHash: E, sha256: SHA('a'), pack: HERE, test: true }
      const put = (r: unknown) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(r))
      put(record)
      fs.writeFileSync(path.join(dir, `${name}.mp4`), 'x')
      const file = `out/master/order-373-list/test/opening/${name}.mp4`
      const good = { what: 'opening', first: 0, last: 1, file, sha256: SHA('a'), engineHash: E, pack: HERE }
      const list = (chunks: unknown[]) => {
        const f = path.join(t, 'list.json')
        fs.writeFileSync(f, JSON.stringify({ engineHash: E, pack: HERE, chunks }))
        return f
      }
      const took = approvedChunks(list([good]))
      expect(took.chunks).toHaveLength(1)
      expect(took.chunks[0]).toMatchObject({ record, file: path.join(dir, `${name}.mp4`), test: true, holder: 'order-373-list', from: `master/order-373-list/test/opening/${name}.mp4` })
      expect(took.pack).toEqual(HERE)
      expect(took.sha256).toBe(L.sha256File(path.join(t, 'list.json')))
      // each way an entry and the record beside the film can differ
      expect(() => approvedChunks(list([{ ...good, sha256: SHA('b') }]))).toThrow(`the record of ${file} names the sha256 aaaaaaaaaaaa, and the chunk that was approved has bbbbbbbbbbbb`)
      expect(() => approvedChunks(list([{ ...good, engineHash: 'f'.repeat(16) }]))).toThrow(`the record of ${file} names the build ${E}, and the chunk that was approved was made by ffffffffffffffff`)
      expect(() => approvedChunks(list([{ ...good, pack: OTHER }]))).toThrow(`the record of ${file} does not name the opening pack the approved chunk was made from`)
      expect(() => approvedChunks(list([{ ...good, first: 2, last: 3 }]))).toThrow(`the record of ${file} is of opening 0 to 1, and the chunk that was approved is opening 2 to 3`)
      expect(() => approvedChunks(list([good, good]))).toThrow(`the list of approved chunks names ${file} twice`)
      expect(() => approvedChunks(list([{ ...good, file: path.join(t, `${name}.mp4`) }]))).toThrow('which is no chunk under out/master')
      expect(() => approvedChunks(list([{ ...good, file: `out/master/../outside/${name}.mp4` }]))).toThrow('which is no chunk under out/master')
      expect(() => approvedChunks(list([{ ...good, file: 'out/master/order-373-list/test/opening/notes.mp4' }]))).toThrow('which is no chunk under out/master')
      expect(() => approvedChunks(list([{ ...good, file: file.replace('000000-000001', '000002-000003') }]))).toThrow('has no record beside it')
      expect(() => approvedChunks(list([]))).toThrow('names no chunk')
      expect(() => approvedChunks(path.join(t, 'none.json'))).toThrow('is not one')
      // a holder whose record names another pack, or none, under the name the list approved: never taken
      put({ ...record, pack: OTHER })
      expect(() => approvedChunks(list([good]))).toThrow('does not name the opening pack the approved chunk was made from')
      const { pack: _pack, ...unnamed } = record
      put(unnamed)
      expect(() => approvedChunks(list([good]))).toThrow('does not name the opening pack the approved chunk was made from')
      // and of another build
      put({ ...record, engineHash: 'f'.repeat(16) })
      expect(() => approvedChunks(list([good]))).toThrow(`names the build ffffffffffffffff, and the chunk that was approved was made by ${E}`)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('a, the handoff: the render lists what its gate approved, hands the list to the check before the encode and to every encode, and holds each film to it', () => {
    // one table of what a film is joined from, in the film tool and in the handoff
    expect(Work.JOINS).toEqual(MASTER_JOINS)
    const render = work.slice(work.indexOf('export async function fullRender('), work.indexOf('export function renderHistory('))
    // the list is written from the gate's own verdicts, with the bytes measured, after everything is drawn
    const listed = render.indexOf("approved.push({ what: part.what, first: c.first, last: c.last, file: short(`${v.stem}.mp4`), sha256: v.bytesSha, engineHash: v.record.engineHash, ...(part.what === 'opening' ? { pack: v.record.pack } : {}) })")
    const written = render.indexOf('const only = writeApproved(path.join(ctx.H, APPROVED), { engineHash: hash, pack: packOfRender, named: stamp.opening?.files ?? null, chunks: approved })')
    const collect = render.indexOf("['--collect', path.join(ctx.H, 'collect'), '--no-branches', '--only', only]")
    const encode = render.indexOf("['--encode', which, '--only', only, ...extra]")
    expect(listed).toBeGreaterThan(0)
    expect(written).toBeGreaterThan(listed)
    expect(collect).toBeGreaterThan(written)
    expect(encode).toBeGreaterThan(collect)
    // no other line of the render, and none of the short test, calls the film tool to join without the list
    expect(render.split("'--encode'").length - 1).toBe(1)
    expect(render.split("'--collect'").length - 1).toBe(1)
    const test = work.slice(work.indexOf('async function shortTestOnce('), work.indexOf('function addTally('))
    expect(test.split("'--encode'").length - 1).toBe(1)
    expect(test).toContain("['--encode', 'film-b', '--test', '--gaps', '--only', onlyTest,")
    // a chunk that does not pass once more leaves nothing joined, and a film that is not of the list is not taken
    expect(render).toContain('does not count for this render after everything was drawn: ${v.why}. Nothing was joined into a film. Stop and report')
    expect(render).toContain('was encoded and is not made of the chunks that passed: ${off}. Stop and report')
    expect(render).toContain("const current = filmOfApproved(which, rec, approved, packOfRender) === ''")
    // how a film's record is held to the list
    const chunk = (what: string, first: number, sha: string, more = {}) => ({ what, first, last: first + 1, sha256: sha, ...more })
    const approved = [chunk('opening', 0, SHA('1'), { pack: HERE }), chunk('opening', 2, SHA('2'), { pack: HERE }), chunk('film-b', 0, SHA('3')), chunk('loop', 0, SHA('4'))]
    const filmA = { pack: HERE, chunks: [approved[0], approved[1], approved[2]] }
    expect(Work.filmOfApproved('film-a', filmA, approved, HERE)).toBe('')
    expect(Work.filmOfApproved('film-b', { chunks: [approved[2]] }, approved, HERE)).toBe('')
    expect(Work.filmOfApproved('loop', { chunks: [approved[3]] }, approved, HERE)).toBe('')
    expect(Work.filmOfApproved('film-a', null, approved, HERE)).toBe('the film has no record')
    expect(Work.filmOfApproved('film-a', { pack: HERE, chunks: [approved[0], approved[2]] }, approved, HERE)).toBe('its record names 2 chunks and 3 passed')
    // the older holder's bytes in the place of the canonical chunk
    expect(Work.filmOfApproved('film-a', { pack: HERE, chunks: [{ ...approved[0], sha256: SHA('9') }, approved[1], approved[2]] }, approved, HERE)).toBe('its chunk opening 0 to 1 has the sha256 999999999999, and the one that passed has 111111111111')
    expect(Work.filmOfApproved('film-a', { pack: HERE, chunks: [approved[1], approved[0], approved[2]] }, approved, HERE)).toBe('its chunk 1 is opening 2 to 3, and the one that passed is opening 0 to 1')
    // a film made by the tool before order 373 names no pack for its opening: it is encoded again once
    const before = { chunks: [chunk('opening', 0, SHA('1')), chunk('opening', 2, SHA('2')), approved[2]] }
    expect(Work.filmOfApproved('film-a', before, approved, HERE)).toBe(`its chunk of the opening 0 to 1 is of a pack its record does not name, and this render reads ${Pack.packShort(HERE)}`)
    expect(Work.filmOfApproved('film-a', { chunks: filmA.chunks }, approved, HERE)).toBe(`its record does not name the opening pack, and this render reads ${Pack.packShort(HERE)}`)
    // film B and the loop hold no opening: a change of pack leaves them as they are
    expect(Work.filmOfApproved('film-b', { chunks: [approved[2]] }, approved, OTHER)).toBe('')
    expect(Work.filmOfApproved('loop', { chunks: [approved[3]] }, approved, OTHER)).toBe('')
    expect(Work.filmOfApproved('film-a', filmA, approved, OTHER)).toBe(`its chunk of the opening 0 to 1 is of another pack (${Pack.packShort(HERE)}), and this render reads ${Pack.packShort(OTHER)}`)
  })

  // MUST 2, test b: a pull that brings another pack and leaves the engine as it was, after a finished render
  it('b, the status after a pull with another pack: the short test, then the render, and never the check or the delivery of the earlier film', () => {
    const at = (state: string, minute: number, pack: unknown = undefined, more = {}) => ({ state, why: 'the words of that word', time: new Date(Date.UTC(2026, 10, 29, 4, minute)).toISOString(), engineHash: E, ...(pack ? { pack } : {}), ...more })
    const base = { packages: true, engineHere: E, engineBuilt: E, renderBegun: true }
    const earlier = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3, OTHER), render: at('PASS', 10, OTHER), check: at('PASS', 11, OTHER), deliver: at('PASS', 12, OTHER) }
    // nothing changed: the film of this pack goes on to the clean, as before
    const same = Object.fromEntries(Object.entries(earlier).map(([w, e]) => [w, { ...e, ...('pack' in e ? { pack: HERE } : {}) }]))
    expect(L.statusPlan({ ...base, pack: HERE, ended: same })).toMatchObject({ stage: 'clean', next: 'node tools/handoff.mjs clean' })
    // the pull: every word of the earlier film ended with the earlier pack
    const first = L.statusPlan({ ...base, pack: HERE, ended: earlier })
    expect(first).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    expect(first.why).toBe(`"test" last ended with the opening pack ${Pack.packShort(OTHER)}, and the stamp of this clone names ${Pack.packShort(HERE)}. The opening of the film comes from another pack now, so the short test is run again with it. Nothing drawn is lost`)
    // the short test passed with the pack of this clone: the render, which keeps the engine's chunks
    const tested = { ...earlier, test: at('PASS', 20, HERE) }
    const second = L.statusPlan({ ...base, pack: HERE, ended: tested })
    expect(second).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(second.why).toContain(`the full render that ended here read the opening pack ${Pack.packShort(OTHER)}, and the stamp of this clone names ${Pack.packShort(HERE)}`)
    expect(second.why).toContain('The render line draws the opening again from this pack and encodes film A again, and it keeps every finished chunk of film B and of the loop')
    expect(second.why).toContain("It starts only after Brandon's yes for this test")
    // the render line was run before the test and was refused for the changed pack: the test first, and once it has
    // passed the refusal before it is over, so the next line is the render and not a stop
    const refusedFirst = { ...earlier, render: at('FAIL', 15, HERE, { refused: true }) }
    expect(L.statusPlan({ ...base, pack: HERE, ended: refusedFirst })).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    const then = L.statusPlan({ ...base, pack: HERE, ended: { ...refusedFirst, test: at('PASS', 20, HERE) } })
    expect(then).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(then.why).toBe("the render line was last refused before the short test that has passed here since. The full render is started by its line, and only after Brandon's yes for this test, as 2.2 says. That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing")
    // a refusal that came after the test stands as before: no line is named, and the table of 2.2 is
    expect(L.statusPlan({ ...base, pack: HERE, ended: { ...refusedFirst, test: at('PASS', 20, HERE), render: at('FAIL', 25, HERE, { refused: true }) } })).toMatchObject({ stage: 'render', next: '' })
    // the render ended with this pack: the check, the delivery, and the clean only after both passed with it
    const rendered = { ...tested, render: at('PASS', 30, HERE) }
    expect(L.statusPlan({ ...base, pack: HERE, ended: rendered })).toMatchObject({ stage: 'check', next: 'node tools/handoff.mjs check' })
    expect(L.statusPlan({ ...base, pack: HERE, ended: { ...rendered, check: at('PASS', 31, HERE) } })).toMatchObject({ stage: 'deliver', next: 'node tools/handoff.mjs deliver' })
    expect(L.statusPlan({ ...base, pack: HERE, ended: { ...rendered, check: at('PASS', 31, HERE), deliver: at('PASS', 32, HERE) } })).toMatchObject({ stage: 'clean', next: 'node tools/handoff.mjs clean' })
    // at no place of the way does a check or a delivery of the earlier pack count, however late it ended
    for (const ended of [earlier, tested, { ...tested, check: at('PASS', 40, OTHER), deliver: at('PASS', 41, OTHER) }]) expect(['check', 'deliver', 'clean', 'all is done']).not.toContain(L.statusPlan({ ...base, pack: HERE, ended }).stage)
    expect(L.statusPlan({ ...base, pack: HERE, ended: { ...rendered, check: at('PASS', 40, OTHER), deliver: at('PASS', 41, OTHER) } })).toMatchObject({ stage: 'check', next: 'node tools/handoff.mjs check' })
    // a check or a delivery that was refused for the earlier pack is no failure to stop at
    expect(L.statusPlan({ ...base, pack: HERE, ended: { ...earlier, deliver: at('FAIL', 50, OTHER, { refused: true }) } })).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    // the words that say which pack a word ended with, and the tool that writes them into its record
    expect(L.PACKED).toEqual(['test', 'render', 'check', 'deliver'])
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain('...packOf(cmd, result)')
    expect(tool).toMatch(/statusPlan\(\{[^}]*pack: /)
  })

  it('b, the delivery and the clean: what was checked or delivered with another pack is refused, and nothing is copied or deleted', async () => {
    const t = tmp()
    let spy: { mockRestore: () => void } | null = null
    try {
      const H = path.join(t, 'handoff')
      fs.mkdirSync(H, { recursive: true })
      const ctx = { H, T: { small: true }, say: () => {}, note: () => {} }
      // the Desktop of this test is a folder of its own: nothing it delivers by mistake reaches the real one
      const desktop = path.join(t, 'Desktop')
      spy = vi.spyOn(Machine, 'readMachine').mockReturnValue({ desktop } as ReturnType<typeof Machine.readMachine>)
      const film = path.join(t, 'film.mp4')
      fs.writeFileSync(film, 'the film')
      const files = Object.fromEntries(L.KINDS.map((kind: string) => [kind, { file: film, bytes: 8, sha256: L.sha256File(film) }]))
      const said = `another opening pack (${Pack.packShort(OTHER)}), and the stamp of this clone names ${Pack.packShort(HERE)}`
      // the delivery: a check that passed with the earlier pack
      fs.writeFileSync(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, files, pack: OTHER }))
      const d = await Work.deliver(ctx, () => 'the report')
      expect(d).toMatchObject({ pass: false, refused: true, pack: HERE })
      expect(d.why).toBe(`nothing is delivered: the check passed with ${said}. ${Work.OTHER_PACK}`)
      expect(fs.existsSync(desktop)).toBe(false)
      // and a check of the tool before order 373, which names no pack
      fs.writeFileSync(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, files }))
      expect((await Work.deliver(ctx, () => 'the report')).why).toContain('nothing is delivered: the check passed with no opening pack named in its record')
      expect(fs.existsSync(desktop)).toBe(false)
      // the clean: a delivery of the earlier pack does not count, and the work stays
      const delivered = { pass: true, pack: OTHER, files: L.KINDS.map((kind: string) => ({ kind, file: film, bytes: 8, sha256: L.sha256File(film) })) }
      fs.writeFileSync(path.join(H, 'deliver.json'), JSON.stringify(delivered))
      fs.writeFileSync(path.join(H, 'render-state.json'), '{}')
      const zip = () => {
        throw new Error('the records were zipped for a clean that may not run')
      }
      const c = Work.clean({ H, T: { small: true } }, zip)
      expect(c.pass).toBe(false)
      expect(c.why).toBe(`the last delivery was of films made with ${said}, so the work files stay. ${Work.OTHER_PACK}`)
      expect(fs.existsSync(path.join(H, 'render-state.json'))).toBe(true)
      expect(fs.readFileSync(film, 'utf8')).toBe('the film')
      // the upload's gate: such a delivery does not stand
      const checked = { pass: true, files, pack: OTHER }
      expect(A.deliveryStands(delivered, checked)).toBe(true)
      expect(A.deliveryStands(delivered, checked, HERE)).toBe(false)
      expect(A.deliveryStands({ ...delivered, pack: HERE }, checked, HERE)).toBe(false)
      expect(A.deliveryStands({ ...delivered, pack: HERE }, { ...checked, pack: HERE }, HERE)).toBe(true)
      // (since order 392, SHOULD 4, the upload says the pack and names the status line, and not the delivery line)
      expect(A.uploadApprovalProblems({ approval: null, delivered, repo: null, checked, pack: HERE })[0]).toBe(`nothing is sent and no yes for the upload is taken: the last delivery was of films made with ${said}. ${Work.OTHER_PACK}`)
      // the sentence names the status line and says that nothing is lost
      expect(Work.OTHER_PACK).toContain('node tools/handoff.mjs status')
      // (since order 392 it says only what was measured: no pull, and no promise of what the status then names)
      expect(Work.OTHER_PACK).toContain('Nothing of the render was deleted')
      expect(Work.OTHER_PACK).not.toMatch(/pull|keeps every finished chunk/i)
    } finally {
      spy?.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  // (order 410, point 2 e: the first words of that refusal name what changed, and here it is the opening pack alone)
  it('b, the short test, the yes and the check: the mark of the test names the pack, a render after a change of pack is refused as a changed opening pack, and a film of another pack does not pass the check', () => {
    const stampOf = (files: Record<string, string>) => ({ references: [{ what: 'film-b', frame: 120, sha256: SHA('1') }], floors: { psnrWhole: 30 }, opening: { files } })
    const of = (files: Record<string, string>) => A.identityOf({ engineHash: E, stamp: stampOf(files), calibration: SHA('c'), renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11)', driver: '32.0.15.6094', chrome: '147.0.7727.15' })
    const tested = of(OTHER)
    const now = of(HERE)
    // the mark is the sha256 of both files, in full
    expect(now.pack).toBe(`opening.bin ${HERE['opening.bin']}, manifest.json ${HERE['manifest.json']}`)
    expect(A.identityDiff(now, { ...now })).toEqual([])
    // the engine, the references and the floors are the same, and the pack alone is another one
    expect(tested.stamp).toBe(now.stamp)
    expect(A.identityDiff(tested, now)).toEqual([`the opening pack is now ${Pack.packShort(HERE)}, and the test passed on ${Pack.packShort(OTHER)}`])
    expect(A.buildChanged(A.identityDiff(tested, now))).toBe(`the opening pack changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the opening pack is now ${Pack.packShort(HERE)}, and the test passed on ${Pack.packShort(OTHER)}`)
    // a yes given on the test of the earlier pack does not start a render of this one
    const longRun: { kind: string; text: string }[] = []
    const o = { words: 'yes the full render may start', time: '2026-11-29T04:00:00.000Z', machine: 'm1', identity: tested, test: { time: '2026-11-29T03:00:00.000Z', report: { path: 'r', sha256: SHA('r') }, film: { path: 'f', sha256: SHA('f') }, sheet: { path: 's', sha256: SHA('s') } }, disk: { needBytes: 1, freeBytes: 2 }, longRun }
    const yes = A.renderApproval(o)
    expect(yes.lines).toContain(`  the opening      read from the pack the stamp names: ${Pack.packShort(OTHER)}`)
    expect(yes.record.identity.pack).toBe(tested.pack)
    expect(A.renderApprovalProblems({ approval: yes.record, machine: 'm1', identity: tested, test: { time: o.test.time }, reportSha: SHA('r'), longRun })).toEqual([])
    expect(A.renderApprovalProblems({ approval: yes.record, machine: 'm1', identity: now, test: { time: o.test.time }, reportSha: SHA('r'), longRun })[0]).toContain(`was given for another build than the one that is here now (the opening pack is now ${Pack.packShort(HERE)}, and the test passed on ${Pack.packShort(OTHER)})`)
    // the short test writes the pack into its record, the check and the delivery into theirs, the render into its own
    const test = work.slice(work.indexOf('async function shortTestOnce('), work.indexOf('function addTally('))
    expect(test).toContain('if (held) result.pack = held.id')
    const check = work.slice(work.indexOf('export async function check('), work.indexOf('export async function deliver('))
    expect(check).toContain('out.pack = named')
    expect(check).toContain("row('the opening pack of film A', ")
    expect(check).toContain("row('the films are made of the approved chunks', ")
    // (since order 392 the words are those of what the record of film A says: packOfFilmA)
    expect(check).toContain('The film was made with another opening pack than the one the stamp of this clone names')
    expect(check).toContain("${made.said ? `. ${made.said[0].toUpperCase()}${made.said.slice(1)}. ${OTHER_PACK}` : ''}")
    expect(work).toContain("return end({ pass: true, pack: stamp.opening?.files ?? null, why: `the two films, the loop and the screenshot are made in")
    expect(work).toContain('small: mode.small, pack: packHere, sources: checked.sources ?? null, time: new Date().toISOString() }')
    // the row of the check, by the function it asks: a film A whose opening names the earlier pack
    const filmA = { pack: OTHER, chunks: [{ what: 'opening', first: 0, last: 1, sha256: SHA('1'), pack: OTHER }, { what: 'film-b', first: 0, last: 1, sha256: SHA('3') }] }
    expect(Work.filmOfApproved('film-a', filmA, filmA.chunks, HERE)).toBe(`its chunk of the opening 0 to 1 is of another pack (${Pack.packShort(OTHER)}), and this render reads ${Pack.packShort(HERE)}`)
    expect(Work.filmOfApproved('film-a', filmA, filmA.chunks, OTHER)).toBe('')
  })

  // S2, test c
  // Order 392, SHOULD 3: this test walks the road of the command line. carryOut is the function of tools/handoff.mjs
  // that every word runs through and that writes the report and the records, and report-test.txt is in the list
  it('c, a short test that is refused for its pack leaves the earlier test, its report, the yes given on it and its work as they were', async () => {
    const t = tmp()
    // the pack is asked through one function of the pack's own file; before order 373 its name was packProblem
    const seam = ('openHeld' in Pack ? 'openHeld' : 'packProblem') as 'openHeld'
    const asked = Pack[seam]
    const other = packOf(real, path.join(t, 'other'), ' \n \n')
    const spy = vi.spyOn(Pack, seam).mockImplementation(((_dir: string, o: object) => asked(other, o)) as typeof asked)
    try {
      const Tool = await import('../tools/handoff.mjs')
      const H = path.join(t, 'handoff')
      const time = '2026-11-29T06:00:00.000Z'
      const report = 'the report of the short test that passed, which the yes names by its sha256\n'
      const yes = { what: 'render', words: 'yes', machine: 'm1', identity: {}, time: '2026-11-29T06:10:00.000Z', test: { time, report: { path: 'report-test.txt', sha256: sha256(report) } }, longRun: [] }
      const keep: Record<string, string> = {
        'test.json': JSON.stringify({ pass: true, time }),
        'report-test.txt': report,
        'ended.json': JSON.stringify({ test: { state: 'PASS', why: 'the short test passed', time, engineHash: E, pack: HERE } }),
        [A.APPROVAL_FILES.render]: JSON.stringify(yes),
        [A.APPROVAL_FILES.asked]: '{"asked":true}',
        [path.join('test', 'contact-sheet.jpg')]: 'the sheet of the earlier test',
        [path.join('test', 'film.mp4')]: 'the film of the earlier test',
      }
      for (const [n, text] of Object.entries(keep)) {
        fs.mkdirSync(path.dirname(path.join(H, n)), { recursive: true })
        fs.writeFileSync(path.join(H, n), text)
      }
      const facts = () => Object.fromEntries(Object.keys(keep).map((n) => [n, fs.existsSync(path.join(H, n)) ? `${L.sha256File(path.join(H, n))} ${fs.statSync(path.join(H, n)).mtimeMs}` : 'gone']))
      const before = facts()
      const said: string[] = []
      const ctx = { cmd: 'test', T: {}, H, lines: said, tables: [], say: (l: string) => said.push(l), note: () => {}, heartbeat: null, heartbeatLine: null, args: [] }
      const done = await Tool.carryOut('test', ctx)
      // the earlier test, its report, its yes, its record of how it ended and its work are as they were, byte for byte
      expect(facts()).toEqual(before)
      for (const [n, text] of Object.entries(keep)) expect(fs.readFileSync(path.join(H, n), 'utf8'), n).toBe(text)
      // what the refusal has to say is in two files of its own name beside them, and in no other
      expect(fs.readdirSync(H).sort()).toEqual([...Object.keys(keep).map((n) => n.split(path.sep)[0]).filter((n, i, a) => a.indexOf(n) === i), 'refused.json', 'report-test-refused.txt'].sort())
      expect(done.state).toBe('FAIL')
      expect(done.report).toBe(path.join(H, 'report-test-refused.txt'))
      expect(done.where[0]).toEqual({ label: 'THE REPORT', path: path.join(H, 'report-test-refused.txt') })
      expect(done.why).toMatch(/^the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. Nothing was drawn and nothing was compared, and the test before this one, its yes and its work are as they were\. /)
      expect(done.why).toContain(Work.PACK_NEXT)
      expect(fs.readFileSync(path.join(H, 'report-test-refused.txt'), 'utf8')).toContain(`FAIL: ${done.why}`)
      expect(spy).toHaveBeenCalledTimes(1)
      const refused = readJson(path.join(H, 'refused.json'))
      expect(refused.test).toMatchObject({ state: 'FAIL', refused: true, for: 'pack', engineHash: E, pack: HERE })
      // the yes that names the report by its sha256 counts again: the render asks it of report-test.txt, as before
      const testRec = readJson(path.join(H, 'test.json'))
      expect(A.renderApprovalProblems({ approval: readJson(path.join(H, A.APPROVAL_FILES.render)), machine: 'm1', identity: {}, test: testRec, reportSha: L.sha256File(path.join(H, 'report-test.txt')), longRun: [] })).toEqual([])
      // had the refusal's report been written over it, as before order 392, the yes would not count
      expect(A.renderApprovalProblems({ approval: yes, machine: 'm1', identity: {}, test: testRec, reportSha: L.sha256File(path.join(H, 'report-test-refused.txt')), longRun: [] })[0]).toContain('its report is not the one his yes names')
      // c of the order: where no test has passed, a refused test leaves no report-test.txt for a yes to name
      const H2 = path.join(t, 'handoff-2')
      fs.mkdirSync(H2, { recursive: true })
      await Tool.carryOut('test', { ...ctx, H: H2, lines: [], tables: [] })
      expect(fs.readdirSync(H2).sort()).toEqual(['refused.json', 'report-test-refused.txt'])
      const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
      expect(work).toContain("const reportFile = path.join(ctx.H, 'report-test.txt')")
      expect(work).toContain("const reportOfTest = path.join(ctx.H, 'report-test.txt')")
      expect(work).not.toContain('-refused.txt')
      // and the word does not write a refused test over the record of the earlier one
      const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
      expect(tool).toContain("if (KEPT[cmd] && !result.refused) {")
      expect(tool).toContain("if (cmd === 'test' && !result.refused) {")
    } finally {
      spy.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 240_000)

  // Order 392, SHOULD 3, b and d: what the status says after such a refusal, while the pack is wrong and after
  it('c, the status after a short test that was refused for its pack: the refusal while the pack on disk is wrong, then what is true, with one dot', () => {
    const at = (state: string, minute: number, more = {}) => ({ state, why: 'the words of that word.', time: new Date(Date.UTC(2026, 10, 29, 6, minute)).toISOString(), engineHash: E, pack: HERE, ...more })
    const base = { packages: true, engineHere: E, engineBuilt: E, pack: HERE }
    const ended = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3) }
    const why = `the opening pack in render/opening-pack is not the pack the stamp names: manifest.json has the sha256 aaaaaaaaaaaa and the stamp names bbbbbbbbbbbb. Nothing was drawn and nothing was compared, and the test before this one, its yes and its work are as they were. ${Work.PACK_NEXT}`
    const refused = { test: at('FAIL', 20, { why, refused: true, for: 'pack' }) }
    const wrong = 'the opening pack in render/opening-pack is not the pack the stamp names'
    // while the pack on disk is wrong: the refusal's own sentence, no line, and no word of a test that failed
    const now = L.lastSaid(ended, refused, { packWhy: wrong })
    expect(now.test).toMatchObject({ state: 'FAIL', refused: true })
    const first = L.statusPlan({ ...base, ended: now, yes: true, packWhy: wrong })
    expect(first).toMatchObject({ stage: 'test', next: '' })
    expect(first.why).toBe(`the line of "test" was refused before anything was drawn or compared, which is no test that failed: ${why.replace(/\.$/, '')}`)
    expect(first.why).not.toContain('ended in FAIL')
    expect(first.why).not.toContain('It is not run a second time')
    // d: the two dots are one, in the status and in the last line the status prints
    const lines = L.statusLines({ clone: 'C:\\clone', engineHere: E, engineBuilt: E, engineStamp: E, released: true, ended: now, plan: first })
    for (const l of [...lines, `${first.stage}: ${first.why}. Next line: none`]) expect(l, l).not.toMatch(/\.\./)
    // a real failed test keeps its words, with one dot too
    const failedTest = L.statusPlan({ ...base, ended: { ...ended, test: at('FAIL', 30) } })
    expect(failedTest.why).toBe("the short test ended in FAIL on this build: the words of that word. It is not run a second time to see whether it passes, but for the one case 1.5 names, and then only on Brandon's word. Stop and give Brandon the report")
    // the pack on disk is the stamp's again: the refusal is over, and what the word did before it is read
    const after = L.lastSaid(ended, refused, { packWhy: '' })
    expect(after.test).toEqual(ended.test)
    // a passed test and its yes stand: the render
    const withYes = L.statusPlan({ ...base, ended: after, yes: true })
    expect(withYes).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(withYes.why).toBe("the short test passed on this build, and Brandon's yes on record names this test and its report. The full render is started by its line, as 2.2 says. That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing")
    // a passed test and no yes: step 1 is done, as before
    expect(L.statusPlan({ ...base, ended: after })).toMatchObject({ stage: 'step 1 is done', next: '' })
    // no test passed before the refusal: the test
    const none = L.statusPlan({ ...base, ended: L.lastSaid({ setup: ended.setup, doctor: ended.doctor }, refused, { packWhy: '' }) })
    expect(none).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    expect(none.why).toBe('"test" has not been run in this clone yet')
    // a line that ran to its end after the refusal is what counts, and a refusal for another reason stands as before
    expect(L.lastSaid({ test: at('PASS', 40) }, refused, { packWhy: wrong }).test.state).toBe('PASS')
    expect(L.lastSaid(ended, { render: at('FAIL', 20, { refused: true }) }, { packWhy: '' }).render).toMatchObject({ state: 'FAIL', refused: true })
    // the status of the command line reads the two records this way and asks the pack on disk
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain("const ended = L.lastSaid(readOr(file('ended.json'), {}), readOr(file(REFUSED), {}), { packWhy })")
    expect(tool).toContain("packWhy = await P.packProblem(rel('render', 'opening-pack'), { named: stamp.opening.files, where: 'render/opening-pack' })")
    expect(tool).toMatch(/statusPlan\(\{[^}]*yes, packWhy \}\)/)
    // the command line still runs its word when node is given this file: a word it does not know is refused by it
    const line = spawnSync(process.execPath, [rel('tools', 'handoff.mjs'), 'no-such-word'], { encoding: 'utf8' })
    expect(line.status).toBe(1)
    expect(line.stdout).toContain('FAIL: this tool takes one word and nothing else')
  })

  // S3, test d (order 373), made whole by order 392, SHOULD 1: one case for each refusal the stamp has. The stamp
  // is the function the command line runs, with a plan, a pack, a build and folders of this test in place of the
  // real ones: the folder that stands for render/refs is a copy of it, and the clone's own is never written
  it('d, a stamp that is refused has written nothing, in the destination and in its folder of work', async () => {
    const t = tmp()
    try {
      const sharp = (await import('sharp')).default
      const plan = readJson(rel('render', 'PLAN.json'))
      const show = (dir: string) => (name: string) => fs.readFileSync(path.join(dir, name))
      const built = { engineHash: E }
      /** Every file of a folder, by its sha256 and its time of writing. */
      const facts = (dir: string) => Object.fromEntries((fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []).map((n) => [n, `${L.sha256File(path.join(dir, n))} ${fs.statSync(path.join(dir, n)).mtimeMs}`]))
      const own = () => ({ stamp: `${L.sha256File(rel('render', 'STAMP.json'))} ${fs.statSync(rel('render', 'STAMP.json')).mtimeMs}`, pack: facts(real), refs: facts(rel('render', 'refs')) })
      const before = own()
      const refs = path.join(t, 'refs')
      fs.cpSync(rel('render', 'refs'), refs, { recursive: true })
      const refsBefore = facts(refs)
      expect(Object.keys(refsBefore).length).toBeGreaterThan(0)
      // what an earlier stamp left in its folder of work
      const left = path.join(t, 'stamp-pack')
      fs.mkdirSync(left)
      fs.writeFileSync(path.join(left, 'opening.bin'), 'left by an earlier stamp')
      const leftBefore = facts(left)
      // the plans of this test: the opening alone, and the opening with one frame of film B that has no reference
      const opening = plan.frames.filter((f: { what: string }) => f.what === 'opening')
      const first = `opening:${opening[0].frame}`
      const extra = { what: 'film-b', frame: 7, name: 'a frame of this test', cuts: [{ name: 'c', x: 0, y: 0, w: 64, h: 64 }], glass: [{ name: 'g', x: 64, y: 64, w: 64, h: 64 }] }
      const planO = { ...plan, frames: opening }
      const planX = { ...plan, frames: [...opening, extra] }
      const samples = async () => ({ 'film-b': [[8, 100]], loop: [[8, 10]] })
      const { width, height } = Work.modeOf({ T: {} }, Work.loadCfg()).format
      /** A picture of film B frame 7 as the stamp's own drawing leaves it in its folder of frames, with its record. */
      const drawn = async (dir: string, w: number, h: number, flat = false) => {
        fs.mkdirSync(dir, { recursive: true })
        const rgb = Buffer.alloc(w * h * 3, 40)
        if (!flat) for (let y = 0; y < h; y++) rgb.fill(y & 255, y * w * 3, (y + 1) * w * 3)
        await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 1 }).toFile(path.join(dir, 'film-b-000007.png'))
        fs.writeFileSync(path.join(dir, 'film-b-000007.json'), JSON.stringify({ what: 'film-b', frame: 7, engineHash: E, travelPx: 1, samples: 8, seconds: 1, sha256: L.sha256File(path.join(dir, 'film-b-000007.png')), file: 'film-b-000007.png', renderer: 'a test', browser: 'a test' }))
        return dir
      }
      let n = 0
      const run = async (argv: string[], seams: Record<string, unknown> = {}) => {
        const into = path.join(t, `into-${++n}`)
        const stampFile = path.join(t, `STAMP-${n}.json`)
        const aside = path.join(t, `aside-${n}`)
        const r = await makeStamp(argv, () => {}, { plan: planO, show: show(real), into, work: left, reader, built, refs, stampFile, aside, frames: path.join(t, `frames-${n}`), samples, ...seams })
        return { r, into, stampFile, aside }
      }
      const refused = async (argv: string[], seams: Record<string, unknown> = {}) => {
        const { r, into, stampFile, aside } = await run(argv, seams)
        const at = `${argv.join(' ')}: ${r.why}`
        expect(r.pass, at).toBe(false)
        // a fresh destination that is empty afterwards: it is not there at all, and neither is a stamp
        expect([fs.existsSync(into), fs.existsSync(stampFile), fs.existsSync(aside)], at).toEqual([false, false, false])
        // the references and the stamp's folder of work: the same by sha256 and time of writing
        expect(facts(refs), at).toEqual(refsBefore)
        expect(facts(left), at).toEqual(leftBefore)
        return r.why as string
      }
      // 1. a plan that is not whole
      expect(await refused(['--released', 'false'], { plan: { ...plan, frames: [] } })).toBe('the plan is not whole: the plan names no frame')
      // 2. and 3. a frame the plan does not hold, and a flag that is not one
      expect(await refused(['--released', 'false', '--only', 'film-b:999999'])).toBe('--only names film-b:999999, and the plan has no such frame')
      expect(await refused(['--released', 'maybe'])).toBe('--released takes true or false')
      // 4. a build that is not this engine's
      expect(await refused(['--released', 'false'], { built: { engineHash: 'not this engine' } })).toBe(`the build is not made for engine ${E}. Run npm run build first`)
      expect(await refused(['--released', 'false'], { built: null })).toBe(`the build is not made for engine ${E}. Run npm run build first`)
      // 5. a pack of another size than the film's, a stale pack, and a pack of another count
      const size = await refused(['--released', 'false'], { format: { width: 1920, height: 1080 } })
      expect(size).toMatch(/^the opening pack is \d+ x \d+, not 1920 x 1080\. Nothing was copied to /)
      const m = (change: (x: { frameCount: number; frames: number[]; states: { typed: number }[] }) => void, dir: string) => {
        fs.mkdirSync(dir, { recursive: true })
        const x = JSON.parse(fs.readFileSync(path.join(real, 'manifest.json'), 'utf8'))
        change(x)
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(x))
        fs.copyFileSync(path.join(real, 'opening.bin'), path.join(dir, 'opening.bin'))
        return dir
      }
      const stale = m((x) => { x.states[reader.plan.keyTaps[11]!]!.typed = 11 }, path.join(t, 'stale'))
      expect(await refused(['--released', 'false'], { show: show(stale) })).toContain('the opening pack was drawn for another timing')
      const shorter = m((x) => { x.frameCount -= 1; x.frames.pop(); x.states.pop() }, path.join(t, 'shorter'))
      expect(await refused(['--released', 'false'], { show: show(shorter) })).toContain(`the opening pack holds ${OPENING_PIN.frames - 1} frames`)
      // 6. the reader's fixture: a plan that names a frame the opening does not have. The reference of the opening
      // frame before it was made already, and the pack was good
      const beyond = { ...plan, frames: [...plan.frames, { what: 'opening', frame: 99999, name: 'beyond the opening', cuts: [{ name: 'c', x: 0, y: 0, w: 64, h: 64 }] }] }
      expect(await refused(['--released', 'false', '--only', 'opening:99999'], { plan: beyond })).toBe(`the opening has frames 0 to ${OPENING_PIN.frames - 1}, and the plan names 99999`)
      // 7. a stamp that is to be released while a frame of the plan has no reference: after the opening's was made
      expect(await refused(['--released', 'true', '--only', first], { plan: planX })).toBe('a stamp can be released only when every frame of the plan has its reference, and film-b:7 are still to draw')
      // 8. and 9. frames that could not be drawn, and a frame the drawing did not leave
      expect(await refused(['--released', 'false', '--only', 'film-b:7'], { plan: planX, draw: async () => ({ code: 1, tail: ['one', 'two', 'three'] }) })).toBe('the frames of film-b could not be drawn: one / two / three')
      expect(await refused(['--released', 'false', '--only', 'film-b:7'], { plan: planX, draw: async () => ({ code: 0, tail: [] }) })).toBe('film-b frame 7 was not drawn')
      // 10. and 11. a drawn picture of another size, and a flat one
      expect(await refused(['--released', 'false', '--only', 'film-b:7'], { plan: planX, frames: await drawn(path.join(t, 'small'), 64, 36) })).toBe('film-b-000007.png is 64 x 36')
      expect(await refused(['--released', 'false', '--only', 'film-b:7'], { plan: planX, frames: await drawn(path.join(t, 'flat'), width, height, true) })).toBe('film-b frame 7: it is one flat value (40 to 40) over the whole picture')
      // 12. and 13. references that are too large in all, and one file that is too large
      expect(await refused(['--released', 'false'], { limits: { refs: 1 } })).toMatch(/^the references are .* MB, over the .* MB they may be in all\. Take a cut out of the plan$/)
      expect(await refused(['--released', 'false'], { limits: { file: 1 } })).toMatch(/ is over .* MB$/)
      // 14. a reference that was drawn with another count of samples than the rule gives now
      const good = await drawn(path.join(t, 'good'), width, height)
      expect(await refused(['--released', 'false'], { plan: planX, frames: good, samples: async () => ({ 'film-b': [[16, 100]], loop: [[8, 10]] }) })).toBe('film-b frame 7 was drawn with 8 samples and the rule now gives it 16. Run the stamp with --again')
      // 15. a stamp that would not be whole
      expect(await refused(['--released', 'false'], { samples: async () => ({ 'film-b': [], loop: [[8, 10]] }) })).toContain('the stamp would not be whole: the stamp holds no frame count for film-b')
      // 16. a copy of the pack that is not the pack that was checked: the last refusal there is
      expect(await refused(['--released', 'false'], { write: (file: string) => fs.writeFileSync(file, 'not the pack that was checked') })).toMatch(/^the opening pack could not be copied whole to .*: the copy of (opening\.bin|manifest\.json) is not the file that was checked\. Nothing was left there, and no reference and no stamp was written\. Run the stamp again$/)
      // the pack itself, by its own function: asked in memory, of the size it is held to, and nothing written on a refusal
      const sized = await planPack(plan, { show: show(real), into: path.join(t, 'p-into'), work: path.join(t, 'p-work'), reader, format: { width: 1920, height: 1080 } })
      expect(sized.why).toMatch(/^the opening pack is \d+ x \d+, not 1920 x 1080\. Nothing was copied to /)
      expect([fs.existsSync(path.join(t, 'p-into')), fs.existsSync(path.join(t, 'p-work'))]).toEqual([false, false])
      const taken = await planPack(plan, { show: show(real), into: path.join(t, 'g-into'), work: path.join(t, 'g-work'), reader })
      expect(taken.why).toBeUndefined()
      expect(taken.files).toEqual(HERE)
      expect(fs.readdirSync(path.join(t, 'g-into')).sort()).toEqual(['manifest.json', 'opening.bin'])
      expect(fs.existsSync(path.join(t, 'g-work'))).toBe(false)
      // the pack is held as it was opened: the stamp and the handoff take it from that one opening
      expect(taken.pack?.frameCount).toBe(OPENING_PIN.frames)
      const stampTool = fs.readFileSync(rel('tools', 'lib', 'handoff-stamp.mjs'), 'utf8')
      expect(stampTool).toContain('const pack = taken.pack')
      expect(stampTool).not.toContain('openPack(')
      expect(work).not.toContain('openPack(')
      // and what a stamp that passes writes, last and all of it. First one that makes a part of the references only:
      // the pack and the reference it made are in their places, the other references are as they were, no stamp
      const part = await run(['--released', 'false', '--only', first], { plan: planX })
      expect(part.r, part.r.why).toMatchObject({ pass: true, partial: true })
      expect(Pack.packIdentity(part.into)).toEqual(HERE)
      expect(fs.existsSync(part.stampFile)).toBe(false)
      const afterPart = facts(refs)
      expect(Object.keys(afterPart)).toEqual(Object.keys(refsBefore))
      const ofOpening = (name: string) => name.startsWith('opening-')
      expect(Object.keys(afterPart).filter(ofOpening).length).toBeGreaterThan(0)
      // the references of the other frames are as they were, and the opening's is the one this stamp made, whole
      for (const name of Object.keys(afterPart)) if (!ofOpening(name)) expect(afterPart[name], name).toBe(refsBefore[name])
      const again = readJson(path.join(refs, `opening-${String(opening[0].frame).padStart(6, '0')}.json`))
      expect(again.engineHash).toBe(E)
      for (const f of [again.half, ...again.cuts]) expect(L.sha256File(path.join(refs, f.file)), f.file).toBe(f.sha256)
      expect([fs.existsSync(left), fs.existsSync(part.aside)]).toEqual([false, false])
      // then a whole one: the pack, the references the plan names and no other, and the stamp
      const whole = await run(['--released', 'false'])
      expect(whole.r.pass, whole.r.why).toBe(true)
      expect(Pack.packIdentity(whole.into)).toEqual(HERE)
      const made = readJson(whole.stampFile)
      expect(made).toMatchObject({ releasedForFinalRender: false, engineHash: E, stillToDraw: [], opening: { files: HERE, frames: OPENING_PIN.frames } })
      expect(made.references.length).toBe(opening.length)
      expect(fs.readdirSync(refs).sort()).toEqual(made.references.flatMap((r: { what: string; frame: number; half: { file: string }; cuts: { file: string }[] }) => [`${r.what}-${String(r.frame).padStart(6, '0')}.json`, r.half.file, ...r.cuts.map((c) => c.file)]).sort())
      for (const r of made.references) for (const f of [r.half, ...r.cuts]) expect(L.sha256File(path.join(refs, f.file)), f.file).toBe(f.sha256)
      expect(fs.existsSync(whole.aside)).toBe(false)
      // nothing of this clone's own stamp, pack and references was touched: the same by sha256 and time of writing
      expect(own()).toEqual(before)
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 240_000)

  // S4
  it.skipIf(process.platform === 'win32')("S4, the proof's scripts: a commit in capital letters is taken in small letters, and a folder with a dollar sign in its name is one word of its line", () => {
    const t = tmp()
    try {
      const help = path.join(t, 'help')
      const bin = path.join(t, 'bin')
      fs.mkdirSync(help)
      fs.mkdirSync(bin)
      for (const n of ['shaders.sh', 'proof.sh']) fs.copyFileSync(rel('.github', 'handoff-proof', n), path.join(help, n))
      // git, node and npm of this test write down how they were called and do nothing else
      for (const n of ['git', 'node', 'npm']) {
        fs.writeFileSync(path.join(bin, n), `#!/bin/sh\nprintf '%s' "${n}" >> "$FAKE_LOG"\nfor a in "$@"; do printf ' [%s]' "$a" >> "$FAKE_LOG"; done\nprintf '\\n' >> "$FAKE_LOG"\nif [ "${n}" = git ] && [ "$1" = clone ]; then for last in "$@"; do :; done; mkdir -p "$last"; fi\nexit 0\n`)
        fs.chmodSync(path.join(bin, n), 0o755)
      }
      const sha = 'ab12'.repeat(10)
      const go = (name: string, other: string, outName = 'out') => {
        const o = path.join(t, name)
        const out = path.join(o, outName)
        fs.mkdirSync(out, { recursive: true })
        fs.writeFileSync(path.join(help, 'other-head.txt'), `# the head\n${other}\n`)
        const log = path.join(o, 'calls.txt')
        const r = spawnSync('bash', [path.join(help, 'shaders.sh')], { encoding: 'utf8', cwd: o, env: { PATH: `${bin}:${process.env.PATH}`, HOME: o, RUNNER_TEMP: o, PROOF_OUT: out, PROOF_ROOT: path.join(o, 'root'), PROOF_BRANCH: 'agent/ok', GITHUB_SHA: sha, FAKE_LOG: log } })
        const read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')
        return { code: r.status, notes: read(path.join(out, 'notes.txt')), calls: read(log), out, ran: fs.existsSync(path.join(o, 'ran')) }
      }
      // the same commit in capital letters: Git would find it, so it is taken, and named in small letters
      const a = go('a', `agent/ok ${sha.toUpperCase()}`)
      expect(a.code).toBe(0)
      expect(a.notes).not.toContain('PROBLEM')
      expect(a.notes).toContain(`the head whose shaders are listed: branch agent/ok, commit ${sha}`)
      expect(a.calls).toContain(`git [checkout] [--quiet] [--detach] [${sha}]\n`)
      // what is not a commit is still refused, in words that are true of it
      const b = go('b', `agent/ok ${'XY12'.repeat(10)}`)
      expect(b.notes).toBe('PROBLEM: the commit whose shaders were to be listed is not 40 hex characters. Nothing was cloned and no line was run.\n')
      expect(b.calls).toBe('')
      // a folder whose own name holds a dollar sign, a quote and a command: it reaches node as one word, unread
      const c = go('c', `agent/ok ${sha}`, 'out $(touch ran) "$HOME" it\'s')
      expect(c.code).toBe(0)
      expect(c.notes).not.toContain('PROBLEM')
      expect(c.calls).toContain(`node [${path.join(help, 'shader-warnings.mjs')}] [.] [${path.join(c.out, 'shader-list')}] [${help}/../../tools/lib]\n`)
      expect(c.ran).toBe(false)
      expect(fs.readdirSync(path.join(t, 'c'))).not.toContain('ran')
      // the line is written with the names of the folders, never with their values
      const sh = fs.readFileSync(rel('.github', 'handoff-proof', 'shaders.sh'), 'utf8')
      expect(sh).toContain(`line shader-list 0 'node "$HELP/shader-warnings.mjs" . "$PROOF_OUT/shader-list" "$HELP/../../tools/lib"' 'programs linked by the page'`)
      for (const l of sh.split('\n').filter((x) => /^\s*line /.test(x))) expect(l, l).not.toMatch(/\\"\$/)
      // the nine pins of the workflow stay as they are
      const uses = fs.readFileSync(rel('.github', 'workflows', 'handoff-proof.yml'), 'utf8').split('\n').filter((l) => /^\s*(- )?uses:/.test(l))
      expect(uses).toHaveLength(9)
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 60_000)

  // S5
  it('S5, the file: says once what a new pack makes the render draw again, names the refusal for a missing pack, and no command changed', () => {
    const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const text = md.replace(/\s+/g, ' ')
    const once = (words: string) => expect(text.split(words).length - 1, words).toBe(1)
    // what a new pack makes the render draw again, once, where the file says what a render started again does
    once('Where the opening pack of this clone is not the one the opening was made from, this is said of every chunk of the opening (`it was made from another opening pack ...`): the render makes the opening again from the pack of this clone, which is read from the pack and not drawn by the card, and encodes film A again. Every finished chunk of film B and of the loop is kept, and film B and the loop are not encoded again.')
    once('nothing finished is done again, but for the chunks 2.2 names: those of another build, and those of the opening where the opening pack of this clone is not the one they were made from.')
    // the refusal for a missing pack is named in the row of the pack's refusals, in the tool's words
    once('`there is no opening pack in render/opening-pack ...`')
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-pack.mjs'), 'utf8')).toContain('there is no opening pack in ${where} (its two files are ')
    // the new line that can meet Brandon's agent after a pull is named once, where the file lists what the status says
    // (order 414 e: the sentence says what the tool measures, and names a pull as one example and not as the usual case)
    once('names `the opening pack` of a word and says that `the stamp of this clone names` another one. The film here was tested or rendered with another opening pack than the stamp names now. That is what the tool measured: the two differ. It does not measure why, and names no cause. A pull that brought another pack is one example of how that can come about, and not the only way. That is no failure.')
    once('The check, the delivery, the clean and the upload say `another opening pack` in a `FAIL:` for the same reason, and their sentence names the status line: run it and follow it.')
    // and they are the tool's words
    const lib = fs.readFileSync(rel('tools', 'lib', 'handoff.mjs'), 'utf8')
    expect(lib).toContain('the opening pack ${packShort(last(w)?.pack ?? null)}, and the stamp of this clone names ${packShort(pack)}')
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-approve.mjs'), 'utf8')).toContain('it was made from another opening pack (${packShort(record.pack)}) than the one this render reads (${packShort(pack)})')
    for (const said of ['another opening pack (${P.packShort(checked.pack)})', 'another opening pack (${P.packShort(delivered.pack)})']) expect(work).toContain(said)
    // no command of the file changed and none was added
    expect(guideCommands(md).size).toBe(27)
  })

  it("b, the tool's own small run: its small pack counts for a chunk of the opening only while it was made from the pack the stamp names, and it is made before the chunks on disk are asked", () => {
    const t = tmp()
    try {
      const mode = { small: true, format: { width: 960, height: 540 } }
      const dir = path.join(t, 'small-pack')
      fs.mkdirSync(dir)
      for (const n of Pack.PACK_NAMES) fs.writeFileSync(path.join(dir, n), `small ${n}`)
      const made = { from: HERE, engineHash: E, width: 960, height: 540 }
      fs.writeFileSync(path.join(dir, Pack.SMALL_RECORD), JSON.stringify(Pack.smallPackRecord(dir, made)))
      const withPack = (files: unknown) => ({ opening: { files } })
      // the small pack was made from the pack the stamp names: a chunk made from the small pack counts
      expect(Work.renderPack(mode, withPack(HERE), dir, E)).toEqual(Pack.packIdentity(dir))
      // a pull brought another pack: the small pack on disk is of the earlier one, so no chunk of the opening counts
      // before the small pack is made again, and the count of finished frames does not hold the opening
      expect(Work.renderPack(mode, withPack(OTHER), dir, E)).toBeNull()
      // another build, another size, no small pack at all: the same
      expect(Work.renderPack(mode, withPack(HERE), dir, 'f'.repeat(16))).toBeNull()
      expect(Work.renderPack({ small: true, format: { width: 1920, height: 1080 } }, withPack(HERE), dir, E)).toBeNull()
      expect(Work.renderPack(mode, withPack(HERE), path.join(t, 'none'), E)).toBeNull()
      // the render of the film holds a chunk to the pack the stamp names, and to nothing in a folder of work
      expect(Work.renderPack({ small: false, format: { width: 3840, height: 2160 } }, withPack(OTHER), dir, E)).toEqual(OTHER)
      expect(Work.renderPack({ small: false, format: { width: 3840, height: 2160 } }, {}, dir, E)).toBeNull()
      // the small pack is made after the last refusal and before the first chunk on disk is asked for good
      const render = work.slice(work.indexOf('export async function fullRender('))
      const at = (text: string) => { const i = render.indexOf(text); expect(i, text).toBeGreaterThan(-1); return i }
      expect(at('if (notApproved.length) {')).toBeLessThan(at('packDir = await smallPack(ctx, mode,'))
      expect(at('packDir = await smallPack(ctx, mode,')).toBeLessThan(at('on disk is not taken: ${v.why}'))
      expect(at('on disk is not taken: ${v.why}')).toBeLessThan(at('carrying on: this is start'))
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })
})

describe('order 392: a line that is refused leaves every record, report and file of a line that passed as it was, byte for byte', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'order-392-'))
  const E = engineHash()
  // the pack the stamp of this clone names, and another one
  const HERE = readJson(rel('render', 'STAMP.json')).opening.files as Record<string, string>
  const OTHER = { ...HERE, 'manifest.json': SHA('e') }
  // what the status says of a render that was stopped and carries on, in the words of order 414 a
  const sameWords = '"render" was stopped before it ended (sleep, a restart, a closed window). Nothing finished is lost, and by the records its line is the next one. That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing. If it stops a second time at the same place, stop and report'
  /** Every file under `dir`, by its sha256 and its time of writing. */
  const factsOf = (dir: string) => {
    const out: Record<string, string> = {}
    const walk = (d: string) => {
      for (const n of fs.existsSync(d) ? fs.readdirSync(d).sort() : []) {
        const f = path.join(d, n)
        if (fs.statSync(f).isDirectory()) walk(f)
        else out[path.relative(dir, f).split(path.sep).join('/')] = `${L.sha256File(f)} ${fs.statSync(f).mtimeMs}`
      }
    }
    walk(dir)
    return out
  }
  /** What a word is handed by the command line, with the folder of the records a test's own. */
  const ctxOf = (cmd: string, H: string, T: Record<string, unknown> = { small: true }) => ({ cmd, T, H, lines: [] as string[], tables: [], say: () => {}, note: () => {}, heartbeat: null, heartbeatLine: null, args: [] as string[] })
  const write = (f: string, text: string) => {
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, text)
    return f
  }
  const fileOf = (kind: string, f: string) => ({ kind, file: f, bytes: fs.statSync(f).size, sha256: L.sha256File(f) })

  // SHOULD 2, the reader's fixture: a delivery that passed, then another pack, then the deliver line. The road is the
  // one of the command line: carryOut of tools/handoff.mjs, which runs the word and writes its report and records
  it('SHOULD 2: a deliver that is refused does not write over deliver.json of the delivery that passed, and the refusal for the Desktop folder says whose files those are', async () => {
    const t = tmp()
    const desktop = path.join(t, 'Desktop')
    const spy = vi.spyOn(Machine, 'readMachine').mockReturnValue({ desktop } as ReturnType<typeof Machine.readMachine>)
    try {
      const Tool = await import('../tools/handoff.mjs')
      const H = path.join(t, 'handoff')
      const { width, height } = Work.modeOf({ T: { small: true } }, Work.loadCfg()).format
      const folder = path.join(desktop, L.deliveryFolder(true))
      // the delivery that passed, of films made with the earlier pack: four files and the report on the Desktop
      const there = L.KINDS.map((kind: string) => fileOf(kind, write(path.join(folder, L.deliveryName(kind, width, height)), `the ${kind} of the earlier delivery`)))
      const report = write(path.join(folder, `${L.TITLE} - Render Report.txt`), 'the report of the earlier delivery')
      const time = '2026-11-29T05:00:00.000Z'
      const passed = { pass: true, why: `the four files and the report are in ${folder}`, folder, files: there, report, reportSha256: L.sha256File(report), small: true, pack: OTHER, time, sources: null, rows: there.map((f: { file: string }) => ({ check: path.basename(f.file), found: 'the checked file', wanted: 'the checked file, byte for byte', pass: true })), command: 'deliver' }
      write(path.join(H, 'deliver.json'), JSON.stringify(passed, null, 2) + '\n')
      write(path.join(H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      write(path.join(H, 'ended.json'), JSON.stringify({ deliver: { state: 'PASS', why: passed.why, time, engineHash: E, pack: OTHER } }))
      const bytes = fs.statSync(path.join(H, 'deliver.json')).size
      const kept = () => Object.fromEntries(Object.entries(factsOf(H)).filter(([n]) => ['deliver.json', 'report-deliver.txt', 'ended.json'].includes(n)))
      const before = kept()
      const onDesktop = factsOf(desktop)
      // 1. the pack changed, the check ran and did not pass, and the deliver line is run
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: HERE, why: '2 of the checks fail' }))
      const first = await Tool.carryOut('deliver', ctxOf('deliver', H))
      expect(first.state).toBe('FAIL')
      expect(kept()).toEqual(before)
      expect(fs.statSync(path.join(H, 'deliver.json')).size).toBe(bytes)
      expect(factsOf(desktop)).toEqual(onDesktop)
      expect(first.report).toBe(path.join(H, 'report-deliver-refused.txt'))
      expect(readJson(path.join(H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      // 2. the film was made again with the pack of this clone and checked: film A is another file now
      const made = L.KINDS.map((kind: string) => fileOf(kind, write(path.join(t, 'made', `${kind}.bin`), kind === 'film-a' ? 'film A, made again with the pack of this clone' : `the ${kind} of the earlier delivery`)))
      write(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, pack: HERE, files: Object.fromEntries(made.map((f: { kind: string }) => [f.kind, f])) }))
      const second = await Tool.carryOut('deliver', ctxOf('deliver', H))
      expect(second.state).toBe('FAIL')
      expect(second.why).toBe(
        `left the Desktop folder alone at ${folder}. It contains other or changed files: ${L.deliveryName('film-a', width, height)}. These are the files of your delivery of ${time}, made with the opening pack ${Pack.packShort(OTHER)}, and the opening pack of this clone is ${Pack.packShort(HERE)} now; the film With Prompt among them is out of date. Move or rename this folder yourself and tell me, then I run the same line again.`,
      )
      // the tool has measured no pull, and says none
      expect(second.why).not.toMatch(/pull/i)
      expect(kept()).toEqual(before)
      expect(factsOf(desktop)).toEqual(onDesktop)
      // 3. the same folder with a record of a delivery of this very pack: the files are named, and no other pack is
      write(path.join(H, 'deliver.json'), JSON.stringify({ ...passed, pack: HERE }, null, 2) + '\n')
      const third = await Tool.carryOut('deliver', ctxOf('deliver', H))
      expect(third.why).toBe(`left the Desktop folder alone at ${folder}. It contains other or changed files: ${L.deliveryName('film-a', width, height)}`)
      expect(factsOf(desktop)).toEqual(onDesktop)
      // a delivery that passes says its time in its record, so that a later refusal can name it
      expect(fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')).toMatch(/return \{ pass, why: `the four files and the report are in \$\{folder\}[^\n]*, time: new Date\(\)\.toISOString\(\)/)
    } finally {
      spy.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  // SHOULD 5, a. The reader's moment iii: a render that was stopped, then another pack. The function is the one the
  // status line runs (statusNow of tools/handoff.mjs), on records of a folder of this test
  it('SHOULD 5, a: the status asks the build and the pack before it tells a stopped render that it carries on', async () => {
    const at = (state: string, minute: number, pack: unknown = HERE, more = {}) => ({ state, why: 'the words of that word', time: new Date(Date.UTC(2026, 10, 29, 6, minute)).toISOString(), engineHash: E, pack, ...more })
    const base = { packages: true, engineHere: E, engineBuilt: E, renderBegun: true, pack: HERE }
    const job = { cmd: 'render', state: 'stopped', alive: false, stops: 1, final: false }
    // nothing changed: the render line is the next one, in the words of order 414 a
    const same = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3) }
    expect(L.statusPlan({ ...base, ended: same, job })).toEqual({ stage: 'render', next: 'node tools/handoff.mjs render', why: sameWords })
    // another pack since the test: the test, and no word that the render carries on
    const pulled = { ...same, test: at('PASS', 3, OTHER) }
    const plan = L.statusPlan({ ...base, ended: pulled, job })
    expect(plan).toMatchObject({ stage: 'test', next: 'node tools/handoff.mjs test' })
    expect(plan.why).toBe(`"render" was stopped before it ended, and its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more. "test" last ended with the opening pack ${Pack.packShort(OTHER)}, and the stamp of this clone names ${Pack.packShort(HERE)}. The opening of the film comes from another pack now, so the short test is run again with it. Nothing drawn is lost`)
    expect(plan.why).not.toContain('it carries on and nothing finished is lost')
    // another build: the setup, with the same first words
    const built = L.statusPlan({ ...base, engineBuilt: 'f'.repeat(16), ended: same, job })
    expect(built).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    expect(built.why).toContain('"render" was stopped before it ended, and its line is not the next one: it would be refused')
    // the pack on disk is not the one the stamp names: no line, and the words of the render's own refusal
    const wrong = 'the opening pack in render/opening-pack is not the pack the stamp names: manifest.json has the sha256 aaaaaaaaaaaa and the stamp names bbbbbbbbbbbb'
    const off = L.statusPlan({ ...base, ended: same, job, packWhy: wrong })
    expect(off).toMatchObject({ stage: 'render', next: '' })
    expect(off.why).toBe(`"render" was stopped before it ended, and its line would be refused now and would draw nothing: ${wrong}. ${Work.PACK_NEXT.replace(/\.$/, '')}`)
    // a render that was begun and not stopped by a line, and a test that is to be run: the same question
    expect(L.statusPlan({ ...base, ended: same, packWhy: wrong })).toMatchObject({ stage: 'render', next: '' })
    expect(L.statusPlan({ ...base, ended: { setup: same.setup, doctor: same.doctor }, packWhy: wrong })).toMatchObject({ stage: 'test', next: '' })
    // the road of the status line itself, on the records of a folder of this test
    const t = tmp()
    try {
      const Tool = await import('../tools/handoff.mjs')
      const H = path.join(t, 'handoff')
      write(path.join(H, 'job.json'), JSON.stringify({ id: 'render-1', cmd: 'render', state: 'stopped', pid: null, stops: 1 }))
      write(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
      write(path.join(H, 'ended.json'), JSON.stringify(pulled))
      // (order 414 a: a test that passed and Brandon's yes for it are on record, so that the render line can be named)
      write(path.join(H, 'test.json'), JSON.stringify({ pass: true, time: same.test.time }))
      yes410(H, same.test.time)
      const builtFor = fs.existsSync(rel('dist', 'build.json')) ? readJson(rel('dist', 'build.json')).engineHash : ''
      const said = await Tool.statusNow(H)
      // where this clone has no build for its engine, the build is what the status names first
      expect(said.plan).toMatchObject(builtFor === E ? { stage: 'test', next: 'node tools/handoff.mjs test' } : { stage: 'setup', next: 'node tools/handoff.mjs setup' })
      expect(said.plan.why).toContain('"render" was stopped before it ended, and its line is not the next one: it would be refused')
      expect(said.text).toContain(`NEXT LINE: ${said.plan.next}`)
      expect(said.text).not.toContain('it carries on and nothing finished is lost')
      // the same records with the pack of this clone: the render carries on
      write(path.join(H, 'ended.json'), JSON.stringify(same))
      // (order 410, MUST 9: before the status names the render line it asks the render's own guard. This clone is
      // not released, so the line would be refused, and the status says so and names no render line)
      const refusedHere = await Tool.statusNow(H)
      if (builtFor === E) {
        expect(refusedHere.plan).toMatchObject({ stage: 'render', next: '' })
        expect(refusedHere.plan.why).toContain('"render" was stopped before it ended, and its line would be refused now and would draw nothing: ')
      }
      // (order 414 g: the case where the guard refuses nothing has no stand-in for the guard any more. It is the
      // test below this one, by the command line, in the clone of a test with a stamp for the engine at hand)
      // the status writes nothing but its own report
      expect(fs.readdirSync(H).sort()).toEqual(['approval-render.json', 'ended.json', 'job.json', 'render-state.json', 'report-status.txt', 'report-test.txt', 'test.json'])
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
    // the new sentence can meet Brandon's agent: the file names it once, where it lists what the status says, in the tool's words
    const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const named = '`"render" was stopped before it ended, and its line is not the next one`'
    expect(md.replace(/\s+/g, ' ').split(named).length - 1).toBe(1)
    expect(md.replace(/\s+/g, ' ')).toContain(`Where a render was stopped before that, the sentence begins ${named}: that is the status after a stop, and "Stop and recovery, one rule" says what is done with its \`NEXT LINE:\`.`)
    expect(plan.why.startsWith(named.slice(1, -1))).toBe(true)
    expect(guideCommands(md).size).toBe(27)
  })

  // SHOULD 5, a, as order 414 g rules it: the case where the status names the render line goes through the guard of
  // the render itself, with no stand-in for it, by the command line. The clone of the test gets a stamp for the
  // engine at hand (the tracked stamp with the engine at hand written into it, as passedTest410 does it: no test runs
  // the release stamp, which needs a build of the film and draws the references), a short test that passed on what
  // this machine says now, and Brandon's yes for it. The status then opens Chrome on an empty page, asks the guard
  // and names the render line. It needs no build of the film: the record of a build is enough for the status.
  // Where no Chrome answers on this machine, or its card is refused, the test says so and is skipped. The hosted
  // proof runs this test by its name on Windows and on macOS, and takes a test that was skipped as one that did
  // not run (.github/handoff-proof/own-test.mjs)
  it('SHOULD 5, a, 414 g, command line: after a stop of a render the status asks the guard itself, on a stamp of the clone of a test for the engine at hand, and names the render line in the words of order 414 a; with a test that passed on another driver it names no line, and with the test as it was the render line again', async (ctx) => {
    const same = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
    const { root, H } = scratch410({ ended: same })
    try {
      const { seen, identity } = await passedTest410(root, H)
      if (seen.notAsked || !seen.pass) {
        console.log(`SKIPPED, not run on this machine: ${seen.notAsked || seen.why}`)
        ctx.skip()
      }
      // the stamp of this clone of a test names the engine at hand, and the stamp of the repo was not written
      expect(readJson(path.join(root, 'render', 'STAMP.json')).engineHash).toBe(E410)
      write410(path.join(H, 'job.json'), JSON.stringify({ id: 'render-1', cmd: 'render', state: 'stopped', pid: null, stops: 1 }))
      write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
      const before = fs.readdirSync(H).sort()
      const said = line410(root, 'status', [], SMALL410)
      expect(said.code).toBe(0)
      expect(said.out).toContain(`WHERE THE WORK STANDS: render. ${sameWords}`)
      expect(said.out).toContain('NEXT LINE: node tools/handoff.mjs render')
      expect(said.out).not.toContain('would be refused')
      // the status wrote its report and nothing else
      expect(fs.readdirSync(H).sort()).toEqual([...before, 'report-status.txt'].sort())
      // the answer came from the guard: the same records with a test that passed on another driver, and the guard
      // refuses in its own words and the status names no line; with the test as it was, the render line again
      const test = readJson(path.join(H, 'test.json'))
      fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ ...test, identity: { ...identity, driver: 'another driver' } }))
      const refused = line410(root, 'status', [], SMALL410)
      expect(refused.code).toBe(0)
      expect(refused.out).toContain(`"render" was stopped before it ended, and its line would be refused now and would draw nothing: the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the card's driver is now ${identity.driver}, and the test passed on another driver`)
      expect(refused.out).toContain('NEXT LINE: none')
      expect(refused.out).not.toContain('NEXT LINE: node tools/handoff.mjs render')
      fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify(test))
      const again = line410(root, 'status', [], SMALL410)
      expect(again.code).toBe(0)
      expect(again.out).toContain(`WHERE THE WORK STANDS: render. ${sameWords}`)
      expect(again.out).toContain('NEXT LINE: node tools/handoff.mjs render')
    } finally {
      sweep410(root)
    }
  }, 300000)

  // SHOULD 5, b. The reader's fixture: a film A whose opening chunk names no pack, and no pull
  it('SHOULD 5, b: the words for a film of another pack say only what was measured, and promise of the status only what it says', () => {
    // the sentence the check, the delivery, the clean and the upload end with: no pull, no promise of a test or a render
    expect(Work.OTHER_PACK).toBe('Nothing of the render was deleted. Run the status line (node tools/handoff.mjs status): it reads the records and the opening pack of this clone, and says where the work stands and which line comes next, if any.')
    expect(Work.OTHER_PACK).not.toMatch(/pull/i)
    expect(Work.OTHER_PACK).not.toMatch(/short test|makes the opening again/)
    const chunk = (what: string, first: number, last: number, pack?: unknown) => ({ what, first, last, sha256: SHA('c'), ...(pack ? { pack } : {}) })
    const filmB = [chunk('film-b', 0, 9), chunk('film-b', 10, 19)]
    // a film of the direct road, or of the tool before order 373: its record names no pack
    const none = Work.packOfFilmA({ chunks: [chunk('opening', 0, 5), ...filmB] }, HERE, HERE)
    expect(none.ok).toBe(false)
    expect(none.found).toBe(`its chunk of the opening 0 to 5 is of a pack its record does not name, and this render reads ${Pack.packShort(HERE)}`)
    expect(none.said).toBe(`the record of film A does not name the opening pack its opening was made from, so the film is not held to be of the pack the stamp of this clone names (${Pack.packShort(HERE)})`)
    expect(`${none.found} ${none.said}`).not.toMatch(/pull|another opening pack/i)
    // a film whose opening names another pack: that is said, with both packs
    const other = Work.packOfFilmA({ pack: OTHER, chunks: [chunk('opening', 0, 5, OTHER), ...filmB] }, HERE, HERE)
    expect(other.ok).toBe(false)
    expect(other.found).toBe(`its chunk of the opening 0 to 5 is of another pack (${Pack.packShort(OTHER)}), and this render reads ${Pack.packShort(HERE)}. The film was made with another opening pack than the one the stamp of this clone names`)
    expect(other.said).toBe(`film A was made with another opening pack (${Pack.packShort(OTHER)}) than the one the stamp of this clone names (${Pack.packShort(HERE)})`)
    // a film of this pack, and a film with no opening
    expect(Work.packOfFilmA({ pack: HERE, chunks: [chunk('opening', 0, 5, HERE), ...filmB] }, HERE, HERE)).toEqual({ ok: true, found: '', said: '' })
    expect(Work.packOfFilmA({ chunks: filmB }, HERE, HERE)).toEqual({ ok: false, found: 'film A holds no chunk of the opening', said: '' })
    // the check says these words and no other, and writes what it measured into its record
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const check = work.slice(work.indexOf('export async function check('), work.indexOf('export async function deliver('))
    expect(check).toContain("const made = packOfFilmA(records['film-a'], packWant, named, ")
    expect(check).toContain('out.otherPack = made.said')
    expect(check).toContain("${made.said ? `. ${made.said[0].toUpperCase()}${made.said.slice(1)}. ${OTHER_PACK}` : ''}")
    expect(work).not.toMatch(/A pull brought/)
  })

  // SHOULD 4. The reader's road: the film was made with one pack, the stamp names another, the check ran and did not
  // pass. Then the deliver line, the clean line and the upload line, each through the word the command line runs
  // (carryOut of tools/handoff.mjs). The upload line refuses at its gate, before anything is read or sent
  it('SHOULD 4: where deliver, clean and the upload refuse because the finished work is of another opening pack, each says so and names the status line', async () => {
    const t = tmp()
    const desktop = path.join(t, 'Desktop')
    const spy = vi.spyOn(Machine, 'readMachine').mockReturnValue({ desktop } as ReturnType<typeof Machine.readMachine>)
    try {
      const Tool = await import('../tools/handoff.mjs')
      const H = path.join(t, 'handoff')
      const STATUS = 'node tools/handoff.mjs status'
      const line = async (cmd: string, args: string[] = []) => Tool.carryOut(cmd, { ...ctxOf(cmd, H), args })
      const chunk = (pack?: unknown) => ({ what: 'opening', first: 0, last: 5, sha256: SHA('c'), ...(pack ? { pack } : {}) })
      const film = write(path.join(t, 'film.mp4'), 'the film')
      const files = Object.fromEntries(L.KINDS.map((kind: string) => [kind, { file: film, bytes: 8, sha256: L.sha256File(film) }]))
      const twoPacks = `another opening pack (${Pack.packShort(OTHER)}), and the stamp of this clone names ${Pack.packShort(HERE)}`
      // 1. the check did not pass, and what it measured of the pack of film A is in its record (SHOULD 5, b)
      const said = Work.packOfFilmA({ pack: OTHER, chunks: [chunk(OTHER)] }, HERE, HERE).said
      expect(said).toContain('another opening pack')
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: HERE, otherPack: said, why: '1 of the checks fail' }))
      const d = await line('deliver')
      expect(d.state).toBe('FAIL')
      expect(d.why).toBe(`nothing is delivered: the check did not pass, because ${said}. ${Work.OTHER_PACK}`)
      expect(d.why).not.toContain('Run: node tools/handoff.mjs check')
      const c = await line('clean')
      expect(c.state).toBe('FAIL')
      expect(c.why).toBe(`nothing is deleted, and the work files stay: no delivery has passed, and the check did not pass, because ${said}. ${Work.OTHER_PACK}`)
      expect(c.why).not.toContain('Run: node tools/handoff.mjs deliver')
      const u = await line('upload')
      expect(u.state).toBe('FAIL')
      expect(u.why).toBe(`nothing is sent and no yes for the upload is taken: the four files are not delivered to the Desktop, and the check did not pass, because ${said}. ${Work.OTHER_PACK}`)
      expect(u.why).not.toContain('Run this line first: node tools/handoff.mjs deliver')
      // the yes for the upload is refused in the same words, and no yes is recorded
      const y = await line('approve', ['upload', 'yes'])
      expect(y.state).toBe('FAIL')
      expect(y.why).toBe(u.why)
      expect(fs.existsSync(path.join(H, A.APPROVAL_FILES.upload))).toBe(false)
      for (const r of [d, c, u, y]) {
        expect(r.why).toContain('another opening pack')
        expect(r.why).toContain(STATUS)
        expect(r.why).not.toMatch(/pull/i)
      }
      // each is a refusal: its report and its record are files of their own, and nothing reached the Desktop
      expect(fs.readdirSync(H).sort()).toEqual(['check.json', 'refused.json', 'report-approve-refused.txt', 'report-clean-refused.txt', 'report-deliver-refused.txt', 'report-upload-refused.txt'])
      expect(fs.existsSync(desktop)).toBe(false)
      // 2. a film whose record names no pack: that is said, with the status line, and no other pack is named
      const none = Work.packOfFilmA({ chunks: [chunk()] }, HERE, HERE).said
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: HERE, otherPack: none, why: '1 of the checks fail' }))
      for (const cmd of ['deliver', 'clean', 'upload']) {
        const r = await line(cmd)
        expect(r.why, cmd).toContain(`the check did not pass, because ${none}. ${Work.OTHER_PACK}`)
        expect(r.why, cmd).not.toContain('another opening pack')
      }
      // 3. a check that passed with the earlier pack and no delivery: the clean and the upload say whose check that is
      write(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, files, pack: OTHER }))
      expect((await line('deliver')).why).toBe(`nothing is delivered: the check passed with ${twoPacks}. ${Work.OTHER_PACK}`)
      expect((await line('clean')).why).toBe(`nothing is deleted, and the work files stay: no delivery has passed, and the check passed with ${twoPacks}. ${Work.OTHER_PACK}`)
      expect((await line('upload')).why).toBe(`nothing is sent and no yes for the upload is taken: the four files are not delivered to the Desktop, and the check passed with ${twoPacks}. ${Work.OTHER_PACK}`)
      // 4. the reader's road after SHOULD 2: the delivery that passed with the earlier pack is still on record
      const delivered = { pass: true, small: true, pack: OTHER, files: L.KINDS.map((kind: string) => ({ kind, file: film, bytes: 8, sha256: L.sha256File(film) })) }
      write(path.join(H, 'deliver.json'), JSON.stringify(delivered))
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: HERE, otherPack: said, why: '1 of the checks fail' }))
      const kept = L.sha256File(path.join(H, 'deliver.json'))
      expect((await line('clean')).why).toBe(`the last delivery was of films made with ${twoPacks}, so the work files stay. ${Work.OTHER_PACK}`)
      expect((await line('upload')).why).toBe(`nothing is sent and no yes for the upload is taken: the last delivery was of films made with ${twoPacks}. ${Work.OTHER_PACK}`)
      expect(L.sha256File(path.join(H, 'deliver.json'))).toBe(kept)
      expect(fs.readFileSync(film, 'utf8')).toBe('the film')
      // 5. where the pack is not the reason, the words are the ones they were, and they name the line that is to run
      fs.rmSync(path.join(H, 'deliver.json'))
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: HERE, why: '2 of the checks fail' }))
      expect((await line('deliver')).why).toBe('the check has not passed here, so nothing is delivered. Run: node tools/handoff.mjs check')
      expect((await line('clean')).why).toBe('nothing is deleted before the delivery has passed. Run: node tools/handoff.mjs deliver')
      expect((await line('upload')).why).toContain('the four files are not delivered to the Desktop yet, so nothing is sent and no yes for the upload is taken. Run this line first: node tools/handoff.mjs deliver')
      // a check that did not pass for the pack while the stamp named another pack than it names now says nothing of now
      write(path.join(H, 'check.json'), JSON.stringify({ pass: false, small: true, pack: OTHER, otherPack: said, why: '1 of the checks fail' }))
      expect((await line('deliver')).why).toBe('the check has not passed here, so nothing is delivered. Run: node tools/handoff.mjs check')
      // 6. the tool's own small run, the road the reader can walk on the command line: film A is made through a small
      // pack, and after a change of pack that small pack is not of the pack the stamp names, so the check holds the film
      // to no pack. What it measured is said all the same: the film names the small pack, and the small pack's record
      // names the pack it was made from. So the check's record holds it, and the three words say it as in a real run
      const smallFiles = { 'opening.bin': SHA('1'), 'manifest.json': SHA('2') }
      const small = { from: OTHER, engineHash: E, width: 960, height: 540, files: smallFiles }
      const throughSmall = Work.packOfFilmA({ pack: smallFiles, chunks: [chunk(smallFiles)] }, null, HERE, small)
      expect(throughSmall).toEqual({ ok: false, found: '', said: `film A was made with another opening pack (${Pack.packShort(OTHER)}) than the one the stamp of this clone names (${Pack.packShort(HERE)})` })
      expect(throughSmall.said).toBe(said)
      // a small pack made from the pack the stamp names, a film of another small pack, and no small pack: as before
      expect(Work.packOfFilmA({ pack: smallFiles, chunks: [chunk(smallFiles)] }, null, HERE, { ...small, from: HERE }).said).toBe('')
      expect(Work.packOfFilmA({ pack: OTHER, chunks: [chunk(OTHER)] }, null, HERE, small).said).toBe('')
      expect(Work.packOfFilmA({ pack: smallFiles, chunks: [chunk(smallFiles)] }, null, HERE).said).toBe('')
      expect(Work.packOfFilmA({ pack: smallFiles, chunks: [chunk(smallFiles)] }, null, HERE, null).said).toBe('')
      // and the check hands the record of its small pack to that question
      const workText = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
      expect(workText).toContain("const made = packOfFilmA(records['film-a'], packWant, named, mode.small ? readOr(path.join(smallDir, P.SMALL_RECORD)) : null)")
      // the function the three ask, by itself
      expect(A.otherPackOfWork({ checked: { pass: false, pack: HERE, otherPack: said }, delivered: null, pack: HERE })).toBe(`the check did not pass, because ${said}`)
      expect(A.otherPackOfWork({ checked: { pass: true, pack: HERE }, delivered: { pass: true, pack: HERE }, pack: HERE })).toBe('')
      expect(A.otherPackOfWork({ checked: { pass: false, pack: HERE, otherPack: said }, delivered: null, pack: null })).toBe('')
      // the file says the same of the four words
      const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8').replace(/\s+/g, ' ')
      expect(guide).toContain('The check, the delivery, the clean and the upload say `another opening pack` in a `FAIL:` for the same reason, and their sentence names the status line: run it and follow it.')
    } finally {
      spy.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  })
})

describe('order 396: work in the background that has stood still for a stated time is ended by the tool itself and said as a stop', () => {
  const WIN = process.platform === 'win32'
  // The road is the command line. A copy of the tools in a folder of its own is the clone of a test; the word of the
  // tool's own tests starts the stand-in tool in the background there, on the road of every started tool, and the
  // line is run as an agent runs it. The time is shortened by the switch of the tests, which no line of the file holds.
  const scratch = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-396-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    return root
  }
  const H = (root: string) => path.join(root, 'out', 'work', 'handoff')
  const jobOf = (root: string) => {
    try {
      return readJson(path.join(H(root), 'job.json'))
    } catch {
      return null
    }
  }
  const startsOf = (root: string): { tool: number; browser: number | null }[] => {
    try {
      return readJson(path.join(H(root), 'still-test', 'starts.json'))
    } catch {
      return []
    }
  }
  /** One call of the line, as an agent makes it: its exit code, its last line, all it printed. */
  const line = (root: string, how: string, still: number, timeout = 90000) => {
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'handoff.mjs'), 'still-test'], { cwd: root, encoding: 'utf8', timeout, env: { ...process.env, HANDOFF_TEST: `fast-watch,still=${still},stand-in=${how}` } })
    return { code: r.status, last: (r.stdout ?? '').trim().split('\n').at(-1) ?? '', out: `${r.stdout}${r.stderr}` }
  }
  /** The line run again while it answers RUNNING, `most` times at most: this is the test's own limit. */
  const toItsEnd = (root: string, how: string, still: number, most = 2) => {
    let r = line(root, how, still)
    for (let n = 1; n < most && r.code === 3; n++) r = line(root, how, still)
    return r
  }
  const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  /** True once no process of this number is left, looked at for five seconds. */
  const gone = (pid: number) => {
    for (let n = 0; n < 50; n++) {
      if (Machine.processStart(pid) === null) return true
      pause(100)
    }
    return false
  }
  /** The frames of the stand-in on disk, each by its sha256 and its time of writing. */
  const framesOf = (root: string) => {
    const dir = path.join(H(root), 'still-test')
    const out: Record<string, string> = {}
    for (const n of fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort()) out[n] = `${L.sha256File(path.join(dir, n))} ${fs.statSync(path.join(dir, n)).mtimeMs}`
    return out
  }
  /** What a test started is ended with it, and its folder is taken away. */
  const sweep = (root: string) => {
    const end = (pid: unknown) => {
      try {
        if (typeof pid === 'number' && pid > 1) process.kill(pid, 'SIGKILL')
      } catch {}
    }
    end(jobOf(root)?.pid)
    for (const s of startsOf(root)) {
      end(s.tool)
      end(s.browser)
    }
    fs.rmSync(root, { recursive: true, force: true })
  }
  const STOOD = (seconds: number, last: string) => new RegExp(`^FAIL: "still-test" was stopped before it ended: it stood still: nothing moved for (${seconds}|${seconds + 1}) s \\(no line of the tool it had started, no new frame, no file of the work that grew\\), so the tool ended it and the browsers it had recorded\\. The last line that tool wrote: "${last}"\\.`)
  const AGAIN = 'Nothing finished is lost. Run the same line again and it carries on: node tools/handoff.mjs still-test'

  it.skipIf(WIN)('1, a started tool that goes silent and never ends is ended by the work itself with the browser it recorded, and the word ends as a stop that is counted once: a hang in a close, and a frame that never answers', () => {
    for (const [how, lastLine, frames] of [['close', 'stand-in: closing the browser', 3], ['frame', 'stand-in: drawing frame 2', 2]] as const) {
      const root = scratch()
      try {
        const r = toItsEnd(root, how, 3)
        // the word ends, and as a stop with the sentence of its own
        expect(r.code, `${how}: ${r.out}`).toBe(1)
        expect(r.last).toMatch(STOOD(3, lastLine))
        expect(r.last.endsWith(AGAIN)).toBe(true)
        // the tool and the browser it recorded are gone, ended by the road that ends what stopped work left behind
        const [start] = startsOf(root)
        expect(start.browser).toBeGreaterThan(1)
        expect(gone(start.tool), `${how}: the tool`).toBe(true)
        expect(gone(start.browser as number), `${how}: the browser`).toBe(true)
        expect(r.out).toContain('MEASURED: ended 1 recorded tool and 1 recorded browser left by the handoff')
        expect(fs.readdirSync(path.join(H(root), 'browser-processes'))).toEqual([])
        expect(fs.existsSync(path.join(H(root), 'children.json'))).toBe(false)
        // the record counts one stop, and holds the sentence the line said
        const job = jobOf(root)
        expect(job).toMatchObject({ cmd: 'still-test', state: 'stopped', stops: 1, final: false, why: r.last.replace(/^FAIL: /, '') })
        expect(job.said).toBeUndefined()
        // the same road as every other stop: how the word ended, and a report that holds the last lines the work wrote
        expect(readJson(path.join(H(root), 'ended.json'))['still-test']).toMatchObject({ state: 'FAIL', died: true, why: job.why })
        const report = fs.readFileSync(path.join(H(root), 'report-still-test.txt'), 'utf8')
        expect(report).toContain('STOOD STILL AND WAS ENDED BY THE TOOL ITSELF')
        expect(report).toContain(`| ${lastLine}`)
        expect(report.trimEnd().split('\n').at(-1)).toBe(r.last)
        expect(r.out).toContain(`THE REPORT   ${path.join(H(root), 'report-still-test.txt')}`)
        // nothing finished is lost
        expect(Object.keys(framesOf(root))).toHaveLength(frames)
      } finally {
        sweep(root)
      }
    }
  }, 240000)

  it.skipIf(WIN)('2, slow healthy work is not ended: a line, a frame and a growing file, each just inside the shortened time, several times in a row', () => {
    const root = scratch()
    try {
      const t0 = Date.now()
      const r = toItsEnd(root, 'slow', 5, 4)
      expect(r.code, r.out).toBe(0)
      expect(r.last).toBe('PASS: the stand-in tool ended well, and its 3 frames are in out/work/handoff/still-test')
      // ten waits of 0.6 of the time, one after the other, and each but the last ended by one move of one kind
      expect(Date.now() - t0).toBeGreaterThan(10 * 0.6 * 5000)
      const log = fs.readFileSync(path.join(H(root), 'job-still-test.log'), 'utf8')
      expect(log.match(/\| stand-in: slow line \d/g)).toHaveLength(3)
      expect(log).toContain('| stand-in: the slow work ended well')
      expect(Object.keys(framesOf(root))).toEqual(['frame-000000.png', 'frame-000001.png', 'frame-000002.png'])
      expect(fs.statSync(path.join(H(root), 'still-test', 'film.part')).size).toBe(3000)
      const job = jobOf(root)
      expect(job).toMatchObject({ state: 'done', verdict: 'PASS' })
      expect(job.stops).toBeUndefined()
      expect(startsOf(root)).toHaveLength(1)
    } finally {
      sweep(root)
    }
  }, 240000)

  it.skipIf(WIN)('3, after such a stop the same line carries on and ends in PASS, and the finished work is the same bytes; a stop that no line was there to hear is said once by the next line, which starts nothing', () => {
    const root = scratch()
    try {
      // the line that started the work is cut off, as a command of an agent can be; the work goes on in the background
      const cut = line(root, 'frame', 3, 1500)
      expect(cut.code).not.toBe(0)
      for (let n = 0; n < 250 && jobOf(root)?.state !== 'stopped'; n++) pause(100)
      // the work ended itself, and the record says that no line has said the stop yet
      expect(jobOf(root)).toMatchObject({ state: 'stopped', stops: 1, final: false, said: false })
      const before = framesOf(root)
      expect(Object.keys(before)).toEqual(['frame-000000.png', 'frame-000001.png'])
      // the next line says the stop, counts nothing and starts nothing
      const said = line(root, 'frame', 3)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(STOOD(3, 'stand-in: drawing frame 2'))
      expect(said.last.endsWith(AGAIN)).toBe(true)
      expect(startsOf(root)).toHaveLength(1)
      expect(jobOf(root)).toMatchObject({ state: 'stopped', stops: 1 })
      expect(jobOf(root).said).toBeUndefined()
      // the same line carries on and ends in PASS, and what was finished is the same bytes, not written again
      const on = toItsEnd(root, 'frame', 3)
      expect(on.code, on.out).toBe(0)
      expect(on.last).toBe('PASS: the stand-in tool ended well, and its 4 frames are in out/work/handoff/still-test')
      expect(startsOf(root)).toHaveLength(2)
      const after = framesOf(root)
      expect(Object.keys(after)).toHaveLength(4)
      for (const f of Object.keys(before)) expect(after[f], f).toBe(before[f])
      expect(jobOf(root)).toMatchObject({ state: 'done', verdict: 'PASS', stops: 1 })
    } finally {
      sweep(root)
    }
  }, 240000)

  it.skipIf(WIN)('4, stopped twice by the watch with no more frames done in between: the word says what the row of the table says and names no line; with more frames done in between it names the line again', () => {
    const never = scratch()
    const more = scratch()
    try {
      const first = toItsEnd(never, 'never', 3)
      expect(first.code, first.out).toBe(1)
      expect(first.last).toMatch(STOOD(3, 'stand-in: drawing frame 1'))
      expect(first.last.endsWith(AGAIN)).toBe(true)
      const second = toItsEnd(never, 'never', 3)
      expect(second.code, second.out).toBe(1)
      expect(second.last).toMatch(STOOD(3, 'stand-in: drawing frame 1'))
      expect(second.last.endsWith('This is stop 2 in a row, and no more frames were done since the stop before. Nothing finished is lost. Do not run the line again: stop and give Brandon the report')).toBe(true)
      expect(second.last).not.toContain('node tools/handoff.mjs')
      expect(jobOf(never)).toMatchObject({ state: 'stopped', stops: 2, final: true, doneBefore: 1 })
      expect(startsOf(never)).toHaveLength(2)
      for (const s of startsOf(never)) expect(gone(s.tool)).toBe(true)
      // the row of the render in the file is the row this is held to (order 410, MUST 10: it names the one case too)
      const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
      expect(guide).toContain('| `render` | `node tools/handoff.mjs render` | a second stop in a row with no more frames done since the stop before. The tool measures that itself at every stop: it counts what lies on disk for this render, the frames of the finished chunks and the whole frames in work that the next start keeps. A frame that was written just before the work was ended is counted too. Where the tool cannot count at a stop, that stop is not the last one | a row of 2.2 says stop |')
      // a word that did more frames between its two stops is not told to stop
      expect(toItsEnd(more, 'more', 3).last.endsWith(AGAIN)).toBe(true)
      const again = toItsEnd(more, 'more', 3)
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(STOOD(3, 'stand-in: drawing frame 2'))
      expect(again.last.endsWith(AGAIN)).toBe(true)
      expect(jobOf(more)).toMatchObject({ state: 'stopped', stops: 2, final: false, doneBefore: 2 })
      // the one rule that makes the sentence says the same of the render itself
      const render = (made: boolean) => A.stopVerdict({ cmd: 'render', stops: 2, how: 'still', seconds: L.stillSeconds(), last: 'finished film-b-000120-000179', line: 'node tools/handoff.mjs render', made })
      expect(render(false)).toEqual({ again: false, why: '"render" was stopped before it ended: it stood still: nothing moved for 45 min (no line of the tool it had started, no new frame, no file of the work that grew), so the tool ended it and the browsers it had recorded. The last line that tool wrote: "finished film-b-000120-000179". This is stop 2 in a row, and no more frames were done since the stop before. Nothing finished is lost. Do not run the line again: stop and give Brandon the report' })
      expect(render(true).again).toBe(true)
      expect(render(true).why.endsWith('Nothing finished is lost. Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render')).toBe(true)
    } finally {
      sweep(never)
      sweep(more)
    }
  }, 240000)

  it('the time is one number in one place, never under 30 minutes and never shorter on any machine; what counts as moving, what is watched and what is left out; the file names the new FAIL once and gains no command', async () => {
    // the one number, and twice the longest silence of healthy work that is known: a frame of 15 minutes
    expect(L.STILL_MINUTES).toBe(45)
    expect(L.STILL_MINUTES).toBeGreaterThanOrEqual(30)
    expect(L.STILL_MINUTES).toBeGreaterThanOrEqual(2 * 15)
    expect(L.stillSeconds()).toBe(45 * 60)
    // longer by the slowest frame the short test measured on this machine, never shorter
    expect(L.stillSeconds({ frameSeconds: 15 * 60 })).toBe(60 * 60)
    expect(L.stillSeconds({ frameSeconds: 30 })).toBe(45 * 60)
    expect(L.stillSeconds({ frameSeconds: 0 })).toBe(45 * 60)
    // the switch of the tool's own tests alone makes it shorter, and no line of the file can give that switch
    expect(L.stillSeconds({ short: 3, frameSeconds: 900 })).toBe(3)
    expect(L.testSwitches('still=3,stand-in=close')).toMatchObject({ still: 3, standIn: 'close' })
    expect(L.testSwitches('')).toMatchObject({ still: 0, standIn: '' })
    expect(() => L.testSwitches('still=0')).toThrow()
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    for (const word of [L.TEST_VARIABLE, L.STILL_TEST_WORD, 'handoff-stand-in', 'still=']) expect(guide, word).not.toContain(word)
    expect(L.argProblem([L.STILL_TEST_WORD])).toBe('')
    expect(L.COMMANDS).not.toContain(L.STILL_TEST_WORD)
    const refused = await Work.stillTest({ T: L.testSwitches('small'), H: os.tmpdir(), say: () => {}, note: () => {} })
    expect(refused).toEqual({ pass: false, refused: true, why: '"still-test" is a word of the tool\'s own tests and does nothing without their switches' })
    // what counts as moving: a line of the started tool, but for the line that says a frame is overdue
    expect(L.movingLine('[1] finished film-b-000120-000179: 60 frames, 4.1 s a frame')).toBe(true)
    expect(L.movingLine('simcache film-b: 12.0 of 60.0 s, 3 checkpoints, 41.2 s of work')).toBe(true)
    expect(L.movingLine('waiting for the render that holds this clone\'s lock: master (pid 12), 3 min so far.')).toBe(true)
    expect(L.movingLine('OVERDUE: frame 12 has been drawing for 20.0 min, 4.0 times the 300.0 s the frames so far give it.')).toBe(false)
    expect(L.movingLine('[2] OVERDUE: frame 12 has been drawing for 20.0 min')).toBe(false)
    // a file that appeared under out/ and a file there that grew count; the handoff's own records and the browsers' folders do not
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-396-print-'))
    try {
      const Hd = path.join(root, 'work', 'handoff')
      const put = (f: string, text: string) => {
        fs.mkdirSync(path.dirname(f), { recursive: true })
        fs.writeFileSync(f, text)
      }
      const print = () => Machine.workPrint(root, L.ownOfHandoff(Hd))
      put(path.join(root, 'work', 'master', 'film-b', 'frame-000000.png'), 'a')
      const p0 = print()
      for (const own of ['heartbeat.json', 'job.json', 'job-render.log', 'job-render.out', 'render-state.json', 'children.json']) put(path.join(Hd, own), String(Date.now()))
      put(path.join(Hd, 'browser-profiles', 'playwright_chromiumdev_profile-x', 'Local State'), 'x')
      put(path.join(Hd, 'browser-processes', '12.json'), '{}')
      expect(print()).toBe(p0)
      put(path.join(root, 'work', 'master', 'film-b', 'frame-000001.png'), 'b')
      const p1 = print()
      expect(p1).not.toBe(p0)
      put(path.join(root, 'master', 'film.mp4.part'), 'xx')
      const p2 = print()
      expect(p2).not.toBe(p1)
      fs.appendFileSync(path.join(root, 'master', 'film.mp4.part'), 'xx')
      const p3 = print()
      expect(p3).not.toBe(p2)
      put(path.join(Hd, 'collect', 'film-b-000000-000059.mp4'), 'c')
      expect(print()).not.toBe(p3)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
    // one look of the watch: under the time nothing, at the time the silence, and a machine that slept is not taken for still work
    const N = 1_800_000_000_000
    expect(L.stillStep({ now: N, looked: N - 20000, moved: N - 2_699_000, every: 20000, limitSeconds: 2700 })).toEqual({ moved: N - 2_699_000, still: 0, slept: false })
    expect(L.stillStep({ now: N, looked: N - 20000, moved: N - 2_700_000, every: 20000, limitSeconds: 2700 })).toEqual({ moved: N - 2_700_000, still: 2_700_000, slept: false })
    expect(L.stillStep({ now: N, looked: N - 3_600_000, moved: N - 3_700_000, every: 20000, limitSeconds: 2700 })).toEqual({ moved: N, still: 0, slept: true })
    // what is watched: every tool that draws for the handoff. Left out: the two words of the film's tool that read a
    // whole film with no line, no frame and no file meanwhile, the encode of a film and the collecting of its chunks
    for (const [tool, args] of [['simcache.mjs', ['film-b', 'loop']], ['master.mjs', ['--calibrate']], ['shutter-frame.mjs', ['--what', 'film-b', '--frames', '120']], ['master.mjs', ['--what', 'opening', '--first', '0']], ['master.mjs', ['--what', 'film-b', '--procs', '2']], ['handoff-stand-in.mjs', ['close']]] as const) expect(Work.watchedTool(tool, [...args]), `${tool} ${args.join(' ')}`).toBe(true)
    expect(Work.watchedTool('master.mjs', ['--encode', 'film-b', '--only', 'x'])).toBe(false)
    expect(Work.watchedTool('master.mjs', ['--encode', 'film-b', '--test', '--gaps'])).toBe(false)
    expect(Work.watchedTool('master.mjs', ['--collect', 'x', '--no-branches', '--only', 'y'])).toBe(false)
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('return runFile(ctx, process.execPath, [rel(\'tools\', tool), ...args], onLine, watchedTool(tool, args))')
    // what setup starts goes by runFile alone and is not watched
    expect(work).toContain("const ci = await runFile(ctx, process.execPath, [npm, 'ci', '--no-audit', '--no-fund'])")
    // the file names the new FAIL once, where it lists the stops, with the number; no command is added
    const flat = guide.replace(/\s+/g, ' ')
    expect(flat.split('it stood still').length - 1).toBe(1)
    expect(flat).toContain(`One stop the tool makes itself. Work in the background that stands still is ended by the tool: when a tool it started has written no line, finished no new frame and written no file of the work for ${L.STILL_MINUTES} minutes (longer on a machine whose short test measured slow frames), the work ends that tool, all that the tool had started and the browsers it recorded, and the last line says \`FAIL: "<word>" was stopped before it ended: it stood still\`, with how long nothing moved and the last line that tool wrote. It is a stop like every other: it is counted, nothing finished is lost, and the rule above holds for it.`)
    // (order 423, d: the row says what the tool knows when it answers, and no more)
    // (order 422, point 4: rule 9 of the file gained a line, so the two lines lie one line further down)
    expect(guide.split('\n')[74]).toContain('| `RUNNING:` | 3 | the work was alive in the background when the line answered | run the very same line again, as often as it takes. Start nothing else in between |')
    expect(guide.split('\n')[144]).toBe('- `RUNNING:` is the answer of work that goes on. Run the same line again.')
    expect(guideCommands(guide).size).toBe(27)
  })
})

/**
 * Order 423 b: what the stop of a render says before the status line: the words the status says beside WHERE THE
 * WORK STANDS for the same records, without their first words (the stop has said that the render was stopped).
 */
const AND423 = '"render" was stopped before it ended, and '
const stopCause423 = (statusLast: string) => {
  const from = statusLast.indexOf(AND423)
  const to = statusLast.lastIndexOf('. Next line: ')
  expect(from >= 0 && to > from, statusLast).toBe(true)
  const said = statusLast.slice(from + AND423.length, to)
  return `${said[0].toUpperCase()}${said.slice(1)}`
}
// order 430 d: where the status names a line that mends the cause of the stop (the setup line, the doctor line or
// the test line), the stop names that line before its last sentence, as the line the status will name. `next` is
// what the status says beside NEXT LINE ('' or 'none': no line, and the stop says no such sentence)
const mends430 = (next: string) => (next && next !== 'none' ? `The line that mends this is "${next}", and the status will name it as the next line. ` : '')
// the same from the last line of a status, which ends with ". Next line: <the line, or none>"
const stopMends430 = (statusLast: string) => mends430(statusLast.slice(statusLast.lastIndexOf('. Next line: ') + '. Next line: '.length))

describe('order 405: the stop of a render names the status line where the render line would be refused', () => {
  const WIN = process.platform === 'win32'
  const E = engineHash()
  const HERE = readJson(rel('render', 'STAMP.json')).opening.files as Record<string, string>
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const CARRIES = 'Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render'
  const STATUS = 'Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status'
  const NOT_NEXT = `Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more. ${STATUS}`
  const STOOD = '"render" was stopped before it ended: it stood still: nothing moved for 45 min (no line of the tool it had started, no new frame, no file of the work that grew), so the tool ended it and the browsers it had recorded. The last line that tool wrote: "frame 118 of film-b"'
  const at = (state: string, minute: number, more = {}) => ({ state, why: 'the words of that word', time: new Date(Date.UTC(2026, 10, 29, 6, minute)).toISOString(), engineHash: E, ...more })

  // The road is the command line, as in chain 3 of order 392. The clone of a test is a folder of its own: a copy of
  // the tools, the source, the config, the cut and the packages of this clone by links (so the engine is this
  // clone's), a build record for that engine, the opening pack and the stamp of this clone, and the records of a
  // clone in which the short test passed and a full render was begun. The work of the render is a stand-in: a
  // process of its own group that is on record as the render's work. It is killed by its process group, as the
  // render of chain 3 was. The render of chain 3 itself needs a browser and minutes, and is run by hand.
  const scratch = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-405-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    for (const n of ['src', 'config', 'cut', 'node_modules']) fs.symlinkSync(rel(n), path.join(root, n), 'dir')
    for (const n of ['package.json', 'package-lock.json']) fs.copyFileSync(rel(n), path.join(root, n))
    fs.mkdirSync(path.join(root, 'dist'))
    fs.writeFileSync(path.join(root, 'dist', 'build.json'), JSON.stringify({ engineHash: E }))
    fs.cpSync(rel('render', 'opening-pack'), path.join(root, 'render', 'opening-pack'), { recursive: true })
    fs.copyFileSync(rel('render', 'STAMP.json'), path.join(root, 'render', 'STAMP.json'))
    const H = path.join(root, 'out', 'work', 'handoff')
    fs.mkdirSync(H, { recursive: true })
    fs.writeFileSync(path.join(H, 'ended.json'), JSON.stringify({ setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3, { pack: HERE }) }))
    fs.writeFileSync(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
    fs.writeFileSync(path.join(H, 'job-render.out'), 'heartbeat: film-b frames 0 to 17, 18 of 42 frames done, 24 left\n')
    return { root, H }
  }
  /** The render's work on record: a process of its own group, which the test then kills by that group. */
  const killedRender = (H: string) => {
    // started by a process that ends at once, as the tool's line starts its work: so it is no child of this test
    const started = spawnSync(process.execPath, ['-e', "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid)"], { encoding: 'utf8' })
    const pid = Number(started.stdout.trim())
    expect(pid).toBeGreaterThan(1)
    expect(Machine.processStart(pid)).not.toBe(null)
    fs.writeFileSync(path.join(H, 'job.json'), JSON.stringify({ id: 'render-405', cmd: 'render', state: 'running', pid, processStart: Machine.processStart(pid), started: new Date().toISOString() }))
    fs.writeFileSync(path.join(H, 'heartbeat.json'), JSON.stringify({ id: 'render-405', time: new Date().toISOString(), framesDone: 18 }))
    process.kill(-pid, 'SIGKILL')
    for (let n = 0; n < 50 && Machine.processStart(pid) !== null; n++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    expect(Machine.processStart(pid)).toBe(null)
    return pid
  }
  /** A pull that brings another opening pack and leaves the engine as it was: the manifest has other bytes, and the stamp names them. */
  const otherPack = (root: string) => {
    const f = path.join(root, 'render', 'opening-pack', 'manifest.json')
    const text = JSON.stringify({ ...readJson(f), background: '#fbfbfa' })
    fs.writeFileSync(f, text)
    const s = readJson(path.join(root, 'render', 'STAMP.json'))
    s.opening.files['manifest.json'] = sha256(text)
    fs.writeFileSync(path.join(root, 'render', 'STAMP.json'), JSON.stringify(s, null, 2) + '\n')
  }
  /** One call of a line, as an agent makes it: its exit code, its last line, all it printed. */
  const line = (root: string, word: string, switches = 'fast-watch') => {
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'handoff.mjs'), word], { cwd: root, encoding: 'utf8', timeout: 120000, env: { ...process.env, HANDOFF_TEST: switches } })
    return { code: r.status, last: (r.stdout ?? '').trim().split('\n').at(-1) ?? '', out: `${r.stdout}${r.stderr}` }
  }
  const sweep = (root: string) => {
    try {
      const pid = readJson(path.join(root, 'out', 'work', 'handoff', 'job.json')).pid
      if (typeof pid === 'number' && pid > 1) process.kill(pid, 'SIGKILL')
    } catch {}
    fs.rmSync(root, { recursive: true, force: true })
  }

  it.skipIf(WIN)('a render killed by its process group, then another opening pack, then the render line run in place of the test: the stop is said, nothing finished is lost, and the sentence names the status line, not the render line; the same line once more is refused and draws nothing', () => {
    const { root, H } = scratch()
    try {
      killedRender(H)
      otherPack(root)
      // the status, before the stop is said: the short test, and the words that the render line is not the next one
      const before = line(root, 'status')
      expect(before.code).toBe(0)
      expect(before.out).toContain('NEXT LINE: node tools/handoff.mjs test')
      expect(before.last).toContain('"render" was stopped before it ended, and its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more.')
      // the render line in place of the test
      const said = line(root, 'render')
      expect(said.code).toBe(1)
      // order 423 b: before its last sentence the stop says the cause the status says, in the status's words
      const CAUSE = stopCause423(before.last)
      expect(CAUSE.startsWith('Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more. "test" last ended with the opening pack ')).toBe(true)
      expect(CAUSE.endsWith('The opening of the film comes from another pack now, so the short test is run again with it. Nothing drawn is lost')).toBe(true)
      // order 430 d: and the line that mends, as the one the status will name: the line the status named above
      const MENDS = stopMends430(before.last)
      expect(MENDS).toBe(mends430('node tools/handoff.mjs test'))
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${CAUSE}. ${MENDS}${STATUS}`)
      expect(said.out).not.toContain(CARRIES)
      // the record, the report and the row of the word say what the line said; the stop is counted once
      const job = readJson(path.join(H, 'job.json'))
      expect(job).toMatchObject({ id: 'render-405', state: 'stopped', stops: 1, final: false, why: `${GONE}. Nothing finished is lost. ${CAUSE}. ${MENDS}${STATUS}` })
      expect(fs.readFileSync(path.join(H, 'report-render.txt'), 'utf8').trim().split('\n').at(-1)).toBe(said.last)
      expect(readJson(path.join(H, 'ended.json')).render).toMatchObject({ state: 'FAIL', died: true, why: `${GONE}. Nothing finished is lost. ${CAUSE}. ${MENDS}${STATUS}` })
      // the status says the same after it as before it: the short test
      const after = line(root, 'status')
      expect(after.out).toContain('NEXT LINE: node tools/handoff.mjs test')
      expect(after.last).toBe(before.last)
      // the same line once more: it is refused, it names no line that carries on, and nothing is drawn
      let more = line(root, 'render')
      for (let n = 0; n < 6 && more.code === 3; n++) more = line(root, 'render')
      expect(more.code).toBe(1)
      expect(more.last.startsWith('FAIL: ')).toBe(true)
      expect(more.out).not.toContain('it carries on')
      expect(readJson(path.join(H, 'refused.json')).render).toMatchObject({ refused: true })
      expect(fs.existsSync(path.join(root, 'out', 'master'))).toBe(false)
      // and the status still names the short test
      expect(line(root, 'status').out).toContain('NEXT LINE: node tools/handoff.mjs test')
    } finally {
      sweep(root)
    }
  }, 240000)

  // (order 410, MUST 9: the stop and the status ask the render's own guard before they name the render line. So the
  // clone of this case is one in which the render would not be refused: the tool's own small run, after a short
  // test that passed on what this machine says now)
  it.skipIf(WIN)('where nothing changed, the words of the stop stay as they are, byte for byte: the render line is named as the line that carries on', async () => {
    const { root, H } = scratch()
    try {
      await passedTest410(root, H)
      killedRender(H)
      expect(line(root, 'status', SMALL410).out).toContain('NEXT LINE: node tools/handoff.mjs render')
      const said = line(root, 'render', SMALL410)
      expect(said.code).toBe(1)
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${CARRIES}`)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ state: 'stopped', stops: 1, final: false, why: `${GONE}. Nothing finished is lost. ${CARRIES}` })
    } finally {
      sweep(root)
    }
  }, 120000)

  it.skipIf(WIN)('a render that the watch of order 396 ended with no line there to hear it, then another opening pack: the next render line says that stop once and names the status line, in the record and the report too; with the pack as it was, the words on record are said byte for byte', async () => {
    for (const pulled of [true, false]) {
      const { root, H } = scratch()
      // (order 410, MUST 9: where the render line is named, the clone is one in which it would not be refused)
      const switches = pulled ? 'fast-watch' : SMALL410
      try {
        if (!pulled) await passedTest410(root, H)
        // what the work writes when it ends itself (stopRecord with reportFirst): the report, the row, then the record
        const why = `${STOOD}. Nothing finished is lost. ${CARRIES}`
        fs.writeFileSync(path.join(H, 'report-render.txt'), ['THE WORK OF "render" STOOD STILL AND WAS ENDED BY THE TOOL ITSELF.', '-'.repeat(100), L.verdictLine('FAIL', why), ''].join('\n'))
        fs.writeFileSync(path.join(H, 'ended.json'), JSON.stringify({ ...readJson(path.join(H, 'ended.json')), render: at('FAIL', 9, { why, died: true, pack: HERE }) }))
        fs.writeFileSync(path.join(H, 'job.json'), JSON.stringify({ id: 'render-405', cmd: 'render', state: 'stopped', pid: null, started: new Date().toISOString(), stops: 1, doneBefore: 118, final: false, why, said: false }))
        if (pulled) otherPack(root)
        // order 423 b: the stop that is said later says the cause the status says of the same records
        const before = line(root, 'status', switches)
        const want = pulled ? `${STOOD}. Nothing finished is lost. ${stopCause423(before.last)}. ${stopMends430(before.last)}${STATUS}` : why
        if (pulled) expect(want).toContain('. Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more. "test" last ended with the opening pack ')
        const said = line(root, 'render', switches)
        expect(said.code).toBe(1)
        expect(said.last).toBe(`FAIL: ${want}`)
        // the stop is said once and counted once, and no file of the tool says another thing than its last line
        const job = readJson(path.join(H, 'job.json'))
        expect(job).toMatchObject({ state: 'stopped', stops: 1, why: want })
        expect('said' in job).toBe(false)
        expect(fs.readFileSync(path.join(H, 'report-render.txt'), 'utf8').trim().split('\n').at(-1)).toBe(`FAIL: ${want}`)
        expect(readJson(path.join(H, 'ended.json')).render.why).toBe(want)
        expect(line(root, 'status', switches).out).toContain(`NEXT LINE: node tools/handoff.mjs ${pulled ? 'test' : 'render'}`)
      } finally {
        sweep(root)
      }
    }
  }, 240000)

  it('the one question and the one sentence: the stop asks the build and the pack as the status does, the count of stops holds, and the file says the case once and gains no command', () => {
    const OTHER = { ...HERE, 'manifest.json': SHA('e') }
    const base = { packages: true, engineHere: E, engineBuilt: E, renderBegun: true, pack: HERE, job: null }
    const same = { setup: at('PASS', 1), doctor: at('PASS', 2), test: at('PASS', 3, { pack: HERE }) }
    // nothing changed: the render line carries on, and the stop says nothing in its place
    expect(L.renderStopNext({ ...base, ended: same })).toBe('')
    // another pack since the test, another build, packages gone: the status line, in the status's own words
    // (order 423 b: with the cause the status says, before the last sentence)
    const BECAUSE = 'Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more'
    expect(L.renderStopNext({ ...base, ended: { ...same, test: at('PASS', 3, { pack: OTHER }) } })).toBe(`${BECAUSE}. "test" last ended with the opening pack ${Pack.packShort(OTHER)}, and the stamp of this clone names ${Pack.packShort(HERE)}. The opening of the film comes from another pack now, so the short test is run again with it. Nothing drawn is lost. ${mends430('node tools/handoff.mjs test')}${STATUS}`)
    expect(L.renderStopNext({ ...base, engineBuilt: 'f'.repeat(16), ended: same })).toBe(`${BECAUSE}. The build in this clone was made for engine ffffffffffffffff, and the source is engine ${E}. ${mends430('node tools/handoff.mjs setup')}${STATUS}`)
    expect(L.renderStopNext({ ...base, packages: false, ended: same })).toBe(`${BECAUSE}. The packages are not installed in this clone yet. ${mends430('node tools/handoff.mjs setup')}${STATUS}`)
    expect(NOT_NEXT.toLowerCase().startsWith(L.RENDER_NOT_NEXT)).toBe(true)
    // the pack on disk may not be used: the render line would be refused now
    expect(L.renderStopNext({ ...base, ended: same, packWhy: 'the opening pack in render/opening-pack is not the pack the stamp names' })).toBe(`Its line would be refused now and would draw nothing: the opening pack in render/opening-pack is not the pack the stamp names. ${L.PACK_STOP}. ${STATUS}`)
    // the stop and the status agree on every one of these: where the stop names the status line, the status does not name the render line
    for (const o of [{ ...base, ended: { ...same, test: at('PASS', 3, { pack: OTHER }) } }, { ...base, engineBuilt: 'f'.repeat(16), ended: same }, { ...base, ended: same, packWhy: 'the pack is off' }, { ...base, ended: same }]) {
      const plan = L.statusPlan({ ...o, job: { cmd: 'render', state: 'stopped', alive: false, stops: 1, final: false } })
      expect(plan.next === 'node tools/handoff.mjs render').toBe(L.renderStopNext(o) === '')
      // the command line gives the status's plan itself, asked as for a render that was stopped: the same answer
      expect(L.renderStopSays(L.statusPlan({ ...o, job: L.RENDER_STOPPED }))).toBe(L.renderStopNext(o))
    }
    // a render that passed here with this build and this pack and was started again: the line carries on
    expect(L.renderStopNext({ ...base, ended: { ...same, render: at('PASS', 4, { pack: HERE }) } })).toBe('')
    // the sentence: with nothing to say in its place the words are the old ones, byte for byte, for every kind of stop
    const p = { cmd: 'render', stops: 1, line: 'node tools/handoff.mjs render', made: false }
    expect(A.stopVerdict({ ...p, how: 'gone' })).toEqual({ again: true, why: `${GONE}. Nothing finished is lost. ${CARRIES}` })
    expect(A.stopVerdict({ ...p, how: 'gone', next: '' })).toEqual(A.stopVerdict({ ...p, how: 'gone' }))
    expect(A.stopVerdict({ ...p, how: 'gone', next: NOT_NEXT })).toEqual({ again: true, why: `${GONE}. Nothing finished is lost. ${NOT_NEXT}` })
    expect(A.stopVerdict({ ...p, how: 'still', seconds: 2700, last: 'frame 118 of film-b', next: NOT_NEXT }).why).toBe(`${STOOD}. Nothing finished is lost. ${NOT_NEXT}`)
    expect(A.stopVerdict({ ...p, how: 'silent', minutes: 16, next: NOT_NEXT }).why).toBe(`"render" was stopped before it ended: it gave no sign of life for 16 min and was ended here. Nothing finished is lost. ${NOT_NEXT}`)
    // the count of stops in a row holds as it was: the second stop with no more frames names no line at all
    const last = A.stopVerdict({ ...p, stops: 2, how: 'gone', next: NOT_NEXT })
    expect(last).toEqual(A.stopVerdict({ ...p, stops: 2, how: 'gone' }))
    expect(last).toEqual({ again: false, why: `${GONE}. This is stop 2 in a row, and no more frames were done since the stop before. Nothing finished is lost. Do not run the line again: stop and give Brandon the report` })
    expect(A.stopVerdict({ ...p, stops: 2, made: true, how: 'gone', next: NOT_NEXT })).toEqual({ again: true, why: `${GONE}. Nothing finished is lost. ${NOT_NEXT}` })
    // a stop on record, said later: only the words that name the line as the one that carries on give way
    const on = { line: 'node tools/handoff.mjs render' }
    expect(A.stopSaidNow(`${GONE}. Nothing finished is lost. ${CARRIES}`, { ...on, next: NOT_NEXT })).toBe(`${GONE}. Nothing finished is lost. ${NOT_NEXT}`)
    expect(A.stopSaidNow(`${GONE}. Nothing finished is lost. ${CARRIES}`, { ...on, next: '' })).toBe(`${GONE}. Nothing finished is lost. ${CARRIES}`)
    expect(A.stopSaidNow(last.why, { ...on, next: NOT_NEXT })).toBe(last.why)
    // no other word is asked: the stop of the render alone reads the build and the pack
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain("if (cmd !== 'render') return ''")
    expect(tool).toContain('return L.renderStopSays((await planNow(H, L.RENDER_STOPPED)).plan)')
    expect(tool).toContain('const { engineHere, built, stamp, ended, job, plan } = await planNow(dir)')
    expect(tool.split('L.statusPlan(').length - 1).toBe(1)
    expect(L.RENDER_STOPPED).toEqual({ cmd: 'render', state: 'stopped', alive: false, stops: 1, final: false })
    // the file: the one case is said once, at the end of the part on stops, the general sentence points to it, the
    // rows of the table and the two RUNNING lines are as they were, and no command is added
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const flat = guide.replace(/\s+/g, ' ')
    expect(flat).toContain('it never starts stopped work again in silence: the line that finds the work gone says so with this `FAIL:`. The table of this part says at which stop of each word the sentence names no line.')
    expect(flat).toContain('When the stop of a render names the status line. Before the stop of a render names the render line, the tool asks what the render line itself asks before it draws, as far as that can be known without drawing a picture: whether the build and the opening pack are still the ones of the short test (the tool measures whether they differ; it does not measure why, and names no cause), whether the pack on disk may be used, whether a yes of Brandon\'s for the short test that passed here is on record, whether the tools the doctor asks for are there, and whether the stamp, the card that draws, its driver, Chrome, the final mixes and the room on the drive are what the line needs. Where one of them says no, the sentence says `Its line is not the next one` or `Its line would be refused now`, then why and what mends it in the words the status says beside `WHERE THE WORK STANDS:`, and it ends with the status line. Where the status will name the setup line, the doctor line or the test line, the stop names that line too before its last sentence, as the line that is coming: you run the status line first all the same. The stop is counted like every other. The status line asks the same before it names the render line, and it names the line that comes next as the rule above says. Where the tool could not look at all of it (Chrome could not be opened for the question or did not answer in time, or another step of the look failed), the stop and the status say so, with the reason and with how long the look waited. Where nothing else refuses the render line, they name it by the records and say what could not be looked at. Where something else refuses it, they say both, and they do not say that what they name is all that stands in the way. ## If you are started in the middle')
    expect(flat.split('`Its line is not the next one`').length - 1).toBe(1)
    expect(NOT_NEXT.startsWith('Its line is not the next one')).toBe(true)
    // (order 410, MUST 10 and ruling 2 b: the two rows name the one case now; the test of order 410 holds them)
    expect(guide).toContain('| `render` | `node tools/handoff.mjs render` | a second stop in a row with no more frames done since the stop before. The tool measures that itself at every stop: it counts what lies on disk for this render, the frames of the finished chunks and the whole frames in work that the next start keeps. A frame that was written just before the work was ended is counted too. Where the tool cannot count at a stop, that stop is not the last one | a row of 2.2 says stop |')
    expect(guide).toContain('| `"render" was stopped before it ended` (sleep, a restart, a closed window) | a stop: "Stop and recovery, one rule" is the whole rule for it |')
    // (order 423, d: the row says what the tool knows when it answers, and no more)
    // (order 422, point 4: rule 9 of the file gained a line, so the two lines lie one line further down)
    expect(guide.split('\n')[74]).toContain('| `RUNNING:` | 3 | the work was alive in the background when the line answered | run the very same line again, as often as it takes. Start nothing else in between |')
    expect(guide.split('\n')[144]).toBe('- `RUNNING:` is the answer of work that goes on. Run the same line again.')
    expect(guideCommands(guide).size).toBe(27)
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Order 410. The road of these tests is the command line wherever a test says so: a clone of its own in a temp
// folder (a copy of the tools; the source, the config, the cut and, where the test wants them, the packages of this
// clone by links; a build record for this engine; the opening pack and the stamp of this clone), and the line run as
// an agent runs it: node tools/handoff.mjs <word>, its exit code and its last line read.

const E410 = engineHash()
const HERE410 = readJson(rel('render', 'STAMP.json')).opening.files as Record<string, string>
const at410 = (state: string, minute: number, more = {}) => ({ state, why: 'the words of that word', time: new Date(Date.UTC(2026, 10, 29, 6, minute)).toISOString(), engineHash: E410, ...more })
/** A clone of a test. `packages: false` leaves the packages out, as in a clone before its setup. `ended` are the rows of how each word last ended. */
const scratch410 = ({ packages = true, ended = {} as Record<string, unknown> } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-410-'))
  fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
  for (const n of ['src', 'config', 'cut', ...(packages ? ['node_modules'] : [])]) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
  for (const n of ['package.json', 'package-lock.json']) fs.copyFileSync(rel(n), path.join(root, n))
  fs.mkdirSync(path.join(root, 'dist'))
  fs.writeFileSync(path.join(root, 'dist', 'build.json'), JSON.stringify({ engineHash: E410 }))
  fs.cpSync(rel('render', 'opening-pack'), path.join(root, 'render', 'opening-pack'), { recursive: true })
  fs.copyFileSync(rel('render', 'STAMP.json'), path.join(root, 'render', 'STAMP.json'))
  const H = path.join(root, 'out', 'work', 'handoff')
  fs.mkdirSync(H, { recursive: true })
  fs.writeFileSync(path.join(H, 'ended.json'), JSON.stringify(ended))
  return { root, H }
}
/** One call of a line, as an agent makes it: its exit code, its last line, all it printed. */
const line410 = (root: string, word: string, more: string[] = [], test = 'fast-watch', env: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'handoff.mjs'), word, ...more], { cwd: root, encoding: 'utf8', timeout: 180000, env: { ...process.env, HANDOFF_TEST: test, ...env } })
  return { code: r.status, last: (r.stdout ?? '').trim().split('\n').at(-1) ?? '', out: `${r.stdout}${r.stderr}` }
}
const sweep410 = (root: string) => {
  try {
    const pid = readJson(path.join(root, 'out', 'work', 'handoff', 'job.json')).pid
    if (typeof pid === 'number' && pid > 1) process.kill(pid, 'SIGKILL')
  } catch {}
  fs.rmSync(root, { recursive: true, force: true })
}
/** The named files of a folder, each by its sha256 and its time of writing; a file that is not there says so. */
const facts410 = (dir: string, names: string[]) => Object.fromEntries(names.map((n) => [n, fs.existsSync(path.join(dir, n)) ? `${L.sha256File(path.join(dir, n))} ${fs.statSync(path.join(dir, n)).mtimeMs}` : 'not there']))
const write410 = (f: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, text)
  return f
}
const fileOf410 = (kind: string, f: string) => ({ kind, file: f, bytes: fs.statSync(f).size, sha256: L.sha256File(f) })
const lastLineOf = (f: string) => fs.readFileSync(f, 'utf8').trim().split('\n').at(-1)

/**
 * Order 410, MUST 9: the switches of a line whose render would not be refused in the clone of a test (the tool's own
 * small run on Linux, with its made up sound, on a machine that draws in software), and the record of a short test that passed in such a clone on what
 * this machine says now, as the look of the render's guard reads it: the pinned browser on an empty page.
 */
const SMALL410 = 'fast-watch,linux,small,tones,software'
let look410: Promise<any> | null = null
/**
 * Order 414 a: the record of a passed test comes with a yes of Brandon on record that names this test and its
 * report by its sha256, as the status asks it, unless `yes` is false (a test that passed and no yes yet).
 */
async function passedTest410(root: string, H: string, more: Record<string, unknown> = {}, { yes = true } = {}) {
  const T = L.testSwitches(SMALL410)
  look410 ??= Work.lookAtMachine({ T }, Work.modeOf({ T }, readJson(rel('config', 'showcase.json'))))
  const seen = await look410
  const { machineId } = await import('../tools/lib/browser.mjs')
  const stampFile = path.join(root, 'render', 'STAMP.json')
  let stamp = readJson(stampFile)
  // the clone of a test gets a stamp that was made for the engine here, as the release stamp makes it. (The stamp
  // of this repo itself is never written by a test: it names the engine it was made for, and that may be an older one.)
  if (path.resolve(root) !== path.resolve(rel()) && stamp.engineHash !== engineHash()) {
    stamp = { ...stamp, engineHash: engineHash() }
    fs.writeFileSync(stampFile, JSON.stringify(stamp, null, 2) + '\n')
  }
  const identity = A.identityOf({ engineHash: engineHash(), stamp, calibration: '', renderer: seen.renderer, driver: seen.driver, chrome: seen.page?.browser ?? '' })
  fs.mkdirSync(H, { recursive: true })
  const time = new Date(Date.UTC(2026, 10, 29, 6, 3)).toISOString()
  fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ pass: true, small: true, time, engineHash: engineHash(), machine: machineId(), identity, notReady: [], ...more }))
  if (yes) yes410(H, time)
  return { identity, seen }
}
/** A yes of Brandon on record for the test of that time and its report, as the status reads it. */
function yes410(H: string, time: string) {
  const report = path.join(H, 'report-test.txt')
  if (!fs.existsSync(report)) fs.writeFileSync(report, 'the report of the short test that passed here\n')
  fs.writeFileSync(path.join(H, A.APPROVAL_FILES.render), JSON.stringify({ what: 'render', test: { time, report: { path: report, sha256: L.sha256File(report) } } }))
}

// The upload, by function: Brandon's yes is taken as given, and GitHub is never asked. `gh` is not found (the
// refusal) or is a stand-in script of this test that answers three questions and names no address to send to.
const uploadFixture = async () => {
  // the folder lies in this clone, as the records of a render do: a record is named in the zip by its place in the clone
  const t = fs.mkdtempSync(path.join(process.cwd(), '.handoff-records-test-410-'))
  const H = path.join(t, 'handoff')
  const sharp = (await import('sharp')).default
  const still = path.join(t, 'made', 'still.png')
  fs.mkdirSync(path.dirname(still), { recursive: true })
  await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ffffff' } }).png().toFile(still)
  const made = L.KINDS.map((kind: string) => fileOf410(kind, kind === 'still' ? still : write410(path.join(t, 'made', `${kind}.mp4`), `the ${kind} that was checked`)))
  write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', files: Object.fromEntries(made.map((f) => [f.kind, f])) }))
  write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [] }))
  write410(path.join(H, 'report-render.txt'), 'the report of the render\n')
  // the zip and the sums of an upload that ran to its end
  const zip = path.join(H, 'upload', L.recordsName())
  fs.mkdirSync(path.dirname(zip), { recursive: true })
  zipWrite(zip, [{ name: 'out/work/handoff/report-render.txt', data: 'the records of the upload that ran to its end\n' }])
  const sums = write410(path.join(H, 'upload', L.sumsName()), 'the sums of the upload that ran to its end\n')
  const Encode = await import('../tools/lib/encode.mjs')
  const spies = [
    vi.spyOn(Work, 'uploadGate').mockReturnValue(''),
    vi.spyOn(Machine, 'readTools').mockReturnValue({} as ReturnType<typeof Machine.readTools>),
    vi.spyOn(Machine, 'keepAwake').mockResolvedValue({ how: 'not asked in this test', pid: 0, stop: () => {} } as unknown as Awaited<ReturnType<typeof Machine.keepAwake>>),
    vi.spyOn(Encode, 'probeStreams').mockReturnValue({ video: [{ nb_frames: '2', width: 8, height: 8 }], audio: [], format: { duration: '1' } } as unknown as ReturnType<typeof Encode.probeStreams>),
  ]
  const ctx = { cmd: 'upload', T: { small: true }, H, lines: [] as string[], tables: [], say: () => {}, note: () => {}, heartbeat: null, heartbeatLine: null, args: [] as string[] }
  const end = () => {
    for (const s of spies) s.mockRestore()
    fs.rmSync(t, { recursive: true, force: true })
  }
  return { t, H, zip, sums, ctx, end }
}

describe('order 410, MUST 7: a line that is refused before any work leaves the records, the report and the printed lines of the run before it as they were', () => {
  const NO_PACKAGES = 'the packages are not installed yet. Run this line first: node tools/handoff.mjs setup'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }) }

  it('7 a, command line: a delivery that passed, the packages gone, the deliver line: FAIL and exit 1, and deliver.json, its report and its row are the same by sha256 and time; the refusal lies beside them and is over once the packages are back', () => {
    const { root, H } = scratch410({ packages: false, ended: { ...passed, deliver: at410('PASS', 6, { pack: HERE410 }) } })
    try {
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, why: 'the four files and the report are in a folder', files: [], pack: HERE410, command: 'deliver' }, null, 2) + '\n')
      write410(path.join(H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      const kept = ['deliver.json', 'report-deliver.txt', 'ended.json']
      const before = facts410(H, kept)
      const said = line410(root, 'deliver')
      expect(said.code).toBe(1)
      expect(said.last).toBe(`FAIL: ${NO_PACKAGES}`)
      expect(facts410(H, kept)).toEqual(before)
      expect(readJson(path.join(H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true, for: 'packages', why: NO_PACKAGES })
      expect(lastLineOf(path.join(H, 'report-deliver-refused.txt'))).toBe(said.last)
      // the status: the setup while the packages are gone; with them back the refusal is over and the delivery that passed counts
      expect(line410(root, 'status').out).toContain('NEXT LINE: node tools/handoff.mjs setup')
      fs.symlinkSync(rel('node_modules'), path.join(root, 'node_modules'), 'junction')
      const after = line410(root, 'status')
      expect(after.out).toContain('NEXT LINE: node tools/handoff.mjs clean')
      expect(after.out).not.toContain(NO_PACKAGES)
      expect(facts410(H, kept)).toEqual(before)
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('7 b, command line: a check that passed, the packages gone, the check line, which works in the background: FAIL and exit 1, and check.json, its report, its row and the lines it printed are the same by sha256 and time; the lines of the refusal lie in a file of their own name', () => {
    const { root, H } = scratch410({ packages: false, ended: passed })
    try {
      write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, why: 'every check holds', small: false, pack: HERE410, command: 'check' }, null, 2) + '\n')
      write410(path.join(H, 'report-check.txt'), 'the report of the check that passed\n')
      write410(path.join(H, 'job-check.out'), 'the first line the check that passed printed\nits last line\n')
      const kept = ['check.json', 'report-check.txt', 'ended.json', 'job-check.out']
      const before = facts410(H, kept)
      const said = line410(root, 'check')
      expect(said.code).toBe(1)
      expect(said.last).toBe(`FAIL: ${NO_PACKAGES}`)
      expect(facts410(H, kept)).toEqual(before)
      expect(fs.readFileSync(path.join(H, 'job-check.out'), 'utf8')).toBe('the first line the check that passed printed\nits last line\n')
      // the refusal: its record, its report, its lines, and the record of the work names the file of its lines
      expect(readJson(path.join(H, 'refused.json')).check).toMatchObject({ state: 'FAIL', refused: true, for: 'packages' })
      expect(lastLineOf(path.join(H, 'report-check-refused.txt'))).toBe(said.last)
      expect(fs.existsSync(path.join(H, 'job-check-refused.out'))).toBe(true)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'check', state: 'done', verdict: 'FAIL', out: 'job-check-refused.out' })
      expect(fs.existsSync(path.join(H, 'job-check-before.out'))).toBe(false)
      // the lines of the run before are not printed as if this line had said them
      expect(said.out).not.toContain('the first line the check that passed printed')
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('7 c, command line: the check line where the stamp is older than the plan is a refusal too: the record, the report, the row and the lines of the check that passed stay, and a first check that is refused leaves no file under the name of a run to its end', () => {
    const WHY = 'the stamp is older than the plan and must be made again by the remote team'
    for (const earlier of [true, false]) {
      // the clone of this test holds no render/PLAN.json, so the stamp cannot be held against it
      const { root, H } = scratch410({ ended: earlier ? passed : { ...passed, check: undefined } })
      try {
        if (earlier) {
          write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, why: 'every check holds', small: false, pack: HERE410, command: 'check' }, null, 2) + '\n')
          write410(path.join(H, 'report-check.txt'), 'the report of the check that passed\n')
          write410(path.join(H, 'job-check.out'), 'the lines the check that passed printed\n')
        }
        const kept = ['check.json', 'report-check.txt', 'ended.json', 'job-check.out']
        const before = facts410(H, kept)
        const said = line410(root, 'check')
        expect(said.code).toBe(1)
        expect(said.last).toBe(`FAIL: ${WHY}`)
        expect(facts410(H, kept)).toEqual(before)
        if (!earlier) expect(before['job-check.out']).toBe('not there')
        const refused = readJson(path.join(H, 'refused.json')).check
        expect(refused).toMatchObject({ state: 'FAIL', refused: true, why: WHY })
        expect('for' in refused).toBe(false)
        expect(lastLineOf(path.join(H, 'report-check-refused.txt'))).toBe(said.last)
        expect(readJson(path.join(H, 'job.json')).out).toBe('job-check-refused.out')
        // the status reads the refusal as the last thing the check did here, and names no line
        const status = line410(root, 'status')
        expect(status.out).toContain(`"check" ended in FAIL: ${WHY}. Stop and give Brandon the report`)
      } finally {
        sweep410(root)
      }
    }
  }, 240000)

  it('7 d, command line: the four answers of the clean line that come before anything is deleted are refusals: the report of the clean that passed and its row stay, and nothing is deleted', () => {
    const { root, H } = scratch410({ ended: { ...passed, deliver: at410('PASS', 6, { pack: HERE410 }), clean: at410('PASS', 7) } })
    try {
      write410(path.join(H, 'report-clean.txt'), 'the report of the clean that passed\n')
      const work = write410(path.join(root, 'out', 'master', 'a-finished-frame.png'), 'a frame')
      const desk = path.join(root, 'desk')
      const files = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(desk, `${kind}.bin`), `the ${kind} that was delivered`)))
      const report = write410(path.join(desk, 'report.txt'), 'the report on the Desktop')
      const inside = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(root, 'out', 'deliver', `${kind}.bin`), `the ${kind} in the work folder`)))
      const good = { pass: true, pack: HERE410, files, report, reportSha256: L.sha256File(report) }
      const cases: [string, Record<string, unknown>, string][] = [
        ['a file is not named', { ...good, files: files.slice(0, 3) }, 'the last delivery does not name all the checked files, so the work files stay. Run the delivery again'],
        ['a file is not the one delivered', { ...good, files: files.map((f, i) => (i === 1 ? { ...f, sha256: SHA('b') } : f)) }, `${files[1].file} does not match the last delivery by SHA-256, so the work files stay. Run the delivery again`],
        ['the report is not the one delivered', { ...good, reportSha256: SHA('c') }, `${report} does not match the last delivery by SHA-256, so the work files stay. Run the delivery again`],
        ['the copies lie in the work folders', { pass: true, pack: HERE410, files: inside }, 'the Desktop copies are inside the render work folders, so the work files stay'],
      ]
      const kept = ['report-clean.txt', 'ended.json']
      const before = facts410(H, kept)
      for (const [name, delivered, why] of cases) {
        write410(path.join(H, 'deliver.json'), JSON.stringify(delivered))
        fs.rmSync(path.join(H, 'refused.json'), { force: true })
        const said = line410(root, 'clean')
        expect(said.code, name).toBe(1)
        expect(said.last, name).toBe(`FAIL: ${why}`)
        expect(facts410(H, kept), name).toEqual(before)
        expect(readJson(path.join(H, 'refused.json')).clean, name).toMatchObject({ state: 'FAIL', refused: true, why })
        expect(lastLineOf(path.join(H, 'report-clean-refused.txt')), name).toBe(said.last)
        expect(fs.existsSync(work), name).toBe(true)
      }
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('7 e, as ruled: a delivery that is held open in the middle of its copies stays a FAIL with its record; the record of the delivery that passed before it is kept aside, the sentence says where it lies, and a delivery that passes takes it away', async () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-410-held-'))
    const desktop = path.join(t, 'Desktop')
    const machine = vi.spyOn(Machine, 'readMachine').mockReturnValue({ desktop } as ReturnType<typeof Machine.readMachine>)
    const real = fs.copyFileSync.bind(fs)
    let busy = true
    const copy = vi.spyOn(fs, 'copyFileSync').mockImplementation(((from: fs.PathLike, to: fs.PathLike, mode?: number) => {
      if (busy && String(to).startsWith(desktop)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
      return real(from, to, mode)
    }) as typeof fs.copyFileSync)
    try {
      const Tool = await import('../tools/handoff.mjs')
      const H = path.join(t, 'handoff')
      const ctx = () => ({ cmd: 'deliver', T: { small: true }, H, lines: [] as string[], tables: [], say: () => {}, note: () => {}, heartbeat: null, heartbeatLine: null, args: [] as string[] })
      const { width, height } = Work.modeOf({ T: { small: true } }, Work.loadCfg()).format
      const folder = path.join(desktop, L.deliveryFolder(true))
      // the delivery that passed before: its record names this folder, which Brandon has moved away since
      const earlier = JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: [], small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', command: 'deliver' }, null, 2) + '\n'
      write410(path.join(H, 'deliver.json'), earlier)
      const made = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(t, 'made', `${kind}.bin`), `the ${kind} that was checked`)))
      write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, pack: HERE410, files: Object.fromEntries(made.map((f) => [f.kind, f])) }))
      const aside = path.join(H, 'deliver-passed-before.json')
      const WHY = `${L.heldSentence(L.deliveryName(L.KINDS[0], width, height))}. The record of the delivery that passed here before this one is kept at ${aside}`
      const first = await Tool.carryOut('deliver', ctx())
      expect(first).toMatchObject({ state: 'FAIL', refused: false, why: WHY, report: path.join(H, 'report-deliver.txt') })
      // the FAIL is the record now, and the record that passed lies aside, byte for byte
      expect(readJson(path.join(H, 'deliver.json'))).toMatchObject({ pass: false, why: WHY })
      expect(Work.DELIVER_BEFORE).toBe('deliver-passed-before.json')
      expect(fs.readFileSync(aside, 'utf8')).toBe(earlier)
      expect(readJson(path.join(H, 'ended.json')).deliver).toMatchObject({ state: 'FAIL' })
      expect(fs.existsSync(path.join(H, 'refused.json'))).toBe(false)
      // the row of the file is met by the first words, as before
      expect(WHY).toContain('could not be written, because another program holds it open')
      // held open a second time in a row: the record aside is the one that passed, still, and the sentence names it
      const second = await Tool.carryOut('deliver', ctx())
      expect(second.why).toBe(WHY)
      expect(fs.readFileSync(aside, 'utf8')).toBe(earlier)
      // the program is closed: the delivery passes, and the record aside is not needed any more
      busy = false
      const passing = ctx()
      const third = await Work.deliver(passing, () => 'the report of this delivery')
      expect(third.why).toContain('the four files and the report are in')
      expect(third.pass).toBe(true)
      // order 422 (the reader's line 65, three): the record aside is kept until the new PASS is recorded. The work
      // that passed has not recorded it yet, so the aside lies there still with the bytes that passed; the tool takes
      // it away after it wrote the records of the PASS (carryOut of tools/handoff.mjs), by this function
      expect(fs.readFileSync(aside, 'utf8')).toBe(earlier)
      Work.dropPassedBefore(passing)
      expect(fs.existsSync(aside)).toBe(false)
      // where no delivery passed before, the sentence is the old one, word for word
      busy = true
      fs.rmSync(folder, { recursive: true, force: true })
      fs.rmSync(path.join(H, 'deliver.json'))
      expect((await Tool.carryOut('deliver', ctx())).why).toBe(L.heldSentence(L.deliveryName(L.KINDS[0], width, height)))
      expect(fs.existsSync(aside)).toBe(false)
    } finally {
      copy.mockRestore()
      machine.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('7 f: a refusal for missing packages never stands in place of the row of how the word last ran to its end: the status names the setup while they are missing, and what is true once they are there', () => {
    const rows = { ...passed, deliver: at410('PASS', 6, { pack: HERE410 }) }
    const refused = { deliver: { ...at410('FAIL', 8), refused: true, for: 'packages' } }
    expect(L.lastSaid(rows, refused).deliver).toEqual(rows.deliver)
    expect('deliver' in L.lastSaid(passed, refused)).toBe(false)
    const base = { engineHere: E410, engineBuilt: E410, pack: HERE410, job: null }
    expect(L.statusPlan({ ...base, packages: false, ended: L.lastSaid(rows, refused) })).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    expect(L.statusPlan({ ...base, packages: true, ended: L.lastSaid(rows, refused) })).toMatchObject({ stage: 'clean', next: 'node tools/handoff.mjs clean' })
    // a refusal of another kind is said as before
    const other = { deliver: { ...at410('FAIL', 8), refused: true } }
    expect(L.lastSaid(rows, other).deliver).toMatchObject({ state: 'FAIL', refused: true })
  })

  it('7 g: an upload that is refused after its zip and its sums were made (gh is not found) leaves the zip and the sums of the upload before it as they were, and nothing lies beside them', async () => {
    const f = await uploadFixture()
    const gh = vi.spyOn(Machine, 'locate').mockReturnValue({ file: '', from: '' })
    try {
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const kept = [path.basename(f.zip), path.basename(f.sums)]
      const before = facts410(path.dirname(f.zip), kept)
      const r = await Up.upload(f.ctx)
      expect(r).toMatchObject({ pass: false, refused: true, why: L.ghMissing(process.platform) })
      expect(facts410(path.dirname(f.zip), kept)).toEqual(before)
      expect(fs.readdirSync(path.dirname(f.zip)).sort()).toEqual([...kept].sort())
    } finally {
      gh.mockRestore()
      f.end()
    }
  })

  it.skipIf(process.platform === 'win32')('7 h: an upload that gets past its last refusal puts the new zip and the new sums into their places, and nothing lies beside them', async () => {
    const f = await uploadFixture()
    // a stand-in for gh: the repo is private and may be written, there is no draft yet, and the draft that is made names no address to send to
    const fake = write410(path.join(f.t, 'gh'), ['#!/usr/bin/env node', "const a = process.argv.slice(2), last = a.at(-1)", "if (a[0] !== 'api') process.exit(0)", "if (a.includes('POST')) console.log(JSON.stringify({ id: 7, draft: true, html_url: 'https://example.invalid/draft', upload_url: '' }))", "else if (/\\/releases\\?/.test(last)) console.log('[]')", "else console.log(JSON.stringify({ private: true, permissions: { push: true } }))", ''].join('\n'))
    fs.chmodSync(fake, 0o755)
    const gh = vi.spyOn(Machine, 'locate').mockReturnValue({ file: fake, from: 'this test' })
    try {
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const kept = [path.basename(f.zip), path.basename(f.sums)]
      const before = facts410(path.dirname(f.zip), kept)
      const r = await Up.upload(f.ctx)
      // past the last refusal: a FAIL of its own, since the stand-in names no address
      expect(r.pass).toBe(false)
      expect((r as { refused?: boolean }).refused).toBeUndefined()
      expect(r.why).toContain('GitHub named no address to send the files of this release to')
      const after = facts410(path.dirname(f.zip), kept)
      for (const n of kept) expect(after[n]).not.toBe(before[n])
      expect(fs.readFileSync(f.sums, 'utf8')).not.toContain('the sums of the upload that ran to its end')
      expect(zipRead(f.zip).some((e: { name: string }) => e.name.endsWith('check.json'))).toBe(true)
      expect(fs.readdirSync(path.dirname(f.zip)).sort()).toEqual([...kept].sort())
    } finally {
      gh.mockRestore()
      f.end()
    }
  })
})

describe('order 410, SHOULD 1: the refusal for the Desktop folder says whose files lie there only where that was measured', () => {
  const OTHER = { ...HERE410, 'manifest.json': SHA('e') }
  const TIME = '2026-11-29T05:00:00.000Z'
  // The Desktop of a line is the folder Desktop in the home of the one who runs it. On Linux and macOS the home is
  // read from HOME, so the line of this test gets a home of its own; on Windows it is not, and the test is skipped
  it.skipIf(process.platform === 'win32')('S1, command line: the record of a delivery names the folder and another pack. With one file of another origin there and none of the delivery, the sentence says what the record names and not whose files these are; with exactly the files of the record there, by name and sha256, it says so as before; the folder is never touched', () => {
    const { root, H } = scratch410({ ended: { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: { ...at410('PASS', 0, { pack: OTHER }), time: TIME } } })
    try {
      const home = path.join(root, 'home')
      const { width, height } = Work.modeOf({ T: {} }, Work.loadCfg()).format
      const folder = path.join(home, 'Desktop', L.deliveryFolder(false))
      const nameOf = (kind: string) => L.deliveryName(kind, width, height)
      const reportName = `${L.TITLE} - Render Report.txt`
      // what the line would deliver: film A was made again with the pack of this clone
      const made = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(root, 'made', `${kind}.bin`), kind === 'film-a' ? 'film A, made again with the pack of this clone' : `the ${kind} of the earlier delivery`)))
      write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: false, pack: HERE410, files: Object.fromEntries(made.map((f) => [f.kind, f])) }))
      // the record of the delivery that passed: it names this folder, four files and a report in it, and the other pack
      const record = (files: { kind: string, file: string, bytes: number, sha256: string }[], report: string, reportSha256: string) => write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files, report, reportSha256, small: false, pack: OTHER, time: TIME }, null, 2) + '\n')
      const named = L.KINDS.map((kind: string) => ({ kind, file: path.join(folder, nameOf(kind)), bytes: `the ${kind} of the earlier delivery`.length, sha256: sha256(`the ${kind} of the earlier delivery`) }))
      const report = path.join(folder, reportName)
      record(named, report, sha256('the report of the earlier delivery'))
      const NOT_SAID = `The record of your delivery of ${TIME} names this folder. It was made with the opening pack ${Pack.packShort(OTHER)}, and the opening pack of this clone is ${Pack.packShort(HERE410)} now. The folder does not hold exactly the files that record names, each by its name and SHA-256, so the tool does not say whose files these are`
      const SAID = `These are the files of your delivery of ${TIME}, made with the opening pack ${Pack.packShort(OTHER)}, and the opening pack of this clone is ${Pack.packShort(HERE410)} now; the film With Prompt among them is out of date. Move or rename this folder yourself and tell me, then I run the same line again.`
      const all = () => {
        const out: Record<string, string> = {}
        for (const n of fs.readdirSync(folder).sort()) out[n] = `${L.sha256File(path.join(folder, n))} ${fs.statSync(path.join(folder, n)).mtimeMs}`
        return out
      }
      const deliver = () => line410(root, 'deliver', [], 'fast-watch', { HOME: home })
      // 1. the reader's case: the folder holds one file of another origin and no film
      write410(path.join(folder, 'Someone else.txt'), 'not a film')
      let before = all()
      let said = deliver()
      expect(said.code).toBe(1)
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: Someone else.txt. ${NOT_SAID}`)
      expect(said.out).not.toContain('These are the files of your delivery')
      expect(said.out).not.toContain('out of date')
      expect(all()).toEqual(before)
      // 2. exactly the files of the record, by name and sha256, and its report: whose they are is measured, and said
      fs.rmSync(path.join(folder, 'Someone else.txt'))
      for (const kind of L.KINDS) write410(path.join(folder, nameOf(kind)), `the ${kind} of the earlier delivery`)
      write410(report, 'the report of the earlier delivery')
      before = all()
      said = deliver()
      expect(said.code).toBe(1)
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: ${nameOf('film-a')}. ${SAID}`)
      expect(all()).toEqual(before)
      // 3. the same with one file of another origin beside them: not exactly the files of the record
      write410(path.join(folder, 'Someone else.txt'), 'not a film')
      before = all()
      said = deliver()
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: Someone else.txt. ${NOT_SAID}`)
      expect(all()).toEqual(before)
      // 4. no file of another origin, but one film is not the one the record names by sha256
      fs.rmSync(path.join(folder, 'Someone else.txt'))
      fs.writeFileSync(path.join(folder, nameOf('loop')), 'the loop, written again by someone')
      before = all()
      said = deliver()
      // (the tool names the first file it would have to replace, as before)
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: ${nameOf('film-a')}. ${NOT_SAID}`)
      expect(all()).toEqual(before)
      // every one of these is a refusal: the record of the delivery that passed is as it was
      expect(readJson(path.join(H, 'deliver.json'))).toMatchObject({ pass: true, time: TIME })
      expect(readJson(path.join(H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('S1, the file: the row of that sentence names both endings, and says of the first what the tool measured', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const row = guide.split('\n').find((l) => l.startsWith('| `left the Desktop folder alone at ... It contains other or changed files: ...` |')) ?? ''
    // order 413 d: the row says of the pack only what the sentence says of it
    expect(row).toContain('Where the sentence goes on with `These are the files of your delivery of ...`, the tool found in the folder exactly the files its record of that delivery names, each by its name and SHA-256. Where it then names the opening pack they were made with, that is another pack than this clone names now.')
    expect(row).not.toContain('and they were made with another opening pack')
    // order 422, point 3 (the reader's line 58): the row goes on with what else was so when the line stopped
    expect(row).toContain('Where it goes on with `The record of your delivery of ...`, the tool did not find exactly those files there and does not say whose files these are: give Brandon that part word for word too, and stop. Where the sentence ends with `What else was so when the line stopped, and is not recorded either: ...`, the delivery had stopped for another reason too when the tool found that file: give Brandon that part word for word as well')
    expect(row).not.toContain('the folder holds an earlier delivery')
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('`. These are the files of your delivery${of}, made with ${packWas}')
    expect(work).toContain('`. The record of your delivery${of} names this folder.')
    expect(guideCommands(guide).size).toBe(27)
  })
})

/** The work of a word on record, as order 405 makes it: a process of its own group, on record as running, which is then killed by that group. */
function killed410(H: string, cmd = 'render', framesDone = 18) {
  const started = spawnSync(process.execPath, ['-e', "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid)"], { encoding: 'utf8' })
  const pid = Number(started.stdout.trim())
  expect(pid).toBeGreaterThan(1)
  expect(Machine.processStart(pid)).not.toBe(null)
  fs.writeFileSync(path.join(H, 'job.json'), JSON.stringify({ id: `${cmd}-410`, cmd, state: 'running', pid, processStart: Machine.processStart(pid), started: new Date().toISOString() }))
  fs.writeFileSync(path.join(H, 'heartbeat.json'), JSON.stringify({ id: `${cmd}-410`, time: new Date().toISOString(), framesDone }))
  process.kill(-pid, 'SIGKILL')
  for (let n = 0; n < 50 && Machine.processStart(pid) !== null; n++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  expect(Machine.processStart(pid)).toBe(null)
}

describe('order 410, MUST 9: the stop of a render names the render line only where the plan names it, and the stop and the status ask the render\'s own guard first', () => {
  const WIN = process.platform === 'win32'
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const CARRIES = 'Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render'
  const STATUS = 'Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status'
  const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }

  it.skipIf(WIN)('9 a, command line: a render that passed is on record, a render started after it is found gone, and the build is of another engine: the stop ends with the status line, and the status after it names the setup', () => {
    const { root, H } = scratch410({ ended: { ...passed, render: at410('PASS', 4, { pack: HERE410 }) } })
    try {
      begun(H)
      fs.writeFileSync(path.join(root, 'dist', 'build.json'), JSON.stringify({ engineHash: 'f'.repeat(16) }))
      killed410(H)
      const said = line410(root, 'render')
      expect(said.code).toBe(1)
      expect(said.last.startsWith(`FAIL: ${GONE}. Nothing finished is lost. Its line is not the next one`)).toBe(true)
      expect(said.last.endsWith(`. ${STATUS}`)).toBe(true)
      // order 423 b: the stop says the cause before its last sentence: the build of another engine
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more. The build in this clone was made for engine ffffffffffffffff, and the source is engine ${E410}. ${mends430('node tools/handoff.mjs setup')}${STATUS}`)
      expect(said.out).not.toContain(CARRIES)
      // the record, the report and the row say what the line said
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ state: 'stopped', stops: 1, final: false, why: said.last.slice('FAIL: '.length) })
      expect(lastLineOf(path.join(H, 'report-render.txt'))).toBe(said.last)
      expect(readJson(path.join(H, 'ended.json')).render).toMatchObject({ state: 'FAIL', died: true, why: said.last.slice('FAIL: '.length) })
      // the status that follows says the same of the same records: the setup, and no render line
      const after = line410(root, 'status')
      expect(after.code).toBe(0)
      expect(after.out).toContain('NEXT LINE: node tools/handoff.mjs setup')
      expect(after.last).toContain('"render" was stopped before it ended, and its line is not the next one')
      expect(after.out).not.toContain('NEXT LINE: node tools/handoff.mjs render')
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${stopCause423(after.last)}. ${stopMends430(after.last)}${STATUS}`)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(WIN)('9 b, command line: a render is stopped and the floor of the stamp is 39 where the short test passed on 38: the stop names the status line, and the status names no render line and gives the sentence of the refusal; before the change both name the render line', async () => {
    for (const changed of [false, true]) {
      const { root, H } = scratch410({ ended: passed })
      try {
        begun(H)
        await passedTest410(root, H)
        if (changed) {
          const f = path.join(root, 'render', 'STAMP.json')
          const stamp = readJson(f)
          expect(stamp.floors.psnrWhole).toBe(38)
          stamp.floors.psnrWhole = 39
          fs.writeFileSync(f, JSON.stringify(stamp, null, 2) + '\n')
        }
        killed410(H)
        const said = line410(root, 'render', [], SMALL410)
        expect(said.code).toBe(1)
        const after = line410(root, 'status', [], SMALL410)
        expect(after.code).toBe(0)
        // order 423 b: where the stop ends with the status line it says the cause the status says, and what mends it
        expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${changed ? `${stopCause423(after.last)}. ${stopMends430(after.last)}${STATUS}` : CARRIES}`)
        if (changed) {
          expect(said.last).toContain(`. Its line would be refused now and would draw nothing: the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the stamp's references and floors `)
          expect(said.last.endsWith(`. ${TABLE}. ${STATUS}`)).toBe(true)
          expect(after.out).toContain('NEXT LINE: none')
          expect(after.out).not.toContain('NEXT LINE: node tools/handoff.mjs render')
          expect(after.last).toContain(`render: "render" was stopped before it ended, and its line would be refused now and would draw nothing: the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the stamp's references and floors `)
          expect(after.last).toContain(`. ${TABLE}. Next line: none`)
          // the render line itself, run all the same, is refused in the same words and draws nothing
          let more = line410(root, 'render', [], SMALL410)
          for (let n = 0; n < 8 && more.code === 3; n++) more = line410(root, 'render', [], SMALL410)
          expect(more.code).toBe(1)
          expect(more.out).not.toContain('it carries on')
          expect(fs.existsSync(path.join(root, 'out', 'master'))).toBe(false)
        } else {
          expect(after.out).toContain('NEXT LINE: node tools/handoff.mjs render')
        }
      } finally {
        sweep410(root)
      }
    }
  }, 480000)

  it('9 c, the plan: wherever the render line would be named, a reason of the guard takes its place, and the stop names the render line only where the plan names it', () => {
    const base = { packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null }
    const why = "the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the card's driver is now 32.0.15.7000, and the test passed on 32.0.15.6000"
    const stopped = { cmd: 'render', state: 'stopped', alive: false, stops: 1, final: false }
    const NOW = `the render line would be refused now and would draw nothing: ${why}. ${TABLE}`
    // a render that was stopped
    expect(L.statusPlan({ ...base, ended: passed, job: stopped })).toMatchObject({ stage: 'render', next: 'node tools/handoff.mjs render' })
    expect(L.statusPlan({ ...base, ended: passed, job: stopped, renderWhy: why })).toEqual({ stage: 'render', next: '', why: `"render" was stopped before it ended, and its line would be refused now and would draw nothing: ${why}. ${TABLE}` })
    // a render that was begun and has no row, one whose work died, one after a yes on record, one that passed with another pack
    const OTHER = { ...HERE410, 'manifest.json': SHA('e') }
    for (const o of [
      { ...base, ended: passed },
      { ...base, ended: { ...passed, render: at410('FAIL', 4, { died: true, pack: HERE410 }) } },
      { ...base, renderBegun: false, yes: true, ended: passed },
      { ...base, ended: { ...passed, render: at410('PASS', 2, { pack: OTHER }) } },
    ]) {
      expect(L.statusPlan(o).next).toBe('node tools/handoff.mjs render')
      expect(L.statusPlan({ ...o, renderWhy: why })).toEqual({ stage: 'render', next: '', why: NOW })
    }
    // where the plan names another line for the build or the pack, that comes first, and the guard's reason is not said
    expect(L.statusPlan({ ...base, engineBuilt: 'f'.repeat(16), ended: passed, job: stopped, renderWhy: why })).toMatchObject({ stage: 'setup', next: 'node tools/handoff.mjs setup' })
    // a render that passed and whose check is next: the render line is not named, and no reason is said for it
    expect(L.statusPlan({ ...base, ended: { ...passed, render: at410('PASS', 4, { pack: HERE410 }) }, renderWhy: why })).toMatchObject({ stage: 'check', next: 'node tools/handoff.mjs check' })
    // the stop: '' only where the plan names the render line
    expect(L.renderStopSays({ next: 'node tools/handoff.mjs render', why: 'any words' })).toBe('')
    // (order 423 b: the stop says the words of the plan before its last sentence)
    expect(L.renderStopSays({ next: 'node tools/handoff.mjs setup', why: 'the build in this clone is not made' })).toBe(`Its line is not the next one now: the build in this clone is not made. ${mends430('node tools/handoff.mjs setup')}${STATUS}`)
    expect(L.renderStopSays({ next: '', why: 'the short test ended in FAIL on this build' })).toBe(`Its line is not the next one now: the short test ended in FAIL on this build. ${STATUS}`)
    expect(L.renderStopSays(L.statusPlan({ ...base, ended: passed, job: stopped, renderWhy: why }))).toBe(`Its line would be refused now and would draw nothing: ${why}. ${TABLE}. ${STATUS}`)
    expect(L.renderStopSays(L.statusPlan({ ...base, ended: passed, job: stopped, packWhy: 'the pack is off' }))).toBe(`Its line would be refused now and would draw nothing: the pack is off. ${L.PACK_STOP}. ${STATUS}`)
    // the reader's case by function: a PASS of the render on record and the build of another engine
    const rendered = { ...passed, render: at410('PASS', 4, { pack: HERE410 }) }
    expect(L.renderStopNext({ ...base, engineBuilt: 'f'.repeat(16), ended: rendered }).endsWith(`. ${STATUS}`)).toBe(true)
    expect(L.renderStopNext({ ...base, ended: rendered })).toBe('')
    expect(L.withStopRow(rendered, 'render', E410, HERE410).render).toMatchObject({ state: 'FAIL', died: true, engineHash: E410, pack: HERE410 })
    expect(L.withStopRow(rendered, 'render', E410, HERE410).test).toEqual(rendered.test)
  })

  it.skipIf(process.platform !== 'linux')('9 d, command line: the status asks the guard of the render. After a test that passed on what this machine says now it names the render line; another driver, another Chrome, another card, another stamp, a test with no mark, no test, a small run with no sound and a stamp that is not released are each said in the words of the render line, with no render line; the look writes nothing', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      const { identity } = await passedTest410(root, H)
      const test = readJson(path.join(H, 'test.json'))
      const again = (more: Record<string, unknown>) => fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ ...test, ...more }))
      const BUILD = "the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: "
      const holds = (why: string, switches = SMALL410) => {
        const before = fs.readdirSync(H).sort()
        const said = line410(root, 'status', [], switches)
        expect(said.code, why).toBe(0)
        expect(said.out, why).toContain(`WHERE THE WORK STANDS: render. the render line would be refused now and would draw nothing: ${why}. ${TABLE}\n`)
        expect(said.out, why).toContain('NEXT LINE: none')
        expect(said.out, why).not.toContain('NEXT LINE: node tools/handoff.mjs render')
        expect(fs.readdirSync(H).filter((n) => n !== 'report-status.txt').sort(), why).toEqual(before.filter((n) => n !== 'report-status.txt'))
      }
      expect(line410(root, 'status', [], SMALL410).out).toContain('NEXT LINE: node tools/handoff.mjs render')
      again({ identity: { ...identity, driver: 'another driver' } })
      holds(`${BUILD}the card's driver is now ${identity.driver}, and the test passed on another driver`)
      again({ identity: { ...identity, chrome: '1.2.3.4' } })
      holds(`${BUILD}Chrome is now ${identity.chrome}, and the test passed on 1.2.3.4`)
      again({ identity: { ...identity, renderer: 'another card' } })
      holds(`${BUILD}the graphics card the page draws on is now ${identity.renderer}, and the test passed on another card`)
      again({ identity: { ...identity, stamp: '0'.repeat(16) } })
      holds(`${BUILD}the stamp's references and floors is now ${identity.stamp}, and the test passed on ${'0'.repeat(16)}`)
      again({ identity: undefined })
      holds(A.NO_IDENTITY)
      fs.rmSync(path.join(H, 'test.json'))
      holds('the short test has not been run on this machine. Run step 1 first')
      again({})
      // a small run without its made up sound, and a line that is not the tool's own small run: the stamp is not released
      holds("a small run of the tool's own tests needs its made up sound", 'fast-watch,linux,small,software')
      holds(L.renderRefusals({ stamp: readJson(path.join(root, 'render', 'STAMP.json')), engineHash: E410, doctor: { pass: true }, test: { pass: true, engineHash: E410 }, sound: [], freeGb: 1000, needGb: 1 })[0].replace(/[.\s]+$/, ''), 'fast-watch')
      expect(line410(root, 'status', [], SMALL410).out).toContain('NEXT LINE: node tools/handoff.mjs render')
    } finally {
      sweep410(root)
    }
  }, 480000)

  it('9 e, one place: the render asks the guard first and is refused by it, the stop and the status ask it only where the plan names the render line and no work is alive, and the file says the case', () => {
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const full = work.slice(work.indexOf('export async function fullRender(ctx)'))
    expect(full.indexOf('const guarded = await renderGuard(ctx, { see: () => doctor(ctx) })')).toBeGreaterThan(0)
    expect(full.indexOf('if (guarded.why) return fail(guarded.why, guarded.more)')).toBeGreaterThan(full.indexOf('const guarded = await renderGuard('))
    // the render holds none of these refusals itself any more
    for (const own of ['L.renderRefusals(', 'A.identityDiff(', 'A.NO_IDENTITY', 'P.openHeld(']) expect(full.slice(0, full.indexOf('export function renderHistory(')).includes(own), own).toBe(false)
    expect(work).toContain('const g = await renderGuard(quiet, { see: (mode) => lookBeforeRender(quiet, mode), look: true })')
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain("if (plan.next === SAME_LINE('render') && !live) {")
    // (order 423 c: through the one place that says the wait of a look that did not come about)
    expect(tool).toContain("const looked = await L.askRenderGuard(async (look) => (await import(\'./lib/handoff-work.mjs\')).renderWouldRefuse({ H: dir, T: L.testSwitches(process.env[L.TEST_VARIABLE]), look }))")
    expect(tool).toContain('const asked = as ? L.withStopRow(ended, as.cmd, engineHere, stamp?.opening?.files ?? null) : ended')
    const flat = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8').replace(/\s+/g, ' ')
    expect(flat).toContain("whether a yes of Brandon's for the short test that passed here is on record, whether the tools the doctor asks for are there, and whether the stamp, the card that draws, its driver, Chrome, the final mixes and the room on the drive are what the line needs. Where one of them says no, the sentence says `Its line is not the next one` or `Its line would be refused now`")
    expect(flat).toContain('The status line asks the same before it names the render line, and it names the line that comes next as the rule above says.')
    expect(guideCommands(fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')).size).toBe(27)
  })
})

describe('order 410, SHOULD 3: the approve line asks the guard of the render before a yes is recorded', () => {
  const WIN = process.platform === 'win32'
  // the approve line runs the doctor, which loads the page of the build: so the road by the command line needs the
  // build of this engine in this clone (step 1.3 makes it). Where there is none, the test of the source below holds alone.
  const built = () => {
    try {
      return readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
    } catch {
      return false
    }
  }

  it.skipIf(WIN || process.platform !== 'linux' || !built())('S3, command line: a short test that passed, then a manifest on disk that is not the one the stamp names, then the approve line with a yes, twice: FAIL and exit 1 both times in the words of the render line, no yes and no asked line on record, and no render line named', async () => {
    const { root, H } = scratch410({ ended: { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) } })
    try {
      fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true })
      for (const n of ['dist', 'public', 'assets-full']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
      // the report of the test and its film, as a yes names them by their sha256
      write410(path.join(H, 'report-test.txt'), 'the report of the short test\n')
      const film = path.join(H, 'test', 'the-test-film.mp4')
      write410(film, 'the test film')
      await passedTest410(root, H, { testFilm: { file: film, sha256: sha256(fs.readFileSync(film)) }, longRun: [] }, { yes: false })
      const manifest = path.join(root, 'render', 'opening-pack', 'manifest.json')
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
      // the first line, and the same line once more, as a line that is new since the test asks for it
      for (const n of [1, 2]) {
        const said = line410(root, 'approve', ['render', 'yes', 'the', 'full', 'render', 'may', 'start'], SMALL410)
        expect(said.code, `line ${n}`).toBe(1)
        expect(said.last, `line ${n}`).toMatch(/^FAIL: the render line would be refused now and would draw nothing: the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. /)
        expect(said.last.slice(-`. ${L.PACK_STOP}. No yes is recorded`.length), `line ${n}`).toBe(`. ${L.PACK_STOP}. No yes is recorded`)
        expect(said.out, `line ${n}`).not.toContain('node tools/handoff.mjs render')
        expect(fs.existsSync(path.join(H, A.APPROVAL_FILES.render)), `line ${n}`).toBe(false)
        expect(fs.existsSync(path.join(H, A.APPROVAL_FILES.asked)), `line ${n}`).toBe(false)
      }
    } finally {
      sweep410(root)
    }
  }, 600000)

  it('S3, the source: the approve line asks the guard after its own doctor and its own questions, hands it what that doctor said, and writes nothing of a yes before it', () => {
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const approve = work.slice(work.indexOf('async function approveRender(ctx, words) {'), work.indexOf('async function approveUpload(ctx, words) {'))
    const ask = 'const guard = await renderGuard(ctx, { see: async () => doc, look: true })'
    expect(approve.split(ask).length - 1).toBe(1)
    expect(approve).toContain("if (guard.why) return fail(`the render line would be refused now and would draw nothing: ${String(guard.said).trim().replace(/[.\\s]+$/, '')}. ${none}`)")
    expect(approve.indexOf('const doc = await doctor(ctx)')).toBeLessThan(approve.indexOf(ask))
    for (const write of ['writeJson(askedFile,', 'writeJson(path.join(ctx.H, A.APPROVAL_FILES.render)', 'Next: node tools/handoff.mjs render']) {
      expect(approve.indexOf(write), write).toBeGreaterThan(approve.indexOf(ask))
      expect(approve.split(write).length - 1, write).toBe(1)
    }
    // the guard holds the pack on disk to the pack the stamp names, in the words of the render line
    const guard = work.slice(work.indexOf('export async function renderGuard('), work.indexOf('export async function renderWouldRefuse('))
    expect(guard).toContain('const heldPack = await P.openHeld(PACK_DIR, { named: stamp.opening?.files, where: short(PACK_DIR) })')
    expect(guard).toContain("`${heldPack.why}. ${L.PACK_STOP}`")
  })
})

describe('order 410, point 2 e: the first words of the refusal name what changed since the test: the build, the opening pack, or both', () => {
  const ACT = "changed since the test: run step 1's test again, give Brandon its report, stop"
  const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
  const OTHER = { ...HERE410, 'manifest.json': SHA('e') }

  it('2 e, command line: a short test that passed with another opening pack, and the render next: the status says that the opening pack changed and not the build; with another driver too it names both; with the driver alone it names the build', async () => {
    const { root, H } = scratch410({ ended: { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) } })
    try {
      write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
      const { identity } = await passedTest410(root, H)
      const test = readJson(path.join(H, 'test.json'))
      const pack = `the opening pack is now ${Pack.packShort(HERE410)}, and the test passed on ${Pack.packShort(OTHER)}`
      const driver = `the card's driver is now ${identity.driver}, and the test passed on another driver`
      const cases: [Record<string, string>, string][] = [
        [{ pack: Pack.packMark(OTHER) }, `the opening pack ${ACT}. What changed: ${pack}`],
        [{ pack: Pack.packMark(OTHER), driver: 'another driver' }, `the build and the opening pack ${ACT}. What changed: ${driver}; ${pack}`],
        [{ driver: 'another driver' }, `the build ${ACT}. What changed: ${driver}`],
      ]
      for (const [other, why] of cases) {
        fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ ...test, identity: { ...identity, ...other } }))
        const said = line410(root, 'status', [], SMALL410)
        expect(said.code, why).toBe(0)
        expect(said.out, why).toContain(`WHERE THE WORK STANDS: render. the render line would be refused now and would draw nothing: ${why}. ${TABLE}\n`)
        expect(said.out, why).toContain('NEXT LINE: none')
      }
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('2 e, the words: one list of what differs gives one beginning, and a list with no pack in it says the build as before', () => {
    const stampOf = (files: Record<string, string>) => ({ references: [{ what: 'film-b', frame: 120, sha256: SHA('1') }], floors: { psnrWhole: 38 }, opening: { files } })
    const of = (files: Record<string, string>, more = {}) => A.identityOf({ engineHash: E410, stamp: stampOf(files), calibration: SHA('c'), renderer: 'a card', driver: '1', chrome: '2', ...more })
    const pack = `the opening pack is now ${Pack.packShort(HERE410)}, and the test passed on ${Pack.packShort(OTHER)}`
    expect(A.BUILD_CHANGED).toBe(`the build ${ACT}`)
    expect(A.PACK_CHANGED).toBe(`the opening pack ${ACT}`)
    expect(A.BOTH_CHANGED).toBe(`the build and the opening pack ${ACT}`)
    expect(A.buildChanged(A.identityDiff(of(OTHER), of(HERE410)))).toBe(`${A.PACK_CHANGED}. What changed: ${pack}`)
    expect(A.buildChanged(A.identityDiff(of(OTHER), of(HERE410, { chrome: '3' })))).toBe(`${A.BOTH_CHANGED}. What changed: Chrome is now 3, and the test passed on 2; ${pack}`)
    expect(A.buildChanged(A.identityDiff(of(HERE410), of(HERE410, { chrome: '3' })))).toBe(`${A.BUILD_CHANGED}. What changed: Chrome is now 3, and the test passed on 2`)
    // every key of the mark but the pack is the build
    for (const [key, value] of Object.entries({ engineHash: 'f'.repeat(16), stamp: '0'.repeat(16), calibration: SHA('d'), renderer: 'another card', driver: '9', chrome: '9' })) {
      expect(A.changedHead(A.identityDiff(of(HERE410), { ...of(HERE410), [key]: value })), key).toBe(A.BUILD_CHANGED)
    }
    // the lists that are made by hand in the tool name no pack: a mix, a calibration picture, a driver
    expect(A.changedHead(['a final mix that the test found is not that mix now (x)'])).toBe(A.BUILD_CHANGED)
    // a test whose record names no build at all keeps the older words
    expect(A.NO_IDENTITY.startsWith(`${A.BUILD_CHANGED}. `)).toBe(true)
  })

  it('2 e, the file: each table that names the sentence of the build names the two other beginnings in a row of its own, with the same act, and no command is added', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const rows = guide.split('\n').filter((l) => l.startsWith('| `the opening pack changed since the test: run step 1\'s test again, give Brandon its report, stop`, or the same sentence with the first words `the build and the opening pack changed since the test`'))
    expect(rows).toHaveLength(2)
    for (const r of rows) expect(r).toContain('| the same: run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop')
    const lines = guide.split('\n')
    const builds = lines.map((l, n) => (l.startsWith("| `the build changed since the test: run step 1's test again, give Brandon its report, stop`") ? n : -1)).filter((n) => n >= 0)
    expect(builds).toHaveLength(2)
    for (const n of builds) expect(lines[n + 1]).toBe(rows[builds.indexOf(n)])
    expect(guideCommands(guide).size).toBe(27)
  })
})

describe('order 410, MUST 10 with SHOULD 2: the file gives one instruction for a stopped render, and says of a pull only what is measured', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const flat = guide.replace(/\s+/g, ' ')
  const lines = guide.split('\n')

  it('M10, the file, as order 414 b rules it: the row of the render in the table of stops and the row of the stopped render in 2.2 hold no instruction of their own for a stop: the one rule above the table names the three ways a stop of the render ends; no row tells a stopped render to run the same line again and no more', () => {
    const word = lines.filter((l) => l.startsWith('| `render` | '))
    expect(word).toHaveLength(1)
    expect(word[0]).toBe('| `render` | `node tools/handoff.mjs render` | a second stop in a row with no more frames done since the stop before. The tool measures that itself at every stop: it counts what lies on disk for this render, the frames of the finished chunks and the whole frames in work that the next start keeps. A frame that was written just before the work was ended is counted too. Where the tool cannot count at a stop, that stop is not the last one | a row of 2.2 says stop |')
    const row = lines.filter((l) => l.startsWith('| `"render" was stopped before it ended`'))
    expect(row).toHaveLength(1)
    expect(row[0]).toBe('| `"render" was stopped before it ended` (sleep, a restart, a closed window) | a stop: "Stop and recovery, one rule" is the whole rule for it |')
    expect(guide).not.toContain('| run the same line again. It carries on from the last finished frames.')
    // (order 414 b) the rule is said once above the table, every row of a stop in the steps calls that place the whole rule, and the stop of the watch points to it
    expect(flat).toContain('The rule is said here and at no other place of this file. After a stop, read the last sentence of the stop and run the line it names, and no other. That sentence ends in one of three ways:')
    expect(flat.split('"Stop and recovery, one rule" is the whole rule for it').length - 1).toBe(4)
    expect(flat).toContain('It is a stop like every other: it is counted, nothing finished is lost, and the rule above holds for it.')
    expect(flat).not.toContain('For each word this table is the whole rule')
    // the row says what the tool says: the three ends a stop of the render can have
    const on = { cmd: 'render', how: 'gone' as const, line: 'node tools/handoff.mjs render' }
    expect(A.stopVerdict({ ...on, stops: 1 }).why.endsWith('Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render')).toBe(true)
    expect(A.stopVerdict({ ...on, stops: 1, next: `Its line would be refused now and would draw nothing. ${L.STATUS_SAYS}` }).why.endsWith(': node tools/handoff.mjs status')).toBe(true)
    expect(A.stopVerdict({ ...on, stops: 2, made: false }).why.endsWith('Do not run the line again: stop and give Brandon the report')).toBe(true)
    const three = lines.filter((l) => /^\| `(Run the same line again|Run the status line, which says|Do not run the line again: stop and give Brandon the report)/.test(l))
    expect(three).toHaveLength(3)
    for (const end of ['`Run the same line again` and the line of the word', '`' + L.STATUS_SAYS + '`', '`Do not run the line again: stop and give Brandon the report`']) expect(three.join('\n'), end).toContain(end)
    expect(guideCommands(guide).size).toBe(27)
  })

  it('S2, the file, as order 414 e rules it: where the stamp names another opening pack than the film was tested or rendered with, the file says that, and names a pull as one example and not as the usual case', () => {
    expect(guide).not.toContain('A pull brought a new opening pack')
    expect(guide).not.toContain('(a pull came in between)')
    expect(flat).toContain('The film here was tested or rendered with another opening pack than the stamp names now. That is what the tool measured: the two differ. It does not measure why, and names no cause. A pull that brought another pack is one example of how that can come about, and not the only way. That is no failure.')
    expect(flat).toContain('whether the build and the opening pack are still the ones of the short test (the tool measures whether they differ; it does not measure why, and names no cause), whether the pack on disk may be used')
    // the tool itself names no cause where it says that the pack is another one
    for (const f of ['handoff.mjs', 'handoff-work.mjs', 'handoff-approve.mjs']) expect(fs.readFileSync(rel('tools', 'lib', f), 'utf8'), f).not.toMatch(/a pull (brought|came)/i)
  })
})

describe('order 410, MUST 4: the frames a render has done count the PNGs kept in work, so that a stop is held against the true count of the stop before', () => {
  const FORMAT = { width: 96, height: 54 }
  const pad6 = (i: number) => String(i).padStart(6, '0')
  /** A PNG as the film tool's own check reads it: the eight bytes of the head, the size, and the eight bytes of the end. */
  const png = (width: number, height: number) => {
    const b = Buffer.alloc(96)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
    b.writeUInt32BE(13, 8)
    b.write('IHDR', 12, 'latin1')
    b.writeUInt32BE(width, 16)
    b.writeUInt32BE(height, 20)
    Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]).copy(b, 88)
    return b
  }
  const lay = (folder: string, index: number, { bytes = png(FORMAT.width, FORMAT.height), side = { index, samples: 4, sha256: 'a'.repeat(64) } as object | null } = {}) => {
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, `${pad6(index)}.png`), bytes)
    if (side) fs.writeFileSync(path.join(folder, `${pad6(index)}.json`), JSON.stringify(side))
  }
  const CHUNK = { first: 12, last: 23 }
  const line = (frame: number) => filmToolLine({ chunk: CHUNK, frame, seconds: 3.2, left: CHUNK.last - frame, average: 3.2, samples: 4, samplesLeft: 4 * (CHUNK.last - frame), perSample: 0.8 })
  const RENDER = { cmd: 'render', how: 'gone' as const, line: 'node tools/handoff.mjs render' }

  it('4 a, the files: a PNG in work counts where the film\'s tool keeps it, by that tool\'s own check of a PNG and the same reading of its record, and nowhere else', async () => {
    const { pngOk } = await import('../tools/lib/frames.mjs')
    const folder = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sg-410-m4-')), 'frames-000012-000023')
    try {
      const kept = (engine = true) => Work.keptPngs({ folder, chunk: CHUNK, engine, format: FORMAT, pngOk })
      expect(kept()).toEqual([])
      for (const i of [12, 13, 14]) lay(folder, i)
      expect(kept()).toEqual([12, 13, 14])
      // what the film's tool draws again is not counted: a PNG cut short, one of another size, one with no record, one
      // whose record is of another frame, one with no SHA-256, and a frame of the engine with no count of samples
      lay(folder, 15, { bytes: png(FORMAT.width, FORMAT.height).subarray(0, 60) })
      lay(folder, 16, { bytes: png(FORMAT.width, FORMAT.height).subarray(0, 80) })
      lay(folder, 17, { bytes: png(FORMAT.width * 2, FORMAT.height * 2) })
      lay(folder, 18, { side: null })
      lay(folder, 19, { side: { index: 18, samples: 4, sha256: 'a'.repeat(64) } })
      lay(folder, 20, { side: { index: 20, samples: 4 } })
      lay(folder, 21, { side: { index: 21, sha256: 'a'.repeat(64) } })
      fs.writeFileSync(path.join(folder, '000022.json'), '{ not json')
      fs.writeFileSync(path.join(folder, '000022.png'), png(FORMAT.width, FORMAT.height))
      // a frame of another chunk that lies in this folder is not this chunk's
      lay(folder, 24)
      expect(kept()).toEqual([12, 13, 14])
      // the opening has no samples: its PNG with its own record is kept
      expect(kept(false)).toEqual([12, 13, 14, 21])
      // the reading is the film tool's own: the two lines of tools/master.mjs it mirrors stand as they were read
      const master = fs.readFileSync(rel('tools', 'master.mjs'), 'utf8')
      expect(master).toContain("if (!pngOk(f, ctx.format)) return null")
      expect(master).toContain("return typeof side.sha256 === 'string' && side.index === index && (!ctx.engine || Number.isInteger(side.samples)) ? { file: f, ...side } : null")
      expect(master).toContain('frames were on disk and were not rendered again')
    } finally {
      fs.rmSync(path.dirname(folder), { recursive: true, force: true })
    }
  })

  it('4 b, the stop: 12 frames in a finished chunk and 3 drawn, a stop, a start that keeps the 3 and draws 1, a stop: 16 against 15, more frames were done, and the sentence carries on; counted by chunks and lines alone it was 13 against 15 and the end of the render', async () => {
    const { pngOk } = await import('../tools/lib/frames.mjs')
    const folder = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sg-410-m4-')), 'frames-000012-000023')
    try {
      const start = () => Work.framesCounter({ finished: () => 12, kept: () => Work.keptPngs({ folder, chunk: CHUNK, engine: true, format: FORMAT, pngOk }).map((i: number) => `film-b/${i}`) })
      // the first start: nothing lies in work; the film's tool draws three frames and says a line for each
      const first = start()
      expect([first.done(), first.kept()]).toEqual([12, 0])
      for (const i of [12, 13, 14]) {
        lay(folder, i)
        expect(first.line('film-b', line(i))).toBe(true)
      }
      expect(first.line('film-b', 'chunk 000012-000023: 3 of its 12 frames were on disk and were not rendered again')).toBe(false)
      expect([first.done(), first.beyondChunks()]).toEqual([15, 3])
      const stopOne = A.stopVerdict({ ...RENDER, stops: 1, made: first.done() > 0 })
      expect(stopOne.again).toBe(true)
      const doneBefore = first.done()

      // the second start: the three PNGs are kept with no line, one more frame is drawn, then the stop
      const second = start()
      expect([second.done(), second.kept()]).toEqual([15, 3])
      lay(folder, 15)
      expect(second.line('film-b', line(15))).toBe(true)
      expect(second.done()).toBe(16)
      const stopTwo = A.stopVerdict({ ...RENDER, stops: 2, made: second.done() > doneBefore })
      expect(stopTwo.again).toBe(true)
      expect(stopTwo.why.endsWith('Nothing finished is lost. Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render')).toBe(true)
      expect(stopTwo.why).not.toContain('no more frames were done since the stop before')
      // the count before this mend, finished chunks and the lines of this start alone: 13, and the render ended there
      const before = A.stopVerdict({ ...RENDER, stops: 2, made: 12 + 1 > doneBefore })
      expect(before.again).toBe(false)
      expect(before.why).toContain('This is stop 2 in a row, and no more frames were done since the stop before')

      // a third start that draws nothing more is the end: 16 against 16
      const third = start()
      expect(third.done()).toBe(16)
      expect(A.stopVerdict({ ...RENDER, stops: 3, made: third.done() > second.done() }).again).toBe(false)
      // a kept PNG that the film's tool draws again after all is counted once, and a frame of another part is its own
      expect(third.line('film-b', line(14))).toBe(true)
      expect(third.done()).toBe(16)
      expect(third.line('loop', line(14))).toBe(true)
      expect(third.done()).toBe(17)
      // with two processes the lines carry the number of the process in front
      expect(third.line('film-b', `[2] ${line(16)}`)).toBe(true)
      expect(third.done()).toBe(18)
      // read again after a chunk is finished: its frames count once, as the chunk
      fs.rmSync(folder, { recursive: true, force: true })
      const whole = Work.framesCounter({ finished: () => 24, kept: () => Work.keptPngs({ folder, chunk: CHUNK, engine: true, format: FORMAT, pngOk }).map((i: number) => `film-b/${i}`) })
      expect([whole.done(), whole.kept(), whole.beyondChunks()]).toEqual([24, 0, 0])
    } finally {
      fs.rmSync(path.dirname(folder), { recursive: true, force: true })
    }
  })

  it('4 c, the source: the render counts by that one counter, reads it again after the frames of another card are deleted and before the film\'s tool starts, and the stop counts what lies on disk by the function the render counts by (order 418 a) and compares its number with the one of the stop before', () => {
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const render = work.slice(work.indexOf('export async function fullRender('))
    expect(render.length).toBeGreaterThan(1000)
    expect(render).toContain("const { pngOk } = await import('./frames.mjs')")
    expect(render).toContain('const count = framesCounter(framesLying({ parts, mode, done, pngOk }))')
    expect(render).toContain('ctx.framesLying = () => lyingCount(framesLying({ parts, mode, done, pngOk }))')
    const lying = work.slice(work.indexOf('function framesLying('), work.indexOf('export async function renderGuard('))
    expect(lying).toContain("for (const i of keptPngs({ folder: framesFolder(mode, p.what, c), chunk: c, engine: p.what !== 'opening', format: mode.format, pngOk })) out.push(`${p.what}/${i}`)")
    expect(lying).toContain('const lying = framesLying({ parts: renderParts(stamp, mode), mode, done: (what, c) => judge(what, c).why === \'\', pngOk })')
    expect(render).toContain('const doneNow = Math.min(total, count.done())')
    expect(render).toContain('if (count.line(part.what, l)) drawn.session++')
    expect(render).not.toContain('inBatch')
    const deleted = render.indexOf('writeJson(ledgerFile(ctx), ledger)\n      }\n')
    const read = render.indexOf('count.read()', deleted)
    const started = render.indexOf("const r = await runTool(ctx, 'master.mjs', args,", deleted)
    expect(deleted).toBeGreaterThan(0)
    expect(read).toBeGreaterThan(deleted)
    expect(started).toBeGreaterThan(read)
    // and once more when the batch has ended, where its frames lie in finished chunks
    expect(render.indexOf('count.read()', started)).toBeGreaterThan(started)
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain('const done = await framesAtStop(cmd, lying)')
    expect(tool).toContain("const n = lying ? lying() : await (await import('./lib/handoff-work.mjs')).framesOnDisk({ H, T: L.testSwitches(process.env[L.TEST_VARIABLE]) }, cmd)")
    expect(tool).toContain("const noMore = typeof done === 'number' && typeof job.doneBefore === 'number' && done <= job.doneBefore")
    expect(tool).toContain('made: !noMore')
    expect(tool).toContain('doneBefore: done ?? job.doneBefore ?? null')
    expect(tool).not.toContain('beat.framesDone')
  })
})

describe('order 413, b: a line that is refused before any work leaves the printed lines of the run before it as they were, also where a file of the tool cannot be put at its path', () => {
  const NO_PACKAGES = 'the packages are not installed yet. Run this line first: node tools/handoff.mjs setup'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const EARLIER = 'the first line the short test that passed printed\nits last line\n'
  const WRONG_PACK = /^FAIL: the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. Nothing was drawn and nothing was compared/
  /** The reader's case: a short test that passed and printed, and a manifest on disk that is not the one the stamp names. */
  const wrongPack = () => {
    const made = scratch410({ ended: passed })
    write410(path.join(made.H, 'test.json'), JSON.stringify({ pass: true, why: 'the short test passed', pack: HERE410, command: 'test' }, null, 2) + '\n')
    write410(path.join(made.H, 'report-test.txt'), 'the report of the short test that passed\n')
    write410(path.join(made.H, 'job-test.out'), EARLIER)
    const manifest = path.join(made.root, 'render', 'opening-pack', 'manifest.json')
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
    return made
  }
  const KEPT = ['test.json', 'report-test.txt', 'ended.json', 'job-test.out']
  const isFolder = (f: string) => fs.existsSync(f) && fs.lstatSync(f).isDirectory()

  it('413 b 1, command line, the word test, which works in the background, with a folder at job-test-before.out: FAIL and exit 1, and job-test.out is the same by sha256, by size and by time, as are the record, the report and the row; the lines of the refusal lie in job-test-refused.out', () => {
    const { root, H } = wrongPack()
    try {
      fs.mkdirSync(path.join(H, 'job-test-before.out'))
      const before = facts410(H, KEPT)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK)
      expect(said.last).not.toContain('could not be kept')
      expect(facts410(H, KEPT)).toEqual(before)
      expect(fs.statSync(path.join(H, 'job-test.out')).size).toBe(Buffer.byteLength(EARLIER))
      expect(fs.readFileSync(path.join(H, 'job-test.out'), 'utf8')).toBe(EARLIER)
      // the folder is not touched, the lines of the refusal have a file of their own name, and no file of a run at work is left
      expect(isFolder(path.join(H, 'job-test-before.out'))).toBe(true)
      expect(fs.readdirSync(path.join(H, 'job-test-before.out'))).toEqual([])
      expect(fs.lstatSync(path.join(H, 'job-test-refused.out')).isFile()).toBe(true)
      expect(fs.existsSync(path.join(H, 'job-test-now.out'))).toBe(false)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, out: 'job-test-refused.out' })
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      expect(said.out).not.toContain('the first line the short test that passed printed')
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('413 b 2, command line, the word test with a folder at job-test-refused.out: job-test.out is the same by sha256, by size and by time and no bytes lie under another name; the FAIL sentence, the report and the record of the refusal say that its lines could not be kept there and, by order 419 d, that it printed no line of its own, so that no file is named for them; with the folder gone the same line keeps them there', () => {
    const { root, H } = wrongPack()
    try {
      const slot = path.join(H, 'job-test-refused.out')
      const now = path.join(H, 'job-test-now.out')
      fs.mkdirSync(slot)
      const before = facts410(H, KEPT)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK)
      expect(facts410(H, KEPT)).toEqual(before)
      expect(fs.statSync(path.join(H, 'job-test.out')).size).toBe(Buffer.byteLength(EARLIER))
      expect(fs.existsSync(path.join(H, 'job-test-before.out'))).toBe(false)
      const told = ` (The printed lines of this refusal could not be kept at ${slot}: a folder lies at that path. The refusal printed no line of its own before this sentence, so no file is named for them)`
      expect(said.last.slice(-told.length)).toBe(told)
      // the folder is as it was, no empty file is left for lines that were not printed, and the records and the report say the same words
      expect(isFolder(slot)).toBe(true)
      expect(fs.readdirSync(slot)).toEqual([])
      expect(fs.existsSync(now)).toBe(false)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, lines: 'this run printed no line of its own' })
      expect('out' in readJson(path.join(H, 'job.json'))).toBe(false)
      expect(readJson(path.join(H, 'refused.json')).test.why.slice(-told.length + 1)).toBe(told.slice(1))
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      expect(said.out).not.toContain('the first line the short test that passed printed')
      // the folder is taken away and the same line is run again: the lines of the refusal are kept under their name
      fs.rmdirSync(slot)
      const again = line410(root, 'test')
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(WRONG_PACK)
      expect(again.last).not.toContain('could not be kept')
      expect(fs.lstatSync(slot).isFile()).toBe(true)
      expect(fs.existsSync(now)).toBe(false)
      expect(readJson(path.join(H, 'job.json')).out).toBe('job-test-refused.out')
      expect(facts410(H, KEPT)).toEqual(before)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('413 b 3, command line, the word deliver, which does not work in the background, with folders at job-deliver-before.out and job-deliver-refused.out: FAIL and exit 1, and a file job-deliver.out, the record, the report and the row are the same by sha256, by size and by time', () => {
    const { root, H } = scratch410({ packages: false, ended: { ...passed, render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: at410('PASS', 6, { pack: HERE410 }) } })
    try {
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, why: 'the four files and the report are in a folder', files: [], pack: HERE410, command: 'deliver' }, null, 2) + '\n')
      write410(path.join(H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      write410(path.join(H, 'job-deliver.out'), EARLIER)
      for (const n of ['job-deliver-before.out', 'job-deliver-refused.out']) fs.mkdirSync(path.join(H, n))
      const kept = ['deliver.json', 'report-deliver.txt', 'ended.json', 'job-deliver.out']
      const before = facts410(H, kept)
      const said = line410(root, 'deliver')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: ${NO_PACKAGES}`)
      expect(facts410(H, kept)).toEqual(before)
      expect(fs.statSync(path.join(H, 'job-deliver.out')).size).toBe(Buffer.byteLength(EARLIER))
      for (const n of ['job-deliver-before.out', 'job-deliver-refused.out']) expect(fs.readdirSync(path.join(H, n)), n).toEqual([])
      expect(fs.existsSync(path.join(H, 'job-deliver-now.out'))).toBe(false)
      expect(lastLineOf(path.join(H, 'report-deliver-refused.txt'))).toBe(said.last)
    } finally {
      sweep410(root)
    }
  }, 120000)

  // the stand-in is timed for the machines of the tool's own tests, as in the tests of order 396
  it.skipIf(process.platform === 'win32')('413 b 4, command line: work that is stopped and work that ends well each leave their lines in job-<word>.out and no file of a run at work; a refusal after them leaves those bytes alone, also with a folder at the path of its own lines', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-413-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    const H = path.join(root, 'out', 'work', 'handoff')
    const out = path.join(H, 'job-still-test.out')
    const now = path.join(H, 'job-still-test-now.out')
    const STARTED = 'the stand-in tool is started (frame); work that has not moved for 3 s is ended'
    try {
      // a tool that stops answering: the work is stopped, and its lines are in job-still-test.out
      const stopped = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain('it stood still')
      expect(fs.readFileSync(out, 'utf8').split('\n')[0]).toBe(STARTED)
      expect(fs.existsSync(now)).toBe(false)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'stopped', stops: 1 })
      expect('out' in readJson(path.join(H, 'job.json'))).toBe(false)
      expect(stopped.out).toContain(STARTED)
      // the same line carries on and ends well: its lines take the place of the lines of the stopped work
      let on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      if (on.code === 3) on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(on.code, on.out).toBe(0)
      expect(on.last).toBe('PASS: the stand-in tool ended well, and its 4 frames are in out/work/handoff/still-test')
      expect(fs.readFileSync(out, 'utf8').split('\n')[0]).toBe(STARTED)
      expect(fs.existsSync(now)).toBe(false)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'done', verdict: 'PASS' })
      expect('out' in readJson(path.join(H, 'job.json'))).toBe(false)
      // the word without the switches of the tests is refused: once plainly, once with a folder at the path of its lines
      const kept = ['job-still-test.out', 'report-still-test.txt', 'ended.json']
      const before = facts410(H, kept)
      const size = fs.statSync(out).size
      const NOT_A_WORD = '"still-test" is a word of the tool\'s own tests and does nothing without their switches'
      const refused = line410(root, 'still-test')
      expect(refused.code, refused.out).toBe(1)
      expect(refused.last).toBe(`FAIL: ${NOT_A_WORD}`)
      expect(facts410(H, kept)).toEqual(before)
      expect(fs.statSync(out).size).toBe(size)
      expect(fs.lstatSync(path.join(H, 'job-still-test-refused.out')).isFile()).toBe(true)
      expect(fs.existsSync(now)).toBe(false)
      fs.rmSync(path.join(H, 'job-still-test-refused.out'))
      fs.mkdirSync(path.join(H, 'job-still-test-refused.out'))
      const blocked = line410(root, 'still-test')
      expect(blocked.code, blocked.out).toBe(1)
      expect(facts410(H, kept)).toEqual(before)
      expect(fs.statSync(out).size).toBe(size)
      expect(blocked.last).toBe(`FAIL: ${NOT_A_WORD} (The printed lines of this refusal could not be kept at ${path.join(H, 'job-still-test-refused.out')}: a folder lies at that path. The refusal printed no line of its own before this sentence, so no file is named for them)`)
      expect(fs.existsSync(now)).toBe(false)
    } finally {
      sweep410(root)
    }
  }, 240000)
})

/**
 * Order 413, c, d and e: a delivery on the command line, as an agent runs it. The clone of the test holds a check
 * that passed for four small files, the Desktop is a folder of the test (the home of the line), and the line runs
 * with the switches of the tool's own small run. `hold` makes the copies to that Desktop fail from the given copy
 * on as a file does that another program holds open, through a file that node loads before the tool (the tool
 * itself has no switch for it); `drop` puts a file of another origin into the Desktop folder after the given copy;
 * `fill` puts a file at a given name of the Desktop folder after the given copy, with the bytes of a guest or with
 * the bytes of the file named by `from` (order 419 c); `atReport` puts a file of another origin into the folder as
 * the report on the Desktop is written (order 419 c Two); `change` changes a copy at that moment, after the tool
 * read it back: it grows, gets another time of change, or is taken away (order 422 point 3, the reader's line 57);
 * `swap` moves the folder away after the given copy and puts an empty folder, or a link to the folder named by
 * `to`, at its path (the reader's line 54).
 */
const delivery413 = (ended: Record<string, unknown> = {}) => {
  const all = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), ...ended }
  const { root, H } = scratch410({ ended: all })
  const home = path.join(fs.realpathSync(root), 'home')
  const desktop = path.join(home, 'Desktop')
  fs.mkdirSync(desktop, { recursive: true })
  const { width, height } = Work.modeOf({ T: { small: true } }, Work.loadCfg()).format
  const folder = path.join(desktop, L.deliveryFolder(true))
  const made = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(root, 'made', `${kind}.bin`), `the ${kind} that was checked`)))
  write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: true, pack: HERE410, files: Object.fromEntries(made.map((f) => [f.kind, f])), rows: [{ check: 'the four files', found: 'as the check made them', wanted: 'the same', pass: true }] }))
  const names = L.KINDS.map((kind: string) => L.deliveryName(kind, width, height)) as string[]
  const preload = write410(
    path.join(root, 'before-the-tool.cjs'),
    [
      "const fs = require('node:fs')",
      "const path = require('node:path')",
      'const real = fs.copyFileSync',
      'let copies = 0',
      'fs.copyFileSync = function (from, to, mode) {',
      '  if (!String(to).startsWith(process.env.TEST_DESKTOP)) return real.call(fs, from, to, mode)',
      '  copies += 1',
      "  if (process.env.TEST_HOLD_FROM && copies >= Number(process.env.TEST_HOLD_FROM)) throw Object.assign(new Error('EBUSY: resource busy or locked, copyfile'), { code: 'EBUSY' })",
      '  const done = real.call(fs, from, to, mode)',
      "  if (process.env.TEST_DROP_AFTER && copies === Number(process.env.TEST_DROP_AFTER)) fs.writeFileSync(path.join(path.dirname(String(to)), 'Guest.txt'), 'a file of a guest')",
      "  if (process.env.TEST_SWAP_AFTER && copies === Number(process.env.TEST_SWAP_AFTER)) {",
      '    const dir = path.dirname(String(to))',
      "    fs.renameSync(dir, dir + ' moved away')",
      "    if (process.env.TEST_SWAP_TO) fs.symlinkSync(process.env.TEST_SWAP_TO, dir, 'dir')",
      '    else fs.mkdirSync(dir)',
      '  }',
      "  if (process.env.TEST_FILL_AFTER && copies === Number(process.env.TEST_FILL_AFTER)) fs.writeFileSync(path.join(path.dirname(String(to)), process.env.TEST_FILL_NAME), process.env.TEST_FILL_FROM ? fs.readFileSync(process.env.TEST_FILL_FROM) : 'a file of a guest')",
      '  return done',
      '}',
      'const write = fs.writeFileSync',
      'fs.writeFileSync = function (to, ...rest) {',
      '  const done = write.call(fs, to, ...rest)',
      "  if (process.env.TEST_DROP_AT_REPORT && String(to).startsWith(process.env.TEST_DESKTOP) && String(to).endsWith('Render Report.txt')) write.call(fs, path.join(path.dirname(String(to)), 'Guest.txt'), 'a file of a guest')",
      "  if (process.env.TEST_CHANGE_AT_REPORT && String(to).startsWith(process.env.TEST_DESKTOP) && String(to).endsWith('Render Report.txt')) {",
      "    const [how, name] = process.env.TEST_CHANGE_AT_REPORT.split('|')",
      '    const copy = path.join(path.dirname(String(to)), name)',
      "    if (how === 'grows') fs.appendFileSync(copy, ' and more')",
      "    else if (how === 'time') fs.utimesSync(copy, new Date(1000000000000), new Date(1000000000000))",
      '    else fs.rmSync(copy)',
      '  }',
      '  return done',
      '}',
    ].join('\n') + '\n',
  )
  /** The deliver line. `hold`: the copy to the Desktop from which on a program holds the file. `drop`: the copy after which a file of a guest appears. `fill`: the copy after which a file comes to a name of the folder. `atReport`: a file of a guest appears as the report is written. `change`: a copy is changed as the report is written. `swap`: the copy after which the folder is moved away and another folder or a link lies at its path. */
  const line = ({ hold = 0, drop = 0, fill = null as null | { after: number; name: string; from?: string }, atReport = false, change = null as null | { how: 'grows' | 'time' | 'gone'; name: string }, swap = null as null | { after: number; to?: string } } = {}) =>
    line410(root, 'deliver', [], 'fast-watch,linux,small', {
      HOME: home,
      USERPROFILE: home,
      NODE_OPTIONS: `--require ${preload}`,
      TEST_DESKTOP: desktop,
      TEST_HOLD_FROM: hold ? String(hold) : '',
      TEST_DROP_AFTER: drop ? String(drop) : '',
      TEST_FILL_AFTER: fill ? String(fill.after) : '',
      TEST_FILL_NAME: fill?.name ?? '',
      TEST_FILL_FROM: fill?.from ?? '',
      TEST_DROP_AT_REPORT: atReport ? '1' : '',
      TEST_CHANGE_AT_REPORT: change ? `${change.how}|${change.name}` : '',
      TEST_SWAP_AFTER: swap ? String(swap.after) : '',
      TEST_SWAP_TO: swap?.to ?? '',
    })
  return { root, H, home, desktop, folder, names, made, line }
}

// The Desktop of these lines is the folder Desktop in a home of the test. On Windows the Desktop is not read from the
// home (tests of order 410, SHOULD 1), so these tests are skipped there: they would write to the Desktop of the machine
describe('order 413, c: the record of a delivery that passed is never replaced unless its bytes lie safe at the path the sentence names', () => {
  const passedBefore = (folder: string) => JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: [], small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', command: 'deliver' }, null, 2) + '\n'
  /** Every path of a .json file a sentence names. */
  const jsonPaths = (said: string) => said.match(/[^\s"]+\.json/g) ?? []
  const shaOr = (f: string) => (fs.existsSync(f) && fs.lstatSync(f).isFile() ? L.sha256File(f) : 'not a file')

  it.skipIf(process.platform === 'win32')('413 c 1, command line: a delivery that passed, a folder at the path of the aside, and a program that holds the second copy: the bytes of the record that passed are on disk at a path the sentence names, the same by sha256; the line is refused before any copy, nothing is on the Desktop, and no record changes', () => {
    const d = delivery413({ deliver: at410('PASS', 6, { pack: HERE410 }) })
    try {
      const record = path.join(d.H, 'deliver.json')
      const aside = path.join(d.H, 'deliver-passed-before.json')
      write410(record, passedBefore(d.folder))
      write410(path.join(d.H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      const earlier = L.sha256File(record)
      fs.mkdirSync(aside)
      const kept = ['deliver.json', 'report-deliver.txt', 'ended.json']
      const before = facts410(d.H, kept)
      const said = d.line({ hold: 2 })
      expect(said.code, said.out).toBe(1)
      // the reader's measure: the record that passed lies at a path the sentence names, byte for byte
      expect(jsonPaths(said.last).map(shaOr)).toContain(earlier)
      expect(said.last).toBe(`FAIL: nothing is delivered, and nothing on the Desktop and no record is changed: the record of the delivery that passed here before this one stays at ${record}. It must lie safe at ${aside} before a new delivery begins, and it could not be put there: a folder lies at that path. Brandon moves or renames what lies at ${aside}, then the same line is run again`)
      expect(facts410(d.H, kept)).toEqual(before)
      expect(fs.existsSync(d.folder)).toBe(false)
      expect(fs.readdirSync(d.desktop)).toEqual([])
      expect(fs.readdirSync(aside)).toEqual([])
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
      // the file has a row for these words, and the row says who moves what lies there
      const row = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8').split('\n').filter((l) => l.includes('no record is changed'))
      expect(row).toHaveLength(1)
      const words = row[0].match(/^\| `(.+?) \.\.\.` \| /)?.[1] ?? 'no words'
      expect(said.last.startsWith(`FAIL: ${words} `)).toBe(true)
      expect(row[0]).toContain('Do not delete, rename, or move what lies there yourself. When he writes that he has moved or renamed it, run the same line again, once |')
    } finally {
      sweep410(d.root)
    }
  }, 120000)

  it.skipIf(process.platform === 'win32')('413 c 2, command line: with nothing at the path of the aside the same hold stays a FAIL, and its sentence says "is kept at" of a file that is the record that passed by its sha256; a second hold in a row names it too, a refusal in between leaves it, and a delivery that passes takes it away and makes none again', () => {
    const d = delivery413({ deliver: at410('PASS', 6, { pack: HERE410 }) })
    try {
      const record = path.join(d.H, 'deliver.json')
      const aside = path.join(d.H, 'deliver-passed-before.json')
      write410(record, passedBefore(d.folder))
      const earlier = L.sha256File(record)
      const KEPT_AT = `. The record of the delivery that passed here before this one is kept at ${aside}`
      const first = d.line({ hold: 2 })
      expect(first.code, first.out).toBe(1)
      expect(first.last).toBe(`FAIL: ${L.heldSentence(d.names[1])}${KEPT_AT}`)
      expect(jsonPaths(first.last).map(shaOr)).toEqual([earlier])
      expect(readJson(record)).toMatchObject({ pass: false, passedBefore: { file: aside, sha256: earlier } })
      expect(fs.readdirSync(d.folder)).toEqual([d.names[0]])
      // held again, at the next copy: the record aside is the one that passed, still
      const second = d.line({ hold: 2 })
      expect(second.code, second.out).toBe(1)
      expect(second.last).toBe(`FAIL: ${L.heldSentence(d.names[2])}${KEPT_AT}`)
      expect(shaOr(aside)).toBe(earlier)
      // a refusal in between (a file of a guest in the folder) leaves the record aside where it lies
      fs.writeFileSync(path.join(d.folder, 'Guest.txt'), 'a file of a guest')
      const refused = d.line()
      expect(refused.code, refused.out).toBe(1)
      expect(refused.last).toContain('left the Desktop folder alone at')
      expect(shaOr(aside)).toBe(earlier)
      fs.rmSync(path.join(d.folder, 'Guest.txt'))
      // the program is closed: the delivery passes, and the record aside is not needed any more
      const third = d.line()
      expect(third.code, third.out).toBe(0)
      expect(third.last).toContain('PASS: the four files and the report are in')
      expect(fs.existsSync(aside)).toBe(false)
      expect(readJson(record)).toMatchObject({ pass: true })
      // the same line once more passes again, and leaves no record aside
      const fourth = d.line()
      expect(fourth.code, fourth.out).toBe(0)
      expect(fs.existsSync(aside)).toBe(false)
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('413 c 3: a folder at the path of the aside where no delivery passed before is not in the way and is left as it is: the delivery passes', () => {
    const d = delivery413()
    try {
      const aside = path.join(d.H, 'deliver-passed-before.json')
      fs.mkdirSync(aside)
      const said = d.line()
      expect(said.code, said.out).toBe(0)
      expect(said.last).toContain('PASS: the four files and the report are in')
      expect(fs.readdirSync(aside)).toEqual([])
    } finally {
      sweep410(d.root)
    }
  }, 120000)
})

describe('order 413, d: where the record of a delivery does not name its opening pack, the refusal for the Desktop folder says so, and does not say that the film With Prompt is out of date', () => {
  const TIME = '2026-11-29T05:00:00.000Z'

  it.skipIf(process.platform === 'win32')('413 d 1, command line: the record of a delivery that passed names the folder and no opening pack. With exactly its files there the sentence says that the record does not name the pack and that the tool does not know whether the film With Prompt is of the pack of this clone; with a file of another origin beside them it says what the record names; the folder is never touched', () => {
    // the row of the delivery names no pack either, as a record of an older tool does not
    const { root, H } = scratch410({ ended: { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: { ...at410('PASS', 0), time: TIME } } })
    try {
      const home = path.join(root, 'home')
      const { width, height } = Work.modeOf({ T: {} }, Work.loadCfg()).format
      const folder = path.join(home, 'Desktop', L.deliveryFolder(false))
      const nameOf = (kind: string) => L.deliveryName(kind, width, height)
      const report = path.join(folder, `${L.TITLE} - Render Report.txt`)
      // what the line would deliver: a film A of other bytes than the one in the folder
      const made = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(root, 'made', `${kind}.bin`), kind === 'film-a' ? 'film A, as the check of this clone passed it' : `the ${kind} of the earlier delivery`)))
      write410(path.join(H, 'check.json'), JSON.stringify({ pass: true, small: false, pack: HERE410, files: Object.fromEntries(made.map((f) => [f.kind, f])) }))
      const named = L.KINDS.map((kind: string) => ({ kind, file: path.join(folder, nameOf(kind)), bytes: `the ${kind} of the earlier delivery`.length, sha256: sha256(`the ${kind} of the earlier delivery`) }))
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: named, report, reportSha256: sha256('the report of the earlier delivery'), small: false, time: TIME }, null, 2) + '\n')
      for (const kind of L.KINDS) write410(path.join(folder, nameOf(kind)), `the ${kind} of the earlier delivery`)
      write410(report, 'the report of the earlier delivery')
      const all = () => {
        const out: Record<string, string> = {}
        for (const n of fs.readdirSync(folder).sort()) out[n] = `${L.sha256File(path.join(folder, n))} ${fs.statSync(path.join(folder, n)).mtimeMs}`
        return out
      }
      const kept = ['deliver.json', 'ended.json']
      const records = facts410(H, kept)
      const deliver = () => line410(root, 'deliver', [], 'fast-watch', { HOME: home })
      // 1. exactly the files of the record: whose they are is measured, the pack they were made with is not
      let before = all()
      let said = deliver()
      expect(said.code, said.out).toBe(1)
      expect(said.out).not.toContain('out of date')
      expect(said.out).not.toContain('an opening pack its record does not name')
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: ${nameOf('film-a')}. These are the files of your delivery of ${TIME}. Its record does not name the opening pack they were made with, so the tool does not know whether the film With Prompt among them is of the pack this clone names now (${Pack.packShort(HERE410)}). Move or rename this folder yourself and tell me, then I run the same line again.`)
      expect(all()).toEqual(before)
      // 2. a file of another origin beside them: what the record names, and not whose files these are
      write410(path.join(folder, 'Someone else.txt'), 'not a film')
      before = all()
      said = deliver()
      expect(said.code, said.out).toBe(1)
      expect(said.out).not.toContain('out of date')
      expect(said.out).not.toContain('an opening pack its record does not name')
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${folder}. It contains other or changed files: Someone else.txt. The record of your delivery of ${TIME} names this folder. It does not name the opening pack that delivery was made with, and the opening pack of this clone is ${Pack.packShort(HERE410)} now. The folder does not hold exactly the files that record names, each by its name and SHA-256, so the tool does not say whose files these are`)
      expect(all()).toEqual(before)
      // both are refusals: the record of the delivery that passed and its row are as they were, and no copy of it lies aside
      expect(facts410(H, kept)).toEqual(records)
      expect(fs.existsSync(path.join(H, 'deliver-passed-before.json'))).toBe(false)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('413 d 2, the file: the row of that sentence says of the pack what the sentence says: another pack where the record names one, not known where it names none', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const row = guide.split('\n').find((l) => l.startsWith('| `left the Desktop folder alone at ... It contains other or changed files: ...` |')) ?? ''
    expect(row).toContain('Where it then names the opening pack they were made with, that is another pack than this clone names now. Where it says `Its record does not name the opening pack they were made with`, the tool does not know whether the film With Prompt among them is of the pack this clone names. Give Brandon that part word for word. When he writes that he has moved or renamed the folder himself, run the same line again, once.')
    expect(row).not.toContain('and they were made with another opening pack')
    // the words the row quotes are the words the tool says
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('`. These are the files of your delivery${of}. Its record does not name the opening pack they were made with, so the tool does not know whether the film With Prompt among them is of the pack this clone names now (${here}). ${MOVE}`')
    expect(guideCommands(guide).size).toBe(27)
  })
})

describe('order 413, e: where a file that is not the tool\'s appears after the copies began, the sentence does not say that the folder was left alone', () => {
  const passedBefore = (folder: string) => JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: [], small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', command: 'deliver' }, null, 2) + '\n'

  it.skipIf(process.platform === 'win32')('413 e 1, command line: a file of a guest appears in the Desktop folder after the second copy. The sentence names the copies this run put there, says that they stay and that nothing was deleted, names the file that appeared, and says what is done next; the records and the report of the run before stay as they were. With that file taken out the same line passes: it copies none of the copies again and writes the report', () => {
    const d = delivery413({ deliver: at410('PASS', 6, { pack: HERE410 }) })
    try {
      const record = path.join(d.H, 'deliver.json')
      write410(record, passedBefore(d.folder))
      write410(path.join(d.H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      const kept = ['deliver.json', 'report-deliver.txt', 'ended.json']
      const before = facts410(d.H, kept)
      const said = d.line({ drop: 2 })
      expect(said.code, said.out).toBe(1)
      expect(said.out).not.toContain('left the Desktop folder alone')
      expect(said.last).toBe(
        `FAIL: stopped in the middle of the delivery to ${d.folder}: after the copies of this run began, the folder held what this run did not put there: Guest.txt. This run put these files there: ${d.names.join(', ')}. They stay as they are, and nothing was deleted. No record of the tool was changed, and this run wrote no report there. Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. Brandon takes that file out of the folder himself, then the same line is run again: it holds each copy that lies there against the checked file, copies none of them again, and writes the report`,
      )
      // MEASURED: what the sentence says of the folder and of the records
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, 'Guest.txt'].sort())
      for (const [i, name] of d.names.entries()) expect(L.sha256File(path.join(d.folder, name))).toBe(d.made[i].sha256)
      expect(fs.readFileSync(path.join(d.folder, 'Guest.txt'), 'utf8')).toBe('a file of a guest')
      expect(facts410(d.H, kept)).toEqual(before)
      // order 422 (the reader's line 65, three): the record kept aside stays until a new PASS is recorded. A refusal
      // records no PASS, so the copy lies there still, and it is the record that passed by its sha256
      expect(lies419(path.join(d.H, 'deliver-passed-before.json'))).toMatch(/^a file /)
      expect(L.sha256File(path.join(d.H, 'deliver-passed-before.json'))).toBe(L.sha256File(record))
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
      // what the next delivery line does with the copies that lie there: Brandon took the file out
      fs.rmSync(path.join(d.folder, 'Guest.txt'))
      const copies = facts410(d.folder, d.names)
      const next = d.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
      expect(next.out).not.toContain('copying ')
      expect(facts410(d.folder, d.names)).toEqual(copies)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, `${L.TITLE} - Render Report.txt`].sort())
      expect(readJson(record)).toMatchObject({ pass: true, folder: d.folder })
      // the PASS is recorded: the record kept aside is taken away after it
      expect(lies419(path.join(d.H, 'deliver-passed-before.json'))).toBe('nothing')
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it('413 e 2, the file: it has a row for these words, and the row says what stays and who takes the file out', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const rows = guide.split('\n').filter((l) => l.startsWith('| `stopped in the middle of the delivery to ...` |'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('Those copies stay, nothing was deleted, and no record of the tool was changed.')
    expect(rows[0]).toContain('Do not delete, rename, or replace anything in the folder. When he writes that he has taken that file out of the folder himself, run the same line again, once')
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('why: `stopped in the middle of the delivery to ${folder}: after the copies of this run began, ${found}. This run put these files there: ${put.join(\', \')}. They stay as they are, and nothing was deleted.')
    expect(guideCommands(guide).size).toBe(27)
  })
})

/**
 * Order 414 a: files that node loads before the tool, each a stand-in for one thing of the machine. The tool itself
 * has no switch for any of them. `noFfmpeg`: ffmpeg and ffprobe do not run. `noProfile`: the folder of Chrome's
 * profile is refused when Playwright makes it, after it has made its folder for artifacts. `noAnswer`: Chrome
 * opens, and then no page comes and it does not close when asked.
 */
const standIn414 = (root: string, which: 'noFfmpeg' | 'noProfile' | 'noAnswer') => {
  const lines = {
    noFfmpeg: [
      "const cp = require('node:child_process')",
      "const path = require('node:path')",
      'const real = cp.spawnSync',
      'cp.spawnSync = function (file, ...rest) {',
      "  if (/^ff(mpeg|probe)(\\.exe)?$/.test(path.basename(String(file)))) return { pid: 0, status: null, signal: null, output: [null, '', ''], stdout: '', stderr: '', error: Object.assign(new Error('spawnSync ' + file + ' ENOENT'), { code: 'ENOENT' }) }",
      '  return real.call(this, file, ...rest)',
      '}',
      "require('node:module').syncBuiltinESMExports()",
    ],
    noProfile: [
      "const fs = require('node:fs')",
      'const real = fs.promises.mkdtemp',
      'fs.promises.mkdtemp = async function (prefix, ...rest) {',
      "  if (String(prefix).includes('playwright_chromiumdev_profile-')) throw Object.assign(new Error(\"EACCES: permission denied, mkdtemp '\" + prefix + \"XXXXXX'\"), { code: 'EACCES' })",
      '  return real.call(this, prefix, ...rest)',
      '}',
    ],
    noAnswer: [
      "const { chromium } = require(require.resolve('playwright-core', { paths: [process.cwd()] }))",
      'const real = chromium.launch',
      'chromium.launch = async function (...args) {',
      '  const browser = await real.apply(this, args)',
      '  browser.newPage = () => new Promise(() => {})',
      '  browser.close = () => new Promise(() => {})',
      '  return browser',
      '}',
    ],
  }[which]
  return { NODE_OPTIONS: `--require ${write410(path.join(root, `stand-in-${which}.cjs`), lines.join('\n') + '\n')}` }
}

describe('order 414, a: the status and the last sentence of a stop say only what was looked at', () => {
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const STATUS = 'Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status'
  const RENDER = 'node tools/handoff.mjs render'
  const ASKS = 'That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing'
  const AGAIN = `Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: ${RENDER}`
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const LINUX = process.platform === 'linux'

  it.skipIf(!LINUX)('414 a 1, command line: ffmpeg does not run on this machine and a render is found gone: the stop names the status line, the status names no line and says what the doctor says, and the render line run all the same is refused in those words', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const env = standIn414(root, 'noFfmpeg')
      killed410(H)
      const said = line410(root, 'render', [], SMALL410, env)
      expect(said.code).toBe(1)
      // order 423 b: the stop itself says the cause the plan knows and what mends it, in the words of the status:
      // the tool that is missing, the line that installs it and the doctor after it. Its last sentence is the status line
      const DOCTOR = 'the doctor does not pass on this machine now: ffmpeg is missing. Install it with this line, then run the doctor again: '
      const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
      expect(said.last.startsWith(`FAIL: ${GONE}. Nothing finished is lost. Its line would be refused now and would draw nothing: ${DOCTOR}`)).toBe(true)
      const line = said.last.slice(said.last.indexOf(DOCTOR) + DOCTOR.length, said.last.lastIndexOf(`. ${TABLE}. ${STATUS}`))
      expect(line).toMatch(/^\S.*\bffmpeg\b/)
      expect(said.last.endsWith(`${DOCTOR}${line}. ${TABLE}. ${STATUS}`)).toBe(true)
      expect(said.out).not.toContain('it carries on')
      const after = line410(root, 'status', [], SMALL410, env)
      expect(after.code).toBe(0)
      expect(after.out).toContain('NEXT LINE: none')
      expect(after.out).not.toContain(`NEXT LINE: ${RENDER}`)
      // the stop and the status say the same of the same records
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${stopCause423(after.last)}. ${stopMends430(after.last)}${STATUS}`)
      expect(after.last).toContain(`render: "render" was stopped before it ended, and its line would be refused now and would draw nothing: ${DOCTOR}`)
      expect(after.last.endsWith('Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report. Next line: none')).toBe(true)
      // the same records with ffmpeg there: the status names the render line, and says what it cannot know without a picture
      const there = line410(root, 'status', [], SMALL410)
      expect(there.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(there.last).toContain(`. ${ASKS}. If it stops a second time at the same place, stop and report. Next line: ${RENDER}`)
      expect(there.out).not.toContain('it carries on')
      // the render line itself, run all the same without ffmpeg, is refused in the doctor's words
      let more = line410(root, 'render', [], SMALL410, env)
      for (let n = 0; n < 8 && more.code === 3; n++) more = line410(root, 'render', [], SMALL410, env)
      expect(more.code).toBe(1)
      expect(more.last).toContain(`FAIL: the full render is refused: ${DOCTOR}`)
      expect(fs.existsSync(path.join(root, 'out', 'master'))).toBe(false)
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 a 2, command line: a test that passed is on record and no yes of Brandon for it: the status names no line and says what 2.2 asks for, a stop of the render names the status line, and with the yes on record both name the render line and say that it asks the machine again', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H, {}, { yes: false })
      const NO_YES = 'no yes of Brandon for the short test that passed here last and for its report is on record, so the render line is not the next one: it would be refused and would draw nothing. Do what 2.2 says: give Brandon the whole report of that test and ask him. Only when he has written in the chat that the full render may start, copy his words into this line and run it, and after it the render line: node tools/handoff.mjs approve render <his words>'
      const none = line410(root, 'status', [], SMALL410)
      expect(none.code).toBe(0)
      expect(none.out).toContain('NEXT LINE: none')
      expect(none.out).not.toContain(`NEXT LINE: ${RENDER}`)
      expect(none.last).toBe(`PASS: this is the clone of the film, at ${fs.realpathSync(root)}. step 2.2: the short test passed on this build, and ${NO_YES}. Next line: none`)
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410)
      expect(stop.code).toBe(1)
      // order 423 b: the stop itself says the cause and the step of the yes with its line, in the words of the status
      expect(stop.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. Its line is not the next one now: ${NO_YES}. ${STATUS}`)
      const after = line410(root, 'status', [], SMALL410)
      expect(after.out).toContain('NEXT LINE: none')
      expect(after.last).toContain(`render: "render" was stopped before it ended, and its line is not the next one now: ${NO_YES}. Next line: none`)
      // the same records with the yes on record: the stop and the status name the render line
      yes410(H, readJson(path.join(H, 'test.json')).time)
      const yes = line410(root, 'status', [], SMALL410)
      expect(yes.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(yes.last).toContain(`render: "render" was stopped before it ended (sleep, a restart, a closed window). Nothing finished is lost, and by the records its line is the next one. ${ASKS}. If it stops a second time at the same place, stop and report. Next line: ${RENDER}`)
      expect(yes.out).not.toContain('it carries on')
      const { root: r2, H: h2 } = scratch410({ ended: passed })
      try {
        begun(h2)
        await passedTest410(r2, h2)
        killed410(h2)
        const named = line410(r2, 'render', [], SMALL410)
        expect(named.code).toBe(1)
        expect(named.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${AGAIN}`)
        expect(named.out).not.toContain('it carries on')
      } finally {
        sweep410(r2)
      }
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 a 3, command line: Chrome cannot be opened for the look (the folder of its profile is refused): the status says exactly that with the reason and how long it waited, names the render line by the records, and no folder of that Chrome is left; the stop says the same', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = path.join(root, 'temp')
      fs.mkdirSync(temp)
      const env = { ...standIn414(root, 'noProfile'), TMPDIR: temp }
      const said = line410(root, 'status', [], SMALL410, env)
      expect(said.code).toBe(0)
      expect(said.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(said.out).not.toContain('NEXT LINE: none')
      const NOT = /This status could not look at everything the render line asks before it draws: Chrome could not be opened to ask which card draws \(browserType\.launch: EACCES: permission denied, mkdtemp '[^']+playwright_chromiumdev_profile-XXXXXX'\); the look waited (\d+\.\d) s\. So the render line is named by the records alone, and what could not be looked at is not known\. /
      expect(said.last).toMatch(NOT)
      expect(said.last).toContain(`the full render was begun here and has not ended. Nothing finished is lost, and by the records its line is the next one. This status could not look`)
      expect(said.last.endsWith(`. ${ASKS}. Next line: ${RENDER}`)).toBe(true)
      expect(said.out).not.toContain('would be refused')
      // MEASURED by the list of files: nothing of that Chrome is left in the folder for temporary files
      expect(fs.readdirSync(temp)).toEqual([])
      // the stop of a render says the same before it names the render line by the records
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410, env)
      expect(stop.code).toBe(1)
      expect(stop.last.startsWith(`FAIL: ${GONE}. Nothing finished is lost. The tool could not look at everything the render line asks before it draws: Chrome could not be opened to ask which card draws (browserType.launch: EACCES: permission denied, mkdtemp `)).toBe(true)
      expect(stop.last.endsWith(`So what could not be looked at is not known, and the render line is named by the records alone. ${AGAIN}`)).toBe(true)
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 a 4, command line: Chrome opens for the look and answers nothing: the status says that it did not answer within 30 s, names the render line by the records, ends in under 60 s, and leaves no process and no folder of that Chrome, MEASURED by the list of processes and the list of files', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const env = { ...process.env, HANDOFF_TEST: SMALL410, ...standIn414(root, 'noAnswer'), TMPDIR: temp }
      // the processes whose command line names the folder for temporary files of this line, alive or ended and not yet taken
      const ofLook = () => fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
        try {
          return fs.readFileSync(`/proc/${n}/cmdline`, 'utf8').includes(temp)
        } catch {
          return false
        }
      }).map(Number)
      const seen = new Set<number>()
      const inTemp = new Set<string>()
      const { spawn } = await import('node:child_process')
      const t0 = Date.now()
      const child = spawn(process.execPath, [path.join(root, 'tools', 'handoff.mjs'), 'status'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (out += d))
      const watch = setInterval(() => {
        for (const pid of ofLook()) seen.add(pid)
        for (const n of fs.readdirSync(temp)) inTemp.add(n)
      }, 250)
      const code: number | null = await new Promise((done) => child.on('close', done))
      clearInterval(watch)
      const seconds = (Date.now() - t0) / 1000
      expect(code).toBe(0)
      expect(seconds).toBeLessThan(60)
      const last = out.trim().split('\n').at(-1) ?? ''
      expect(out).toContain(`NEXT LINE: ${RENDER}`)
      expect(last).toMatch(/This status could not look at everything the render line asks before it draws: Chrome did not answer within 30 s on an empty page; the look waited 3\d\.\d s, then ended that Chrome \(\d+ process(es)? by (its|their) numbers?\) and took its folder away\. So the render line is named by the records alone, and what could not be looked at is not known\. /)
      expect(last.endsWith(`. ${ASKS}. Next line: ${RENDER}`)).toBe(true)
      // the watch saw that Chrome and its folder while the line waited, so the two lists below measure something
      expect(seen.size).toBeGreaterThan(0)
      expect([...inTemp].some((n) => n.startsWith('snow-globe-look-'))).toBe(true)
      // MEASURED by the list of processes: none of them is there any more, neither alive nor ended and not yet taken
      for (let n = 0; n < 40 && [...seen].some((pid) => fs.existsSync(`/proc/${pid}`)); n++) await new Promise((r) => setTimeout(r, 250))
      expect([...seen].filter((pid) => fs.existsSync(`/proc/${pid}`))).toEqual([])
      expect(ofLook()).toEqual([])
      // MEASURED by the list of files: nothing is left in the folder for temporary files of that line
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('414 a 5, the plan and the stop: no sentence that names the render line says as a fact that it carries on; no yes on record, a look that did not come about and a guard that threw are each said as what they are', () => {
    const base = { packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null }
    const stopped = { cmd: 'render', state: 'stopped', alive: false, stops: 1, final: false }
    const OTHER = { ...HERE410, 'manifest.json': SHA('e') }
    const cases = [
      { ...base, ended: passed },
      { ...base, ended: passed, job: stopped },
      { ...base, ended: { ...passed, render: at410('FAIL', 4, { died: true, pack: HERE410 }) } },
      { ...base, renderBegun: false, yes: true, ended: passed },
      { ...base, ended: { ...passed, render: at410('PASS', 2, { pack: OTHER }) } },
      { ...base, ended: { ...passed, test: at410('PASS', 5, { pack: HERE410 }), render: at410('FAIL', 4, { refused: true, pack: HERE410 }) } },
    ]
    for (const o of cases) {
      const plan = L.statusPlan(o)
      expect(plan.next).toBe(RENDER)
      expect(plan.why.endsWith(ASKS) || plan.why.endsWith(`${ASKS}. If it stops a second time at the same place, stop and report`), plan.why).toBe(true)
      expect(plan.why).not.toContain('carries on')
      // no yes on record: no render line, and what 2.2 asks for
      // (a render that was never begun and has no yes is where step 1 ends, in the words that were there before)
      const noYes = L.statusPlan({ ...o, yes: false, noYes: true })
      expect(noYes.next, plan.why).toBe('')
      expect(noYes.why, plan.why).toContain(o.renderBegun ? L.NO_YES : 'Step 1 ends here: give Brandon its report and stop (1.6)')
      // a look that did not come about: the render line by the records, and what could not be looked at
      const not = L.statusPlan({ ...o, notLooked: 'Chrome did not answer within 30 s on an empty page; the look waited 30.0 s' })
      expect(not.next).toBe(RENDER)
      expect(not.notLooked).toBe('Chrome did not answer within 30 s on an empty page; the look waited 30.0 s')
      expect(not.why).toContain(`. ${L.notLookedWords('Chrome did not answer within 30 s on an empty page; the look waited 30.0 s')}. ${ASKS}`)
      expect(L.renderStopSays(not)).toBe(`The tool could not look at everything the render line asks before it draws: Chrome did not answer within 30 s on an empty page; the look waited 30.0 s. So what could not be looked at is not known, and the render line is named by the records alone. ${AGAIN}`)
      expect(L.renderStopSays(plan)).toBe('')
    }
    // the stop of a render: its last words do not say that the line carries on, and a stop of another word says what it said
    const v = A.stopVerdict({ cmd: 'render', stops: 1, how: 'gone', line: RENDER })
    expect(v.why).toBe(`${GONE}. Nothing finished is lost. ${AGAIN}`)
    expect(A.stopVerdict({ cmd: 'test', stops: 1, how: 'gone', line: 'node tools/handoff.mjs test' }).why.endsWith('Nothing finished is lost. Run the same line again and it carries on: node tools/handoff.mjs test')).toBe(true)
    // a stop that was recorded with the older words is said with the new ones
    expect(A.stopSaidNow(`${GONE}. Nothing finished is lost. Run the same line again and it carries on: ${RENDER}`, { line: RENDER, next: '' })).toBe(v.why)
    // one place: the guard's exception is caught with its reason, and the look asks the doctor's first part
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    const plan = tool.slice(tool.indexOf('async function planNow('), tool.indexOf('async function status()'))
    expect(plan).not.toContain('catch {}\n    if (')
    // (order 423 c: at the one place that asks the guard and says the wait; the plan itself catches nothing of it)
    expect(plan).toContain("const looked = await L.askRenderGuard(async (look) => (await import(\'./lib/handoff-work.mjs\')).renderWouldRefuse({ H: dir, T: L.testSwitches(process.env[L.TEST_VARIABLE]), look }))")
    expect(plan.slice(plan.indexOf("if (plan.next === SAME_LINE('render') && !live) {"))).not.toContain('catch')
    const lib = fs.readFileSync(rel('tools', 'lib', 'handoff.mjs'), 'utf8')
    expect(lib).toContain("threw = `the guard of the render could not be asked (${String(/** @type {any} */ (e)?.message ?? e).split('\\n')[0]})`")
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('const g = await renderGuard(quiet, { see: (mode) => lookBeforeRender(quiet, mode), look: true })')
    expect(work).toContain('const doc = await doctor(ctx, { page: false })')
  })

  it.skipIf(!LINUX)('414 a 6, command line: the guard of the render throws (the record of the short test cannot be read as a record): the status says that the guard could not be asked, why, and how long the look waited, and names the render line by the records', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      // a stand-in: the guard throws when it reads the kept calibration record
      const env = { NODE_OPTIONS: `--require ${write410(path.join(root, 'stand-in-throws.cjs'), ["const os = require('node:os')", 'const real = os.cpus', "os.cpus = function () { if (new Error().stack.includes('machineId')) throw new Error('the processors of this machine could not be read'); return real.call(os) }", "require('node:module').syncBuiltinESMExports()"].join('\n') + '\n')}` }
      const said = line410(root, 'status', [], SMALL410, env)
      expect(said.code).toBe(0)
      expect(said.out).toContain(`NEXT LINE: ${RENDER}`)
      // order 423 c: with the wait, measured from the first step of the look to the moment the guard threw
      expect(said.last).toMatch(/This status could not look at everything the render line asks before it draws: the guard of the render could not be asked \(the processors of this machine could not be read\); the look waited \d+\.\d s\. So the render line is named by the records alone, and what could not be looked at is not known\. /)
      expect(said.last.endsWith(`. ${ASKS}. Next line: ${RENDER}`)).toBe(true)
    } finally {
      sweep410(root)
    }
  }, 240000)
})

describe('order 414, c: the first words of the refusal name everything that changed since the test, and the engine is not said before the pack is asked', () => {
  const ACT = "changed since the test: run step 1's test again, give Brandon its report, stop"
  const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
  const REFUSED = 'the full render is refused: '
  const EARLIER = 'd0ce81a8ab4d4654'
  const OTHER = { ...HERE410, 'manifest.json': SHA('e') }
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const render = (root: string) => {
    let said = line410(root, 'render', [], SMALL410)
    for (let n = 0; n < 8 && said.code === 3; n++) said = line410(root, 'render', [], SMALL410)
    return said
  }

  it.skipIf(process.platform !== 'linux')('414 c 1, command line: the pack on disk is the one the stamp names, and the record of the test names the earlier engine and another pack: the render line and the status begin with the words for both and name each; with the earlier engine alone they say the build; with a pack on disk that is not the stamp\'s the pack is said and not the engine', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
      const { identity } = await passedTest410(root, H)
      const test = readJson(path.join(H, 'test.json'))
      const again = (more: Record<string, string>) => fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ ...test, engineHash: EARLIER, identity: { ...identity, engineHash: EARLIER, ...more } }))
      const engine = `the engine is now ${E410}, and the test passed on ${EARLIER}`
      const pack = `the opening pack is now ${Pack.packShort(HERE410)}, and the test passed on ${Pack.packShort(OTHER)}`
      // the reader's case: both changed, and the first words and the part that says what changed name each
      again({ pack: Pack.packMark(OTHER) })
      const both = `the build and the opening pack ${ACT}. What changed: ${engine}; ${pack}`
      const said = line410(root, 'status', [], SMALL410)
      expect(said.code).toBe(0)
      expect(said.out).toContain(`WHERE THE WORK STANDS: render. the render line would be refused now and would draw nothing: ${both}. ${TABLE}\n`)
      expect(said.out).toContain('NEXT LINE: none')
      const line = render(root)
      expect(line.code).toBe(1)
      // (the doctor of the render line loads the page of the build: where this clone has no build, it says so after)
      expect(line.last.startsWith(`FAIL: ${REFUSED}${both}`), line.last).toBe(true)
      expect(fs.existsSync(path.join(root, 'out', 'master'))).toBe(false)
      // the earlier engine alone: the build, in the words that were there before
      again({})
      const alone = render(root)
      expect(alone.code).toBe(1)
      expect(alone.last.startsWith(`FAIL: ${REFUSED}the build ${ACT}. What changed: ${engine}`), alone.last).toBe(true)
      expect(alone.last).not.toContain('the opening pack is now')
      // a pack on disk that is not the one the stamp names: the pack is asked first, and the engine is not said before it
      again({ pack: Pack.packMark(OTHER) })
      const manifest = path.join(root, 'render', 'opening-pack', 'manifest.json')
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
      const disk = render(root)
      expect(disk.code).toBe(1)
      expect(disk.last).toMatch(/^FAIL: the full render is refused: the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. /)
      expect(disk.last).not.toContain('the engine is now')
      expect(disk.last).not.toContain('changed since the test')
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('414 c 2, the list: with a list to fill, what changed since the test by the marks of its record (the engine, a final mix the test found) goes into that list and is not said alone; without one the words are as before', () => {
    const stamp = readJson(rel('render', 'STAMP.json'))
    const o = { stamp, engineHash: stamp.engineHash, doctor: { pass: true }, test: { pass: true, small: true, engineHash: 'f'.repeat(16), machine: 'm1', notReady: [], mixes: [{ ok: true }] }, sound: [], freeGb: 1000, needGb: 1, small: true, machine: 'm1' }
    const engine = `the engine is now ${stamp.engineHash}, and the test passed on ${'f'.repeat(16)}`
    expect(L.renderRefusals(o)).toEqual([`the build ${ACT}. What changed: ${engine}`])
    const since: string[] = []
    expect(L.renderRefusals({ ...o, since })).toEqual([])
    expect(since).toEqual([engine])
    // what else refuses the line is said as before, and the list holds what changed
    const room: string[] = []
    expect(L.renderRefusals({ ...o, freeGb: 10, needGb: 20, since: room })).toEqual(['10 GB of disk is free where the clone is, and the render needs 20 GB'])
    expect(room).toEqual([engine])
    // a final mix that the test found and that is not that mix now
    const gone = [{ ok: false, why: 'the mix of film A is not the one the stamp names' }]
    const same = { ...o, test: { ...o.test, engineHash: stamp.engineHash }, sound: gone }
    const mix = 'a final mix that the test found is not that mix now (the mix of film A is not the one the stamp names)'
    expect(L.renderRefusals(same)).toEqual([`the build ${ACT}. What changed: ${mix}`])
    const mixes: string[] = []
    expect(L.renderRefusals({ ...same, since: mixes })).toEqual([])
    expect(mixes).toEqual([mix])
    // the guard asks the pack before it says what changed: in its source the pack comes before that sentence
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const guard = work.slice(work.indexOf('export async function renderGuard('), work.indexOf('export async function renderWouldRefuse('))
    expect(guard).toContain('if (refusals.length && !since.length) return fail(')
    expect(guard.indexOf('await P.openHeld(')).toBeGreaterThan(0)
    expect(guard.indexOf('await P.openHeld(')).toBeLessThan(guard.indexOf('if (since.length) return sinceSaid('))
    expect(guard.indexOf('await P.openHeld(')).toBeLessThan(guard.indexOf('if (!test.identity && since.length) return sinceSaid('))
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Order 414, b. The file says the rule of a stop once, at one place: after a stop the agent reads the last sentence
// of the stop and runs the line it names and no other. The tests read that rule out of the file (the table of the
// three ways the last sentence of a stop ends, and the lines the status can name) and hold it against what the tool
// prints on the command line in the reader's cases. No line of the tool is changed by this point.
// ---------------------------------------------------------------------------------------------------------------------
describe('order 414, b: the file says the rule of a stop once, at one place, and the rule is what the tool prints', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const flat = guide.replace(/\s+/g, ' ')
  const part = guide.slice(guide.indexOf('### Stop and recovery, one rule'), guide.indexOf('## If you are started in the middle'))
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const LINUX = process.platform === 'linux'
  const cells = (row: string) => row.split('|').slice(1, -1).map((c) => c.trim())

  /** The rule as the file says it: each way the last sentence of a stop ends, and what is done then. */
  const rule = () => {
    const table = part.slice(part.indexOf('| the last sentence of the stop ends with | what you do |'), part.indexOf('| word | its line |'))
    return table
      .split('\n')
      .filter((l) => l.startsWith('| `'))
      .map((l) => {
        const [ends, does] = cells(l)
        const words = /^`([^`]+)`/.exec(ends)?.[1] ?? ''
        return { words, does, kind: words.startsWith('Run the same line again') ? 'same' : words.startsWith('Run the status line') ? 'status' : words.startsWith('Do not run the line again') ? 'none' : '' }
      })
  }
  /**
   * Order 423, d. What a text outside the rule's place may not say, read sentence by sentence. A unit is a row of a
   * table, an item of a list or a paragraph; a row is read as one sentence. The answer names each sentence that
   *   says as a fact that the work goes on;
   *   names a stop or a cut off in a unit that does not name the rule;
   *   tells what to run for it: the sentence that names the stop or the cut off and every one after it, up to the
   *   one that names the rule, and any sentence of such a unit that speaks of the same line run again.
   */
  const notTheRule = (text: string) => {
    const RULE = '"Stop and recovery, one rule"'
    const GOES_ON = /\bwork (still |then )?(goes|carries|keeps|runs|lives) on\b|\bgoes on in the background\b|\bgoes on by itself\b|\bkeeps (on )?(working|drawing|running)\b/i
    const STOP = /\bcut off\b|was stopped before it ended|\bafter a stop\b|\bstopped work\b/i
    const RUN = /\brun\b|\bfollows? it\b|\bcarr(y|ies) on\b/i
    const SAME = /\bsame line (run )?(again|once more)\b|\brun the (very )?same line\b/i
    const found: string[] = []
    const units: string[] = []
    let now: string[] = []
    let fenced = false
    const close = () => {
      if (now.length) units.push(now.join(' ').replace(/\s+/g, ' ').trim())
      now = []
    }
    for (const line of text.split('\n')) {
      if (line.startsWith('```')) {
        close()
        fenced = !fenced
        continue
      }
      if (fenced) continue
      if (!line.trim()) close()
      else if (line.startsWith('|')) {
        close()
        units.push(line.trim())
      } else {
        if (/^(- |\d+\. |#)/.test(line)) close()
        now.push(line)
      }
    }
    close()
    for (const unit of units) {
      const sentences = unit.startsWith('|') ? [unit] : unit.split(/(?<=[.?])\s+(?=[A-Z"`(])/)
      const named = sentences.some((x) => STOP.test(x))
      let open = false
      for (const sentence of sentences) {
        if (GOES_ON.test(sentence)) found.push(`says that the work goes on: ${sentence}`)
        if (STOP.test(sentence)) {
          open = true
          if (!unit.includes(RULE)) found.push(`names a cut off or a stop and not the rule: ${sentence}`)
        }
        const bare = sentence.split(RULE).join('')
        if ((open && RUN.test(bare)) || (named && SAME.test(bare))) found.push(`tells what to run after a cut off or a stop: ${sentence}`)
        if (sentence.includes(RULE)) open = false
      }
    }
    return found
  }
  /**
   * Order 430, e. What no sentence of the file may say of a line that is run again, because the guard of that line
   * may refuse it. The answer names each sentence that
   *   says as a fact that the line carries on, takes up or resumes: a sentence that begins with "Where" names its
   *   condition and is none of these;
   *   says, right behind the words that tell to run the same line again, what the line then does of the work.
   * A unit is a row of a table, an item of a list or a paragraph. What stands between backticks is a sentence of
   * the tool, quoted, and is not read here.
   */
  const ON430 = 'says as a fact that the line carries on'
  const THEN430 = 'says as a fact what the line run again then does'
  const promises430 = (text: string) => {
    const ON = /\bcarries on\b|\b(takes|picks) (it |them )?up\b|\bresumes?\b|\bgoes on (from|where|at)\b/i
    const THEN = /\b[Rr]un the (very )?same line (again|once more)(, once)?[.:] +(It|it|The (same )?line|The work|The render|The tool|The upload|The delivery) (then |only )?(carries|goes|keeps|takes|picks|sends|holds|copies|draws|continues|resumes|starts|encodes|writes|finishes)\b/g
    const found: string[] = []
    const units: string[] = []
    let now: string[] = []
    let fenced = false
    const close = () => {
      if (now.length) units.push(now.join(' ').replace(/\s+/g, ' ').trim())
      now = []
    }
    for (const line of text.split('\n')) {
      if (line.startsWith('```')) {
        close()
        fenced = !fenced
      } else if (fenced) continue
      else if (!line.trim()) close()
      else if (line.startsWith('|')) {
        close()
        units.push(line.trim())
      } else {
        if (/^(- |\d+\. |#)/.test(line)) close()
        now.push(line)
      }
    }
    close()
    for (const unit of units) {
      const bare = unit.replace(/`[^`]*`/g, '``')
      for (const m of bare.matchAll(THEN)) found.push(`${THEN430}: ${m[0]}`)
      for (const sentence of bare.split(/(?<=[.?:|])\s+/)) if (ON.test(sentence) && !/^Where /.test(sentence.trim())) found.push(`${ON430}: ${sentence.trim()}`)
    }
    return found
  }
  /** The lines the file says the status can name after such a stop. */
  const statusCanName = () => {
    const does = rule().find((r) => r.kind === 'status')?.does ?? ''
    const list = /That can be ([^.]+)\./.exec(does)?.[1] ?? ''
    return [...[...list.matchAll(/the (\w+) line/g)].map((m) => `node tools/handoff.mjs ${m[1]}`), ...(/\bor none$/.test(list) ? ['none'] : [])]
  }
  /** What the file says is done after a stop whose last line is `last`: the one row of the rule that fits it. */
  const byTheFile = (last: string) => {
    const rows = rule().filter((r) => r.words && last.includes(r.words))
    expect(rows.map((r) => r.kind), last).toHaveLength(1)
    return rows[0].kind
  }
  /** The stop of a render on the command line and, where its sentence names the status line, the status after it. */
  const stopThenStatus = (root: string, H: string, switches = 'fast-watch', env: Record<string, string> = {}) => {
    const stop = line410(root, 'render', [], switches, env)
    expect(stop.code, stop.out).toBe(1)
    expect(stop.last.startsWith(`FAIL: ${GONE}. `), stop.last).toBe(true)
    const kind = byTheFile(stop.last)
    const status = line410(root, 'status', [], switches, env)
    expect(status.code, status.out).toBe(0)
    const next = /^NEXT LINE: (.*)$/m.exec(status.out)?.[1] ?? ''
    // the status names a line the file says it can name, and where it names none it gives the sentence the file sends to
    if (kind === 'status') expect(statusCanName(), next).toContain(next)
    expect(status.out).toMatch(/^WHERE THE WORK STANDS: \S/m)
    return { stop, kind, status, next, stops: readJson(path.join(H, 'job.json')).stops }
  }

  it('414 b 1, the file: the rule of a stop is said once, the words "once more after each stop" are gone, no sentence says that the status names none wherever the render line would be refused, the part for an agent started in the middle names the render line where the test is current, every other row of a stop points to the one place, and outside that place no sentence says as a fact that the work goes on or tells what to run after a stop or a cut off', () => {
    // once, at one place
    expect(flat.split('After a stop, read the last sentence of the stop and run the line it names, and no other.').length - 1).toBe(1)
    expect(part.replace(/\s+/g, ' ')).toContain('The rule is said here and at no other place of this file. After a stop, read the last sentence of the stop and run the line it names, and no other.')
    expect(rule().map((r) => r.kind)).toEqual(['same', 'status', 'none'])
    expect(rule().map((r) => r.words)).toEqual(['Run the same line again', L.STATUS_SAYS, 'Do not run the line again: stop and give Brandon the report'])
    // the lines the status can name are the ones the plan of the tool can name before a render
    expect(statusCanName()).toEqual(['node tools/handoff.mjs setup', 'node tools/handoff.mjs doctor', 'node tools/handoff.mjs test', 'node tools/handoff.mjs render', 'none'])
    // what the reader faulted: line 124, line 153 and line 171 of the file as it was
    expect(guide).not.toContain('once more after each stop')
    expect(flat).not.toContain('where the line would be refused, it names none')
    expect(flat).not.toContain('Its `NEXT LINE:` is the short test first')
    expect(flat).toContain("It names the short test where the test on record passed with the other pack (1.5 and 1.6 hold, with their stop), and the render line where the short test has passed with the pack of this clone and Brandon's yes for that test is on record (2.2).")
    // every other place that speaks of a stop points to the rule and does not say it again
    const rows = guide.split('\n').filter((l) => /^\| `(FAIL: )?"(setup|test|render|check)" was stopped before it ended`/.test(l))
    expect(rows).toHaveLength(4)
    for (const row of rows) expect(cells(row)[1], row).toBe('a stop: "Stop and recovery, one rule" is the whole rule for it')
    const outside = guide.replace(part, '')
    for (const said of ['If it is stopped a second time', 'run the line the sentence ends with', 'run the same line once more. If it is stopped']) expect(outside, said).not.toContain(said)
    // a word that works inside its line never says that it was stopped: the file has no row for such a sentence
    for (const w of ['doctor', 'approve', 'deliver', 'clean']) expect(guide, w).not.toContain(`"${w}" was stopped before it ended`)
    expect(guide.split('"Stop and recovery, one rule" says what holds for a line that was cut off, and its table has the row of this word').length - 1).toBe(2)
    // order 423, d: the whole file outside the rule's place, sentence by sentence. None says as a fact that the
    // work goes on; and one that names a stop or a cut off stands in a row or a paragraph that names the rule, and
    // tells no line to run
    expect(notTheRule(outside)).toEqual([])
    // the same reading finds the fault in the lines as they stood, each by its own sentence
    const stood = [
      '- Long work (setup, test, render, check, upload) runs in a process of its own. If a line is cut off by a time\n  limit, or the terminal is closed, the work goes on. The same line run again follows it. Nothing is started\n  twice and nothing finished is done again.',
      '| `RUNNING:` | 3 | the work goes on in the background and nothing is wrong | run the very same line again, as often as it takes. Start nothing else in between |',
      'The render was stopped before it ended. Run the same line again, it carries on.',
      'If your command was cut off, run the status line. "Stop and recovery, one rule" holds.',
      'Your command was cut off: "Stop and recovery, one rule" holds. Run the same line again.',
      '7. If your turn ends against your will, nothing is lost: the work goes\n   on, and a new agent comes back to it.',
    ]
    const GOES = 'says that the work goes on'
    const NO_RULE = 'names a cut off or a stop and not the rule'
    const TELLS = 'tells what to run after a cut off or a stop'
    expect(notTheRule(stood.join('\n\n')).map((f) => f.split(': ')[0])).toEqual([GOES, NO_RULE, TELLS, GOES, NO_RULE, TELLS, TELLS, TELLS, GOES])
    expect(notTheRule(stood[0])[2]).toBe(`${TELLS}: The same line run again follows it.`)
    // the lines on long work say what the tool does and point to the rule; the sentence on what is not started
    // twice and not done again stays
    expect(flat).toContain('- Long work (setup, test, render, check, upload) is started in a process of its own, so that a command that is cut off need not end it. What holds after a cut off is said in "Stop and recovery, one rule". Nothing is started twice and nothing finished is done again, but for the chunks 2.2 names: those of another build, and those of the opening where the opening pack of this clone is not the one they were made from.')
    expect(flat).not.toContain('the work goes on. The same line run again follows it')
    // order 430, e: no row and no sentence of the file says as a fact that a line run again carries on, or what it
    // then does of the work. The reader's two rows of the render (Chrome and WebGL), and the two rows this reading
    // found with the same promise: the delivery that was stopped in the middle (2.4) and the upload that did not
    // go through (2.5)
    expect(promises430(guide)).toEqual([])
    const stood430 = [
      '| `the render stopped at ...` with `browser has been closed`, `the browser went away` or `the page crashed or closed` (a Chrome window was closed or Chrome ended) | run the same line again, once. It carries on from the last finished frames, and what was drawn is kept. If it stops a second time with no more frames done in between, stop and report. Change no setting (rule 8) |',
      '| `the render stopped at ...` with `the WebGL context was lost ... (the graphics card dropped the drawing: close other programs that use the card and run the same line again, it carries on where it stopped; if it happens twice in a row, stop and give Brandon the report)` | the card dropped the drawing and the tool refused that frame, which is right. Tell Brandon in the chat that other programs that use the card are best closed; close none yourself and do not wait for his answer. Run the same line again, once. It carries on where it stopped. If it happens twice in a row, stop and give Brandon the report. Change no setting (rule 8) |',
      '| `stopped in the middle of the delivery to ...` | When he writes that he has taken that file out of the folder himself, run the same line again, once: it holds each copy that lies there against the checked file, copies none of them again, and writes the report |',
      '| a file `did not go through`, or GitHub `could not be asked` (the connection dropped) | run the same line again. It sends only what is missing or short. If it fails three times in a row, stop and report |',
    ]
    expect(stood430.map((row) => promises430(row).map((f) => f.split(': ')[0]))).toEqual([[THEN430, ON430], [THEN430, ON430], [THEN430], [THEN430]])
    // the two rows say what to run, and what the tool then does by its own rule: where the guard lets the line
    // through the work takes up what is finished, and where it refuses its sentence says why and rule 5 holds
    const TAKES = 'The line asks this machine again before it draws. Where the machine passes, the work takes up what is finished, and nothing finished is drawn again but for the chunks 2.2 names. Where the machine does not pass, the line refuses with a `FAIL:` that says why and the full render does not start: rule 5 holds for that sentence, and this table has its row'
    const stopped = guide.split('\n').filter((l) => l.startsWith('| `the render stopped at ...` with `'))
    expect(stopped).toHaveLength(2)
    expect(cells(stopped[0])[1]).toBe(`run the same line again, once. ${TAKES}. If the render stops a second time with no more frames done in between, stop and report. Change no setting (rule 8)`)
    expect(cells(stopped[1])[1]).toBe(`the card dropped the drawing and the tool refused that frame, which is right. Tell Brandon in the chat that other programs that use the card are best closed; close none yourself and do not wait for his answer. Run the same line again, once. The words of that sentence on where the line goes on are those of the program that draws, and they hold only where the line is let through. ${TAKES}. If the context is lost twice in a row, stop and give Brandon the report. Change no setting (rule 8)`)
    expect(guideCommands(guide).size).toBe(27)
  })

  it('430 e 1, the tool: the sentence of a render that stopped on a failure of Chrome, of the card or of the program that draws, and the LOOK lines for a restart that Windows waits for and for a machine that cannot be kept awake, do not say as a fact that the line carries on', () => {
    // the LOOK lines, by the function that makes them
    const looks = A.longRunLines({ pendingRestart: 'Windows Update has installed something that needs one', awakeFailed: 'the machine could not be kept awake' })
    expect(looks.map((l: { kind: string }) => l.kind)).toEqual(['restart', 'awake'])
    for (const l of looks) expect(l.text, l.kind).not.toMatch(/carries on|carry on/)
    expect(looks[0].text).toBe('Windows waits for a restart (Windows Update has installed something that needs one). A restart in the middle stops the render. Nothing finished is lost by that, and the sentence of the stop names the line to run then. Restart the machine before the render starts')
    expect(looks[1].text).toBe('the machine could not be kept awake. A machine that goes to sleep stops the render. Nothing finished is lost by that, and the sentence of the stop names the line to run then')
    // the sentence of the render: no line reaches it without a draw, so it is read where the render says it, by the
    // walk of the sources of test 423 b 3, and in the tool's own list of what a line can say after FAIL
    const said = failSites430().filter((x) => x.top === 'fullRender' && x.chunks.some((c) => c.includes('the render stopped at ')))
    expect(said).toHaveLength(1)
    expect(said[0].chunks.join('…')).not.toMatch(/carries on|carry on/)
    expect(said[0].chunks[said[0].chunks.length - 2].endsWith('\nNothing drawn is lost. ')).toBe(true)
    const listed = FAILS.filter((f) => f.line === 'render' && f.says.startsWith('the render stopped at '))
    expect(listed.map((f) => f.says)).toEqual(['the render stopped at … frames … to …: …\nNothing drawn is lost. The render line asks this machine again before it draws: where the machine passes, it takes up what is finished, and where it does not, it refuses with its reason and the full render does not start'])
    // no sentence of the render's own work says it at any other place; the stop of a word other than the render
    // keeps the words that order 414 a left it
    expect(failSites430().filter((x) => x.top === 'fullRender' && x.chunks.some((c) => /carries on|carry on/.test(c))).map((x) => x.at)).toEqual([])
  })

  it('414 b 2, the one rule of the tool: at which stop of each word the sentence names no line is what the table of the file says, and each sentence ends in one of the three ways the file names', () => {
    const column = Object.fromEntries(part.split('\n').filter((l) => /^\| `[a-z]+` \| `node tools\/handoff\.mjs /.test(l)).map((l) => [/^\| `([a-z]+)`/.exec(l)?.[1], cells(l)[2]]))
    const verdict = (cmd: string, stops: number, made = false) => A.stopVerdict({ cmd, stops, how: 'gone', line: `node tools/handoff.mjs ${cmd}`, made })
    for (const w of ['setup', 'test', 'check']) {
      expect(column[w], w).toBe('the second in a row')
      expect(byTheFile(verdict(w, 1).why), w).toBe('same')
      expect(byTheFile(verdict(w, 2, true).why), w).toBe('none')
    }
    expect(column.upload.startsWith('the third in a row. ')).toBe(true)
    expect([1, 2, 3].map((n) => byTheFile(verdict('upload', n).why))).toEqual(['same', 'same', 'none'])
    expect(column.render).toBe('a second stop in a row with no more frames done since the stop before. The tool measures that itself at every stop: it counts what lies on disk for this render, the frames of the finished chunks and the whole frames in work that the next start keeps. A frame that was written just before the work was ended is counted too. Where the tool cannot count at a stop, that stop is not the last one')
    expect([byTheFile(verdict('render', 1).why), byTheFile(verdict('render', 2, true).why), byTheFile(verdict('render', 3, true).why), byTheFile(verdict('render', 2, false).why)]).toEqual(['same', 'same', 'same', 'none'])
    // a word that works inside its line has no stop sentence, and the file says so in its row
    for (const w of ['doctor', 'approve', 'deliver', 'clean']) expect(column[w] ?? cells(part.split('\n').find((l) => l.startsWith(`| \`${w}\` | `)) ?? '')[2], w).toContain('it works inside the line and has no stop sentence')
    expect(fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')).toContain("const LONG = ['setup', 'test', 'render', 'check', 'upload', L.UPLOAD_TEST_WORD, L.STILL_TEST_WORD]")
  })

  it.skipIf(!LINUX)('414 b 3, command line, the setup case: a render is found gone and the build is of another engine: the stop ends with the status line, and the status names the setup line, which the file says it can', () => {
    const { root, H } = scratch410({ ended: { ...passed, render: at410('PASS', 4, { pack: HERE410 }) } })
    try {
      begun(H)
      fs.writeFileSync(path.join(root, 'dist', 'build.json'), JSON.stringify({ engineHash: 'f'.repeat(16) }))
      killed410(H)
      const r = stopThenStatus(root, H)
      expect([r.kind, r.next, r.stops]).toEqual(['status', 'node tools/handoff.mjs setup', 1])
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('414 b 4, command line, the test case: a render is found gone and the stamp names another opening pack that may be used: the stop ends with the status line, and the status names the test line', () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      killed410(H)
      const f = path.join(root, 'render', 'opening-pack', 'manifest.json')
      const text = JSON.stringify({ ...readJson(f), background: '#fbfbfa' })
      fs.writeFileSync(f, text)
      const stamp = readJson(path.join(root, 'render', 'STAMP.json'))
      stamp.opening.files['manifest.json'] = sha256(text)
      fs.writeFileSync(path.join(root, 'render', 'STAMP.json'), JSON.stringify(stamp, null, 2) + '\n')
      const r = stopThenStatus(root, H)
      expect([r.kind, r.next, r.stops]).toEqual(['status', 'node tools/handoff.mjs test', 1])
      // the part for an agent that is started in the middle speaks of this sentence, and names the short test for it
      expect(r.status.last).toContain('the opening pack ')
      expect(r.status.last).toContain('and the stamp of this clone names ')
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('414 b 5, command line, the missing tool: a render is found gone and ffmpeg does not run: the stop ends with the status line, the status names none, and its sentence says what is done', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const env = standIn414(root, 'noFfmpeg')
      killed410(H)
      const r = stopThenStatus(root, H, SMALL410, env)
      expect([r.kind, r.next, r.stops]).toEqual(['status', 'none', 1])
      expect(r.status.out).toMatch(/^WHERE THE WORK STANDS: render\. "render" was stopped before it ended, and its line would be refused now and would draw nothing: the doctor does not pass on this machine now: ffmpeg is missing\. /m)
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 b 6, command line, the wrong pack on disk: a render is found gone and the pack on disk is not the one the stamp names: the stop ends with the status line, the status names none, and its sentence says to stop', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const manifest = path.join(root, 'render', 'opening-pack', 'manifest.json')
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
      killed410(H)
      const r = stopThenStatus(root, H, SMALL410)
      expect([r.kind, r.next, r.stops]).toEqual(['status', 'none', 1])
      expect(r.status.out).toMatch(/^WHERE THE WORK STANDS: render\. "render" was stopped before it ended, and its line would be refused now and would draw nothing: the opening pack in render\/opening-pack is not the pack the stamp names: /m)
      expect(r.status.last.endsWith(`. ${L.PACK_STOP}. Next line: none`)).toBe(true)
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 b 7, command line, the doctor case: a render is found gone, the build is the one of this engine, and the doctor and the test passed for another: the stop ends with the status line, and the status names the doctor line', () => {
    const other = { engineHash: 'f'.repeat(16) }
    const { root, H } = scratch410({ ended: { setup: at410('PASS', 1), doctor: at410('PASS', 2, other), test: at410('PASS', 3, { pack: HERE410, ...other }) } })
    try {
      begun(H)
      killed410(H)
      const r = stopThenStatus(root, H)
      expect([r.kind, r.next, r.stops]).toEqual(['status', 'node tools/handoff.mjs doctor', 1])
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('414 b 8, command line, the two other ways a stop ends: a first stop of a render whose line is the next one ends with the same line, and a second stop with no more frames done ends with no line, and the status then names none', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      killed410(H)
      const first = stopThenStatus(root, H, SMALL410)
      expect([first.kind, first.next, first.stops]).toEqual(['same', 'node tools/handoff.mjs render', 1])
      expect(first.stop.last.endsWith(': node tools/handoff.mjs render')).toBe(true)
      // the same work once more, gone again at the same count of frames
      const before = readJson(path.join(H, 'job.json'))
      // (order 418 a) the stop counted what lies on disk, and no frame lies in this clone: the 18 of the heartbeat are not taken
      expect(before).toMatchObject({ state: 'stopped', stops: 1, doneBefore: 0, final: false })
      killed410(H)
      fs.writeFileSync(path.join(H, 'job.json'), JSON.stringify({ ...readJson(path.join(H, 'job.json')), stops: 1, doneBefore: 0 }))
      const second = stopThenStatus(root, H, SMALL410)
      expect([second.kind, second.next, second.stops]).toEqual(['none', 'none', 2])
      expect(second.stop.last.endsWith('Do not run the line again: stop and give Brandon the report')).toBe(true)
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('414 b 9, command line, started in the middle with the test current: a full render that ended here read another pack, the short test has passed with the pack of this clone and a yes for it is on record: the status names the render line, and with no yes on record it names none', async () => {
    const OTHER = { ...HERE410, 'manifest.json': 'a'.repeat(64) }
    const { root, H } = scratch410({ ended: { ...passed, render: at410('PASS', 4, { pack: OTHER }) } })
    try {
      begun(H)
      await passedTest410(root, H)
      const yes = line410(root, 'status', [], SMALL410)
      expect(yes.code, yes.out).toBe(0)
      expect(yes.out).toContain('NEXT LINE: node tools/handoff.mjs render')
      expect(yes.last).toContain('the opening pack ')
      expect(yes.last).toContain('and the stamp of this clone names ')
      expect(yes.last).toContain('The short test passed with the pack of this clone.')
      // the part of the file for an agent that is started in the middle says so of this sentence, and not that the short test comes first
      const bullet = flat.slice(flat.indexOf('- Its sentence beside `WHERE THE WORK STANDS:` names `the opening pack` of a word'), flat.indexOf('- Its sentence says that the line of a word `was refused'))
      expect(bullet).toContain("and the render line where the short test has passed with the pack of this clone and Brandon's yes for that test is on record (2.2)")
      expect(bullet).not.toContain('is the short test first')
      fs.rmSync(path.join(H, A.APPROVAL_FILES.render))
      const no = line410(root, 'status', [], SMALL410)
      expect(no.out).toContain('NEXT LINE: none')
      expect(no.last).toContain('no yes of Brandon for the short test that passed here last and for its report is on record')
    } finally {
      sweep410(root)
    }
  }, 480000)
})

describe('order 414, e: where the build or the pack is not the one of the test, the file says what the tool measured and what is done then, and names no cause that nobody measured', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const flat = guide.replace(/\s+/g, ' ')

  it('414 e 1, the file: a pull is named as a cause at one place only, as one example and not as the usual case, and the opening that is made again is tied to the pack that differs and not to a pull', () => {
    // no sentence calls a pull the usual cause
    expect(flat).not.toMatch(/(mostly|usually|usual|most often|as a rule)[^.]{0,120}\bpull\b/i)
    expect(flat).not.toMatch(/\bpull\b[^.]{0,120}(mostly|usually|usual|most often|as a rule)/i)
    // a pull that brought or came is said once, and there as one example
    const asCause = flat.match(/\ba pull (that )?(brought|came)\b/gi) ?? []
    expect(asCause).toEqual(['A pull that brought'])
    expect(flat.split('A pull that brought another pack is one example of how that can come about, and not the only way.').length - 1).toBe(1)
    expect(flat).not.toMatch(/after a pull/i)
    expect(flat).not.toContain('(a pull, another card, a driver that was updated)')
    // what the tool measured, in the three places that spoke of a pull before
    expect(flat).toContain('That is what the tool measured: the two differ. It does not measure why, and names no cause.')
    expect(flat).toContain('whether the build and the opening pack are still the ones of the short test (the tool measures whether they differ; it does not measure why, and names no cause)')
    expect(flat).toContain('those of another build, and those of the opening where the opening pack of this clone is not the one they were made from.')
    expect(flat).toContain('Where the opening pack of this clone is not the one the opening was made from, this is said of every chunk of the opening')
    // and what is done then stands beside it: the status names the next line, and the refusal has its row
    expect(flat).toContain('That is no failure. Follow its `NEXT LINE:`.')
  })

  it('414 e 2, the row of the refusal against the tool: the row names what the tool compares, in the order the tool names it after "What changed:", and says what is done then; the sentence of the tool names no cause', () => {
    const row = guide.split('\n').filter((l) => l.startsWith("| `the build changed since the test: run step 1's test again, give Brandon its report, stop` ("))
    expect(row).toHaveLength(1)
    expect(row[0]).toContain("(the tool measured that the engine, the stamp's references and floors, the calibration picture, the card that draws, its driver or Chrome is not the one the short test passed on; after `What changed:` it names which, with what it is now and what the test passed on, and it names no cause)")
    expect(row[0]).toContain('| run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop.')
    const test = { engineHash: 'A', stamp: 'B', calibration: 'C', renderer: 'D', driver: 'E', chrome: 'F', pack: HERE410 }
    const now = { engineHash: 'a', stamp: 'b', calibration: 'c', renderer: 'd', driver: 'e', chrome: 'f', pack: HERE410 }
    const diff = A.identityDiff(test, now)
    expect(diff.map((d: string) => d.split(' is now ')[0])).toEqual(['the engine', "the stamp's references and floors", 'the calibration picture kept on this machine', 'the graphics card the page draws on', "the card's driver", 'Chrome'])
    const said = A.buildChanged(diff)
    expect(said.startsWith("the build changed since the test: run step 1's test again, give Brandon its report, stop. What changed: the engine is now a, and the test passed on A; ")).toBe(true)
    expect(said).not.toMatch(/pull|because|driver that was updated/i)
  })
})

/**
 * A file that node loads before the tool: it writes down each Chrome that is opened and each one that is closed.
 * The tool itself has no switch for it.
 */
const seenChrome = (root: string) => {
  const seen = path.join(root, 'chrome-seen.txt')
  const text = [
    "const fs = require('node:fs')",
    "const { chromium } = require(require.resolve('playwright-core', { paths: [process.cwd()] }))",
    'const real = chromium.launch',
    'chromium.launch = async function (...args) {',
    '  const browser = await real.apply(this, args)',
    `  fs.appendFileSync(${JSON.stringify(seen)}, 'opened\\n')`,
    `  browser.on('disconnected', () => fs.appendFileSync(${JSON.stringify(seen)}, 'closed\\n'))`,
    '  return browser',
    '}',
  ]
  return { seen, env: { NODE_OPTIONS: `--require ${write410(path.join(root, 'stand-in-seen.cjs'), text.join('\n') + '\n')}` } }
}

describe('order 414, f: the file says what the status line starts and writes, and what the approve line starts and draws before it records the yes', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const lines = guide.split('\n')
  const flat = guide.replace(/\s+/g, ' ')
  const LINUX = process.platform === 'linux'
  const BUILT = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  /** Every file under a folder, each by its sha256, its size and its time of writing. Links are not followed. */
  const treeOf = (dir: string) => {
    const out: Record<string, string> = {}
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name)
        if (e.isDirectory()) walk(f)
        else if (e.isFile()) out[path.relative(dir, f).split(path.sep).join('/')] = `${L.sha256File(f)} ${fs.statSync(f).size} ${fs.statSync(f).mtimeMs}`
        else out[path.relative(dir, f).split(path.sep).join('/')] = 'no plain file'
      }
    }
    walk(dir)
    return out
  }
  const changedIn = (before: Record<string, string>, after: Record<string, string>) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]).sort()

  it('414 f 1, the file: no sentence says that the status line only reads or that the approve line draws nothing; the rows of both words and the parts 2.2 and 2.5 say what the lines start, write and draw', () => {
    expect(guide).not.toContain('It only reads')
    expect(guide).not.toContain('It draws nothing and sends nothing')
    expect(guide).not.toContain('The line draws nothing.')
    expect(guide).not.toContain('The line sends nothing.')
    const status = lines.filter((l) => l.startsWith('| `status` | '))
    expect(status).toHaveLength(1)
    expect(status[0]).toContain('It may be run at any time, beside work in the background too. It draws no frame of the film and changes no record of the work: the one file it writes is its report, `out/work/handoff/report-status.txt`.')
    // (order 423, e: the row says when the look with Chrome is made and when it is not; its test holds the conditions)
    expect(status[0]).toContain('It opens Chrome only where all of this holds: the records would name the render line, no work is alive, the stamp is whole, says that the film is released and lacks no reference frame, and what the doctor asks without a picture passes')
    expect(status[0]).toContain('Then it opens Chrome for a moment on an empty page to ask which card draws, and closes it again')
    expect(status[0]).toContain('The folder it makes for that Chrome among the temporary files is taken away before the line ends. Where the tool cannot take it away, the folder stays where it is, and the status says so in its sentence beside `WHERE THE WORK STANDS:` with the words `the folder of this look could not be taken away` and the path of the folder: leave it there, and give Brandon that sentence. What Chrome itself keeps in the home folder stays there (measured on Linux, where the tool\'s own tests run: caches of fonts and of the graphics library, and a few small files of Chrome\'s own; not measured on Windows or macOS)')
    const approve = lines.filter((l) => l.startsWith('| `approve` | '))
    expect(approve).toHaveLength(1)
    // (order 423, f: the doctor draws one frame of the film as its probe; the row and 2.2 say so, and what is written)
    expect(approve[0]).toContain("Before it records a yes for the render it runs the doctor of 1.4 again: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. No picture and no film is saved by that, and 1.4 names what the doctor writes. It starts no render. Before it records a yes for the upload it asks GitHub which repository this is and whether it is private, and it sends no file")
    expect(flat).toContain("The line starts no render. Before it records the yes it runs the doctor of 1.4 again, as the render line does: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. Do not touch it. No picture and no film is saved by that, and 1.4 names what the doctor writes. Where the doctor does not pass now, the line refuses and records no yes. Then it prints a block that begins `WHAT THIS YES COVERS`")
    expect(flat).toContain('The line sends no file. It asks GitHub which repository this clone belongs to and whether it is private, and prints a block that begins `WHAT THIS YES COVERS`')
    // the tool: the approve line for the render hands the doctor itself to the guard, and the one for the upload asks GitHub
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const approveRender = work.slice(work.indexOf('async function approveRender(ctx, words) {'), work.indexOf('async function approveUpload(ctx, words) {'))
    expect(approveRender.indexOf('const doc = await doctor(ctx)')).toBeGreaterThan(0)
    expect(approveRender.indexOf('const doc = await doctor(ctx)')).toBeLessThan(approveRender.indexOf('writeJson(path.join(ctx.H, A.APPROVAL_FILES.render), made.record)'))
    const approveUpload = work.slice(work.indexOf('async function approveUpload(ctx, words) {'), work.indexOf('export function uploadGate(ctx, repo) {'))
    expect(approveUpload.indexOf('const g = await uploadGround(ctx)')).toBeLessThan(approveUpload.indexOf('writeJson(path.join(ctx.H, A.APPROVAL_FILES.upload), made.record)'))
    expect(guideCommands(guide).size).toBe(27)
  })

  it.skipIf(!LINUX)('414 f 2, command line, the status: with a yes on record it opens one Chrome and closes it, writes its report and no other file among the records, draws no picture and leaves no folder of its look; with no yes on record it opens no Chrome', async () => {
    const { root, H } = scratch410({ ended: passed })
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'order-414-home-'))
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'order-414-temp-'))
    try {
      await passedTest410(root, H)
      // the home folder of this line is an empty one of this test, so that what is left there can be seen. The
      // pinned browser of the tool's own tests lies in the real home, and is named to the line by its place
      const { seen, env: hook } = seenChrome(root)
      const { findBrowser } = await import('../tools/lib/browser.mjs')
      const env = { ...hook, HOME: home, TMPDIR: temp, SHOWCASE_CHROME: findBrowser() }
      const before = treeOf(path.join(root, 'out'))
      const yes = line410(root, 'status', [], SMALL410, env)
      expect(yes.code, yes.out).toBe(0)
      expect(yes.out).toContain('NEXT LINE: node tools/handoff.mjs render')
      expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
      const after = treeOf(path.join(root, 'out'))
      expect(changedIn(before, after)).toEqual(['work/handoff/report-status.txt'])
      expect(Object.keys(after).filter((f) => /\.(png|jpe?g|mp4|webm)$/i.test(f))).toEqual([])
      expect(fs.readdirSync(temp).filter((n) => n.startsWith(Work.LOOK_FOLDER))).toEqual([])
      // what stays in the home folder is Chrome's and the system's own: no file of the tool is among it
      const left = Object.keys(treeOf(home))
      expect(left.filter((f) => /snow-globe|handoff|report-/i.test(f))).toEqual([])
      // no yes on record: the render line is not named, and no Chrome is opened
      fs.rmSync(seen)
      fs.rmSync(path.join(H, A.APPROVAL_FILES.render))
      const no = line410(root, 'status', [], SMALL410, env)
      expect(no.code, no.out).toBe(0)
      expect(no.out).toContain('NEXT LINE: none')
      expect(fs.existsSync(seen)).toBe(false)
      // and that is what the row of the file says of this line
      const row = lines.find((l) => l.startsWith('| `status` | ')) ?? ''
      expect(row).toContain('the one file it writes is its report, `out/work/handoff/report-status.txt`')
      expect(row).toContain('It opens Chrome only where all of this holds: the records would name the render line, no work is alive')
      expect(row).toContain('Where one of these does not hold it opens no Chrome: with no yes of Brandon\'s on record for the short test that passed here (the records do not name the render line then)')
      expect(row).toContain('Then it opens Chrome for a moment on an empty page to ask which card draws, and closes it again')
      expect(row).toContain('The folder it makes for that Chrome among the temporary files is taken away before the line ends')
      expect(row).not.toContain('It only reads')
    } finally {
      sweep410(root)
      fs.rmSync(home, { recursive: true, force: true })
      fs.rmSync(temp, { recursive: true, force: true })
    }
  }, 240000)

  it.skipIf(!LINUX || !BUILT)('414 f 3, command line, the approve line for the render: before a yes is recorded the doctor opens Chrome on the page of the build, draws one frame of film B as its probe and reads it back, and no picture and no film is saved', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      fs.rmSync(path.join(root, 'dist'), { recursive: true })
      for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
      const film = write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film of this test')
      await passedTest410(root, H, { testFilm: { file: film, sha256: L.sha256File(film) } }, { yes: false })
      write410(path.join(H, 'report-test.txt'), 'the report of the short test that passed here\n')
      const { seen, env } = seenChrome(root)
      const r = line410(root, 'approve', ['render', 'the full render may start'], SMALL410, env)
      // the doctor of the approve line opened one Chrome on the page of the build, drew its one picture and closed it
      expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
      expect(r.out).toMatch(/one picture\s+film B frame 0 at \d+ x \d+, 1 sample, drawn and read back in /)
      // that was before any yes: this first line records none (on Linux nothing keeps the system awake, which is
      // new since the test, and the line gives that to Brandon first)
      expect(r.code, r.out).toBe(1)
      expect(r.last).toContain('No yes is recorded')
      expect(fs.existsSync(path.join(H, A.APPROVAL_FILES.render))).toBe(false)
      // and no picture and no film is saved: the one film or picture under out is the test film this test put there
      expect(Object.keys(treeOf(path.join(root, 'out'))).filter((f) => /\.(png|jpe?g|mp4|webm)$/i.test(f))).toEqual(['work/handoff/test/the-test-film.mp4'])
      // and that is what the row of the file says of this line
      const row = lines.find((l) => l.startsWith('| `approve` | ')) ?? ''
      expect(row).toContain("Before it records a yes for the render it runs the doctor of 1.4 again: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. No picture and no film is saved by that, and 1.4 names what the doctor writes. It starts no render.")
      expect(row).not.toContain('draws no frame of the films')
      expect(row).not.toContain('It draws nothing')
    } finally {
      sweep410(root)
    }
  }, 240000)
})

describe('order 414, g: the status names the render line through the guard itself, and the hosted proof runs that test by its name and shows that it ran', () => {
  const src = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8').replace(/\r\n/g, '\n')
  const help = (n: string) => rel('.github', 'handoff-proof', n)
  const NAME = 'SHOULD 5, a, 414 g'
  const LINE = `node .github/handoff-proof/own-test.mjs "${NAME}"`
  const SAYS = 'MEASURED: 1 test of the tool ran and passed'
  const tests = src('tests', 'handoff.test.ts')
  // what a test of this file hands a test runner that it starts itself: nothing of the runner it runs in
  const plainEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^VITEST/.test(k) && k !== 'NODE_ENV' && k !== 'TEST'))

  it('414 g 1, the test and the flows: no test stands in for the guard of the render any more; both flows run the one test last in a small flow, by its name, as no line of the file; the verdict wants its row in a small job only', () => {
    // the verdict: wanted in a small job and in no other, and never a line of the file
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'order-414-g-'))
    try {
      const of = (mode: string) => spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: mode, GITHUB_STEP_SUMMARY: '' } }).stdout
      expect(of('small')).toContain('  - own-test-status-guard: never ran (the job stopped before it)')
      for (const mode of ['uhd', 'installs', 'shaders', 'upload']) expect(of(mode), mode).not.toContain('own-test-status-guard')
    } finally {
      fs.rmSync(out, { recursive: true, force: true })
    }
    const verdict = src('.github', 'handoff-proof', 'verdict.mjs')
    expect(verdict).toContain(`const OWN_TEST = { name: 'own-test-status-guard', line: '${LINE}' }`)
    // no stand-in for the guard is left in this file (the two words are put together here, so that this line is none)
    expect(tests).not.toContain(`spyOn(Work, 'render${'WouldRefuse'}')`)
    expect(tests).not.toContain(`render${'WouldRefuse'}').mock`)
    // one test has the name the flows ask for, and it is skipped by no condition that is known before it starts
    expect(tests.split(`('${NAME}, command line: `).length - 1).toBe(1)
    expect(tests).toContain(`  it('${NAME}, command line: `)
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1')
    const shLine = `  PROOF_GUIDE= line own-test-status-guard 0 '${LINE}' '${SAYS}'\n`
    expect(sh.split(shLine).length - 1).toBe(1)
    // it is the last line of the small flow, after the last line of the file that the flow runs
    expect(sh.indexOf(shLine)).toBeGreaterThan(sh.lastIndexOf('line upload-after-clean 1 upload'))
    expect(sh.slice(sh.indexOf(shLine) + shLine.length).startsWith('else\n')).toBe(true)
    const psLines = `  $GuideOfFlow = $script:ProofGuide\n  $script:ProofGuide = ''\n  Line 'own-test-status-guard' '0' '${LINE}' '${SAYS}'\n  $script:ProofGuide = $GuideOfFlow\n} else {\n`
    expect(ps.split(psLines).length - 1).toBe(1)
    expect(ps.indexOf(psLines)).toBeGreaterThan(ps.lastIndexOf("Line 'upload-after-clean' '1' 'upload'"))
    // the helper says the sentence the flows wait for, and only for a test that ran and passed
    const helper = src('.github', 'handoff-proof', 'own-test.mjs')
    expect(helper.split(SAYS).length - 1).toBe(1)
    expect(helper).toContain(`if (t.status === 'passed' && run.status === 0) end(0, \`${SAYS} in `)
    expect(guideCommands(src('RENDER-ON-YOUR-PC.md')).size).toBe(27)
    expect(src('RENDER-ON-YOUR-PC.md')).not.toContain('own-test')
  })

  it.skipIf(process.platform === 'win32')('414 g 2, command line: the line of the flow, as the flow has it, through the Bash runner in this clone: the test runs and passes, its row says so, and the verdict takes that row as a test of the tool and no other line under its name', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'order-414-g-'))
    try {
      const sh = src('.github', 'handoff-proof', 'flow.sh')
      const flowLine = sh.split('\n').find((l) => l.includes('line own-test-status-guard ')) ?? ''
      expect(flowLine).not.toBe('')
      // the guide and the switches of the tool's own tests are set, as they are in the flow at that place
      const script = ['HELP="$1"', '. "$HELP/proof.sh"', flowLine.trim(), 'echo "after: $LAST_OK $LAST_CODE guide=$PROOF_GUIDE"'].join('\n')
      const ran = spawnSync('bash', ['-c', script, 'proof', rel('.github', 'handoff-proof')], { cwd: rel(), encoding: 'utf8', timeout: 280000, env: { ...plainEnv(), PROOF_GUIDE: rel('RENDER-ON-YOUR-PC.md'), PROOF_GUIDE_SOURCE: 'clone', PROOF_OUT: out, PROOF_BRANCH: '', HANDOFF_TEST: 'software,small,tones,fast-watch' } })
      expect(ran.status, ran.stdout + ran.stderr).toBe(0)
      // the guide is the flow's again after the line
      expect(ran.stdout.trim().split('\n').at(-1)).toBe(`after: yes 0 guide=${rel('RENDER-ON-YOUR-PC.md')}`)
      const rows = fs.readFileSync(path.join(out, 'results.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t'))
      expect(rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5]])).toEqual([['own-test-status-guard', LINE, '0', '0', 'yes', '1']])
      expect(rows[0][6].startsWith(`${SAYS} in `)).toBe(true)
      expect(rows[0][6]).toContain(`: order 392: a line that is refused leaves every record, report and file of a line that passed as it was, byte for byte ${NAME}, command line: `)
      // what the log of the job shows: the name of the test with its mark, and the count of the runner
      const log = fs.readFileSync(path.join(out, 'own-test-status-guard.out.txt'), 'utf8')
      expect(log).toMatch(new RegExp(`✓ tests/handoff\\.test\\.ts > order 392: [^\\n]* > ${NAME}, command line: `))
      expect(log).toMatch(/Tests +1 passed \| \d+ skipped \(\d+\)/)
      // the verdict takes the row as one of the tool's own tests
      fs.writeFileSync(path.join(out, 'clone-path.txt'), rel())
      const verdict = () => spawnSync(process.execPath, [help('verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: 'small', PROOF_BRANCH: '', GITHUB_STEP_SUMMARY: '' } }).stdout
      const good = verdict()
      expect(good).toContain(`ok     own-test-status-guard\n       line   ${LINE}   (one of the tool's own tests, by its name, by design not a guide command)`)
      expect(good).not.toContain('  - own-test-status-guard:')
      // another line under that name is no test of the tool: the verdict says so
      fs.writeFileSync(path.join(out, 'results.tsv'), rows.map((r) => [r[0], 'node tools/handoff.mjs status', ...r.slice(2)].join('\t')).join('\n') + '\n')
      expect(verdict()).toContain('  - own-test-status-guard: no recorded guide source for the command that ran')
      // and a row that says the test did not pass is a problem of the verdict
      fs.writeFileSync(path.join(out, 'results.tsv'), rows.map((r) => [r[0], r[1], '1', r[3], 'no', r[5], 'NOT RUN: the test was skipped on win32'].join('\t')).join('\n') + '\n')
      expect(verdict()).toContain('  - own-test-status-guard: MEASURED exit 1, STATED wanted 0 (NOT RUN: the test was skipped on win32)')
    } finally {
      fs.rmSync(out, { recursive: true, force: true })
    }
  }, 300000)

  it('414 g 3, command line: the helper says that a test ran and passed only of a test that ran and passed: a test that is skipped while it runs, one that fails, a name that no test has and a name that two tests have each end with 1 and say what was so', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-414-g-'))
    try {
      fs.symlinkSync(rel('node_modules'), path.join(dir, 'node_modules'), 'junction')
      write410(path.join(dir, 'tests', 'three.test.ts'), ["import { it } from 'vitest'", "it('one that passes here', () => {})", "it('one that is skipped here', (ctx) => ctx.skip())", "it('one that fails here', () => {", "  throw new Error('made up by this test')", '})', ''].join('\n'))
      const leftBefore = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('own-test-')).sort()
      const run = (name: string) => {
        const r = spawnSync(process.execPath, [help('own-test.mjs'), name, 'tests/three.test.ts'], { cwd: dir, encoding: 'utf8', timeout: 120000, env: { ...plainEnv(), HANDOFF_TEST: 'small' } })
        return { code: r.status, last: r.stdout.trim().split('\n').at(-1) ?? '', out: `${r.stdout}${r.stderr}` }
      }
      const passed = run('one that passes here')
      expect(passed.code, passed.out).toBe(0)
      expect(passed.last).toMatch(new RegExp(`^${SAYS} in \\d+ ms on ${process.platform}, node ${process.version.replace(/\./g, '\\.')}: one that passes here$`))
      const skipped = run('one that is skipped here')
      expect(skipped.code, skipped.out).toBe(1)
      expect(skipped.last).toMatch(/^NOT RUN: the test was skipped on \S+, node \S+ \((skipped|pending)\): one that is skipped here$/)
      expect(skipped.out).not.toContain(SAYS)
      const failed = run('one that fails here')
      expect(failed.code, failed.out).toBe(1)
      expect(failed.last).toMatch(/^NOT PASSED: the test ran and failed on \S+, node \S+: one that fails here\. /)
      expect(failed.last).toContain('made up by this test')
      expect(run('a name no test has')).toMatchObject({ code: 1, last: 'NOT RUN: no test of tests/three.test.ts has these words in its name: a name no test has' })
      expect(run('here')).toMatchObject({ code: 1, last: 'NOT RUN AS ONE: 3 tests of tests/three.test.ts have these words in their names: here' })
      // nothing of the runner is left among the temporary files by the helper itself
      expect(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('own-test-')).sort()).toEqual(leftBefore)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 300000)
})

/**
 * Order 419: what lies at a path, asked by its own name and never through a link: a plain file by its sha256, its
 * size and its time of change, a link by where it points, a folder by how much it holds.
 */
const lies419 = (f: string) => {
  const s = fs.lstatSync(f, { throwIfNoEntry: false })
  if (!s) return 'nothing'
  if (s.isSymbolicLink()) return `a link to ${fs.readlinkSync(f)}`
  if (s.isDirectory()) return `a folder that holds ${fs.readdirSync(f).length}`
  return `a file ${L.sha256File(f)} of ${s.size} bytes, changed ${s.mtimeMs}`
}
const all419 = (dir: string, names: string[]) => Object.fromEntries(names.map((n) => [n, lies419(path.join(dir, n))]))
/** Makes a link, symbolic or a second name of the same file. Where this machine does not let a test make one, the test says so and is skipped. */
const link419 = (ctx: { skip: () => void }, to: string, at: string, kind: 'symbolic' | 'second name' = 'symbolic') => {
  try {
    if (kind === 'symbolic') fs.symlinkSync(to, at, 'file')
    else fs.linkSync(to, at)
  } catch (e) {
    if (!['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EXDEV'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    console.log(`SKIPPED, not run on this machine: it does not let a test make a link (${kind}, ${(e as NodeJS.ErrnoException).code})`)
    ctx.skip()
  }
}
const EARLIER419 = 'the first line the short test that passed printed\nits last line\n'
const PASSED419 = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
const WRONG_PACK419 = /^FAIL: the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. Nothing was drawn and nothing was compared/
/** The reader's clone: a short test that passed and printed, and a manifest on disk that is not the one the stamp names, so that the test line is refused. */
const refusedTest419 = () => {
  const made = scratch410({ ended: PASSED419 })
  write410(path.join(made.H, 'test.json'), JSON.stringify({ pass: true, why: 'the short test passed', pack: HERE410, command: 'test' }, null, 2) + '\n')
  write410(path.join(made.H, 'report-test.txt'), 'the report of the short test that passed\n')
  write410(path.join(made.H, 'job-test.out'), EARLIER419)
  const manifest = path.join(made.root, 'render', 'opening-pack', 'manifest.json')
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
  return made
}

describe('order 419, a: the tool never writes through a link at a place of its printed lines, and never empties a file in its place', () => {
  const KEPT = ['test.json', 'report-test.txt', 'ended.json', 'job-test.out']

  it('419 a 1, command line, the word test, which works in the background, with a link at job-test-now.out that points to job-test.out: FAIL and exit 1; the link is not followed, not written and not removed; job-test.out at its far end is the same by sha256, by size and by time; the lines of the refusal lie in job-test-refused.out', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const now = path.join(H, 'job-test-now.out')
      link419(ctx, path.join(H, 'job-test.out'), now)
      const names = [...KEPT, 'job-test-now.out']
      const before = all419(H, names)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK419)
      expect(said.last).not.toContain('could not be kept')
      expect(all419(H, names)).toEqual(before)
      expect(fs.statSync(path.join(H, 'job-test.out')).size).toBe(Buffer.byteLength(EARLIER419))
      expect(fs.readFileSync(path.join(H, 'job-test.out'), 'utf8')).toBe(EARLIER419)
      expect(lies419(path.join(H, 'job-test-refused.out'))).toMatch(/^a file /)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, out: 'job-test-refused.out' })
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      // the log of the tool names the path and says what lies there
      expect(fs.readFileSync(path.join(H, 'job-test.log'), 'utf8')).toContain(`could not be made at ${now}: a link lies at that path`)
      // the same line again finds the link as it was, and leaves it so
      const again = line410(root, 'test')
      expect(again.code, again.out).toBe(1)
      expect(all419(H, names)).toEqual(before)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('419 a 2, command line, the word test with a folder at job-test-now.out and a link at job-test-refused.out that points to job-test.out: the link is not followed, not written and not removed, job-test.out is the same by sha256, by size and by time, and the FAIL sentence, the report and the record of the refusal name the path and say that a link lies there; with the link and the folder gone the same line keeps the lines there', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const slot = path.join(H, 'job-test-refused.out')
      const now = path.join(H, 'job-test-now.out')
      fs.mkdirSync(now)
      link419(ctx, path.join(H, 'job-test.out'), slot)
      const names = [...KEPT, 'job-test-now.out', 'job-test-refused.out']
      const before = all419(H, names)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK419)
      expect(all419(H, names)).toEqual(before)
      expect(fs.statSync(path.join(H, 'job-test.out')).size).toBe(Buffer.byteLength(EARLIER419))
      const told = ` (The printed lines of this refusal could not be kept at ${slot}: a link lies at that path. They could not be written to ${now} either, and stand in the report alone)`
      expect(said.last.slice(-told.length)).toBe(told)
      expect(readJson(path.join(H, 'refused.json')).test.why.slice(-told.length + 1)).toBe(told.slice(1))
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      expect(said.out).not.toContain('the first line the short test that passed printed')
      // the link and the folder are taken away and the same line is run again: the lines of the refusal are kept under their name
      fs.unlinkSync(slot)
      fs.rmdirSync(now)
      const again = line410(root, 'test')
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(WRONG_PACK419)
      expect(again.last).not.toContain('could not be kept')
      expect(lies419(slot)).toMatch(/^a file /)
      expect(lies419(now)).toBe('nothing')
      expect(readJson(path.join(H, 'job.json')).out).toBe('job-test-refused.out')
      expect(all419(H, KEPT)).toEqual(Object.fromEntries(KEPT.map((n) => [n, before[n]])))
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('419 a 3, command line, the word test with a second name of job-test.out at job-test-now.out, once with no record of a run and once with the record of a run that names job-test-now.out as the place of its lines: the second name alone is taken away, and job-test.out is the same by sha256, by size and by time', (ctx) => {
    for (const record of [false, true]) {
      const { root, H } = refusedTest419()
      try {
        const out = path.join(H, 'job-test.out')
        const now = path.join(H, 'job-test-now.out')
        link419(ctx, out, now, 'second name')
        if (record) {
          // a run that ended well and was shown, whose lines could not be put in their place: its record names the file of the run
          write410(path.join(H, 'job.json'), JSON.stringify({ id: 'test-earlier', cmd: 'test', state: 'done', verdict: 'PASS', why: 'the short test passed', out: 'job-test-now.out', started: '2026-11-29T10:00:00.000Z', ended: '2026-11-29T10:05:00.000Z' }))
          write410(path.join(H, 'job-seen.json'), JSON.stringify({ id: 'test-earlier', offset: 0, shown: true }))
        }
        const before = all419(H, KEPT)
        const said = line410(root, 'test')
        expect(said.code, `${record}: ${said.out}`).toBe(1)
        expect(said.last, String(record)).toMatch(WRONG_PACK419)
        expect(said.last).not.toContain('could not be kept')
        expect(all419(H, KEPT), String(record)).toEqual(before)
        expect(fs.statSync(out).size, String(record)).toBe(Buffer.byteLength(EARLIER419))
        expect(fs.readFileSync(out, 'utf8')).toBe(EARLIER419)
        // the file has its one name again, and the lines of the refusal lie in a file of their own
        expect(fs.statSync(out).nlink).toBe(1)
        expect(lies419(now)).toBe('nothing')
        expect(lies419(path.join(H, 'job-test-refused.out'))).toMatch(/^a file /)
        expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, out: 'job-test-refused.out' })
      } finally {
        sweep410(root)
      }
    }
  }, 240000)

  it('419 a 4, command line, the word deliver, which does not work in the background, with the same three things at the places of its printed lines (a link at job-deliver-now.out, a link at job-deliver-refused.out behind a folder at job-deliver-now.out, a second name of job-deliver.out at job-deliver-now.out): FAIL and exit 1 each time, and every link, the folder, job-deliver.out, the record, the report and the row are the same by sha256, by size and by time', (ctx) => {
    const { root, H } = scratch410({ packages: false, ended: { ...PASSED419, render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: at410('PASS', 6, { pack: HERE410 }) } })
    try {
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, why: 'the four files and the report are in a folder', files: [], pack: HERE410, command: 'deliver' }, null, 2) + '\n')
      write410(path.join(H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
      const out = write410(path.join(H, 'job-deliver.out'), EARLIER419)
      const now = path.join(H, 'job-deliver-now.out')
      const slot = path.join(H, 'job-deliver-refused.out')
      const names = ['deliver.json', 'report-deliver.txt', 'ended.json', 'job-deliver.out', 'job-deliver-now.out', 'job-deliver-refused.out']
      const run = (what: string) => {
        const before = all419(H, names)
        const said = line410(root, 'deliver')
        expect(said.code, `${what}: ${said.out}`).toBe(1)
        expect(said.last, what).toBe('FAIL: the packages are not installed yet. Run this line first: node tools/handoff.mjs setup')
        expect(all419(H, names), what).toEqual(before)
        expect(fs.statSync(out).size, what).toBe(Buffer.byteLength(EARLIER419))
        expect(lastLineOf(path.join(H, 'report-deliver-refused.txt')), what).toBe(said.last)
      }
      link419(ctx, out, now)
      run('a link at job-deliver-now.out')
      fs.unlinkSync(now)
      fs.mkdirSync(now)
      link419(ctx, out, slot)
      run('a link at job-deliver-refused.out behind a folder at job-deliver-now.out')
      fs.unlinkSync(slot)
      fs.rmdirSync(now)
      link419(ctx, out, now, 'second name')
      run('a second name of job-deliver.out at job-deliver-now.out')
      expect(fs.statSync(out).nlink).toBe(2)
    } finally {
      sweep410(root)
    }
  }, 240000)

  // the stand-in is timed for the machines of the tool's own tests, as in the tests of order 396
  it.skipIf(process.platform === 'win32')('419 a 5, command line: with a link at job-<word>.out, work that is stopped and work that ends well leave the link as it was, not followed, not written and not removed; the file at its far end is the same by sha256, by size and by time, and the record names the file that holds the lines', (ctx) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-419-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    const H = path.join(root, 'out', 'work', 'handoff')
    const out = path.join(H, 'job-still-test.out')
    const now = path.join(H, 'job-still-test-now.out')
    const STARTED = 'the stand-in tool is started (frame); work that has not moved for 3 s is ended'
    try {
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      fs.mkdirSync(H, { recursive: true })
      link419(ctx, far, out)
      const before = { link: lies419(out), far: lies419(far) }
      // a tool that stops answering: the work is stopped, and its lines stay in the file of the run, which the record names
      const stopped = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain('it stood still')
      expect({ link: lies419(out), far: lies419(far) }).toEqual(before)
      expect(fs.readFileSync(now, 'utf8').split('\n')[0]).toBe(STARTED)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'stopped', stops: 1, out: 'job-still-test-now.out' })
      expect(stopped.out).toContain(STARTED)
      // the same line carries on and ends well: its lines stay in the file of the run too
      let on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      if (on.code === 3) on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(on.code, on.out).toBe(0)
      expect(on.last).toBe('PASS: the stand-in tool ended well, and its 4 frames are in out/work/handoff/still-test')
      expect({ link: lies419(out), far: lies419(far) }).toEqual(before)
      expect(fs.readFileSync(now, 'utf8').split('\n')[0]).toBe(STARTED)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'done', verdict: 'PASS', out: 'job-still-test-now.out' })
      // with the link taken away the next run puts its lines in their place
      fs.unlinkSync(out)
      let next = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      if (next.code === 3) next = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(next.code, next.out).toBe(0)
      expect(lies419(out)).toMatch(/^a file /)
      expect(lies419(now)).toBe('nothing')
      expect('out' in readJson(path.join(H, 'job.json'))).toBe(false)
      expect(lies419(far)).toBe(before.far)
    } finally {
      sweep410(root)
    }
  }, 300000)
})

describe('order 419, d: a file is named as the place of the printed lines, in the sentence and in the record of the work, only after the tool read it back and it holds them', () => {
  const KEPT = ['test.json', 'report-test.txt', 'ended.json', 'job-test.out']
  const NO_LINES = 'this run printed no line of its own'
  const REPORT_ALONE = 'the printed lines of this run stand in its report alone'
  /** What lies at the file that a record of the work names as the place of its lines; a record that names none says so. */
  const namedBy = (H: string, job: { out?: unknown }) => (typeof job.out === 'string' ? `${job.out}: ${lies419(path.join(H, job.out))}` : 'no file is named')
  /** The files that a sentence names as the place where the printed lines lie, each with what lies there. */
  const namedIn = (sentence: string) => [...sentence.matchAll(/They lie in (.+?) until this word is run again/g)].map((m) => `${m[1]}: ${lies419(m[1])}`)
  const HOLDS_NONE = /: (nothing|a folder .*|a link .*|a file [0-9a-f]{64} of 0 bytes, .*)$/

  it('419 d 1, command line, the reader\'s first case: the word test with a folder at job-test-refused.out, where the refusal printed no line of its own: the sentence names no file as the place of printed lines, no empty file is left at job-test-now.out, and the record of the work names no file and says in words that the run printed no line; with the folder gone the same line keeps its lines under their name', () => {
    const { root, H } = refusedTest419()
    try {
      const slot = path.join(H, 'job-test-refused.out')
      const now = path.join(H, 'job-test-now.out')
      fs.mkdirSync(slot)
      const names = [...KEPT, 'job-test-refused.out']
      const before = all419(H, names)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK419)
      const job = readJson(path.join(H, 'job.json'))
      // MEASURED first, the reader's finding: no file that the sentence or the record names as the place of the lines is empty
      expect(namedIn(said.last).filter((l) => HOLDS_NONE.test(l))).toEqual([])
      expect(namedBy(H, job)).not.toMatch(HOLDS_NONE)
      // the words of the tool now
      const told = ` (The printed lines of this refusal could not be kept at ${slot}: a folder lies at that path. The refusal printed no line of its own before this sentence, so no file is named for them)`
      expect(said.last.slice(-told.length)).toBe(told)
      expect(lies419(now)).toBe('nothing')
      expect(job).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, lines: NO_LINES })
      expect('out' in job).toBe(false)
      expect(readJson(path.join(H, 'refused.json')).test.why.slice(-told.length + 1)).toBe(told.slice(1))
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      // the folder, the lines of the test that passed, its record, its report and its row are as they were
      expect(all419(H, names)).toEqual(before)
      expect(said.out).not.toContain('the first line the short test that passed printed')
      // the folder is taken away and the same line is run again: the lines of the refusal are kept under their name
      fs.rmdirSync(slot)
      const again = line410(root, 'test')
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(WRONG_PACK419)
      expect(again.last).not.toContain('could not be kept')
      expect(lies419(slot)).toMatch(/^a file /)
      expect(lies419(now)).toBe('nothing')
      const after = readJson(path.join(H, 'job.json'))
      expect(after.out).toBe('job-test-refused.out')
      expect('lines' in after).toBe(false)
      expect(all419(H, KEPT)).toEqual(Object.fromEntries(KEPT.map((n) => [n, before[n]])))
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('419 d 2, command line, the reader\'s second case: the word test with folders at job-test-now.out and at job-test-refused.out: the sentence says, word for word as before, that the lines stand in the report alone, and the record of the work names no folder: it names no file and says the same in words', () => {
    const { root, H } = refusedTest419()
    try {
      const slot = path.join(H, 'job-test-refused.out')
      const now = path.join(H, 'job-test-now.out')
      fs.mkdirSync(slot)
      fs.mkdirSync(now)
      const names = [...KEPT, 'job-test-refused.out', 'job-test-now.out']
      const before = all419(H, names)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK419)
      const told = ` (The printed lines of this refusal could not be kept at ${slot}: a folder lies at that path. They could not be written to ${now} either, and stand in the report alone)`
      expect(said.last.slice(-told.length)).toBe(told)
      const job = readJson(path.join(H, 'job.json'))
      // MEASURED first, the reader's finding: the record names no folder as the place of the lines
      expect(namedBy(H, job)).not.toMatch(HOLDS_NONE)
      expect(job).toMatchObject({ cmd: 'test', state: 'done', verdict: 'FAIL', refused: true, lines: REPORT_ALONE })
      expect('out' in job).toBe(false)
      expect(readJson(path.join(H, 'refused.json')).test.why.slice(-told.length + 1)).toBe(told.slice(1))
      expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
      // both folders, the lines of the test that passed, its record, its report and its row are as they were
      expect(all419(H, names)).toEqual(before)
      expect(said.out).not.toContain('the first line the short test that passed printed')
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 d 3, command line, a refusal that printed a line before it was refused (the upload\'s own test with a stand-in for gh that is not signed in): with a folder at the place of its lines the sentence names job-upload-test-now.out, word for word as before, and that file holds the printed line, as the report does, and the record names it; with a folder there too the line stands in the report alone, and the record names no folder', () => {
    const SIGN_IN = `gh, the GitHub program, is not signed in on this machine, so nothing is sent. Brandon runs this one line in a terminal of his own and answers what it asks, then the upload line is run again: gh auth login`
    const PRINTED = /^gh +gh version 0\.0\.0 \(a stand-in of this test\), found on [^\n]+\n$/
    /** A clone whose origin is a GitHub address, and a stand-in for gh on the path that says its version and is not signed in. */
    const clone = () => {
      const made = scratch410()
      spawnSync('git', ['init', '-q'], { cwd: made.root })
      spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/a-test/a-repo.git'], { cwd: made.root })
      const bin = path.join(made.root, 'stand-in-bin')
      write410(path.join(bin, 'gh'), ['#!/usr/bin/env node', "if (process.argv[2] === '--version') {", "  console.log('gh version 0.0.0 (a stand-in of this test)')", '  process.exit(0)', '}', "console.error('To get started with GitHub CLI, please run:  gh auth login')", 'process.exit(4)', ''].join('\n'))
      fs.chmodSync(path.join(bin, 'gh'), 0o755)
      return { ...made, env: { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` } }
    }
    const word = L.UPLOAD_TEST_WORD
    // a folder at the place of the lines of the refusal: the lines lie in the file of the run, which was read back
    const one = clone()
    try {
      const slot = path.join(one.H, `job-${word}-refused.out`)
      const now = path.join(one.H, `job-${word}-now.out`)
      fs.mkdirSync(slot)
      const said = line410(one.root, word, [], 'fast-watch', one.env)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: ${SIGN_IN} (The printed lines of this refusal could not be kept at ${slot}: a folder lies at that path. They lie in ${now} until this word is run again, and in the report)`)
      expect(namedIn(said.last).filter((l) => HOLDS_NONE.test(l))).toEqual([])
      const held = fs.readFileSync(now, 'utf8')
      expect(held).toMatch(PRINTED)
      expect(fs.readFileSync(path.join(one.H, `report-${word}-refused.txt`), 'utf8')).toContain(held.trimEnd())
      const job = readJson(path.join(one.H, 'job.json'))
      expect(job).toMatchObject({ cmd: word, state: 'done', verdict: 'FAIL', refused: true, out: `job-${word}-now.out` })
      expect('lines' in job).toBe(false)
      expect(lies419(slot)).toBe('a folder that holds 0')
    } finally {
      sweep410(one.root)
    }
    // folders at both places: the line stands in the report alone, and the record says so and names no folder
    const two = clone()
    try {
      const slot = path.join(two.H, `job-${word}-refused.out`)
      const now = path.join(two.H, `job-${word}-now.out`)
      fs.mkdirSync(slot)
      fs.mkdirSync(now)
      const said = line410(two.root, word, [], 'fast-watch', two.env)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: ${SIGN_IN} (The printed lines of this refusal could not be kept at ${slot}: a folder lies at that path. They could not be written to ${now} either, and stand in the report alone)`)
      expect(fs.readFileSync(path.join(two.H, `report-${word}-refused.txt`), 'utf8')).toMatch(/\ngh +gh version 0\.0\.0 \(a stand-in of this test\), found on /)
      const job = readJson(path.join(two.H, 'job.json'))
      // MEASURED first: the record names no folder as the place of the lines
      expect(namedBy(two.H, job)).not.toMatch(HOLDS_NONE)
      expect(job).toMatchObject({ cmd: word, state: 'done', verdict: 'FAIL', refused: true, lines: REPORT_ALONE })
      expect('out' in job).toBe(false)
      expect([lies419(slot), lies419(now)]).toEqual(['a folder that holds 0', 'a folder that holds 0'])
    } finally {
      sweep410(two.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 d 4, command line, work that is stopped while a folder lies at job-<word>-now.out: the record of the stop names no folder, it names no file and says in words that no file holds the printed lines of the run, and the report of the stop holds the line that the work printed; the folder is as it was, and the same line carries on and puts its lines at job-<word>.out', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-419-d-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    const H = path.join(root, 'out', 'work', 'handoff')
    const out = path.join(H, 'job-still-test.out')
    const now = path.join(H, 'job-still-test-now.out')
    const STARTED = 'the stand-in tool is started (frame); work that has not moved for 3 s is ended'
    try {
      fs.mkdirSync(now, { recursive: true })
      const stopped = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain('it stood still')
      const job = readJson(path.join(H, 'job.json'))
      expect(job).toMatchObject({ cmd: 'still-test', state: 'stopped', stops: 1 })
      // MEASURED first: the record names no folder as the place of the lines
      expect(namedBy(H, job)).not.toMatch(HOLDS_NONE)
      expect('out' in job).toBe(false)
      expect(job.lines).toBe('no file holds the printed lines of this run')
      // the line that the work printed is in no file of its lines: the report of the stop holds it
      expect(fs.readFileSync(path.join(H, 'report-still-test.txt'), 'utf8').split('\n').map((l) => l.trim())).toContain(STARTED)
      expect(lies419(now)).toBe('a folder that holds 0')
      expect(lies419(out)).toBe('nothing')
      // the same line carries on and ends well: its lines are put at job-still-test.out, and the record names no other file
      let on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      if (on.code === 3) on = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=frame')
      expect(on.code, on.out).toBe(0)
      expect(on.last).toBe('PASS: the stand-in tool ended well, and its 4 frames are in out/work/handoff/still-test')
      expect(fs.readFileSync(out, 'utf8').split('\n')[0]).toBe(STARTED)
      const done = readJson(path.join(H, 'job.json'))
      expect(done).toMatchObject({ cmd: 'still-test', state: 'done', verdict: 'PASS' })
      expect('out' in done).toBe(false)
      expect('lines' in done).toBe(false)
      expect(lies419(now)).toBe('a folder that holds 0')
    } finally {
      sweep410(root)
    }
  }, 300000)
})

describe('order 419, e: the delivery line gives back a written type', () => {
  it('419 e, the type: deliver names the fields that its callers and its tests read, passedBefore among them, and tsc refuses this file where deliver gives back any again', () => {
    type Given = Awaited<ReturnType<typeof Work.deliver>>
    // the fields that are read: the type names each of them
    const read = (d: Given) => [d.pass, d.why, d.refused, d.rows, d.folder, d.files, d.report, d.reportSha256, d.small, d.pack, d.sources, d.time, d.passedBefore?.file, d.passedBefore?.sha256, d.error]
    // the probe: a field that the type does not name. Where deliver gives back any, the line below the comment is
    // no error, and tsc refuses the comment as one that expects an error where there is none (TS2578)
    // @ts-expect-error the type of a delivery names no such field
    const probe = (d: Given) => d.aFieldThatNoDeliveryGives
    expect(typeof read).toBe('function')
    expect(typeof probe).toBe('function')
    // the source says the same: the type is written at the function, and what it gives back is not laid down as any
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain(' * @returns {Promise<Delivery>}\n */\nexport async function deliver(ctx, reportText) {')
    expect(work).toContain('  /** @type {Delivery} */\n  let done\n')
    expect(work).toContain(' * @property {{ file: string, sha256: string }} [passedBefore]')
  })
})

describe('order 419, b: the record kept aside is made by the rule of a place of the tool: a link at its path is in the way, and nothing is written there or at its far end', () => {
  const passedBefore = (folder: string) => JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: [], small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', command: 'deliver' }, null, 2) + '\n'
  const KEPT = ['deliver.json', 'report-deliver.txt', 'ended.json', 'deliver-passed-before.json']
  /** A delivery that passed before, with its record and its report, and what the refusal says where something is in the way at the aside. */
  const earlier = () => {
    const d = delivery413({ deliver: at410('PASS', 6, { pack: HERE410 }) })
    const record = write410(path.join(d.H, 'deliver.json'), passedBefore(d.folder))
    const report = write410(path.join(d.H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
    const aside = path.join(d.H, 'deliver-passed-before.json')
    const refusal = (lies: string) => `FAIL: nothing is delivered, and nothing on the Desktop and no record is changed: the record of the delivery that passed here before this one stays at ${record}. It must lie safe at ${aside} before a new delivery begins, and it could not be put there: ${lies}. Brandon moves or renames what lies at ${aside}, then the same line is run again`
    return { ...d, record, report, aside, refusal }
  }

  for (const [n, far] of [
    [1, 'report-deliver.txt'],
    [2, 'deliver.json'],
  ] as const) {
    it.skipIf(process.platform === 'win32')(`419 b ${n}, command line: a delivery that passed, and at the path of the aside a link that points to ${far}: the line is refused before any write, the sentence names the path and says that a link lies there, and the record, the report, the row and the link are the same by sha256, by size and by time; nothing is on the Desktop; with the link taken away the same line passes`, (ctx) => {
      const d = earlier()
      try {
        link419(ctx, path.join(d.H, far), d.aside)
        const before = all419(d.H, KEPT)
        const said = d.line()
        expect(said.code, said.out).toBe(1)
        expect(all419(d.H, KEPT)).toEqual(before)
        expect(said.last).toBe(d.refusal('a link lies at that path'))
        expect(fs.existsSync(d.folder)).toBe(false)
        expect(fs.readdirSync(d.desktop)).toEqual([])
        expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
        expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
        // nothing was made beside the link under another name
        expect(fs.readdirSync(d.H).filter((name) => name.includes('.tmp'))).toEqual([])
        // Brandon takes the link away: the same line delivers, and no record is left aside
        fs.unlinkSync(d.aside)
        const again = d.line()
        expect(again.code, again.out).toBe(0)
        expect(again.last).toContain('PASS: the four files and the report are in')
        expect(lies419(d.aside)).toBe('nothing')
      } finally {
        sweep410(d.root)
      }
    }, 240000)
  }

  it.skipIf(process.platform === 'win32')('419 b 3, command line: at the path of the aside lies a second name of a file that is not the tool\'s: that file is the same by sha256, by size and by time after the line, it has its one name again, and the delivery passes', (ctx) => {
    const d = earlier()
    try {
      const far = write410(path.join(d.root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      link419(ctx, far, d.aside, 'second name')
      const before = lies419(far)
      const said = d.line()
      expect(said.code, said.out).toBe(0)
      expect(said.last).toContain('PASS: the four files and the report are in')
      expect(lies419(far)).toBe(before)
      expect(fs.statSync(far).nlink).toBe(1)
      expect(lies419(d.aside)).toBe('nothing')
    } finally {
      sweep410(d.root)
    }
  }, 240000)
})

// The Desktop of these lines is the folder Desktop in a home of the test, as in the tests of order 413: on Windows
// the Desktop is not read from the home, so these tests are skipped there
describe('order 419, c: a file that this run did not put into the folder on the Desktop is a refusal at every moment from the first copy to the last look, and the records and the report of the run before stay as they were', () => {
  const passedBefore = (folder: string) => JSON.stringify({ pass: true, why: `the four files and the report are in ${folder}`, folder, files: [], small: true, pack: HERE410, time: '2026-11-29T05:00:00.000Z', command: 'deliver' }, null, 2) + '\n'
  const KEPT = ['deliver.json', 'report-deliver.txt', 'ended.json']
  /** A delivery that passed before, with its record and its report, and the three files of the run before as they lie. */
  const earlier = () => {
    const d = delivery413({ deliver: at410('PASS', 6, { pack: HERE410 }) })
    const record = write410(path.join(d.H, 'deliver.json'), passedBefore(d.folder))
    write410(path.join(d.H, 'report-deliver.txt'), 'the report of the delivery that passed\n')
    return { ...d, record, before: all419(d.H, KEPT) }
  }
  /** The sentence of order 413 e: the file that this run did not put there, then what this run put there. */
  const stopped = (folder: string, notOurs: string, put: string[], report = false) =>
    `FAIL: stopped in the middle of the delivery to ${folder}: after the copies of this run began, the folder held what this run did not put there: ${notOurs}. This run put these files there: ${put.join(', ')}. They stay as they are, and nothing was deleted. No record of the tool was changed${report ? '' : ', and this run wrote no report there'}. Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. Brandon takes that file out of the folder himself, then the same line is run again: it holds each copy that lies there against the checked file, copies none of them again, and writes the report`
  const REPORT = `${L.TITLE} - Render Report.txt`

  it.skipIf(process.platform === 'win32')('419 c 1, command line, the reader\'s first case: after the first copy a file that is not the tool\'s lies at the name of a copy not yet made. The line is refused with the sentence that names that file and the copies this run put there, and is not recorded as a delivery that failed; deliver.json, ended.json and report-deliver.txt of the run before are the same by sha256, by size and by time, the file is not written over, and no report is on the Desktop. With the file taken out the same line passes: it copies none of the copies again that lie there, and makes the two that were not made', () => {
    const d = earlier()
    try {
      const said = d.line({ fill: { after: 1, name: d.names[2] } })
      expect(said.code, said.out).toBe(1)
      // a refusal, and not a delivery that failed: the three files of the run before are as they were
      expect(all419(d.H, KEPT)).toEqual(d.before)
      expect(said.last).toBe(stopped(d.folder, d.names[2], d.names.slice(0, 2)))
      expect(said.out).not.toContain('a copy on the Desktop is not the file that was checked')
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
      // MEASURED: the folder holds the two copies of this run and the file that came, with its own bytes
      expect(fs.readdirSync(d.folder).sort()).toEqual(d.names.slice(0, 3).sort())
      for (const i of [0, 1]) expect(L.sha256File(path.join(d.folder, d.names[i]))).toBe(d.made[i].sha256)
      expect(fs.readFileSync(path.join(d.folder, d.names[2]), 'utf8')).toBe('a file of a guest')
      // Brandon took the file out: the same line passes, and copies nothing again that lies there
      fs.rmSync(path.join(d.folder, d.names[2]))
      const copies = all419(d.folder, d.names.slice(0, 2))
      const next = d.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
      expect(next.out.split('\n').filter((l) => l.includes('copying ')).map((l) => d.names.find((n) => l.includes(`copying ${n} `)))).toEqual(d.names.slice(2))
      expect(all419(d.folder, d.names.slice(0, 2))).toEqual(copies)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT].sort())
      for (const [i, name] of d.names.entries()) expect(L.sha256File(path.join(d.folder, name))).toBe(d.made[i].sha256)
      expect(readJson(d.record)).toMatchObject({ pass: true, folder: d.folder })
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 2, command line, a name that is filled after the first look by the bytes of the checked file (order 422 point 3, the reader\'s line 55): the file is not taken for a copy of this run. The line is refused with the sentence that names it, nothing more is copied, no report is written, and the three files of the run before are the same by sha256, by size and by time. The same line run again finds the file at its first look, holds it to the checked file as it holds every copy that lies there, and passes', () => {
    const d = earlier()
    try {
      const said = d.line({ fill: { after: 1, name: d.names[2], from: d.made[2].file } })
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(stopped(d.folder, d.names[2], d.names.slice(0, 2)))
      expect(all419(d.H, KEPT)).toEqual(d.before)
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(fs.readdirSync(d.folder).sort()).toEqual(d.names.slice(0, 3).sort())
      expect(L.sha256File(path.join(d.folder, d.names[2]))).toBe(d.made[2].sha256)
      // the same line again: the file lies there before the first copy now, as every copy does that lay there
      const lay = all419(d.folder, d.names.slice(0, 3))
      const next = d.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
      expect(next.out.split('\n').filter((l) => l.includes('copying ')).map((l) => d.names.find((n) => l.includes(`copying ${n} `)))).toEqual(d.names.slice(3))
      expect(all419(d.folder, d.names.slice(0, 3))).toEqual(lay)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT].sort())
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  /** The sentence of order 413 e at the last look: this run wrote the report, and the record that names it. */
  const stoppedAtLast = (H: string, folder: string, notOurs: string, put: string[]) =>
    `FAIL: stopped in the middle of the delivery to ${folder}: after the copies of this run began, the folder held what this run did not put there: ${notOurs}. This run put these files there: ${put.join(', ')}. They stay as they are, and nothing was deleted. No record of the tool was changed but the one that names the report of this run (${path.join(H, Work.DESKTOP_REPORT)}). Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. Brandon takes that file out of the folder himself, then the same line is run again: it holds each copy that lies there against the checked file and the report against that record, copies none of them again, and writes no second report`

  it.skipIf(process.platform === 'win32')('419 c 3, command line, the reader\'s second case: a file that is not the tool\'s comes into the folder as the report is written. The line does not say PASS: at its last look it is refused with the sentence that names that file, the copies and the report this run put there, and the one record that names that report; deliver.json, ended.json and report-deliver.txt of the run before are the same by sha256, by size and by time. With the file taken out the same line passes: it copies nothing again, takes the report as the tool\'s own by that record, and writes no second one', () => {
    const d = earlier()
    try {
      const said = d.line({ atReport: true })
      const report = path.join(d.folder, REPORT)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT, 'Guest.txt'].sort())
      expect(said.code, said.out).toBe(1)
      // a refusal: the three files of the run before are as they were
      expect(all419(d.H, KEPT)).toEqual(d.before)
      expect(said.last).toBe(stoppedAtLast(d.H, d.folder, 'Guest.txt', [...d.names, REPORT]))
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
      // the record of the report is kept apart from the record of the delivery that passed, and names the report by its path, its sha256 and its size
      expect(readJson(path.join(d.H, Work.DESKTOP_REPORT))).toMatchObject({ report, sha256: L.sha256File(report), bytes: fs.statSync(report).size })
      // Brandon took the file out: the same line passes, copies nothing again and writes no second report
      fs.rmSync(path.join(d.folder, 'Guest.txt'))
      const lay = all419(d.folder, [...d.names, REPORT])
      const next = d.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
      expect(next.out).not.toContain('copying ')
      expect(all419(d.folder, [...d.names, REPORT])).toEqual(lay)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT].sort())
      expect(readJson(d.record)).toMatchObject({ pass: true, folder: d.folder, report, reportSha256: L.sha256File(report) })
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 4, command line, a report that a run wrote before its last look refused the line (order 422 point 5, the reader\'s line 63): at the next line it is the tool\'s own only where it reads back as the record of it says. A report at that name with other bytes is a file that is not the tool\'s: the line leaves the folder alone and names it, copies nothing, changes no byte of it, and the three files of the run before stay as they were. A link at the place of that record ends the line before it writes anything', (ctx) => {
    const d = earlier()
    try {
      const first = d.line({ atReport: true })
      expect(first.code, first.out).toBe(1)
      fs.rmSync(path.join(d.folder, 'Guest.txt'))
      const report = path.join(d.folder, REPORT)
      const record = path.join(d.H, Work.DESKTOP_REPORT)
      // the report is changed by another hand: it is not the file that the record names any more
      fs.appendFileSync(report, 'a line that is not the tool\'s\n')
      const lay = all419(d.folder, [...d.names, REPORT])
      const kept = all419(d.H, [...KEPT, Work.DESKTOP_REPORT])
      const said = d.line()
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${d.folder}. It contains other or changed files: ${REPORT}`)
      expect(said.out).not.toContain('copying ')
      expect(all419(d.folder, [...d.names, REPORT])).toEqual(lay)
      expect(all419(d.H, [...KEPT, Work.DESKTOP_REPORT])).toEqual(kept)
      // a link at the place of the record: the line ends before it writes anything
      const his = write410(path.join(d.root, 'far', 'a file that is not the tool\'s.json'), fs.readFileSync(record, 'utf8'))
      fs.rmSync(record)
      link419(ctx, his, record)
      const before = [lies419(his), all419(d.folder, [...d.names, REPORT]), all419(d.H, KEPT), fs.readdirSync(d.H).sort()]
      const linked = d.line()
      expect([lies419(his), all419(d.folder, [...d.names, REPORT]), all419(d.H, KEPT), fs.readdirSync(d.H).sort()], linked.out).toEqual(before)
      expect(linked.code, linked.out).toBe(1)
      expect(linked.last).toBe(inTheWay422(record))
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 5, command line, a copy that is changed after the tool read it back (order 422 point 3, the reader\'s line 57): as the report is written a copy of this run grows, or gets another time of change, or is taken away. The line does not say PASS: at its last look it is refused with the sentence that names that copy and what the look found, and the three files of the run before are the same by sha256, by size and by time. The next line names a copy with other bytes as a changed file and copies it only after Brandon took it out, passes at once over a copy with another time and the same bytes, and copies again a copy that is gone', () => {
    const says = { grows: 'its size is not the one it had when the tool read it back', time: 'its time of change is not the one it had when the tool read it back', gone: 'it lay there when the tool read it back, and is not there any more' }
    for (const how of ['grows', 'time', 'gone'] as const) {
      const d = earlier()
      try {
        const name = d.names[1]
        const copy = path.join(d.folder, name)
        const said = d.line({ change: { how, name } })
        expect(said.code, `${how}: ${said.out}`).toBe(1)
        expect(all419(d.H, KEPT), how).toEqual(d.before)
        const act = how === 'gone' ? 'Brandon looks at the folder himself' : 'Brandon takes that file out of the folder himself'
        expect(said.last).toBe(
          `FAIL: stopped in the middle of the delivery to ${d.folder}: after the copies of this run began, at the last look a file was not as the tool had read it back: ${name} (${says[how]}). This run put these files there: ${[...d.names, REPORT].join(', ')}. They stay as they are, and nothing was deleted. No record of the tool was changed but the one that names the report of this run (${path.join(d.H, Work.DESKTOP_REPORT)}). Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. ${act}, then the same line is run again: it holds each copy that lies there against the checked file and the report against that record, copies none of them again, and writes no second report`,
        )
        expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
        const report = lies419(path.join(d.folder, REPORT))
        const copied = (out: string) => out.split('\n').filter((l) => l.includes('copying ')).map((l) => d.names.find((n) => l.includes(`copying ${n} `)))
        if (how === 'grows') {
          const changed = lies419(copy)
          const next = d.line()
          expect(next.code, next.out).toBe(1)
          expect(next.last).toBe(`FAIL: left the Desktop folder alone at ${d.folder}. It contains other or changed files: ${name}`)
          expect(lies419(copy)).toBe(changed)
          expect(all419(d.H, KEPT)).toEqual(d.before)
          fs.rmSync(copy)
        }
        const last = d.line()
        expect(last.code, `${how}: ${last.out}`).toBe(0)
        expect(last.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
        expect(copied(last.out), how).toEqual(how === 'time' ? [] : [name])
        expect(lies419(path.join(d.folder, REPORT))).toBe(report)
        for (const [i, n] of d.names.entries()) expect(L.sha256File(path.join(d.folder, n))).toBe(d.made[i].sha256)
        expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT].sort())
      } finally {
        sweep410(d.root)
      }
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 6, command line, a FAIL while a file that is not the tool\'s lies in the folder (order 422 point 3, the reader\'s line 58): a file of a guest comes after the first copy and a program holds the third copy open. The line lists the folder before it records anything: it is refused with the sentence that names the file of the guest and the two copies this run put there, and says after it what else was so; it is not recorded as a delivery that failed, and deliver.json, ended.json and report-deliver.txt of the run before are the same by sha256, by size and by time. With the file taken out and the program closed the same line passes and copies only the two that were not made', () => {
    const d = earlier()
    try {
      const said = d.line({ hold: 3, drop: 1 })
      expect(said.code, said.out).toBe(1)
      // a refusal, and not a delivery that failed: the three files of the run before are as they were
      expect(all419(d.H, KEPT)).toEqual(d.before)
      expect(said.last).toBe(`${stopped(d.folder, 'Guest.txt', d.names.slice(0, 2))}. What else was so when the line stopped, and is not recorded either: ${L.heldSentence(d.names[2])}`)
      expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
      expect(lastLineOf(path.join(d.H, 'report-deliver-refused.txt'))).toBe(said.last)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names.slice(0, 2), 'Guest.txt'].sort())
      // without the file of the guest the same hold stays a FAIL that is recorded, as before
      fs.rmSync(path.join(d.folder, 'Guest.txt'))
      const copies = all419(d.folder, d.names.slice(0, 2))
      const held = d.line({ hold: 1 })
      expect(held.code, held.out).toBe(1)
      expect(held.last.startsWith(`FAIL: ${L.heldSentence(d.names[2])}`), held.last).toBe(true)
      expect(readJson(d.record)).toMatchObject({ pass: false })
      // the program is closed: the same line passes and copies only what was not made
      const next = d.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
      expect(next.out.split('\n').filter((l) => l.includes('copying ')).map((l) => d.names.find((n) => l.includes(`copying ${n} `)))).toEqual(d.names.slice(2))
      expect(all419(d.folder, d.names.slice(0, 2))).toEqual(copies)
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 7, command line, the folder is not the folder of the first look any more (order 422 point 3, the reader\'s line 54): after the second copy the folder is moved away, and a link to a folder that is not the tool\'s, or another folder, lies at its path. The line writes nothing more: no file comes into what lies at the path now, and the line is refused with the sentence that names the path, what lay there at the first look and what lies there now; the three files of the run before are the same by sha256, by size and by time. With the folder put back the same line passes and copies only the two that were not made', (ctx) => {
    for (const how of ['link', 'folder'] as const) {
      const d = earlier()
      try {
        const far = path.join(d.root, 'far', 'a folder of Brandon\'s')
        fs.mkdirSync(far, { recursive: true })
        if (how === 'link') {
          // where this machine does not let a test make a link, the test says so and is skipped
          link419(ctx, far, path.join(d.root, 'a link of the test'))
        }
        const away = `${d.folder} moved away`
        const said = d.line({ swap: { after: 2, to: how === 'link' ? far : '' } })
        // MEASURED first: nothing was written into what lies at the path now, and the two copies lie where they were made
        expect(fs.readdirSync(far), `${how}: ${said.out}`).toEqual([])
        expect(fs.readdirSync(d.folder), `${how}: ${said.out}`).toEqual([])
        expect(fs.readdirSync(away).sort()).toEqual(d.names.slice(0, 2).sort())
        expect(said.code, said.out).toBe(1)
        expect(all419(d.H, KEPT), how).toEqual(d.before)
        const now = how === 'link' ? `a link lies there now, which leads to ${far}` : 'another folder lies there now'
        expect(said.last).toBe(
          `FAIL: the delivery stopped and wrote nothing more: what lies at the path of its folder on the Desktop is not what lay there at the first look. The path is ${d.folder}. At the first look nothing lay there, and this run made its folder there; ${now}. This run had put these files into its folder: ${d.names.slice(0, 2).join(', ')}. Nothing was deleted. No record of the tool was changed, and this run wrote no report there. Tell Brandon this sentence whole, and do not delete, rename, or replace anything in either place. Brandon puts back at that path the folder that lay there before, or moves away what lies there now, then the same line is run again`,
        )
        expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
        // Brandon puts the folder back: the same line passes and copies only what was not made
        if (how === 'link') fs.unlinkSync(d.folder)
        else fs.rmdirSync(d.folder)
        fs.renameSync(away, d.folder)
        const copies = all419(d.folder, d.names.slice(0, 2))
        const next = d.line()
        expect(next.code, next.out).toBe(0)
        expect(next.last).toContain(`PASS: the four files and the report are in ${d.folder}`)
        expect(next.out.split('\n').filter((l) => l.includes('copying ')).map((l) => d.names.find((n) => l.includes(`copying ${n} `)))).toEqual(d.names.slice(2))
        expect(all419(d.folder, d.names.slice(0, 2))).toEqual(copies)
        expect(fs.readdirSync(far)).toEqual([])
      } finally {
        sweep410(d.root)
      }
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('419 c 8, command line, the path of the folder (order 422 point 3, the reader\'s line 54, and its line 33): a link above the Desktop is the owner\'s own and is resolved once, so that the line passes and names the folder by its real path in its sentence and in its record; a link at the name of the folder itself is in the way, and so is a file: the line is refused before any copy with a sentence that names the path and says what lies there, the link is not followed and not removed, and no record changes', (ctx) => {
    const above = earlier()
    try {
      // a Desktop that is kept in another place: the Desktop of the home is a link to it
      const real = path.join(above.root, 'kept in another place', 'Desktop')
      fs.mkdirSync(real, { recursive: true })
      fs.rmdirSync(above.desktop)
      link419(ctx, real, above.desktop)
      const folder = path.join(real, path.basename(above.folder))
      const said = above.line()
      expect(said.code, said.out).toBe(0)
      expect(said.last).toContain(`PASS: the four files and the report are in ${folder}.`)
      expect(readJson(above.record)).toMatchObject({ pass: true, folder, report: path.join(folder, REPORT) })
      expect(fs.readdirSync(folder).sort()).toEqual([...above.names, REPORT].sort())
      expect(lies419(above.desktop)).toBe(`a link to ${real}`)
      // a record that names the folder and the report by the path through the link, as a line before this order
      // wrote it, names the same place: the same line passes, copies nothing again and writes no second report
      const through = path.join(above.desktop, path.basename(folder))
      const record = readJson(above.record)
      write410(above.record, JSON.stringify({ ...record, folder: through, report: path.join(through, REPORT) }))
      fs.rmSync(path.join(above.H, 'desktop-report.json'), { force: true })
      const lay = all419(folder, [...above.names, REPORT])
      const next = above.line()
      expect(next.code, next.out).toBe(0)
      expect(next.last).toContain(`PASS: the four files and the report are in ${folder}.`)
      expect(next.out).not.toContain('copying ')
      expect(all419(folder, [...above.names, REPORT])).toEqual(lay)
    } finally {
      sweep410(above.root)
    }
    for (const what of ['link', 'file'] as const) {
      const d = earlier()
      try {
        const far = path.join(d.root, 'far', 'a folder of Brandon\'s')
        fs.mkdirSync(far, { recursive: true })
        if (what === 'link') link419(ctx, far, d.folder)
        else write410(d.folder, 'a file of Brandon\'s\n')
        const lay = lies419(d.folder)
        const said = d.line()
        expect(said.code, said.out).toBe(1)
        expect(said.last).toBe(`FAIL: nothing is delivered: ${d.folder} is where the tool makes the folder of the delivery, and ${what === 'link' ? 'a link lies at that path' : 'a file lies at that path'}. The tool does not follow what lies there, and does not write to it, empty it or remove it. No record of the tool was changed. Brandon moves or renames what lies at ${d.folder}, then the same line is run again`)
        expect(lies419(d.folder)).toBe(lay)
        expect(fs.readdirSync(far)).toEqual([])
        expect(all419(d.H, KEPT)).toEqual(d.before)
        expect(readJson(path.join(d.H, 'refused.json')).deliver).toMatchObject({ state: 'FAIL', refused: true })
        expect(fs.existsSync(path.join(d.H, 'deliver-passed-before.json'))).toBe(false)
      } finally {
        sweep410(d.root)
      }
    }
  }, 240000)
})

describe('order 419, c, with order 422 point 3 (the reader\'s lines 62 and 39), the clean: it takes the real paths of its roots, of the folder on the Desktop and of the report when it checks that none lies in another, writes the list of what it removes before it removes anything, and removes what stands on that list and nothing that came later', () => {
  const DONE = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: at410('PASS', 6, { pack: HERE410 }) }
  const LATER = 'a file that came later'
  const FAR = 'the bytes of a file that is not the tool\'s\n'
  /**
   * A clone where the delivery passed, with trees of the tool as it leaves them, and a file that node loads before
   * the tool. It stands in for what happens on the machine between the tool's look at what it removes and its
   * first removal: the first time the clean asks how much disk is free, which it does once before it deletes, the
   * file notes what lies there (`seen`), puts the files of `later` into the folders, and where `swap` names a
   * folder, moves it out of the work folders and puts a link to another folder at its path. The tool itself has no switch for it.
   */
  const cleaned = (deliver: (desk: string, root: string) => Record<string, unknown> = () => ({})) => {
    const { root, H } = scratch410({ ended: DONE })
    const desk = path.join(root, 'desk')
    const files = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(desk, `${kind}.bin`), `the ${kind} that was delivered`)))
    const report = write410(path.join(desk, 'report.txt'), 'the report on the Desktop')
    const record = { pass: true, pack: HERE410, files, report, reportSha256: L.sha256File(report) }
    write410(path.join(H, 'deliver.json'), JSON.stringify({ ...record, ...deliver(desk, root) }))
    own422(H, ['small-pack', 'test'], ['out/master', 'out/work'])
    const own = [
      write410(path.join(root, 'out', 'master', 'film-b', 'a-chunk.mp4'), 'a chunk'),
      write410(path.join(root, 'out', 'work', 'master', 'film-b', 'frames-000000-000005', '000000.png'), 'a frame'),
      write410(path.join(root, 'out', 'work', 'master', 'film-b', 'frames-000000-000005', '000001.png'), 'a frame'),
      write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film'),
      write410(path.join(H, 'small-pack', 'opening.bin'), 'the small pack'),
      write410(path.join(H, 'heartbeat.json'), '{}'),
    ]
    const list = path.join(H, 'clean-list.json')
    const seen = path.join(root, 'seen-before-the-first-removal.json')
    const preload = write410(
      path.join(root, 'before-the-tool.cjs'),
      [
        "const fs = require('node:fs')",
        "const path = require('node:path')",
        'const real = fs.statfsSync',
        'let done = false',
        'fs.statfsSync = function (...args) {',
        "  if (!done && /\\bat (?:[\\w$]+\\.)?clean \\(/.test(String(new Error('where').stack))) {",
        '    done = true',
        "    const own = process.env.TEST_OWN.split('|')",
        "    fs.writeFileSync(process.env.TEST_SEEN, JSON.stringify({ list: fs.existsSync(process.env.TEST_LIST) ? fs.readFileSync(process.env.TEST_LIST, 'utf8') : null, there: own.filter((f) => fs.existsSync(f)).length, of: own.length }))",
        "    for (const f of (process.env.TEST_LATER || '').split('|').filter(Boolean)) {",
        '      fs.mkdirSync(path.dirname(f), { recursive: true })',
        `      fs.writeFileSync(f, '${LATER}')`,
        '    }',
        '    if (process.env.TEST_SWAP) {',
        "      const [at, to, away] = process.env.TEST_SWAP.split('|')",
        '      fs.renameSync(at, away)',
        "      fs.symlinkSync(to, at, 'junction')",
        '    }',
        '  }',
        '  return real.apply(fs, args)',
        '}',
      ].join('\n') + '\n',
    )
    const line = ({ later = [] as string[], swap = null as null | { at: string; to: string; away: string } } = {}) =>
      line410(root, 'clean', [], 'fast-watch', { NODE_OPTIONS: `--require ${preload.split(path.sep).join('/')}`, TEST_OWN: own.join('|'), TEST_SEEN: seen, TEST_LIST: list, TEST_LATER: later.join('|'), TEST_SWAP: swap ? `${swap.at}|${swap.to}|${swap.away}` : '' })
    return { root, H, desk, files, report, own, list, seen, line }
  }
  const short = (root: string, f: string) => path.relative(root, f).split(path.sep).join('/')
  const noNumbers = (said: string) => said.replace(/and [\d.]+ GB of disk is regained \([\d.]+ GB free now\)/, 'and N GB of disk is regained (N GB free now)')

  it('419 c 9, command line, the clean line removes what stands on its list and nothing that came later: two files and a folder that come into the work folders after the tool has looked, and before its first removal, lie there after the line with their bytes, and the sentence names each. The list lies in clean-list.json before anything is removed, it names every entry that goes and none that came later, and the report holds it line by line', () => {
    const c = cleaned()
    try {
      const later = [path.join(c.root, 'out', 'work', 'master', 'film-b', 'came-later.txt'), path.join(c.root, 'out', 'work', 'master', 'a folder that came later', 'notes.txt'), path.join(c.root, 'out', 'master', 'later.txt')]
      const said = c.line({ later })
      // MEASURED first: what came later lies there, with its bytes
      for (const f of later) expect(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : 'removed', `${f}: ${said.out}`).toBe(LATER)
      expect(said.code, said.out).toBe(0)
      // what stood on the list is gone
      for (const f of c.own) expect(fs.existsSync(f), f).toBe(false)
      for (const d of [path.join(c.root, 'out', 'work', 'master', 'film-b', 'frames-000000-000005'), path.join(c.root, 'out', 'master', 'film-b'), path.join(c.H, 'test'), path.join(c.H, 'small-pack')]) expect(lies419(d), d).toBe('nothing')
      const listName = short(c.root, c.list)
      const left = [later[0], path.dirname(later[1]), later[2]].map((f) => `${short(c.root, f)} (it came after the list was written)`)
      expect(noNumbers(said.last)).toBe(`PASS: the work files are deleted and N GB of disk is regained (N GB free now). The delivered files on the Desktop, the reports and the clone itself stay. Not deleted, because what lies there was not on the list that the tool wrote before it deleted anything (${listName}): ${left.join(', ')}`)
      // the list was written before anything was removed: when the tool asked for the free disk before its first
      // removal, the list lay there and every file of the tool lay there still
      const seen = readJson(c.seen)
      expect({ there: seen.there, of: seen.of }).toEqual({ there: c.own.length, of: c.own.length })
      expect(seen.list).toBe(fs.readFileSync(c.list, 'utf8'))
      const entries = readJson(c.list).entries as { path: string; is: string }[]
      const paths = entries.map((e) => e.path)
      for (const f of c.own) expect(entries).toContainEqual({ path: short(c.root, f), is: 'file' })
      for (const d of ['out/master', 'out/master/film-b', 'out/work/master', 'out/work/master/film-b', 'out/work/master/film-b/frames-000000-000005', `${short(c.root, c.H)}/test`, `${short(c.root, c.H)}/small-pack`]) expect(entries).toContainEqual({ path: d, is: 'folder' })
      for (const f of [...later, path.dirname(later[1])]) expect(paths).not.toContain(short(c.root, f))
      // a folder stands before what lies in it, and nothing that is kept stands on the list
      for (const p of paths) if (p.includes('/') && paths.includes(path.posix.dirname(p))) expect(paths.indexOf(path.posix.dirname(p)), p).toBeLessThan(paths.indexOf(p))
      for (const kept of ['deliver.json', 'trees.json', 'clean-list.json']) expect(paths).not.toContain(`${short(c.root, c.H)}/${kept}`)
      expect(paths.filter((p) => /\/report-[^/]*\.txt$/.test(p))).toEqual([])
      // the report holds the list, line by line, and names what was not deleted
      const report = fs.readFileSync(path.join(c.H, 'report-clean.txt'), 'utf8').split('\n')
      const at = report.findIndex((l) => l.startsWith(`THE LIST of what this line deleted, written to ${listName} before anything was deleted. ${entries.length} entries, a folder before what lay in it:`))
      expect(at).toBeGreaterThan(0)
      expect(report.slice(at + 1, at + 1 + entries.length)).toEqual(entries.map((e) => `  ${e.is.padEnd(6)} ${e.path}`))
      for (const l of left) expect(report).toContain(`  LOOK  not deleted, because what lies there was not on the list: ${l}`)
      expect(lastLineOf(path.join(c.H, 'report-clean.txt'))).toBe(said.last)
      // the delivered files and the report on the Desktop are as they were
      for (const f of c.files) expect(L.sha256File(f.file)).toBe(f.sha256)
      // MEASURED, and a limit that the file says: the folders are the tool's own, so the next clean line takes
      // what lies in them then. The file tells the agent not to run the line again before Brandon has read the sentence
      const next = c.line()
      expect(next.code, next.out).toBe(0)
      expect(noNumbers(next.last)).toBe('PASS: the work files are deleted and N GB of disk is regained (N GB free now). The delivered files on the Desktop, the reports and the clone itself stay')
      for (const f of later) expect(fs.existsSync(f), f).toBe(false)
    } finally {
      sweep410(c.root)
    }
  }, 240000)

  it('419 c 10, command line, the clean line and the paths it checks: a report of the delivery that lies inside a work folder, and work folders that lie inside the folder of the delivery, each end the line with a refusal that names the path, and nothing is deleted: not the report, and no work file', () => {
    // one: the record names a report inside a work folder
    const inside = cleaned((_desk, root) => {
      const report = write410(path.join(root, 'out', 'work', 'master', 'the report.txt'), 'the report of the delivery')
      return { report, reportSha256: L.sha256File(report) }
    })
    try {
      const report = path.join(inside.root, 'out', 'work', 'master', 'the report.txt')
      const said = inside.line()
      expect(fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : 'removed', said.out).toBe('the report of the delivery')
      for (const f of inside.own) expect(fs.existsSync(f), f).toBe(true)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: the report on the Desktop (${report}) is inside the render work folders, so the work files stay`)
      expect(readJson(path.join(inside.H, 'refused.json')).clean).toMatchObject({ state: 'FAIL', refused: true })
      expect(fs.existsSync(inside.list)).toBe(false)
    } finally {
      sweep410(inside.root)
    }
    // two: the folder of the delivery is the clone itself, so the work folders lie inside it
    const around = cleaned((_desk, root) => {
      const files = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(root, `${kind}.bin`), `the ${kind} that was delivered`)))
      const report = write410(path.join(root, 'report.txt'), 'the report on the Desktop')
      return { folder: root, files, report, reportSha256: L.sha256File(report) }
    })
    try {
      const said = around.line()
      for (const f of around.own) expect(fs.existsSync(f), `${f}: ${said.out}`).toBe(true)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: the render work folders are inside the folder of the delivery (${fs.realpathSync(around.root)}), so the work files stay`)
      expect(readJson(path.join(around.H, 'refused.json')).clean).toMatchObject({ state: 'FAIL', refused: true })
      expect(fs.existsSync(around.list)).toBe(false)
    } finally {
      sweep410(around.root)
    }
  }, 240000)

  it('419 c 11, command line, the clean line never follows a link: a link that lies in a work folder is taken away as a link, and a folder of the list that is moved away after the tool has looked, with a link to another folder at its path, is not gone through. What the links lead to is as it was, file by file, and the sentence names the path where the folder of the list does not lie any more', (ctx) => {
    const c = cleaned()
    try {
      // a folder that is not the tool's, with the same names in it as the folder of the list
      const far = path.join(c.root, 'far')
      const theirs = [write410(path.join(far, 'frames-000000-000005', '000000.png'), FAR), write410(path.join(far, 'frames-000000-000005', '000001.png'), FAR), write410(path.join(far, 'notes.txt'), FAR)]
      // a link in a work folder: where this machine does not let a test make one, the test says so and is skipped
      const link = path.join(c.root, 'out', 'master', 'film-b', 'a-link')
      link419(ctx, theirs[2], link)
      const at = path.join(c.root, 'out', 'work', 'master', 'film-b')
      const away = path.join(c.root, 'the folder that was moved away')
      const said = c.line({ swap: { at, to: far, away } })
      for (const f of theirs) expect(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : 'removed', `${f}: ${said.out}`).toBe(FAR)
      expect(said.code, said.out).toBe(0)
      expect(lies419(link)).toBe('nothing')
      expect(fs.lstatSync(at).isSymbolicLink()).toBe(true)
      // the folder that was moved away holds what it held: the tool did not go after it
      expect(fs.readdirSync(path.join(away, 'frames-000000-000005')).sort()).toEqual(['000000.png', '000001.png'])
      expect(noNumbers(said.last)).toBe(`PASS: the work files are deleted and N GB of disk is regained (N GB free now). The delivered files on the Desktop, the reports and the clone itself stay. Not deleted, because what lies there was not on the list that the tool wrote before it deleted anything (${short(c.root, c.list)}): ${short(c.root, at)} (a link lies there now, and a folder lay there when the list was written)`)
      expect(readJson(c.list).entries).toContainEqual({ path: short(c.root, link), is: 'link' })
    } finally {
      sweep410(c.root)
    }
  }, 240000)
})

/** Order 422: a clone of a test that holds the tools alone, for the word of the tool's own tests that starts a stand-in and draws nothing. */
const standInClone422 = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
  fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
  const H = path.join(root, 'out', 'work', 'handoff')
  fs.mkdirSync(H, { recursive: true })
  const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
  /** The word still-test with a stand-in that ends well, followed to its end. */
  const line = () => {
    let said = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=slow')
    for (let i = 0; i < 6 && said.code === 3; i++) said = line410(root, 'still-test', [], 'fast-watch,still=3,stand-in=slow')
    return said
  }
  return { root, H, far, line }
}
/** Order 422, point 2: the sentence of a line that ends before it writes anything, because one of its places is in the way. */
const inTheWay422 = (place: string, words = 'a link lies at that path', at = place) => `FAIL: ${L.placeSays(place, { path: at, words })}`

describe('order 422, point 2, a record: no record of the handoff is written through a link or in its place, and what is not a plain file at a record is not removed', () => {
  it('422 f 1 a, command line, the word test, with a link at refused.json that points to the report of the short test that passed: the line ends before it writes anything, FAIL and exit 1; its sentence names the path and says that a link lies there; the link is not followed, not written and not removed, and no record and no report is made or changed', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const place = path.join(H, 'refused.json')
      link419(ctx, path.join(H, 'report-test.txt'), place)
      const names = ['test.json', 'report-test.txt', 'ended.json', 'job-test.out', 'refused.json', 'job.json', 'job-seen.json', 'heartbeat.json', 'report-test-refused.txt', 'job-test-now.out', 'job-test-refused.out']
      const before = all419(H, names)
      const said = line410(root, 'test')
      expect(said.code, said.out).toBe(1)
      // the link is there as it was, and its far end holds its bytes: MEASURED by sha256, size and time
      expect(all419(H, names)).toEqual(before)
      expect(lies419(place)).toMatch(/^a link to /)
      expect(said.last).toBe(inTheWay422(place))
      expect(said.last).toContain(`${place} is a place of this tool, and a link lies at that path`)
      expect(fs.readdirSync(H).filter((name) => name.includes('.tmp'))).toEqual([])
      // Brandon takes the link away: the same line is refused for its own reason, and records that
      fs.unlinkSync(place)
      const again = line410(root, 'test')
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(WRONG_PACK419)
      expect(readJson(place).test).toMatchObject({ state: 'FAIL', refused: true })
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('422 f 1 b, command line, a word that starts a tool, with a second name of a file that is not the tool\'s at children.json: the word ends well, and that file is the same by sha256, by size and by time; with a link there in its place the line ends before it writes anything and names the path', (ctx) => {
    const made = standInClone422()
    try {
      const place = path.join(made.H, 'children.json')
      link419(ctx, made.far, place, 'second name')
      const before = lies419(made.far)
      const said = made.line()
      expect(said.code, said.out).toBe(0)
      expect(said.last).toContain('PASS: the stand-in tool ended well')
      // MEASURED: the file under its other name holds its bytes, and has its one name again
      expect(lies419(made.far)).toBe(before)
      expect(fs.readFileSync(made.far, 'utf8')).toBe('the bytes of a file that is not the tool\'s\n')
      expect(fs.statSync(made.far).nlink).toBe(1)
      // a link at the same place: the line writes nothing and names it
      fs.rmSync(place, { force: true })
      link419(ctx, made.far, place)
      const names = ['children.json', 'job.json', 'job-seen.json', 'heartbeat.json', 'ended.json', 'report-still-test.txt']
      const facts = all419(made.H, names)
      const refused = line410(made.root, 'still-test', [], 'fast-watch,still=3,stand-in=slow')
      // MEASURED first: the link is there as it was, and no record changed
      expect(all419(made.H, names)).toEqual(facts)
      expect(lies419(made.far)).toBe(before)
      expect(refused.code, refused.out).toBe(1)
      expect(refused.last).toBe(inTheWay422(place))
    } finally {
      sweep410(made.root)
    }
  }, 300000)

  it('422 f 1 c, command line: a folder of the tool that is a link (out/work points to a folder that is not the tool\'s): no line writes beyond it. The status and the word test end before they write anything, name the link and say that a folder of the tool belongs there, and the far folder holds what it held', (ctx) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    try {
      fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
      const far = path.join(root, 'far')
      write410(path.join(far, 'handoff', 'ended.json'), '{"a record": "that is not the tool\'s"}\n')
      fs.mkdirSync(path.join(root, 'out'))
      const work = path.join(root, 'out', 'work')
      try {
        fs.symlinkSync(far, work, 'junction')
      } catch (e) {
        console.log(`SKIPPED, not run on this machine: it does not let a test make a link to a folder (${(e as NodeJS.ErrnoException).code})`)
        ctx.skip()
      }
      const before = { names: fs.readdirSync(path.join(far, 'handoff')), record: lies419(path.join(far, 'handoff', 'ended.json')) }
      const H = path.join(work, 'handoff')
      for (const word of ['status', 'test', 'deliver']) {
        const said = line410(root, word)
        // MEASURED first: nothing was written beyond the link
        expect({ names: fs.readdirSync(path.join(far, 'handoff')), record: lies419(path.join(far, 'handoff', 'ended.json')) }).toEqual(before)
        expect(said.code, said.out).toBe(1)
        expect(said.last).toBe(inTheWay422(path.join(H, 'job.json'), `a link lies at ${work}, where a folder of this tool belongs on the way to that path`, work))
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  }, 120000)

  it('422 f 1 e, by the function: a tool is started while a link lies at the record of the started tools (children.json): nothing is written through the link, the file at its far end is the same by sha256, by size and by time, the link stays, and the log of the word names the path and says that a link lies there', async (ctx) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    try {
      const far = write410(path.join(dir, 'far.txt'), 'the bytes of a file that is not the tool\'s\n')
      const H = path.join(dir, 'handoff')
      fs.mkdirSync(H)
      const place = path.join(H, 'children.json')
      link419(ctx, far, place)
      const before = { far: lies419(far), link: lies419(place) }
      const notes: string[] = []
      const ran = await Work.runFile({ H, note: (l: string) => notes.push(l) }, process.execPath, ['-e', 'console.log("a tool that ends at once")'])
      expect(ran.code).toBe(0)
      expect({ far: lies419(far), link: lies419(place) }).toEqual(before)
      expect(notes.join('\n')).toContain(`the record of the started tools could not be written at ${place}: a link lies at that path`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('422 f 1 d, by the function: the handoff writes no record through the writer of tools/lib/paths.mjs, and its own writer makes a record new: a second name of the record keeps its bytes, a link at its place is refused and stays, and a link on the way to it is refused', (ctx) => {
    for (const f of ['handoff-work.mjs', 'handoff-upload.mjs', 'handoff-owned-files.mjs', 'handoff-processes.mjs']) {
      const text = fs.readFileSync(rel('tools', 'lib', f), 'utf8')
      expect(/import \{[^}]*\bwriteJson\b[^}]*\} from '\.\/paths\.mjs'/.test(text), f).toBe(false)
    }
    expect(fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')).not.toContain('fs.writeFileSync(f, text)')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    try {
      const record = write410(path.join(dir, 'approval-render.json'), '{"yes": "of the test before"}\n')
      const other = path.join(dir, 'kept elsewhere.json')
      link419(ctx, record, other, 'second name')
      const before = lies419(other)
      Place.putJson(record, { yes: 'of this test' })
      expect(readJson(record)).toEqual({ yes: 'of this test' })
      expect(lies419(other)).toBe(before)
      const linked = path.join(dir, 'chunk-ledger.json')
      link419(ctx, other, linked)
      expect(() => Place.putJson(linked, { drawn: {} })).toThrow('a link lies at that path')
      expect(lies419(linked)).toMatch(/^a link to /)
      expect(() => Place.takeAway(linked)).toThrow('a link lies at that path')
      expect(lies419(linked)).toMatch(/^a link to /)
      expect(lies419(other)).toBe(before)
      expect(fs.readdirSync(dir).filter((name) => name.includes('.tmp'))).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('order 422, point 2, a report or a file of messages: no report of the handoff and no file of its messages is written through a link or in its place', () => {
  const LINUX = process.platform === 'linux'
  const BUILT = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
  const FAR = 'the bytes of a file that is not the tool\'s\n'
  const far422 = (root: string) => write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), FAR)
  /** A second name of a file that is not the tool's at a place, then a link there: what each line does, by the same measure. */
  const bothWays = (ctx: { skip: () => void }, root: string, H: string, name: string, run: () => { code: number | null, last: string, out: string }, ended: (said: { code: number | null, last: string, out: string }) => void) => {
    const far = far422(root)
    const place = path.join(H, name)
    link419(ctx, far, place, 'second name')
    const before = lies419(far)
    const said = run()
    // MEASURED first: the file under its other name holds its bytes, by sha256, by size and by time
    expect(lies419(far), said.out).toBe(before)
    expect(fs.readFileSync(far, 'utf8')).toBe(FAR)
    expect(fs.statSync(far).nlink, said.out).toBe(1)
    ended(said)
    // the report at the place is a new file of the tool, and no scratch name is left beside it
    expect(lies419(place)).toMatch(/^a file /)
    expect(fs.readdirSync(H).filter((n) => n.includes('.tmp'))).toEqual([])
    // a link at the same place: the line ends before it writes anything, and names the path
    fs.rmSync(place)
    link419(ctx, far, place)
    const facts = all419(H, fs.readdirSync(H))
    const refused = run()
    expect(lies419(far), refused.out).toBe(before)
    expect(all419(H, fs.readdirSync(H))).toEqual(facts)
    expect(refused.code, refused.out).toBe(1)
    expect(refused.last).toBe(inTheWay422(place))
    return { far, place, before }
  }

  it('422 f 2 a, command line, the status line, with a second name of a file that is not the tool\'s at report-status.txt: the status ends as it does, its report is a new file, and that file is the same by sha256, by size and by time; with a link there the line ends before it writes anything, FAIL and exit 1, and names the path', (ctx) => {
    const { root, H } = scratch410({ ended: PASSED419 })
    try {
      bothWays(ctx, root, H, 'report-status.txt', () => line410(root, 'status'), (said) => {
        expect(said.code, said.out).toBe(0)
        expect(said.last).toMatch(/^PASS: this is the clone of the film, at /)
        expect(lastLineOf(path.join(H, 'report-status.txt'))).toBe(said.last)
      })
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('422 f 2 b, command line, the word test that is refused, with a second name of a file that is not the tool\'s at report-test-refused.txt: the refusal is said and recorded as it is, its report is a new file, and that file is the same by sha256, by size and by time; with a link there the line ends before it writes anything and names the path', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      bothWays(ctx, root, H, 'report-test-refused.txt', () => line410(root, 'test'), (said) => {
        expect(said.code, said.out).toBe(1)
        expect(said.last).toMatch(WRONG_PACK419)
        expect(lastLineOf(path.join(H, 'report-test-refused.txt'))).toBe(said.last)
        // the report of the test that passed is as it was
        expect(fs.readFileSync(path.join(H, 'report-test.txt'), 'utf8')).toBe('the report of the short test that passed\n')
      })
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('422 f 2 c, command line, a render whose process is gone, with a second name of a file that is not the tool\'s at report-render.txt: the stop is said, its report is a new file, and that file is the same by sha256, by size and by time; with a link there the next line ends before it writes anything and names the path', (ctx) => {
    const { root, H } = scratch410({ ended: PASSED419 })
    try {
      let first = true
      bothWays(ctx, root, H, 'report-render.txt', () => {
        if (first) killed410(H)
        first = false
        return line410(root, 'render')
      }, (said) => {
        expect(said.code, said.out).toBe(1)
        expect(said.last).toContain('FAIL: "render" was stopped before it ended: its process is gone')
        expect(said.out).toContain(`THE REPORT   ${path.join(H, 'report-render.txt')}`)
        expect(lastLineOf(path.join(H, 'report-render.txt'))).toBe(said.last)
      })
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('422 f 2 d, command line, a stop on record that is said later with other words (another opening pack since), while the report of the stop has a second name that Brandon kept: the report at its place holds the new words as a new file, and the file under the second name holds the old words, the same by sha256, by size and by time', (ctx) => {
    const { root, H } = scratch410({ ended: PASSED419 })
    try {
      const why = '"render" was stopped before it ended: it stood still: nothing moved for 45 min (no line of the tool it had started, no new frame, no file of the work that grew), so the tool ended it and the browsers it had recorded. The last line that tool wrote: "frame 118 of film-b". Nothing finished is lost. Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: node tools/handoff.mjs render'
      const report = path.join(H, 'report-render.txt')
      const old = ['THE WORK OF "render" STOOD STILL AND WAS ENDED BY THE TOOL ITSELF.', '-'.repeat(100), L.verdictLine('FAIL', why), ''].join('\n')
      fs.writeFileSync(report, old)
      fs.writeFileSync(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
      fs.writeFileSync(path.join(H, 'ended.json'), JSON.stringify({ ...readJson(path.join(H, 'ended.json')), render: at410('FAIL', 9, { why, died: true, pack: HERE410 }) }))
      fs.writeFileSync(path.join(H, 'job.json'), JSON.stringify({ id: 'render-422', cmd: 'render', state: 'stopped', pid: null, started: new Date().toISOString(), stops: 1, doneBefore: 118, final: false, why, said: false }))
      // Brandon keeps the report under a second name
      const kept = path.join(root, 'the report I kept.txt')
      link419(ctx, report, kept, 'second name')
      const before = lies419(kept)
      // a pull that brings another opening pack and leaves the engine as it was
      const manifest = path.join(root, 'render', 'opening-pack', 'manifest.json')
      const text = JSON.stringify({ ...readJson(manifest), background: '#fbfbfa' })
      fs.writeFileSync(manifest, text)
      const stampFile = path.join(root, 'render', 'STAMP.json')
      const st = readJson(stampFile)
      st.opening.files['manifest.json'] = sha256(text)
      fs.writeFileSync(stampFile, JSON.stringify(st, null, 2) + '\n')
      const said = line410(root, 'render')
      // MEASURED first: the file under the second name holds the old words
      expect(lies419(kept), said.out).toBe(before)
      expect(fs.readFileSync(kept, 'utf8')).toBe(old)
      expect(said.code, said.out).toBe(1)
      expect(said.last).not.toBe(`FAIL: ${why}`)
      expect(said.last).toContain('Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more')
      // the report at its place says what the last line says, as a new file
      expect(lastLineOf(report)).toBe(said.last)
      expect(fs.statSync(report).nlink).toBe(1)
      expect(fs.readdirSync(H).filter((n) => n.includes('.tmp'))).toEqual([])
    } finally {
      sweep410(root)
    }
  }, 120000)

  it.skipIf(!LINUX || !BUILT)('422 f 2 e, command line, the doctor line, with a second name of a file that is not the tool\'s at shader-messages-doctor.txt: the doctor ends as it does, its file of messages is a new file, and that file is the same by sha256, by size and by time; with a link there the line ends before it writes anything and opens no Chrome; and the short test writes its file of messages by the same writer', (ctx) => {
    const { root, H } = scratch410({ ended: PASSED419 })
    try {
      fs.rmSync(path.join(root, 'dist'), { recursive: true })
      for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
      // the clone of a test gets a stamp that was made for the engine here, as the release stamp makes it
      const stampFile = path.join(root, 'render', 'STAMP.json')
      fs.writeFileSync(stampFile, JSON.stringify({ ...readJson(stampFile), engineHash: engineHash() }, null, 2) + '\n')
      const { seen, env } = seenChrome(root)
      let runs = 0
      bothWays(ctx, root, H, 'shader-messages-doctor.txt', () => {
        if (runs++) fs.rmSync(seen, { force: true })
        return line410(root, 'doctor', [], SMALL410, env)
      }, (said) => {
        expect(said.code, said.out).toBe(0)
        expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
        expect(fs.readFileSync(path.join(H, 'shader-messages-doctor.txt'), 'utf8')).toContain('what the shader compiler wrote, program by program')
      })
      // the line that ended before it wrote anything opened no Chrome
      expect(fs.existsSync(seen)).toBe(false)
    } finally {
      sweep410(root)
    }
    // the short test's file of messages needs the whole short test to be reached by its line: it goes by the same writer
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain('Place.putFile(shaderFile, S.shaderList(')
    expect(work).toContain('Place.putFile(file, S.shaderList(')
    expect(work).not.toMatch(/fs\.writeFileSync\((shaderFile|file), S\.shaderList\(/)
    // and no report of the tool is written by its name in its place
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    expect(tool).not.toMatch(/fs\.writeFileSync\((reportFile|report|file\('report-status\.txt'\))[,)]/)
  }, 240000)
})

describe('order 422, point 2, a log that is added to: the log of a word is added to by its name and never through a link, and a second name of it keeps the bytes it had', () => {
  it('422 f 3 a, command line, the word test run a second time, while the log of the first run has a second name that Brandon kept: the file under the second name is the same by sha256, by size and by time, and the log at its place holds the lines of the first run and after them the lines of the second', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const log = path.join(H, 'job-test.log')
      const first = line410(root, 'test')
      expect(first.code, first.out).toBe(1)
      expect(first.last).toMatch(WRONG_PACK419)
      const old = fs.readFileSync(log, 'utf8')
      expect(old).toContain('===== test started, process ')
      const kept = path.join(root, 'the log I kept.txt')
      link419(ctx, log, kept, 'second name')
      const before = lies419(kept)
      const again = line410(root, 'test')
      // MEASURED first: the file under the second name gained no line
      expect(lies419(kept), again.out).toBe(before)
      expect(fs.readFileSync(kept, 'utf8')).toBe(old)
      expect(again.code, again.out).toBe(1)
      expect(again.last).toMatch(WRONG_PACK419)
      // the old log stays readable at its place, and the second run is added after it
      const now = fs.readFileSync(log, 'utf8')
      expect(now.startsWith(old)).toBe(true)
      expect(now.slice(old.length)).toContain('===== test started, process ')
      expect(fs.statSync(log).nlink).toBe(1)
      expect(fs.readdirSync(H).filter((n) => n.includes('.tmp'))).toEqual([])
      // no report says that a line of the log was lost
      expect(fs.readFileSync(path.join(H, 'report-test-refused.txt'), 'utf8')).not.toContain('NO LOG')
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('422 f 3 b, command line, the word test with a link at job-test.log that points to a file that is not the tool\'s: the line ends before it writes anything, FAIL and exit 1, its sentence names the path and says that a link lies there, and the file at the far end is the same by sha256, by size and by time', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      const place = path.join(H, 'job-test.log')
      link419(ctx, far, place)
      const before = lies419(far)
      const facts = all419(H, fs.readdirSync(H))
      const said = line410(root, 'test')
      // MEASURED first: nothing was added at the far end
      expect(lies419(far), said.out).toBe(before)
      expect(all419(H, fs.readdirSync(H))).toEqual(facts)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(place))
    } finally {
      sweep410(root)
    }
  }, 120000)

  it.skipIf(process.getuid?.() === 0)('422 f 3 c, command line, the word test while its log may not be written (a plain file, read only): the lost lines are not passed over in silence: the report of the word says NO LOG with the path and the reason, the log holds the bytes it held, and the verdict of the line is the one it has without that', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const log = write410(path.join(H, 'job-test.log'), 'the lines of a run before\n')
      fs.chmodSync(log, 0o444)
      const before = lies419(log)
      const said = line410(root, 'test')
      fs.chmodSync(log, 0o644)
      // MEASURED first: the report says that a line for the log could not be added, with the path and why
      const report = fs.readFileSync(path.join(H, 'report-test-refused.txt'), 'utf8')
      expect(report, said.out).toContain(`NO LOG     a line for the log of this word could not be added at ${log}: another program holds that file open, or it may not be written. What this run wrote for the log alone from then on is not kept`)
      expect(lies419(log)).toBe(before)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toMatch(WRONG_PACK419)
      // by the function: new where nothing lies, added to where a plain file lies, and a link that comes to lie
      // there while a word works is not followed
      const mine = path.join(root, 'far', 'job-check.log')
      Place.addLines(mine, 'one\n')
      Place.addLines(mine, 'two\n')
      expect(fs.readFileSync(mine, 'utf8')).toBe('one\ntwo\n')
      const far = write410(path.join(root, 'far', 'far.txt'), 'the bytes of a file that is not the tool\'s\n')
      const farBefore = lies419(far)
      fs.rmSync(mine)
      link419(ctx, far, mine)
      expect(() => Place.addLines(mine, 'three\n')).toThrow('a link lies at that path')
      expect(lies419(far)).toBe(farBefore)
      // the tool: no line of it adds to a file by fs.appendFileSync
      expect(fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')).not.toContain('appendFileSync')
    } finally {
      sweep410(root)
    }
  }, 120000)
})

describe('order 422, point 2, a slot of the printed lines of the tool or of a child: lines that are not yet safe are not removed, and what the work writes to its standard streams goes to a folder made new', () => {
  const STILL = 'fast-watch,still=3,stand-in=frame'
  const STARTED = 'the stand-in tool is started (frame); work that has not moved for 3 s is ended'
  /** A clone with the tool alone, a link at job-still-test.out that points to a file that is not the tool's, and work that was stopped: its lines lie in the file of the run. */
  const stopped422 = (ctx: { skip: () => void }) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
    const H = path.join(root, 'out', 'work', 'handoff')
    const out = path.join(H, 'job-still-test.out')
    const now = path.join(H, 'job-still-test-now.out')
    const earlier = path.join(H, 'job-still-test-earlier.out')
    const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
    fs.mkdirSync(H, { recursive: true })
    try {
      link419(ctx, far, out)
      const stopped = line410(root, 'still-test', [], STILL)
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain('it stood still')
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'stopped', stops: 1, out: 'job-still-test-now.out' })
      expect(fs.readFileSync(now, 'utf8').split('\n')[0]).toBe(STARTED)
    } catch (e) {
      sweep410(root)
      throw e
    }
    return { root, H, out, now, earlier, far }
  }
  const again = (root: string) => {
    let on = line410(root, 'still-test', [], STILL)
    if (on.code === 3) on = line410(root, 'still-test', [], STILL)
    return on
  }
  // the stand-in is timed for the machines of the tool's own tests, as in the tests of order 396: a, b and d are
  // not run on Windows

  it.skipIf(process.platform === 'win32')('422 f 4 a, command line: work that was stopped, whose lines could not take their place at job-<word>.out because a link lies there, and the same line run again: the lines of the stopped work are not removed, they lie in job-<word>-earlier.out the same by sha256, by size and by time; once a later run has its lines at job-<word>.out they are taken away', (ctx) => {
    const d = stopped422(ctx)
    try {
      const lines = lies419(d.now)
      const before = { link: lies419(d.out), far: lies419(d.far) }
      const on = again(d.root)
      // MEASURED first: the lines of the stopped work lie safe under the other name
      expect(lies419(d.earlier), on.out).toBe(lines)
      expect(on.code, on.out).toBe(0)
      expect(on.last).toBe('PASS: the stand-in tool ended well, and its 4 frames are in out/work/handoff/still-test')
      expect({ link: lies419(d.out), far: lies419(d.far) }).toEqual(before)
      // the run that ended well keeps its own lines in the file of the run, which the record names: the link is still in the way
      expect(readJson(path.join(d.H, 'job.json'))).toMatchObject({ cmd: 'still-test', state: 'done', verdict: 'PASS', out: 'job-still-test-now.out' })
      expect(lies419(d.now)).not.toBe(lines)
      // with the link taken away the next run has its lines at their place, and the older lines are taken away
      fs.unlinkSync(d.out)
      const next = again(d.root)
      expect(next.code, next.out).toBe(0)
      expect(lies419(d.out)).toMatch(/^a file /)
      expect(lies419(d.now)).toBe('nothing')
      expect(lies419(d.earlier)).toBe('nothing')
      expect(lies419(d.far)).toBe(before.far)
    } finally {
      sweep410(d.root)
    }
  }, 300000)

  it.skipIf(process.platform === 'win32')('422 f 4 b, command line: the same, and a folder lies at job-<word>-earlier.out too: nothing is started, FAIL and exit 1, the sentence names both paths, says what lies at each and where the lines still lie, and the lines, the link, the folder, the record and the file at the far end are the same by sha256, by size and by time; with the folder gone the same line carries on', (ctx) => {
    const d = stopped422(ctx)
    try {
      fs.mkdirSync(d.earlier)
      const names = fs.readdirSync(d.H)
      const lines = lies419(d.now)
      const before = { ...all419(d.H, names), far: lies419(d.far) }
      const said = line410(d.root, 'still-test', [], STILL)
      // MEASURED first: the lines of the stopped work lie where they lay
      expect(lies419(d.now), said.out).toBe(lines)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(`FAIL: nothing was started, and no file was written, emptied or removed: the printed lines of the run of "still-test" before this one still lie in ${d.now}, and they could be put neither at ${d.out} (a link lies at that path) nor at ${d.earlier} (a folder lies at that path). The tool does not remove them while they lie nowhere else. Brandon moves or renames what lies at ${d.out}, then the same line is run again`)
      expect({ ...all419(d.H, fs.readdirSync(d.H)), far: lies419(d.far) }).toEqual(before)
      // with the folder gone the same line carries on, and the lines of the stopped work lie under the other name
      fs.rmdirSync(d.earlier)
      const on = again(d.root)
      expect(on.code, on.out).toBe(0)
      expect(lies419(d.earlier)).toBe(lines)
    } finally {
      sweep410(d.root)
    }
  }, 300000)

  it('422 f 4 c, command line, the word test, which works in the background, with a link at job-test.stderr that points to a file that is not the tool\'s, and then with a second name of that file there: the file is the same by sha256, by size and by time; what the work wrote as errors lies in stderr.txt in a folder made new, which the record names; the next start removes that folder and names a new one', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      // the work in the background writes one line to its standard error as it starts
      const loud = write410(path.join(root, 'far', 'loud.cjs'), "if (process.argv.includes('--worker')) require('node:fs').writeSync(2, 'a line that the work wrote as an error\\n')\n")
      const env = { NODE_OPTIONS: `--require=${loud.replace(/\\/g, '/')}` }
      const place = path.join(H, 'job-test.stderr')
      const folders = () => fs.readdirSync(H).filter((n) => n.includes('-streams.'))
      const seen: string[] = []
      for (const kind of ['symbolic', 'second name'] as const) {
        link419(ctx, far, place, kind)
        const before = { far: lies419(far), place: lies419(place) }
        const said = line410(root, 'test', [], 'fast-watch', env)
        // MEASURED first: the file that is not the tool's holds the bytes it held
        expect(lies419(far), `${kind}: ${said.out}`).toBe(before.far)
        expect(lies419(place), kind).toBe(before.place)
        expect(said.code, said.out).toBe(1)
        expect(said.last).toMatch(WRONG_PACK419)
        // the record names the folder of this start, and it is the one folder of streams that lies there
        const job = readJson(path.join(H, 'job.json'))
        expect(job.streams, kind).toHaveLength(1)
        expect(job.streams[0]).toMatch(/^job-test-streams\.[0-9a-f]{12}$/)
        expect(folders()).toEqual([job.streams[0]])
        expect(seen).not.toContain(job.streams[0])
        seen.push(job.streams[0])
        expect(lies419(path.join(H, job.streams[0]))).toMatch(/^a folder that holds /)
        expect(fs.lstatSync(path.join(H, job.streams[0], 'stderr.txt')).isFile()).toBe(true)
        expect(fs.readFileSync(path.join(H, job.streams[0], 'stderr.txt'), 'utf8')).toContain('a line that the work wrote as an error')
        fs.rmSync(place)
      }
      // a folder of streams that holds a file that is not the tool's is left whole at the next start
      const mine = write410(path.join(H, seen[1], 'a note of mine.txt'), 'kept\n')
      const said = line410(root, 'test', [], 'fast-watch', env)
      expect(said.code, said.out).toBe(1)
      expect(lies419(mine)).toMatch(/^a file /)
      expect(fs.readdirSync(path.join(H, seen[1])).sort()).toEqual(['a note of mine.txt', 'stderr.txt'])
      expect(folders().length).toBe(2)
      // no line of the tool opens a file of streams by a name that may hold anything
      const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
      expect(tool).not.toMatch(/job-\$\{cmd\}\.std(out|err)/)
      expect(tool).toContain("const err = fs.openSync(stream('stderr.txt'), 'wx')")
      expect(tool).toContain("-RedirectStandardOutput ${q(stream('stdout.txt'))} -RedirectStandardError ${q(stream('stderr.txt'))}")
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(process.platform === 'win32')('422 f 4 d, command line: work that wrote a line as an error and was then stopped: the report of the stop holds that line under "what the work wrote as errors", read from the folder that the record names', (ctx) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    try {
      fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
      const H = path.join(root, 'out', 'work', 'handoff')
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      const loud = write410(path.join(root, 'far', 'loud.cjs'), "if (process.argv.includes('--worker')) require('node:fs').writeSync(2, 'a line that the work wrote as an error\\n')\n")
      fs.mkdirSync(H, { recursive: true })
      link419(ctx, far, path.join(H, 'job-still-test.stderr'))
      const before = lies419(far)
      const stopped = line410(root, 'still-test', [], STILL, { NODE_OPTIONS: `--require=${loud}` })
      // MEASURED first: the file at the far end of the link holds the bytes it held
      expect(lies419(far), stopped.out).toBe(before)
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain('it stood still')
      const report = fs.readFileSync(path.join(H, 'report-still-test.txt'), 'utf8')
      expect(report).toContain('what the work wrote as errors, 1 line:\n  a line that the work wrote as an error\n')
      const job = readJson(path.join(H, 'job.json'))
      expect(job.streams).toHaveLength(1)
      expect(fs.readFileSync(path.join(H, job.streams[0], 'stderr.txt'), 'utf8')).toBe('a line that the work wrote as an error\n')
    } finally {
      sweep410(root)
    }
  }, 120000)

  it('422 f 4 e, by the function, lines that are said after the lines of a run took their place: where the file at the place has a second name, the file under the other name gains no line and is the same by sha256, by size and by time, and the file at the place holds what it held and the new line', (ctx) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-'))
    try {
      const out = write410(path.join(dir, 'job-check.out'), 'the lines of the run\n')
      const kept = path.join(dir, 'the lines I kept.txt')
      link419(ctx, out, kept, 'second name')
      const before = lies419(kept)
      Place.addToPlain(out, 'one more line\n')
      expect(lies419(kept)).toBe(before)
      expect(fs.readFileSync(out, 'utf8')).toBe('the lines of the run\none more line\n')
      expect(fs.statSync(out).nlink).toBe(1)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

/**
 * Order 422, point 2: the record of the tool's own trees, as the tool leaves it in a clone where it made these
 * folders: those beside the record, named from there, and those of the clone, named from the clone.
 */
const own422 = (H: string, inHandoff: string[] = [], inClone: string[] = ['out/deliver', 'out/master', 'out/work']) => write410(path.join(H, 'trees.json'), JSON.stringify({ what: 'the folders this tool made, or took for its work where nothing lay', inHandoff, inClone }, null, 2) + '\n')
/** Ends the work that a line started in the clone of a test, and what that work started: the same line once more, after the work's own process is gone. */
const endWork422 = (root: string, word: string, switches: string, env: Record<string, string> = {}) => {
  try {
    const pid = readJson(path.join(root, 'out', 'work', 'handoff', 'job.json')).pid
    if (typeof pid !== 'number' || pid <= 1) return
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
    line410(root, word, [], switches, env)
  } catch {}
}

describe('order 422, point 2, a tree that the tool resets, moves or removes: a folder is the tool\'s own by the record of its trees, and a folder at one of its places that this record does not name is in the way, is named and is not removed', () => {
  const LINUX = process.platform === 'linux'
  const BUILT = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
  const NO_RECORD = 'a folder lies at that path that this tool has no record of having made'
  const FAR = 'the bytes of a file that is not the tool\'s\n'
  const HIS = 'a file of Brandon\'s\n'
  const DONE = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: at410('PASS', 6, { pack: HERE410 }) }
  /** The clone of a test with the build of this engine and a stamp made for it, as the doctor line needs them, and a Chrome that says when it was opened. */
  const built422 = (ended: Record<string, unknown>) => {
    const { root, H } = scratch410({ ended })
    fs.rmSync(path.join(root, 'dist'), { recursive: true })
    for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
    const stampFile = path.join(root, 'render', 'STAMP.json')
    fs.writeFileSync(stampFile, JSON.stringify({ ...readJson(stampFile), engineHash: engineHash() }, null, 2) + '\n')
    return { root, H, ...seenChrome(root) }
  }

  it('422 f 5 a, command line, the clean line: a folder under out that the tool has no record of having made, and then a folder of Brandon\'s beside the records, each ends the line with its path named and nothing deleted; after he has moved them away the same line passes, the tool\'s own trees are gone, and a link beside the records is taken away as a link with its far end as it was', (ctx) => {
    const { root, H } = scratch410({ ended: DONE })
    try {
      const desk = path.join(root, 'desk')
      const files = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(desk, `${kind}.bin`), `the ${kind} that was delivered`)))
      const report = write410(path.join(desk, 'report.txt'), 'the report on the Desktop')
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, pack: HERE410, files, report, reportSha256: L.sha256File(report) }))
      // the tool's own trees, as it leaves them: the record names them
      own422(H, ['small-pack', 'test'], ['out/master', 'out/work'])
      const own = [
        write410(path.join(root, 'out', 'master', 'film-b', 'a-chunk.mp4'), 'a chunk'),
        write410(path.join(root, 'out', 'work', 'master', 'film-b', 'frames-000000-000005', '000000.png'), 'a frame'),
        write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film'),
        write410(path.join(H, 'small-pack', 'opening.bin'), 'the small pack'),
        write410(path.join(H, 'heartbeat.json'), '{}'),
      ]
      // a link beside the records, to a file that is not the tool's
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const link = path.join(H, 'a-link')
      link419(ctx, far, link)
      // what is not the tool's: a folder at out/deliver that the record does not name, and a folder of Brandon's beside the records
      const deliverDir = path.join(root, 'out', 'deliver')
      const hisDir = path.join(H, 'brandon')
      const theirs = [write410(path.join(deliverDir, 'a film of Brandon\'s.mp4'), HIS), write410(path.join(hisDir, 'notes.txt'), HIS)]
      const refused = (dir: string, name: string) => {
        const said = line410(root, 'clean')
        // nothing is deleted: what is not the tool's first, then the tool's own
        for (const f of [...theirs, ...own, far]) expect(fs.existsSync(f), `${name}: ${f}`).toBe(true)
        expect(lies419(link), name).toBe(`a link to ${far}`)
        expect(said.code, `${name}: ${said.out}`).toBe(1)
        expect(said.last, name).toBe(`FAIL: ${L.placeCleanSays(dir, { path: dir, words: NO_RECORD })}`)
        expect(readJson(path.join(H, 'refused.json')).clean, name).toMatchObject({ state: 'FAIL', refused: true })
        expect(lastLineOf(path.join(H, 'report-clean-refused.txt')), name).toBe(said.last)
      }
      refused(deliverDir, 'the folder at out/deliver')
      // Brandon moves it away, and the same line names the next
      fs.renameSync(deliverDir, path.join(root, 'moved-deliver'))
      theirs[0] = path.join(root, 'moved-deliver', 'a film of Brandon\'s.mp4')
      refused(hisDir, 'the folder beside the records')
      fs.renameSync(hisDir, path.join(root, 'moved-brandon'))
      theirs[1] = path.join(root, 'moved-brandon', 'notes.txt')
      // nothing is in the way now: the tool's own trees and files go, the link goes as a link
      const said = line410(root, 'clean')
      expect(said.code, said.out).toBe(0)
      expect(said.last).toMatch(/^PASS: the work files are deleted and /)
      for (const f of own) expect(fs.existsSync(f), f).toBe(false)
      for (const d of [path.join(root, 'out', 'master'), path.join(root, 'out', 'work', 'master'), path.join(H, 'test'), path.join(H, 'small-pack')]) expect(lies419(d), d).toBe('nothing')
      expect(lies419(link)).toBe('nothing')
      expect(fs.readFileSync(far, 'utf8')).toBe(FAR)
      for (const f of theirs) expect(fs.readFileSync(f, 'utf8'), f).toBe(HIS)
      // the record of the trees stays, and names no tree that is gone
      expect(Place.ownTrees(H).inHandoff).toEqual([])
      expect(fs.existsSync(path.join(H, 'deliver.json'))).toBe(true)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX || !BUILT)('422 f 5 b, command line, the doctor line, with a folder at shaders-doctor that the tool has no record of having made: the line ends before it writes anything and opens no Chrome, and the folder with the file in it stays; after it is moved away the same line passes', () => {
    const { root, H, seen, env } = built422(PASSED419)
    try {
      const dir = path.join(H, 'shaders-doctor')
      const his = write410(path.join(dir, 'notes.txt'), HIS)
      const said = line410(root, 'doctor', [], SMALL410, env)
      expect(fs.existsSync(his), 'the file in the folder is still there').toBe(true)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(dir, NO_RECORD))
      expect(fs.existsSync(seen)).toBe(false)
      expect(fs.readdirSync(H).sort()).toEqual(['ended.json', 'shaders-doctor'])
      // Brandon moves it away: the same line passes, with its one Chrome, and the record of the trees is there
      fs.renameSync(dir, path.join(root, 'moved'))
      const again = line410(root, 'doctor', [], SMALL410, env)
      expect(again.code, again.out).toBe(0)
      expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
      expect(fs.readFileSync(path.join(root, 'moved', 'notes.txt'), 'utf8')).toBe(HIS)
      expect(Place.ownTrees(H).inClone).toEqual(['out/deliver', 'out/master', 'out/work'])
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('422 f 5 c, by the function that writes the shaders: into a folder that the record does not name nothing is written, and in a folder of the tool\'s own each file is made new, so that a link at the name of a file is not written through; the far file is the same by its bytes', (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-shaders-'))
    try {
      const home = path.join(t, 'handoff')
      const dir = path.join(home, 'shaders-doctor')
      const far = write410(path.join(t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const shaders = { linked: 1, logs: [{ shaders: [{ stage: 'fragment', source: '#define SHADER_NAME mine\nvoid main(){}', translated: 'the translation' }], log: '(1,1): warning X4000: use of potentially uninitialized variable (f_x)' }] }
      const first = path.join(dir, '01-mine.fragment.own.glsl')
      const got: Record<string, string> = {}
      const tried = (name: string) => {
        try {
          S.writeShaders(shaders, dir)
          got[name] = 'written'
        } catch (e) {
          got[name] = `${(e as NodeJS.ErrnoException).code}`
        }
        got[`${name}, the far file`] = fs.readFileSync(far, 'utf8')
      }
      // a folder that the record does not name, with a link at the name of the first file
      fs.mkdirSync(dir, { recursive: true })
      link419(ctx, far, first)
      tried('a folder with no record')
      expect(got).toEqual({ 'a folder with no record': 'EINTHEWAY', 'a folder with no record, the far file': FAR })
      // a folder of the tool's own, with a link at the name of the first file
      fs.rmSync(dir, { recursive: true })
      Place.makeTree(home, dir)
      link419(ctx, far, first)
      tried('a folder of the tool\'s own')
      expect(got).toMatchObject({ 'a folder of the tool\'s own': 'EEXIST', 'a folder of the tool\'s own, the far file': FAR })
      // with nothing in the way the files are written, and the record names the folder
      Place.removeTree(home, dir)
      expect(S.writeShaders(shaders, dir).map((f: string) => path.basename(f))).toEqual(['01-mine.fragment.own.glsl', '01-mine.fragment.translated.txt'])
      expect(Place.ownTrees(home).inHandoff).toEqual(['shaders-doctor'])
      expect(fs.readFileSync(first, 'utf8')).toBe('#define SHADER_NAME mine\nvoid main(){}')
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it.skipIf(!LINUX || !BUILT)('422 f 5 d, command line, the test line, with folders that the tool has no record of having made at test and at compared beside the records and at out/master/test: each ends the line before it writes anything, with its path named, in turn as the one before is moved away; no Chrome is opened and each folder with the file in it stays', () => {
    const { root, H, seen, env } = built422({ setup: at410('PASS', 1), doctor: at410('PASS', 2) })
    const TEST = 'fast-watch,linux,small,software'
    try {
      const dirs = [path.join(H, 'test'), path.join(H, 'compared'), path.join(root, 'out', 'master', 'test')]
      const his = dirs.map((d) => write410(path.join(d, 'notes.txt'), HIS))
      for (const [i, dir] of dirs.entries()) {
        let said = line410(root, 'test', [], TEST, env)
        // (on the code before this order the work is started, and takes the folders away once its doctor has drawn)
        for (let n = 0; n < 60 && said.code === 3 && his.every((f) => fs.existsSync(f)); n++) said = line410(root, 'test', [], TEST, env)
        for (const f of his) expect(fs.existsSync(f), `${dir}: ${f} is still there`).toBe(true)
        expect(said.code, said.out).toBe(1)
        expect(said.last, dir).toBe(inTheWay422(dir, NO_RECORD))
        expect(fs.existsSync(seen), dir).toBe(false)
        expect(fs.existsSync(path.join(H, 'job.json')), dir).toBe(false)
        if (i === dirs.length - 1) break
        // Brandon moves it away
        fs.renameSync(dir, path.join(root, `moved-${i}`))
        his[i] = path.join(root, `moved-${i}`, 'notes.txt')
      }
      for (const f of his) expect(fs.readFileSync(f, 'utf8'), f).toBe(HIS)
    } finally {
      endWork422(root, 'test', TEST, env)
      sweep410(root)
    }
  }, 480000)

  it('422 f 5 e, by the function that makes the small pack: a small pack that is not to be used again is removed only where its folder is the tool\'s own, so that a folder the record does not name stays with what it holds; and the files of the pack are put at their places as new files, so that a link at the name of the manifest is not written through', async (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-pack-'))
    try {
      const reader = { readManifest, plan: openingPlan() }
      const from = path.join(t, 'from')
      fs.cpSync(rel('public', 'opening'), from, { recursive: true })
      const H = path.join(t, 'H')
      const dir = path.join(H, 'small-pack')
      const call = { H, say: () => {} }
      const mode = { format: { width: 96, height: 54 } }
      const opts = { from, named: Pack.packIdentity(from), hash: 'e'.repeat(16), reader }
      const far = write410(path.join(t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const got: Record<string, unknown> = {}
      const tried = async (name: string) => {
        try {
          await Work.smallPack(call, mode, opts)
          got[name] = 'made'
        } catch (e) {
          got[name] = `${(e as NodeJS.ErrnoException).code}: ${(e as Error).message}`
        }
      }
      // a folder that the record does not name, with a pack in it that says nothing of where it came from, and a file of Brandon's
      fs.cpSync(from, dir, { recursive: true })
      const his = write410(path.join(dir, 'notes.txt'), HIS)
      await tried('a folder with no record')
      got['a folder with no record, his file'] = fs.existsSync(his) ? fs.readFileSync(his, 'utf8') : 'gone'
      expect(got).toEqual({ 'a folder with no record': `EINTHEWAY: ${NO_RECORD}`, 'a folder with no record, his file': HIS })
      // a folder of the tool's own with no pack in it, and a link at the name of the manifest
      fs.rmSync(dir, { recursive: true, force: true })
      Place.makeTree(H, dir)
      link419(ctx, far, path.join(dir, 'manifest.json'))
      await tried('a link at the manifest')
      got['a link at the manifest, the far file'] = fs.readFileSync(far, 'utf8')
      expect(got).toMatchObject({ 'a link at the manifest': 'EINTHEWAY: a link lies at that path', 'a link at the manifest, the far file': FAR })
      // the link is taken away: the small pack is made, in the tool's own folder
      fs.rmSync(path.join(dir, 'manifest.json'))
      expect(await Work.smallPack(call, mode, opts)).toBe(dir)
      expect(Place.ownTrees(H).inHandoff).toEqual(['small-pack'])
      expect((await openPack(dir)).width).toBe(96)
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 120000)

  it('422 f 5 f, by the function that takes a chunk out that does not count: a part is taken away only by a plain name that the record of the chunk holds, so that a path in a record leads nowhere out of the folder of the chunks; the far file stays, the film and the record of the chunk go, and the folder of what was rejected is the tool\'s own', () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-chunk-'))
    try {
      const H = path.join(t, 'H')
      const what = 'a-film-of-order-422'
      const c = { first: 0, last: 5 }
      const far = write410(path.join(t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const stem = path.join(t, 'chunks', what, L.chunkFile(what, c))
      for (const ext of ['mp4', 'json']) write410(`${stem}.${ext}`, 'of the chunk')
      // the record of the chunk names a part by a path that leads out of the folder of the chunks, to the far file
      const leadsOut = path.relative(path.join(Work.chunksDir({ small: true }), what), far)
      expect(leadsOut.startsWith('..')).toBe(true)
      const ledger = { drawn: { [`${what}:0-5`]: { driver: 'a driver' } }, rejected: [] as { key: string }[] }
      Work.rejectChunk({ H }, { small: true }, ledger, what, c, { record: { time: 'then', sha256: SHA('a'), parts: [{ file: leadsOut }] }, why: 'it was drawn by another build', key: `${what}:0-5`, stem })
      expect(fs.existsSync(far) ? fs.readFileSync(far, 'utf8') : 'gone').toBe(FAR)
      expect([`${stem}.mp4`, `${stem}.json`].map((f) => fs.existsSync(f))).toEqual([false, false])
      expect(ledger.rejected.map((r) => r.key)).toEqual([`${what}:0-5`])
      expect(ledger.drawn).toEqual({})
      expect(fs.readdirSync(path.join(H, 'rejected'))).toHaveLength(1)
      expect(Place.ownTrees(H).inHandoff).toEqual(['rejected'])
      expect([L.plainName('part-1.mp4'), L.plainName('../part-1.mp4'), L.plainName('a/part-1.mp4'), L.plainName('a\\part-1.mp4'), L.plainName('..'), L.plainName(''), L.plainName(undefined)]).toEqual([true, false, false, false, false, false, false])
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('422 f 5 g, by the function that takes frames in work away which another reading drew: a folder of frames that the tool has no record of having made is not removed and is named, and a folder of the tool\'s own goes as before', () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-frames-'))
    const what = `a-film-of-order-422-${process.pid}`
    // the frames in work lie in the clone itself: what this test puts there it takes away again, and no more
    const root = path.join(rel('out', 'work', 'master', 'test'), what)
    let made = root
    while (!fs.existsSync(path.dirname(made))) made = path.dirname(made)
    try {
      const H = path.join(t, 'H')
      const c = { first: 0, last: 5 }
      const frames = path.join(root, 'frames-000000-000005')
      const his = write410(path.join(frames, 'notes.txt'), HIS)
      const said: string[] = []
      const call = { H, say: (l: string) => said.push(l) }
      const read = { driver: 'a driver', chrome: '1.2.3.4', renderer: 'a card' }
      const ledger = { drawn: {} as Record<string, unknown>, rejected: [] }
      let thrown: (NodeJS.ErrnoException & { place?: string }) | null = null
      try {
        Work.framesOfOneReading(call, { small: true }, ledger, what, [c], read)
      } catch (e) {
        thrown = e as NodeJS.ErrnoException
      }
      expect(fs.existsSync(his) ? fs.readFileSync(his, 'utf8') : 'gone').toBe(HIS)
      expect([thrown?.code, thrown?.message, thrown?.path]).toEqual(['EINTHEWAY', NO_RECORD, frames])
      expect(L.placeStopSays(thrown)).toBe(`the work ended at a place of this tool that is in the way: ${frames}: ${NO_RECORD}. The tool did not follow what lies there, and did not write to it, empty it or remove it. Brandon moves or renames what lies at ${frames}, then the same line is run again`)
      expect(said).toEqual([])
      // the same folder by the record of a home that names it: it is the tool's own, and goes as before
      fs.rmSync(his)
      own422(H, [], [path.relative(rel(), rel('out', 'work', 'master', 'test')).split(path.sep).join('/')])
      write410(path.join(frames, '000000.png'), 'a frame of another reading')
      Work.framesOfOneReading(call, { small: true }, ledger, what, [c], read)
      expect(fs.existsSync(frames)).toBe(false)
      expect(said).toEqual([`the frames in work of ${L.chunkFile(what, c)} were drawn before the tool recorded what drew them: they are deleted and the chunk is drawn whole`])
      expect(Object.values(ledger.drawn)).toEqual([read])
    } finally {
      fs.rmSync(made, { recursive: true, force: true })
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it.skipIf(!LINUX || !BUILT)('422 f 5 h, command line, the render line of the tool\'s own small run, with a folder of frames in work that the tool has no record of having made: the line ends before it writes anything and opens no Chrome, the folder of its frames in work is named, and the folder with the file in it stays', async () => {
    const { root, H, seen, env } = built422(PASSED419)
    try {
      await passedTest410(root, H)
      const work = path.join(root, 'out', 'work', 'master', 'test')
      const his = write410(path.join(work, 'film-b', 'frames-000000-000005', 'notes.txt'), HIS)
      let said = line410(root, 'render', [], SMALL410, env)
      // (on the code before this order the work is started, and takes the folder away before the first chunk is drawn)
      for (let n = 0; n < 90 && said.code === 3 && fs.existsSync(his); n++) said = line410(root, 'render', [], SMALL410, env)
      expect(fs.existsSync(his), 'the file in the folder of the frames is still there').toBe(true)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(work, NO_RECORD))
      expect(fs.existsSync(seen)).toBe(false)
      expect(fs.existsSync(path.join(H, 'job.json'))).toBe(false)
      expect(fs.readFileSync(his, 'utf8')).toBe(HIS)
    } finally {
      endWork422(root, 'render', SMALL410, env)
      sweep410(root)
    }
  }, 480000)

  it('433 2 a, by the function that takes a chunk out that does not count, with the removal of its film made to fail (a film in a folder that lets nothing be removed, then a link at the place of the film): the function gives back what still lies there and why, the record of the chunk stays beside the film, the far file keeps its bytes, and the words say that the film is not deleted and never that it is; with the film gone it gives back nothing', (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-433-chunk-'))
    const what = 'a-film-of-order-433'
    const shut = path.join(t, 'shut', what)
    try {
      const H = path.join(t, 'H')
      const c = { first: 0, last: 5 }
      const key = `${what}:0-5`
      const far = write410(path.join(t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const take = (stem: string): { path: string; why: string; inTheWay: string | null }[] => {
        const ledger = { drawn: { [key]: { driver: 'a driver' } }, rejected: [] as { key: string }[] }
        return Work.rejectChunk({ H }, { small: true }, ledger, what, c, { record: { time: 'then', sha256: SHA('a'), parts: [] }, why: 'it was drawn by another build', key, stem })
      }
      const lies = (stem: string) => ({ film: Place.whatLies(`${stem}.mp4`), record: Place.whatLies(`${stem}.json`) })
      const got: Record<string, unknown> = {}
      const wanted: Record<string, unknown> = {}
      // a plain film in a folder that lets nothing be removed (not on Windows, and not for a user who may do all)
      const shutStem = path.join(shut, L.chunkFile(what, c))
      const canShut = process.platform !== 'win32' && process.getuid?.() !== 0
      if (canShut) {
        for (const ext of ['mp4', 'json']) write410(`${shutStem}.${ext}`, 'of the chunk')
        fs.chmodSync(shut, 0o555)
        got.shut = { left: take(shutStem), ...lies(shutStem) }
        wanted.shut = { left: [{ path: `${shutStem}.mp4`, why: 'the system did not let the tool remove it: EACCES', inTheWay: null }], film: 'file', record: 'file' }
      } else console.log('NOT RUN on this machine: the film in a folder that lets nothing be removed (Windows, or a user who may do all)')
      // a link at the place of the film, which points at a far file
      const stem = path.join(t, 'chunks', what, L.chunkFile(what, c))
      write410(`${stem}.json`, 'the record of the chunk')
      link419(ctx, far, `${stem}.mp4`)
      got.link = { left: take(stem), ...lies(stem), far: fs.readFileSync(far, 'utf8') }
      wanted.link = { left: [{ path: `${stem}.mp4`, why: 'a link lies at that path', inTheWay: `${stem}.mp4` }], film: 'link', record: 'file', far: FAR }
      // the film gone: nothing is given back, and the record goes after the film
      const plain = path.join(t, 'plain', what, L.chunkFile(what, c))
      for (const ext of ['mp4', 'json']) write410(`${plain}.${ext}`, 'of the chunk')
      got.plain = { left: take(plain), ...lies(plain) }
      wanted.plain = { left: [], film: 'nothing', record: 'nothing' }
      expect(got).toEqual(wanted)
      // the words of the render for what is left, by the one function that both places of the render call
      const left = (got.link as { left: { path: string; why: string; inTheWay: string | null }[] }).left
      expect(L.filmStaysSays(left)).toBe(`Its film is not deleted: ${stem}.mp4 still lies there (a link lies at that path)`)
      expect(L.filmStaysNext(left, 'node tools/handoff.mjs render')).toBe(`Brandon moves or renames what lies at ${stem}.mp4, then the same line is run again`)
      expect(L.filmStaysNext([{ inTheWay: null }], 'node tools/handoff.mjs render')).toBe('Run the same line once more: node tools/handoff.mjs render. If it says this again, stop and report')
      expect(L.FILM_STAYS_LATER).toBe('The render line deletes it before it draws again, or says then what is in the way')
      // both places of the render say deleted only behind the function, and where nothing is left
      const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
      const render = work.slice(work.indexOf('export async function fullRender('), work.indexOf('export async function check('))
      const deleted = [...render.matchAll(/Its film is deleted/g)].map((m) => m.index!)
      expect(deleted).toHaveLength(2)
      for (const at of deleted) {
        const before = render.slice(0, at)
        expect(before.lastIndexOf('const left = rejectChunk(ctx, mode, ledger, part.what, c, ')).toBeGreaterThan(before.lastIndexOf('const v = judge(part.what, c)'))
      }
      expect(render).toContain('if (!left.length) ctx.say(`the chunk ${L.chunkFile(part.what, c)} that was just drawn is not taken: ${why}. Its film is deleted`)')
      expect(render).toContain('if (left.length) {\n        awake.stop()\n        return fail(`the chunk ${L.chunkFile(part.what, c)} on disk is not taken: ${v.why}. ${L.filmStaysSays(left)}. ')
    } finally {
      if (fs.existsSync(shut)) fs.chmodSync(shut, 0o755)
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it.skipIf(!LINUX || !BUILT)('433 2 b, command line, the render line of the tool\'s own small run, with a finished chunk on disk that does not count and a link at the place of its film: no line says that the film is deleted; the line ends FAIL and exit 1 before it draws, names the path, says that a link lies there and that Brandon moves or renames what lies there; the link, the far file and the record of the chunk stay, and the ledger lists the chunk', async (ctx) => {
    const { root, H, env } = built422(PASSED419)
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-433-far-'))
    try {
      // a short test that passed here, and a yes of Brandon that fits this machine, this build and that test
      const { machineId } = await import('../tools/lib/browser.mjs')
      const testFilm = write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film of this test')
      const report = write410(path.join(H, 'report-test.txt'), 'the report of the short test that passed here\n')
      const { identity } = await passedTest410(root, H, { testFilm: { file: testFilm, sha256: L.sha256File(testFilm) }, longRun: [] }, { yes: false })
      const test = readJson(path.join(H, 'test.json'))
      const covered = ['hours', 'disk', 'power', 'restart', 'cloud', 'driver', 'awake'].map((kind) => ({ kind, text: 'covered by this yes' }))
      const yes = A.renderApproval({ words: 'yes the full render may start', time: new Date(Date.parse(test.time) + 60000).toISOString(), machine: machineId(), identity, test: { time: test.time, report: { path: report, sha256: L.sha256File(report) }, film: { path: testFilm, sha256: L.sha256File(testFilm) }, sheet: { path: 'none was made by this test', sha256: 'none' } }, projection: null, disk: { needBytes: 1, freeBytes: 2 }, longRun: covered, look: [], small: true })
      fs.writeFileSync(path.join(H, A.APPROVAL_FILES.render), JSON.stringify(yes.record))
      own422(H)
      const far = write410(path.join(t, 'a file that is not the tool\'s.txt'), FAR)
      const name = L.chunkFile('film-b', { first: 0, last: 5 })
      const stem = path.join(root, 'out', 'master', 'test', 'film-b', name)
      write410(`${stem}.json`, JSON.stringify({ time: 'then', sha256: SHA('a'), parts: [] }) + '\n')
      link419(ctx, far, `${stem}.mp4`)
      // every line the render printed: what the line shows, and the files of printed lines beside the records
      const printed: string[] = []
      const now = () => fs.readdirSync(H).filter((n) => /\.(out|txt|log)$/.test(n) && Place.whatLies(path.join(H, n)) === 'file').map((n) => fs.readFileSync(path.join(H, n), 'utf8'))
      let said = line410(root, 'render', [], SMALL410, env)
      printed.push(said.out, ...now())
      // (on the code before this order the line says that the film is deleted, and goes on to draw)
      for (let n = 0; n < 90 && said.code === 3 && !printed.join('\n').includes('Its film is deleted'); n++) printed.push((said = line410(root, 'render', [], SMALL410, env)).out, ...now())
      const lines = [...new Set(printed.join('\n').split('\n').filter((l) => l.includes(`the chunk ${name} `)))]
      expect({ saysDeleted: lines.filter((l) => l.includes('Its film is deleted')), film: Place.whatLies(`${stem}.mp4`), far: fs.readFileSync(far, 'utf8') }).toEqual({ saysDeleted: [], film: 'link', far: FAR })
      expect(said.code, said.out).toBe(1)
      const film = `${stem}.mp4`
      const SAYS = new RegExp(`^FAIL: the chunk ${name} on disk is not taken: its bytes are not the ones its record names \\(sha256 [0-9a-f]{12}, the record says a{12}\\)\\. Its film is not deleted: (.+) still lies there \\(a link lies at that path\\)\\. The chunk is listed in out/work/handoff/chunk-ledger\\.json and is never taken again\\. The render stops here\\. Brandon moves or renames what lies at (.+), then the same line is run again$`)
      expect(said.last).toMatch(SAYS)
      expect(SAYS.exec(said.last)!.slice(1).map((p) => fs.realpathSync(path.dirname(p)) + path.sep + path.basename(p))).toEqual([film, film].map((p) => fs.realpathSync(path.dirname(p)) + path.sep + path.basename(p)))
      expect(Place.whatLies(`${stem}.json`)).toBe('file')
      expect(readJson(path.join(H, 'chunk-ledger.json')).rejected.map((r: { key: string; why: string }) => [r.key, r.why.split(' (')[0]])).toEqual([[`film-b/${name}`, 'its bytes are not the ones its record names']])
    } finally {
      endWork422(root, 'render', SMALL410, env)
      sweep410(root)
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 480000)
})

/**
 * Order 423 a: a file that node loads before the tool and that gives the folder of a look a name that is known
 * before the tool is started, so that a process that only names that folder can be there before the look is made.
 * It writes the folder and the parent of the tool beside itself. The tool itself has no switch for it.
 */
const knownLook423 = (root: string, more: { NODE_OPTIONS?: string } = {}) => {
  const lines = [
    "const fs = require('node:fs')",
    "const path = require('node:path')",
    'const real = fs.mkdtempSync',
    'fs.mkdtempSync = function (prefix, ...rest) {',
    "  if (!String(prefix).endsWith('snow-globe-look-')) return real.call(this, prefix, ...rest)",
    "  const dir = String(prefix) + 'known'",
    '  fs.mkdirSync(dir)',
    "  fs.writeFileSync(path.join(__dirname, 'look-made.txt'), dir + '\\n' + process.ppid + '\\n')",
    '  return dir',
    '}',
    "require('node:module').syncBuiltinESMExports()",
  ]
  const own = `--require ${write410(path.join(root, 'stand-in-known-look.cjs'), lines.join('\n') + '\n')}`
  return { NODE_OPTIONS: more.NODE_OPTIONS ? `${own} ${more.NODE_OPTIONS}` : own }
}
/** Whether a process is there and has not ended (one that has ended and is only waited for is not there). */
const lives423 = (pid: number) => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(') ') + 2)[0] !== 'Z'
  } catch {
    return false
  }
}
/** A process that is no browser and that the tool did not start: it only waits, and carries `arg` in its command as one whole argument. */
const bystander423 = async (root: string, arg: string) => {
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [write410(path.join(root, 'bystander.cjs'), 'setInterval(() => {}, 1000)\n'), arg], { stdio: 'ignore' })
  for (let n = 0; n < 100; n++) {
    try {
      if (fs.readFileSync(`/proc/${child.pid}/cmdline`, 'utf8').split('\0').includes(arg)) break
    } catch {}
    await new Promise((r) => setTimeout(r, 50))
  }
  return child as { pid: number, kill: (signal?: string) => boolean }
}

/**
 * Order 422, point 2: the functions of tools/lib/handoff-work.mjs that the module does not give out, in the test's
 * own copy of the tool. The test adds one line to its copy that gives them out, and a script that calls one of them
 * by its name and prints what it gave or what it threw. Nothing of the clone itself is changed for this.
 */
const inside422 = (root: string) => {
  fs.appendFileSync(path.join(root, 'tools', 'lib', 'handoff-work.mjs'), '\nexport const inside422 = { makeSound, draftAccept, calibrationHome, calibrationTwice }\n')
  const script = write410(path.join(root, 'inside-422.mjs'), [
    "import path from 'node:path'",
    "import { pathToFileURL } from 'node:url'",
    'const root = process.cwd()',
    "const W = await import(pathToFileURL(path.join(root, 'tools', 'lib', 'handoff-work.mjs')).href)",
    'const [name, json] = process.argv.slice(2)',
    'const notes = []',
    "const ctx = { say: (l) => notes.push(l), note: (l) => notes.push(l), T: {}, H: path.join(root, 'out', 'work', 'handoff') }",
    "const args = JSON.parse(json).map((a) => (a === '<ctx>' ? ctx : a))",
    'let out',
    'try {',
    '  out = { gave: (await W.inside422[name](...args)) ?? null }',
    '} catch (e) {',
    '  out = { threw: { code: e.code ?? null, message: e.message, path: e.path ?? null } }',
    '}',
    'console.log(JSON.stringify({ ...out, notes }))',
  ].join('\n') + '\n')
  return (name: string, args: unknown[]) => {
    const r = spawnSync(process.execPath, [script, name, JSON.stringify(args)], { cwd: root, encoding: 'utf8', timeout: 120000 })
    try {
      return JSON.parse((r.stdout ?? '').trim().split('\n').at(-1) ?? '') as { gave?: unknown; threw?: { code: string | null; message: string; path: string | null }; notes: string[] }
    } catch {
      throw new Error(`the script of the test did not say what the function gave: ${r.stdout}${r.stderr}`)
    }
  }
}

describe('order 422, point 2, a file that another program writes: the program writes under a name in a folder that the tool has just made new, what it wrote is taken to its place by its name, and what the tool moves, copies or takes away beside it goes by the same road', () => {
  const haveFfmpeg = !spawnSync('ffmpeg', ['-version']).error
  const FAR = 'the bytes of a file that is not the tool\'s\n'
  const HIS = 'a file of Brandon\'s\n'
  const LINK = 'a link lies at that path'
  const thrown = async (f: () => unknown) => {
    try {
      await f()
      return null
    } catch (e) {
      const x = e as NodeJS.ErrnoException
      return [x.code, x.message, x.path]
    }
  }

  it.runIf(haveFfmpeg)('422 f 6 a, by the function that has ffmpeg write a sound, in the test\'s own copy of the tool: with a second name of a file that is not the tool\'s at the place of the short test\'s sound, the sound is a new file and that file is the same by sha256, by size and by time; with a link at the place of a made up sound of the small run ffmpeg is not started, the error names the path and says that a link lies there, and the file at its far end is the same; no folder of the making is left', (ctx) => {
    const { root, H } = scratch410()
    try {
      const call = inside422(root)
      const his = write410(path.join(root, 'far', 'a sound that is not the tool\'s.wav'), FAR)
      const sound = path.join(H, 'test', 'sound.wav')
      fs.mkdirSync(path.dirname(sound), { recursive: true })
      link419(ctx, his, sound, 'second name')
      const before = lies419(his)
      const made = call('makeSound', ['<ctx>', sound, 'silence', 0.1])
      // MEASURED first: the file that is not the tool's is the same
      expect(lies419(his), JSON.stringify(made)).toBe(before)
      expect(made.gave, JSON.stringify(made)).toBe(true)
      expect(fs.readFileSync(sound).subarray(0, 4).toString('latin1')).toBe('RIFF')
      expect(fs.statSync(sound).nlink).toBe(1)
      expect(fs.readdirSync(path.dirname(sound))).toEqual(['sound.wav'])
      // a made up sound of the tool's own small run, with a link to his file at its place
      const tone = path.join(H, 'tones', 'film-a.wav')
      fs.mkdirSync(path.dirname(tone), { recursive: true })
      link419(ctx, his, tone)
      const refused = call('makeSound', ['<ctx>', tone, 'tone', 0.1])
      expect(lies419(his), JSON.stringify(refused)).toBe(before)
      expect(refused.threw).toEqual({ code: 'EINTHEWAY', message: LINK, path: tone })
      expect(lies419(tone)).toBe(`a link to ${his}`)
      expect(fs.readdirSync(path.dirname(tone))).toEqual(['film-a.wav'])
      expect(refused.notes.filter((l) => l.includes('ffmpeg'))).toEqual([])
    } finally {
      sweep410(root)
    }
  })

  it('422 f 6 b, by the function that makes the contact sheet of the short test: with a second name of a file that is not the tool\'s at the place of the sheet, the sheet is a new file and that file is the same by sha256, by size and by time; with a link there no picture is written, the error names the path and says that a link lies there, and the file at its far end is the same', async (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-sheet-'))
    try {
      const his = write410(path.join(t, 'far', 'a picture that is not the tool\'s.jpg'), FAR)
      const sheet = path.join(t, 'H', 'test', 'contact-sheet.jpg')
      fs.mkdirSync(path.dirname(sheet), { recursive: true })
      link419(ctx, his, sheet, 'second name')
      const before = lies419(his)
      const items = [{ label: 'a frame of the test', pairs: [{ ref: Buffer.alloc(8 * 8 * 3, 40), here: Buffer.alloc(8 * 8 * 3, 200), w: 8, h: 8, label: 'whole, at half size' }] }]
      const made = await Work.contactSheet(items, sheet, 'the title of the sheet')
      // MEASURED first: the file that is not the tool's is the same
      expect(lies419(his)).toBe(before)
      expect(fs.readFileSync(sheet).subarray(0, 2).toString('hex')).toBe('ffd8')
      expect([made.file, made.bytes]).toEqual([sheet, fs.statSync(sheet).size])
      expect(fs.statSync(sheet).nlink).toBe(1)
      fs.rmSync(sheet)
      link419(ctx, his, sheet)
      expect(await thrown(() => Work.contactSheet(items, sheet, 'the title of the sheet'))).toEqual(['EINTHEWAY', LINK, sheet])
      expect(lies419(his)).toBe(before)
      expect(lies419(sheet)).toBe(`a link to ${his}`)
      expect(fs.readdirSync(path.dirname(sheet))).toEqual(['contact-sheet.jpg'])
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('422 f 6 c, by the function that takes a draft of the tool\'s own small run as its film, in the test\'s own copy of the tool: with second names of files that are not the tool\'s at the record of the film and at the still, the record and the still are new files and those files are the same by sha256, by size and by time; with a link at the record of the film nothing is moved, written or taken away, the error names the path and says that a link lies there, and the file at its far end is the same', (ctx) => {
    const { root } = scratch410()
    try {
      const call = inside422(root)
      const names = readJson(rel('config', 'showcase.json')).deliver.master.names as Record<string, string>
      const mode = { small: true, names }
      const finals = path.join(root, 'out', 'work', 'master', 'test')
      const film = path.join(finals, names.loop)
      const unproven = film.replace(/\.mp4$/, '.unproven.mp4')
      const still = path.join(finals, `test-${names.still}`)
      const here = [names.loop, `${names.loop}.json`, path.basename(unproven), `${path.basename(unproven)}.json`, path.basename(still)]
      write410(path.join(root, 'out', 'master', 'test', 'loop', 'frame-000000.png'), 'the first frame of the loop')
      const u = { sha256: SHA('b'), proof: [{ check: 'the wrap', pass: false }, { check: 'frames', pass: true }] }
      const lay = () => {
        write410(unproven, 'the film that is not proven')
        write410(`${unproven}.json`, JSON.stringify(u))
      }
      const his = write410(path.join(root, 'far', 'a record that is not the tool\'s.json'), FAR)
      const picture = write410(path.join(root, 'far', 'a picture that is not the tool\'s.png'), HIS)
      lay()
      link419(ctx, his, `${film}.json`, 'second name')
      link419(ctx, picture, still, 'second name')
      const before = [lies419(his), lies419(picture)]
      const took = call('draftAccept', ['loop', mode])
      // MEASURED first: the two files that are not the tool's are the same
      expect([lies419(his), lies419(picture)], JSON.stringify(took)).toEqual(before)
      expect(took.gave, JSON.stringify(took)).toEqual(['the wrap'])
      expect(fs.readFileSync(film, 'utf8')).toBe('the film that is not proven')
      expect(readJson(`${film}.json`)).toEqual({ ...u, draftNoted: ['the wrap'] })
      expect(fs.readFileSync(still, 'utf8')).toBe('the first frame of the loop')
      expect(fs.readdirSync(finals).sort()).toEqual([names.loop, `${names.loop}.json`, path.basename(still)].sort())
      // a link at the record of the film: every place is looked at before the first move
      for (const f of [film, `${film}.json`, still]) fs.rmSync(f)
      lay()
      link419(ctx, his, `${film}.json`)
      const lay2 = all419(finals, here)
      const refused = call('draftAccept', ['loop', mode])
      expect(lies419(his), JSON.stringify(refused)).toBe(before[0])
      expect(refused.threw).toEqual({ code: 'EINTHEWAY', message: LINK, path: `${film}.json` })
      expect(all419(finals, here)).toEqual(lay2)
      expect(lay2[`${names.loop}.json`]).toBe(`a link to ${his}`)
    } finally {
      sweep410(root)
    }
  })

  it('422 f 6 d, command line, the word test, with a link at the name that the kept record of the calibration picture stands aside under (out/work/master/calibration.json.kept): the line ends before it writes anything, FAIL and exit 1, names the path and says that a link lies there, and the kept record, the kept picture, the link and the file at its far end are as they were; the same with a link at the place of the kept picture; and by the function that draws a second picture, in the test\'s own copy of the tool, with a link at the name the picture stands aside under: no tool is started, nothing is moved, and the link stays', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const master = path.join(root, 'out', 'work', 'master')
      const json = write410(path.join(master, 'calibration.json'), JSON.stringify({ sha256: SHA('c'), seconds: 1 }) + '\n')
      const png = write410(path.join(master, 'calibration.png'), 'the kept picture')
      const his = write410(path.join(root, 'far', 'a file that is not the tool\'s.json'), FAR)
      const names = ['calibration.json', 'calibration.json.kept', 'calibration.png', 'calibration.png.kept', 'calibration.png.json', 'calibration.png.json.kept']
      const lies = () => ({ at: all419(master, names), his: lies419(his), records: fs.readdirSync(H).sort() })
      link419(ctx, his, `${json}.kept`)
      const first = lies()
      const said = line410(root, 'test')
      // MEASURED first: the kept record lies at its place and is the same
      expect(lies(), said.out).toEqual(first)
      expect(first.at['calibration.json.kept']).toBe(`a link to ${his}`)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(`${json}.kept`))
      // a link at the place of the kept picture
      fs.rmSync(`${json}.kept`)
      fs.rmSync(png)
      link419(ctx, his, png)
      const second = lies()
      const again = line410(root, 'test')
      expect(lies(), again.out).toEqual(second)
      expect(again.code, again.out).toBe(1)
      expect(again.last).toBe(inTheWay422(png))
      // by the function: the kept picture is a plain file again, and a link lies at the name it stands aside under.
      // The tool that draws is a stand-in in the test's own copy: it ends at once with exit 1 and draws nothing
      fs.rmSync(png)
      write410(png, 'the kept picture')
      link419(ctx, his, `${png}.kept`)
      write410(path.join(root, 'tools', 'master.mjs'), 'process.exit(1)\n')
      const call = inside422(root)
      const third = lies()
      const twice = call('calibrationTwice', ['<ctx>', { local: false }, path.join(H, 'test')])
      expect(lies(), JSON.stringify(twice)).toEqual(third)
      expect(third.at['calibration.png.kept']).toBe(`a link to ${his}`)
      expect(twice.threw).toEqual({ code: 'EINTHEWAY', message: LINK, path: `${png}.kept` })
      expect(twice.notes.filter((l) => l.includes('master.mjs'))).toEqual([])
    } finally {
      sweep410(root)
    }
  })

  it('422 f 6 e, by the functions of the tool\'s places: the folder that the frames of the short test are drawn into is made new and exclusively, and what lies at its name, a folder too, is in the way, is named and stays as it is; a copy that the tool keeps is made under a fresh name and renamed onto its place, so that a second name of the file at the place keeps its bytes, and a link there is refused with the far file the same', async (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-made-'))
    try {
      const frames = path.join(t, 'H', 'test', 'frames')
      Place.newFolder(frames)
      expect(fs.readdirSync(frames)).toEqual([])
      const note = write410(path.join(frames, 'notes.txt'), HIS)
      expect(await thrown(() => Place.newFolder(frames))).toEqual(['EINTHEWAY', 'a folder lies at that path already, where this tool makes a folder new for what it draws', frames])
      expect(fs.readFileSync(note, 'utf8')).toBe(HIS)
      const linked = path.join(t, 'H', 'test', 'frames of another test')
      fs.symlinkSync(frames, linked, 'junction')
      expect(await thrown(() => Place.newFolder(linked))).toEqual(['EINTHEWAY', `${LINK}, where this tool makes a folder new for what it draws`, linked])
      expect(fs.readdirSync(frames)).toEqual(['notes.txt'])
      // the copy
      const from = write410(path.join(t, 'made', 'the film of the test.mp4'), 'the film that the test made')
      const his = write410(path.join(t, 'far', 'a film that is not the tool\'s.mp4'), FAR)
      const kept = path.join(t, 'H', 'test', 'the kept film.mp4')
      link419(ctx, his, kept, 'second name')
      const before = lies419(his)
      Place.putCopy(from, kept)
      expect(lies419(his)).toBe(before)
      expect(fs.readFileSync(kept, 'utf8')).toBe('the film that the test made')
      expect(fs.statSync(kept).nlink).toBe(1)
      fs.rmSync(kept)
      link419(ctx, his, kept)
      expect(await thrown(() => Place.putCopy(from, kept))).toEqual(['EINTHEWAY', LINK, kept])
      expect(lies419(his)).toBe(before)
      expect(fs.readdirSync(path.dirname(kept)).sort()).toEqual(['frames', 'frames of another test', 'the kept film.mp4'])
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })
})

describe('order 422, point 2, a copy or a bundle on the Desktop: a preview of the short test is replaced only where it is the tool\'s own by its record and never by a copy into the file in its place, and the folder of a failed test goes by the real path of the Desktop', () => {
  const HIS = 'a file of Brandon\'s\n'
  const SHEET = `${L.TITLE} - Test - Contact Sheet.jpg`

  it('422 f 7 a, by the function that puts a preview of the short test on the Desktop: the first preview is made at its name and the record names it; the next test replaces it by a new file, so that a second name of the old one keeps its bytes; a file at the name that the record does not name (a second name of a file of Brandon\'s) is left as it is, the same by sha256, by size and by time, and the preview lies beside it with (new) in its name; with a link at that name too nothing is put, and both paths are named with what lies at each', (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-desk-'))
    try {
      const call = { H: path.join(t, 'H') }
      const desk = path.join(t, 'the Desktop')
      fs.mkdirSync(desk)
      const at = path.join(desk, SHEET)
      const beside = path.join(desk, L.besideName(SHEET))
      const made = write410(path.join(t, 'made', 'contact-sheet.jpg'), 'the sheet of the first test')
      const recorded = () => readJson(path.join(call.H, Work.PREVIEWS)).files
      const facts = () => ({ sha256: L.sha256File(made), bytes: fs.statSync(made).size })
      const PUT = { at, beside: false, held: false, left: '', why: '' }
      // nothing lies at the name
      expect(Work.putPreview(call, made, desk, SHEET)).toEqual(PUT)
      expect(fs.readFileSync(at, 'utf8')).toBe('the sheet of the first test')
      expect(recorded()).toEqual({ [at]: [facts()] })
      // the next test, while the sheet of the first has a second name that Brandon kept
      const keptName = path.join(t, 'the sheet I kept.jpg')
      link419(ctx, at, keptName, 'second name')
      const kept = lies419(keptName)
      fs.writeFileSync(made, 'the sheet of the second test')
      expect(Work.putPreview(call, made, desk, SHEET)).toEqual(PUT)
      // MEASURED first: the file under the second name is the same
      expect(lies419(keptName)).toBe(kept)
      expect(fs.readFileSync(at, 'utf8')).toBe('the sheet of the second test')
      expect(recorded()).toEqual({ [at]: [facts()] })
      expect(fs.readdirSync(desk)).toEqual([SHEET])
      // a file of Brandon's at the name: the record does not name it
      const his = write410(path.join(t, 'far', 'a picture of Brandon\'s.jpg'), HIS)
      fs.rmSync(at)
      link419(ctx, his, at, 'second name')
      const before = lies419(his)
      const third = Work.putPreview(call, made, desk, SHEET)
      expect(lies419(his)).toBe(before)
      expect(third).toEqual({ at: beside, beside: true, held: false, left: Work.NOT_PUT, why: '' })
      expect(fs.readFileSync(beside, 'utf8')).toBe('the sheet of the second test')
      expect(Work.previewBeside('sheet of pictures', 'sheet', SHEET, third)).toBe(`"${SHEET}" on the Desktop was left as it is: a file lies at that path that this tool has no record of having put there. The sheet of this test is beside it as "${L.besideName(SHEET)}"`)
      // what the report says of a file that another program holds open stays word for word
      expect(Work.previewBeside('test film', 'film', 'a.mp4', { held: true, at: path.join(desk, 'a (new).mp4') })).toBe('the test film of an earlier test, "a.mp4" on the Desktop, is held open by another program and was left as it is. The film of this test is beside it as "a (new).mp4"')
      expect(Work.previewBeside('sheet of pictures', 'sheet', 'a.jpg', { held: true, at: path.join(desk, 'a (new).jpg') })).toBe('the sheet of pictures of an earlier test, "a.jpg" on the Desktop, is held open by another program and was left as it is. The sheet of this test is beside it as "a (new).jpg"')
      // a link at the name with (new) too: nothing is put
      fs.rmSync(beside)
      link419(ctx, his, beside)
      expect(Work.putPreview(call, made, desk, SHEET)).toEqual({ at: '', beside: false, held: false, left: '', why: `${at}: ${Work.NOT_PUT}; ${beside}: a link lies at that path` })
      expect(lies419(his)).toBe(before)
      expect(lies419(beside)).toBe(`a link to ${his}`)
      expect(fs.readdirSync(desk).sort()).toEqual([SHEET, L.besideName(SHEET)].sort())
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('422 f 7 b, by the functions that keep and take away the folder of a failed test: where a link stands above the Desktop, the folder is taken by the real path of the Desktop, read once; the tool names that path and its files lie there, and the test that passes after it takes the folder away by the same path', () => {
    const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-failed-')))
    try {
      const H = path.join(t, 'H')
      const real = path.join(t, 'where the Desktop is')
      const desktop = path.join(t, 'the Desktop')
      fs.mkdirSync(real)
      fs.symlinkSync(real, desktop, 'junction')
      for (const n of ['test.json', 'doctor.json']) write410(path.join(H, n), '{}')
      const notes: string[] = []
      const call = { H, note: (l: string) => notes.push(l) }
      const folder = path.join(real, L.failedTestName())
      const kept = Work.keepFailedTest(call, { time: new Date(Date.now() - 1000).toISOString(), desktop })
      expect(kept, notes.join('\n')).toEqual({ folder, files: 2, bytes: 4, pictures: 0 })
      expect(fs.readdirSync(folder).sort()).toEqual(['doctor.json', 'test.json'])
      Work.dropFailedTest(call, { desktop })
      expect(fs.existsSync(folder), notes.join('\n')).toBe(false)
      expect(fs.readdirSync(real)).toEqual([])
      // the real path of a folder that is not there yet is named under the nearest folder above it that is there
      expect(Place.realFolder(path.join(desktop, 'not there yet', 'deeper'))).toBe(path.join(real, 'not there yet', 'deeper'))
      expect(Place.realFolder(real)).toBe(real)
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('422 f 7 c, command line, the word test, with a link at the record of the previews (desktop-previews.json) that points to a file that is not the tool\'s: the line ends before it writes anything, FAIL and exit 1, names the path and says that a link lies there, and the file at the far end is the same by sha256, by size and by time', (ctx) => {
    const { root, H } = refusedTest419()
    try {
      const his = write410(path.join(root, 'far', 'a file that is not the tool\'s.json'), HIS)
      const record = path.join(H, Work.PREVIEWS)
      link419(ctx, his, record)
      const before = [lies419(his), fs.readdirSync(H).sort()]
      const said = line410(root, 'test')
      expect([lies419(his), fs.readdirSync(H).sort()], said.out).toEqual(before)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(record))
    } finally {
      sweep410(root)
    }
  })
})

describe('order 422, point 2, a zip and the scratch of the upload: a zip is made whole and put at its place by its name, the zip of the records takes plain files with one name from the tool\'s own folders, and the upload makes its two files in a folder of its own and puts at their places only what it wrote', () => {
  const FAR = 'the bytes of a file that is not the tool\'s\n'
  const HIS = 'a file of Brandon\'s\n'
  const NO_RECORD = 'a folder lies at that path that this tool has no record of having made'
  const DONE = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }), render: at410('PASS', 4, { pack: HERE410 }), check: at410('PASS', 5, { pack: HERE410 }), deliver: at410('PASS', 6, { pack: HERE410 }) }
  /** A stand-in for gh, as in test 7 h, that also writes down every call: the repo is private and may be written, there is no draft yet, and the draft that is made names no address to send to. */
  const standIn = (t: string) => {
    const log = path.join(t, 'what gh was asked.txt')
    const fake = write410(
      path.join(t, 'gh'),
      [
        '#!/usr/bin/env node',
        'const a = process.argv.slice(2), last = a.at(-1)',
        "import('node:fs').then((fs) => {",
        `  fs.appendFileSync(${JSON.stringify(log)}, a.join(' ') + '\\n')`,
        "  if (a[0] !== 'api') return",
        "  if (a.includes('POST')) console.log(JSON.stringify({ id: 7, draft: true, html_url: 'https://example.invalid/draft', upload_url: '' }))",
        "  else if (/\\/releases\\?/.test(last)) console.log('[]')",
        '  else console.log(JSON.stringify({ private: true, permissions: { push: true } }))',
        '})',
        '',
      ].join('\n'),
    )
    fs.chmodSync(fake, 0o755)
    return { fake, asked: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []) }
  }

  it('422 f 8 a, by the function that writes a zip: a link at the name that a zip was written under before is not written through, so that the far file keeps its bytes; a second name of the zip that lay there keeps its bytes; and a link at the place of the zip is in the way, is not removed and is named', (ctx) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-zip-'))
    try {
      const far = write410(path.join(t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const before = lies419(far)
      const out = path.join(t, 'upload', 'records.zip')
      fs.mkdirSync(path.dirname(out))
      // the name that the zip was written under before it went to its place: known before, by the number of the process
      const known = `${out}.${process.pid}.tmp`
      link419(ctx, far, known)
      const made = zipWrite(out, [{ name: 'a.txt', data: 'a record\n' }])
      // MEASURED first: the far file is as it was, and the link is as it was
      expect(lies419(far)).toBe(before)
      expect(lies419(known)).toBe(`a link to ${far}`)
      expect(zipRead(out).map((e: { name: string, data: Buffer }) => [e.name, e.data.toString('utf8')])).toEqual([['a.txt', 'a record\n']])
      expect(fs.readdirSync(path.dirname(out)).sort()).toEqual([path.basename(known), 'records.zip'].sort())
      // the sum it names is of the bytes that lie there
      expect(made).toEqual({ file: out, entries: 1, bytes: fs.statSync(out).size, sha256: L.sha256File(out) })
      // the next zip at the same place is a new file: a second name of the first keeps its bytes
      const keptName = path.join(t, 'the zip I kept.zip')
      link419(ctx, out, keptName, 'second name')
      const kept = lies419(keptName)
      zipWrite(out, [{ name: 'b.txt', data: 'another record\n' }])
      expect(lies419(keptName)).toBe(kept)
      expect(zipRead(out).map((e: { name: string }) => e.name)).toEqual(['b.txt'])
      // a link at the place itself
      const linked = path.join(t, 'upload', 'linked.zip')
      link419(ctx, far, linked)
      let thrown: unknown = null
      try {
        zipWrite(linked, [{ name: 'a.txt', data: 'a record\n' }])
      } catch (e) {
        thrown = e
      }
      expect(lies419(linked)).toBe(`a link to ${far}`)
      expect(lies419(far)).toBe(before)
      expect(thrown).toMatchObject({ code: 'EINTHEWAY', path: linked, message: 'a link lies at that path' })
      expect(fs.readdirSync(path.dirname(out)).sort()).toEqual([path.basename(known), 'linked.zip', 'records.zip'].sort())
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it('422 f 8 b, command line, the clean line with a link at the place of the zip of the records: the line ends before it writes anything, with the path named; the link is not removed, the far file keeps its bytes and no work file is deleted; after Brandon has taken the link away the same line passes, and the zip is a plain file that holds the records', (ctx) => {
    const { root, H } = scratch410({ ended: DONE })
    try {
      const desk = path.join(root, 'desk')
      const files = L.KINDS.map((kind: string) => fileOf410(kind, write410(path.join(desk, `${kind}.bin`), `the ${kind} that was delivered`)))
      const report = write410(path.join(desk, 'report.txt'), 'the report on the Desktop')
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, pack: HERE410, files, report, reportSha256: L.sha256File(report) }))
      // a render that ran: its state and its report lie beside the records, and the tool's own trees are named
      write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [] }))
      write410(path.join(H, 'report-render.txt'), 'the report of the render\n')
      own422(H, ['test'], ['out/master', 'out/work'])
      const own = [write410(path.join(root, 'out', 'master', 'film-b', 'a-chunk.mp4'), 'a chunk'), write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film'), path.join(H, 'render-state.json')]
      const far = write410(path.join(root, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const before = lies419(far)
      const place = path.join(H, 'upload', L.recordsName())
      fs.mkdirSync(path.dirname(place))
      link419(ctx, far, place)
      const said = line410(root, 'clean')
      // MEASURED first: the link is not removed, the far file is as it was, and nothing is deleted
      expect(lies419(place)).toBe(`a link to ${far}`)
      expect(lies419(far)).toBe(before)
      for (const f of own) expect(fs.existsSync(f), f).toBe(true)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(place))
      // Brandon takes the link away, and the same line passes
      fs.rmSync(place)
      const next = line410(root, 'clean')
      expect(next.code, next.out).toBe(0)
      expect(next.last).toMatch(/^PASS: the work files are deleted and /)
      expect(lies419(place)).toMatch(/^a file /)
      expect(zipRead(place).map((e: { name: string }) => e.name)).toContain('out/work/handoff/report-render.txt')
      for (const f of own) expect(fs.existsSync(f), f).toBe(false)
      expect(lies419(far)).toBe(before)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('422 f 8 c, by the function of the upload, refused because gh is not found: a link at the name that the sums were written under before is not written through and not removed, so that the far file keeps its bytes; the zip and the sums of the upload before stay as they were, and nothing of the tool lies beside them', async (ctx) => {
    const f = await uploadFixture()
    const gh = vi.spyOn(Machine, 'locate').mockReturnValue({ file: '', from: '' })
    try {
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const far = write410(path.join(f.t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const farBefore = lies419(far)
      const known = `${f.sums}.new`
      link419(ctx, far, known)
      const kept = [path.basename(f.zip), path.basename(f.sums)]
      const before = facts410(path.dirname(f.zip), kept)
      const r = await Up.upload(f.ctx)
      // MEASURED first: the far file is as it was, and the link is as it was
      expect(lies419(far)).toBe(farBefore)
      expect(lies419(known)).toBe(`a link to ${far}`)
      expect(r).toMatchObject({ pass: false, refused: true, why: L.ghMissing(process.platform) })
      expect(facts410(path.dirname(f.zip), kept)).toEqual(before)
      expect(fs.readdirSync(path.dirname(f.zip)).sort()).toEqual([...kept, path.basename(known)].sort())
      // the folder that the line made for its two files is gone, and the record of the tool's trees names none
      expect(Place.ownTrees(f.H).inHandoff).toEqual([])
    } finally {
      gh.mockRestore()
      f.end()
    }
  })

  it.skipIf(process.platform === 'win32')('422 f 8 d, by the function of the upload, with a stand-in for gh: a link at the place of the sums ends the line before gh is asked anything, so that no draft is made, and the link is not removed; and where a file in the folder of the line is not the file the line wrote any more, nothing goes to the two places: the zip and the sums of the upload before stay as they were, and the folder stays as it lies and is the tool\'s no more', async (ctx) => {
    const f = await uploadFixture()
    const gh = standIn(f.t)
    const located = vi.spyOn(Machine, 'locate').mockReturnValue({ file: gh.fake, from: 'this test' })
    try {
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const dir = path.dirname(f.zip)
      const far = write410(path.join(f.t, 'far', 'a file that is not the tool\'s.txt'), FAR)
      const farBefore = lies419(far)
      const kept = [path.basename(f.zip), path.basename(f.sums)]
      // 1. a link at the place of the sums
      const sumsBefore = fs.readFileSync(f.sums)
      fs.rmSync(f.sums)
      link419(ctx, far, f.sums)
      const zipBefore = lies419(f.zip)
      let thrown: unknown = null
      try {
        await Up.upload(f.ctx)
      } catch (e) {
        thrown = e
      }
      // MEASURED first: the link is not removed, and gh was asked nothing, so no draft was made
      expect(lies419(f.sums)).toBe(`a link to ${far}`)
      expect(gh.asked()).toEqual([])
      expect(lies419(far)).toBe(farBefore)
      expect(lies419(f.zip)).toBe(zipBefore)
      expect(thrown).toMatchObject({ code: 'EINTHEWAY', path: f.sums, message: 'a link lies at that path' })
      expect(fs.readdirSync(dir).sort()).toEqual([...kept].sort())
      // 2. Brandon takes the link away and the sums of the upload before lie there again. While the line asks GitHub,
      // another file comes to lie where the line made its sums: the line says what it is to send, and then the file is swapped
      fs.rmSync(f.sums)
      fs.writeFileSync(f.sums, sumsBefore)
      const before = facts410(dir, kept)
      const STRANGER = 'sums that this line did not write\n'
      let swapped = ''
      const say = (line: string) => {
        if (!line.startsWith('to send') || swapped) return
        // the file of the sums that the line made: in a folder of the line's own, or beside the place under the old name
        const beside = fs.readdirSync(dir).filter((n) => !kept.includes(n))
        const made = beside.map((n) => (fs.statSync(path.join(dir, n)).isDirectory() ? path.join(dir, n, path.basename(f.sums)) : path.join(dir, n))).find((p) => path.basename(p).startsWith(path.basename(f.sums)))
        if (!made) return
        fs.rmSync(made)
        fs.writeFileSync(made, STRANGER)
        swapped = made
      }
      thrown = null
      try {
        await Up.upload({ ...f.ctx, say })
      } catch (e) {
        thrown = e
      }
      expect(swapped).not.toBe('')
      // MEASURED first: the sums and the zip of the upload before are as they were
      expect(facts410(dir, kept)).toEqual(before)
      expect(thrown).toMatchObject({ code: 'EINTHEWAY', path: swapped, message: 'the file that this line made there is not the file it wrote any more' })
      // what lies there is not removed, and the record of the tool's trees names the folder no more
      expect(fs.readFileSync(swapped, 'utf8')).toBe(STRANGER)
      expect(path.dirname(path.dirname(swapped))).toBe(dir)
      expect(path.basename(path.dirname(swapped))).toMatch(/^[0-9a-f]{12}\.new$/)
      expect(Place.ownTrees(f.H).inHandoff).toEqual([])
      // the sentence of the line names the path
      expect(L.placeStopSays(thrown as Error)).toBe(`the work ended at a place of this tool that is in the way: ${swapped}: the file that this line made there is not the file it wrote any more. The tool did not follow what lies there, and did not write to it, empty it or remove it. Brandon moves or renames what lies at ${swapped}, then the same line is run again`)
      // the same line once more is not held up by the folder that stayed: it gets past its last refusal as test 7 h has it
      const again = await Up.upload(f.ctx)
      expect(again.why).toContain('GitHub named no address to send the files of this release to')
      expect(fs.readdirSync(dir).sort()).toEqual([...kept, path.basename(path.dirname(swapped))].sort())
      expect(fs.readFileSync(f.sums, 'utf8')).not.toContain('the sums of the upload that ran to its end')
    } finally {
      located.mockRestore()
      f.end()
    }
  })

  it('422 f 8 e, by the function that makes the zip of the records: it takes a plain file with one name, beside the records where its name is a name of the tool\'s and from a folder that the record of the tool\'s trees names; a file beside the records under a name that is none of the tool\'s, a record with a second name, a folder that the record does not name, and a report on the Desktop that is a link or is not the report the delivery recorded are left out, and each is said by name', async (ctx) => {
    // the folder lies in this clone, as the records of a render do: a record is named in the zip by its place in the clone
    const t = fs.mkdtempSync(path.join(process.cwd(), '.handoff-records-test-422-'))
    try {
      const { recordsZip } = await import('../tools/lib/handoff-upload.mjs')
      const H = path.join(t, 'handoff')
      const at = (name: string) => `${path.basename(t)}/handoff/${name}`
      const REPORT = 'the report of the delivery\n'
      const PRIVATE = '{"what": "bytes that are not a record of the render"}\n'
      const far = write410(path.join(t, 'far', 'private.json'), PRIVATE)
      const report = path.join(t, 'desk', 'Render Report.txt')
      fs.mkdirSync(path.dirname(report))
      write410(path.join(H, 'report-render.txt'), 'the report of the render\n')
      write410(path.join(H, 'deliver.json'), JSON.stringify({ pass: true, report, reportSha256: sha256(REPORT) }))
      own422(H, ['test'], [])
      write410(path.join(H, 'test', 'compare.json'), '{"what": "a record of the short test"}\n')
      // what is not the tool's: a file beside the records under a name of Brandon's, a folder that the record does
      // not name, a second name of a far file at the name of a record, and a link at the report
      write410(path.join(H, 'a note of Brandon\'s.json'), PRIVATE)
      write410(path.join(H, 'unnamed', 'note.json'), PRIVATE)
      link419(ctx, far, path.join(H, 'test.json'), 'second name')
      link419(ctx, far, report)
      const notes: string[] = []
      const call = { H, note: (l: string) => notes.push(l.trim()), say: () => {} }
      const mine = (n: string) => n.includes(path.basename(t)) || n.includes('Desktop/')
      const taken = () => {
        notes.length = 0
        const made = recordsZip(call, { small: true })
        const held = zipRead(made.file).map((e: { name: string, data: Buffer }) => [e.name, e.data.toString('utf8')] as [string, string])
        return { made, held, own: held.map(([n]) => n).filter(mine), said: notes.filter(mine) }
      }
      const first = taken()
      // MEASURED first: no byte of the far file is in the zip
      expect(first.held.filter(([, text]) => text.includes('bytes that are not a record of the render')).map(([n]) => n)).toEqual([])
      expect(first.own).toEqual([at('deliver.json'), at('report-render.txt'), at('test/compare.json'), at('trees.json')])
      expect([...first.said].sort()).toEqual(
        [
          'not in the zip of the records: Desktop/Render Report.txt: a link lies at that path',
          `not in the zip of the records: ${at('a note of Brandon\'s.json')}: no file of this tool has that name`,
          `not in the zip of the records: ${at('test.json')}: the file at that path has a second name`,
          `not in the zip of the records: ${at('unnamed')}: ${NO_RECORD}`,
        ].sort(),
      )
      // the sum it names is of the zip as it lies there
      expect(first.made.sha256).toBe(L.sha256File(first.made.file))
      // a plain file at the report that is not the report the delivery recorded
      fs.rmSync(report)
      fs.writeFileSync(report, 'another report\n')
      const second = taken()
      expect(second.own).toEqual(first.own)
      expect(second.said).toContain('not in the zip of the records: Desktop/Render Report.txt: it is not the report that the record of the delivery names by its sha256')
      // the report that the delivery recorded
      fs.writeFileSync(report, REPORT)
      const third = taken()
      expect([...third.own].sort()).toEqual(['Desktop/Render Report.txt', ...first.own].sort())
      expect(third.said.filter((n) => n.includes('Desktop/'))).toEqual([])
    } finally {
      fs.rmSync(t, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('422 f 8 f, the upload\'s own test: a folder at the place of its stand-ins that the tool has no record of having made is in the way. On the command line the line ends before it writes anything, with the path named. By the function with a stand-in for gh it is not removed and no draft is made; after Brandon has moved it away the test makes its stand-ins in a tree of its own and takes the tree away at its end', async () => {
    // the command line
    const { root, H } = scratch410()
    try {
      const dir = path.join(H, 'upload-test')
      const his = write410(path.join(dir, 'notes.txt'), HIS)
      const said = line410(root, L.UPLOAD_TEST_WORD)
      expect(fs.readFileSync(his, 'utf8')).toBe(HIS)
      expect(said.code, said.out).toBe(1)
      expect(said.last).toBe(inTheWay422(dir, NO_RECORD))
    } finally {
      sweep410(root)
    }
    // the function
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'order-422-upload-test-'))
    const gh = standIn(t)
    const spies = [vi.spyOn(Machine, 'locate').mockReturnValue({ file: gh.fake, from: 'this test' }), vi.spyOn(Machine, 'readTools').mockReturnValue({} as ReturnType<typeof Machine.readTools>)]
    try {
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const H2 = path.join(t, 'handoff')
      const dir = path.join(H2, 'upload-test')
      const his = write410(path.join(dir, 'notes.txt'), HIS)
      const call = { cmd: L.UPLOAD_TEST_WORD, T: { small: true }, H: H2, lines: [] as string[], tables: [], say: () => {}, note: () => {}, heartbeat: null, heartbeatLine: null, args: [] as string[] }
      let thrown: unknown = null
      let result: { pass: boolean } | null = null
      try {
        result = await Up.uploadTest(call)
      } catch (e) {
        thrown = e
      }
      // MEASURED first: his file is there, and no draft was made
      expect(fs.readFileSync(his, 'utf8')).toBe(HIS)
      expect(gh.asked().filter((l) => l.includes('POST'))).toEqual([])
      expect(result).toBe(null)
      expect(thrown).toMatchObject({ code: 'EINTHEWAY', path: dir, message: NO_RECORD })
      // Brandon moves the folder away
      fs.renameSync(dir, path.join(t, 'moved'))
      const next = await Up.uploadTest(call)
      // the stand-in names no address, so the test does not pass; its draft was asked for, and its tree is gone
      expect(next.pass).toBe(false)
      expect(gh.asked().filter((l) => l.includes('POST')).length).toBe(1)
      expect(lies419(dir)).toBe('nothing')
      expect(Place.ownTrees(H2).inHandoff).toEqual([])
      expect(fs.readFileSync(path.join(t, 'moved', 'notes.txt'), 'utf8')).toBe(HIS)
    } finally {
      for (const s of spies) s.mockRestore()
      fs.rmSync(t, { recursive: true, force: true })
    }
  }, 240000)

  it('422 f 8 g, the names of the tool\'s own files beside its records: every name with the ending of a record that the code of the handoff holds is a name that the zip of the records knows as the tool\'s, or is listed here as a name that lies elsewhere; a name of Brandon\'s and a name that the tool does not write are none of the tool\'s', async () => {
    const { ownName } = await import('../tools/lib/handoff-upload.mjs')
    // names that the code holds and that do not lie beside the records: in a folder below them, in the clone, in a zip
    const ELSEWHERE = ['manifest.json', 'STAMP.json', 'PLAN.json', 'build.json', 'showcase.json', 'package.json', 'stderr.txt', 'stdout.txt', 'calibration.json', 'calibration.png.json', 'calibration-second.json', 'made-from.json', 'stand-in.txt']
    const WORDS = [...L.COMMANDS, L.UPLOAD_TEST_WORD, L.STILL_TEST_WORD]
    const held = new Set<string>()
    const files = [rel('tools', 'handoff.mjs'), ...fs.readdirSync(rel('tools', 'lib')).filter((n) => /^handoff.*\.mjs$/.test(n)).map((n) => rel('tools', 'lib', n))]
    for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/['`]([A-Za-z0-9${}._-]+\.(?:json|txt|log|out))['`]/g)) held.add(m[1])
    // a name that begins with a path of the code (`${stem}.json` and the like) is the name of a file beside another file, not beside the records
    const plain = [...held].filter((n) => !n.startsWith('${'))
    const names = plain.flatMap((n) => (n.includes('${cmd}') ? WORDS.map((w) => n.replace('${cmd}', w)) : [n]))
    expect(names.filter((n) => n.includes('${'))).toEqual([])
    expect(names.filter((n) => !ELSEWHERE.includes(n) && !ownName(n)).sort()).toEqual([])
    expect(ELSEWHERE.filter((n) => !held.has(n) || ownName(n))).toEqual([])
    expect(names.length).toBeGreaterThan(60)
    for (const n of ['job.json', 'trees.json', 'report-test.txt', 'report-upload-test-refused.txt', 'job-render.log', 'job-render-now.out', 'job-still-test-earlier.out']) expect(ownName(n), n).toBe(true)
    for (const n of ['a note of Brandon\'s.json', 'note.json', 'report-mine.txt', 'job-test.log.1', 'job-.out', 'report-.txt', 'job-test-before.txt']) expect(ownName(n), n).toBe(false)
  })
})

describe('order 422, point 4: the folders named out in the clone are the tool\'s own', () => {
  it('422 point 4, the file: rule 9 says in one sentence that the folder out of the clone and every folder inside it are the tool\'s own, and that neither the agent nor Brandon puts a file or a link of his own into them; the sentences of rule 9 before it stand as they stood, and the file holds 27 commands', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const rules = guide.slice(guide.indexOf('## Rules for the agent'))
    const nine = rules.slice(rules.indexOf('\n9. '), rules.indexOf('\n\n', rules.indexOf('\n9. ') + 1)).replace(/\s+/g, ' ').trim()
    expect(nine).toBe('9. Never mix the work of two computers. Copy nothing from another machine into the clone\'s folder `out`. The tool refuses frames that another graphics card drew. The folder `out` of the clone and every folder inside it are the tool\'s own: neither you nor Brandon puts a file or a link of his own into them.')
    expect(guideCommands(guide).size).toBe(27)
  })
})

describe('order 423, a: the tool ends only a process that it can show to be its own, and it ends the very process it looked at', () => {
  const RENDER = 'node tools/handoff.mjs render'
  const ASKS = 'That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing'
  const AGAIN = `Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: ${RENDER}`
  const NEXT = `the full render was begun here and has not ended. Nothing finished is lost, and by the records its line is the next one. ${ASKS}. Next line: ${RENDER}`
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const LINUX = process.platform === 'linux'
  const made = (root: string) => fs.readFileSync(path.join(root, 'look-made.txt'), 'utf8').trim().split('\n')

  it.skipIf(!LINUX)('423 a 1, command line: a process that is no browser and no child of the tool, and carries the folder of the look in its command, lives through a status that passes and through a look that hangs; the Chrome that hung is ended and nothing of it is left', async () => {
    const { root, H } = scratch410({ ended: passed })
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const folder = path.join(temp, 'snow-globe-look-known')
      by = await bystander423(root, `--user-data-dir=${path.join(folder, 'playwright_chromiumdev_profile-bystander')}`)
      expect(lives423(by.pid)).toBe(true)
      // a status that passes: the look is made in the folder that the process names, and Chrome answers
      const pass = line410(root, 'status', [], SMALL410, { ...knownLook423(root), TMPDIR: temp })
      expect(pass.code).toBe(0)
      expect(made(root)[0]).toBe(folder)
      expect(lives423(by.pid)).toBe(true)
      expect(pass.last.endsWith(NEXT)).toBe(true)
      expect(pass.last).not.toContain('left alone')
      expect(fs.readdirSync(temp)).toEqual([])
      // a look that hangs: the Chrome of the look is ended by its numbers, and the process that names the folder lives
      const hung = line410(root, 'status', [], SMALL410, { ...knownLook423(root, standIn414(root, 'noAnswer')), TMPDIR: temp })
      expect(hung.code).toBe(0)
      expect(lives423(by.pid)).toBe(true)
      expect(hung.last).toMatch(/This status could not look at everything the render line asks before it draws: Chrome did not answer within 30 s on an empty page; the look waited 3\d\.\d s, then ended that Chrome \(\d+ process(es)? by (its|their) numbers?\) and took its folder away\. So the render line is named by the records alone/)
      expect(hung.last).not.toContain('left alone')
      expect(fs.readdirSync(temp)).toEqual([])
      // MEASURED by the list of processes: the one process that still names the folder is the one the tool did not start
      const naming = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
        try {
          return fs.readFileSync(`/proc/${n}/cmdline`, 'utf8').includes(folder)
        } catch {
          return false
        }
      }).map(Number)
      expect(naming).toEqual([by.pid])
    } finally {
      by?.kill('SIGKILL')
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('423 a 2, command line: a shell that names the folder of the look in its own command and is the parent of the tool lives through a status that passes, and its other child lives', async () => {
    const { root, H } = scratch410({ ended: passed })
    let shell: { pid?: number, exitCode: number | null, signalCode: string | null } | null = null
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const folder = path.join(temp, 'snow-globe-look-known')
      const script = `sleep 600 & echo $! > other.pid; "${process.execPath}" tools/handoff.mjs status > said.txt 2>&1; echo $? > code.txt; wait; : --user-data-dir=${path.join(folder, 'playwright_chromiumdev_profile-shell')}`
      const { spawn } = await import('node:child_process')
      const child = spawn('/bin/sh', ['-c', script], { cwd: root, env: { ...process.env, HANDOFF_TEST: SMALL410, ...knownLook423(root), TMPDIR: temp }, stdio: 'ignore', detached: true })
      shell = child
      const file = (n: string) => path.join(root, n)
      const said = () => (fs.existsSync(file('said.txt')) ? fs.readFileSync(file('said.txt'), 'utf8').trim().split('\n').at(-1) ?? '' : '')
      // until the shell has written how the status ended, or the shell is gone and the status has said its last line
      for (let n = 0; n < 480 && !fs.existsSync(file('code.txt')) && !(child.exitCode !== null || child.signalCode !== null ? /^(PASS|FAIL): /.test(said()) : false); n++) await new Promise((r) => setTimeout(r, 250))
      await new Promise((r) => setTimeout(r, 500))
      // MEASURED: the look was made in the folder the shell names, and the shell is the parent of the tool
      expect(made(root)).toEqual([folder, String(child.pid)])
      expect(child.signalCode).toBeNull()
      expect(lives423(child.pid as number)).toBe(true)
      const other = Number(fs.readFileSync(file('other.pid'), 'utf8').trim())
      expect(lives423(other)).toBe(true)
      expect(fs.readFileSync(file('code.txt'), 'utf8').trim()).toBe('0')
      expect(said().endsWith(NEXT)).toBe(true)
      expect(said()).not.toContain('left alone')
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      try {
        if (shell?.pid) process.kill(-shell.pid, 'SIGKILL')
      } catch {}
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('423 a 3, command line: a process that names a folder whose path begins with the path of the folder of the look and goes on lives through a status that passes', async () => {
    const { root, H } = scratch410({ ended: passed })
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const folder = path.join(temp, 'snow-globe-look-known')
      by = await bystander423(root, `--user-data-dir=${path.join(`${folder}-and-more`, 'playwright_chromiumdev_profile-bystander')}`)
      const pass = line410(root, 'status', [], SMALL410, { ...knownLook423(root), TMPDIR: temp })
      expect(pass.code).toBe(0)
      expect(made(root)[0]).toBe(folder)
      expect(lives423(by.pid)).toBe(true)
      expect(pass.last.endsWith(NEXT)).toBe(true)
      expect(pass.last).not.toContain('left alone')
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      by?.kill('SIGKILL')
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)("423 a 4, by the function's own seam: a number whose start is another one at the second look gets no signal, and the process under that number lives; the same number with the start that was read is ended", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'order-423-')))
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      const folder = path.join(dir, 'snow-globe-look-known')
      fs.mkdirSync(folder)
      const arg = `--user-data-dir=${path.join(folder, 'playwright_chromiumdev_profile-earlier')}`
      by = await bystander423(dir, arg)
      const real = Processes.processStart(by.pid)
      expect(typeof real).toBe('string')
      // the seam: what the first look saw under that number was the browser of this look (a child of the tool, the
      // folder of its profile one whole argument, not older than the folder), with another start than the process
      // that is under the number now. The second look and the signal are the function's own
      const row = { pid: by.pid, parent: process.pid, started: `${real}-earlier`, startedMs: Date.now(), program: process.execPath, command: `${process.execPath} ${arg}`, args: [process.execPath, arg] }
      // order 430 a: the program of the browser is given by the one who asks, as the look gives it; no process adds to it
      const end = await Processes.endBrowsersOf(folder, { wait: 1200, since: Date.now() - 1000, program: process.execPath, seam: { table: () => [row], facts: () => [row] } })
      await new Promise((r) => setTimeout(r, 300))
      expect(lives423(by.pid)).toBe(true)
      expect(end.ended).toBe(0)
      expect(end.left).toEqual([by.pid])
      // the step of the signal alone: another start, no signal; the start that was read, the signal; gone, nothing
      expect([...Processes.endSameProcesses([{ pid: by.pid, started: `${real}-earlier` }])]).toEqual([[by.pid, 'other']])
      await new Promise((r) => setTimeout(r, 300))
      expect(lives423(by.pid)).toBe(true)
      expect([...Processes.endSameProcesses([{ pid: by.pid, started: real }])]).toEqual([[by.pid, 'ended']])
      for (let n = 0; n < 40 && lives423(by.pid); n++) await new Promise((r) => setTimeout(r, 50))
      expect(lives423(by.pid)).toBe(false)
      expect(['gone', 'other']).toContain(Processes.endSameProcesses([{ pid: by.pid, started: real }]).get(by.pid))
    } finally {
      by?.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it.skipIf(!LINUX)("423 a 6, by the function's own seam: a process of the browser's program that is older than the folder of the look, and one whose start the system does not give, get no signal, and the sentence names both numbers with the reason and does not say that Chrome was closed or ended", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'order-423-')))
    const by: Awaited<ReturnType<typeof bystander423>>[] = []
    try {
      const folder = path.join(dir, 'snow-globe-look-known')
      fs.mkdirSync(folder)
      const since = Date.now()
      const browser = '/opt/the-browser-of-this-look/chrome'
      const rows: Record<string, unknown>[] = []
      for (const name of ['older', 'unread']) {
        const arg = `--user-data-dir=${path.join(folder, `playwright_chromiumdev_profile-${name}`)}`
        const p = await bystander423(dir, arg)
        by.push(p)
        rows.push(name === 'older'
          ? { pid: p.pid, parent: 1, started: Processes.processStart(p.pid), startedMs: since - 60000, program: browser, command: `${browser} ${arg}`, args: [browser, arg] }
          : { pid: p.pid, parent: process.pid, started: null, startedMs: null, program: browser, command: `${browser} ${arg}`, args: [browser, arg] })
      }
      const end = await Processes.endBrowsersOf(folder, { wait: 1200, since, program: browser, seam: { table: () => rows, facts: () => rows } })
      await new Promise((r) => setTimeout(r, 300))
      expect(by.map((p) => lives423(p.pid))).toEqual([true, true])
      expect(end).toEqual({ ended: 0, left: [], unshown: [{ pid: by[1].pid, why: 'its start could not be read' }, { pid: by[0].pid, why: 'it is older than the folder of this look' }], folder: true, asked: true })
      const ALONE = `2 processes that name the folder of this look were left alone, because the tool could not show them to be the Chrome it had started: ${by[1].pid} (its start could not be read), ${by[0].pid} (it is older than the folder of this look)`
      expect(Work.lookEnded(end, folder, true)).toEqual({ then: `; ${ALONE}`, after: `After the look at Chrome on an empty page, ${ALONE}` })
      // and where nothing is left, the look says what it said before this order, word for word
      expect(Work.lookEnded({ ended: 0, left: [], unshown: [], folder: true, asked: true }, folder, true)).toEqual({ then: ', then closed that Chrome and took its folder away', after: '' })
      expect(Work.lookEnded({ ended: 3, left: [], unshown: [], folder: true, asked: true }, folder, true)).toEqual({ then: ', then ended that Chrome (3 processes by their numbers) and took its folder away', after: '' })
      expect(Work.lookEnded({ ended: 0, left: [], unshown: [], folder: true, asked: true }, folder, false)).toEqual({ then: '', after: '' })
    } finally {
      for (const p of by) p.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it.skipIf(!LINUX)('423 a 7, command line: no Chrome is found for the look, so the tool knows no program of its Chrome: a process that carries the folder of a profile of this look as a whole argument is left alone, and the status and the stop name its number and say why; neither says that a Chrome was ended or closed. Where the Chrome is found and cannot be opened, its program is known, and a process of another program is not named', async () => {
    const { root, H } = scratch410({ ended: passed })
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const folder = path.join(temp, 'snow-globe-look-known')
      by = await bystander423(root, `--user-data-dir=${path.join(folder, 'playwright_chromiumdev_profile-bystander')}`)
      // order 430 a: the program of the Chrome of a look is known before Chrome is started. So the look knows no
      // program only where no Chrome is found at the places the tool looks in: a home folder that holds none
      const home = fs.mkdtempSync(path.join(root, 'home-'))
      const env = { ...knownLook423(root), TMPDIR: temp, HOME: home, SHOWCASE_CHROME: '' }
      const ALONE = `; 1 process that names the folder of this look was left alone, because the tool could not show it to be the Chrome it had started: ${by.pid} (the program of the Chrome of this look is not known, so its program could not be held against it). So `
      const said = line410(root, 'status', [], SMALL410, env)
      expect(said.code).toBe(0)
      expect(made(root)[0]).toBe(folder)
      expect(lives423(by.pid)).toBe(true)
      expect(said.last).toMatch(/This status could not look at everything the render line asks before it draws: Chrome could not be opened to ask which card draws \(no browser found\. Looked in: [^)]+\); the look waited \d+\.\d s; 1 process that names the folder of this look was left alone/)
      expect(said.last).toContain(`${ALONE}the render line is named by the records alone`)
      expect(said.last).not.toMatch(/ended that Chrome|closed that Chrome/)
      expect(fs.readdirSync(temp)).toEqual([])
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410, env)
      expect(stop.code).toBe(1)
      expect(lives423(by.pid)).toBe(true)
      expect(stop.last).toContain(`${ALONE}what could not be looked at is not known, and the render line is named by the records alone. ${AGAIN}`)
      expect(stop.last).not.toMatch(/ended that Chrome|closed that Chrome/)
      // the Chrome is found and cannot be opened (the folder of its profile is refused): its program is known, the
      // process that names the folder runs another program and is no child of the tool, and it is not named
      fs.rmSync(path.join(root, 'look-made.txt'))
      const refused = line410(root, 'status', [], SMALL410, { ...knownLook423(root, standIn414(root, 'noProfile')), TMPDIR: temp })
      expect(refused.code).toBe(0)
      expect(made(root)[0]).toBe(folder)
      expect(lives423(by.pid)).toBe(true)
      expect(refused.last).toMatch(/This status could not look at everything the render line asks before it draws: Chrome could not be opened to ask which card draws \(browserType\.launch: EACCES: permission denied, mkdtemp '[^']+playwright_chromiumdev_profile-XXXXXX'\); the look waited \d+\.\d s\. So the render line is named by the records alone/)
      expect(refused.last).not.toContain('left alone')
      expect(refused.last).not.toMatch(/ended that Chrome|closed that Chrome/)
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      by?.kill('SIGKILL')
      sweep410(root)
    }
  }, 480000)

  it('423 a 8, the plan and the stop: what a look that came about left alone is said before the last sentence, where the render line is named and where it is not', () => {
    const LEFT = 'After the look at Chrome on an empty page, 1 process that names the folder of this look was left alone, because the tool could not show it to be the Chrome it had started: 4242 (its start could not be read)'
    const base = { packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null, ended: passed }
    const named = L.statusPlan({ ...base, left: LEFT })
    expect(named.next).toBe(RENDER)
    expect(named.why).toBe(`the full render was begun here and has not ended. Nothing finished is lost, and by the records its line is the next one. ${LEFT}. ${ASKS}`)
    expect(L.renderStopNext({ ...base, left: LEFT })).toBe(`${LEFT}. ${AGAIN}`)
    const WHY = 'Chrome draws on another card than the one this machine must draw with'
    const refused = L.statusPlan({ ...base, left: LEFT, renderWhy: WHY })
    expect(refused.next).toBe('')
    expect(refused.why).toBe(`the render line would be refused now and would draw nothing: ${WHY}. ${LEFT}. ${L.RENDER_TABLE}`)
    // (order 423 b: the stop says the words of the plan, and what was left alone stands in them)
    expect(L.renderStopNext({ ...base, left: LEFT, renderWhy: WHY })).toBe(`Its line would be refused now and would draw nothing: ${WHY}. ${LEFT}. ${L.RENDER_TABLE}. ${L.STATUS_SAYS}`)
    // nothing left alone: the sentences are the ones of before, word for word
    expect(L.statusPlan(base).why).toBe(`the full render was begun here and has not ended. Nothing finished is lost, and by the records its line is the next one. ${ASKS}`)
    expect(L.renderStopNext(base)).toBe('')
  })
})

/**
 * Order 430 a: a second browser of the same program as the Chrome of a look, started by another process that lives
 * on, after the folder of the look is made and with the folder of a profile inside it as one whole argument. The
 * process that starts it waits for the folder of the look (`knownLook423` writes `look-made.txt`), then starts the
 * browser and writes its number beside itself (`second.pid`).
 */
const second430 = async (root: string, folder: string, chrome: string) => {
  const { spawn } = await import('node:child_process')
  const lines = [
    "const { spawn } = require('node:child_process')",
    "const fs = require('node:fs')",
    "const path = require('node:path')",
    'const [made, folder, chrome] = process.argv.slice(2)',
    'const wait = setInterval(() => {',
    '  if (!fs.existsSync(made)) return',
    '  clearInterval(wait)',
    "  const c = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + path.join(folder, 'playwright_chromiumdev_profile-second'), 'about:blank'], { stdio: 'ignore' })",
    "  fs.writeFileSync(path.join(__dirname, 'second.pid'), String(c.pid))",
    '  setInterval(() => {}, 1000)',
    '}, 50)',
  ]
  const child = spawn(process.execPath, [write410(path.join(root, 'second-browser.cjs'), lines.join('\n') + '\n'), path.join(root, 'look-made.txt'), folder, chrome], { stdio: 'ignore' })
  return child as { pid: number, kill: (signal?: string) => boolean }
}
/** The numbers of the processes that live and carry `text` in their command (Linux). */
const naming430 = (text: string) =>
  fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
    try {
      return fs.readFileSync(`/proc/${n}/cmdline`, 'utf8').includes(text) && lives423(Number(n))
    } catch {
      return false
    }
  }).map(Number)

describe('order 430, a: which process a look takes as its own: the program of its Chrome is known before, a parent that lives keeps what it started, and older than the folder is older', () => {
  const LINUX = process.platform === 'linux'
  const BROWSER = '/opt/the-browser-of-this-look/chrome'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const INIT = { pid: 1, parent: 0, started: 'boot:1', startedMs: 1000, program: '/sbin/init', command: '/sbin/init', args: ['/sbin/init'], session: 1 }
  const scene = () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'order-430-')))
    const folder = path.join(dir, 'snow-globe-look-known')
    fs.mkdirSync(folder)
    return { dir, folder }
  }
  const argOf = (folder: string, name: string) => `--user-data-dir=${path.join(folder, `playwright_chromiumdev_profile-${name}`)}`
  /** A row as the list of processes gives it: `program` with the folder of a profile of the look as one whole argument. */
  const rowOf = (folder: string, name: string, pid: number, parent: number, more: Record<string, unknown> = {}) => {
    const arg = argOf(folder, name)
    return { pid, parent, started: `start-of-${pid}`, startedMs: Date.now(), program: BROWSER, command: `${BROWSER} ${arg}`, args: [BROWSER, arg], session: 700000, ...more }
  }
  const LIVES = (parent: number) => `a process that lives and is not this tool's is its parent (${parent}), and the tool cannot show that this one did not start it`

  it.skipIf(!LINUX)("430 a 1, by the function's own seam: a child of the tool that carries the folder of a profile of this look and runs another program than the one the tool gave to be started gets no signal and is named, and its program does not come to count as the browser's: a process of that program whose parent is gone gets no signal either", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const { dir, folder } = scene()
    const by: Awaited<ReturnType<typeof bystander423>>[] = []
    try {
      const since = Date.now() - 1000
      const rows: Record<string, unknown>[] = [INIT]
      for (const name of ['child', 'handed-on']) {
        const p = await bystander423(dir, argOf(folder, name))
        by.push(p)
        rows.push(rowOf(folder, name, p.pid, name === 'child' ? process.pid : 1, { started: Processes.processStart(p.pid), program: process.execPath }))
      }
      const end = await Processes.endBrowsersOf(folder, { wait: 1200, since, program: BROWSER, seam: { table: () => rows, facts: () => rows } })
      await new Promise((r) => setTimeout(r, 300))
      // red on d7e2263d by the two processes that are taken: both get the signal and are gone
      expect(by.map((p) => lives423(p.pid))).toEqual([true, true])
      expect(end).toEqual({ ended: 0, left: [], unshown: [{ pid: by[0].pid, why: `it is a child of this tool, and its program is not the program that this tool gave to be started as Chrome (${process.execPath})` }], folder: true, asked: true })
      // the same child with the program that the tool gave is the tool's own, and what it started with it
      const own = Processes.browsersOfLook([rowOf(folder, 'child', 500, 77), rowOf(folder, 'child', 501, 500)], { folder, since, self: 77, programs: new Set([BROWSER]), system: 'linux' })
      expect(own.own.map((r: { pid: number }) => r.pid)).toEqual([500, 501])
      expect(own.unshown).toEqual([])
      // the program is known before a Chrome is started: the browser the tool names by its path, and with --local
      // the Chrome that the library finds in its own list of places (none is installed on this machine)
      const { findBrowser } = await import('../tools/lib/browser.mjs')
      expect(await Work.chromeGiven({ local: false })).toBe(findBrowser())
      expect(await Work.chromeGiven({ local: true })).toBe(fs.existsSync('/opt/google/chrome/chrome') ? '/opt/google/chrome/chrome' : null)
    } finally {
      for (const p of by) p.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it.skipIf(!LINUX)("430 a 2, by the function's own seam: a process of the browser's own program that carries the same whole argument and has another parent that lives gets no signal and is named with why; one whose parent is shown to be gone is the tool's, by the rule of each system", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const { dir, folder } = scene()
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      const since = Date.now() - 1000
      by = await bystander423(dir, argOf(folder, 'second'))
      // the parent that lives: a process of another program, in whose session the browser was born
      const parent = { pid: process.ppid, parent: 1, started: 'start-of-parent', startedMs: since - 60000, program: '/usr/bin/another', command: '/usr/bin/another', args: ['/usr/bin/another'], session: 700000 }
      const rows = [INIT, parent, rowOf(folder, 'second', by.pid, parent.pid, { started: Processes.processStart(by.pid) })]
      const end = await Processes.endBrowsersOf(folder, { wait: 1200, since, program: BROWSER, seam: { table: () => rows, facts: () => rows } })
      await new Promise((r) => setTimeout(r, 300))
      // red on d7e2263d by the process that is taken: it gets the signal and is gone
      expect(lives423(by.pid)).toBe(true)
      expect(end).toEqual({ ended: 0, left: [], unshown: [{ pid: by.pid, why: LIVES(parent.pid) }], folder: true, asked: true })
      // each system by its own rule, on rows alone
      const look = (system: string, list: Record<string, unknown>[], live?: number[]) => {
        const got = Processes.browsersOfLook(list, { folder, since, self: 77, programs: new Set([BROWSER]), system, ...(live ? { live: new Set(live) } : {}) })
        return { own: got.own.map((r: { pid: number }) => r.pid), unshown: got.unshown }
      }
      const other = (pid: number, more: Record<string, unknown> = {}) => ({ pid, parent: 1, started: `start-of-${pid}`, startedMs: since - 60000, program: '/usr/bin/another', command: '/usr/bin/another', args: ['/usr/bin/another'], session: 600000, ...more })
      // Linux: a process whose parent is gone is handed on to process 1, or to a process above it that asked for
      // such processes. Its session shows that the parent of now did not start it
      expect(look('linux', [INIT, rowOf(folder, 'a', 500, 1)])).toEqual({ own: [500], unshown: [] })
      expect(look('linux', [other(40), rowOf(folder, 'a', 500, 40)])).toEqual({ own: [500], unshown: [] })
      expect(look('linux', [other(40, { session: 40 }), rowOf(folder, 'a', 500, 40)])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(40) }] })
      expect(look('linux', [other(40), rowOf(folder, 'a', 500, 40, { session: 600000 })])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(40) }] })
      expect(look('linux', [INIT, rowOf(folder, 'a', 500, 1, { session: 500 })])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(1) }] })
      expect(look('linux', [INIT, rowOf(folder, 'a', 500, 1, { session: 1 })])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(1) }] })
      expect(look('linux', [INIT, rowOf(folder, 'a', 500, 1, { session: null })])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(1) }] })
      expect(look('linux', [rowOf(folder, 'a', 500, 40)], [500, 40])).toEqual({ own: [], unshown: [{ pid: 500, why: 'the process that is its parent now (40) could not be read, so the tool cannot tell whether that process started it' }] })
      // what a process that is left alone started is left with it
      expect(look('linux', [other(40, { session: 40 }), rowOf(folder, 'a', 500, 40), rowOf(folder, 'a', 501, 500)])).toEqual({ own: [], unshown: [{ pid: 500, why: LIVES(40) }, { pid: 501, why: 'its parent (500) lives and is left alone' }] })
      // Windows keeps the number of the parent: gone where no process lives under it, or where the process under
      // it started after the child
      const child = rowOf(folder, 'a', 500, 40, { startedMs: since + 500 })
      expect(look('win32', [child], [500])).toEqual({ own: [500], unshown: [] })
      expect(look('win32', [other(40, { startedMs: since + 501 }), child])).toEqual({ own: [500], unshown: [] })
      expect(look('win32', [other(40, { startedMs: since + 500 }), child])).toEqual({ own: [], unshown: [{ pid: 500, why: "a process that lives and is not this tool's started it, by the number of its parent (40)" }] })
      expect(look('win32', [other(40), child])).toEqual({ own: [], unshown: [{ pid: 500, why: "a process that lives and is not this tool's started it, by the number of its parent (40)" }] })
      expect(look('win32', [other(40, { started: null, startedMs: null }), child])).toEqual({ own: [], unshown: [{ pid: 500, why: 'the start of the process under the number of its parent (40) could not be read, so the tool cannot tell whether that process started it' }] })
      expect(look('win32', [child], [500, 40])).toEqual({ own: [], unshown: [{ pid: 500, why: 'the start of the process under the number of its parent (40) could not be read, so the tool cannot tell whether that process started it' }] })
      // macOS hands the process on to process 1, which starts programs itself there: the tool cannot tell, and leaves it
      expect(look('darwin', [INIT, rowOf(folder, 'a', 500, 1)])).toEqual({ own: [], unshown: [{ pid: 500, why: 'its parent (1) is no process of this tool, and on this system the tool reads nothing that tells a process that was handed on from one that its parent started' }] })
      // on every system: what a process of the tool started is the tool's, whoever else lives
      for (const system of ['linux', 'win32', 'darwin']) expect(look(system, [rowOf(folder, 'main', 400, 77), rowOf(folder, 'a', 500, 400)])).toEqual({ own: [400, 500], unshown: [] })
    } finally {
      by?.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it.skipIf(!LINUX)("430 a 3, by the function's own seam: a process that is older than the folder of the look by one second gets no signal and is named as older; the slack is the grain in which the system gives a start, and no more", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const { dir, folder } = scene()
    let by: Awaited<ReturnType<typeof bystander423>> | null = null
    try {
      const since = Date.now()
      by = await bystander423(dir, argOf(folder, 'older'))
      const rows = [rowOf(folder, 'older', by.pid, process.pid, { started: Processes.processStart(by.pid), startedMs: since - 1000 })]
      const end = await Processes.endBrowsersOf(folder, { wait: 1200, since, program: BROWSER, seam: { table: () => rows, facts: () => rows } })
      await new Promise((r) => setTimeout(r, 300))
      // red on d7e2263d by the process that is taken: it gets the signal and is gone
      expect(lives423(by.pid)).toBe(true)
      expect(end).toEqual({ ended: 0, left: [], unshown: [{ pid: by.pid, why: 'it is older than the folder of this look' }], folder: true, asked: true })
      // each system by the grain of its own start, on rows alone: a child of the tool and one that was handed on
      const OLDER = 'it is older than the folder of this look'
      const look = (system: string, before: number) => {
        const got = Processes.browsersOfLook([INIT, rowOf(folder, 'main', 400, 77, { startedMs: since - before }), rowOf(folder, 'a', 500, system === 'win32' ? 40 : 1, { startedMs: since - before })], { folder, since, self: 77, programs: new Set([BROWSER]), system, live: new Set([1, 400, 500]) })
        return { own: got.own.map((r: { pid: number }) => r.pid), unshown: got.unshown }
      }
      const both = { own: [], unshown: [{ pid: 400, why: OLDER }, { pid: 500, why: OLDER }] }
      // Windows gives the start in ticks of 100 ns and the tool keeps the milliseconds: no slack
      expect(Processes.startGrain('win32')).toBe(0)
      expect(look('win32', 1)).toEqual(both)
      expect(look('win32', 0)).toEqual({ own: [400, 500], unshown: [] })
      // Linux counts the start in ticks of its clock: one tick (MEASURED on this machine: getconf CLK_TCK)
      const tick = 1000 / Number(spawnSync('/usr/bin/getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout.trim())
      expect(Processes.startGrain('linux')).toBe(tick)
      expect(tick).toBeLessThanOrEqual(10)
      expect(look('linux', 1000)).toEqual(both)
      expect(look('linux', tick)).toEqual(both)
      expect(look('linux', tick - 1)).toEqual({ own: [400, 500], unshown: [] })
      // macOS writes the start out to the second: one second, there alone
      expect(Processes.startGrain('darwin')).toBe(1000)
      expect(look('darwin', 1000).unshown[0]).toEqual({ pid: 400, why: OLDER })
      expect(look('darwin', 1000).own).toEqual([])
      expect(look('darwin', 999).own).toEqual([400])
    } finally {
      by?.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)

  it.skipIf(!LINUX)('430 a 4, command line: a second browser of the same program, started by another process that lives, after the folder of the look was made and with the same whole argument, lives through a look that hangs, with all that it started; the status names its number and why it was left, and the Chrome of the look is ended', async () => {
    const { root, H } = scratch410({ ended: passed })
    let helper: Awaited<ReturnType<typeof second430>> | null = null
    let second = 0
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const folder = path.join(temp, 'snow-globe-look-known')
      const { findBrowser } = await import('../tools/lib/browser.mjs')
      helper = await second430(root, folder, findBrowser())
      const hung = line410(root, 'status', [], SMALL410, { ...knownLook423(root, standIn414(root, 'noAnswer')), TMPDIR: temp })
      second = Number(fs.readFileSync(path.join(root, 'second.pid'), 'utf8'))
      expect(hung.code).toBe(0)
      expect(fs.readFileSync(path.join(root, 'look-made.txt'), 'utf8').split('\n')[0]).toBe(folder)
      // MEASURED by the list of processes: the second browser lives with what it started, and every process that
      // still names the folder of the look is one of its own. Red on d7e2263d by the browser that is taken
      expect(lives423(second)).toBe(true)
      expect(lives423(helper.pid)).toBe(true)
      const naming = naming430(folder).filter((n) => n !== helper?.pid)
      expect(naming).toContain(second)
      expect(naming.length).toBeGreaterThan(1)
      expect(naming).toEqual(naming430(argOf(folder, 'second')))
      // the status: the Chrome of the look did not answer and was ended by its numbers; the second browser was left
      // alone and is named with why, and what it started with it
      expect(hung.last).toMatch(/This status could not look at everything the render line asks before it draws: Chrome did not answer within 30 s on an empty page; the look waited 3\d\.\d s, then ended that Chrome \(\d+ process(es)? by (its|their) numbers?\)( and took its folder away)?; \d+ processes that name the folder of this look were left alone, because the tool could not show them to be the Chrome it had started: /)
      expect(hung.last).toContain(`${second} (${LIVES(helper.pid)})`)
      expect(hung.last).toContain(`(its parent (${second}) lives and is left alone)`)
      expect(hung.last).not.toContain('could not be ended')
    } finally {
      for (const pid of second ? naming430(`playwright_chromiumdev_profile-second`).filter((n) => naming430(root).includes(n)) : []) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {}
      }
      helper?.kill('SIGKILL')
      await new Promise((r) => setTimeout(r, 300))
      sweep410(root)
    }
  }, 480000)

  it("430 a 5, by the function's own seam, as on macOS: a process of the browser's program that was handed on to process 1 gets no signal; it is named where it is still there a short time after, and is not named where it has left by itself", async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const { dir, folder } = scene()
    try {
      const since = Date.now() - 1000
      const rows = [INIT, rowOf(folder, 'helper', 4000001, 1)]
      const signals: unknown[] = []
      const signal = (list: { pid: number }[]) => {
        signals.push(list.map((r) => r.pid))
        return new Map(list.map((r) => [r.pid, 'ended']))
      }
      // it stays: no signal, and it is named. Red on d7e2263d by the process that is taken (the signal goes out)
      const stays = await Processes.endBrowsersOf(folder, { wait: 5000, since, program: BROWSER, seam: { table: () => rows, facts: () => rows, signal, self: 77, system: 'darwin' } })
      expect(signals).toEqual([])
      expect(stays).toEqual({ ended: 0, left: [], unshown: [{ pid: 4000001, why: 'its parent (1) is no process of this tool, and on this system the tool reads nothing that tells a process that was handed on from one that its parent started' }], folder: true, asked: true })
      // it leaves by itself after the first look: no signal, and nothing is named
      fs.mkdirSync(folder)
      let looks = 0
      const table = () => (looks++ ? [INIT] : rows)
      const leaves = await Processes.endBrowsersOf(folder, { wait: 5000, since, program: BROWSER, seam: { table, facts: (pids: number[], all: { pid: number }[]) => all.filter((r) => pids.includes(r.pid)), signal, self: 77, system: 'darwin' } })
      expect(signals).toEqual([])
      expect(looks).toBeGreaterThan(1)
      expect(leaves).toEqual({ ended: 0, left: [], unshown: [], folder: true, asked: true })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 60000)
})

describe('order 430, c: an end is said only after it happened, and no process that lives is forgotten', () => {
  const LINUX = process.platform === 'linux'
  const STILL = 'fast-watch,still=3,stand-in=close'
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  /** The line run again while it answers RUNNING, `most` times at most: this is the test's own limit. */
  const toItsEnd = (root: string, word: string, switches: string, most = 4) => {
    let r = line410(root, word, [], switches)
    for (let n = 1; n < most && r.code === 3; n++) r = line410(root, word, [], switches)
    return r
  }
  /** The record of a render that says it is at work, and whose last sign of life is twenty minutes old. */
  const oldJob = (H: string, pid: number, more: Record<string, unknown> = {}) => write410(path.join(H, 'job.json'), JSON.stringify({ id: 'render-before', cmd: 'render', state: 'running', pid, started: new Date(Date.now() - 20 * 60000).toISOString(), ...more }))
  const profileOf = (H: string, name: string) => path.join(H, 'browser-profiles', `playwright_chromiumdev_profile-${name}`)
  const recordOf = (H: string, pid: number) => path.join(H, 'browser-processes', `${pid}.json`)
  const NO_START = 'its record holds no start, so the tool cannot show whether the process that lives under the number is the one of the record'
  const otherStart = (start: string) => `it started at another time than the record says (its start reads ${start}, and the record says ${start}-before)`

  it.skipIf(!LINUX)('430 c 1, command line: the record of a render names a number that is alive under another start (the reader\'s case): the render line says no end of it, says with the number that the process is not the work of the record before that record is changed, and then says the stop of work that is gone; the process lives on', async () => {
    const { root, H } = scratch410()
    const by = await bystander423(root, '--waits')
    try {
      const start = Machine.processStart(by.pid) as string
      expect(start).toBeTruthy()
      oldJob(H, by.pid, { processStart: `${start}-before` })
      const r = line410(root, 'render')
      expect(r.code, r.out).toBe(1)
      // the reader's two sentences: an end that was said and did not happen, and its denial with no number
      expect(r.out).not.toContain('it is ended here')
      expect(r.out).not.toContain('so it is not ended')
      const said = `the record of the work of "render" names process ${by.pid}, and the process that lives under that number now is not the one of the record: ${otherStart(start)}. It is not this tool's and it is left alone; the work of the record is gone`
      expect(r.out).toContain(said)
      expect(r.last).toMatch(/^FAIL: "render" was stopped before it ended: its process is gone \(the machine slept or restarted, or the process was ended\)\./)
      expect(r.out.indexOf(said)).toBeLessThan(r.out.lastIndexOf(r.last))
      // nothing was sent to it, and the record holds the stop
      expect(Machine.processStart(by.pid)).toBe(start)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ id: 'render-before', state: 'stopped', stops: 1 })
    } finally {
      by.kill('SIGKILL')
      sweep410(root)
    }
  }, 120000)

  it.skipIf(!LINUX)('430 c 2, command line: the sweep of the recorded browsers. A record whose number is alive under another start goes only after a sentence that names the number and what was shown; a record whose process lives and cannot be shown to be the tool\'s stays, the stop names its number and why and says no end of all, and the status says it again for as long as it lives', async () => {
    const { root, H } = scratch410()
    const other = await bystander423(root, `--user-data-dir=${profileOf(H, 'other1')}`)
    const quiet = await bystander423(root, `--user-data-dir=${profileOf(H, 'quiet1')}`)
    try {
      const start = Machine.processStart(other.pid) as string
      write410(recordOf(H, other.pid), JSON.stringify({ pid: other.pid, started: `${start}-before`, profile: profileOf(H, 'other1') }))
      // a record that holds no start: the tool cannot show which process lives under its number
      write410(recordOf(H, quiet.pid), JSON.stringify({ pid: quiet.pid, profile: profileOf(H, 'quiet1') }))
      // the folder of these records is the tool's own by its record of its trees, as after a run of the tool
      own422(H, ['browser-processes'])
      const r = toItsEnd(root, 'still-test', STILL)
      expect(r.code, r.out).toBe(1)
      // the record of the process that lives and is left is not gone
      expect(lives423(quiet.pid)).toBe(true)
      expect(fs.existsSync(recordOf(H, quiet.pid))).toBe(true)
      // the number under another start: said with the number, and only then is its record gone
      expect(r.out).toContain(`the record of a browser of this tool names process ${other.pid}, and the process that lives under that number now is not the one of the record: ${otherStart(start)}. It is not this tool's and it is left alone; the record is taken away`)
      expect(fs.existsSync(recordOf(H, other.pid))).toBe(false)
      expect(Machine.processStart(other.pid)).toBe(start)
      // the process that lives and is left: its record stays and holds why
      const left = `process ${quiet.pid}, on record as a browser of this tool, lives and is left alone: ${NO_START}. Its record stays`
      expect(r.out).toContain(left)
      expect(lives423(quiet.pid)).toBe(true)
      expect(readJson(recordOf(H, quiet.pid))).toMatchObject({ pid: quiet.pid, left: { why: NO_START } })
      // the stop says no end of all, and names what was left; what the work itself had started is gone
      expect(r.last).toContain(`it stood still: nothing moved for`)
      expect(r.last).toContain(`and the tool did not end every process on its records: ${left}. The last line that tool wrote: "stand-in: closing the browser".`)
      expect(r.last).not.toContain('so the tool ended it and the browsers it had recorded')
      expect(r.out).toContain('MEASURED: ended 1 recorded tool and 1 recorded browser left by the handoff')
      expect(fs.readdirSync(path.join(H, 'browser-processes'))).toEqual([`${quiet.pid}.json`])
      // the status says it again for as long as the process lives, and writes nothing but its report
      const before = fs.readFileSync(recordOf(H, quiet.pid), 'utf8')
      const again = line410(root, 'status')
      expect(again.code, again.out).toBe(0)
      expect(again.last).toContain(`${left}. Next line: `)
      expect(again.out).toContain(`left alone  ${left}`)
      expect(fs.readFileSync(recordOf(H, quiet.pid), 'utf8')).toBe(before)
      quiet.kill('SIGKILL')
      for (let n = 0; n < 50 && lives423(quiet.pid); n++) await wait(100)
      const after = line410(root, 'status')
      expect(after.code, after.out).toBe(0)
      expect(after.out).not.toContain(`process ${quiet.pid}`)
    } finally {
      other.kill('SIGKILL')
      quiet.kill('SIGKILL')
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 c 3, command line: work that gave no sign, whose process lives and cannot be shown to be the tool\'s own: one sentence says its number and why it is left, no sentence says an end, its record stays and nothing is started beside it, and the status says it again for as long as it lives', async () => {
    const { root, H } = scratch410()
    const by = await bystander423(root, '--waits')
    try {
      oldJob(H, by.pid)
      const r = line410(root, 'render')
      expect(r.code, r.out).toBe(1)
      expect(r.out).not.toContain('it is ended here')
      expect(r.out).not.toContain('so it is not ended')
      const said = `the last "render" gave no sign of life for 20 min. Process ${by.pid} lives under the number of its record and is left alone: ${NO_START}. Nothing is started beside it. Stop and report`
      expect(r.last).toBe(`FAIL: ${said}`)
      expect(lives423(by.pid)).toBe(true)
      // the record of the work stays as it was, with why its process was left; no other work was started
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ id: 'render-before', state: 'running', pid: by.pid, left: { why: NO_START } })
      const again = line410(root, 'status')
      expect(again.code, again.out).toBe(0)
      expect(again.last).toContain(`render: ${said}. Next line: none`)
      expect(again.out).toContain('at work     not known: the process of "render" lives, gives no sign and is left alone')
      // once the process is gone, the status says the work as stopped and no process as left
      by.kill('SIGKILL')
      for (let n = 0; n < 50 && lives423(by.pid); n++) await wait(100)
      const after = line410(root, 'status')
      expect(after.last).not.toContain(`Process ${by.pid} lives`)
      expect(after.last).toContain('"render" was stopped before it ended')
      expect(after.out).toContain('at work     nothing')
    } finally {
      by.kill('SIGKILL')
      sweep410(root)
    }
  }, 120000)

  it.skipIf(!LINUX)('430 c 4, command line: work that gave no sign and is shown to be the work of the record: the line sends the end, looks until the process is gone, and only then says that it was ended', async () => {
    const { root, H } = scratch410()
    const by = await bystander423(root, '--waits')
    try {
      oldJob(H, by.pid, { processStart: Machine.processStart(by.pid) })
      const r = line410(root, 'render')
      expect(r.code, r.out).toBe(1)
      // no sentence that says an end before the process was looked at
      expect(r.out).not.toContain('it is ended here')
      expect(r.last).toMatch(/^FAIL: "render" was stopped before it ended: it gave no sign of life for 20 min and was ended here\./)
      expect(lives423(by.pid)).toBe(false)
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ id: 'render-before', state: 'stopped', stops: 1 })
    } finally {
      by.kill('SIGKILL')
      sweep410(root)
    }
  }, 120000)

  it.skipIf(!LINUX)('430 c 5, by the function: the record of a browser that hung up stays while its process lives, and goes once the process is gone', async () => {
    const P = await import('../tools/lib/handoff-processes.mjs')
    const { root, H } = scratch410()
    const profile = profileOf(H, 'hung1')
    const by = await bystander423(root, `--user-data-dir=${profile}`)
    try {
      const hungUp = P.rememberBrowser(H, by.pid, profile)
      expect(fs.existsSync(recordOf(H, by.pid))).toBe(true)
      // the browser hangs up and its process lives on: the record is not taken away
      hungUp()
      await wait(400)
      expect(lives423(by.pid)).toBe(true)
      expect(fs.existsSync(recordOf(H, by.pid))).toBe(true)
      // the process is gone: the record goes at one of the looks that follow
      by.kill('SIGKILL')
      for (let n = 0; n < 60 && fs.existsSync(recordOf(H, by.pid)); n++) await wait(100)
      expect(fs.existsSync(recordOf(H, by.pid))).toBe(false)
    } finally {
      by.kill('SIGKILL')
      sweep410(root)
    }
  }, 60000)
})

/**
 * Order 430 b: a file that node loads before the tool, in front of the two calls of the library's forced path. It
 * writes every signal to a group and every call of taskkill into forced.txt beside itself, and then passes the call
 * on as it was. `deaf`: the message that asks a Chrome to close never reaches it. `mute`: no message reaches it at
 * all, so its launch never answers. `half`: it opens, and the question for its processes never reaches it. The tool
 * itself has no switch for any of them.
 */
const forced430 = (root: string, how: 'heard' | 'deaf' | 'mute' | 'half' = 'heard') => {
  const lines = [
    "const fs = require('node:fs')",
    "const path = require('node:path')",
    "const cp = require('node:child_process')",
    "const rec = path.join(__dirname, 'forced.txt')",
    'const kill = process.kill',
    'process.kill = function (pid, sig) {',
    "  if (typeof pid === 'number' && pid < 0) fs.appendFileSync(rec, 'group ' + pid + ' ' + sig + '\\n')",
    '  return kill.call(this, pid, sig)',
    '}',
    'const spawnSync = cp.spawnSync',
    'cp.spawnSync = function (file, ...rest) {',
    "  if (/^taskkill /i.test(String(file))) fs.appendFileSync(rec, file + '\\n')",
    '  return spawnSync.call(this, file, ...rest)',
    '}',
    "require('node:module').syncBuiltinESMExports()",
    ...(how === 'heard' ? [] : [
      "const core = path.dirname(require.resolve('playwright-core/package.json', { paths: [process.cwd()] }))",
      "const { PipeTransport } = require(path.join(core, 'lib', 'server', 'pipeTransport.js'))",
      'const send = PipeTransport.prototype.send',
      'PipeTransport.prototype.send = function (message) {',
      how === 'deaf' ? "  if (message && message.method === 'Browser.close') return" : how === 'half' ? "  if (message && message.method === 'SystemInfo.getProcessInfo') return" : '  if (message) return',
      '  return send.call(this, message)',
      '}',
    ]),
  ]
  return { NODE_OPTIONS: `--require ${write410(path.join(root, `stand-in-forced-${how}.cjs`), lines.join('\n') + '\n')}`, DEBUG: 'pw:browser*' }
}
/** What the library's forced path was called with, as the stand-in wrote it down: empty where it was never reached. */
const forcedSaid430 = (root: string) => {
  try {
    return fs.readFileSync(path.join(root, 'forced.txt'), 'utf8').trim().split('\n').filter(Boolean)
  } catch {
    return []
  }
}
/**
 * Order 430 b: a script of the test that opens a Chrome as every tool under the handoff does (launch of
 * tools/lib/browser.mjs, with the handoff's folder for profiles in the variable the handoff sets), and then does
 * one thing with it. It writes the number of the library's child into opened.txt.
 */
const probe430 = (root: string) =>
  write410(path.join(root, 'probe-430.mjs'), [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    "import diagnostics from 'node:diagnostics_channel'",
    "import { pathToFileURL } from 'node:url'",
    'const how = process.argv[2]',
    'const root = process.cwd()',
    'const made = []',
    "diagnostics.subscribe('child_process', (m) => made.push(m.process))",
    "const { launch } = await import(pathToFileURL(path.join(root, 'tools', 'lib', 'browser.mjs')).href)",
    'const t0 = Date.now()',
    'let browser',
    'try {',
    '  browser = await launch({})',
    '} catch (e) {',
    "  console.log(`NOT OPENED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${String(e.message).split('\\n')[0]}`)",
    '  process.exit(0)',
    '}',
    'await browser.newPage()',
    "const child = made.find((c) => (c.spawnargs ?? []).some((a) => String(a).startsWith('--user-data-dir=')))",
    "fs.writeFileSync(path.join(root, 'opened.txt'), String(child.pid))",
    'const t1 = Date.now()',
    "if (how === 'close') {",
    '  await browser.close()',
    '  console.log(`CLOSED after ${((Date.now() - t1) / 1000).toFixed(1)} s`)',
    "} else if (how === 'error') {",
    "  setTimeout(() => { throw new Error('the tool ends by an error while its Chrome is open') }, 0)",
    "} else if (how === 'gone') {",
    '  // the Chrome is ended from outside, by its number; the tool ends at the moment Node reports that end,',
    '  // before the pipes of that Chrome are closed',
    "  child.once('exit', () => process.exit(0))",
    "  process.kill(child.pid, 'SIGKILL')",
    '} else setInterval(() => {}, 1000)',
  ].join('\n') + '\n')

describe('order 430, b: no Chrome of the tool is ended by tree or by group behind the tool\'s back: where the tool can come first, it ends that Chrome itself, the library\'s child through its handle and the rest by their numbers', () => {
  const LINUX = process.platform === 'linux'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const RENDER = 'node tools/handoff.mjs render'
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const profiles = (H: string) => path.join(H, 'browser-profiles')
  /** The variables of a tool under the handoff, with the stand-in in front of the library's forced path. */
  const envOf = async (root: string, H: string, how: 'heard' | 'deaf' | 'mute' | 'half', more: Record<string, string> = {}) => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    return { ...process.env, HANDOFF_TEST: '', [Processes.PROFILE_ENV]: Processes.profileRoot(H), ...forced430(root, how), ...more }
  }
  const run = async (root: string, H: string, how: 'heard' | 'deaf' | 'mute' | 'half', what: string, more: Record<string, string> = {}, timeout = 400000) => {
    const t0 = Date.now()
    const r = spawnSync(process.execPath, [probe430(root), what], { cwd: root, encoding: 'utf8', timeout, env: await envOf(root, H, how, more) })
    return { code: r.status, out: `${r.stdout}${r.stderr}`, said: (r.stdout ?? '').trim().split('\n'), seconds: (Date.now() - t0) / 1000 }
  }
  /** What is left of the Chromes of this clone, MEASURED by the list of processes and the list of files. */
  const leftOf = async (H: string) => {
    for (let n = 0; n < 20 && naming430(profiles(H)).length; n++) await wait(250)
    const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    return { processes: naming430(profiles(H)), profiles: list(profiles(H)), records: list(path.join(H, 'browser-processes')) }
  }
  const NOTHING = { processes: [], profiles: [], records: [] }
  const ENDED = /(\d+) processes of that Chrome were ended, looked for again and found gone$/

  it.skipIf(!LINUX)('430 b 1, by the seam that every Chrome of a tool under the handoff passes through (launch of tools/lib/browser.mjs with the handoff\'s folder for profiles): a Chrome that does not close when it is asked is ended by the tool itself after the tool\'s own 20 s, the library\'s forced path (a signal to the group, taskkill with the tree) is never reached, the tool says what it ended after it looked again, and no process, no profile and no record of that Chrome is left', async () => {
    const { root, H } = scratch410()
    try {
      const r = await run(root, H, 'deaf', 'close')
      expect(r.code).toBe(0)
      const pid = Number(fs.readFileSync(path.join(root, 'opened.txt'), 'utf8'))
      // the library's forced path, by the stand-in that stands in front of it and by the library's own log.
      // Red on d7e2263d by both: "group -<the number of its child> SIGKILL" and "<will force kill>"
      expect(forcedSaid430(root)).toEqual([])
      expect(r.out).not.toContain('<will force kill>')
      // the tool's own time is shorter than the library's 30 s
      const closed = /^CLOSED after (\d+\.\d) s$/.exec(r.said.at(-1) ?? '')
      expect(closed).not.toBeNull()
      expect(Number(closed?.[1])).toBeGreaterThanOrEqual(19.5)
      expect(Number(closed?.[1])).toBeLessThan(27)
      // what the tool says, after it looked again: the library's child and what that Chrome had started
      const said = r.said.find((l) => l.startsWith('Chrome (process ')) ?? ''
      expect(said.startsWith(`Chrome (process ${pid}) did not close within 20 s when the tool asked it to, so the tool ended it itself: `)).toBe(true)
      expect(Number(ENDED.exec(said)?.[1])).toBeGreaterThan(1)
      expect(await leftOf(H)).toEqual(NOTHING)
      expect(lives423(pid)).toBe(false)
      // the file names that line by the words the tool printed, and says the limit that stays with its system
      const md = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
      expect(md).toContain(`\`${said.slice(0, said.indexOf(': ')).replace(String(pid), '<number>')}\``)
      expect(md.replace(/\s+/g, ' ')).toContain('On Windows that way is the program taskkill with /T and /F on the number of that Chrome: it ends every process that Windows lists as started under that number')
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 b 2, command line: the Chrome of a look answers and does not close: the status has its answer and names the render line as the next line, ends in under 25 s, the library\'s forced path is never reached, and no process and no folder of that look is left', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const t0 = Date.now()
      const said = line410(root, 'status', [], SMALL410, { ...forced430(root, 'deaf'), TMPDIR: temp })
      const seconds = (Date.now() - t0) / 1000
      expect(said.code).toBe(0)
      // red on d7e2263d by the signal to the group, by the library's own log, and by the status that says of a
      // Chrome that had answered that it did not answer
      expect(forcedSaid430(root)).toEqual([])
      expect(said.out).not.toContain('<will force kill>')
      expect(said.out).not.toContain('did not answer')
      expect(said.out).not.toContain('could not look')
      expect(said.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(seconds).toBeLessThan(25)
      // MEASURED by the list of processes and the list of files
      for (let n = 0; n < 20 && naming430(temp).length; n++) await wait(250)
      expect(naming430(temp)).toEqual([])
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 b 3, by the seam: the tool ends by an error while its Chrome is open: that Chrome is ended by the tool before the library\'s own listener runs, the forced path is never reached, and no process, no profile and no record of that Chrome is left', async () => {
    const { root, H } = scratch410()
    try {
      const r = await run(root, H, 'heard', 'error')
      expect(r.code).toBe(1)
      expect(r.out).toContain('the tool ends by an error while its Chrome is open')
      const pid = Number(fs.readFileSync(path.join(root, 'opened.txt'), 'utf8'))
      // red on d7e2263d by "group -<the number of its child> SIGKILL" and by "<will force kill>"
      expect(forcedSaid430(root)).toEqual([])
      expect(r.out).not.toContain('<will force kill>')
      expect(r.out).toContain(`[pid=${pid}] <skipped force kill spawnedProcess.killed=true processClosed=false>`)
      expect(await leftOf(H)).toEqual(NOTHING)
      expect(lives423(pid)).toBe(false)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 b 4, by the seam: an interrupt while a Chrome that does not close is open: the tool ends that Chrome at the first interrupt, before the library\'s own listener runs, the tool ends without a second one, the forced path is never reached, and nothing of that Chrome is left', async () => {
    const { root, H } = scratch410()
    const { spawn } = await import('node:child_process')
    const child = spawn(process.execPath, [probe430(root), 'wait'], { cwd: root, env: await envOf(root, H, 'deaf'), stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      let out = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (out += d))
      const ended = new Promise<number | null>((done) => child.on('close', (code) => done(code)))
      for (let n = 0; n < 240 && !fs.existsSync(path.join(root, 'opened.txt')) && child.exitCode === null; n++) await wait(250)
      const pid = Number(fs.readFileSync(path.join(root, 'opened.txt'), 'utf8'))
      expect(lives423(pid)).toBe(true)
      // the first interrupt; a second one only where the tool is still there 8 s later (on d7e2263d it is: the
      // library asks a Chrome that does not close, and ends its group at the second interrupt)
      let interrupts = 0
      for (; interrupts < 2 && child.exitCode === null; ) {
        child.kill('SIGINT')
        interrupts++
        await Promise.race([ended, wait(8000)])
      }
      expect(await ended).toBe(130)
      // red on d7e2263d by "group -<the number of its child> SIGKILL", sent at the second interrupt
      expect(forcedSaid430(root)).toEqual([])
      expect(out).not.toContain('<will force kill>')
      expect(interrupts).toBe(1)
      expect(await leftOf(H)).toEqual(NOTHING)
      expect(lives423(pid)).toBe(false)
    } finally {
      child.kill('SIGKILL')
      for (const pid of naming430(profiles(H))) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {}
      }
      await wait(300)
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 b 5, by the seam: a Chrome that does not open within the tool\'s own time (shorter than the library\'s 180 s; 5 s here by the test\'s own switch) is ended by the tool itself, which says so with what it ended; the library, which gives the launch up later and would end that Chrome by its group, is never reached', async () => {
    const { root, H } = scratch410()
    try {
      const r = await run(root, H, 'mute', 'close', { HANDOFF_TEST: 'chrome-open=5' })
      expect(r.code).toBe(0)
      // red on d7e2263d by the signal to the group, after the library's 180 s and its 30 s for a close
      expect(forcedSaid430(root)).toEqual([])
      expect(r.out).not.toContain('<will force kill>')
      const said = r.said.at(-1) ?? ''
      expect(said).toMatch(/^NOT OPENED after [5-9]\.\d s: Chrome did not open within 5 s, so the tool ended it itself: \d+ processes of that Chrome were ended, looked for again and found gone$/)
      expect(await leftOf(H)).toEqual(NOTHING)
      // the tool's own time without the switch is shorter than the library's
      const Processes: any = await import('../tools/lib/handoff-processes.mjs')
      expect(Processes.CHROME_OPEN_MS).toBe(150000)
      expect(Processes.CHROME_CLOSE_MS).toBe(20000)
    } finally {
      sweep410(root)
    }
  }, 480000)

  it.skipIf(!LINUX)('430 b 6, by the seam: a Chrome that ended by itself (ended here from outside, by its number) and is not yet reported as closed, at the moment the tool ends: the library signals no group under a number whose process is gone', async () => {
    const { root, H } = scratch410()
    try {
      const r = await run(root, H, 'heard', 'gone')
      expect(r.code).toBe(0)
      const pid = Number(fs.readFileSync(path.join(root, 'opened.txt'), 'utf8'))
      // red on d7e2263d by "group -<the number of the child that is gone> SIGKILL" and by "<will force kill>"
      expect(forcedSaid430(root)).toEqual([])
      expect(r.out).not.toContain('<will force kill>')
      expect(r.out).toContain(`[pid=${pid}] <skipped force kill spawnedProcess.killed=true processClosed=false>`)
      expect(await leftOf(H)).toEqual(NOTHING)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('430 b 7, by the seam: a Chrome that opened and does not answer the question the tool asks it about itself before it has a record: the tool gives it up after its own time (5 s here by the test\'s own switch), closes it by its own close and says so with the number; it does not wait without end, and nothing of that Chrome is left', async () => {
    const { root, H } = scratch410()
    try {
      // red on d7e2263d by the tool that waits without end: the test ends it after 60 s, and it has no exit of its own
      const r = await run(root, H, 'half', 'close', { HANDOFF_TEST: 'chrome-open=5' }, 60000)
      expect(r.seconds).toBeLessThan(40)
      expect(r.code).toBe(0)
      expect(forcedSaid430(root)).toEqual([])
      expect(r.out).not.toContain('<will force kill>')
      const said = r.said.at(-1) ?? ''
      const m = /^NOT OPENED after [5-9]\.\d s: Chrome \(process (\d+)\) opened and did not answer the tool's questions about itself within 5 s, so the tool gave it up and asked it to close: process (\d+) has ended$/.exec(said)
      expect(m, said).not.toBeNull()
      expect(m?.[1]).toBe(m?.[2])
      expect(await leftOf(H)).toEqual(NOTHING)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('433 3, the check that the hosted proof runs on Windows and macOS (.github/handoff-proof/chrome-stays.mjs), run here on Linux: against a clone with the tool as it is, its control hears the library\'s forced path, through the seam the tool ends a Chrome that does not close and one that is open when the program ends by an error, and its one line says PASS; against a clone whose tool waits longer for a close than the library does, its one line says PROBLEM and names the forced path that was reached', async () => {
    const { root } = scratch410()
    const late = scratch410()
    try {
      const check = (clone: string) => {
        const file = path.join(clone, 'chrome-stays.txt')
        const r = spawnSync(process.execPath, [rel('.github', 'handoff-proof', 'chrome-stays.mjs'), clone, file], { encoding: 'utf8', timeout: 300000, env: { ...process.env, HANDOFF_TEST: '' } })
        return { code: r.status, said: (r.stdout ?? '').trim().split('\n'), lines: fs.readFileSync(file, 'utf8').trim().split('\n') }
      }
      const good = check(root)
      expect(good.code).toBe(0)
      expect(good.said).toHaveLength(1)
      expect(good.said[0]).toMatch(/^the Chrome that does not close: PASS on linux\. MEASURED: in the control the library ended its Chrome by its forced path after 3\d\.\d s and the stand-in wrote down "group -\d+ SIGKILL"; through the seam the tool ended a Chrome that did not close after 2\d\.\d s \(\d+ processes\) and a Chrome that was open when the program ended by an error; both times the stand-in wrote nothing down, and no process, no profile and no record of that Chrome was left$/)
      expect(good.lines.at(-1)).toBe(good.said[0])
      expect(good.lines.filter((l) => l.startsWith('PROBLEM'))).toEqual([])
      expect(good.lines.filter((l) => l.startsWith('ok     ')).length).toBe(20)
      expect(await leftOf(path.join(root, 'out', 'work', 'handoff'))).toEqual(NOTHING)
      // The tool of the second clone waits 45 s for a close, longer than the library's 30 s, so the library comes
      // first there and ends that Chrome by its forced path: the check must say so, by the stand-in and by the log
      const f = path.join(late.root, 'tools', 'lib', 'handoff-processes.mjs')
      const text = fs.readFileSync(f, 'utf8')
      expect(text.split('export const CHROME_CLOSE_MS = 20000\n')).toHaveLength(2)
      fs.writeFileSync(f, text.replace('export const CHROME_CLOSE_MS = 20000\n', 'export const CHROME_CLOSE_MS = 45000\n'))
      const bad = check(late.root)
      expect(bad.code).toBe(0)
      expect(bad.said).toHaveLength(1)
      expect(bad.said[0].startsWith('PROBLEM: the Chrome that does not close: ')).toBe(true)
      expect(bad.said[0]).toMatch(/through the seam: the library's forced path was reached \(the stand-in wrote down: group -\d+ SIGKILL\)/)
      expect(bad.said[0]).toContain("through the seam: the library's own log says <will force kill>")
      expect(bad.said[0]).toContain('did not close within 20 s and that the tool ended it itself (it said of a Chrome: nothing)')
      // the control heard in that clone too, and the end by an error is as it is with the tool as it is
      expect(bad.lines.some((l) => l.startsWith("ok       the control: the stand-in wrote the library's forced path down, once"))).toBe(true)
      expect(bad.lines).toContain("ok       through the seam, the end by an error: the library's forced path was never reached (the stand-in wrote nothing down)")
    } finally {
      sweep410(root)
      sweep410(late.root)
    }
  }, 400000)
})

// ----- order 430 d: the sentences the handoff says after FAIL, found by a walk of its sources ------------------------
// The parts of a sentence, in their order, are all in it: `parts` are the words between what varies.
const inOrder430 = (parts: string[], sentence: string) => {
  let at = 0
  for (const part of parts.map((x) => x.trim()).filter(Boolean)) {
    const i = sentence.indexOf(part, at)
    if (i < 0) return false
    at = i + part.length
  }
  return true
}
// The functions and the constants of the handoff that make a reason which a line says after FAIL: a sentence that
// is returned, pushed or named inside one of them is a sentence of a FAIL.
const REASONS_430 = new Set(['stampProblems', 'renderRefusals', 'renderApprovalProblems', 'uploadApprovalProblems', 'placeProblem', 'filmOfApproved', 'desktopRoom', 'leftLinesSay', 'placeStopSays', 'filmStaysSays', 'filmStaysNext', 'FILM_STAYS_LATER', 'jobLeftSays', 'ghMissing', 'stopVerdict', 'notReadyReasons', 'fullRender', 'buildChanged', 'NOT_STARTED', 'hashCause', 'heldSentence', 'notSignedIn', 'notPrivate', 'NOT_RELEASED', 'PACK_STOP', 'NO_IDENTITY', 'BUILD_CHANGED', 'NO_REPO', 'approveArgs', 'ground', 'openHeld', 'keepPassedBefore', 'jobStep', 'check'])
/**
 * Every place of the handoff's own sources (tools/handoff.mjs and tools/lib/handoff*.mjs, without the stamp, the
 * stand-in of the tests and the list itself) at which words of four or more are said after FAIL. The kinds of
 * place: what is handed to `fail(` (its sentence) and to `refuse(`; what is handed to `end('FAIL', `; a `why`
 * beside a `pass` that is not plainly true or beside `ok: false`; a `problem` or a `refuse` of a result; what is
 * put into a `why` or a `bad`; a `why` named in tools/handoff.mjs; and what one of REASONS_430 returns, pushes or
 * names. Words inside words (a part of a sentence) count with the sentence around them. A sentence that is said
 * at a place of another kind is not found by this walk.
 */
const failSites430 = () => {
  const files = ['tools/handoff.mjs', ...fs.readdirSync(rel('tools', 'lib')).filter((f) => /^handoff.*\.mjs$/.test(f) && !/^handoff-(stamp|stand-in|fails)\.mjs$/.test(f)).sort().map((f) => `tools/lib/${f}`)]
  const sites: { at: string; top: string; site: string; chunks: string[] }[] = []
  for (const file of files) {
    const text = fs.readFileSync(rel(file), 'utf8')
    const src = (n: any): string => text.slice(n.start, n.end)
    const lineOf = (pos: number) => text.slice(0, pos).split('\n').length
    const chunksOf = (n: any): string[] | null => (n.type === 'Literal' && typeof n.value === 'string' ? [n.value] : n.type === 'TemplateLiteral' ? n.quasis.map((q: any) => q.value.cooked) : null)
    const nameOf = (p: any): string => (p.type === 'FunctionDeclaration' && p.id ? p.id.name : p.type === 'VariableDeclarator' && p.id.type === 'Identifier' ? p.id.name : '')
    const walk = (n: any, parents: any[]) => {
      if (!n || typeof n.type !== 'string') return
      const c = chunksOf(n)
      if (c) {
        const top = parents.map(nameOf).find(Boolean) ?? ''
        const words = c.join(' ').split(/\s+/).filter((w) => /[a-z]{2}/i.test(w)).length
        let site = ''
        for (let i = parents.length - 1, child = n; words >= 4 && i >= 0 && !site; child = parents[i], i--) {
          const p = parents[i]
          if (p.type === 'CallExpression' && p.arguments.includes(child)) {
            const callee = src(p.callee)
            const at = p.arguments.indexOf(child)
            if (callee === 'fail' && (top === 'doctor' ? at === 3 : at === 0)) site = 'fail'
            else if (callee === 'refuse' && at === 0) site = 'refuse'
            else if (callee === 'end' && at === 1 && src(p.arguments[0]) === "'FAIL'") site = 'end'
            else if (REASONS_430.has(top) && /\.push$/.test(callee)) site = 'reason'
            else break
          } else if (p.type === 'Property' && p.value === child) {
            const obj = parents[i - 1]
            const key = src(p.key)
            const prop = (k: string) => obj?.properties?.find((x: any) => x.type === 'Property' && src(x.key) === k)
            if (key === 'why' && ((prop('pass') && src(prop('pass').value) !== 'true') || (prop('ok') && src(prop('ok').value) === 'false'))) site = 'why'
            else if (key === 'problem' || key === 'refuse') site = key
            else break
          } else if (p.type === 'VariableDeclarator' && p.init === child) {
            if (src(p.id) === 'why' && file === 'tools/handoff.mjs') site = 'why'
            else if (REASONS_430.has(top)) site = 'reason'
            else break
          } else if (p.type === 'AssignmentExpression' && p.right === child) {
            if (/(^|\.)(why|bad)$/.test(src(p.left))) site = 'why'
            else break
          } else if (p.type === 'ReturnStatement' || (p.type === 'ArrowFunctionExpression' && p.body === child)) {
            if (REASONS_430.has(top)) site = 'reason'
            else break
          } else if (['ConditionalExpression', 'LogicalExpression', 'TemplateLiteral', 'BinaryExpression', 'ParenthesizedExpression'].includes(p.type)) continue
          else break
        }
        if (site) return void sites.push({ at: `${file}:${lineOf(n.start)}`, top, site, chunks: c })
        if (n.type === 'TemplateLiteral') for (const e of n.expressions) walk(e, [...parents, n])
        return
      }
      for (const k of Object.keys(n)) {
        const v = n[k]
        if (Array.isArray(v)) for (const x of v) walk(x, [...parents, n])
        else if (v && typeof v.type === 'string') walk(v, [...parents, n])
      }
    }
    walk(parseAst(text), [])
  }
  return sites
}
// What the walk finds and no line of the file says after FAIL, each named with why. Each is asked for below: one
// that the walk does not find any more is a name that is over, and the test says so.
const NO_FAIL_430: [string, string][] = [
  ['could not be started (', 'a note on the watch of the card in the report of the short test'],
  [' places match, and one is wanted', 'the tool of the remote team for the numbers of the opening (tools/handoff-opening.mjs), which the file never names'],
  ['the build holds no maths probe', 'a row of the doctor that is noted only'],
  ['the maths probe of the build has no mathsReport', 'a row of the doctor that is noted only'],
  ['the page gave no second WebGL2 context for the maths probe', 'a row of the doctor that is noted only'],
  ['the card would not run the maths probe', 'a row of the doctor that is noted only'],
  ['the maths probe could not be asked: ', 'a row of the doctor that is noted only'],
  ['the draft release "', 'what the upload says after PASS'],
  ["the upload's test passed on ", "what the upload's own test says after PASS"],
  ['No full render was started. Stop here', 'what the short test says after PASS'],
  ['the two films, the loop and the screenshot pass every check (', 'what the check says after PASS'],
  ['the four files and the report are in ', 'what the delivery says after PASS'],
]

describe('order 423, b: a stop of the render that ends with the status line says before it the cause the plan knows and what mends it, and no sentence points to a place of the file that does not hold its row', () => {
  const WIN = process.platform === 'win32'
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const STATUS = 'Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status'
  const RENDER = 'node tools/handoff.mjs render'
  const AGAIN = `Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: ${RENDER}`
  const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
  const BECAUSE = 'Its line is not the next one: it would be refused, because the build or the opening pack is not the one of the short test any more'
  const INSTALL = 'the doctor does not pass on this machine now: ffmpeg is missing. Install it with this line, then run the doctor again: winget install --id Gyan.FFmpeg -e'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))

  it('423 b 1, the plan and the stop: in every case in which the stop of a render ends with the status line (the build of another commit, a doctor and a test that are old, a pack that changed, a pack that may not be used, no yes on record, a tool that is missing) it says the cause and what mends it in the words of the status, and its last sentence is the status line; where the plan knows the line that mends (the setup line, the doctor line, the test line) every kind of stop names it before that last sentence as the line the status will name, and tells no one to run it (order 430 d); a stop on record that is said later says the cause of now', () => {
    const base = { packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null }
    const OTHER = { ...HERE410, 'manifest.json': SHA('e') }
    const OLD = 'd'.repeat(16)
    const NOT_USED = 'the opening pack in render/opening-pack is not the pack the stamp names'
    const cases = [
      { o: { ...base, engineBuilt: 'f'.repeat(16), ended: passed }, next: 'node tools/handoff.mjs setup', cause: `${BECAUSE}. The build in this clone was made for engine ffffffffffffffff, and the source is engine ${E410}` },
      { o: { ...base, ended: { ...passed, doctor: { ...passed.doctor, engineHash: OLD }, test: { ...passed.test, engineHash: OLD } } }, next: 'node tools/handoff.mjs doctor', cause: `${BECAUSE}. "doctor" last passed for another build (engine ${OLD}), and this clone is engine ${E410}` },
      { o: { ...base, ended: { ...passed, test: at410('PASS', 3, { pack: OTHER }) } }, next: 'node tools/handoff.mjs test', cause: `${BECAUSE}. "test" last ended with the opening pack ${Pack.packShort(OTHER)}, and the stamp of this clone names ${Pack.packShort(HERE410)}. The opening of the film comes from another pack now, so the short test is run again with it. Nothing drawn is lost` },
      { o: { ...base, ended: passed, packWhy: NOT_USED }, next: '', cause: `Its line would be refused now and would draw nothing: ${NOT_USED}. ${L.PACK_STOP}` },
      { o: { ...base, ended: passed, noYes: true }, next: '', cause: `Its line is not the next one now: ${L.NO_YES}` },
      { o: { ...base, ended: passed, renderWhy: INSTALL }, next: '', cause: `Its line would be refused now and would draw nothing: ${INSTALL}. ${TABLE}` },
    ]
    for (const { o, next, cause } of cases) {
      // the status, asked as it is asked after the stop: its sentence beside WHERE THE WORK STANDS
      const plan = L.statusPlan({ ...o, ended: L.withStopRow(o.ended, 'render', E410, HERE410), job: L.RENDER_STOPPED })
      expect(plan.next, cause).toBe(next)
      expect(plan.why).toBe(`${AND423}${cause[0].toLowerCase()}${cause.slice(1)}`)
      // the stop says those words before its last sentence, and its last sentence is the status line, word for word.
      // Order 430 d: where the plan names a line, the stop names that same line between the two, as the line the
      // status will name as the next one
      const mends = next ? `The line that mends this is "${next}", and the status will name it as the next line. ` : ''
      expect(mends).toBe(mends430(next))
      expect(L.renderStopNext(o)).toBe(`${cause}. ${mends}${STATUS}`)
      const v = A.stopVerdict({ cmd: 'render', stops: 1, how: 'gone', line: RENDER, next: L.renderStopNext(o) })
      expect(v).toEqual({ again: true, why: `${GONE}. Nothing finished is lost. ${cause}. ${mends}${STATUS}` })
      expect(v.why.endsWith(L.STATUS_SAYS)).toBe(true)
      // each kind of stop that ends with the status line: a process that is gone, work that gave no sign of life
      // and was ended, work that stood still and was ended
      const kinds = [
        { how: 'gone' as const },
        { how: 'silent' as const, minutes: 12 },
        { how: 'still' as const, seconds: 600, last: 'frame 12 of 4140' },
      ]
      for (const kind of kinds) {
        const stop = A.stopVerdict({ cmd: 'render', stops: 1, line: RENDER, next: L.renderStopNext(o), ...kind })
        expect(stop.again, kind.how).toBe(true)
        expect(stop.why.startsWith('"render" was stopped before it ended: '), kind.how).toBe(true)
        expect(stop.why.endsWith(`. Nothing finished is lost. ${cause}. ${mends}${STATUS}`), `${kind.how}: ${stop.why}`).toBe(true)
        // the one rule of the file holds: the last sentence names the status line, and the stop names the line that
        // mends without a word that says to run it
        if (next) {
          const at = stop.why.indexOf(`"${next}"`)
          expect(at, `${kind.how}: ${stop.why}`).toBeGreaterThan(0)
          expect(stop.why.slice(at - 'The line that mends this is '.length, at)).toBe('The line that mends this is ')
          expect(stop.why.split(next).length - 1, 'the line is named once in the stop').toBe(1)
        } else expect(stop.why).not.toContain('The line that mends this is')
      }
    }
    expect(cases.map((c) => c.next).filter(Boolean)).toEqual(['node tools/handoff.mjs setup', 'node tools/handoff.mjs doctor', 'node tools/handoff.mjs test'])
    expect(STATUS).toBe(L.STATUS_SAYS)
    // a stop on record with a cause, said later: it says what is known then, and no cause that is over
    const was = `${GONE}. Nothing finished is lost. ${cases[5].cause}. ${STATUS}`
    expect(A.stopSaidNow(was, { line: RENDER, next: L.renderStopNext(cases[5].o) })).toBe(was)
    expect(A.stopSaidNow(was, { line: RENDER, next: L.renderStopNext(cases[4].o) })).toBe(`${GONE}. Nothing finished is lost. ${cases[4].cause}. ${STATUS}`)
    // (order 430 d) and where the cause of now has a line that mends, the stop that is said later names it too
    expect(A.stopSaidNow(was, { line: RENDER, next: L.renderStopNext(cases[1].o) })).toBe(`${GONE}. Nothing finished is lost. ${cases[1].cause}. ${mends430('node tools/handoff.mjs doctor')}${STATUS}`)
    expect(A.stopSaidNow(was, { line: RENDER, next: '' })).toBe(`${GONE}. Nothing finished is lost. ${AGAIN}`)
    // a stop that names no line is given back as it is, and so is the stop of another word
    const last = A.stopVerdict({ cmd: 'render', stops: 2, how: 'gone', line: RENDER, made: false, next: L.renderStopNext(cases[5].o) }).why
    expect(last.endsWith('Do not run the line again: stop and give Brandon the report')).toBe(true)
    expect(A.stopSaidNow(last, { line: RENDER, next: L.renderStopNext(cases[4].o) })).toBe(last)
    const check = A.stopVerdict({ cmd: 'check', stops: 1, how: 'gone', line: 'node tools/handoff.mjs check' }).why
    expect(A.stopSaidNow(check, { line: 'node tools/handoff.mjs check', next: '' })).toBe(check)
  })

  it.skipIf(WIN)('430 d 1, command line: a render is found gone and the doctor and the short test on record passed for another build: the stop says so, names the doctor line before its last sentence as the line the status will name, and ends with the status line; the status after it names that same line beside NEXT LINE', () => {
    const OLD = 'd'.repeat(16)
    const { root, H } = scratch410({ ended: { ...passed, doctor: { ...passed.doctor, engineHash: OLD }, test: { ...passed.test, engineHash: OLD } } })
    try {
      begun(H)
      killed410(H)
      const said = line410(root, 'render')
      expect(said.code).toBe(1)
      const DOCTOR = 'node tools/handoff.mjs doctor'
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${BECAUSE}. "doctor" last passed for another build (engine ${OLD}), and this clone is engine ${E410}. The line that mends this is "${DOCTOR}", and the status will name it as the next line. ${STATUS}`)
      // the status after it names the same line beside NEXT LINE, and says the same cause
      const after = line410(root, 'status')
      expect(after.code).toBe(0)
      expect(after.out).toContain(`NEXT LINE: ${DOCTOR}`)
      expect(after.last.endsWith(`. Next line: ${DOCTOR}`)).toBe(true)
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${stopCause423(after.last)}. ${stopMends430(after.last)}${STATUS}`)
      // the record and the report say what the line said
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ state: 'stopped', stops: 1, final: false, why: said.last.slice('FAIL: '.length) })
      expect(lastLineOf(path.join(H, 'report-render.txt'))).toBe(said.last)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(WIN)('423 b 2, command line: a render is found gone and the pack on disk is not the one the stamp names: the stop says that the pack may not be used, in the words of the status, with what is to do, and ends with the status line; the status after it says the same and names no line', () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      const f = path.join(root, 'render', 'opening-pack', 'manifest.json')
      fs.writeFileSync(f, JSON.stringify({ ...readJson(f), background: '#fbfbfa' }))
      killed410(H)
      const said = line410(root, 'render')
      expect(said.code).toBe(1)
      expect(said.last.startsWith(`FAIL: ${GONE}. Nothing finished is lost. Its line would be refused now and would draw nothing: the opening pack in render/opening-pack `)).toBe(true)
      expect(said.last.endsWith(`. ${L.PACK_STOP}. ${STATUS}`)).toBe(true)
      const after = line410(root, 'status')
      expect(after.code).toBe(0)
      expect(after.out).toContain('NEXT LINE: none')
      expect(said.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. ${stopCause423(after.last)}. ${stopMends430(after.last)}${STATUS}`)
      // the record, the report and the row say what the line said
      expect(readJson(path.join(H, 'job.json'))).toMatchObject({ state: 'stopped', stops: 1, final: false, why: said.last.slice('FAIL: '.length) })
      expect(lastLineOf(path.join(H, 'report-render.txt'))).toBe(said.last)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it('423 b 3, the file: every place of the file that a sentence of the status or of a stop names holds a row for that FAIL: the table of the render line in 2.2 for every refusal the guard of the render says, the table of 1.4 for a tool that is missing; and the row of the stop table says that the stop says why before its last sentence; and (order 430 d) every sentence the tool can say after FAIL is in the tool\'s list by a walk of its sources, and every sentence of that list has its row: Git that is missing, a stamp that names no reference frame, and no row says stop where the tool names something to do', () => {
    const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
    const section = (from: string, to: string) => guide.slice(guide.indexOf(from), guide.indexOf(to))
    const rows = (text: string) =>
      text
        .split('\n')
        .filter((l) => l.startsWith('| ') && l.endsWith(' |') && !l.startsWith('| ---'))
        .map((l) => l.slice(2, -2).split(' | '))
        .map(([first, ...rest]) => ({ first, does: rest.join(' | ') }))
    const two = section('### 2.2 ', '### 2.3 ')
    expect(two.indexOf('Then the render:')).toBeGreaterThan(0)
    // the table of the render line in 2.2 is the one behind the render line
    const renderTable = rows(two.slice(two.indexOf('Then the render:')))
    const doctorTable = rows(section('### 1.4 ', '### 1.5 '))
    expect(renderTable.at(-1)).toEqual({ first: 'anything else', does: 'stop and report' })
    // a row names a sentence when one of its quoted patterns fits it: the parts between the dots, in their order
    // (a name in pointed brackets, as in "<word>", stands for what varies too). The last row of a table, for
    // anything else, is no row for a sentence
    const LAST = /^(anything else|any other `FAIL:`.*)$/
    const rowOf = (table: { first: string, does: string }[], sentence: string) => table.find((r) => !LAST.test(r.first) && [...r.first.matchAll(/`([^`]+)`/g)].some((m) => inOrder430(m[1].replace(/<[a-z ]+>/g, '...').split('...'), sentence)))
    // ----- order 430 d, Two: the list is whole by the walk, and every sentence of it has its row -----
    const sites = failSites430()
    expect(sites.length, 'the walk found the places of the sources').toBeGreaterThanOrEqual(200)
    const said = (s: { chunks: string[] }) => s.chunks.join('…')
    const noFail = (s: { chunks: string[] }) => NO_FAIL_430.find(([words]) => said(s).includes(words))
    const notInTheList = sites.filter((s) => !noFail(s) && !FAILS.some((f) => inOrder430(s.chunks, f.says))).map((s) => `${s.at} (${s.top}): ${said(s).slice(0, 160)}`)
    const over = NO_FAIL_430.filter(([words]) => !sites.some((s) => said(s).includes(words))).map(([words]) => words)
    // the tables: each word has the table of its step, and what every line can say has a table of its own with
    // the table of the stop
    const TABLES: Record<string, { first: string, does: string }[]> = {
      any: rows(section('What every line can say. These', 'One stop the tool makes itself')).concat(rows(section('### Stop and recovery, one rule', 'Where your own command was cut off'))),
      setup: rows(section('### 1.3 ', '### 1.4 ')),
      doctor: doctorTable,
      test: rows(section('### 1.5 ', '### 1.6 ')),
      approve: rows(two.slice(0, two.indexOf('Then the render:'))),
      render: renderTable,
      check: rows(section('### 2.3 ', '### 2.4 ')),
      deliver: rows(section('### 2.4 ', '### 2.5 ')),
      upload: rows(section('### 2.5 ', '### 2.6 ')),
      clean: rows(section('### 2.6 ', '### 2.7 ')),
    }
    for (const [word, table] of Object.entries(TABLES)) expect(table.length, `the table of ${word}`).toBeGreaterThanOrEqual(3)
    expect([...new Set(FAILS.map((f) => f.line))].sort()).toEqual(Object.keys(TABLES).sort())
    // the words by which a sentence of the tool names something to do
    const REMEDY = /\b[Rr]un (this line|the same line|its line|step 1|the delivery again|the check again|the doctor again|setup again|the render line again|the upload line again|it again)|Run: node|Install it with|install Node again|[Mm]ake room|Follow it to its end|to follow it|Brandon moves or renames|Brandon closes|Brandon runs this one line|Brandon takes that file|copy his words|Close it, open|the same line is run again|the upload line is run again|Run the status line|Run step 1's test|Give Brandon these lines|Do the one thing the table/
    // a row that says stop and no more: stop, with sentences beside it that only say what not to do
    const STOPS = /^(stop|Stop)\b[^.]*(\. (Do not|Delete nothing|Change no|Nothing )[^.]*)*\.?$/
    const noRow: string[] = []
    const asked = FAILS.filter((f) => !f.part && !f.own)
    for (const f of asked) {
      // a sentence is looked for in the table of its step and then in the table of what every line can say (rule 5)
      const row = rowOf([...TABLES[f.line], ...(f.line === 'any' ? [] : TABLES.any)], f.says)
      // the doctor and the render line: the tables that the tool's own sentences name, so every sentence has a row
      // of its own there. Every other line: a sentence that names something to do has a row of its own, and a
      // sentence that names nothing to do has the last row of its table, which says stop
      const strict = f.line === 'doctor' || f.line === 'render'
      const remedy = REMEDY.test(f.says)
      const where = `[${f.line}] ${f.says.replace(/\n/g, ' ').slice(0, 200)}`
      if (!row && strict) noRow.push(`no row of its own: ${where}`)
      else if (!row && remedy) noRow.push(`no row, and the sentence names something to do: ${where}`)
      else if (!row && f.line !== 'any' && !TABLES[f.line].some((r) => LAST.test(r.first))) noRow.push(`no last row in its table: ${where}`)
      else if (row && remedy && STOPS.test(row.does)) noRow.push(`its row says stop ("${row.first.slice(0, 60)}"), and the sentence names something to do: ${where}`)
    }
    expect(asked.length).toBeGreaterThanOrEqual(200)
    expect({ notInTheList, over, noRow }).toEqual({ notInTheList: [], over: [], noRow: [] })
    // the reader's two cases by name: Git that is missing, in the table the row of 2.2 sends to, and a stamp that
    // names no reference frame, in the table of the render line
    const git = FAILS.find((f) => f.line === 'doctor' && f.says.startsWith('git '))
    expect(git?.says.startsWith('git is missing. Install it with this line, then run the doctor again: winget install --id Git.Git -e ')).toBe(true)
    expect(rowOf(doctorTable, git?.says ?? '')?.does).toBe('run the line of 1.1 for that program, which is the line the sentence names, and go on as 1.1 says after a winget line. Then run the doctor again')
    const noFrame = `${L.stampProblems({ ...readJson(rel('render', 'STAMP.json')), references: [] }).find((p: string) => p.includes('reference frame'))}. Nothing was drawn`
    expect(noFrame).toBe('the stamp names no reference frame. Nothing was drawn')
    expect(FAILS.some((f) => f.line === 'render' && f.says === noFrame)).toBe(true)
    expect(rowOf(renderTable, noFrame)?.does.startsWith('stop and tell Brandon, with those words.')).toBe(true)
    // rule 5 of the file leads to the table of what every line can say
    expect(guide.replace(/\s+/g, ' ')).toContain('look for its sentence in the table of the step you are in, and then in the table "What every line can say" of "Stop and recovery, one rule"')

    // what the guard of the render says, by the tool's own functions
    const stamp = { ...readJson(rel('render', 'STAMP.json')), releasedForFinalRender: true, stillToDraw: [] }
    const ok = { stamp, engineHash: stamp.engineHash, doctor: { pass: true }, test: { pass: true, engineHash: stamp.engineHash, machine: 'm' }, sound: [], machine: 'm', freeGb: 500, needGb: 100 }
    expect(L.renderRefusals(ok)).toEqual([])
    const doctor = L.renderRefusals({ ...ok, doctor: { pass: false, why: INSTALL.slice(INSTALL.indexOf('ffmpeg is missing')) } })[0]
    expect(doctor).toBe(INSTALL)
    // the reader's case first: the status and the stop say the line that installs the tool and name the table of
    // 2.2, and that table holds the row, which sends to the table of 1.4, which holds the row of the tool
    expect(L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null, ended: passed, renderWhy: doctor }).why).toBe(`the render line would be refused now and would draw nothing: ${doctor}. ${TABLE}`)
    expect(rowOf(renderTable, doctor), 'the table of the render line in 2.2 holds no row for a doctor that does not pass').toBeTruthy()
    expect(rowOf(renderTable, doctor)?.does).toBe('the table of 1.4 holds: do the one thing it names for what the sentence says. Where that is an install line, the sentence names it. When the doctor passes again, run the status line and then the line it names')
    expect(doctorTable.find((r) => r.first.startsWith('ffmpeg or ffprobe is missing or too old ('))?.does).toBe('run the ffmpeg line below, then the doctor again')
    expect(rowOf(doctorTable, INSTALL.slice(INSTALL.indexOf('ffmpeg is missing')))?.does).toBe('run the ffmpeg line below, then the doctor again')
    // every other refusal the guard says before anything is drawn has its row there too
    const says = [
      L.renderRefusals({ ...ok, test: null })[0],
      L.renderRefusals({ ...ok, test: { pass: false } })[0],
      L.renderRefusals({ ...ok, test: { ...ok.test, machine: 'another' } })[0],
      L.renderRefusals({ ...ok, test: { ...ok.test, small: true } })[0],
      L.renderRefusals({ ...ok, engineHash: 'f'.repeat(16), test: { ...ok.test, engineHash: 'f'.repeat(16) } })[0],
      L.renderRefusals({ ...ok, stamp: { ...stamp, releasedForFinalRender: false } })[0],
      L.renderRefusals({ ...ok, freeGb: 10, needGb: 100 })[0],
      A.buildChanged(["the card's driver is now 32.0.15.7000, and the test passed on 32.0.15.6000"]),
      A.NO_IDENTITY,
      `the opening pack in render/opening-pack is not the pack the stamp names. ${L.PACK_STOP}`,
    ]
    expect(says.map((s) => s.split(/[ .:(]/).slice(0, 3).join(' '))).toEqual(['the short test', 'the short test', 'the short test', 'the short test', 'the engine here', 'the film is', '10 GB of', 'the build changed', 'the build changed', 'the opening pack'])
    for (const sentence of says) expect(rowOf(renderTable, sentence), sentence).toBeTruthy()
    // the two that the table names in plain words (order 430 d: and by the words of the tool beside them)
    for (const first of ['a final mix is missing or is not the one the stamp names (', 'the page draws in software, or on another card (']) expect(renderTable.some((r) => r.first.startsWith(first)), first).toBe(true)
    // every part of the file that a sentence of the plan names by its number is a part of the file
    const plans = [
      L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null, ended: passed, renderWhy: doctor }),
      L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null, ended: passed, noYes: true }),
      L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, renderBegun: false, pack: HERE410, job: null, ended: passed }),
      L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, pack: HERE410, job: null, ended: { ...passed, doctor: { ...at410('FAIL', 2), why: 'ffmpeg is missing' } } }),
      L.statusPlan({ packages: true, engineHere: E410, engineBuilt: E410, pack: HERE410, job: null, ended: { ...passed, test: { ...at410('FAIL', 3, { pack: HERE410 }), why: 'a frame differs' } } }),
    ]
    const named = [...new Set(plans.flatMap((p) => [...p.why.matchAll(/\b([12]\.[1-7])\b/g)].map((m) => m[1])))].sort()
    expect(named).toEqual(['1.4', '1.5', '1.6', '2.1', '2.2'])
    for (const n of named) expect(guide.includes(`\n### ${n} `), n).toBe(true)
    // the table of the stop: its three last sentences are as they were, and the row of the status line says that
    // the stop says why before it and that the status says it again
    const stopTable = rows(section('### Stop and recovery, one rule', 'Where your own command was cut off'))
    expect(stopTable.slice(1).map((r) => r.first)).toEqual(['`Run the same line again` and the line of the word', `\`${STATUS}\``, '`Do not run the line again: stop and give Brandon the report`'])
    expect(stopTable[2].does.startsWith('run the status line. Only the stop of a render ends so, and it says why before that sentence, which the status says again beside `WHERE THE WORK STANDS:`. The status names the next line beside `NEXT LINE:`.')).toBe(true)
    // order 430 d, One: the row says that the stop names the line that mends, and that the status line is run all the same
    expect(stopTable[2].does).toContain('the stop has named it already before its last sentence, with the words `The line that mends this is ..., and the status will name it as the next line`: that tells you which line is coming, and not to run it from there. Run the status line all the same.')
    expect(inOrder430('The line that mends this is ..., and the status will name it as the next line'.split('...'), L.mendsSays('node tools/handoff.mjs setup'))).toBe(true)

    expect(guideCommands(guide).size).toBe(27)
  })
})

describe('order 423, c: a look that did not come about is said with its wait, whatever way it did not come about, and no refusal hides it', () => {
  const LINUX = process.platform === 'linux'
  const GONE = '"render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended)'
  const STATUS = 'Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status'
  const RENDER = 'node tools/handoff.mjs render'
  const ASKS = 'That line asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing'
  const AGAIN = `Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: ${RENDER}`
  const TABLE = 'Do the one thing the table of 2.2 names for that sentence. If it names none, stop and give Brandon the report'
  const NOT_KNOWN = 'So the render line is named by the records alone, and what could not be looked at is not known'
  const NOT_ALL = 'So what could not be looked at is not known, and what is named here need not be all that stands in the way'
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const begun = (H: string) => write410(path.join(H, 'render-state.json'), JSON.stringify({ sessions: [{ started: 'once' }] }))
  const throws = (root: string) => ({ NODE_OPTIONS: `--require ${write410(path.join(root, 'stand-in-throws.cjs'), ["const os = require('node:os')", 'const real = os.cpus', "os.cpus = function () { if (new Error().stack.includes('machineId')) throw new Error('the processors of this machine could not be read'); return real.call(os) }", "require('node:module').syncBuiltinESMExports()"].join('\n') + '\n')}` })

  it.skipIf(!LINUX)('423 c 1, command line: the guard of the render throws: the status and the stop of a render each say that the guard could not be asked, why, and how long the look waited, and name the render line by the records', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const WAIT = /: the guard of the render could not be asked \(the processors of this machine could not be read\); the look waited (\d+\.\d) s\. So /
      const said = line410(root, 'status', [], SMALL410, throws(root))
      expect(said.code).toBe(0)
      expect(said.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(said.last).toMatch(WAIT)
      expect(said.last).toContain(`This status could not look at everything the render line asks before it draws: the guard of the render could not be asked (the processors of this machine could not be read); the look waited ${WAIT.exec(said.last)?.[1]} s. ${NOT_KNOWN}. ${ASKS}`)
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410, throws(root))
      expect(stop.code).toBe(1)
      expect(stop.last).toMatch(WAIT)
      expect(stop.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. The tool could not look at everything the render line asks before it draws: the guard of the render could not be asked (the processors of this machine could not be read); the look waited ${WAIT.exec(stop.last)?.[1]} s. So what could not be looked at is not known, and the render line is named by the records alone. ${AGAIN}`)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('423 c 2, command line: the folder for the look cannot be made (the folder for temporary files is not there): the status and the stop of a render each say that Chrome was not opened, why, and how long the look waited, and name the render line by the records', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H)
      const temp = path.join(root, 'no-such-folder')
      const env = { TMPDIR: temp }
      const WAIT = /Chrome was not opened to ask which card draws: a folder for it could not be made in \S+no-such-folder \(ENOENT: no such file or directory, mkdtemp '[^']+snow-globe-look-XXXXXX'\); the look waited (\d+\.\d) s\. So /
      const said = line410(root, 'status', [], SMALL410, env)
      expect(said.code).toBe(0)
      expect(said.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(said.last).toMatch(WAIT)
      expect(said.last).toContain(` s. ${NOT_KNOWN}. ${ASKS}. Next line: ${RENDER}`)
      expect(said.last).toContain('This status could not look at everything the render line asks before it draws: Chrome was not opened to ask which card draws: a folder for it could not be made in ')
      expect(fs.existsSync(temp)).toBe(false)
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410, env)
      expect(stop.code).toBe(1)
      expect(stop.last).toMatch(WAIT)
      expect(stop.last.startsWith(`FAIL: ${GONE}. Nothing finished is lost. The tool could not look at everything the render line asks before it draws: Chrome was not opened to ask which card draws: a folder for it could not be made in `)).toBe(true)
      expect(stop.last.endsWith(` s. So what could not be looked at is not known, and the render line is named by the records alone. ${AGAIN}`)).toBe(true)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX)('423 c 3, command line: Chrome opens for the look and answers nothing, and the disk refuses the render line: the status and the stop of a render each say both, what refuses and what could not be looked at, why, and how long the look waited, and neither says that this is all', async () => {
    // the record of the test says that a chunk takes more room than the drive has, and chunks lie at their places
    // that the render does not take (no record of the build names them): the doctor counts them as on disk, the
    // guard of the render does not, so the doctor passes, Chrome is asked, and the guard refuses by the disk
    const { root, H } = scratch410({ ended: passed })
    try {
      begun(H)
      await passedTest410(root, H, { disk: { chunkMb: 5e7 } })
      // order 422, point 2: the chunks lie in a folder that the record of the tool's trees names, as the short test
      // leaves it; a folder there that the record does not name would end the render line before the look
      own422(H)
      for (const [what, frames] of [['film-b', 18], ['loop', 12], ['opening', 12]] as const) {
        for (const c of L.chunkLines(0, frames - 1, 6)) for (const ext of ['json', 'mp4']) write410(path.join(root, 'out', 'master', 'test', what, `${L.chunkFile(what, c)}.${ext}`), ext === 'json' ? '{}' : 'no film')
      }
      const temp = fs.realpathSync(fs.mkdtempSync(path.join(root, 'temp-')))
      const env = { ...standIn414(root, 'noAnswer'), TMPDIR: temp }
      const DISK = /the render line would be refused now and would draw nothing: (\d+ GB of disk is free where the clone is, and the render needs \d+ GB)\. /
      const NOT = /The tool could not look at everything the render line asks before it draws: (Chrome did not answer within 30 s on an empty page; the look waited 3\d\.\d s, then ended that Chrome \(\d+ process(?:es)? by (?:its|their) numbers?\) and took its folder away)\. So what could not be looked at is not known, and what is named here need not be all that stands in the way/
      const said = line410(root, 'status', [], SMALL410, env)
      expect(said.code).toBe(0)
      expect(said.out).toContain('NEXT LINE: none')
      expect(said.last).toMatch(DISK)
      expect(said.last).toMatch(NOT)
      const disk = DISK.exec(said.last)?.[1] ?? ''
      expect(said.last.endsWith(`render: the render line would be refused now and would draw nothing: ${disk}. ${TABLE}. The tool could not look at everything the render line asks before it draws: ${NOT.exec(said.last)?.[1]}. ${NOT_ALL}. Next line: none`), said.last).toBe(true)
      expect(fs.readdirSync(temp)).toEqual([])
      // the stop of a render says both too, in the words of the status, and ends with the status line
      killed410(H)
      const stop = line410(root, 'render', [], SMALL410, env)
      expect(stop.code).toBe(1)
      expect(stop.last).toMatch(NOT)
      expect(stop.last).toBe(`FAIL: ${GONE}. Nothing finished is lost. Its line would be refused now and would draw nothing: ${disk}. ${TABLE}. The tool could not look at everything the render line asks before it draws: ${NOT.exec(stop.last)?.[1]}. ${NOT_ALL}. ${STATUS}`)
      expect(fs.readdirSync(temp)).toEqual([])
    } finally {
      sweep410(root)
    }
  }, 480000)

  it('423 c 4, the one place: the wait is measured from the first step of the look to the moment it gave up, for every way in which the look does not come about, and what the look noted is said whatever the guard found after it and where the guard threw after it', async () => {
    // the plan: a refusal beside a look that did not come about says both, for a render that was stopped and for one that was not
    const base = { packages: true, engineHere: E410, engineBuilt: E410, renderBegun: true, pack: HERE410, job: null, ended: passed }
    const WHY = '8 GB of disk is free where the clone is, and the render needs 96 GB'
    const NOT = 'Chrome did not answer within 30 s on an empty page; the look waited 30.0 s, then closed that Chrome and took its folder away'
    const BESIDE = `The tool could not look at everything the render line asks before it draws: ${NOT}. ${NOT_ALL}`
    const plan = L.statusPlan({ ...base, renderWhy: WHY, notLooked: NOT })
    expect(plan).toMatchObject({ next: '', notLooked: NOT })
    expect(plan.why).toBe(`the render line would be refused now and would draw nothing: ${WHY}. ${TABLE}. ${BESIDE}`)
    const stopped = L.statusPlan({ ...base, ended: L.withStopRow(passed, 'render', E410, HERE410), job: L.RENDER_STOPPED, renderWhy: WHY, notLooked: NOT })
    expect(stopped.why).toBe(`"render" was stopped before it ended, and its line would be refused now and would draw nothing: ${WHY}. ${TABLE}. ${BESIDE}`)
    expect(L.renderStopNext({ ...base, renderWhy: WHY, notLooked: NOT })).toBe(`Its line would be refused now and would draw nothing: ${WHY}. ${TABLE}. ${BESIDE}. ${STATUS}`)
    // a render whose process died, with both
    expect(L.statusPlan({ ...base, ended: { ...passed, render: at410('FAIL', 4, { died: true, pack: HERE410 }) }, renderWhy: WHY, notLooked: NOT }).why).toBe(plan.why)
    // without a look that did not come about the sentences are as they were
    expect(L.statusPlan({ ...base, renderWhy: WHY }).why).toBe(`the render line would be refused now and would draw nothing: ${WHY}. ${TABLE}`)
    // the stop that names the render line: what could not be looked at and what a look left alone are both said
    const LEFT = 'After the look at Chrome on an empty page, 1 process that names the folder of this look was left alone, because the tool could not show it to be the Chrome it had started: 4242 (its start could not be read)'
    const THREW = 'the guard of the render could not be asked (the record could not be read); the look waited 1.2 s'
    const both = L.statusPlan({ ...base, notLooked: THREW, left: LEFT })
    expect(both).toMatchObject({ next: RENDER, notLooked: THREW, left: LEFT })
    expect(both.why).toContain(`. This status could not look at everything the render line asks before it draws: ${THREW}. ${NOT_KNOWN}. ${LEFT}. ${ASKS}`)
    expect(L.renderStopSays(both)).toBe(`The tool could not look at everything the render line asks before it draws: ${THREW}. So what could not be looked at is not known, and the render line is named by the records alone. ${LEFT}. ${AGAIN}`)
    expect(L.notLookedBeside(NOT)).toBe(BESIDE)

    // a clock that stands where the test puts it, in milliseconds
    let t = 1000
    const clock = () => t
    type Look = { began: number, gaveUp: number, notAsked: string, then: string, left: string }
    // the look came about and nothing refuses: nothing is said
    expect(await L.askRenderGuard(async () => ((t += 700), { why: '', left: '' }), clock)).toEqual({ why: '', notLooked: '', left: '' })
    // a refusal alone is said as it is, and what a look that came about left alone is said from the guard or from the look's note
    expect(await L.askRenderGuard(async () => ({ why: 'the disk is full', left: 'a process was left alone' }), clock)).toEqual({ why: 'the disk is full', notLooked: '', left: 'a process was left alone' })
    expect(await L.askRenderGuard(async (look: Look) => ((look.left = 'a process was left alone'), { why: '' }), clock)).toEqual({ why: '', notLooked: '', left: 'a process was left alone' })
    // the guard threw: from the first step to the moment it threw
    t = 5000
    expect(await L.askRenderGuard(async () => {
      t += 1234
      throw new Error('the record could not be read\nat a place')
    }, clock)).toEqual({ why: '', notLooked: 'the guard of the render could not be asked (the record could not be read); the look waited 1.2 s', left: '' })
    // the look noted that it gave up, and the guard went on for a while and found nothing: the wait ends where the look gave up
    const gaveUp = (what: string, then = '') => async (look: Look) => {
      t += 300
      Object.assign(look, { gaveUp: t, notAsked: what, then })
      t += 9000
      return { why: '', left: '' }
    }
    t = 0
    expect(await L.askRenderGuard(gaveUp('Chrome was not opened to ask which card draws: a folder for it could not be made in /tmp (EACCES)'), clock)).toEqual({ why: '', notLooked: 'Chrome was not opened to ask which card draws: a folder for it could not be made in /tmp (EACCES); the look waited 0.3 s', left: '' })
    t = 0
    expect((await L.askRenderGuard(gaveUp('Chrome did not answer within 30 s on an empty page', ', then closed that Chrome and took its folder away'), clock)).notLooked).toBe('Chrome did not answer within 30 s on an empty page; the look waited 0.3 s, then closed that Chrome and took its folder away')
    // a way that is added later and notes no moment: its wait is said all the same, to the moment the guard answered
    t = 0
    expect((await L.askRenderGuard(async (look: Look) => ((look.notAsked = 'a new way'), (t += 2500), { why: '' }), clock)).notLooked).toBe('a new way; the look waited 2.5 s')
    // the look did not come about and the guard refuses: both come back
    t = 0
    expect(await L.askRenderGuard(async (look: Look) => {
      await gaveUp('Chrome did not answer within 30 s on an empty page')(look)
      return { why: '8 GB of disk is free where the clone is, and the render needs 96 GB', left: '' }
    }, clock)).toEqual({ why: '8 GB of disk is free where the clone is, and the render needs 96 GB', notLooked: 'Chrome did not answer within 30 s on an empty page; the look waited 0.3 s', left: '' })
    // the look did not come about and the guard threw after it: both are said, the look first, with its own wait
    t = 0
    expect((await L.askRenderGuard(async (look: Look) => {
      await gaveUp('Chrome did not answer within 30 s on an empty page', ', then closed that Chrome and took its folder away')(look)
      throw new Error('the record could not be read')
    }, clock)).notLooked).toBe('Chrome did not answer within 30 s on an empty page; the look waited 0.3 s, then closed that Chrome and took its folder away; after that the guard of the render could not be asked (the record could not be read)')

    // the look and the guard: every way out of a look that did not come about goes through one function of the
    // look, which notes the moment and the reason, and no sentence of the wait is made at another place
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const look = work.slice(work.indexOf('export async function lookAtMachine('), work.indexOf('export function lookEnded('))
    expect(look.split('return notCome(').length - 1).toBe(2)
    expect(look).not.toContain('notAsked:')
    expect(look.split('note.notAsked = ').length - 1).toBe(1)
    expect(look.split('note.gaveUp ||= Date.now()').length - 1).toBe(1)
    for (const f of ['handoff-work.mjs', 'handoff-approve.mjs', 'handoff-machine.mjs', 'handoff-processes.mjs']) expect(fs.readFileSync(rel('tools', 'lib', f), 'utf8').includes('the look waited $'), f).toBe(false)
    expect(fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8').includes('the look waited $')).toBe(false)
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff.mjs'), 'utf8').split('the look waited ${').length - 1).toBe(1)
    const guard = work.slice(work.indexOf('export async function renderGuard('), work.indexOf('export async function fullRender('))
    expect(guard).not.toContain('notLooked:')
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Order 423, e. The row of the status line in the file says when the look with Chrome is made and when it is not,
// by the conditions the tool has: the records would name the render line (with a short test that passed on record
// and no yes for it they do not), no work is alive, the stamp is whole and says that the film is released, and what
// the doctor asks without a picture passes. No line of the tool is changed by this point.
// ---------------------------------------------------------------------------------------------------------------------
describe('order 423, e: the row of the status line says when the look with Chrome is made and when it is not, by the conditions the tool has', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const row = guide.split('\n').find((l) => l.startsWith('| `status` | ')) ?? ''
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  const LINUX = process.platform === 'linux'
  const RENDER = 'node tools/handoff.mjs render'

  it('423 e 1, the file and the tool: the row names the four conditions of the look and the five cases with no Chrome, and each is a condition of the tool, in the order the tool asks them', () => {
    expect(row).toContain('It opens Chrome only where all of this holds: the records would name the render line, no work is alive, the stamp is whole, says that the film is released and lacks no reference frame, and what the doctor asks without a picture passes (the place and the machine, read from the system; node, npm, git, ffmpeg, ffprobe and Chrome; the stamp, the engine and the build; the room on the drive of the clone and on the drive of the Desktop). Then it opens Chrome for a moment on an empty page to ask which card draws, and closes it again: a Chrome window may open and close by itself, do not touch it.')
    expect(row).toContain("Where one of these does not hold it opens no Chrome: with no yes of Brandon's on record for the short test that passed here (the records do not name the render line then), beside work that is alive, with a stamp that does not say that the film is released, with a stamp that says so and still lacks reference frames (the status then says `the film is not released for its final render yet; step 1 only (the stamp still lacks the references of ...)`), and where a tool is missing or another of those rows of the doctor does not pass.")
    expect(row).not.toContain('Where the records would name the render line and no work is alive, it asks first what that line asks before it draws')
    // one: the guard is asked only where the plan by the records names the render line and no work is alive
    const tool = fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')
    const plan = tool.slice(tool.indexOf('async function planNow('), tool.indexOf('async function status()'))
    expect(plan).toContain("const live = now?.state === 'starting' || (now?.state === 'running' && now.alive)")
    expect(plan).toContain("if (plan.next === SAME_LINE('render') && !live) {")
    expect(plan.indexOf("if (plan.next === SAME_LINE('render') && !live) {")).toBeLessThan(plan.indexOf('renderWouldRefuse('))
    expect(plan.split('renderWouldRefuse(').length - 1).toBe(1)
    // with a short test that passed on record and no yes for it, the records do not name the render line
    const base = { packages: true, engineHere: E410, engineBuilt: E410, ended: passed, pack: HERE410 }
    expect(L.statusPlan({ ...base, yes: true }).next).toBe(RENDER)
    expect(L.statusPlan({ ...base, yes: false, noYes: true }).next).toBe('')
    expect(L.statusPlan({ ...base, yes: false, noYes: true, renderBegun: true }).next).toBe('')
    // beside work that is alive the render line is named, and the guard is not asked for it (the condition above)
    expect(L.statusPlan({ ...base, yes: true, job: { cmd: 'render', state: 'running', alive: true } })).toMatchObject({ next: RENDER, why: '"render" is at work in the background now. The line follows it and starts nothing new' })
    // two: the guard asks the stamp and its release before it looks at the machine
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const guard = work.slice(work.indexOf('export async function renderGuard('), work.indexOf('export async function renderWouldRefuse('))
    expect(guard.indexOf('if (gate.length) return fail(gate[0], { refused: true })')).toBeGreaterThan(0)
    expect(guard.indexOf('if (gate.length) return fail(gate[0], { refused: true })')).toBeLessThan(guard.indexOf('const doc = await see(mode)'))
    const stamp = readJson(rel('render', 'STAMP.json'))
    const gate = (s: unknown) => L.renderRefusals({ stamp: s, engineHash: E410, doctor: { pass: true }, test: { pass: true, engineHash: E410 }, sound: [], freeGb: 500, needGb: 100 })
    expect(gate({ ...stamp, engineHash: E410, releasedForFinalRender: false })).toEqual([L.NOT_RELEASED])
    expect(gate({ ...stamp, engineHash: E410, releasedForFinalRender: true, stillToDraw: [] })).toEqual([])
    expect(gate({ ...stamp, engineHash: '', releasedForFinalRender: true })[0]).toContain('the stamp holds no engine hash')
    // three: the look asks the doctor's rows without a picture first, and opens Chrome only where they pass
    const look = work.slice(work.indexOf('export async function lookBeforeRender('), work.indexOf('const RENDER_REFUSED = '))
    expect(look).toContain('const doc = await doctor(ctx, { page: false })')
    expect(look.indexOf('if (!doc.pass) return { ...doc, look: true }')).toBeGreaterThan(0)
    expect(look.indexOf('if (!doc.pass) return { ...doc, look: true }')).toBeLessThan(look.indexOf('return lookAtMachine(ctx, mode, doc.machine)'))
    // the rows the doctor has by then are the ones the row of the file names
    const doctor = work.slice(work.indexOf('export async function doctor(ctx, { draw = true, page = true } = {}) {'), work.indexOf("if (!page) return done('')"))
    for (const asked of ["fail('the place', ", "fail('the machine', ", "need('node', ", "row('npm', ", "need('git', ", "need('ffmpeg', ", "need('ffprobe', ", "need('chrome', ", "fail('the stamp', ", "fail('engine hash', ", "fail('the build', ", "fail('free disk', ", 'fail("free on the Desktop\'s drive", ']) expect(doctor, asked).toContain(asked)
    expect(doctor).not.toContain('readPage(')
    expect(guideCommands(guide).size).toBe(27)
  })

  it('430 f 1, the file and the tool: the row of the status line names a stamp that says that the film is released and still lacks reference frames as a case with no Chrome, in the words the tool says then; and it says that the folder of the look stays where the tool cannot take it away, in the words the tool says then', () => {
    // one: a released stamp that still lacks references is refused at the gate, before the machine is looked at
    const stamp = readJson(rel('render', 'STAMP.json'))
    const gate = (s: unknown) => L.renderRefusals({ stamp: s, engineHash: E410, doctor: { pass: true }, test: { pass: true, engineHash: E410 }, sound: [], freeGb: 500, needGb: 100 })
    const lacks = gate({ ...stamp, engineHash: E410, releasedForFinalRender: true, stillToDraw: ['film-b:0'] })
    expect(lacks).toEqual(['the film is not released for its final render yet; step 1 only (the stamp still lacks the references of film-b:0)'])
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const guard = work.slice(work.indexOf('export async function renderGuard('), work.indexOf('export async function renderWouldRefuse('))
    expect(guard.indexOf('const gate = L.renderRefusals(')).toBeGreaterThan(0)
    expect(guard.indexOf('if (gate.length) return fail(gate[0], { refused: true })')).toBeLessThan(guard.indexOf('const doc = await see(mode)'))
    // the row names it among what the look needs and among the cases with no Chrome, with the tool's words
    expect(row).toContain('the stamp is whole, says that the film is released and lacks no reference frame, and what the doctor asks without a picture passes')
    const said = /with a stamp that says so and still lacks reference frames \(the status then says `([^`]+)`\)/.exec(row)?.[1] ?? ''
    expect(said).toBe('the film is not released for its final render yet; step 1 only (the stamp still lacks the references of ...)')
    expect(lacks[0].startsWith(said.slice(0, -4))).toBe(true)
    expect(row.indexOf('with a stamp that does not say that the film is released, with a stamp that says so and still lacks reference frames')).toBeGreaterThan(row.indexOf('Where one of these does not hold it opens no Chrome:'))
    // two: the folder of the look. Where the ending could not take it away, the look says so with its path, and
    // the status says it in its sentence, whether the look came about or not
    const FOLDER = path.join(os.tmpdir(), 'snow-globe-look-430f')
    const KEPT = `the folder of this look could not be taken away (${FOLDER})`
    const closed = { ended: 0, left: [], unshown: [], asked: true }
    expect(Work.lookEnded({ ...closed, folder: true }, FOLDER, true)).toEqual({ then: ', then closed that Chrome and took its folder away', after: '' })
    const stays = Work.lookEnded({ ...closed, folder: false }, FOLDER, true)
    expect(stays).toEqual({ then: `, then closed that Chrome; ${KEPT}`, after: `After the look at Chrome on an empty page, ${KEPT}` })
    const base = { packages: true, engineHere: E410, engineBuilt: E410, ended: passed, pack: HERE410, yes: true }
    const plan = L.statusPlan({ ...base, left: stays.after })
    expect(plan.next).toBe(RENDER)
    expect(plan.why).toContain(`${stays.after}. `)
    const not = L.statusPlan({ ...base, notLooked: `Chrome did not answer within 30 s on an empty page; the look waited 30.0 s${stays.then}` })
    expect(not.why).toContain(`; ${KEPT}`)
    // the row says that the folder stays, with those words, and what the agent does then
    expect(row).toContain('The folder it makes for that Chrome among the temporary files is taken away before the line ends. Where the tool cannot take it away, the folder stays where it is, and the status says so in its sentence beside `WHERE THE WORK STANDS:` with the words `the folder of this look could not be taken away` and the path of the folder: leave it there, and give Brandon that sentence.')
    expect(KEPT.startsWith(/with the words `([^`]+)` and the path of the folder/.exec(row)?.[1] ?? 'no words')).toBe(true)
    expect(guideCommands(guide).size).toBe(27)
  })

  it.skipIf(!LINUX)('423 e 2, command line, the status with a yes on record: it opens one Chrome and closes it where all holds; it opens none where ffmpeg does not run, none where the stamp does not say that the film is released, and none beside work that is alive', async () => {
    const { root, H } = scratch410({ ended: passed })
    const { spawn } = await import('node:child_process')
    let waits: { pid?: number, kill: (signal?: NodeJS.Signals) => boolean } | null = null
    try {
      await passedTest410(root, H)
      const { seen, env: hook } = seenChrome(root)
      const opened = () => (fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8') : '')
      // all holds: one Chrome, opened and closed, and the render line named
      const all = line410(root, 'status', [], SMALL410, hook)
      expect(all.code, all.out).toBe(0)
      expect(all.out).toContain(`NEXT LINE: ${RENDER}`)
      expect(opened()).toBe('opened\nclosed\n')
      fs.rmSync(seen)
      // ffmpeg does not run: the doctor's row does not pass, and no Chrome is opened
      const noTool = line410(root, 'status', [], SMALL410, { NODE_OPTIONS: `${hook.NODE_OPTIONS} ${standIn414(root, 'noFfmpeg').NODE_OPTIONS}` })
      expect(noTool.code, noTool.out).toBe(0)
      expect(noTool.out).toContain('NEXT LINE: none')
      expect(noTool.last).toContain('the doctor does not pass on this machine now: ffmpeg is missing. Install it with this line, then run the doctor again: ')
      expect(opened()).toBe('')
      // beside work that is alive: the line of that work is named, and no Chrome is opened
      waits = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
      const pid = waits.pid ?? 0
      expect(pid).toBeGreaterThan(1)
      for (let n = 0; n < 50 && Machine.processStart(pid) === null; n++) await new Promise((r) => setTimeout(r, 100))
      write410(path.join(H, 'job.json'), JSON.stringify({ id: 'render-423', cmd: 'render', state: 'running', pid, processStart: Machine.processStart(pid), started: new Date().toISOString() }))
      const beside = line410(root, 'status', [], SMALL410, hook)
      expect(beside.code, beside.out).toBe(0)
      expect(beside.last).toContain(`"render" is at work in the background now. The line follows it and starts nothing new. Next line: ${RENDER}`)
      expect(opened()).toBe('')
      expect(lives423(pid)).toBe(true)
      waits.kill('SIGKILL')
      waits = null
      fs.rmSync(path.join(H, 'job.json'))
      // the stamp does not say that the film is released (the line without the switch of the tool's own small run,
      // which does not ask the release): the guard refuses before it looks at the machine, and no Chrome is opened
      const stampFile = path.join(root, 'render', 'STAMP.json')
      fs.writeFileSync(stampFile, JSON.stringify({ ...readJson(stampFile), releasedForFinalRender: false }, null, 2) + '\n')
      const held = line410(root, 'status', [], 'fast-watch,linux,tones,software', hook)
      expect(held.code, held.out).toBe(0)
      expect(held.out).toContain('NEXT LINE: none')
      expect(held.last).toContain(`the render line would be refused now and would draw nothing: ${L.NOT_RELEASED}. `)
      expect(opened()).toBe('')
    } finally {
      waits?.kill('SIGKILL')
      sweep410(root)
    }
  }, 240000)
})

// ---------------------------------------------------------------------------------------------------------------------
// Order 423, f. The doctor draws one frame of the film as its probe and reads it back: frame 0 of film B, with one
// sample. No picture and no film is saved by that. What it writes beside its report and its records is what the
// shader compiler said and the cache of the simulation. The file says so at every place that spoke of the doctor
// or of the approve line and of what they draw; the sentence that the status line draws no frame of the film
// stays. No line of the tool is changed by this point.
// ---------------------------------------------------------------------------------------------------------------------
describe('order 423, f: the file says that the doctor draws one frame of the film as its probe, that no picture and no film is saved, and what the doctor writes', () => {
  const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
  const lines = guide.split('\n')
  const flat = guide.replace(/\s+/g, ' ')
  const LINUX = process.platform === 'linux'
  const BUILT = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
  const passed = { setup: at410('PASS', 1), doctor: at410('PASS', 2), test: at410('PASS', 3, { pack: HERE410 }) }
  /** Every file under a folder, by its path from there. Links are not followed. */
  const under = (dir: string) => {
    const out: string[] = []
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name)
        if (e.isDirectory()) walk(f)
        else if (e.isFile()) out.push(path.relative(dir, f).split(path.sep).join('/'))
      }
    }
    if (fs.existsSync(dir)) walk(dir)
    return out.sort()
  }
  // MEASURED on the command line in the clone of a test: what the doctor line leaves under out that was not there
  // (the folder shaders-doctor comes only where a shader wrote a message, and is left out of the comparison)
  // (order 422, point 2: and the record of the tool's own trees, which every line but the status keeps)
  const WRITTEN_BY_DOCTOR: string[] = ['work/handoff/doctor.json', 'work/handoff/job-doctor.log', 'work/handoff/report-doctor.txt', 'work/handoff/shader-messages-doctor.txt', 'work/handoff/trees.json', 'work/simcache']
  // and what the approve line leaves there beside that, where it records no yes (on Linux nothing keeps the system
  // awake, which is new since the test, and the line gives that to Brandon first): its own records, and no more
  const WRITTEN_BY_APPROVE: string[] = ['work/handoff/approval-asked.json', 'work/handoff/job-approve.log', 'work/handoff/refused.json', 'work/handoff/report-approve-refused.txt']
  const PROBE = "On that page the doctor draws one frame of the film as its probe and reads it back: frame 0 of film B, with one sample. The row `one picture` of its report says so. It saves no picture and no film. What it writes beside its report, its record and its log: what the shader compiler said, in `out/work/handoff/shader-messages-doctor.txt` (and, where a shader wrote a message, the shaders in the folder `shaders-doctor` beside it), and the cache of the simulation that the page fills, in `out/work/simcache`. Like every line but `status`, it also keeps the list of the folders that the tool made, or took for its work where nothing lay: `out/work/handoff/trees.json`. By that list the doctor, the short test, the render and the clean know a folder as the tool's own before they empty, move or remove it. A folder at one of their places that the list does not name is not touched: the line ends with `FAIL:` and names its path."

  it('423 f 1, the file: no sentence says of the doctor or of the approve line that no frame is drawn or that one picture is all; 1.4, the row of approve and 2.2 say the probe, that nothing of it is saved and what is written; the sentence of the status line stays', () => {
    // what was said and is not so
    for (const gone of ['draws no frame of the films', 'draws one picture and closes by itself', 'It starts no render and draws no frame']) expect(flat, gone).not.toContain(gone)
    // every sentence of the file that says that no frame is drawn: the status line's own, and the word to Brandon
    // on the full render before his yes, and no other
    const noFrame = flat.split(/(?<=[.?])\s+/).filter((x) => /\bno frame\b/i.test(x))
    expect(noFrame.map((x) => x.replace(/^.*?(It draws no frame|No frame)/, '$1').split('" ')[0])).toEqual(['It draws no frame of the film and changes no record of the work: the one file it writes is its report, `out/work/handoff/report-status.txt`.', 'No frame of the full render is drawn before you have written yes to that.'])
    // 1.4 says the probe, that nothing of it is saved, and what the doctor writes
    expect(flat).toContain(`A Chrome window opens and closes by itself. Do not touch it. ${PROBE} Good: \`PASS: this machine can draw the film: ...\``)
    // the row of approve and 2.2 say the probe and point to 1.4 for what is written
    const approve = lines.filter((l) => l.startsWith('| `approve` | '))
    expect(approve).toHaveLength(1)
    expect(approve[0]).toContain("it runs the doctor of 1.4 again: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. No picture and no film is saved by that, and 1.4 names what the doctor writes. It starts no render.")
    expect(flat).toContain("The line starts no render. Before it records the yes it runs the doctor of 1.4 again, as the render line does: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. Do not touch it. No picture and no film is saved by that, and 1.4 names what the doctor writes.")
    // the sentence of the status line stays
    expect(lines.find((l) => l.startsWith('| `status` | '))).toContain('It draws no frame of the film and changes no record of the work')
    // the tool: the doctor's page is film B with one sample, its frame 0 is drawn and read back into memory, and
    // the two things it writes are the ones the file names
    const work = fs.readFileSync(rel('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const page = work.slice(work.indexOf('async function readPage(ctx, mode) {'), work.indexOf('export async function readRenderer('))
    expect(page).toContain("const track = { kind: 'film', name: 'film-b', format: formatById(mode.format.id), tier: 'samples-1', assets: 'full', fps: cfg.film.fps, step: 1 }")
    expect(page).toContain('const png = await run.frame(track, page, 0)')
    // (order 422, point 2: the file of messages is put at its place by the tool's own writer, as a new file)
    expect(L.SHADER_MESSAGES.doctor).toBe('shader-messages-doctor.txt')
    expect(page).toContain('shaderFile = path.join(ctx.H, L.SHADER_MESSAGES.doctor)')
    expect(page).toContain("S.writeShaders(shaders, path.join(ctx.H, 'shaders-doctor'))")
    expect(page.split('fs.writeFileSync(').length - 1).toBe(0)
    expect(page.split('Place.putFile(').length - 1).toBe(1)
    expect(page).not.toMatch(/\.png'|\.mp4'|toFile\(/)
    expect(fs.readFileSync(rel('tools', 'lib', 'server.mjs'), 'utf8')).toContain("simcache = rel('out', 'work', 'simcache')")
    expect(guideCommands(guide).size).toBe(27)
  })

  it.skipIf(!LINUX || !BUILT)('423 f 2, command line, the doctor line and then the approve line for the render: each opens one Chrome, draws frame 0 of film B with one sample and reads it back; no picture and no film is saved under out, and what is new there beside the reports and the records is what the file names', async () => {
    const { root, H } = scratch410({ ended: passed })
    try {
      fs.rmSync(path.join(root, 'dist'), { recursive: true })
      for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
      const film = write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film of this test')
      await passedTest410(root, H, { testFilm: { file: film, sha256: L.sha256File(film) } }, { yes: false })
      write410(path.join(H, 'report-test.txt'), 'the report of the short test that passed here\n')
      const { seen, env } = seenChrome(root)
      const out = path.join(root, 'out')
      const before = under(out)
      const pictures = (all: string[]) => all.filter((f) => /\.(png|jpe?g|webp|bmp|mp4|mov|webm|mkv)$/i.test(f))
      const kinds = (all: string[]) => [...new Set(all.filter((f) => !before.includes(f) && !f.startsWith('work/handoff/shaders-doctor/')).map((f) => (f.startsWith('work/simcache/') ? 'work/simcache' : f)))].sort()
      // the doctor line
      const doc = line410(root, 'doctor', [], SMALL410, env)
      expect(doc.code, doc.out).toBe(0)
      expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
      expect(doc.out).toMatch(/one picture\s+film B frame 0 at \d+ x \d+, 1 sample, drawn and read back in /)
      const afterDoctor = under(out)
      expect(pictures(afterDoctor)).toEqual(['work/handoff/test/the-test-film.mp4'])
      expect(kinds(afterDoctor)).toEqual(WRITTEN_BY_DOCTOR)
      // the approve line for the render: the same probe, before any yes
      fs.rmSync(seen)
      const yes = line410(root, 'approve', ['render', 'the full render may start'], SMALL410, env)
      expect(fs.readFileSync(seen, 'utf8')).toBe('opened\nclosed\n')
      expect(yes.out).toMatch(/one picture\s+film B frame 0 at \d+ x \d+, 1 sample, drawn and read back in /)
      const afterApprove = under(out)
      expect(pictures(afterApprove)).toEqual(['work/handoff/test/the-test-film.mp4'])
      expect(yes.code, yes.out).toBe(1)
      expect(yes.last).toContain('No yes is recorded')
      expect(kinds(afterApprove).filter((k) => !WRITTEN_BY_DOCTOR.includes(k))).toEqual(WRITTEN_BY_APPROVE)
    } finally {
      sweep410(root)
    }
  }, 240000)

  it.skipIf(!LINUX || !BUILT)("430 f 2, command line: the render line, refused after its doctor drew the probe, in the reader's five cases (a low disk, a pack that is not the stamp's, no yes, an old yes, no record of the test) and where the build changed since the test: the report of each refusal shows the probe drawn and read back, and the FAIL says that the full render did not start and saved no new render frames or films, and that the doctor may have drawn a probe; none says that nothing was drawn, and no frame and no film is saved", async () => {
    // the reader's words, as the order rules them
    const SAYS = 'The full render did not start and saved no new render frames or films. The doctor may have drawn a probe; see the report'
    const pictures = (all: string[]) => all.filter((f) => /\.(png|jpe?g|webp|bmp|mp4|mov|webm|mkv)$/i.test(f))
    const { machineId } = await import('../tools/lib/browser.mjs')
    type Made = { identity: Record<string, string>, film: string }
    /**
     * A clone of a test in which the doctor of the render line passes and draws its probe (the build, the public
     * files and the assets of this clone by links), with the record of a short test that passed, its report and
     * its film. `change` makes the case. The render line is run to its end, as an agent runs it.
     */
    const refused = async (name: string, yes: boolean, more: Record<string, unknown>, change: (root: string, H: string, made: Made) => void) => {
      const { root, H } = scratch410({ ended: passed })
      try {
        fs.rmSync(path.join(root, 'dist'), { recursive: true })
        for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
        const film = write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film of this test')
        write410(path.join(H, 'report-test.txt'), 'the report of the short test that passed here\n')
        const { identity } = await passedTest410(root, H, { testFilm: { file: film, sha256: L.sha256File(film) }, longRun: [], ...more }, { yes })
        change(root, H, { identity, film })
        const out = path.join(root, 'out')
        const before = pictures(under(out))
        let said = line410(root, 'render', [], SMALL410)
        for (let n = 0; n < 40 && said.code === 3; n++) said = line410(root, 'render', [], SMALL410)
        expect(said.code, `${name}: ${said.out}`).toBe(1)
        // the doctor of the line drew its probe and read it back before the line was refused
        const report = fs.readFileSync(path.join(H, 'report-render-refused.txt'), 'utf8')
        expect(report, name).toMatch(/one picture\s+film B frame 0 at \d+ x \d+, 1 sample, drawn and read back in /)
        // no frame and no film of the render is saved
        expect(pictures(under(out)), name).toEqual(before)
        expect(fs.existsSync(path.join(root, 'out', 'master', 'test', 'frames')), name).toBe(false)
        return said.last
      } finally {
        sweep410(root)
      }
    }
    const NOT = /nothing was drawn|drew nothing/i
    const none = () => {}

    // one, a low disk: the record of the test says that a chunk takes more room than the drive has. Chunks lie at
    // their places that the render does not take: the doctor counts them as on disk and passes, the guard does not
    const disk = await refused('a low disk', true, { disk: { chunkMb: 5e7 } }, (root, H) => {
      own422(H)
      for (const [what, frames] of [['film-b', 18], ['loop', 12], ['opening', 12]] as const) {
        for (const c of L.chunkLines(0, frames - 1, 6)) for (const ext of ['json', 'mp4']) write410(path.join(root, 'out', 'master', 'test', what, `${L.chunkFile(what, c)}.${ext}`), ext === 'json' ? '{}' : 'no film')
      }
    })
    // two, a pack on disk that is not the one the stamp names
    const pack = await refused('a pack that is not the stamp\'s', true, {}, (root) => {
      const manifest = path.join(root, 'render', 'opening-pack', 'manifest.json')
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8') + '\n')
    })
    // three, no yes of Brandon on record
    const noYes = await refused('no yes', false, {}, none)
    // four, an old yes: it names this machine and this build, and the short test was run again since
    const old = await refused('an old yes', false, {}, (_root, H, made) => {
      const test = readJson(path.join(H, 'test.json'))
      const report = path.join(H, 'report-test.txt')
      const earlier = new Date(Date.parse(test.time) - 3600000).toISOString()
      const file = { path: made.film, sha256: L.sha256File(made.film) }
      const yes = A.renderApproval({ words: 'yes the full render may start', time: new Date(Date.parse(test.time) - 1800000).toISOString(), machine: machineId(), identity: made.identity, test: { time: earlier, report: { path: report, sha256: L.sha256File(report) }, film: file, sheet: { path: 'none was made by this test', sha256: 'none' } }, projection: null, disk: { needBytes: 1, freeBytes: 2 }, longRun: [], look: [], small: true })
      fs.writeFileSync(path.join(H, A.APPROVAL_FILES.render), JSON.stringify(yes.record))
    })
    // five, no record of the short test on this machine
    const noTest = await refused('no record of the test', true, {}, (_root, H) => fs.rmSync(path.join(H, 'test.json')))
    // and a refusal that said nothing of what was drawn: the build changed since the test (another driver)
    const changed = await refused('the build changed', true, {}, (_root, H) => {
      const test = readJson(path.join(H, 'test.json'))
      fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify({ ...test, identity: { ...test.identity, driver: 'another driver' } }))
    })

    // all six at once: none says that nothing was drawn, and each says the reader's sentence
    const each = { 'a low disk': disk, "a pack that is not the stamp's": pack, 'no yes': noYes, 'an old yes': old, 'no record of the test': noTest, 'the build changed': changed }
    const wanted = Object.fromEntries(Object.keys(each).map((k) => [k, 'does not say that nothing was drawn, and says that the full render did not start']))
    expect(Object.fromEntries(Object.entries(each).map(([k, l]) => [k, !NOT.test(l) && l.includes(SAYS) ? wanted[k] : l]))).toEqual(wanted)
    // and each in its own words, with the sentence at its place
    expect(disk).toMatch(/^FAIL: the full render is refused: .*\d+ GB of disk is free where the clone is, and the render needs \d+ GB\. /)
    expect(disk.endsWith(`. ${SAYS}`), disk).toBe(true)
    expect(pack).toMatch(/^FAIL: the full render is refused: the opening pack in render\/opening-pack is not the pack the stamp names: manifest\.json has the sha256 [0-9a-f]{12} and the stamp names [0-9a-f]{12}\. /)
    expect(pack.endsWith(`and the stamp names ${HERE410['manifest.json'].slice(0, 12)}. ${SAYS}. ${L.PACK_STOP}.`), pack).toBe(true)
    expect(noYes).toBe(`FAIL: the full render is not approved on this machine. ${SAYS}. It starts only after Brandon wrote in the chat that the full render may start, and after his words were copied into this line: node tools/handoff.mjs approve render <his words>`)
    expect(old.startsWith('FAIL: the full render is not started: the short test was run again since his yes, or its report is not the one his yes names. '), old).toBe(true)
    expect(old).toContain(`. ${SAYS}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: node tools/handoff.mjs approve render <his words>`)
    expect(noTest).toBe(`FAIL: the full render is refused: the short test has not been run on this machine. Run step 1 first. ${SAYS}`)
    expect(changed).toMatch(/^FAIL: the build changed since the test: run step 1's test again, give Brandon its report, stop\. What changed: the card's driver is now .*, and the test passed on another driver\. /)
    expect(changed.endsWith(`and the test passed on another driver. ${SAYS}`), changed).toBe(true)
    // the one place of the tool that holds the sentence
    expect(A.NOT_STARTED).toBe(SAYS)
  }, 900000)
})

/**
 * Order 418 c: the stop of a render, on the tool's own road. The clone of these tests holds the build of this
 * engine, a short test on record that passed here on a kept calibration picture, and a yes of Brandon that fits
 * it, so that `node tools/handoff.mjs render` of the tool's own small run comes to its frames. At the place of the
 * film's tool lies a stand-in (tests/handoff-film-stand-in.mjs, copied onto tools/master.mjs of the clone alone):
 * it writes whole PNGs of the run's size, the record of each frame, the frame lines by the film tool's own
 * function, and finished chunks with their records, and it waits before a frame that the plan of the test names.
 * Everything else is the tool as it is: the line, the work in the background, its watch, its heartbeat, the stop.
 * No real render of minutes runs here; the real road is measured in the small renders of the proof.
 */
describe('order 418, the stop of a render counts what lies on disk: the render line and the same line again, on the command line, with a stand-in at the place of the film\'s tool that writes real PNGs, their records and the frame lines of the film\'s tool', () => {
  const LINUX = process.platform === 'linux'
  const BUILT = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === E410 && fs.existsSync(rel('dist', 'index.html'))
  // the seconds after which work that has not moved is ended by the tool itself, in these tests
  const STILL = 45
  const SWITCHES = `${SMALL410},still=${STILL}`
  const FORMAT = Work.modeOf({ T: L.testSwitches(SMALL410) }, readJson(rel('config', 'showcase.json'))).format
  type Job = { id: string; cmd: string; state: string; pid: number; processStart: string | null; stops?: number; doneBefore?: number | null; final?: boolean }
  type Clone = { root: string; H: string; plan: (hold: number[]) => void; pngOk: (file: string, format: unknown) => boolean }

  /** The clone, up to the render line. */
  const clone = async (): Promise<Clone> => {
    const { root, H } = scratch410({ ended: PASSED419 })
    fs.rmSync(path.join(root, 'dist'), { recursive: true })
    for (const n of ['dist', 'assets-full', 'public']) fs.symlinkSync(rel(n), path.join(root, n), 'junction')
    const { machineId, rendererName } = await import('../tools/lib/browser.mjs')
    const { pngOk } = await import('../tools/lib/frames.mjs')
    // the calibration picture of this build that is kept on this machine, as the film's tool records it
    const calibration = sha256('the calibration picture of the tests of order 418')
    write410(path.join(root, 'out', 'work', 'master', 'calibration.json'), JSON.stringify({ sha256: calibration, engineHash: engineHash(), renderer: rendererName(false), machine: machineId() }))
    // a short test that passed here on that picture, and a yes of Brandon that fits this machine, this build and that test
    const testFilm = write410(path.join(H, 'test', 'the-test-film.mp4'), 'the test film of this test')
    const report = write410(path.join(H, 'report-test.txt'), 'the report of the short test that passed here\n')
    await passedTest410(root, H, { testFilm: { file: testFilm, sha256: L.sha256File(testFilm) }, longRun: [] }, { yes: false })
    const test = readJson(path.join(H, 'test.json'))
    test.identity = { ...test.identity, calibration }
    fs.writeFileSync(path.join(H, 'test.json'), JSON.stringify(test))
    const covered = ['hours', 'disk', 'power', 'restart', 'cloud', 'driver', 'awake'].map((kind) => ({ kind, text: 'covered by this yes' }))
    const yes = A.renderApproval({ words: 'yes the full render may start', time: new Date(Date.parse(test.time) + 60000).toISOString(), machine: machineId(), identity: test.identity, test: { time: test.time, report: { path: report, sha256: L.sha256File(report) }, film: { path: testFilm, sha256: L.sha256File(testFilm) }, sheet: { path: 'none was made by this test', sha256: 'none' } }, projection: null, disk: { needBytes: 1, freeBytes: 2 }, longRun: covered, look: [], small: true })
    fs.writeFileSync(path.join(H, A.APPROVAL_FILES.render), JSON.stringify(yes.record))
    own422(H)
    // the stand-in at the place of the film's tool, in this clone alone, and what its chunks name: the card and the browser the test passed on
    fs.copyFileSync(rel('tests', 'handoff-film-stand-in.mjs'), path.join(root, 'tools', 'master.mjs'))
    const plan = (hold: number[]) => void fs.writeFileSync(path.join(root, 'stand-in-film.json'), JSON.stringify({ graphics: test.identity.renderer, browser: `Chrome ${test.identity.chrome}`, calibration, hold }))
    return { root, H, plan, pngOk }
  }
  /** The render line, and the same line again for as long as it answers RUNNING. */
  const follow = (root: string) => {
    let said = line410(root, 'render', [], SWITCHES)
    for (let n = 0; n < 60 && said.code === 3; n++) said = line410(root, 'render', [], SWITCHES)
    return said
  }
  /**
   * What lies on disk of film B in the clone, read by this test itself: the finished chunks by their records, and
   * the PNGs in work that are whole by the film tool's own check (pngOk of tools/lib/frames.mjs) and have their
   * record beside them; and every file of both folders by its sha256, its size and its time of change.
   */
  const onDisk = (c: Clone) => {
    const chunks = path.join(c.root, 'out', 'master', 'test', 'film-b')
    const work = path.join(c.root, 'out', 'work', 'master', 'test', 'film-b')
    const names = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [])
    const finished = names(chunks).filter((n) => n.endsWith('.json') && fs.existsSync(path.join(chunks, n.replace(/\.json$/, '.mp4')))).map((n) => readJson(path.join(chunks, n)) as { first: number; last: number; frames: number })
    const pngs: number[] = []
    const files: Record<string, string> = {}
    const fact = (f: string) => void (files[path.relative(c.root, f)] = `${L.sha256File(f)} ${fs.statSync(f).size} ${fs.statSync(f).mtimeMs}`)
    for (const n of names(chunks)) fact(path.join(chunks, n))
    for (const dir of names(work).filter((n) => n.startsWith('frames-'))) {
      for (const n of names(path.join(work, dir))) {
        const f = path.join(work, dir, n)
        fact(f)
        if (/^\d{6}\.png$/.test(n) && c.pngOk(f, FORMAT) && readJson(f.replace(/\.png$/, '.json')).index === Number(n.slice(0, 6))) pngs.push(Number(n.slice(0, 6)))
      }
    }
    return { chunks: finished.map((r) => `${r.first}-${r.last}`), pngs, frames: finished.reduce((n, r) => n + r.frames, 0) + pngs.length, files }
  }
  /** A stop: the line and the same line again until it ends, and then the record of the work, the heartbeat and the disk. */
  const stop = (c: Clone) => {
    const said = follow(c.root)
    return { said, job: readJson(path.join(c.H, 'job.json')) as Job, beat: readJson(path.join(c.H, 'heartbeat.json')) as { id: string; framesDone?: number }, disk: onDisk(c) }
  }
  type Pair = Clone & { one: ReturnType<typeof stop>; two: ReturnType<typeof stop> }
  /**
   * The watched pair, run once for the tests of this part: the render line with the stand-in held before frame 9
   * until the tool ends it for standing still, and the same line again with the stand-in held before frame 10.
   */
  let ran: Promise<Pair> | null = null
  const roots: string[] = []
  const watchedPair = () =>
    (ran ??= (async () => {
      const c = await clone()
      roots.push(c.root)
      c.plan([9])
      const one = stop(c)
      c.plan([10])
      const two = stop(c)
      return { ...c, one, two }
    })())
  afterAll(() => {
    for (const root of roots) sweep410(root)
  })

  /** The first words of the line the film's tool writes for a frame of the chunk that is not finished. */
  const FRAME_LINE = (frame: number) => `[1] ${filmToolLine({ chunk: { first: 6, last: 11 }, frame, seconds: 0, left: 0, average: 0, samples: 2 }).split(' · ').slice(0, 3).join(' · ')} · `
  const STOOD = new RegExp(`^FAIL: "render" was stopped before it ended: it stood still: nothing moved for \\d+ s \\(no line of the tool it had started, no new frame, no file of the work that grew\\), so the tool ended it and the browsers it had recorded\\. The last line that tool wrote: "(.+)"\\. Nothing finished is lost\\. `)

  it.skipIf(!LINUX || !BUILT)('418 c, command line, the watched pair: node tools/handoff.mjs render and the same line again, with the stand-in of the film\'s tool held before frame 9 and after the restart before frame 10. The first stop is recorded with the 15 frames that lie on disk (two finished chunks and three PNGs in work). The restart keeps the three PNGs and draws one more. The second stop is recorded with the 16 frames that lie on disk and not with fewer, the last heartbeat of that work says 16 too, and the stop is not final: its sentence names the render line and does not say that no more frames were done', async () => {
    const p = await watchedPair()
    // the first stop: the tool ended the work for standing still, and counted what lay on disk
    expect(p.one.said.code, p.one.said.out).toBe(1)
    expect(p.one.said.last).toMatch(STOOD)
    expect(STOOD.exec(p.one.said.last)![1]).toContain(FRAME_LINE(8))
    expect({ chunks: p.one.disk.chunks, pngs: p.one.disk.pngs, frames: p.one.disk.frames }).toEqual({ chunks: ['0-5', '12-17'], pngs: [6, 7, 8], frames: 15 })
    expect({ state: p.one.job.state, stops: p.one.job.stops, doneBefore: p.one.job.doneBefore, final: p.one.job.final }).toEqual({ state: 'stopped', stops: 1, doneBefore: 15, final: false })
    // the second stop: one more frame lies there, and what lay there at the first stop is the same by sha256, size and time of change
    expect(p.two.said.code, p.two.said.out).toBe(1)
    expect(p.two.said.last).toMatch(STOOD)
    expect(STOOD.exec(p.two.said.last)![1]).toContain(FRAME_LINE(9))
    expect({ chunks: p.two.disk.chunks, pngs: p.two.disk.pngs, frames: p.two.disk.frames }).toEqual({ chunks: ['0-5', '12-17'], pngs: [6, 7, 8, 9], frames: 16 })
    expect(Object.fromEntries(Object.keys(p.one.disk.files).map((f) => [f, p.two.disk.files[f]]))).toEqual(p.one.disk.files)
    // it is another start of the work than the first, and its last heartbeat holds what lies on disk
    expect(p.two.job.id).not.toBe(p.one.job.id)
    expect(p.two.beat).toMatchObject({ id: p.two.job.id, framesDone: 16 })
    // the count stored at the second stop is not smaller than what lies on disk, and the stop is not final
    expect(p.two.job.doneBefore).toBeGreaterThanOrEqual(p.two.disk.frames)
    expect({ state: p.two.job.state, stops: p.two.job.stops, doneBefore: p.two.job.doneBefore, final: p.two.job.final }).toEqual({ state: 'stopped', stops: 2, doneBefore: 16, final: false })
    expect(p.two.said.last.endsWith(`Nothing finished is lost. ${A.RENDER_ASKS_AGAIN}`), p.two.said.last).toBe(true)
    expect(p.two.said.out).not.toContain('no more frames were done')
    expect(p.two.said.out).not.toContain('Do not run the line again')
  }, 900000)

  /** Looks every 20 ms until `ready` gives something, and gives it back; fails with `what` after `ms`. */
  const until = async <T>(ready: () => T | null | false | undefined, ms: number, what: string): Promise<T> => {
    const end = Date.now() + ms
    for (;;) {
      const got = ready()
      if (got) return got
      if (Date.now() > end) throw new Error(what)
      await new Promise((r) => setTimeout(r, 20))
    }
  }

  it.skipIf(!LINUX || !BUILT)('418 a, command line, an exit between a new whole PNG and the next heartbeat: after the watched pair the render line is run a third time, with the stand-in held before frame 10 until a heartbeat of this work says the 16 frames that lie on disk. Frame 10 is then written whole with its record, and only the work of the handoff is ended, by its number, before its next heartbeat. The same line again finds that work gone and counts what lies on disk: 17 frames, one more than at the stop before, while the last heartbeat still says 16. The stop is recorded with 17 and is not final: its sentence names the render line, it does not say that no more frames were done, and the status names the render line as the next', async () => {
    const p = await watchedPair()
    p.plan([10, 11])
    const mark = (frame: number) => path.join(p.root, 'stand-in-film-holds', String(frame))
    const beatFile = path.join(p.H, 'heartbeat.json')
    const jobFile = path.join(p.H, 'job.json')
    try {
      // the third start: the line answers that the work runs
      const started = line410(p.root, 'render', [], SWITCHES)
      expect(started.code, started.out).toBe(3)
      const job = readJson(jobFile) as Job
      expect(job).toMatchObject({ cmd: 'render', state: 'running', stops: 2, doneBefore: 16 })
      expect(job.id).not.toBe(p.two.job.id)
      // the stand-in waits before frame 10, until a heartbeat of this work, written just now, says 16
      await until(() => fs.existsSync(mark(10)), 300000, 'the stand-in of the film\'s tool did not come to frame 10')
      const beat = await until(() => {
        try {
          const b = readJson(beatFile) as { id: string; time: string; framesDone?: number }
          return b.id === job.id && b.framesDone === 16 && Date.now() - Date.parse(b.time) < 1000 ? b : null
        } catch {
          return null
        }
      }, 30000, 'no heartbeat of this work said 16 frames while the stand-in waited before frame 10')
      // frame 10 is written whole with its record, and the stand-in waits before frame 11
      write410(path.join(p.root, 'stand-in-film-go', '10'), '')
      const png = path.join(p.root, 'out', 'work', 'master', 'test', 'film-b', 'frames-000006-000011', '000010.png')
      await until(() => fs.existsSync(mark(11)), 10000, 'the stand-in of the film\'s tool did not come to frame 11')
      // only the work of the handoff is ended, by its number, and it is gone before its next heartbeat
      process.kill(job.pid, 'SIGKILL')
      await until(() => Machine.processStart(job.pid) === null, 10000, 'the work of the handoff was not gone')
      expect(readJson(beatFile)).toEqual(beat)
      // the new PNG is whole by the film tool's own check, and its record beside it names the pixels it holds
      expect(p.pngOk(png, FORMAT)).toBe(true)
      const sharp = (await import('sharp')).default
      const side = readJson(png.replace(/\.png$/, '.json')) as { index: number; sha256: string }
      expect(side.index).toBe(10)
      expect(sha256(await sharp(png).removeAlpha().raw().toBuffer())).toBe(side.sha256)
      const lies = onDisk(p)
      expect({ chunks: lies.chunks, pngs: lies.pngs, frames: lies.frames }).toEqual({ chunks: ['0-5', '12-17'], pngs: [6, 7, 8, 9, 10], frames: 17 })
      // the same line again finds the work gone: the stop holds what lies on disk, and is not final
      const said = follow(p.root)
      expect(said.code, said.out).toBe(1)
      const stopped = readJson(jobFile) as Job
      expect({ id: stopped.id, state: stopped.state, stops: stopped.stops, doneBefore: stopped.doneBefore, final: stopped.final }).toEqual({ id: job.id, state: 'stopped', stops: 3, doneBefore: 17, final: false })
      expect(said.last).toBe(`FAIL: "render" was stopped before it ended: its process is gone (the machine slept or restarted, or the process was ended). Nothing finished is lost. ${A.RENDER_ASKS_AGAIN}`)
      expect(said.out).not.toContain('no more frames were done')
      expect(said.out).not.toContain('Do not run the line again')
      // the last heartbeat of that work is the one from before frame 10, and what lay on disk is the same
      expect(readJson(beatFile)).toEqual(beat)
      expect(onDisk(p).files).toEqual(lies.files)
      const status = line410(p.root, 'status', [], SWITCHES)
      expect(status.out).toContain('NEXT LINE: node tools/handoff.mjs render')
    } finally {
      // the stand-in that still waits before frame 11 is ended by the number it wrote
      try {
        const pid = Number(fs.readFileSync(mark(11), 'utf8'))
        if (pid > 1) process.kill(pid, 'SIGKILL')
      } catch {}
    }
  }, 900000)
})

// The Desktop of these lines is the folder Desktop in a home of the test, as in the tests of order 413: on Windows
// the Desktop is not read from the home, so these tests are skipped there
describe('order 418, d: a plain file in the folder of the delivery under a name that a file manager gives its own files (.DS_Store, desktop.ini, Thumbs.db, in upper or lower case) is no file of another origin for the delivery line; it is never read, changed, removed or sent, and every other guard of the folder stays', () => {
  const WIN = process.platform === 'win32'
  const REPORT = `${L.TITLE} - Render Report.txt`
  // the second name as Windows also writes it
  const THREE = ['.DS_Store', 'Desktop.ini', 'Thumbs.db']
  const KEPT = ['deliver.json', 'report-deliver.txt', 'ended.json']
  const put = (folder: string, name: string) => {
    const f = write410(path.join(folder, name), `what a file manager wrote into ${name}\n`)
    fs.utimesSync(f, new Date(Date.UTC(2026, 10, 1, 12)), new Date(Date.UTC(2026, 10, 1, 12)))
    return f
  }
  const low = (names: string[]) => names.map((n) => n.toLowerCase())

  it.skipIf(WIN)('418 d 1, command line, the reader\'s first case: after a delivery that passed, .DS_Store, Desktop.ini and Thumbs.db lie in the folder as plain files. The delivery line again passes with the same sentence and copies nothing again; a line above it names the three and says that they were left as they lie; the three are the same after it by sha256, by size and by time of change. The record of the delivery names the four files and the report and none of the three. The clean line then passes, the zip of the records holds the report of the Desktop and none of the three, and the three still lie in the folder as they were', () => {
    const d = delivery413()
    try {
      const first = d.line()
      expect(first.code, first.out).toBe(0)
      expect(first.out).not.toContain('left as ')
      for (const n of THREE) put(d.folder, n)
      const before = all419(d.folder, THREE)
      const again = d.line()
      expect(again.code, again.out).toBe(0)
      expect(again.last).toBe(first.last)
      expect(again.last).toBe(`PASS: the four files and the report are in ${d.folder}. Next, only if Brandon says yes to sending them to the remote team: node tools/handoff.mjs upload. Then: node tools/handoff.mjs clean`)
      expect(again.out).not.toContain('copying ')
      expect(again.out).toContain(`left as they lie in ${d.folder}: ${[...THREE].sort().join(', ')} (plain files under names that a file manager gives its own files). The tool did not read, change or remove them. They are no part of the delivery, and no line of this tool sends them`)
      expect(all419(d.folder, THREE)).toEqual(before)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT, ...THREE].sort())
      // the record of the delivery, which the upload takes its files from, names none of the three
      const record = readJson(path.join(d.H, 'deliver.json'))
      expect(record.pass).toBe(true)
      expect(record.files.map((f: { file: string }) => path.basename(f.file))).toEqual(d.names)
      expect(path.basename(record.report)).toBe(REPORT)
      for (const n of low(THREE)) expect(JSON.stringify(record).toLowerCase(), n).not.toContain(n)
      // the clean line makes the zip of the records where a render left its record: the report of the Desktop is in it, and none of the three
      write410(path.join(d.H, 'render-state.json'), JSON.stringify({ sessions: [] }))
      own422(d.H)
      const clean = line410(d.root, 'clean', [], 'fast-watch,linux,small', { HOME: d.home, USERPROFILE: d.home })
      expect(clean.code, clean.out).toBe(0)
      const zip = zipRead(path.join(d.H, 'upload', L.recordsName())).map((e: { name: string }) => e.name)
      expect(zip).toContain(`Desktop/${REPORT}`)
      for (const n of low(THREE)) expect(zip.filter((z: string) => z.toLowerCase().endsWith(n)), n).toEqual([])
      expect(all419(d.folder, THREE)).toEqual(before)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT, ...THREE].sort())
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(WIN)('418 d 2, command line, the reader\'s second case: in a first delivery .DS_Store comes into the folder right after the first copy. The line passes, the four files and the report are in the folder, .DS_Store lies there with the bytes it came with, a line above the verdict names it, and the record of the delivery that passed names none of it', () => {
    const d = delivery413()
    try {
      const said = d.line({ fill: { after: 1, name: '.DS_Store' } })
      expect(said.code, said.out).toBe(0)
      expect(said.last).toBe(`PASS: the four files and the report are in ${d.folder}. Next, only if Brandon says yes to sending them to the remote team: node tools/handoff.mjs upload. Then: node tools/handoff.mjs clean`)
      expect(said.out).toContain(`left as it lies in ${d.folder}: .DS_Store (a plain file under a name that a file manager gives its own files). The tool did not read, change or remove it. It is no part of the delivery, and no line of this tool sends it`)
      expect(fs.readdirSync(d.folder).sort()).toEqual([...d.names, REPORT, '.DS_Store'].sort())
      expect(fs.readFileSync(path.join(d.folder, '.DS_Store'), 'utf8')).toBe('a file of a guest')
      const record = readJson(path.join(d.H, 'deliver.json'))
      expect(record.pass).toBe(true)
      expect(JSON.stringify(record).toLowerCase()).not.toContain('.ds_store')
      expect(readJson(path.join(d.H, 'ended.json')).deliver).toMatchObject({ state: 'PASS' })
    } finally {
      sweep410(d.root)
    }
  }, 240000)

  it.skipIf(WIN)('418 d 3, command line, the guards stay: after a delivery that passed, a folder under the name .DS_Store, a link under the name Thumbs.db, and a plain file under a name that is none of the three (desktop.ini.txt) each end the delivery line with the refusal that names it, as before; the link is not followed and not removed, the far file keeps its bytes, and deliver.json, ended.json and report-deliver.txt of the delivery that passed are the same by sha256, by size and by time of change. With a plain file .DS_Store beside it the refusal names the other file alone. A file that is none of the three and comes after the first copy of a first delivery stops that delivery as before', (ctx) => {
    const d = delivery413()
    const fresh = delivery413()
    try {
      const first = d.line()
      expect(first.code, first.out).toBe(0)
      const passed = all419(d.H, KEPT)
      const refusedFor = (name: string) => {
        const said = d.line()
        expect(said.code, said.out).toBe(1)
        expect(said.last).toBe(`FAIL: left the Desktop folder alone at ${d.folder}. It contains other or changed files: ${name}`)
        expect(all419(d.H, KEPT)).toEqual(passed)
      }
      // a folder under one of the three names
      fs.mkdirSync(path.join(d.folder, '.DS_Store'))
      refusedFor('.DS_Store')
      expect(lies419(path.join(d.folder, '.DS_Store'))).toBe('a folder that holds 0')
      fs.rmdirSync(path.join(d.folder, '.DS_Store'))
      // a plain file under a name that is none of the three, beside a plain file .DS_Store
      put(d.folder, '.DS_Store')
      const other = write410(path.join(d.folder, 'desktop.ini.txt'), 'a file of a guest')
      refusedFor('desktop.ini.txt')
      fs.rmSync(other)
      // a file that is none of the three and comes after the first copy of a first delivery
      const stopped = fresh.line({ fill: { after: 1, name: 'Thumbs.db.txt' } })
      expect(stopped.code, stopped.out).toBe(1)
      expect(stopped.last).toContain(`FAIL: stopped in the middle of the delivery to ${fresh.folder}: after the copies of this run began, the folder held what this run did not put there: Thumbs.db.txt. `)
      // a link under one of the three names (where this machine lets a test make one)
      const far = write410(path.join(d.root, 'far', 'a file that is not the tool\'s.txt'), 'the bytes of a file that is not the tool\'s\n')
      const farWas = lies419(far)
      link419(ctx, far, path.join(d.folder, 'Thumbs.db'))
      refusedFor('Thumbs.db')
      expect(lies419(path.join(d.folder, 'Thumbs.db'))).toBe(`a link to ${far}`)
      expect(lies419(far)).toBe(farWas)
    } finally {
      sweep410(d.root)
      sweep410(fresh.root)
    }
  }, 240000)

  // the upload line asks GitHub, which no test does: the upload is called here with a stand-in for gh, as in test 7 h
  it.skipIf(WIN)('418 d 4, the upload sends none of them: the record of a delivery that passed names the four files on the Desktop and its report, and .DS_Store, Desktop.ini and Thumbs.db lie beside them as plain files. The upload reads the four files from the Desktop, and the sums it writes name those four and the zip of the records and nothing else; the zip of the records holds the report of the Desktop and none of the three; the three are the same after it by sha256, by size and by time of change', async () => {
    const f = await uploadFixture()
    const fake = write410(path.join(f.t, 'gh'), ['#!/usr/bin/env node', "const a = process.argv.slice(2), last = a.at(-1)", "if (a[0] !== 'api') process.exit(0)", "if (a.includes('POST')) console.log(JSON.stringify({ id: 7, draft: true, html_url: 'https://example.invalid/draft', upload_url: '' }))", "else if (/\\/releases\\?/.test(last)) console.log('[]')", "else console.log(JSON.stringify({ private: true, permissions: { push: true } }))", ''].join('\n'))
    fs.chmodSync(fake, 0o755)
    const gh = vi.spyOn(Machine, 'locate').mockReturnValue({ file: fake, from: 'this test' })
    try {
      // the delivery on record: the four checked files lie on the Desktop alone, under the names of the delivery
      const format = Work.modeOf(f.ctx, readJson(rel('config', 'showcase.json'))).format
      const folder = path.join(f.t, 'Desktop', 'the folder of the delivery')
      const checked = readJson(path.join(f.H, 'check.json')).files as Record<string, { kind: string; file: string; bytes: number; sha256: string }>
      const files = L.KINDS.map((kind: string) => {
        const to = path.join(folder, L.deliveryName(kind, format.width, format.height))
        fs.mkdirSync(folder, { recursive: true })
        fs.renameSync(checked[kind].file, to)
        return { ...checked[kind], file: to }
      })
      const report = write410(path.join(folder, REPORT), 'the report of the delivery\n')
      write410(path.join(f.H, 'deliver.json'), JSON.stringify({ pass: true, small: true, pack: HERE410, folder, files, report, reportSha256: L.sha256File(report), time: '2026-11-29T05:10:00.000Z' }))
      for (const n of THREE) put(folder, n)
      const before = all419(folder, THREE)
      const Up = await import('../tools/lib/handoff-upload.mjs')
      const r = await Up.upload(f.ctx)
      // past the last refusal, where the sums and the zip are put into their places: the stand-in names no address
      expect(r.pass).toBe(false)
      expect(r.why).toContain('GitHub named no address to send the files of this release to')
      const rows = fs.readFileSync(f.sums, 'utf8').split('\n').filter((l) => /^[0-9a-f]{64}\t/.test(l)).map((l) => l.split('\t'))
      expect(rows.map((c) => c.at(-1))).toEqual([...files.map((x: { file: string }) => path.basename(x.file)), L.recordsName()])
      expect(rows.slice(0, 4).map((c) => c[0])).toEqual(files.map((x: { sha256: string }) => x.sha256))
      for (const n of low(THREE)) expect(fs.readFileSync(f.sums, 'utf8').toLowerCase(), n).not.toContain(n)
      const zip = zipRead(f.zip).map((e: { name: string }) => e.name)
      expect(zip).toContain(`Desktop/${REPORT}`)
      for (const n of low(THREE)) expect(zip.filter((z: string) => z.toLowerCase().endsWith(n)), n).toEqual([])
      expect(all419(folder, THREE)).toEqual(before)
      expect(fs.readdirSync(folder).sort()).toEqual([...files.map((x: { file: string }) => path.basename(x.file)), REPORT, ...THREE].sort())
    } finally {
      gh.mockRestore()
      f.end()
    }
  }, 120000)
})

// ---------------------------------------------------------------------------------------------------------------------
// Order 410, the watch (MUST 1, 5, 2, 3, 8, with order 414 h and order 418 f). The road is the command line, with
// the word of the tool's own tests and its stand-in tool, in a copy of the tools in a folder of its own.
const scratchWatch = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-410-watch-'))
  fs.cpSync(rel('tools'), path.join(root, 'tools'), { recursive: true })
  return { root, H: path.join(root, 'out', 'work', 'handoff') }
}
/** What the stand-ins of a clone wrote of their starts: the numbers of each one and of what it started. */
const startsWatch = (H: string): { tool: number; browser: number | null; child?: number; grandchild?: number }[] => {
  try {
    return readJson(path.join(H, 'still-test', 'starts.json'))
  } catch {
    return []
  }
}
/** One call of the line of the word of the tool's own tests, as an agent makes it. */
const lineWatch = (root: string, how: string, still = 3) => line410(root, 'still-test', [], `fast-watch,still=${still},stand-in=${how}`)
/** The line run again while it answers RUNNING, `most` times at most: this is the test's own limit. */
const toItsEndWatch = (root: string, how: string, still = 3, most = 4) => {
  let r = lineWatch(root, how, still)
  for (let n = 1; n < most && r.code === 3; n++) r = lineWatch(root, how, still)
  return r
}
const waitWatch = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** True once no process lives under this number, looked at for five seconds. */
const goneWatch = async (pid: number) => {
  for (let n = 0; n < 50; n++) {
    if (Machine.processStart(pid) === null) return true
    await waitWatch(100)
  }
  return false
}
/** What a test started is ended with it, and its folder is taken away. */
const sweepWatch = (root: string, more: (number | null | undefined)[] = []) => {
  const H = path.join(root, 'out', 'work', 'handoff')
  for (const pid of [...more, ...startsWatch(H).flatMap((s) => [s.tool, s.browser, s.child, s.grandchild])]) {
    try {
      if (typeof pid === 'number' && pid > 1) process.kill(pid, 'SIGKILL')
    } catch {}
  }
  sweep410(root)
}

describe('order 410, MUST 1: a tool that the work started is ended with all that it had started, each one by its number and its start', () => {
  const LINUX = process.platform === 'linux'
  const NO_START_READ = 'its start could not be read, so the tool cannot show that it is the process that was looked at'

  it.skipIf(!LINUX)('410 MUST 1 a 1, command line: a started tool hangs, with a process of its own under it that has started one more (the reader\'s case of the worker that lived on under process 1). The stop of the watch ends the three, each looked at until it is gone, and the line of the count says how many hung under the tool', async () => {
    const { root, H } = scratchWatch()
    try {
      const r = toItsEndWatch(root, 'tree')
      expect(r.code, r.out).toBe(1)
      const [start] = startsWatch(H)
      expect(start.child).toBeGreaterThan(1)
      expect(start.grandchild).toBeGreaterThan(1)
      // red on the commit before: the two that hung under the tool live on, handed on to another process
      expect(await goneWatch(start.tool), 'the tool').toBe(true)
      expect(await goneWatch(start.child as number), 'what the tool had started').toBe(true)
      expect(await goneWatch(start.grandchild as number), 'what that one had started').toBe(true)
      expect(r.out).toContain('MEASURED: ended 1 recorded tool and 0 recorded browsers left by the handoff, and 2 processes that a recorded tool had started')
      // the sentence of the stop is the one of every stop of the watch, and no record of a tool is left
      expect(r.last).toContain('so the tool ended it and the browsers it had recorded. The last line that tool wrote: "stand-in: a tree is started".')
      expect(r.last.endsWith('Nothing finished is lost. Run the same line again and it carries on: node tools/handoff.mjs still-test')).toBe(true)
      expect(fs.existsSync(path.join(H, 'children.json'))).toBe(false)
      // the same line again carries on and ends well: nothing was left that stands in its way
      const again = toItsEndWatch(root, 'tree')
      expect(again.code, again.out).toBe(0)
    } finally {
      sweepWatch(root)
    }
  }, 240000)

  it('410 MUST 1 a 2, by the function, with a real tree on this system: a tool that has started a process which has started one more. What hangs under it is read first, from the top down, and nothing is sent for that; then the three are ended, each by its number and its start, and each is gone when the function says so', async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const { spawn } = await import('node:child_process')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-410-tree-'))
    const tool = spawn(process.execPath, [rel('tools', 'handoff-stand-in.mjs'), 'tree', dir, '5'], { stdio: 'ignore', windowsHide: true })
    let start: { tool: number; child?: number; grandchild?: number } | undefined
    try {
      for (let n = 0; n < 300 && !start?.grandchild; n++) {
        await waitWatch(100)
        try {
          start = readJson(path.join(dir, 'starts.json'))[0]
        } catch {}
      }
      expect(start?.tool).toBe(tool.pid)
      const child = start?.child as number
      const grandchild = start?.grandchild as number
      expect(child).toBeGreaterThan(1)
      expect(grandchild).toBeGreaterThan(1)
      const started = Machine.processStart(tool.pid as number) as string
      expect(started).toBeTruthy()
      const record = { pid: tool.pid as number, started }
      // read, and nothing is sent: the three live after it
      const under = Processes.startedUnder(record)
      expect(under.unshown).toEqual([])
      const numbers = under.own.map((r: { pid: number }) => r.pid)
      expect(numbers).toContain(child)
      expect(numbers).toContain(grandchild)
      expect(numbers.indexOf(child)).toBeLessThan(numbers.indexOf(grandchild))
      // each of the two is read with the start it has (on Windows a process of the system may hang under a program
      // with no window of its own, so the list may hold more than the two)
      for (const pid of [child, grandchild]) expect(under.own.find((r: { pid: number }) => r.pid === pid).started, `process ${pid}`).toBe(Machine.processStart(pid))
      expect(Machine.processStart(tool.pid as number)).toBe(started)
      // ended: the tool and all under it, and each is gone by the time it is said
      const said = Processes.endRecordedTree(record)
      expect(said.root).toEqual({ is: 'ended', pid: tool.pid, why: '' })
      expect(said.left).toEqual([])
      expect(said.ended).toContain(child)
      expect(said.ended).toContain(grandchild)
      for (const pid of [tool.pid as number, child, grandchild]) expect(await goneWatch(pid), `process ${pid}`).toBe(true)
      // a second call finds no process under the number and sends nothing
      expect(Processes.endRecordedTree(record)).toEqual({ root: { is: 'gone', pid: tool.pid, why: '' }, ended: [], left: [] })
    } finally {
      for (const pid of [tool.pid, start?.child, start?.grandchild]) {
        try {
          if (typeof pid === 'number' && pid > 1) process.kill(pid, 'SIGKILL')
        } catch {}
      }
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 240000)

  it('410 MUST 1 a 3, by the function\'s own seam, as on Windows, where the number of a parent stays with a process for good: a process that is older than the one under the number of its parent gets no end and is not named, with all under it; one whose start cannot be read is left and named, with all under it; a browser that the sweep left before is not taken; and where the processes cannot be read nothing is ended at all', async () => {
    const Processes: any = await import('../tools/lib/handoff-processes.mjs')
    const row = (pid: number, parent: number, ms: number | null) => ({ pid, parent, started: ms === null ? null : `t${ms}`, startedMs: ms, program: null, command: '' })
    // this process is 77 and comes from 70; the tool is 500
    const rows = [row(1, 0, 1), row(70, 1, 50), row(77, 70, 60), row(20, 1, 100), row(500, 77, 1000), row(600, 500, 2000), row(610, 600, 2500), row(700, 500, 400), row(710, 700, 3000), row(900, 500, null), row(950, 900, 4000), row(800, 500, 2200), row(810, 800, 2300)]
    const facts = (pids: number[], all: { pid: number }[]) => all.filter((r) => pids.includes(r.pid))
    const signals: number[][] = []
    let ended: number[] = []
    const seam = {
      who: (r: { pid: number }) => ({ is: ended.includes(r.pid) ? 'gone' : 'same', pid: r.pid, why: '' }),
      signal: (list: { pid: number }[]) => {
        signals.push(list.map((r) => r.pid))
        ended = list.map((r) => r.pid)
        return new Map(list.map((r) => [r.pid, 'ended']))
      },
      table: () => rows.filter((r) => !ended.includes(r.pid)),
      facts,
      self: 77,
      system: 'win32',
    }
    const record = { pid: 500, started: 't1000' }
    const above = (pid: number) => `the process above it (${pid}) could not be shown to be the tool's, so nothing shows who started this one`
    expect(Processes.startedUnder(record, { ...seam, spare: [800] })).toEqual({ own: [{ pid: 600, started: 't2000' }, { pid: 610, started: 't2500' }], unshown: [{ pid: 900, why: NO_START_READ }, { pid: 950, why: above(900) }] })
    expect(signals).toEqual([])
    const said = Processes.endRecordedTree(record, { wait: 200, spare: [800], seam })
    expect(signals).toEqual([[500, 600, 610]])
    expect(said).toEqual({ root: { is: 'ended', pid: 500, why: '' }, ended: [600, 610], left: [{ pid: 900, started: null, why: NO_START_READ }, { pid: 950, started: null, why: above(900) }] })
    // the tool of the record is this process, or one this process comes from: nothing under it is taken
    expect(Processes.startedUnder({ pid: 70, started: 't50' }, seam)).toEqual({ own: [], unshown: [] })
    // the processes of the machine cannot be read: no end goes out, the tool is left, and the reason is said
    ended = []
    signals.length = 0
    const dark = Processes.endRecordedTree(record, { wait: 200, seam: { ...seam, table: () => null } })
    expect(signals).toEqual([])
    expect(dark).toEqual({ root: { is: 'left', pid: 500, why: 'the processes of this machine could not be read, so the tool does not know what this one started, and it ends no process whose tree it cannot read' }, ended: [], left: [] })
  })

  it('410 MUST 1 a 4, the hosted proof: both flows run the test of the real tree by its name in a small flow, just before the test they ran last already, as no line of the file; the verdict wants its row in a small job only and takes no other line under its name; the test is skipped on no system; the file names what is ended and gains no command', () => {
    const src = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8').replace(/\r\n/g, '\n')
    const NAME = '410 MUST 1 a 2'
    const LINE = `node .github/handoff-proof/own-test.mjs "${NAME}"`
    const SAYS = 'MEASURED: 1 test of the tool ran and passed'
    const tests = src('tests', 'handoff.test.ts')
    // one test has the name the flows ask for, and it is skipped by no condition that is known before it starts
    expect(tests.split(`('${NAME}, by the function, with a real tree on this system: `).length - 1).toBe(1)
    expect(tests).toContain(`  it('${NAME}, by the function, with a real tree on this system: `)
    const sh = src('.github', 'handoff-proof', 'flow.sh')
    const ps = src('.github', 'handoff-proof', 'flow.ps1')
    const shLine = `  PROOF_GUIDE= line own-test-tree 0 '${LINE}' '${SAYS}'\n`
    expect(sh.split(shLine).length - 1).toBe(1)
    expect(sh.indexOf(shLine)).toBeGreaterThan(sh.lastIndexOf('line upload-after-clean 1 upload'))
    expect(sh.indexOf(shLine)).toBeLessThan(sh.indexOf('line own-test-status-guard '))
    const psLines = `  $GuideOfFlow = $script:ProofGuide\n  $script:ProofGuide = ''\n  Line 'own-test-tree' '0' '${LINE}' '${SAYS}'\n  $script:ProofGuide = $GuideOfFlow\n`
    expect(ps.split(psLines).length - 1).toBe(1)
    expect(ps.indexOf(psLines)).toBeGreaterThan(ps.lastIndexOf("Line 'upload-after-clean' '1' 'upload'"))
    expect(ps.indexOf(psLines)).toBeLessThan(ps.indexOf("Line 'own-test-status-guard' "))
    // the verdict: wanted in a small job and in no other; a row of that name with another line is no test of the tool
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'order-410-tree-row-'))
    try {
      const verdict = (mode: string) => spawnSync(process.execPath, [rel('.github', 'handoff-proof', 'verdict.mjs'), out, 'job-x', ''], { encoding: 'utf8', env: { ...process.env, PROOF_MODE: mode, PROOF_BRANCH: '', GITHUB_STEP_SUMMARY: '' } }).stdout
      expect(verdict('small')).toContain('  - own-test-tree: never ran (the job stopped before it)')
      for (const mode of ['uhd', 'installs', 'shaders', 'upload']) expect(verdict(mode), mode).not.toContain('own-test-tree')
      fs.writeFileSync(path.join(out, 'clone-path.txt'), rel())
      const row = (line: string, code: string, ok: string, says: string) => fs.writeFileSync(path.join(out, 'results.tsv'), `${['own-test-tree', line, code, '0', ok, '1', says].join('\t')}\n`)
      row(LINE, '0', 'yes', `${SAYS} in 900 ms on win32, node v20.0.0: the test`)
      const good = verdict('small')
      expect(good).toContain(`ok     own-test-tree\n       line   ${LINE}   (one of the tool's own tests, by its name, by design not a guide command)`)
      expect(good).not.toContain('  - own-test-tree:')
      row('node tools/handoff.mjs status', '0', 'yes', SAYS)
      expect(verdict('small')).toContain('  - own-test-tree: no recorded guide source for the command that ran')
      // the line of the other test under this name is not taken either
      row('node .github/handoff-proof/own-test.mjs "SHOULD 5, a, 414 g"', '0', 'yes', SAYS)
      expect(verdict('small')).toContain('  - own-test-tree: no recorded guide source for the command that ran')
      row(LINE, '1', 'no', 'NOT RUN: the test was skipped on win32')
      expect(verdict('small')).toContain('  - own-test-tree: MEASURED exit 1, STATED wanted 0 (NOT RUN: the test was skipped on win32)')
    } finally {
      fs.rmSync(out, { recursive: true, force: true })
    }
    // the file: what the tool ends, in its part of the stops, and no command more
    const guide = src('RENDER-ON-YOUR-PC.md')
    const flat = guide.replace(/\s+/g, ' ')
    expect(flat).toContain('the work ends that tool, all that the tool had started and the browsers it recorded, and the last line says')
    expect(flat).toContain('says so in a line that begins `MEASURED: ended` and holds the words `left by the handoff`. When the tool clears stopped work, it only ends a tool it started itself, what that tool had started, and a browser it recorded with this clone\'s own profile, each known by its number and the time it was started.')
    expect(flat).toContain('Each process is ended by its own number and the time it was started, and so is each one that a tool on the records had started: the tool reads what hangs under that tool before it ends it. Where a process on its records, or one that such a tool had started, still lives and the tool cannot show that it is the tool\'s own, the tool leaves it:')
    expect(guide).not.toContain('own-test')
    expect(guideCommands(guide).size).toBe(27)
  })
})
