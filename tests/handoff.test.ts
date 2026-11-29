import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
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
import * as Work from '../tools/lib/handoff-work.mjs'
import { rel, readJson } from '../tools/lib/paths.mjs'
import { openingPlaces, openingTruth, writeOpeningPlaces } from '../tools/lib/handoff-opening.mjs'
import { chooseGuideLine, guideCommands, planGuideLine } from '../.github/handoff-proof/guide-lines.mjs'

// The render handoff: the parts that need no browser. What is drawn is proven on real machines by
// .github/workflows/handoff-proof.yml; here are the rules those runs follow.

// The opening's numbers in this file, in one place (order 340). The frames are also read from the pack that is drawn,
// so a pack of another length makes the pin red; `node tools/handoff-opening.mjs --write` mends this line and the
// other places that carry these numbers. No other line of this file names them.
const OPENING_PIN = { frames: 738, refFrame: 250, commit: '91454816e427625f864aa8a8a8804e2ff584f90c', soundA: '7a4b56a3ac577157de3a61b6d72ec42f8b3e8add0482a82aaf07540e7022c68e' }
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
    // a render that was refused drew nothing, and its line is not named
    const refused = L.statusPlan({ ...base, ended: { ...step1, render: at('FAIL', 9, E, { refused: true }) } })
    expect(refused).toMatchObject({ stage: 'render', next: '' })
    expect(refused.why).toContain('was refused and drew nothing')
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
    expect(tool).toMatch(/writeJson\(file\('ended\.json'\), \{ \.\.\.endedBefore, \[cmd\]: \{ state, why:/)
  })
  it('has in the file one table of stop and recovery with a row for every word, and one line for a new agent', () => {
    const table = md.slice(md.indexOf('### Stop and recovery, one rule'), md.indexOf('## If you are started in the middle'))
    expect(table.length).toBeGreaterThan(800)
    for (const w of L.COMMANDS) expect(table, w).toContain(w === 'approve' ? `| \`approve\` | \`${A.approveLine('render')}\` or \`${A.approveLine('upload')}\`` : `| \`${w}\` | \`node tools/handoff.mjs ${w}\``)
    expect(table).toContain('| word | the one line that carries on | how often | stop and report when |')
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
    expect(Object.keys(id).sort()).toEqual(['calibration', 'chrome', 'driver', 'engineHash', 'renderer', 'stamp'])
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
    expect(work).toContain('if (!test.identity) return fail(A.NO_IDENTITY, { refused: true })')
    expect(work).toContain('if (changed.length) return fail(A.buildChanged(changed), { refused: true })')
    // the test writes what it passed on, and takes away a yes that was given for an older test
    expect(work).toMatch(/result\.identity = A\.identityOf\(/)
    expect(work).toContain("for (const f of ['test.json', A.APPROVAL_FILES.render, A.APPROVAL_FILES.asked]) fs.rmSync(path.join(ctx.H, f), { force: true })")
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
    expect(none[0]).toContain('the full render is not approved on this machine, and nothing was drawn')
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
      expect(r[0]).toContain('the full render is not started, and nothing was drawn')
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
    expect(work).toContain("checked: readOr(path.join(ctx.H, 'check.json')) })[0] ?? ''")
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
    const reject = work.slice(work.indexOf('function rejectChunk('), work.indexOf('function rejectChunk(') + 1600)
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
    // a worker that is gone leaves one too, whether the line was following it or found it gone at its start
    expect(tool.match(/await stopEnd\(cmd, job, 'gone'\)/g)?.length ?? 0).toBe(2)
    expect(tool).toContain("await stopEnd(cmd, job, 'silent', Math.round(age / 60))")
    expect(tool).toContain("end('FAIL', v.why, await deathReport(cmd, v.why))")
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
    // and frames done are read from the heartbeat of the work that stopped
    const stopEnd = tool.slice(tool.indexOf('async function stopEnd('), tool.indexOf('async function foreground('))
    expect(stopEnd).toContain('const stops = (job.stops ?? 0) + 1')
    expect(stopEnd).toContain("onRecord?.id === job.id && onRecord.state === 'stopped'")
    expect(stopEnd).toContain('beat.framesDone')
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
      '| `the full render is not started, and nothing was drawn: ...`',
      '| `the chunk ... that was just drawn is not taken: ...` | stop and report. Do not run the render line again |',
      '| `Chrome is now version ...: the browser was updated` |',
    ]) expect(render, row).toContain(row)
    for (const row of ['| `the four files are not delivered to the Desktop yet ...` |', '| `the upload is not approved on this machine ...` |', '| `the upload is not started, and nothing is sent: ...`']) expect(upload, row).toContain(row)
    // every sentence the rows quote is one the tool can say
    const rules = fs.readFileSync(rel('tools', 'lib', 'handoff-approve.mjs'), 'utf8')
    for (const said of ['the full render is not approved on this machine', 'the full render is not started, and nothing was drawn', 'the upload is not approved on this machine', 'the upload is not started, and nothing is sent', 'the four files are not delivered to the Desktop yet']) expect(rules, said).toContain(said)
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
    const full = work.slice(work.indexOf('export async function fullRender(ctx)'))
    expect(full.indexOf('const doc = await doctor(ctx)')).toBeGreaterThan(0)
    expect(full.indexOf('const doc = await doctor(ctx)')).toBeLessThan(full.indexOf('A.renderApprovalProblems('))
  })

  it('ends what a stopped word left only by a record with a start token, never by a bare process number', async () => {
    const P = await import('../tools/lib/handoff-processes.mjs')
    // the worker's restart call, the short word's watchdog and the sweep all pass a record
    expect(tool).not.toMatch(/killTree\(job\.pid\)/)
    const calls = [...tool.matchAll(/killTree\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => a !== 'record')
    expect(calls.sort()).toEqual(['child', 'child', '{ pid: job.pid, started: job.processStart ?? null }'])
    expect(tool).toContain('const gone = killTree({ pid: job.pid, started: job.processStart ?? null })')
    const watchdog = tool.slice(tool.indexOf('if (!LONG.includes(cmd)) {'), tool.indexOf('}, limit * 1000).unref()'))
    expect(watchdog).toContain("const kids = readOr(file('children.json'), [])")
    expect(watchdog).toContain('for (const child of kids) killTree(child)')
    expect(watchdog).toContain('X.stopLeftBrowsers(H)')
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
    expect(row).toContain('Run the same line again, once. It carries on where it stopped. If it happens twice in a row, stop and give Brandon the report.')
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
    expect(setup).toContain('| `FAIL: "setup" was stopped before it ended` (sleep, a restart, a closed window), or your command was cut off | run the same line once more. If it is stopped a second time, stop and report |')
    const deliver = md.slice(md.indexOf('### 2.4 Deliver'), md.indexOf('### 2.5 '))
    expect(deliver).toContain('| `"deliver" was stopped before it ended`, or your command was cut off | run the same line once more. If it is stopped a second time, stop and report |')
    const clean = md.slice(md.indexOf('### 2.6 Clean up'), md.indexOf('### 2.7 '))
    expect(clean).toContain('| `"clean" was stopped before it ended`, or your command was cut off | run the same line once more. If it is stopped a second time, stop and report |')
    for (const part of [deliver, clean]) expect(part).toContain('This line does its work inside itself and does not answer `RUNNING:`.')
    // the rows say what the one table of stops says
    const stops = md.slice(md.indexOf('### Stop and recovery, one rule'), md.indexOf('## If you are started in the middle'))
    for (const w of ['setup', 'deliver', 'clean']) expect(stops).toMatch(new RegExp('\\| `' + w + '` \\| `node tools/handoff\\.mjs ' + w + '`[^|]*\\| once more'))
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
      const r = await makeStamp(['--released', 'false'], (l: string) => said.push(l), { plan, show: show(stale), into: path.join(t, 'into'), work: path.join(t, 'work'), reader })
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
      const ask = 'await P.packProblem(PACK_DIR, { named: stamp.opening?.files, where: short(PACK_DIR) })'
      const test = work.slice(work.indexOf('async function shortTestOnce('), work.indexOf('function addTally('))
      expect(test.indexOf(ask)).toBeGreaterThan(0)
      for (const use of ['await openPack(PACK_DIR)', "'--pack', PACK_DIR]", 'await loadReference(', 'await keptCalibration(', 'await fillSimcache(']) expect(test.indexOf(ask), use).toBeLessThan(test.indexOf(use))
      const render = work.slice(work.indexOf('export async function fullRender('))
      expect(render.indexOf(ask)).toBeGreaterThan(0)
      for (const use of ['rejectChunk(ctx, mode, ledger, part.what, c, v)', 'await smallPack(ctx, mode', "await runTool(ctx, 'master.mjs', args"]) expect(render.indexOf(ask), use).toBeLessThan(render.indexOf(use))
      expect(render).toContain('`the full render is refused, and nothing was drawn: ${packWhy}. ${PACK_NEXT}`')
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
    expect(work).toContain("const packNow = () => (mode.small ? P.packIdentity(path.join(ctx.H, 'small-pack')) : (stamp.opening?.files ?? null))")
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
        // the pack is exchanged for a stale one of the same count: the finished chunks are not taken, the line
        // says how many and why, and the stale pack stops the run before a frame of it is read
        packOf(hd, pack, late)
        const stale = run(pack, 146, 149)
        expect(stale.code, stale.text).not.toBe(0)
        expect(stale.text).toContain('0 chunks are finished, 2 to do')
        expect(stale.text).toMatch(/drawn again: 2 finished chunks of the opening, made from another opening pack \(opening\.bin [0-9a-f]{12}, manifest\.json [0-9a-f]{12}\)\. This run reads the pack in .* with build [0-9a-f]{16}, and takes again only what was made from that pack with that build\./)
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
