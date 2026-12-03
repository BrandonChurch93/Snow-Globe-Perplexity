// The approval of the render handoff: Brandon's own word for the full render and for the upload, the build his word
// covers, what of a long run his yes must have seen, the room a render that carries on still needs, and which
// finished chunks count for an approved render. Rules only: nothing here reads the machine or starts anything.
// tools/lib/handoff-work.mjs does the reading and the writing with these rules.
import crypto from 'node:crypto'

const gbText = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`
const timeText = (seconds) => (seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${(seconds / 60).toFixed(1)} min` : `${(seconds / 3600).toFixed(1)} h`)

export const APPROVE_KINDS = ['render', 'upload']
/** The line of the handoff file, with the place for his words as the file writes it. */
export const approveLine = (what) => `node tools/handoff.mjs approve ${what} <his words>`

/**
 * What the approve line was given: which yes it is, and Brandon's words. The words are letters, digits and spaces
 * only, so that the line means the same in every terminal and needs no quoting. Every item is split on white
 * space first: words that came inside quotes, as one item, or with a line break between them, are the same words
 * as those that came one by one, and make the same record.
 * @param {string[]} argv the arguments of the tool, beginning with "approve"
 * @returns {{ problem: string } | { what: string, words: string }}
 */
export function approveArgs(argv) {
  const what = argv[1]
  const words = argv.slice(2).flatMap((item) => String(item).split(/\s+/)).filter(Boolean)
  const usage = `The two approve lines are: ${approveLine('render')} and ${approveLine('upload')}, with the words Brandon wrote in the chat in the place of <his words>`
  if (!APPROVE_KINDS.includes(what)) return { problem: `approve wants the word render or the word upload after it, and was given "${argv.slice(1).join(' ')}". ${usage}` }
  if (!words.length) return { problem: `the approve line carries the words Brandon wrote in the chat, copied after "approve ${what}", and it was given none. The agent never writes these words for him. ${usage}` }
  const bad = words.find((w) => !/^[A-Za-z0-9]+$/.test(w))
  if (bad !== undefined) return { problem: `the words after "approve ${what}" are letters, digits and spaces only, and "${bad}" is not: leave out every other sign of what Brandon wrote. ${usage}` }
  return { what, words: words.join(' ') }
}

// ---------------------------------------------------------------------------------------------------------------------
// The build a test passed on.

/**
 * The version of the driver of the card that draws, as text. On Windows it is the card's own driver version. On a
 * Mac the driver is a part of the system and has no version of its own, so the system's version and build stand
 * for it. `missing` says that it should have been read and was not.
 * @param {{ platform: string, os?: string, cards?: { name: string, driverVersion?: string, driverDate?: string }[], wanted?: { name: string } | null }} o
 */
export function driverText({ platform, os = '', cards = [], wanted = null }) {
  if (platform === 'darwin') return os ? { text: `a part of the system, ${os}`, missing: false } : { text: 'not read', missing: true }
  if (platform !== 'win32') return { text: 'none is read on this system', missing: false }
  const card = (wanted && cards.find((c) => c.name === wanted.name)) || cards[0] || null
  if (!card || !card.driverVersion) return { text: 'not read', missing: true }
  return { text: `${card.driverVersion}${card.driverDate ? ` of ${card.driverDate}` : ''} (${card.name})`, missing: false }
}

export const BUILD_CHANGED = "the build changed since the test: run step 1's test again, give Brandon its report, stop"

// ---------------------------------------------------------------------------------------------------------------------
// What bears on a long run. Each line has a kind, so that it is known again when its numbers have moved.

/**
 * The LOOK lines that bear on a render of hours: its hours, the room on the disk, the power, a restart that Windows
 * waits for, a Desktop in a cloud folder, a driver whose version cannot be read, a machine that cannot be kept
 * awake, and a second render of a film that was delivered and cleaned here.
 * @param {{ projectionSeconds?: number | null, tooLongHours?: number, freeBytes?: number | null, needBytes?: number | null, onBattery?: boolean, power?: string, pendingRestart?: string, cloud?: string, driverMissing?: boolean, awakeFailed?: string, again?: string }} [o]
 * @returns {{ kind: string, text: string }[]}
 */
export function longRunLines({ projectionSeconds = null, tooLongHours = 10, freeBytes = null, needBytes = null, onBattery = false, power = '', pendingRestart = '', cloud = '', driverMissing = false, awakeFailed = '', again = '' } = {}) {
  const out = []
  const add = (kind, text) => out.push({ kind, text })
  if (Number.isFinite(projectionSeconds) && projectionSeconds > tooLongHours * 3600) add('hours', `the full render is projected at ${timeText(projectionSeconds)} on this machine, which is more than ${tooLongHours} hours. The machine must stay on, awake and on mains power for all of it`)
  if (Number.isFinite(freeBytes) && Number.isFinite(needBytes) && freeBytes >= needBytes && freeBytes < needBytes * 1.25) add('disk', `the drive of the clone has ${gbText(freeBytes)} free and the render needs ${gbText(needBytes)} at its fullest: it fits with less than a quarter to spare, so anything else that fills this drive during the render can stop it`)
  if (onBattery) add('power', `this machine runs on its battery now (${power}). A render of hours needs mains power: plug it in before the render starts`)
  if (pendingRestart) add('restart', `Windows waits for a restart (${pendingRestart}). A restart in the middle stops the render, and the same line carries on afterwards. Restart the machine before the render starts`)
  if (cloud) add('cloud', cloud)
  if (driverMissing) add('driver', "the version of the card's driver could not be read on this machine, so the tool cannot see a driver that is updated between the test and the render, or in the middle of the render")
  if (awakeFailed) add('awake', `${awakeFailed}. A machine that goes to sleep stops the render, and the same line carries on afterwards`)
  if (again) add('again', again)
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// The yes for the full render.

// ---------------------------------------------------------------------------------------------------------------------
// The yes for the upload.

// ---------------------------------------------------------------------------------------------------------------------
// The room a render still needs.

// ---------------------------------------------------------------------------------------------------------------------
// Which finished chunks count.

// ---------------------------------------------------------------------------------------------------------------------
// A word whose work was stopped: what the line says, and when its line is not run again.

/**
 * What the line says of a word whose work was found gone, or was ended here because it gave no sign of life. Every
 * such stop is a FAIL with a report of its own, and the next line carries on. The tool counts the stops in a row
 * itself: a word that may be run once more is not run a third time, and a render is not run again after two stops
 * with no more pictures done in between.
 * @param {{ cmd: string, stops: number, how: 'gone' | 'silent', minutes?: number, line: string, made?: boolean }} p
 *   `stops` counts this stop too; `made` says that more pictures were done than at the stop before (a render only)
 * @returns {{ again: boolean, why: string }}
 */
export function stopVerdict({ cmd, stops, how, minutes = 0, line, made = true }) {
  const what = how === 'silent' ? `it gave no sign of life for ${minutes} min and was ended here with every process it started` : 'its process is gone (the machine slept or restarted, or the process was ended)'
  const head = `"${cmd}" was stopped before it ended: ${what}`
  const last = cmd === 'render' ? stops >= 2 && !made : stops >= 2
  if (!last) return { again: true, why: `${head}. Nothing finished is lost. Run the same line again and it carries on: ${line}` }
  const count = cmd === 'render' ? `This is stop ${stops} in a row, and no more pictures were done since the stop before` : `This is stop ${stops} in a row`
  return { again: false, why: `${head}. ${count}. Nothing finished is lost. Do not run the line again: write an entry with this report and wait for a Builder entry` }
}
