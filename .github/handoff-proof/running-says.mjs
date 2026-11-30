// Order 410, MUST 8, in the hosted proof: every answer RUNNING that a line of the flow gave on this machine is held
// against the table of RENDER-ON-YOUR-PC.md that says what a RUNNING says. The verdict calls it with the file of the
// clone and with what every line printed; nothing is run here.
//   - an answer names the word that is at work, and ends with the line to run again, which is the line that was run;
//   - it fits one row of the table, by the pieces that row holds in code, in their order ("..." stands for a time,
//     a name or a line of the tool);
//   - the words that nothing is wrong are said only in the row of a tool that has moved since the last look;
//   - the sentence for Brandon is said only after one of the two rows of work that is not watched.

const HEAD = '| the RUNNING says | what the tool knows | do this |'
const WRONG = 'nothing is wrong'
const MOVED = 'has moved since the last look'
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** One piece of a row, in code in the file, as a pattern: "..." stands for whatever the tool puts there. */
const pattern = (piece) => new RegExp(piece.split('...').map((p) => escape(p)).join('.+?'))

/**
 * The rows of the table: the pieces each holds in code, and whether it is the row that adds a sentence to the two
 * rows before it (it begins with the words "one of the last two").
 * @param {string} guide the text of RENDER-ON-YOUR-PC.md
 */
export function runningRows(guide) {
  const lines = String(guide).split(/\r?\n/)
  const at = lines.findIndex((l) => l.trim() === HEAD)
  if (at < 0) return []
  const rows = []
  for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    const cell = (lines[i].split('|')[1] ?? '').trim()
    const pieces = [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    rows.push({ cell, pieces, patterns: pieces.map(pattern), added: /^one of the last two/.test(cell), short: pieces[0] ? pieces[0].replace(/^(and nothing is wrong: )?[Bb]y its heartbeat of \.\.\. ago /, '$1').replace(/^the tool at work, \.\.\., /, '').split(/[:,(]/)[0].trim() : cell })
  }
  return rows
}

/** True where every pattern is found in the text, each after the one before it. */
function inOrder(text, patterns) {
  let from = 0
  for (const p of patterns) {
    const m = p.exec(text.slice(from))
    if (!m) return false
    from += m.index + m[0].length
  }
  return patterns.length > 0
}

/**
 * @param {string} guide the text of RENDER-ON-YOUR-PC.md in the clone
 * @param {{ name: string, text: string, line?: string }[]} files what each line of the flow printed, by the name of
 *   its row, with the line that was run where the flow recorded one
 * @returns {{ answers: number, files: number, counts: number[], wrong: number, problems: string[], line: string }}
 */
export function runningAnswers(guide, files) {
  const rows = runningRows(guide)
  const problems = []
  if (!rows.length) return { answers: 0, files: 0, counts: [], wrong: 0, problems: ['the answers RUNNING: the table of what a RUNNING says was not found in RENDER-ON-YOUR-PC.md'], line: '' }
  const own = rows.map((r, i) => ({ ...r, i })).filter((r) => !r.added)
  const added = rows.map((r, i) => ({ ...r, i })).filter((r) => r.added)
  const counts = rows.map(() => 0)
  let answers = 0
  let wrong = 0
  const held = new Set()
  for (const f of files) {
    for (const raw of String(f.text).split(/\r?\n/)) {
      if (!raw.startsWith('RUNNING: ')) continue
      const said = raw.trimEnd()
      answers++
      held.add(f.name)
      const where = `${f.name}: "${said.slice(0, 300)}"`
      const start = /^RUNNING: "([a-z-]+)" is still at work in the background/.exec(said)
      if (!start) problems.push(`the answers RUNNING: one does not begin with the word that is at work (${where})`)
      const again = / Run the same line again to go on following it: (.+)$/.exec(said)
      if (!again) problems.push(`the answers RUNNING: one does not end with the line to run again (${where})`)
      else if (f.line && again[1] !== f.line) problems.push(`the answers RUNNING: one names "${again[1]}" as the line to run again, and the line that was run is "${f.line}" (${where})`)
      const fits = own.filter((r) => inOrder(said, r.patterns))
      if (fits.length !== 1) {
        problems.push(`the answers RUNNING: one fits ${fits.length ? `${fits.length} rows` : 'no row'} of the table of RENDER-ON-YOUR-PC.md (${where})`)
        continue
      }
      let row = fits[0]
      const plus = added.find((r) => inOrder(said, r.patterns))
      if (plus) {
        // the sentence for Brandon comes only after one of the two rows before its own
        if (row.i !== plus.i - 1 && row.i !== plus.i - 2) problems.push(`the answers RUNNING: one holds the sentence for Brandon after a row that is not one of the two before it (${where})`)
        row = plus
      }
      counts[row.i]++
      if (said.includes(WRONG)) {
        wrong++
        if (!row.pieces.some((p) => p.includes(WRONG)) || !said.includes(MOVED)) problems.push(`the answers RUNNING: one says that nothing is wrong where the tool at work had not moved since the last look (${where})`)
      } else if (row.pieces.some((p) => p.includes(WRONG))) {
        problems.push(`the answers RUNNING: one fits the row that says that nothing is wrong, and does not say it (${where})`)
      }
    }
  }
  const by = rows.map((r, i) => (counts[i] ? `${counts[i]} "${r.short}"` : '')).filter(Boolean).join(', ')
  const line = answers
    ? `the answers RUNNING: MEASURED ${answers} in ${held.size} ${held.size === 1 ? 'line' : 'lines'} of this flow, ${problems.length ? `${problems.length} of the checks against the table of RENDER-ON-YOUR-PC.md did not hold` : `each one a row of the table of RENDER-ON-YOUR-PC.md and with the line that was run as the line to run again`} (${by || 'no row'}); "${WRONG}" was said ${wrong} ${wrong === 1 ? 'time' : 'times'}${wrong && !problems.length ? ', each time of a watched tool that had moved since the last look' : ''}`
    : 'the answers RUNNING: MEASURED 0, no line of this flow answered RUNNING'
  return { answers, files: held.size, counts, wrong, problems, line }
}
