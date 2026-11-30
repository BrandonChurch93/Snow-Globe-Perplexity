/** The switches of `npm run cut`, and of `npm run animatic` with a plan and without one. A switch that a tool reads is named here, and a test holds the two against each other. */
export const CUT_SWITCHES = ['plan', 'out', 'local']
export const ANIMATIC_PLAN_SWITCHES = ['plan', 'tier', 'format', 'step', 'coarse', 'first', 'last', 'frames', 'gather', 'join', 'partial', 'strip', 'sound', 'plates', 'out', 'engine']
export const ANIMATIC_STILLS_SWITCHES = ['frames-only', 'sheet']

const named = (keys) => keys.map((k) => `--${k}`).join(', ')

/** The switches and the lone words of a command line in their order, read as parseArgs of paths.mjs reads them: a word after a switch is that switch's value. */
export function given(argv) {
  const switches = []
  const words = []
  const all = []
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i])
    if (!a.startsWith('--')) {
      words.push(a)
      all.push({ word: a })
      continue
    }
    switches.push(a.slice(2))
    all.push({ name: a.slice(2) })
    if (argv[i + 1] !== undefined && !String(argv[i + 1]).startsWith('--')) i++
  }
  return { switches, words, all }
}

/**
 * Why a tool does not run with what it was given, in one line, or null where it knows all of it.
 * A switch the tool does not know, --help among them, and a word that stands by itself where the tool takes none, is not taken for nothing:
 * a tool that did would run as if nothing were asked, and write over what lies there. It is asked of the command line itself, before the tool reads it.
 */
export function notKnown(argv, known, tool, { words = false, more = '' } = {}) {
  const stray = [...new Set(given(argv).all.flatMap((a) => ('name' in a ? (known.includes(a.name) ? [] : [`--${a.name}`]) : words ? [] : [a.word === '' ? "''" : a.word])))]
  if (!stray.length) return null
  return `${stray.join(' and ')} ${stray.length === 1 ? 'is' : 'are'} not known to ${tool}: it takes ${named(known)}${more}. Nothing was written or drawn.`
}

/** The line for `npm run animatic`, which takes one set of switches with --plan and another without it. The words after --gather are its folders. */
export function animaticNotKnown(argv) {
  const { switches } = given(argv)
  if (switches.includes('plan')) return notKnown(argv, ANIMATIC_PLAN_SWITCHES, 'npm run animatic with --plan', { words: switches.includes('gather') })
  return notKnown(argv, ANIMATIC_STILLS_SWITCHES, 'npm run animatic without --plan', { more: `, and with --plan <file> it takes ${named(ANIMATIC_PLAN_SWITCHES.slice(1))}` })
}
