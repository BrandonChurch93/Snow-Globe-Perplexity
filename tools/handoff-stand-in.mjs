// A stand-in for a tool the render handoff starts, for the tool's own tests of work that stands still (order 396).
// Only the word "still-test" of tools/handoff.mjs starts it, and that word runs only with the switches of the tests.
// It draws nothing: it writes small files where the handoff keeps its work, says lines, and stands still when told to.
//   node tools/handoff-stand-in.mjs <what it does> <its folder of work> <the seconds of the watch>
//   close   three frames, then a browser that never closes on the first start; a later start ends well
//   frame   two frames, then a frame that never answers on the first start; a later start draws the rest
//   never   one frame on the first start, and no start ever ends
//   more    one more frame at every start, and no start ever ends
//   slow    healthy slow work that ends well: lines, then frames, then a growing file, each just inside the time
//   tree    one frame, then a process of its own that starts another one, and it never ends; a later start ends well
//   line    one line, and it ends well
//   silent  no line and no file at all, and it never ends
//   lock    the line with which the film's tool waits for the lock, again and again, and nothing else; it never ends
//   unwatched  one frame and one line, and it never ends: the word starts it as a tool that it does not watch
// The word takes more than one of them, joined by -then- (line-then-silent), and starts them one after the other.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { profileRoot, rememberBrowser } from './lib/handoff-processes.mjs'

const SELF = fileURLToPath(import.meta.url)
const [how, dir, secondsText] = process.argv.slice(2)
const still = Number(secondsText)
const wait = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000))
const forever = () => new Promise(() => setInterval(() => {}, 1000))
const frame = (i) => path.join(dir, `frame-${String(i).padStart(6, '0')}.png`)

/** A finished frame is never drawn again: the bytes of a frame depend on its number alone. */
function draw(i, quiet = false) {
  if (fs.existsSync(frame(i))) return
  fs.writeFileSync(`${frame(i)}.tmp`, `stand-in frame ${i}\n`)
  fs.renameSync(`${frame(i)}.tmp`, frame(i))
  if (!quiet) console.log(`stand-in: frame ${i} drawn`)
}

/** A process that stands in for a browser, recorded the way the film's tools record theirs. */
function browser() {
  const work = path.dirname(dir)
  const profile = path.join(profileRoot(work), `playwright_chromiumdev_profile-standin${process.pid}`)
  const child = spawn(process.execPath, [SELF, 'browser', `--user-data-dir=${profile}`], { detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
  rememberBrowser(work, child.pid, profile)
  return child.pid
}

/** The line with which the film's tool waits for the lock of the clone (tools/lib/page.mjs, lockWaitLine), with made-up numbers. */
const lockLine = (minutes) => `waiting for the render that holds this clone's lock: stand-in (pid 1), ${minutes === 0 ? 'from now' : `${minutes} min so far`}. Nothing is drawn here meanwhile and no time ends the wait. If pid 1 is not a render of this clone, stop this and remove out/work/render.lock.`

async function main() {
  if (!['close', 'frame', 'never', 'more', 'slow', 'tree', 'line', 'silent', 'lock', 'unwatched'].includes(how) || !dir || !(still > 0)) {
    console.log('stand-in: it takes what it does (close, frame, never, more, slow, tree, line, silent, lock, unwatched), its folder and the seconds of the watch')
    process.exit(2)
  }
  fs.mkdirSync(dir, { recursive: true })
  const startsFile = path.join(dir, 'starts.json')
  let starts = 0
  try {
    starts = JSON.parse(fs.readFileSync(startsFile, 'utf8')).length
  } catch {}
  const mine = { tool: process.pid, browser: null }
  const record = () => {
    let list = []
    try {
      list = JSON.parse(fs.readFileSync(startsFile, 'utf8'))
    } catch {}
    list[starts] = mine
    fs.writeFileSync(startsFile, JSON.stringify(list))
  }
  record()
  // a tool that writes nothing: no line, no frame, no file but the record of its start above
  if (how === 'silent') await forever()
  if (how === 'line') {
    console.log('stand-in: the one line of a tool that ends well')
    return
  }
  if (how === 'lock') {
    // a tenth of the time apart, so that many of them fall inside the time, and nothing else is written
    for (let n = 0; ; n++) {
      console.log(lockLine(n))
      await wait(still / 10)
    }
  }
  console.log(`stand-in: start ${starts + 1}, ${how}`)
  if (how === 'unwatched') {
    draw(starts)
    await forever()
  }
  if (how === 'tree') {
    if (starts > 0) {
      console.log('stand-in: no tree this time')
      return
    }
    draw(0)
    // a process of this tool's own that starts another one: neither is recorded anywhere but in the test's own list
    const list = path.join(dir, 'tree.json')
    spawn(process.execPath, [SELF, 'under', dir], { stdio: 'ignore', windowsHide: true })
    for (let n = 0; n < 400 && !fs.existsSync(list); n++) await wait(0.05)
    const under = JSON.parse(fs.readFileSync(list, 'utf8'))
    mine.child = under.child
    mine.grandchild = under.grandchild
    record()
    console.log('stand-in: a tree is started')
    await forever()
  }
  if (how === 'slow') {
    // each step comes inside the time, several times in a row: a line alone, then a frame alone, then a file alone.
    // The watch looks at the files a tenth of the time apart, so a step of 0.6 is seen after 0.75 of the time at most
    const step = still * 0.6
    for (let i = 0; i < 3; i++) {
      await wait(step)
      console.log(`stand-in: slow line ${i}`)
    }
    for (let i = 0; i < 3; i++) {
      await wait(step)
      draw(i, true)
    }
    for (let i = 0; i < 3; i++) {
      await wait(step)
      fs.appendFileSync(path.join(dir, 'film.part'), 'x'.repeat(1000))
    }
    await wait(step)
    console.log('stand-in: the slow work ended well')
    return
  }
  if (how === 'never' || how === 'more') {
    if (starts === 0 || how === 'more') draw(starts)
    console.log(`stand-in: drawing frame ${how === 'more' ? starts + 1 : 1}`)
    await forever()
  }
  if (how === 'close') {
    for (let i = 0; i < 3; i++) draw(i)
    if (starts === 0) {
      mine.browser = browser()
      record()
      console.log('stand-in: closing the browser')
      await forever()
    }
    console.log('stand-in: the browser closed')
    return
  }
  // frame
  for (let i = 0; i < 2; i++) draw(i)
  if (starts === 0) {
    mine.browser = browser()
    record()
    console.log('stand-in: drawing frame 2')
    await forever()
  }
  for (let i = 2; i < 4; i++) draw(i)
  console.log('stand-in: every frame is drawn')
}

// the stand-in for a browser does nothing and never ends by itself, and neither does the last process of a tree
if (how === 'browser' || how === 'idle') setInterval(() => {}, 1000)
else if (how === 'under') {
  // the process under the tool: it starts one more, writes the two numbers where the tool reads them, and stays
  const leaf = spawn(process.execPath, [SELF, 'idle'], { stdio: 'ignore', windowsHide: true })
  fs.writeFileSync(path.join(dir, 'tree.json.tmp'), JSON.stringify({ child: process.pid, grandchild: leaf.pid }))
  fs.renameSync(path.join(dir, 'tree.json.tmp'), path.join(dir, 'tree.json'))
  setInterval(() => {}, 1000)
} else main().then(() => process.exit(0), (e) => {
  console.log(`stand-in: ${e?.message ?? e}`)
  process.exit(1)
})
