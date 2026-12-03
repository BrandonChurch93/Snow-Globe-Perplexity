// Rules of the render handoff that read no machine and start nothing: the version of the card's driver as text, the
// LOOK lines that bear on a render of hours, and what a line says of a word whose work was stopped.
// tools/lib/handoff-work.mjs and tools/handoff.mjs do the reading and the writing with these rules.

const gbText = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`

// ---------------------------------------------------------------------------------------------------------------------
// The driver of the card that draws.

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

// ---------------------------------------------------------------------------------------------------------------------
// What bears on a long run. Each line has a kind, so that it is known again when its numbers have moved.

/**
 * The LOOK lines that bear on a render of hours: the room on the disk, the power, a restart that Windows waits for,
 * and a driver whose version cannot be read. Each says what is so and changes nothing: on this machine nothing is
 * restarted, plugged in or set from here, so each goes into the entry and the Builder says what is done.
 * @param {{ freeBytes?: number | null, needBytes?: number | null, onBattery?: boolean, power?: string, pendingRestart?: string, driverMissing?: boolean }} [o]
 * @returns {{ kind: string, text: string }[]}
 */
export function longRunLines({ freeBytes = null, needBytes = null, onBattery = false, power = '', pendingRestart = '', driverMissing = false } = {}) {
  const out = []
  const add = (kind, text) => out.push({ kind, text })
  if (Number.isFinite(freeBytes) && Number.isFinite(needBytes) && freeBytes >= needBytes && freeBytes < needBytes * 1.25) add('disk', `the drive of the clone has ${gbText(freeBytes)} free and the render needs ${gbText(needBytes)} at its fullest: it fits with less than a quarter to spare, so anything else that fills this drive during the render can stop it`)
  if (onBattery) add('power', `this machine runs on its battery now (${power}). A render of hours needs mains power. Nothing is changed from here: this goes into the entry, and the Builder says what is done`)
  if (pendingRestart) add('restart', `Windows waits for a restart (${pendingRestart}). A restart in the middle stops the render, and the same line carries on afterwards. Nothing is restarted from here: this goes into the entry, and the Builder says what is done`)
  if (driverMissing) add('driver', "the version of the card's driver could not be read on this machine, so the tool cannot see a driver that is updated between the test and the render, or in the middle of the render")
  return out
}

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
