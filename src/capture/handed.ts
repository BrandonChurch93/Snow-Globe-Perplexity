import type * as THREE from 'three'

/**
 * One uniform as the scene holds it: its value as plain numbers, the count of meshes whose material holds this very object,
 * and how many of those are drawn (the mesh and everything above it visible).
 */
export interface Held {
  value: number[]
  meshes: number
  drawn: number
}

type Uniform = { value: unknown }

const numbers = (value: unknown): number[] => {
  if (typeof value === 'number') return [value]
  const arr = (value as { toArray?: () => unknown } | null)?.toArray?.()
  return Array.isArray(arr) ? arr.filter((x): x is number => typeof x === 'number') : []
}

const drawn = (o: THREE.Object3D): boolean => {
  for (let at: THREE.Object3D | null = o; at; at = at.parent) if (!at.visible) return false
  return true
}

/**
 * What the materials under `root` hold for the uniforms named, as they stand now: what a shader is handed when the scene is
 * drawn next, and what it was handed when it was drawn last. Each uniform object is listed once, in the order it is met,
 * however many materials hold it. It reads only: nothing is written, made or drawn.
 */
export function heldUniforms(root: THREE.Object3D, names: readonly string[]): Record<string, Held[]> {
  const found = new Map<string, Map<Uniform, Held>>()
  for (const name of names) found.set(name, new Map())
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
    if (!material) return
    for (const m of Array.isArray(material) ? material : [material]) {
      const uniforms = (m as THREE.ShaderMaterial).uniforms as Record<string, Uniform | undefined> | undefined
      if (!uniforms) continue
      for (const [name, held] of found) {
        const u = uniforms[name]
        if (!u) continue
        const row = held.get(u) ?? { value: [], meshes: 0, drawn: 0 }
        row.meshes++
        if (drawn(o)) row.drawn++
        held.set(u, row)
      }
    }
  })
  const out: Record<string, Held[]> = {}
  for (const [name, held] of found) out[name] = [...held].map(([u, row]) => ({ ...row, value: numbers(u.value) }))
  return out
}
