/**
 * Order 430 d: the list of what the handoff says after `FAIL:`. Every sentence stands here with the word whose
 * line says it, so that the file RENDER-ON-YOUR-PC.md can be asked for the row of each one, and not for a chosen
 * few. No line of the tool reads this list while it works: the tests read it. The test "423 b 3" walks the sources
 * of the handoff and fails where a sentence of theirs is not here, and then asks the file for the row of every
 * sentence of the list.
 *
 * `…` stands for what the tool reads on the machine (a number, a path, a name). A sentence is written with real
 * words where those words decide the row (which program is missing, which mark of the stamp is not there).
 * `part: true` marks words that are said inside another sentence of the list and never alone: they are here so
 * that the walk finds them, and they are asked for no row of their own. `own: true` marks a sentence that only a
 * run of the tool's own tests can say (a word or a switch of those tests, which the file never names): it is
 * asked for no row either.
 *
 * The words: `any` is said by every line; `upload` holds the approve line of the upload too (2.5 has one table
 * for both); `approve` is the approve line of the render (2.2).
 */
import * as L from './handoff.mjs'
import * as A from './handoff-approve.mjs'

const LINE = (word) => `node tools/handoff.mjs ${word}`
const whole = (line, list) => list.map((says) => ({ line, says }))
const parts = (line, list) => list.map((says) => ({ line, says, part: true }))
const ownTests = (line, list) => list.map((says) => ({ line, says, own: true }))

/** The stops, by the tool's own function: each kind, as one that may be run again and as the last one. */
const stops = () => {
  const out = []
  for (const how of /** @type {const} */ (['gone', 'silent', 'still'])) {
    const more = { how, minutes: 20, seconds: 2700, tools: [{ name: 'tools/master.mjs --what film-b', last: 'frame 12 of 600' }] }
    out.push(A.stopVerdict({ cmd: 'check', stops: 1, line: LINE('check'), ...more }).why)
    out.push(A.stopVerdict({ cmd: 'check', stops: 2, line: LINE('check'), ...more }).why)
    out.push(A.stopVerdict({ cmd: 'render', stops: 1, line: LINE('render'), ...more }).why)
    out.push(A.stopVerdict({ cmd: 'render', stops: 1, line: LINE('render'), next: `Its line is not the next one now. ${L.STATUS_SAYS}`, ...more }).why)
    out.push(A.stopVerdict({ cmd: 'render', stops: 2, made: false, line: LINE('render'), ...more }).why)
    out.push(A.stopVerdict({ cmd: 'upload', stops: 3, line: LINE('upload'), ...more }).why)
  }
  // order 410, MUST 5: a tool that stood still and wrote no line, and more than one tool at work
  out.push(A.stopVerdict({ cmd: 'check', stops: 1, how: 'still', seconds: 2700, line: LINE('check'), tools: [{ name: 'tools/master.mjs --calibrate', last: '' }] }).why)
  out.push(A.stopVerdict({ cmd: 'check', stops: 1, how: 'still', seconds: 2700, line: LINE('check'), tools: [{ name: 'tools/master.mjs --calibrate', last: '' }, { name: 'tools/simcache.mjs', last: 'frame 12 of 600' }] }).why)
  // order 410, MUST 2: a tool that only said that it waits, or that a frame is overdue
  out.push(A.stopVerdict({ cmd: 'check', stops: 1, how: 'still', seconds: 2700, line: LINE('check'), tools: [{ name: 'tools/master.mjs --calibrate', last: 'waiting for the render that holds this clone', noMove: true }] }).why)
  // order 410, MUST 1: a stop at which a process on the records lives on and was left names it, and names no line
  for (const how of /** @type {const} */ (['still', 'gone', 'silent'])) out.push(A.stopVerdict({ cmd: 'render', stops: 1, how, minutes: 20, seconds: 2700, line: LINE('render'), left: 'process 4242 lives and is left alone, because the tool could not show it to be its own' }).why)
  return out
}

const PLACE = { place: 'out/work/handoff/job.json', path: 'out/work/handoff/job.json', inTheWay: 'a link lies there' }
const TRIED = [{ at: 'out/work/handoff/lines-render.txt', why: 'a link lies there', inTheWay: 'out/work/handoff/lines-render.txt' }, { at: 'out/work/handoff/lines-render.1.txt', why: 'a folder lies there', inTheWay: 'out/work/handoff/lines-render.1.txt' }]
const NOT_IN_THE_WAY = TRIED.map((t) => ({ ...t, inTheWay: null }))

/** A program the doctor did not find or found too old, in the doctor's own words. */
const need = (tool, found, key) => `${tool} ${found}. Install it with this line, then run the doctor again: ${L.installLine(key, 'win32')} . ${L.NEW_TERMINAL}`

/** @type {{ line: string, says: string, part?: boolean, own?: boolean }[]} */
export const FAILS = [
  // ----- every line -------------------------------------------------------------------------------------------------
  ...whole('any', [
    'the packages are not installed yet. Run this line first: node tools/handoff.mjs setup',
    '"…" is still at work in the background. Follow it to its end first: …',
    '"…" is still at work in the background and holds the browser, so the doctor does not run beside it. Follow it to its end first: …',
    '"…" is still at work in the background. Run "node tools/handoff.mjs …" to follow it, and this line after it has ended',
    'the work could not be started in the background: …. Run the same line once more: …. If it says this again, stop and report',
    'the work did not start in the background within 90 s…. Run the same line once more: …. If it says this again, stop and report',
    L.leftLinesSay('render', 'out/work/handoff/lines.txt', NOT_IN_THE_WAY, LINE('render')),
    L.leftLinesSay('render', 'out/work/handoff/lines.txt', TRIED, LINE('render')),
    L.placeStopSays(PLACE),
    'the last "…" gave no sign of life for … min. Process … lives under the number of its record and is left alone: …. Nothing is started beside it. Stop and report',
    // order 410, MUST 1: no word starts work beside a process on the records that lives on and was left
    L.leftSaysStop(['process …, on record as …, lives and is left alone: …. Its record stays']),
    L.leftSaysStop(['process …, on record as …, lives and is left alone: …. Its record stays', 'process …, on record as …, lives and is left alone: …. Its record stays']),
    '"…" did not end within … on this machine, which it should, and was ended here.… Nothing of the film is lost. Stop and give Brandon the report',
    'the tool itself stopped on an error, which is a fault of the tool and not of this machine: …',
    'the tool itself stopped on an error: …',
    ...stops(),
  ]),
  ...parts('any', ['the last "…" was stopped before it ended (its process is gone)']),

  // ----- setup (1.3) ------------------------------------------------------------------------------------------------
  ...whole('setup', [
    'this is Node …, and the build needs …. Install it with this line, open a new terminal and run setup again: …',
    'npm was not found beside …. Node is installed without its npm: install Node again with: …',
    'the packages could not be installed (npm ci ended with code …). Its last lines:\n…',
    'the build failed (npm run build ended with code …). Its last lines:\n…',
    'the build failed at "…" (code …). Its last lines:\n…',
    'the build ended and dist/build.json …, where the source is …',
    'the build is made (engine …), and the stamp is not whole: …',
    'the build is made, and its engine is … where the stamp was made for …: …',
  ]),

  // ----- doctor (1.4) -----------------------------------------------------------------------------------------------
  ...whole('doctor', [
    L.placeProblem({ platform: 'linux', release: '5.15.0-microsoft-standard-WSL2', env: {} }) ?? '',
    'this machine runs …. The film is drawn on Windows or macOS with their own Google Chrome, and this handoff has no path for …',
    'the machine could not be read: …',
    need('node', '… at …', 'node'),
    'npm: not found beside this node',
    need('git', 'is missing', 'git'),
    need('git', '… at … (…)', 'git'),
    need('ffmpeg', 'is missing', 'ffmpeg'),
    need('ffmpeg', '… at … (…), the picture encoder libx264 NO, the sound encoder aac yes', 'ffmpeg'),
    need('ffprobe', 'is missing', 'ffmpeg'),
    need('chrome', 'is missing', 'chrome'),
    need('chrome version', '…', 'chrome'),
    ...L.stampProblems({}).map((p) => `the stamp is not whole: ${p}. The clone is damaged or not at the commit of the handoff`),
    `the stamp is not whole: ${L.stampProblems(null)[0]}. The clone is damaged or not at the commit of the handoff`,
    'the stamp is not whole: the stamp\'s frame counts do not add up: film A is the opening and film B. The clone is damaged or not at the commit of the handoff',
    `the engine here is … and the stamp was made for …: ${L.hashCause()}. Changed here: …`,
    'the build is not made for this engine yet. Run this line first, then the doctor again: node tools/handoff.mjs setup',
    '… GB free on the drive of the clone, and the render needs … GB at its fullest. Make room on that drive, or clone onto a drive with more',
    '… GB free on the drive of the clone, and what is still to do of the render needs … GB at its fullest. Make room on that drive, or clone onto a drive with more',
    'the room on the drive of the Desktop (…) could not be read, and the test film, the sheet of pictures and the four files are written there. Stop and report',
    'the drive of the Desktop (…) has … GB free, and the test film, the sheet of pictures and the four files need … GB there. Make room on that drive',
    'Chrome could not open the page of the build: …',
    'Chrome could not open the page of the build: Chrome did not open within … s, so the tool ended it itself: …',
    'Chrome could not open the page of the build: Chrome (process …) opened and did not answer the tool\'s questions about itself within … s, so the tool gave it up and asked it to close: process … has …',
    'the page got no WebGL at all, so nothing can be drawn',
    'the page draws in software ("…" names …), not on a graphics card. A film drawn this way would take weeks and is refused',
    'the page draws on "…" and this machine has …. The film must be drawn on the … card. Chrome was started with … and still drew on the other card. What is left is a setting of the system that this tool does not touch: on Windows, Settings > System > Display > Graphics, add Google Chrome and choose High performance; then run the doctor again',
    'the page draws on "…", and this machine has more than one … card (…). The page\'s name does not hold the model words of the stronger one, … (it lacks: …). The film must be drawn on that card. Chrome was started with … and still drew on the other card. What is left is a setting of the system that this tool does not touch: on Windows, Settings > System > Display > Graphics, add Google Chrome and choose High performance; then run the doctor again',
    'this card draws no picture of … x …: its largest texture is …',
    'the page wrote … while it loaded and drew (a shader that does not compile shows here). In full:\n…',
    'the page could not draw its first picture: …',
    'the first picture came back wrong: …',
    'the graphics context of the page was lost … … while one picture was drawn. The card or its driver gave up',
  ]),

  // ----- test (1.5) -------------------------------------------------------------------------------------------------
  ...whole('test', [
    `…. Nothing was drawn and nothing was compared, and the test before this one, its yes and its work are as they were. ${L.PACK_STOP}.`,
    'the doctor does not pass, so nothing was drawn: …',
    `the stamp in … changed while the test began. Nothing was drawn and nothing was compared. ${L.PACK_STOP}.`,
    'the checkpoints of the simulation could not be made: …',
    'the checkpoints of the simulation were not complete after 40 runs',
    'the calibration picture could not be drawn: …',
    'the calibration picture left no record',
    'the reference frames of … could not be drawn: …',
    '… frame … was not drawn: the tool named no file for it',
    'a chunk of the opening could not be made from the pack: …',
    `the chunk of the opening was made from …, and this test opened …: the pack in … changed while the test ran, so nothing of this test counts. ${L.PACK_STOP}.`,
    'the stretch could not be drawn with one process: …',
    'the stretch could not be drawn with …: …',
    'the stretch should be … chunks on disk and is …',
    'a chunk of the stretch was drawn in software ("…")',
    'no sound could be made for the test film: ffmpeg wrote no wav',
    'the test film could not be encoded and proven: …',
    'the short test did not pass: …. No full render was started',
  ]),
  ...parts('test', ['the film is not released for its final render yet', '… … still to be drawn by the remote team']),

  // ----- approve render (2.2, the first table) ----------------------------------------------------------------------
  ...whole('approve', [
    'approve wants the word render or the word upload after it, and was given "…". The two approve lines are: … and …, with the words Brandon wrote in the chat in the place of <his words>',
    'the approve line carries the words Brandon wrote in the chat, copied after "approve …", and it was given none. The agent never writes these words for him. The two approve lines are: … and …, with the words Brandon wrote in the chat in the place of <his words>',
    'the words after "approve …" are letters, digits and spaces only, and "…" is not: leave out every other sign of what Brandon wrote. The two approve lines are: … and …, with the words Brandon wrote in the chat in the place of <his words>',
    L.NOT_RELEASED,
    'the short test has not passed on this machine, so there is nothing for a yes to cover. No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the short test has not passed on this machine: its record names another machine (…). No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the short test has not passed on this machine as a real test: the one recorded here was a run of the tool\'s own tests. No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the short test has not passed on this machine in full: its picture passed, and the full render cannot start yet (…). No yes is recorded. Stop and give Brandon the report of the test',
    'the doctor does not pass on this machine now: …. No yes is recorded',
    'the report of the short test is not in this clone any more (…), and a yes names it by its sha256. No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the test film of the short test is not the file the test made any more, neither where the test left it (…) nor in the clone, and a yes names it by its sha256. No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the sheet of pictures of the short test is not the file the test made any more, neither where the test left it (…) nor in the clone, and a yes names it by its sha256. No yes is recorded. Run step 1\'s test, give Brandon its report, stop',
    'the drive of the clone has … GB free, and what is still to do of the render needs … GB at its fullest. No yes is recorded. Make room on that drive, then run the same approve line again',
    'the render line would be refused now and would draw nothing: …. No yes is recorded',
    'this is new since the test, and the report Brandon read does not say it: …. No yes is recorded. Give Brandon these lines word for word. If he then writes that the full render may start, copy his words into the same line and run it again: …',
    A.buildChanged(['the card\'s driver is now …, and the test passed on …']),
    A.NO_IDENTITY,
  ]),

  // ----- render (2.2, the table behind the render line) -------------------------------------------------------------
  ...whole('render', [
    ...L.stampProblems({}).map((p) => `${p}. Nothing was drawn`),
    `${L.stampProblems(null)[0]}. Nothing was drawn`,
    'the stamp\'s frame counts do not add up: film A is the opening and film B. Nothing was drawn',
    L.NOT_RELEASED,
    `${L.NOT_RELEASED} (the stamp still lacks the references of …)`,
    `the engine here is … and the stamp was made for …: ${L.hashCause()}`,
    'the doctor does not pass on this machine now: …',
    'the short test has not been run on this machine. Run step 1 first',
    'the short test did not pass on this machine. Run step 1 again and send its report',
    'the short test passed on another machine (…). Run step 1 on this one',
    'the short test here was a run of the tool\'s own tests, not the real one. Run step 1',
    A.buildChanged(['the engine is now …, and the test passed on …']),
    A.buildChanged(['a final mix that the test found is not that mix now (…)']),
    A.NO_IDENTITY,
    'the sound of … is not here: … is missing. The two final mixes are not in the public repo: the remote team puts them into the repository when it releases the film, and a pull brings them',
    '… is not the final mix the stamp names (its sha256 starts …, the stamp says …)',
    '… GB of disk is free where the clone is, and the render needs … GB',
    `the short test here was drawn in software, so no full render starts on this machine. ${A.NOT_STARTED}`,
    `there is no opening pack in render/opening-pack (its two files are …). ${L.PACK_STOP}`,
    `the opening pack in render/opening-pack is not the pack the stamp names: … has the sha256 … and the stamp names …. ${L.PACK_STOP}`,
    `the opening pack in render/opening-pack (…) does not fit the film of this commit: …. ${L.PACK_STOP}`,
    `the full render is not approved on this machine. ${A.NOT_STARTED}. It starts only after Brandon wrote in the chat that the full render may start, and after his words were copied into this line: …`,
    `the full render is not started: the yes that is recorded here was given for another machine. ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: …`,
    `the full render is not started: the yes that is recorded here was given for another build than the one that is here now (…). ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: …`,
    `the full render is not started: the short test was run again since his yes, or its report is not the one his yes names. ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: …`,
    `the full render is not started: his yes was given before the film was rendered, delivered and cleaned here. It covered that render, which is done. ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: …`,
    `the full render is not started: this is new since his yes, and his yes does not cover it: …. ${A.NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: …`,
    'the machine could not be read: …',
    'the small pack of the opening could not be made: …',
    'the calibration picture could not be drawn: …',
    'the calibration picture left no record',
    A.buildChanged(['the calibration picture kept on this machine is now …, and the test passed on …']),
    'only … GB of disk is free and the next chunks need … GB. Nothing drawn is lost: make room and run the same line again',
    'only … GB of disk is free and the films still to encode need … GB. Nothing drawn is lost: make room and run the same line again',
    'the card and its driver could not be read before the next chunks: …. Nothing drawn is lost',
    `${A.buildChanged(['the card\'s driver is now …, and the test passed on …'])}. Nothing was drawn by the other driver`,
    'Chrome could not be opened before the next chunks: …',
    'before the next chunks the page draws in software ("…" names …), not on a graphics card. A film drawn this way would take weeks and is refused. Nothing drawn is lost',
    'before the next chunks the page draws on "…", and the short test passed on "…". Nothing drawn is lost',
    'Chrome is now version …, and the short test passed on …: the browser was updated. Nothing drawn is lost, and no chunk is drawn by another browser than the one that was tested',
    `the render stopped at … frames … to …: …\nNothing drawn is lost. ${L.RENDER_TAKES_UP}`,
    'the chunk … left no record',
    'the chunk … that was just drawn is not taken: …. It is not taken a second time, and what the tool rejected is listed in …. Stop and report',
    `the chunk … that was just drawn is not taken: …. It is not taken a second time, and what the tool rejected is listed in …. ${L.filmStaysSays([{ path: '…', why: '…' }])}. ${L.FILM_STAYS_LATER}. Stop and report`,
    `the chunk … on disk is not taken: …. ${L.filmStaysSays([{ path: '…', why: 'a link lies at that path' }])}. The chunk is listed in … and is never taken again. The render stops here. ${L.filmStaysNext([{ inTheWay: '…' }], LINE('render'))}`,
    `the chunk … on disk is not taken: …. ${L.filmStaysSays([{ path: '…', why: 'the system did not let the tool remove it: …' }])}. The chunk is listed in … and is never taken again. The render stops here. ${L.filmStaysNext([], LINE('render'))}`,
    'the chunk … does not count for this render after everything was drawn: …. Nothing was joined into a film. Stop and report',
    'the chunks are drawn and their check before the encode fails: …\n…',
    '… could not be encoded and proven: …\n…',
    'the screenshot … was not written by the encode of the loop',
    '… was encoded and is not made of the chunks that passed: …. Stop and report',
  ]),
  ...ownTests('render', [`a small run of the tool's own tests needs its made up sound. ${A.NOT_STARTED}`, 'a made up sound could not be written']),
  ...ownTests('test', ['"…" is a word of the tool\'s own tests and does nothing without their switches', 'the stand-in tool ended with code …: …']),
  ...ownTests('upload', ['the upload\'s test could not make its draft…: …', 'the upload\'s test failed: …']),
  ...parts('render', [
    `the full render is refused: …. ${A.NOT_STARTED}. …`,
    A.NOT_STARTED,
    'it was drawn in software ("…")',
    'the card\'s driver was … after its batch, and the test passed on …',
    'the film has no record',
    'the list of approved chunks names no chunk of this film',
    'its record names … chunks and … passed',
    'its chunk … is … … to …, and the one that passed is … … to …',
    'its chunk … … to … has the sha256 …, and the one that passed has …',
    'its chunk of the opening … to … is …, and this render reads …',
    'its record …, and this render reads …',
  ]),

  // ----- check (2.3) ------------------------------------------------------------------------------------------------
  ...whole('check', [
    'the stamp is older than the plan and must be made again by the remote team',
    '… of the checks fail: … screenshot: against the loop film\'s first frame is MEASURED: … dB in luma (brightness) …',
    '… of the checks fail: ……',
  ]),
  ...parts('check', ['the render left no list of the chunks it approved', 'the list of approved chunks is of another opening pack (…)']),

  // ----- deliver (2.4) ----------------------------------------------------------------------------------------------
  ...whole('deliver', [
    'the check has not passed here, so nothing is delivered. Run: node tools/handoff.mjs check',
    'the check that passed was of another kind of run than this one. Run: node tools/handoff.mjs check',
    `nothing is delivered: the check passed with …, and the stamp of this clone names …. ${A.OTHER_PACK}`,
    `nothing is delivered: …. ${A.OTHER_PACK}`,
    'nothing is delivered, and nothing on the Desktop and no record is changed: the record of the delivery that passed here before this one stays at …. It must lie safe at … before a new delivery begins, and it could not be put there: …. Brandon moves or renames what lies at …, then the same line is run again',
    'the room on the drive of the Desktop (…) could not be read (…), so nothing was copied. Stop and report',
    'the drive of the Desktop (…) has … free, and the four files and their report need … there. Nothing was copied. Make room on that drive, then run the same line again: node tools/handoff.mjs deliver',
    'nothing is delivered: … is where the tool makes the folder of the delivery, and …. The tool does not follow what lies there, and does not write to it, empty it or remove it. No record of the tool was changed. Brandon moves or renames what lies at …, then the same line is run again',
    'the delivery stopped and wrote nothing more: what lies at the path of its folder on the Desktop is not what lay there at the first look. The path is …. At the first look …; …. …. Nothing was deleted. No record of the tool was changed…. Tell Brandon this sentence whole, and do not delete, rename, or replace anything in either place. Brandon puts back at that path the folder that lay there before, or moves away what lies there now, then the same line is run again…',
    'left the Desktop folder alone at …. It contains other or changed files: ……',
    'stopped in the middle of the delivery to …: after the copies of this run began, …. This run put these files there: …. They stay as they are, and nothing was deleted. No record of the tool was changed…. Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. Brandon takes that file out of the folder himself, then the same line is run again: …',
    'stopped in the middle of the delivery to …: after the copies of this run began, …. This run put these files there: …. They stay as they are, and nothing was deleted. No record of the tool was changed…. Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. Brandon looks at the folder himself, then the same line is run again: …',
    '… is not the file that was checked any more (…). Run the check again',
    'a copy on the Desktop is not the file that was checked',
    L.heldSentence('…'),
    'the tool itself stopped on an error, which is a fault of the tool and not of this machine: …',
  ]),
  ...parts('deliver', ['what lies at that path after the copy is not the record, byte for byte']),

  // ----- upload and its approve line (2.5) --------------------------------------------------------------------------
  ...whole('upload', [
    'the four files are not delivered to the Desktop yet…, so nothing is sent and no yes for the upload is taken. Run this line first: node tools/handoff.mjs deliver',
    `nothing is sent and no yes for the upload is taken: the four files are not delivered to the Desktop, and …. ${A.OTHER_PACK}`,
    'the upload is not approved on this machine, and nothing is sent. It starts only after Brandon said yes to the question of 2.5, and after his words were copied into this line: …',
    'the upload is not started, and nothing is sent: his yes names the repository …, and this clone belongs to …. Ask Brandon the question of 2.5 again. If he says yes, copy his words into this line, then run the upload line again: …',
    'the upload is not started, and nothing is sent: his yes does not say that the repository is private. Ask Brandon the question of 2.5 again. If he says yes, copy his words into this line, then run the upload line again: …',
    'the upload is not started, and nothing is sent: the files that were delivered are not the files his yes names by size and sha256. Ask Brandon the question of 2.5 again. If he says yes, copy his words into this line, then run the upload line again: …',
    '… is not on the Desktop any more as it was delivered, so no yes for the upload is recorded. Run the delivery again: node tools/handoff.mjs deliver',
    'no yes for the upload is recorded: …',
    'the approve line carries the words Brandon wrote in the chat, copied after "approve …", and it was given none. The agent never writes these words for him. The two approve lines are: … and …, with the words Brandon wrote in the chat in the place of <his words>',
    'the words after "approve …" are letters, digits and spaces only, and "…" is not: leave out every other sign of what Brandon wrote. The two approve lines are: … and …, with the words Brandon wrote in the chat in the place of <his words>',
    'the origin of this clone is no GitHub address this tool knows, so it does not know which repo to send to. Nothing is sent',
    L.ghMissing('win32'),
    L.notSignedIn(),
    L.notPrivate('…'),
    'the GitHub sign in of this machine does not see the repo …, so nothing is sent. It must be the account that owns the repo: Brandon runs this one line in a terminal of his own and signs in with that account, then the upload line is run again: …',
    'GitHub could not be asked about the repo … (…). Nothing is sent. If the network was down, run the same line again',
    'the check has not passed on the finished files of this machine, so nothing is sent. Run: node tools/handoff.mjs check',
    'the check that passed was of another kind of run than this one, so nothing is sent. Run: node tools/handoff.mjs check',
    '… is not on this machine any more as it was checked (…), so nothing is sent. Run the check again: node tools/handoff.mjs check',
    '… is not the file that was checked (its sha256 is …, the check\'s …), so nothing is sent. Run the check again: node tools/handoff.mjs check',
    '…, and a file of a release must be under 2,000 MB. Nothing is sent. The remote team names another way',
    'the earlier draft has an old or changed name or description. It is left alone and nothing is sent. Ask the remote team to review that draft',
    'the release of the earlier call (…) is no draft any more: somebody published it. Nothing is added to a published release',
    'the draft of the earlier call could not be read (…). Nothing sent is lost. Run the same line again: node tools/handoff.mjs upload',
    'the releases of the repo could not be listed (…). Nothing is sent. Run the same line again: node tools/handoff.mjs upload',
    'the draft release could not be made (…). Nothing is sent. Run the same line again: node tools/handoff.mjs upload',
    '… did not go through: …. Nothing that was sent is lost. Run the same line again, and it sends only what is missing or short: node tools/handoff.mjs upload',
    'the files of the release could not be listed (…). Nothing that was sent is lost. Run the same line again, and it sends only what is missing or short: node tools/handoff.mjs upload',
    'GitHub named no address to send the files of this release to. Nothing that was sent is lost. Run the same line again, and it sends only what is missing or short: node tools/handoff.mjs upload',
    'the release read back is not what was sent (…): …',
  ]),

  // ----- clean (2.6) ------------------------------------------------------------------------------------------------
  ...whole('clean', [
    `nothing is deleted, and the work files stay: no delivery has passed, and …. ${A.OTHER_PACK}`,
    'nothing is deleted before the delivery has passed. Run: node tools/handoff.mjs deliver',
    `the last delivery was of films made with …, and the stamp of this clone names …, so the work files stay. ${A.OTHER_PACK}`,
    `nothing is deleted, and the work files stay: by the record of the render (…) a render was started here at …, and the last delivery passed before that, at …, so it is no delivery of that render. ${A.OTHER_PACK}`,
    'the last delivery does not name all the checked files, so the work files stay. Run the delivery again',
    '… does not match the last delivery by SHA-256, so the work files stay. Run the delivery again',
    'the Desktop copies are inside the render work folders, so the work files stay',
    'the report on the Desktop (…) is inside the render work folders, so the work files stay',
    'the render work folders are inside the folder of the delivery (…), so the work files stay',
    'the records of the render could not be kept as a zip (…), so the work files stay',
  ]),
].filter((f) => f.says)
