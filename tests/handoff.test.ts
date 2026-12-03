import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import * as L from '../tools/lib/handoff.mjs'
import * as S from '../tools/lib/handoff-shaders.mjs'
import * as WinFs from '../tools/lib/handoff-win-fs.mjs'
import { rel } from '../tools/lib/paths.mjs'

// The render handoff: the parts that need no browser. What is drawn is proven on real machines by
// .github/workflows/handoff-proof.yml; here are the rules those runs follow.

const NVIDIA = { name: 'NVIDIA GeForce RTX 5080' }
const RADEON = { name: 'AMD Radeon(TM) Graphics' }

describe('the command line', () => {
  it('reads the test switches from one variable and refuses a word it does not know', () => {
    const t = L.testSwitches('software, small,angle=d3d11,fast-watch,short-limit=12')
    expect(t).toMatchObject({ software: true, small: true, angle: 'd3d11', fastWatch: true, linux: false, inline: false, browserMoved: false, floorsHigh: false, standInDraw: false, stop: 12 })
    expect(L.anyTestSwitch(t)).toBe(true)
    expect(L.anyTestSwitch(L.testSwitches('browser-moved'))).toBe(true)
    expect(L.testSwitches('small,stand-in-draw')).toMatchObject({ small: true, standInDraw: true })
    expect(L.anyTestSwitch(L.testSwitches('stand-in-draw'))).toBe(true)
    expect(() => L.testSwitches('stand-in-draw=1')).toThrow(/no switch/)
    expect(L.testSwitches('small,entry-seconds=90')).toMatchObject({ small: true, entry: 90 })
    expect(L.anyTestSwitch(L.testSwitches('entry-seconds=90'))).toBe(true)
    expect(() => L.testSwitches('entry-seconds=0')).toThrow(/no switch/)
    expect(L.anyTestSwitch(L.testSwitches('fast-watch,inline'))).toBe(false)
    for (const gone of ['tones', 'refs=film-b:120', 'stretch=720-721/1']) expect(() => L.testSwitches(gone), gone).toThrow(/no switch/)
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
  it('finds a tool in the first folder that holds it, and reads the path variable under any spelling', () => {
    const has = (p: fs.PathLike) => String(p) === path.join('b', 'ffmpeg.exe')
    expect(L.findIn(['a', 'b', 'c'], ['ffmpeg.exe', 'ffmpeg'], has)).toBe(path.join('b', 'ffmpeg.exe'))
    expect(L.findIn(['a'], ['ffmpeg'], has)).toBe('')
    expect(L.pathDirs({ Path: 'C:\\a;C:\\b b;' }, 'win32')).toEqual(['C:\\a', 'C:\\b b'])
    expect(L.pathDirs({ PATH: '/usr/bin:/opt/homebrew/bin' }, 'darwin')).toEqual(['/usr/bin', '/opt/homebrew/bin'])
  })
})

describe('time, processes and disk', () => {
  it('says a length in seconds, minutes or hours', () => {
    expect(L.hoursText(42)).toBe('42 s')
    expect(L.hoursText(600)).toBe('10.0 min')
    expect(L.hoursText(4 * 3600)).toBe('4.0 h')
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
  it('refuses a flat picture and a picture of the wrong size', () => {
    expect(L.pictureProblem(Buffer.alloc(W * Hh * 3, 7), W, Hh)).toContain('flat')
    expect(L.pictureProblem(Buffer.alloc(W * Hh * 3, 255), W, Hh)).toContain('flat')
    expect(L.pictureProblem(scene, W, Hh)).toBe('')
    expect(L.pictureProblem(scene.subarray(3), W, Hh)).toContain('bytes')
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
  it('the watch is one expression that a page can run before its own scripts', () => {
    expect(S.SHADER_WATCH).toContain('WEBGL_debug_shaders')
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
    const s = L.jobStep({ job, cmd: 'check', alive: true, age: 5, follow: 'node /film/tools/handoff.mjs render --relay /c' })
    expect(s.do).toBe('busy')
    expect(s.why).toBe('"render" is still at work in the background. Follow it to its end first: node /film/tools/handoff.mjs render --relay /c')
    expect(L.jobStep({ job, cmd: 'check', alive: true, age: 5 }).why).toBe('"render" is still at work in the background. Follow it to its end first')
  })
  it('carries on after a stop: a job whose process is gone, or that gave no sign for too long, is started again', () => {
    expect(L.jobStep({ job, cmd: 'render', alive: false, age: 30 })).toMatchObject({ do: 'start', stopped: true })
    expect(L.jobStep({ job, cmd: 'render', alive: true, age: L.STALE_SECONDS + 1 })).toMatchObject({ do: 'start', stopped: true })
    expect(L.jobStep({ job, cmd: 'check', alive: false, age: 30 })).toMatchObject({ do: 'start', stopped: false })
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
  it('shields a copy and a removal as it shields a rename: each waits for a held file, a folder keeps its tries', () => {
    let clock = 0
    const naps: number[] = []
    const left = { rename: 2, copy: 3, file: 2, folder: 2 }
    const seen: unknown[] = []
    const fake = {
      renameSync(a: string, b: string) {
        if (left.rename-- > 0) throw held('EPERM')
        seen.push(['rename', a, b, this === fake])
      },
      copyFileSync(a: string, b: string, mode?: number) {
        if (left.copy-- > 0) throw held('EBUSY')
        seen.push(['copy', a, b, mode, this === fake])
      },
      rmSync(p: string, o?: { recursive?: boolean }) {
        if (o?.recursive ? left.folder-- > 0 : left.file-- > 0) throw held(o?.recursive ? 'ENOTEMPTY' : 'EACCES')
        seen.push(['rm', p, o, this === fake])
      },
    }
    expect(WinFs.shield(fake, { nap: ((ms: number) => (naps.push(ms), (clock += ms))) as any, now: () => clock })).toBe(fake)
    fake.renameSync('a', 'b')
    fake.copyFileSync('c', 'd', 1)
    fake.rmSync('e', { force: true } as any)
    fake.rmSync('f', { recursive: true, force: true } as any)
    fake.rmSync('g')
    expect(seen).toEqual([
      ['rename', 'a', 'b', true],
      ['copy', 'c', 'd', 1, true],
      ['rm', 'e', { force: true }, true],
      ['rm', 'f', { maxRetries: 20, retryDelay: 250, recursive: true, force: true }, true],
      ['rm', 'g', undefined, true],
    ])
    expect(naps).toEqual([10, 20, 10, 20, 40, 10, 20, 10, 20])
  })
  it('throws every other error of a copy and of a removal at once, and gives a held one up after its time', () => {
    let clock = 0
    const calls = { rename: 0, copy: 0, rm: 0 }
    const fake = {
      renameSync() {
        calls.rename++
        throw held('ENOTEMPTY')
      },
      copyFileSync() {
        calls.copy++
        throw held('ENOENT')
      },
      rmSync(p: string) {
        calls.rm++
        throw held(p === 'held' ? 'EBUSY' : 'EISDIR')
      },
    }
    WinFs.shield(fake, { waitMs: 1000, nap: ((ms: number) => (clock += ms)) as any, now: () => clock })
    expect(() => (fake as any).renameSync('a', 'b')).toThrow('ENOTEMPTY')
    expect(() => (fake as any).copyFileSync('a', 'b')).toThrow('ENOENT')
    expect(() => fake.rmSync('a folder')).toThrow('EISDIR')
    expect([calls, clock]).toEqual([{ rename: 1, copy: 1, rm: 1 }, 0])
    expect(() => fake.rmSync('held')).toThrow('EBUSY')
    expect(clock).toBeGreaterThanOrEqual(1000)
    expect(clock).toBeLessThan(1300)
    expect(calls.rm).toBeGreaterThan(5)
  })
  it('leaves the work of the three to the system: real files are copied, renamed and removed through the shield', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-'))
    try {
      const real = WinFs.shield({ renameSync: fs.renameSync, copyFileSync: fs.copyFileSync, rmSync: fs.rmSync })
      const at = (name: string) => path.join(dir, name)
      fs.writeFileSync(at('a'), 'one')
      fs.writeFileSync(at('b'), 'two')
      real.copyFileSync(at('a'), at('b'))
      expect(fs.readFileSync(at('b'), 'utf8')).toBe('one')
      expect(() => real.copyFileSync(at('a'), at('b'), fs.constants.COPYFILE_EXCL)).toThrow(/EEXIST/)
      real.renameSync(at('b'), at('c'))
      expect([fs.existsSync(at('b')), fs.readFileSync(at('c'), 'utf8')]).toEqual([false, 'one'])
      real.rmSync(at('c'), { force: true })
      real.rmSync(at('c'), { force: true })
      expect(() => real.rmSync(at('c'))).toThrow(/ENOENT/)
      fs.mkdirSync(at('deep/er'), { recursive: true })
      fs.writeFileSync(at('deep/er/file'), 'x')
      expect(() => real.rmSync(at('deep'))).toThrow()
      real.rmSync(at('deep'), { recursive: true, force: true })
      expect(fs.readdirSync(dir)).toEqual(['a'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
  it('changes nothing and sets nothing on a machine that is not Windows', () => {
    const env: Record<string, string> = {}
    expect(WinFs.install('linux', env)).toMatch(/^not Windows/)
    expect(WinFs.install('darwin', env)).toMatch(/^not Windows/)
    expect(env).toEqual({})
    if (process.platform !== 'win32') expect(process.env.NODE_OPTIONS ?? '').not.toContain('handoff-win-fs')
  })
})

describe('the lines the tool names', () => {
  const FILM = 'C:\\render\\snow-globe-4k\\film\\tools\\handoff.mjs'
  const PROGRAMS = 'C:\\render\\snow-globe-4k\\programs'
  it('begin with the word node and the whole path of the tool, so that a line runs from any folder', () => {
    expect(L.linePrefix({ node: 'C:\\Program Files\\nodejs\\node.exe', tool: FILM, programs: PROGRAMS, win: true })).toBe(`node ${FILM}`)
    expect(L.linePrefix({ node: 'D:\\node\\node.exe', tool: FILM, programs: PROGRAMS, win: true })).toBe(`node ${FILM}`)
    expect(L.linePrefix({ node: '/usr/bin/node', tool: '/r/film/tools/handoff.mjs' })).toBe('node /r/film/tools/handoff.mjs')
    expect(L.linePrefix({ node: '/r/programs2/node', tool: '/r/film/tools/handoff.mjs', programs: '/r/programs' })).toBe('node /r/film/tools/handoff.mjs')
  })
  it('begin with the node that runs the tool where that node lies under the folder programs of the render', () => {
    expect(L.linePrefix({ node: `${PROGRAMS}\\node\\node.exe`, tool: FILM, programs: PROGRAMS, win: true })).toBe(`${PROGRAMS}\\node\\node.exe ${FILM}`)
    expect(L.linePrefix({ node: '/r/programs/node/bin/node', tool: '/r/film/tools/handoff.mjs', programs: '/r/programs' })).toBe('/r/programs/node/bin/node /r/film/tools/handoff.mjs')
  })
  it('put a path with a blank in quotes, and on Windows the call sign before a quoted program', () => {
    expect(L.lineWord('C:\\a b\\c')).toBe('"C:\\a b\\c"')
    expect(L.lineWord('C:\\ab\\c')).toBe('C:\\ab\\c')
    expect(L.linePrefix({ node: 'C:\\my render\\programs\\node\\node.exe', tool: 'C:\\my render\\film\\tools\\handoff.mjs', programs: 'C:\\my render\\programs', win: true })).toBe('& "C:\\my render\\programs\\node\\node.exe" "C:\\my render\\film\\tools\\handoff.mjs"')
    expect(L.linePrefix({ node: '/usr/bin/node', tool: '/my render/film/tools/handoff.mjs', programs: '/my render/programs' })).toBe('node "/my render/film/tools/handoff.mjs"')
  })
  it('no sentence of the tool names a line that leans on the folder the terminal stands in', () => {
    for (const f of fs.readdirSync(rel('tools', 'lib')).filter((n) => /^handoff.*\.mjs$/.test(n)).map((n) => `tools/lib/${n}`).concat('tools/handoff.mjs')) {
      const code = fs.readFileSync(rel(f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      for (const l of code) expect(l, f).not.toContain('node tools/handoff.mjs')
    }
  })
  it('a missing program is never installed for the whole machine, by the tool or by a line it names', () => {
    for (const tool of ['chrome', 'git', 'node', 'ffmpeg', 'ffprobe']) expect(L.missingProgram(tool), tool).not.toMatch(/winget|choco|brew |apt |sudo|setup\.exe/i)
    expect(L.missingProgram('chrome')).toContain('Write an entry that Chrome is missing and wait for a Builder entry')
    expect(L.missingProgram('git')).toContain('Write an entry with this report and wait for a Builder entry')
    expect(L.missingProgram('node')).toContain(`under "${L.NODE_SECTION}"`)
    expect(L.missingProgram('ffmpeg')).toContain(`RENDER-ON-YOUR-PC.md names, under "${L.PROGRAMS_SECTION}"`)
    for (const tool of ['node', 'ffmpeg']) expect(L.missingProgram(tool)).toContain('without administrator rights')
  })
})

describe('the tool on the command line', () => {
  const tool = rel('tools', 'handoff.mjs')
  const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [tool, ...args], { cwd: rel(), encoding: 'utf8', env: { ...process.env, HANDOFF_TEST: '', ...env } })
  it('refuses a word or a switch it does not know, with FAIL as its last line and exit code 1', () => {
    const lines: [string[], RegExp][] = [
      [['render', '--force'], /^FAIL: render does not know --force\. The lines of this tool: pin --expect /],
      [['test', '--samples', '2'], /^FAIL: test does not know --samples\./],
      [[], /^FAIL: no word was given\./],
      [['help'], /^FAIL: help is no word of this tool\./],
      [['pin'], /^FAIL: pin is followed by --expect and the 40 characters of the pin\./],
      [['approve', 'upload', '--relay', 'x'], /^FAIL: approve is followed by render or send\./],
      [['status', '--relay', 'x'], /^FAIL: status does not know --relay\./],
      [['deliver'], /^FAIL: deliver is no word of this tool\./],
    ]
    for (const [args, last] of lines) {
      const r = run(args)
      expect(r.status, args.join(' ')).toBe(1)
      expect(r.stdout.trim().split('\n').at(-1), args.join(' ')).toMatch(last)
    }
  })
  it('pin ends with FAIL and code 1 on a pin that is not this head, and names what differs in one line', () => {
    const r = run(['pin', '--expect', 'f'.repeat(40)])
    expect(r.status).toBe(1)
    const last = r.stdout.trim().split('\n').at(-1) ?? ''
    expect(last).toMatch(/^FAIL: /)
    expect(last).toContain('f'.repeat(40))
  })
  it('refuses a test switch it does not know', () => {
    const r = run(['doctor'], { HANDOFF_TEST: 'released' })
    expect(r.status).toBe(1)
    expect(r.stdout.trim().split('\n').at(-1)).toMatch(/^FAIL: HANDOFF_TEST holds released/)
  })
  it('never starts npm, npx or a .cmd by a bare name, and never calls which, ldd, df, cp, rm or bash', () => {
    for (const f of ['tools/handoff.mjs', 'tools/lib/handoff.mjs', 'tools/lib/handoff-work.mjs', 'tools/lib/handoff-machine.mjs', 'tools/lib/handoff-render.mjs', 'tools/lib/handoff-film.mjs', 'tools/lib/handoff-run.mjs', 'tools/lib/handoff-processes.mjs', 'tools/lib/handoff-approve.mjs', 'tools/lib/handoff-win-fs.mjs']) {
      const text = fs.readFileSync(rel(f), 'utf8')
      const calls = [...text.matchAll(/\b(?:spawn|spawnSync|execFile|execFileSync|execSync|exec)\(\s*(['"`])([^'"`]+)\1/g)].map((m) => m[2])
      for (const c of calls) expect(['git', 'ffmpeg', 'ffprobe', 'sysctl', 'sw_vers', 'system_profiler', 'pmset', 'caffeinate', 'pkill', 'pgrep', 'ps'], `${f} starts ${c}`).toContain(path.posix.basename(c))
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

