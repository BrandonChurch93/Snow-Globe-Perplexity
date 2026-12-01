import { rel } from './paths.mjs'
import { hashList } from './hashes.mjs'
import { globesShotAt } from './globes-film.mjs'

// What else the three import draws every one-globe frame too (page.mjs, paths.mjs), or is sharp, which the engine hash holds by package-lock.json.
export const compositorFiles = () => ['globes.mjs', 'globes-film.mjs', 'globes-shot.mjs'].map((f) => rel('tools', 'lib', f))

// Read as the tool loads them: a file changed under a running tool is not the code that lays its pictures.
const LOADED = hashList(compositorFiles())

export const compositorHash = () => LOADED

// A record that names no compositor is of an earlier tool, and counts as another.
export const otherCompositor = (shots, i, entry) => globesShotAt(shots, i) !== null && entry?.compositor !== LOADED

export const laidByOther = (frames, shots) =>
  Object.keys(frames)
    .map(Number)
    .filter((i) => otherCompositor(shots, i, frames[i]))
    .sort((a, b) => a - b)

export const laidByOtherWords = (list) =>
  list.length === 1
    ? `frame ${list[0]} holds several globes, and its record names another compositor than this checkout's ${LOADED}, or none`
    : `${list.length} frames hold several globes, and their record names another compositor than this checkout's ${LOADED}, or none (${list.slice(0, 20).join(', ')}${list.length > 20 ? ' and more' : ''})`
