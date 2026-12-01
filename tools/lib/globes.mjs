import sharp from 'sharp'
import { loadConfig } from './paths.mjs'

// Several globes in one picture (order 450, a trial). The page draws each globe by itself from the one camera of the
// whole picture (src/capture/globes.ts); here the camera is worked out, each globe's part of the picture is found, and
// the pictures are laid together.

const cfg = loadConfig()
const RAD = Math.PI / 180

export const SPHERE_RADIUS_MM = cfg.globe.sphereDiameterMm / 2
export const SPHERE_CENTRE_MM = cfg.globe.baseHeightMm - cfg.globe.collarDepthMm + SPHERE_RADIUS_MM
export const BASE_HALF_MM = cfg.globe.baseDiameterMm / 2
export const BASE_HEIGHT_MM = cfg.globe.baseHeightMm

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** The camera's own axes: where it looks, its right and its up. It is never rolled. */
export function axes(camera) {
  const forward = unit(sub(camera.aim, camera.position))
  const right = unit(cross(forward, [0, 1, 0]))
  return { forward, right, up: cross(right, forward) }
}

export const depthOf = (camera, point) => dot(sub(point, camera.position), axes(camera).forward)

/**
 * The camera of a picture, as the page takes it. A layout gives where it stands and looks, or an aim with a turn, a tilt
 * and a distance, as the page's own cameras are written. Its focus is a depth in mm, a globe of the layout by its number
 * (the middle of its ball), or the aim.
 */
export function cameraOf(spec, globes = []) {
  let position = spec.position
  if (!position) {
    const yaw = (spec.yawDeg ?? 0) * RAD
    const pitch = (spec.pitchDeg ?? 0) * RAD
    position = [spec.aim[0] + Math.sin(yaw) * Math.cos(pitch) * spec.distanceMm, spec.aim[1] + Math.sin(pitch) * spec.distanceMm, spec.aim[2] + Math.cos(yaw) * Math.cos(pitch) * spec.distanceMm]
  }
  const camera = { position: [...position], aim: [...spec.aim], fovDeg: spec.fovDeg, focusMm: 0, apertureMm: spec.apertureMm ?? 0 }
  const focus = spec.focus
  if (typeof focus === 'number') camera.focusMm = focus
  else if (focus && focus.globe !== undefined) {
    const g = globes[focus.globe]
    if (!g) throw new Error(`the focus names globe ${focus.globe}, and the layout has ${globes.length}`)
    camera.focusMm = depthOf(camera, [g.at[0], SPHERE_CENTRE_MM, g.at[1]]) + (focus.shiftMm ?? 0)
  } else camera.focusMm = depthOf(camera, camera.aim) + (focus?.shiftMm ?? 0)
  return camera
}

export function mixCamera(a, b, t) {
  const m = (x, y) => x + (y - x) * t
  return { position: a.position.map((v, i) => m(v, b.position[i])), aim: a.aim.map((v, i) => m(v, b.aim[i])), fovDeg: m(a.fovDeg, b.fovDeg), focusMm: m(a.focusMm, b.focusMm), apertureMm: m(a.apertureMm, b.apertureMm) }
}

/** A point of the room on the picture: across and down in pixels, and its depth along the camera's axis. */
export function projector(camera, width, height) {
  const { forward, right, up } = axes(camera)
  const focal = height / 2 / Math.tan((camera.fovDeg * RAD) / 2)
  const project = (p) => {
    const v = sub(p, camera.position)
    const depth = dot(v, forward)
    return [width / 2 + (focal * dot(v, right)) / depth, height / 2 - (focal * dot(v, up)) / depth, depth]
  }
  return { focal, project }
}

/** How far the lens spreads a point at a depth, in pixels: the lens the page's samples stand on, not the far field it paints. */
export const lensBlurPx = (camera, focal, depth) => (camera.apertureMm * Math.abs(depth / camera.focusMm - 1) * focal) / depth

/**
 * A globe's figure on the picture: its ball and its base, and the same again mirrored in the table under its foot.
 * Given as a function that answers the distance of a pixel from the figure, under 0 inside it.
 */
export function figureOf(globe, camera, width, height) {
  const { focal, project } = projector(camera, width, height)
  const [x, z] = globe.at
  const centre = project([x, SPHERE_CENTRE_MM, z])
  const foot = project([x, 0, z])
  const lip = project([x, BASE_HEIGHT_MM, z])
  const scale = focal / foot[2]
  const radius = SPHERE_RADIUS_MM * (focal / centre[2])
  const half = BASE_HALF_MM * scale
  const mirror = project([x, -SPHERE_CENTRE_MM, z])
  const under = project([x, -BASE_HEIGHT_MM, z])
  const ball = (cx, cy) => (px, py) => Math.hypot(px - cx, py - cy) - radius
  const block = (cx, top, bottom) => (px, py) => {
    const dx = Math.abs(px - cx) - half
    const dy = Math.abs(py - (top + bottom) / 2) - Math.abs(bottom - top) / 2
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0)
  }
  const parts = [ball(centre[0], centre[1]), block(foot[0], lip[1], foot[1]), ball(mirror[0], mirror[1]), block(foot[0], foot[1], under[1])]
  return {
    centre,
    foot,
    radius,
    scale,
    depth: centre[2],
    before: Math.min(centre[2], foot[2], lip[2], mirror[2], under[2]),
    blurPx: lensBlurPx(camera, focal, centre[2]),
    distance: (px, py) => Math.min(parts[0](px, py), parts[1](px, py), parts[2](px, py), parts[3](px, py)),
  }
}

/**
 * Each globe's share of every pixel: the nearer a pixel is to a globe's figure, the more of it is that globe's picture,
 * and in the dark between two figures the two pass into one another over `softness` of a ball's radius. The shares of a
 * pixel sum to 1. Every picture shows the same room from the same camera, so what passes there is only a season's light
 * on the table and the wall and what a globe lays round its foot.
 */
export function shares(figures, width, height, softness = 0.4) {
  const n = figures.length
  const out = figures.map(() => new Float32Array(width * height))
  const tau = figures.map((f) => Math.max(2, softness * f.radius))
  const claim = new Float64Array(n)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let top = -Infinity
      for (let k = 0; k < n; k++) {
        claim[k] = -figures[k].distance(x + 0.5, y + 0.5) / tau[k]
        if (claim[k] > top) top = claim[k]
      }
      let sum = 0
      for (let k = 0; k < n; k++) sum += claim[k] = Math.exp(claim[k] - top)
      const i = y * width + x
      for (let k = 0; k < n; k++) out[k][i] = claim[k] / sum
    }
  }
  return out
}

/** A picture's bytes as floats from 0 to 1, three to a pixel. */
export function toFloat(rgb) {
  const out = new Float32Array(rgb.length)
  for (let i = 0; i < rgb.length; i++) out[i] = rgb[i] / 255
  return out
}

export function toBytes(f) {
  const out = Buffer.alloc(f.length)
  for (let i = 0; i < f.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255)))
  return out
}

/** Three passes of a running mean, across and down: close to a round soft blur of this radius, and quick. */
export function blur1(src, width, height, radius) {
  if (!Number.isFinite(radius)) throw new Error(`a blur's radius is a finite number of px, and this one is ${radius}`)
  if (radius < 0.5) return src
  const r = Math.min(Math.max(width, height), Math.max(1, Math.round(radius / 1.7)))
  let a = Float32Array.from(src)
  let b = new Float32Array(src.length)
  const pass = (from, to, count, step, lines, lineStep) => {
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep
      let sum = 0
      for (let i = -r; i <= r; i++) sum += from[base + Math.min(count - 1, Math.max(0, i)) * step]
      for (let i = 0; i < count; i++) {
        to[base + i * step] = sum / (2 * r + 1)
        sum += from[base + Math.min(count - 1, i + r + 1) * step] - from[base + Math.max(0, i - r) * step]
      }
    }
  }
  for (let p = 0; p < 3; p++) {
    pass(a, b, width, 1, height, width)
    pass(b, a, height, width, width, 1)
  }
  return a
}

/**
 * A picture with its globe taken out: what stands behind the globe's body, read from round it. Outside the body it is
 * the picture itself. Inside, the colours round the body are drawn inward and evened, which is right where the ground
 * behind a body is the soft dark of the room and no more than a guess where it is not; it weighs only in the thin band
 * where a body's edge is soft (`layer`).
 */
export function plateOf(picture, cover, width, height) {
  const q = 4
  const w = Math.ceil(width / q)
  const h = Math.ceil(height / q)
  const known = new Uint8Array(w * h)
  const small = new Float32Array(w * h * 3)
  const weight = new Float32Array(w * h)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (cover[i] > 0.002) continue
      const j = Math.floor(y / q) * w + Math.floor(x / q)
      weight[j] += 1
      for (let c = 0; c < 3; c++) small[j * 3 + c] += picture[i * 3 + c]
    }
  }
  let open = 0
  for (let j = 0; j < w * h; j++) {
    if (weight[j] >= q * q) {
      known[j] = 1
      for (let c = 0; c < 3; c++) small[j * 3 + c] /= weight[j]
    } else {
      open++
      for (let c = 0; c < 3; c++) small[j * 3 + c] = 0
    }
  }
  const filled = Uint8Array.from(known)
  while (open > 0) {
    const next = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const j = y * w + x
        if (filled[j]) continue
        let n = 0
        const sum = [0, 0, 0]
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h || !filled[yy * w + xx]) continue
            n++
            for (let c = 0; c < 3; c++) sum[c] += small[(yy * w + xx) * 3 + c]
          }
        }
        if (n) next.push([j, sum[0] / n, sum[1] / n, sum[2] / n])
      }
    }
    if (!next.length) break
    for (const [j, r, g, b] of next) {
      filled[j] = 1
      small[j * 3] = r
      small[j * 3 + 1] = g
      small[j * 3 + 2] = b
    }
    open -= next.length
  }
  for (let pass = 0; pass < 120; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const j = y * w + x
        if (known[j]) continue
        for (let c = 0; c < 3; c++) {
          const l = small[(y * w + Math.max(0, x - 1)) * 3 + c]
          const r = small[(y * w + Math.min(w - 1, x + 1)) * 3 + c]
          const u = small[(Math.max(0, y - 1) * w + x) * 3 + c]
          const d = small[(Math.min(h - 1, y + 1) * w + x) * 3 + c]
          small[j * 3 + c] = (l + r + u + d) / 4
        }
      }
    }
  }
  const out = Float32Array.from(picture)
  for (let y = 0; y < height; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) / q - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(h - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (cover[i] <= 0.002) continue
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) / q - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(w - 1, x0 + 1)
      const tx = fx - x0
      for (let c = 0; c < 3; c++) {
        const a = small[(y0 * w + x0) * 3 + c] * (1 - tx) + small[(y0 * w + x1) * 3 + c] * tx
        const b = small[(y1 * w + x0) * 3 + c] * (1 - tx) + small[(y1 * w + x1) * 3 + c] * tx
        out[i * 3 + c] = a * (1 - ty) + b * ty
      }
    }
  }
  return out
}

/**
 * The room's wide light, made one for all the pictures. Under the cover of a change a globe's glow lies on the whole of
 * its own picture, and laid together by the shares the parts would stand as bands. So the wide light of each picture is
 * taken off it (the picture without its own globe's neighbourhood, blurred over two ball's radii), and the wide light of
 * all pictures is put in its place, each the more the nearer its globe stands. What is small, and what lies near a globe,
 * stays that picture's own. Where the pictures show one room in one light, as at rest, next to nothing changes.
 */
export function evened(plates, figures, width, height) {
  const n = plates.length
  const q = Math.max(2, Math.round(Math.min(...figures.map((f) => f.radius)) / 15))
  const w = Math.ceil(width / q)
  const h = Math.ceil(height / q)
  const wide = figures.map(() => new Float32Array(w * h * 3))
  const near = figures.map(() => new Float32Array(w * h))
  for (let k = 0; k < n; k++) {
    const f = figures[k]
    const count = new Float32Array(w * h)
    const open = new Float32Array(w * h)
    const sums = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const j = Math.floor(y / q) * w + Math.floor(x / q)
        const d = Math.max(0, f.distance(x + 0.5, y + 0.5)) / f.radius
        count[j] += 1
        near[k][j] += 1 / ((1 + d) * (1 + d))
        if (d < 1.5) continue
        open[j] += 1
        for (let c = 0; c < 3; c++) sums[c][j] += plates[k][(y * width + x) * 3 + c]
      }
    }
    for (let j = 0; j < w * h; j++) {
      near[k][j] /= count[j]
      open[j] /= count[j]
      for (let c = 0; c < 3; c++) sums[c][j] /= count[j]
    }
    const radius = (2 * f.radius) / q
    const weight = blur1(open, w, h, radius)
    for (let c = 0; c < 3; c++) {
      const soft = blur1(sums[c], w, h, radius)
      let all = 0
      let of = 0
      for (let j = 0; j < w * h; j++) {
        all += sums[c][j]
        of += open[j]
      }
      for (let j = 0; j < w * h; j++) wide[k][j * 3 + c] = weight[j] > 1e-3 ? soft[j] / weight[j] : all / Math.max(1, of)
    }
  }
  const change = figures.map(() => new Float32Array(w * h * 3))
  for (let j = 0; j < w * h; j++) {
    let sum = 0
    for (let k = 0; k < n; k++) sum += near[k][j]
    for (let c = 0; c < 3; c++) {
      let one = 0
      for (let k = 0; k < n; k++) one += (near[k][j] / sum) * wide[k][j * 3 + c]
      for (let k = 0; k < n; k++) change[k][j * 3 + c] = one - wide[k][j * 3 + c]
    }
  }
  return plates.map((plate, k) => {
    const out = new Float32Array(plate.length)
    for (let y = 0; y < height; y++) {
      const fy = Math.min(h - 1, Math.max(0, (y + 0.5) / q - 0.5))
      const y0 = Math.floor(fy)
      const y1 = Math.min(h - 1, y0 + 1)
      const ty = fy - y0
      for (let x = 0; x < width; x++) {
        const fx = Math.min(w - 1, Math.max(0, (x + 0.5) / q - 0.5))
        const x0 = Math.floor(fx)
        const x1 = Math.min(w - 1, x0 + 1)
        const tx = fx - x0
        const i = (y * width + x) * 3
        for (let c = 0; c < 3; c++) {
          const a = change[k][(y0 * w + x0) * 3 + c] * (1 - tx) + change[k][(y0 * w + x1) * 3 + c] * tx
          const b = change[k][(y1 * w + x0) * 3 + c] * (1 - tx) + change[k][(y1 * w + x1) * 3 + c] * tx
          out[i + c] = Math.max(0, plate[i + c] + a * (1 - ty) + b * ty)
        }
      }
    }
    return out
  })
}

/**
 * The pictures laid together. `pictures` are floats, three to a pixel; `share` is each globe's share of every pixel;
 * `covers` is, for each globe, how much of every pixel its body covers (or null where no other globe stands behind it on
 * the picture), and `order` runs from the farthest globe to the nearest.
 * First the ground: every picture with its globe taken out, by the shares. Then each body from the farthest to the
 * nearest over what is there: a pixel takes the globe's own picture, and where its body leaves a part of the pixel open,
 * that part takes what stands behind in place of the globe's own ground. Where a globe stands alone in its part the
 * result is its own picture to the bit, whatever the cover and the plate are. With `figures` the room's wide light is
 * made one for all the pictures first (`evened`).
 */
export function layTogether({ pictures, share, covers, order, width, height, figures = null }) {
  const n = pictures.length
  const out = new Float32Array(width * height * 3)
  const plates = pictures.map((p, k) => (covers[k] ? plateOf(p, covers[k], width, height) : p))
  const ground = figures ? evened(plates, figures, width, height) : plates
  for (let i = 0; i < width * height; i++) {
    for (let k = 0; k < n; k++) {
      const s = share[k][i]
      if (s === 0) continue
      for (let c = 0; c < 3; c++) out[i * 3 + c] += s * ground[k][i * 3 + c]
    }
  }
  for (const k of order) {
    const cover = covers[k]
    if (!cover) continue
    const p = pictures[k]
    const plate = plates[k]
    for (let i = 0; i < width * height; i++) {
      const open = 1 - cover[i]
      if (open >= 1) continue
      for (let c = 0; c < 3; c++) out[i * 3 + c] = p[i * 3 + c] + open * (out[i * 3 + c] - plate[i * 3 + c])
    }
  }
  return out
}

/** The parts of a globe's body, by name: the glass and what it holds, and the base. The table, what a season lays on it and the room are not. */
const BODY = /^(glass|liquid|lens|base-|miniature-|glass-dressing-|particle-(?!engine)|light-(?!engine)|veil-|arrival-)/

/** The colours a body's parts have in the picture of the parts, from the page's list of them. */
export const bodyColours = (parts) => parts.filter((p) => BODY.test(p.name)).map((p) => [(p.color >> 16) & 255, (p.color >> 8) & 255, p.color & 255])

export const rgbOf = async (png) => new Uint8Array((await sharp(png).removeAlpha().raw().toBuffer()).buffer)

function softened(picture, width, height, radius) {
  const n = width * height
  const out = new Float32Array(n * 3)
  for (let c = 0; c < 3; c++) {
    const plane = new Float32Array(n)
    for (let i = 0; i < n; i++) plane[i] = picture[i * 3 + c]
    const soft = blur1(plane, width, height, radius)
    for (let i = 0; i < n; i++) out[i * 3 + c] = soft[i]
  }
  return out
}

/** How much of every pixel a globe's body covers, from the picture of the parts: the parts of the body by their colours there. */
function coverOf(ids, body, blurPx, width, height) {
  const cover = new Float32Array(width * height)
  const is = new Set(body.map((c) => (c[0] << 16) | (c[1] << 8) | c[2]))
  for (let i = 0; i < width * height; i++) cover[i] = is.has((ids[i * 3] << 16) | (ids[i * 3 + 1] << 8) | ids[i * 3 + 2]) ? 1 : 0
  return blur1(cover, width, height, Math.max(0.9, blurPx))
}

const nameOf = (g, k) => g.id ?? `${k} (${g.season ?? g.take?.from})`

/** As bytes a value that is no number would be written as black, and nothing would say so. */
export function refuseNoNumber(picture, share, globes, width, what) {
  let none = 0
  let first = -1
  for (let i = 0; i < picture.length; i++) {
    if (Number.isFinite(picture[i])) continue
    if (first < 0) first = i
    none++
  }
  if (!none) return
  const pixel = Math.floor(first / 3)
  let k = 0
  for (let j = 1; j < share.length; j++) if (!(share[j][pixel] <= share[k][pixel])) k = j
  throw new Error(`${what}: ${none} of the ${picture.length} values of the picture laid together are no numbers, the first at pixel ${pixel % width}, ${Math.floor(pixel / width)}, in the part of globe ${nameOf(globes[k], k)}. Nothing is written.`)
}

/**
 * One picture of several globes out of each globe's own, as a png. `globes` gives each globe's place (`at`), `camera` is
 * the one camera of the whole picture as its shutter opens, and `drawn` holds for each globe its picture (`png`), the
 * count of the lens's places it was drawn from (`samples`) and, where the bodies are laid over, the picture of its parts
 * (`parts`) with the colours of the body's parts in it (`body`). The page's lens stands at a few places, and a globe far
 * out of focus shows them as copies of itself: softened by `soften` times half the gap between two copies, they run
 * into one another. `softness` is the joins' width in ball radii, and with `even` the room's wide light is made one.
 * `what` names the frame in a refusal.
 */
export async function laid({ globes, camera, width, height, softness, soften, even, drawn, what = 'a picture of several globes' }) {
  const figures = globes.map((g) => figureOf(g, camera, width, height))
  figures.forEach((f, k) => {
    const numbers = [...f.centre, ...f.foot, f.radius, f.scale, f.blurPx, f.before].every(Number.isFinite)
    if (numbers && f.before > 0) return
    const why = !Number.isFinite(f.before) || f.before > 0 ? 'its figure holds a value that is no number' : f.before < 0 ? `a point of its figure stands ${Number((-f.before).toFixed(1))} mm behind the lens's plane` : "a point of its figure stands on the lens's plane"
    throw new Error(`${what}: globe ${nameOf(globes[k], k)} has no place on the picture, ${why}. Nothing is laid together and nothing is written.`)
  })
  const share = shares(figures, width, height, softness)
  const order = figures.map((_, k) => k).sort((a, b) => figures[b].depth - figures[a].depth)
  const pictures = []
  const covers = []
  for (let k = 0; k < globes.length; k++) {
    const d = drawn[k]
    let picture = toFloat(await rgbOf(d.png))
    const gapPx = figures[k].blurPx * Math.sqrt(Math.PI / Math.max(1, d.samples ?? 1))
    if (soften > 0 && gapPx > 1.5) picture = softened(picture, width, height, (soften * gapPx) / 2)
    pictures.push(picture)
    covers.push(d.parts ? coverOf(await rgbOf(d.parts), d.body, figures[k].blurPx, width, height) : null)
  }
  const out = layTogether({ pictures, share, covers, order, width, height, figures: even ? figures : null })
  refuseNoNumber(out, share, globes, width, what)
  return { png: await sharp(toBytes(out), { raw: { width, height, channels: 3 } }).png({ compressionLevel: 6 }).toBuffer(), figures, share }
}
