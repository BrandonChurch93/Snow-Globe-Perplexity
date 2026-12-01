import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { fromThree, writeGlb } from '../../tools/lib/glb.mjs'
import { rel } from '../../tools/lib/paths.mjs'
import { blurWrap, loadSource, luma, normalsOf, readPicture, seamless, toBytes, writePng } from './source.mjs'
import { KNOT, turnBack, underKnot } from './turn.mjs'

const TAU = Math.PI * 2
const AROUND = 144
const FOOT = { from: -1.5, to: 6, around: 208, lanes: 432, sparse: 5, proud: [0.3, 1], ease: 8, hollow: 0.42, hollowRad: 0.36, hollowMm: [0.5, 2.2] }
const MAP_PX = 2048
const STRANDS = { across: 9, fine: 23, crack: 0.1, dark: 0.2, sway: 0.22, bend: 0.3, hue: 0.62, streakPx: 110, streak: 0.7 }
const lerp = (a, b, t) => a + (b - a) * t

const [T] = await loadSource(['/src/miniature/trunk.ts'])
const S = T.trunkShape
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

const boughs = T.limbs.filter((l) => l.kind !== 'stem')
const tubes = boughs.map((limb, i) => ({ limb, n: i + 1 })).filter((t) => t.limb.kind !== 'root')
const boughSolid = T.chainSolid(boughs.map((l) => ({ points: l.local, radii: l.radii })))
const limbSolid = T.chainSolid(tubes.map((t) => ({ points: t.limb.local, radii: t.limb.radii })))
const stemSolid = T.chainSolid(T.limbs.filter((l) => l.kind === 'stem').map((l) => ({ points: l.local, radii: l.radii })))

function finish(pos, uv, col, index, rows, row) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const n = g.getAttribute('normal')
  for (let k = 0; k < rows; k++) {
    const a = k * row
    const b = a + row - 1
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
    n.setXYZ(a, v.x, v.y, v.z)
    n.setXYZ(b, v.x, v.y, v.z)
  }
  return g
}

function spread(hs) {
  const m = 1440
  let soft = Float64Array.from({ length: m }, (_, i) => smooth(FOOT.proud[0], FOOT.proud[1], Math.max(...hs.map((h) => T.trunkSkin((i / m) * TAU, h) - T.trunkRadius((i / m) * TAU, h)))))
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float64Array(m)
    for (let i = 0; i < m; i++) {
      let s = 0
      for (let d = -FOOT.ease; d <= FOOT.ease; d++) s += soft[(i + d + m) % m]
      out[i] = s / (2 * FOOT.ease + 1)
    }
    soft = out
  }
  const share = soft.reduce((a, b) => a + b, 0) / m
  const crowd = share > 0 ? (FOOT.around / AROUND - 1) / share : 0
  const weight = soft.map((s) => 1 + crowd * s)
  const total = weight.reduce((a, b) => a + b, 0)
  const angles = new Float64Array(FOOT.around + 1)
  let i = 0
  let below = 0
  for (let j = 1; j < FOOT.around; j++) {
    const want = (j / FOOT.around) * total
    while (below + weight[i] < want) below += weight[i++]
    angles[j] = ((i + (want - below) / weight[i]) / m) * TAU
  }
  angles[FOOT.around] = TAU
  return { angles, share, crowd }
}

function column() {
  const full = []
  for (let h = S.deep; h < S.fork + 1.4; h += 0.19) full.push(h)
  for (let h = full[full.length - 1] + 0.8; h < S.top - 0.4; h += 0.85) full.push(h)
  full.push(S.top)
  const marks = []
  let v = 0
  let last = null
  for (const h of full) {
    const mean = T.trunkRadius(1.1, h)
    if (last) v += Math.hypot(h - last.h, mean - last.mean)
    last = { h, mean }
    marks.push(v)
  }
  const first = full.findIndex((h) => h >= FOOT.from)
  const rows = full.map((h, k) => ({ h, k, v: marks[k], dense: h >= FOOT.from && h <= FOOT.to })).filter((r) => r.k >= first - 1 || r.k % FOOT.sparse === 0)
  const join = rows.findIndex((r) => r.h >= S.rise)
  const even = Float64Array.from({ length: AROUND + 1 }, (_, j) => (j / AROUND) * TAU)
  const crowded = spread(rows.filter((r) => r.dense).map((r) => r.h))
  const angles = rows.map((r) => (r.dense ? crowded.angles : even))
  const starts = []
  let count = 0
  for (const ring of angles) {
    starts.push(count)
    count += ring.length
  }
  const lanes = FOOT.lanes
  const lane = rows.map((r, k) => (k <= join ? Float64Array.from({ length: lanes }, (_, i) => T.trunkSkin((i / lanes) * TAU - T.trunkTwist(r.h), r.h)) : null))
  const run = rows.map((_, k) => (k <= join ? new Float64Array(lanes) : null))
  for (let k = join - 1; k >= 0; k--) for (let i = 0; i < lanes; i++) run[k][i] = run[k + 1][i] + Math.hypot(rows[k + 1].h - rows[k].h, lane[k + 1][i] - lane[k][i])
  const along = (k, a) => {
    if (k >= join) return rows[k].v
    const f = ((((a / TAU) % 1) + 1) % 1) * lanes
    const i = Math.floor(f) % lanes
    return rows[join].v - lerp(run[k][i], run[k][(i + 1) % lanes], f - Math.floor(f))
  }
  const reach = Math.round((FOOT.hollowRad / TAU) * lanes)
  const pos = []
  const uv = []
  const col = []
  const index = []
  for (let k = 0; k < rows.length; k++) {
    const h = rows[k].h
    const ring = angles[k]
    const [ax, az] = T.trunkAxis(h)
    const twist = T.trunkTwist(h)
    for (let j = 0; j < ring.length; j++) {
      const phi = ring[j]
      const r = T.trunkSkin(phi, h)
      const x = ax + Math.cos(phi) * r
      const z = az + Math.sin(phi) * r
      pos.push(x, h, z)
      uv.push(((phi + twist) / TAU) * S.barkAround, along(k, phi + twist) / S.barkMm)
      const ridge = T.trunkRidge(phi, h)
      const near = k < join ? limbSolid(x, h, z) : boughSolid(x, h, z)
      const crotch = h > 4 ? smooth(-0.1, 1.3, near) : 1
      const low = 0.8 + 0.2 * smooth(-1, 5, h)
      let rim = r
      if (k < join) {
        const c = Math.round(((phi + twist) / TAU) * lanes)
        for (let d = -reach; d <= reach; d++) rim = Math.max(rim, lane[k][(((c + d) % lanes) + lanes) % lanes])
      }
      const hollow = 1 - FOOT.hollow * smooth(FOOT.hollowMm[0], FOOT.hollowMm[1], rim - r) * smooth(S.rise - 0.5, S.rise - 2, h)
      const shade = (0.42 + 0.58 * Math.pow(smooth(0.05, 0.9, ridge), 1.4)) * (0.4 + 0.6 * crotch) * low * hollow
      const warm = 0.94 + 0.12 * hash(Math.round(((phi + twist) / TAU) * 11) + 7)
      col.push(shade * warm, shade * (0.98 + 0.04 * hash(rows[k].k * 0.37)), shade * (2 - warm) * 0.98)
    }
  }
  for (let k = 0; k < rows.length - 1; k++) {
    const lower = angles[k]
    const upper = angles[k + 1]
    let i = 0
    let j = 0
    while (i < lower.length - 1 || j < upper.length - 1) {
      const a = starts[k] + i
      const b = starts[k + 1] + j
      const nextLower = i < lower.length - 1 ? lower[i + 1] : Infinity
      const nextUpper = j < upper.length - 1 ? upper[j + 1] : Infinity
      if (nextLower <= nextUpper) {
        index.push(a, b, a + 1)
        i++
      } else {
        index.push(a, b, b + 1)
        j++
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const nor = g.getAttribute('normal')
  for (let k = 0; k < rows.length; k++) {
    const a = starts[k]
    const b = a + angles[k].length - 1
    const w = new THREE.Vector3(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize()
    nor.setXYZ(a, w.x, w.y, w.z)
    nor.setXYZ(b, w.x, w.y, w.z)
  }
  return { geometry: g, rows: rows.length, dense: rows.filter((r) => r.dense).length, share: crowded.share, crowd: crowded.crowd, triangles: index.length / 3 }
}

function tube(limb, n) {
  const sides = limb.kind === 'limb' ? 14 : limb.kind === 'root' ? 10 : 5
  const pts = limb.local.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
  const count = pts.length
  const row = sides + 1
  const pos = []
  const uv = []
  const col = []
  const index = []
  const tangent = (i) => pts[Math.min(count - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize()
  let t = tangent(0)
  let nrm = new THREE.Vector3(1, 0, 0)
  if (Math.abs(t.x) > 0.9) nrm.set(0, 0, 1)
  nrm.sub(t.clone().multiplyScalar(nrm.dot(t))).normalize()
  let along = hash(n * 3.1) * 4
  const tint = 0.9 + 0.2 * hash(n * 1.7 + 2)
  const flutes = limb.kind === 'twig' ? 0 : 5
  for (let i = 0; i <= count; i++) {
    const k = Math.min(i, count - 1)
    const tk = tangent(k)
    nrm.sub(tk.clone().multiplyScalar(nrm.dot(tk))).normalize()
    t = tk
    const bin = new THREE.Vector3().crossVectors(t, nrm)
    if (i > 0 && i < count) along += pts[k].distanceTo(pts[k - 1])
    const r = i === count ? 0.03 : limb.radii[k] * (1 + 0.1 * Math.sin(along * 1.9 + n))
    const c = pts[k].clone()
    if (i === count) c.add(t.clone().multiplyScalar(0.15))
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU
      const plate = Math.sin(along * 1.15 + 2.2 * Math.sin(2 * a + n) + 1.1 * Math.sin(5 * a + 0.7 * along))
      const ridge = flutes ? Math.pow(Math.abs(Math.sin(flutes * 0.5 * a + along * 0.12 + n)), 0.6) * (0.5 + 0.5 * (1 - Math.exp(-(plate * plate) / 0.12))) : 0.7
      const rr = r * (1 + 0.12 * (ridge - 0.66))
      const p = c.clone().add(nrm.clone().multiplyScalar(Math.cos(a) * rr)).add(bin.clone().multiplyScalar(Math.sin(a) * rr))
      pos.push(p.x, p.y, p.z)
      uv.push(j / sides + n * 0.37, along / S.barkMm)
      const stem = limb.kind === 'twig' ? 1 : smooth(-0.3, 1.1, stemSolid(p.x, p.y, p.z))
      const shade = (0.5 + 0.5 * Math.pow(smooth(0.1, 0.8, ridge), 1.3)) * (0.4 + 0.6 * stem) * tint * (limb.kind === 'twig' ? 0.8 : 1)
      col.push(shade, shade * 0.99, shade * 0.97)
    }
  }
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * row + j
      const b = a + row
      index.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  return finish(pos, uv, col, index, count + 1, row)
}

async function barkMaps() {
  const src = await readPicture(rel('assets-src', 'trunk', 'bark-take1.png'), MAP_PX)
  const img = seamless(src, 0.1)
  const { w, h } = img
  const l = luma(img)
  const wide = blurWrap(l, w, h, Math.round(w / 14))
  const streak = (src) => {
    const n = STRANDS.streakPx
    const k = 2 * n + 1
    let a = src
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float32Array(a.length)
      for (let x = 0; x < w; x++) {
        let s = 0
        for (let i = -n; i <= n; i++) s += a[((i + h) % h) * w + x]
        for (let y = 0; y < h; y++) {
          out[y * w + x] = s / k
          s += a[((y + n + 1) % h) * w + x] - a[((y - n + h) % h) * w + x]
        }
      }
      a = out
    }
    return a
  }
  const lanes = [0, 1, 2].map((c) => streak(Float32Array.from({ length: w * h }, (_, i) => img.px[i * 3 + c])))
  const long = streak(l)
  const colour = new Float32Array(img.px.length)
  const height = new Float32Array(w * h)
  const seedsOf = (n, salt) => Array.from({ length: n }, (_, cx) => [cx + 0.12 + 0.76 * hash(cx * 7.3 + salt), hash(cx * 11.7 + salt + 2)])
  const coarse = seedsOf(STRANDS.across, 1)
  const thin = seedsOf(STRANDS.fine, 5)
  const strand = (px, list) => {
    const n = list.length
    const cx = Math.floor(px)
    let f1 = 9
    let f2 = 9
    let tone = 0
    for (let ox = -1; ox <= 1; ox++) {
      const sx = (((cx + ox) % n) + n) % n
      const d = Math.abs(list[sx][0] - sx + cx + ox - px)
      if (d < f1) {
        f2 = f1
        f1 = d
        tone = list[sx][1]
      } else if (d < f2) f2 = d
    }
    return [f2 - f1, tone]
  }
  const wrapTo = (v, n) => ((v % n) + n) % n
  for (let i = 0; i < w * h; i++) {
    const grain = lerp(l[i], long[i], STRANDS.streak) / Math.max(wide[i], 0.05)
    const x = (i % w) / w
    const y = Math.floor(i / w) / h
    const bend = STRANDS.bend * (Math.sin(TAU * y + 1.3) + 0.5 * Math.sin(TAU * (2 * y + x) + 0.4) + 0.25 * Math.sin(TAU * (3 * y - 2 * x) + 2.2))
    const [gap, tone] = strand(wrapTo(x * STRANDS.across + STRANDS.sway * (grain - 1) + bend, STRANDS.across), coarse)
    const [gapFine] = strand(wrapTo(x * STRANDS.fine + 2 * STRANDS.sway * (grain - 1) + (bend * STRANDS.fine) / STRANDS.across, STRANDS.fine), thin)
    const whole = smooth(0.02, STRANDS.crack, gap)
    const round = 1 - Math.pow(1 - Math.min(1, gap / 0.7), 2)
    const fibre = smooth(0.03, 0.22, gapFine)
    const flat = 0.3 / Math.max(wide[i], 0.05)
    const k = (0.44 + 0.56 * flat) * Math.pow(grain, 0.2) * (STRANDS.dark + (1 - STRANDS.dark) * whole) * (0.84 + 0.3 * tone) * (0.62 + 0.38 * fibre)
    const r = Math.pow(lerp(img.px[i * 3], lanes[0][i], STRANDS.streak) * k, 0.92) * 1.08
    const g = Math.pow(lerp(img.px[i * 3 + 1], lanes[1][i], STRANDS.streak) * k, 0.92) * 1.02
    const b = Math.pow(lerp(img.px[i * 3 + 2], lanes[2][i], STRANDS.streak) * k, 0.92) * 0.9
    const grey = 0.3 * r + 0.6 * g + 0.1 * b
    colour[i * 3] = lerp(grey, r, STRANDS.hue + 0.2 * tone)
    colour[i * 3 + 1] = lerp(grey, g, STRANDS.hue + 0.2 * tone)
    colour[i * 3 + 2] = lerp(grey, b, STRANDS.hue + 0.2 * tone)
    height[i] = 0.45 * grain + 0.6 * whole + 0.5 * round + 0.3 * tone + 0.25 * fibre
  }
  const soft = blurWrap(height, w, h, 2)
  const fine = blurWrap(height, w, h, 1)
  for (let i = 0; i < w * h; i++) height[i] = 0.7 * soft[i] + 0.3 * fine[i]
  await writePng(rel('assets-full', 'shared', 'trunk-bark.srgb.tile.w1024.png'), toBytes(colour), w, h, 3, MAP_PX)
  await writePng(rel('assets-full', 'shared', 'trunk-bark-n.lin.tile.w1024.png'), normalsOf(height, w, h, 5.5), w, h, 3, MAP_PX)
}

const stem = column()
const parts = [stem.geometry, ...tubes.map((t) => tube(t.limb, t.n))]
const merged = mergeGeometries(parts)
const triangles = merged.index.count / 3
const TURN = { from: 12, to: 0, step: 0.02, around: 1440, most: 0.05 }
const BARKED = { from: S.rise, most: 0.44, knot: 0.54 }
const down = (from) => Array.from({ length: Math.round((from - TURN.to) / TURN.step) + 1 }, (_, k) => from - k * TURN.step)
const form = turnBack(T.trunkForm, down(TURN.from), TURN.around)
const back = form.back
if (back > TURN.most) throw new Error(`the foot turns back toward the axis by ${back.toFixed(3)} mm on the way down, more than ${TURN.most} mm`)
if (T.trunkRidge(KNOT.phi, KNOT.h) > 0.1) throw new Error(`${KNOT.name} is let pass at ${KNOT.h} mm, and the stem has no knot there`)
const barked = turnBack(T.trunkSkin, down(BARKED.from), TURN.around, underKnot)
if (barked.back > BARKED.most) throw new Error(`with its bark the foot turns back toward the axis by ${barked.back.toFixed(3)} mm at ${barked.deg.toFixed(1)} degrees on the way down from ${BARKED.from} mm, more than ${BARKED.most} mm, and not under ${KNOT.name}`)
if (barked.passed > BARKED.knot) throw new Error(`under ${KNOT.name} the foot turns back toward the axis by ${barked.passed.toFixed(3)} mm, more than the ${BARKED.knot} mm that knot is let pass with`)
writeGlb(rel('assets-full', 'shared', 'trunk-wood.glb'), [fromThree('trunk', merged, { triangles })])
await barkMaps()
const at = merged.getAttribute('position')
let out = 0
let close = 0
for (let i = 0; i < at.count; i++) {
  const q = T.placePoint([at.getX(i), at.getY(i), at.getZ(i)])
  const d = T.trunkSolid(q[0], q[1], q[2])
  out = Math.max(out, d)
  if (d > -0.5) close++
}
console.log(`trunk: ${triangles} triangles in ${parts.length} pieces (${T.limbs.length} chains), the stem ${stem.triangles} in ${stem.rows} rows, ${stem.dense} of them ${FOOT.around} round at the foot set up to ${(1 + stem.crowd).toFixed(2)} times as close on the roots as between them, bark maps ${MAP_PX} px; no vertex lies more than ${out.toFixed(2)} mm outside the solid, ${((100 * close) / at.count).toFixed(1)}% lie on it or less than 0.5 mm under it; without its bark the skin turns back toward the axis by no more than ${back.toFixed(3)} mm on the way down from ${TURN.from} mm to the ground, in ${TURN.around} directions round the stem; with its bark, from ${BARKED.from} mm down, by no more than ${barked.back.toFixed(3)} mm (at ${barked.deg.toFixed(1)} degrees, ${BARKED.most} mm let), and by ${barked.passed.toFixed(3)} mm under ${KNOT.name}, which alone is let pass, up to ${BARKED.knot} mm`)
