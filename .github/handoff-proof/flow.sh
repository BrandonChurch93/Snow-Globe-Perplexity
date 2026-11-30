# The lines of RENDER-ON-YOUR-PC.md in their order, in bash: Git Bash on Windows, Terminal on macOS.
# What it is given: PROOF_BRANCH, PROOF_MODE (small, uhd), PROOF_SWITCHES (the switches of the tool's own tests),
# PROOF_REFUSAL (yes when the machine draws in software and the doctor must refuse by itself first).
HELP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HELP/proof.sh"
WIN=no
case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) WIN=yes ;; esac
ROOT="${PROOF_ROOT:-$RUNNER_TEMP_HERE/render proof}"
mkdir -p "$ROOT"
cd "$ROOT" || exit 0
note "shell: bash $BASH_VERSION on $(uname -s)"
note "folder: $ROOT"
note "git core.autocrlf here: $(git config --show-origin --get-all core.autocrlf | tr '\n' ' ')"

PROOF_GUIDE="$HELP/../../RENDER-ON-YOUR-PC.md"
PROOF_GUIDE_SOURCE=bootstrap
line git-version 0 git-version
if [ "$WIN" = no ]; then line brew-version 0 brew-version '^Homebrew'; fi
line node-version 0 node-version
ONCE=1 line status-before-clone 1 status 'Cannot find module'
[ "$LAST_OK" = yes ] || exit 1
line clone 0 clone
[ "$LAST_OK" = yes ] || exit 1
line cd 0 cd
[ "$LAST_OK" = yes ] || exit 1
if [ "$WIN" = yes ]; then pwd -W > "$PROOF_OUT/clone-path.txt"; else pwd > "$PROOF_OUT/clone-path.txt"; fi
PROOF_GUIDE="$PWD/RENDER-ON-YOUR-PC.md"
PROOF_GUIDE_SOURCE=clone
ONCE=1 line status-after-clone 0 status '^PASS: this is the clone of the film'
[ "$LAST_OK" = yes ] || exit 1
CLONE_HEAD="$(git rev-parse HEAD)"
note "MEASURED clone head: $CLONE_HEAD, STATED pushed head: ${GITHUB_SHA:-unknown}"
if [ -n "${GITHUB_SHA:-}" ] && [ "$CLONE_HEAD" != "$GITHUB_SHA" ]; then
  note 'PROBLEM: the clone is not the head of this job'
  exit 1
fi
STAMP_HASH="$(node -p "require('./render/STAMP.json').engineHash")"
note "engine hash of this clone, before anything is installed: $(node "$HELP/engine-hash.mjs" .), the stamp's: $STAMP_HASH"

# the same clone under the setting that changes line endings on Windows: the .gitattributes of the repo must win
note 'proof only: a separate clone checks line endings, and a held file checks rename behavior'
( cd "$ROOT" && git -c core.autocrlf=true clone --quiet --filter=blob:none --single-branch --branch "$PROOF_BRANCH" https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git "crlf check" )
CRLF_HASH="$(node "$HELP/engine-hash.mjs" "$ROOT/crlf check")"
note "engine hash of a clone made with core.autocrlf=true: $CRLF_HASH"
[ "$CRLF_HASH" = "$STAMP_HASH" ] || note "PROBLEM: a clone under core.autocrlf=true has engine hash $CRLF_HASH, not the stamp's $STAMP_HASH"
rm -rf "$ROOT/crlf check"

# a file that another program holds: the tool's rename must wait for it
note "$(node "$HELP/held-file.mjs" .)"

line setup 0 setup
note "git status after setup: $(git status --short | tr '\n' '|')"

# the doctor by itself: it names what is missing, each with its install line
ONCE=1 line doctor-first any doctor
FIRST="$PROOF_OUT/doctor-first.out.txt"
if [ "$WIN" = yes ]; then
  if grep -q 'winget install --id Gyan.FFmpeg' "$FIRST"; then
    line install-ffmpeg any winget-ffmpeg
    ONCE=1 line doctor-after-install any doctor
    if grep -q 'winget install --id Gyan.FFmpeg' "$PROOF_OUT/doctor-after-install.out.txt"; then
      note "PROBLEM: the winget line did not bring ffmpeg to this machine. It is brought by choco so that the rest can be proven"
      choco install ffmpeg -y --no-progress
    fi
  fi
  grep -q 'winget install --id Google.Chrome' "$FIRST" && line install-chrome any winget-chrome
else
  grep -q 'brew install ffmpeg' "$FIRST" && line install-ffmpeg 0 brew-ffmpeg
  grep -q 'brew install --cask google-chrome' "$FIRST" && line install-chrome 0 brew-chrome
fi
if [ "${PROOF_REFUSAL:-no}" = yes ]; then
  line doctor-refuses-software 1 doctor 'draws in software'
else
  line doctor-by-itself any doctor
fi

# A real update of the browser in the middle. Hosted macOS machines update Chrome while a job runs (seen in runs
# 46097010961 and 46100206929), and the render then stops, as it must. The flow does what the row of step 2.2 says,
# as the agent would: the short test again, then the same render line again. Three times at most in one job.
# The update that the tool's own test makes up has a line of its own further down and is not meant here.
UPDATES=0
UPDATE_WORDS='the browser was updated'
guide_has() {
  node "$HELP/guide-lines.mjs" has "$PROOF_GUIDE" "$1"
}
RENDER_GUARD="$(guide_has approve-render)" || { note 'PROBLEM: the render approval line is ambiguous'; exit 1; }
UPLOAD_GUARD="$(guide_has approve-upload)" || { note 'PROBLEM: the upload approval line is ambiguous'; exit 1; }
# approve_render NAME [SELECTOR]: the approve line with the proof words. With the selector approve-render-quoted the
# words are given inside double quotes, as one item, and the record of the yes must hold the same words
approve_render() {
  [ "$RENDER_GUARD" = yes ] || return 0
  local how="${2:-approve-render}" recorded
  ALSO_OK='is new since the test' ALSO_NOTE='new information since the test; the hosted approval is retried once' \
    line "$1" 0 "$how" 'the full render is approved on this machine'
  if [ "$LAST_CODE" = 1 ] && [ "$LAST_OK" = yes ]; then
    line "$1-retry" 0 "$how" 'the full render is approved on this machine'
  fi
  [ "$LAST_OK" = yes ] || exit 1
  if [ "$how" = approve-render-quoted ]; then
    recorded="$(node -p "require('./out/work/handoff/approval-render.json').words")"
    note "the yes that was given inside quotes, as one item, is recorded with the words: $recorded"
    [ "$recorded" = 'Approval for hosted proof only' ] || note 'PROBLEM: the words given inside quotes were not recorded as the same words given one by one'
  fi
}
real_update() { grep -- "$UPDATE_WORDS" "$1" 2> /dev/null | grep -qv 'made up'; }
# the words that excuse a stopped render line, while the row can still be followed
also_ok() { [ "$UPDATES" -lt 3 ] && echo "$UPDATE_WORDS"; }
follow_row() {
  UPDATES=$((UPDATES + 1))
  note "a real update of the browser stopped the render ($(grep -- "$UPDATE_WORDS" "$1" | grep -v 'made up' | tail -1 | sed 's/: the browser was updated.*//' | sed 's/^FAIL: //' | tr -d '\r' | cut -c1-160)). The flow does what the row of step 2.2 says: the short test again, then the render line again"
  line "test-after-real-update-$UPDATES" 0 test
  [ "$LAST_OK" = yes ] || exit 1
  approve_render "approve-render-after-real-update-$UPDATES"
}
# render_line NAME WANT [what its output must say]: the render line, followed to its end
render_line() {
  local name="$1"
  while :; do
    ALSO_OK="$(also_ok)" line "$name" "$2" render "${3:-}"
    if [ "$LAST_CODE" = 1 ] && [ "$UPDATES" -lt 3 ] && real_update "$PROOF_OUT/$name.out.txt"; then
      follow_row "$PROOF_OUT/$name.out.txt"
      name="$1-after-update-$UPDATES"
      continue
    fi
    break
  done
}

# from here on the switches of the tool's own tests are set
export HANDOFF_TEST="$PROOF_SWITCHES"
note "the switches of the tool's own tests from here on: $PROOF_SWITCHES"
line doctor 0 doctor

# A browser that is not the handoff's own outlives the handoff's sweep (other-browser.mjs says how it is proven).
# The clone of this flow lies in a folder with a space in its path.
note "$(node "$HELP/other-browser.mjs" . "$PROOF_OUT/other-browser.txt")"

# A Chrome of the tool that does not close is ended by the tool itself, and the forced path of the library that
# starts Chrome (taskkill with the tree, or a signal to the group) is never reached (chrome-stays.mjs says how it
# is proven). It is no line of the handoff file.
note "$(node "$HELP/chrome-stays.mjs" . "$PROOF_OUT/chrome-stays.txt")"

if [ "$PROOF_MODE" = small ]; then
  # A short test that fails comes first, its failure made up by a switch of the tool's own tests: the row of step
  # 1.5 for a FAIL. One folder on the Desktop holds what the build thread needs, and the report names it.
  # The test that passes next takes that folder away.
  HANDOFF_TEST="$PROOF_SWITCHES,floors-high" line test-fails 1 test 'TO SEND'
  note "$(node "$HELP/failed-test.mjs" . there small)"
  line test 0 test
  note "$(node "$HELP/failed-test.mjs" . gone)"
  # Step 2 may be begun by a new agent in the outer folder, where the clone lies as a folder. So the proof goes
  # there and does what 2.1 says first: the status line (node must answer Cannot find module), the cd line, and
  # the status line again, which must find the clone. Only then the pull.
  cd "$ROOT" || exit 1
  note "step 2 is begun in the outer folder: $(if [ "$WIN" = yes ]; then pwd -W; else pwd; fi)"
  ONCE=1 line status-step2-outside 1 status 'Cannot find module'
  [ "$LAST_OK" = yes ] || exit 1
  line cd-step2 0 cd
  [ "$LAST_OK" = yes ] || exit 1
  ONCE=1 line status-step2 0 status '^PASS: this is the clone of the film'
  [ "$LAST_OK" = yes ] || exit 1
  # then its four lines
  line pull 0 pull 'Already up to date'
  [ "$LAST_OK" = yes ] || exit 1
  line setup-again 0 setup
  line doctor-again 0 doctor
  # on Windows the test film of the first test is held open meanwhile, as a player holds a film somebody looks at
  HOLDER=''
  SAYS=''
  if [ "$WIN" = yes ]; then
    export HELD_FILM="$(node -p "require('./out/work/handoff/test.json').testFilm.file")"
    powershell.exe -NoProfile -Command '$f = [System.IO.File]::Open($env:HELD_FILM, "Open", "Read", "None"); Start-Sleep -Seconds 3600' &
    HOLDER=$!
    sleep 8
    note "held open with no sharing while the test runs again, by process $HOLDER: $HELD_FILM"
    SAYS='is held open by another program'
  fi
  line test-again 0 test "$SAYS"
  if [ -n "$HOLDER" ]; then
    WINPID="$(cat "/proc/$HOLDER/winpid" 2> /dev/null)"
    kill "$HOLDER" 2> /dev/null
    [ -n "$WINPID" ] && MSYS_NO_PATHCONV=1 taskkill /PID "$WINPID" /F > /dev/null 2>&1
    note "the program that held the test film is ended"
  fi
  [ "$LAST_OK" = yes ] || exit 1
  if [ "$RENDER_GUARD" = yes ]; then
    # The render reads the machine and opens the page before it can say whether a yes fits this build, so its
    # first answer may be RUNNING. The file says what to do then: run the same line again. So this row is
    # followed to its last word, and never asked for its refusal in one call.
    line render-refuses-unapproved 1 render 'the full render is not approved on this machine'
    [ "$LAST_OK" = yes ] || exit 1
  fi
  approve_render approve-render-before-first
  # the first call, which comes back while the render goes on in the background. Then wait until at least two
  # chunks are finished, and end the process that renders, and it alone. When a real update of the browser stops
  # the render before that, the row is followed and the first call is made again
  FIRST=render-first-call
  REPORT=out/work/handoff/report-render.txt
  ENDED=''
  while :; do
    touch "$PROOF_OUT/before-the-render"
    ENDED=''
    ALSO_OK="$(also_ok)" ONCE=1 line "$FIRST" 3 render
    if [ "$LAST_CODE" = 3 ]; then
      for i in $(seq 1 400); do
        [ "$(ls out/master/test/film-b/*.mp4 2> /dev/null | wc -l)" -ge 2 ] && break
        if [ "$REPORT" -nt "$PROOF_OUT/before-the-render" ] && tail -2 "$REPORT" | grep -q '^FAIL: '; then
          ENDED="$REPORT"
          break
        fi
        sleep 3
      done
    elif [ "$LAST_CODE" = 1 ]; then
      ENDED="$PROOF_OUT/$FIRST.out.txt"
    fi
    if [ -n "$ENDED" ] && [ "$UPDATES" -lt 3 ] && real_update "$ENDED"; then
      follow_row "$ENDED"
      FIRST="render-first-call-after-update-$UPDATES"
      continue
    fi
    break
  done
  CHUNK="$(ls out/master/test/film-b/*.mp4 2> /dev/null | head -1)"
  if [ -z "$CHUNK" ]; then
    SAID=''
    [ -n "$ENDED" ] && SAID=". The render said: $(grep -v '^[[:space:]]*$' "$ENDED" | tail -1 | tr -d '\r' | cut -c1-300)"
    note "PROBLEM: the render finished no chunk to stop it after; the flow ends here$SAID"
    node "$HELP/after.mjs" "$PROOF_OUT"
    exit 0
  fi
  SHA1="$(node -e "console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))" "$CHUNK")"
  PID="$(node -p "require('./out/work/handoff/job.json').pid")"
  note "the render is at work as process $PID; first finished chunk: $CHUNK"
  if [ "$WIN" = yes ]; then
    note "powercfg /requests while the render is at work: $(MSYS_NO_PATHCONV=1 powercfg /requests | tr -d '\r' | tr '\n' '|')"
    MSYS_NO_PATHCONV=1 taskkill /PID "$PID" /F
  else
    note "pmset -g assertions while the render is at work: $(pmset -g assertions | grep -i caffeinate | tr '\n' '|')"
    kill -9 "$PID"
  fi
  note "the process that renders was ended by force, and only it: what it had started is left behind"
  sleep 3
  # The short test again in the middle of the render, with finished chunks on disk. The calibration picture is
  # drawn once for a build on the machine and kept: a test that drew a new one here would leave chunks that name
  # two pictures, and the films would not be joined (hosted macOS draws it differently every time).
  CAL1="$(node -p "require('./out/work/master/calibration.json').sha256")"
  note "finished chunks of film B on disk before the test in the middle of the render: $(ls out/master/test/film-b/*.mp4 2> /dev/null | wc -l | tr -d ' ')"
  line test-in-mid-render 0 test 'is kept and not drawn again'
  [ "$LAST_OK" = yes ] || exit 1
  approve_render approve-render-after-mid-test approve-render-quoted
  CAL2="$(node -p "require('./out/work/master/calibration.json').sha256")"
  note "the kept calibration picture before the test in the middle of the render: $CAL1; after it: $CAL2. $(node -p "'The second drawing of that test: ' + (((require('./out/work/handoff/test.json').calibration || {}).twice || {}).line || 'no line')")"
  [ "$CAL1" = "$CAL2" ] || note "PROBLEM: the test in the middle of the render replaced the kept calibration picture"
  note "finished chunks of film B on disk after the test in the middle of the render: $(ls out/master/test/film-b/*.mp4 2> /dev/null | wc -l | tr -d ' ')"
  # A browser that updated itself in the middle of the render, with chunks on disk (made up by a switch of the
  # tool's own tests): the render stops, the test is run again as the file says, and the render then carries on
  case ",$PROOF_SWITCHES," in *,browser-moved,*)
    line render-stops-for-browser 1 'node tools/handoff.mjs render' 'the browser was updated'
    note "finished chunks of film B on disk when the made up update stopped the render: $(ls out/master/test/film-b/*.mp4 2> /dev/null | wc -l | tr -d ' ')"
    line test-after-update 0 test 'is kept and not drawn again'
    [ "$LAST_OK" = yes ] || exit 1
    approve_render approve-render-after-update
    CAL3="$(node -p "require('./out/work/master/calibration.json').sha256")"
    note "the kept calibration picture after the test that followed the made up update: $CAL3"
    [ "$CAL1" = "$CAL3" ] || note "PROBLEM: the test after the made up update replaced the kept calibration picture"
    ;;
  esac
  render_line render-carries-on 0 'carrying on'
  SHA2="$(node -e "console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))" "$CHUNK")"
  note "the chunk finished before the stop: sha256 $SHA1; after the render carried on: $SHA2"
  [ "$SHA1" = "$SHA2" ] || note "PROBLEM: a chunk that was finished before the stop was drawn again"
  render_line render-again 0 'already'
  line check 0 check
  if [ "$UPLOAD_GUARD" = yes ]; then
    line approve-upload-before-deliver 1 approve-upload 'are not delivered to the Desktop yet'
    [ "$LAST_OK" = yes ] || exit 1
  fi
  line deliver 0 deliver
  node "$HELP/after.mjs" "$PROOF_OUT"
  # the Mac's own line for gh stands in the place of the winget line of 2.5: it is run where 2.5 begins, as written
  if [ "$WIN" = no ] && [ "$(guide_has brew-gh)" = yes ]; then line install-gh 0 brew-gh; fi
  if [ "$UPLOAD_GUARD" = yes ]; then
    # the words inside quotes here too: the refusal must be the one about the sign in, not one about the words
    line approve-upload-refuses 1 approve-upload-quoted 'is not signed in on this machine'
    [ "$LAST_OK" = yes ] || exit 1
    line upload-refuses 1 upload 'the upload is not approved on this machine'
  else
    line upload-refuses 1 upload 'is not signed in on this machine'
    note "made ready for the upload: $(ls -l out/work/handoff/upload 2> /dev/null | awk 'NR>1 {printf "%s bytes: ", $5; for (i = 9; i <= NF; i++) printf "%s ", $i; printf "|"}')"
  fi
  line clean 0 clean
  if [ "$UPLOAD_GUARD" = yes ]; then
    line upload-after-clean 1 upload 'the upload is not approved on this machine'
  else
    line upload-after-clean 1 upload 'the work files are cleaned already'
  fi
  # Order 396, point 4: work that stands still is ended by the tool itself and said, and the same line then carries
  # on. The word of the tool's own tests for it starts a stand-in tool that writes three frames, records a process
  # as its browser and then stands still, under a time shortened to 45 s by a switch. It is no line of the file,
  # and no line of the file can give its switches. The first line is followed to its stop, through its answers
  # RUNNING; the same line again ends in PASS. After each, stood-still.mjs looks at this machine: the processes by
  # their numbers, the records, the report, and the frames that were finished before the stop.
  export HANDOFF_TEST="$PROOF_SWITCHES,still=45,stand-in=close"
  PROOF_GUIDE= line stand-in-stands-still 1 'node tools/handoff.mjs still-test' 'it stood still: nothing moved for'
  note "$(node "$HELP/stood-still.mjs" . stopped "$PROOF_OUT" 45)"
  PROOF_GUIDE= line stand-in-carries-on 0 'node tools/handoff.mjs still-test' 'the stand-in tool ended well'
  note "$(node "$HELP/stood-still.mjs" . carried "$PROOF_OUT" 45)"
  export HANDOFF_TEST="$PROOF_SWITCHES"
  # Order 410, MUST 1: one test of the tool's own tests, by its name, in this clone, after every line of the file: a
  # tool that has started a process which has started one more is ended on this machine with all it had started,
  # each by its number and its start. It is no line of the file, and it is run as the test below it is.
  PROOF_GUIDE= line own-test-tree 0 'node .github/handoff-proof/own-test.mjs "410 MUST 1 a 2"' 'MEASURED: 1 test of the tool ran and passed'
  # One test of the tool's own tests, by its name, in this clone, after every line of the file: the status after a
  # stop of a render asks the render's own guard, with no stand-in for it, and names the render line. It is no
  # line of the file. It is run here so that the log of this machine shows that it ran and passed (own-test.mjs
  # says so in its last line; a test that was skipped did not run, and the line fails then).
  PROOF_GUIDE= line own-test-status-guard 0 'node .github/handoff-proof/own-test.mjs "SHOULD 5, a, 414 g"' 'MEASURED: 1 test of the tool ran and passed'
else
  case ",$PROOF_SWITCHES," in
    *,floors-high,*)
      # the row of step 1.5 for a FAIL, with real pictures at 3840 x 2160: every frame fails against floors raised
      # out of reach, and the folder on the Desktop holds the sheet and what this machine drew
      line test-fails 1 test 'TO SEND'
      note "$(node "$HELP/failed-test.mjs" . there uhd)"
      ;;
    *) line test 0 test ;;
  esac
  # with a stamp that is released the render line would start the real render here, so it is left out then
  if [ "$(node "$HELP/released.mjs" .)" = yes ]; then
    note "the stamp of this clone is released: the render line is not run on a test machine"
  else
    line render-refuses-unreleased 1 'node tools/handoff.mjs render' 'not released for its final render yet'
  fi
  node "$HELP/after.mjs" "$PROOF_OUT"
fi
note "the flow ran to its end"
exit 0
