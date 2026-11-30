// Order 410, MUST 3, in the hosted proof: what the short test of this machine wrote about the silence of healthy
// work is read from its record (test.json) and from its report, as the flow gathered them, and held together. The
// verdict calls it; nothing is run here. The numbers below are the tool's own (tools/lib/handoff.mjs): the one
// number of 45 minutes, 4 fitted frames, 4 times the longest silence.
const ONE_NUMBER = 45 * 60
const FRAMES = 4
const SILENCES = 4
const isCount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0
/** A time as the tool says it in a sentence of the watch: minutes from two minutes on, seconds below. */
const span = (seconds) => (seconds >= 120 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds)} s`)

/**
 * @param {any} test the record of the short test (out/work/handoff/test.json), or null
 * @param {string} report the report of the short test (report-test.txt)
 * @param {{ short?: number }} [p] the seconds of the switch of the tool's own tests, where the test ran with it
 * @returns {{ problems: string[], line: string }}
 */
export function silenceOfTest(test, report, { short = 0 } = {}) {
  const what = 'the silence of healthy work'
  const s = test?.silence
  if (!s || typeof s !== 'object') return { problems: [`${what}: the record of the short test holds none`], line: '' }
  const problems = []
  const bad = (t) => problems.push(`${what}: ${t}`)
  const tools = Array.isArray(s.tools) ? s.tools : []
  if (!isCount(s.longestSeconds) || !isCount(s.limitSeconds) || !isCount(s.frameSeconds) || !Array.isArray(s.tools) || !Array.isArray(s.notReached)) bad('the record of the short test does not hold the longest silence, the time, the fitted frame, the tools and what the test did not run')
  if (!tools.length) bad('the short test counted the silence of no watched tool, so nothing was measured on this machine')
  const longest = Math.max(0, ...tools.map((t) => (isCount(t?.seconds) ? t.seconds : 0)))
  if (isCount(s.longestSeconds) && s.longestSeconds !== longest) bad(`the record names ${s.longestSeconds} s as the longest silence, and the longest of its tools is ${longest} s`)
  // the time: never under the one number, and the largest of it, the fitted frames and the silences. The fitted
  // frame is on record to a tenth of a second, so the time may be off by one second where the frame rules
  const floor = short > 0 ? short : ONE_NUMBER
  const byFrame = short > 0 ? 0 : Math.ceil(FRAMES * (s.frameSeconds ?? 0))
  const want = Math.max(floor, byFrame, Math.ceil(SILENCES * longest))
  if (isCount(s.limitSeconds)) {
    if (s.limitSeconds < floor) bad(`the time after which watched work is ended is ${s.limitSeconds} s, under ${floor} s`)
    else if (Math.abs(s.limitSeconds - want) > (byFrame >= want - 1 ? 1 : 0)) bad(`the time after which watched work is ended is ${s.limitSeconds} s, and the largest of ${floor} s, ${FRAMES} fitted frames of ${s.frameSeconds} s and ${SILENCES} times the longest silence of ${longest} s is ${want} s`)
  }
  // the report says the same: one row a tool, the row of the time, and a LOOK line for what the test did not run
  const lines = String(report ?? '').split(/\r?\n/)
  for (const t of tools) {
    // the cells of a row of the report are two spaces apart at the least
    const row = lines.find((l) => l.startsWith(`silence of healthy work: ${t.tool}  `))
    if (!row) bad(`the report of the short test has no row for ${t.tool}`)
    else if (!row.includes(` ${Number(t.seconds).toFixed(1)} s at the longest with no line and no file of the work`)) bad(`the row of ${t.tool} in the report does not say its ${Number(t.seconds).toFixed(1)} s`)
  }
  const time = lines.find((l) => l.startsWith('work that stands still in the full render'))
  const made = time ? (/noted only: (.+?)\s{2,}/.exec(`${time}  `)?.[1] ?? '') : ''
  if (!time) bad('the report of the short test has no row "work that stands still in the full render"')
  else if (isCount(s.limitSeconds) && !time.includes(`  ended after ${span(s.limitSeconds)} without a move, on this machine`)) bad(`the row "work that stands still in the full render" does not say the ${span(s.limitSeconds)} of the record`)
  const unknown = Array.isArray(s.notReached) ? s.notReached.length : 0
  const look = lines.some((l) => /^\s*LOOK\s+how long healthy work can be silent is UNKNOWN for what this test did not run: /.test(l))
  if (unknown && !look) bad(`the record names ${unknown} parts the test did not run, and the report has no LOOK line that says UNKNOWN for them`)
  if (!unknown && look) bad('the report says UNKNOWN in a LOOK line, and the record names nothing the test did not run')
  const first = tools.find((t) => t.seconds === longest)
  const line = `${what}: MEASURED on this machine, in its short test: ${longest.toFixed(1)} s at the longest${first ? ` (${first.tool})` : ''}, of ${tools.length} ${tools.length === 1 ? 'kind' : 'kinds'} of watched tool; watched work is ended after ${s.limitSeconds} s without a move${made ? ` (${made})` : ''}; UNKNOWN for ${unknown} ${unknown === 1 ? 'part' : 'parts'} the test did not run${unknown ? ', said in a LOOK line of its report' : ''}`
  return { problems, line }
}
