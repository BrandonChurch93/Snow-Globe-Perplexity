// The lines of the kickoff and of the channel's page, taken out of the two texts as they stand.
//   node stage-zero-lines.mjs <markdown file> <heading, or - for the whole file> [which block under it, from 1]
// It prints the lines of that fenced block. A {{NAME}} is filled from STAGE_ZERO_NAME of the environment, as the
// channel's tool fills it when it makes the channel; a name with no value ends the program with exit code 1.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Every fenced block of a text: the heading it stands under, its language and its lines. */
export function blocksOf(md) {
  /** @type {{ heading: string, lang: string, lines: string[] }[]} */
  const blocks = []
  let heading = ''
  /** @type {{ heading: string, lang: string, lines: string[] } | null} */
  let open = null
  for (const raw of String(md).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '')
    if (open) {
      if (/^```\s*$/.test(line)) {
        blocks.push(open)
        open = null
      } else open.lines.push(line)
      continue
    }
    const fence = /^```([A-Za-z0-9-]*)$/.exec(line)
    if (fence) open = { heading, lang: fence[1], lines: [] }
    else if (/^#{1,6} /.test(line)) heading = line.replace(/^#+ /, '')
  }
  if (open) throw new Error(`a block under "${open.heading}" is not closed`)
  return blocks
}

export function pick(md, heading, n = 1, lang = 'powershell') {
  const under = blocksOf(md).filter((b) => b.lang === lang && (heading === '-' || b.heading === heading))
  const block = under[n - 1]
  if (!block) throw new Error(`no ${lang} block ${n} under "${heading}" (${under.length} there)`)
  return block.lines.filter((l) => l.trim())
}

export function fillFrom(line, env) {
  return line.replace(/\{\{([A-Z_]+)\}\}/g, (_, name) => {
    const value = env[`STAGE_ZERO_${name}`]
    if (!value) throw new Error(`{{${name}}} has no value`)
    return value
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [file, heading = '-', n = '1', lang = 'powershell'] = process.argv.slice(2)
    const md = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    for (const l of pick(md, heading, Number(n), lang)) console.log(fillFrom(l, process.env))
  } catch (e) {
    console.error(`stage-zero-lines: ${e.message}`)
    process.exitCode = 1
  }
}
