# The render at 3840 x 2160 on a hosted Windows machine, in Windows PowerShell: what Claude Code does from the
# RENDER PIN entry to the yes for the sending, in the order of RENDER-ON-YOUR-PC.md. A line of Claude Code is
# taken out of the guide as it lies in film\, out of the page of the channel or out of the kickoff, and is run as
# written in C:\render\snow-globe-4k. What stands in for the real job is named in the notes as A SUBSTITUTION OF
# THE PROOF: the channel lives on a bare copy on this machine and this flow writes the Builder's entries; this
# machine has no graphics card, so the switches of the tool's own tests let software draw at the small size; the
# short test draws with the film's own draw tool, and the pictures of the render come from the stand in of the
# tool's tests; three lines for an entry that the guide gives in words alone are put together here, and the text
# of every entry is written here. After a call that the tool itself ended, at its time limit and at a STOP, the
# processes are listed. A line of the render's tool or of the channel's tool must say what is wanted in its last
# line, the line that decides for Claude Code. The first doctor of the kickoff runs here as well, as a line of its
# own before the folder of the film is made, and the folders of the installed Chrome are listed around every Chrome
# that the doctor and the render's tool start.
$Help = $PSScriptRoot
. (Join-Path $Help 'proof.ps1')
$script:LastLineDecides = $true
$Root = 'C:\render\snow-globe-4k'
$Film = "$Root\film"
$Hand = "$Film\out\work\handoff"
$Guide = "$Film\RENDER-ON-YOUR-PC.md"
$Page = "$Root\relay\relay\README.md"
$Texts = Join-Path (Split-Path (Split-Path $Help -Parent) -Parent) 'tools\relay'
$Kickoff = Join-Path $Texts 'KICKOFF.md'
$Readme = Join-Path $Texts 'README.md'
$Pick = Join-Path $Help 'stage-zero-lines.mjs'
$Origin = 'C:\render\proof-origin.git'
$Builder = 'C:\render\proof-builder'
$BuilderText = 'C:\render\proof-builder-entry.txt'
$Branch = 'relay/proof'
# the commit of the render: the commit of the run, or, where the run names a pin of its own, that pin, so that the
# folder of the film stands at the pin while the sending tools are those of the run's commit
$Sha = $env:GITHUB_SHA
if ($env:PROOF_PIN) { $Sha = $env:PROOF_PIN }
# the commit the kickoff of the channel names for the tool and for the film, as the real channel has it: the commit
# of the render is another one, so the two lines of the page move the folder of the film as they do on the PC
$Kicked = '68c3083200c35731b7030f2a93f701cb40a497d1'
$Here = (Get-Location).Path
$env:STAGE_ZERO_REPO = 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity'
$env:STAGE_ZERO_TOOL_COMMIT = $Kicked
$env:STAGE_ZERO_RELAY_BRANCH = $Branch
$env:STAGE_ZERO_RENDER_BRANCH = 'render/4k'
$env:STAGE_ZERO_PARTS_BRANCH = 'film/4k-parts'
# the branch of the parts as the kickoff of this proof names it: a run that sends names a branch of the fixture
if ($env:PROOF_PARTS_BRANCH) { $env:STAGE_ZERO_PARTS_BRANCH = $env:PROOF_PARTS_BRANCH }
$PartsBranch = $env:STAGE_ZERO_PARTS_BRANCH
$NodeSays = [string](node --version)
$GitSays = ([string](git --version)) -replace '^git version ', ''
$NoBom = New-Object System.Text.UTF8Encoding($false)
$Said = '(?m)^SAID: PC \d+ in [0-9a-f]{40}, pushed$'
$script:B = 0
$script:Other = $null

function Timed([scriptblock]$what) {
  $from = Get-Date
  & $what | Out-Null
  return [int]((Get-Date) - $from).TotalSeconds
}
function Clock { return (Get-Date).ToString('h:mm:ss tt', [System.Globalization.CultureInfo]::InvariantCulture) }
function Short-Of([string]$text, [int]$most) {
  if ($text.Length -gt $most) { return $text.Substring(0, $most) }
  return $text
}
function Short([string]$text) { return Short-Of $text 220 }
# the temp folder of the user by its names, and what is new there since an earlier look; beside it the folder in the
# clone that the tool gives Chrome for its own temporary files
function Temp-Names {
  return @(Get-ChildItem -LiteralPath $env:TEMP -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
}
# The files and the bytes under the temp folder of the user, or under one name of it: a folder that is there already
# and grows is not seen by its name.
function Temp-Size([string]$name = '') {
  $dir = $env:TEMP
  if ($name) { $dir = Join-Path $env:TEMP $name }
  $files = @(Get-ChildItem -LiteralPath $dir -Recurse -File -Force -ErrorAction SilentlyContinue)
  return @{ files = $files.Count; bytes = [long]($files | Measure-Object -Property Length -Sum).Sum }
}
function Temp-New([string]$when, $before) {
  $all = @(Temp-Names)
  $new = @($all | Where-Object { $before -notcontains $_ })
  # what the look before this one saw and this one does not
  $gone = @()
  if ($script:TempSeen) { $gone = @($script:TempSeen | Where-Object { $all -notcontains $_ }) }
  $script:TempSeen = $all
  $went = "$($gone.Count)"
  if ($gone.Count) { $went = "$($gone.Count): $(Short-Of ($gone -join ', ') 600)" }
  $own = @(Get-ChildItem -LiteralPath "$Film\out\work\t" -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
  $what = @($new | Select-Object -First 8 | ForEach-Object {
    $name = $_
    $it = Get-Item -LiteralPath (Join-Path $env:TEMP $name) -Force -ErrorAction SilentlyContinue
    if (-not $it) {
      "$name (gone again)"
    } elseif ($it.PSIsContainer) {
      $in = @(Get-ChildItem -LiteralPath $it.FullName -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
      $bytes = [long](@(Get-ChildItem -LiteralPath $it.FullName -Recurse -File -Force -ErrorAction SilentlyContinue) | Measure-Object -Property Length -Sum).Sum
      "$name (a folder made at $($it.CreationTimeUtc.ToString('HH:mm:ss')) UTC that holds $($in.Count) names and $bytes bytes: $(($in | Select-Object -First 4) -join ', '))"
    } else {
      "$name (a file of $($it.Length) bytes made at $($it.CreationTimeUtc.ToString('HH:mm:ss')) UTC)"
    }
  }) -join '; '
  if ($what.Length -gt 700) { $what = $what.Substring(0, 700) }
  $script:TempNew = $new
  $whole = Temp-Size
  $script:TempCache = Temp-Size 'node-compile-cache'
  Note "MEASURED: $when the temp folder of the user holds $($all.Count) names, $($new.Count) of them new: $what. Gone since the look before: $went. In all it holds $($whole.files) files and $($whole.bytes) bytes, and Node's cache of compiled code there, node-compile-cache, $($script:TempCache.files) files and $($script:TempCache.bytes) bytes. The folder out\work\t of the clone, which the tool gives Chrome for its own temporary files, holds $($own.Count): $(Short ($own -join ', '))"
}
# One line of a text in a second Windows PowerShell under an execution policy: its exit code, its first and its last line.
function Under-Policy([string]$policy, [string]$what, [string]$line) {
  $line = "'the policy of this shell is ' + (Get-ExecutionPolicy); $line"
  $said = @(powershell.exe -NoProfile -NonInteractive -ExecutionPolicy $policy -Command $line 2>&1 | ForEach-Object { [string]$_ } | Where-Object { $_.Trim() })
  $code = $LASTEXITCODE
  $first = ''
  $second = ''
  $last = ''
  if ($said.Count) {
    $first = Short ($said[0] -replace '[\r\n\t]', ' ')
    $last = Short ($said[$said.Count - 1] -replace '[\r\n\t]', ' ')
  }
  if ($said.Count -gt 1) { $second = Short ($said[1] -replace '[\r\n\t]', ' ') }
  Note "MEASURED, no verdict: a second Windows PowerShell started with the execution policy $policy ran $what. It ended with exit code $code and printed $($said.Count) lines, the first: $first | the second: $second | the last: $last"
}
# The names in the folder of the installed Chrome's binary, and in the folder of its chrome.dll where that is another
# one, as one line that lists them. Chrome lays a folder for extensions from outside beside its module where none is.
function Chrome-Folders([string]$exe) {
  $dirs = @(Split-Path $exe -Parent)
  $dll = @(Get-ChildItem -LiteralPath $dirs[0] -Recurse -Filter 'chrome.dll' -ErrorAction SilentlyContinue | Select-Object -First 1 | ForEach-Object { $_.DirectoryName })
  if ($dll.Count -and $dll[0] -ne $dirs[0]) { $dirs += $dll[0] }
  return $dirs
}
function Chrome-Changed($before, $after) {
  $born = @($after | Where-Object { $before -notcontains $_ })
  $gone = @($before | Where-Object { $after -notcontains $_ })
  if (-not ($born.Count + $gone.Count)) { return '' }
  return "born: $(Short ($born -join ', ')); gone: $(Short ($gone -join ', '))"
}
function Write-Lf([string]$file, [string[]]$lines) { [System.IO.File]::WriteAllText($file, ($lines -join "`n") + "`n", $NoBom) }
function Last-Line {
  $last = ''
  foreach ($l in $script:LastOut) { if ($l.Trim()) { $last = $l } }
  return $last
}
function Lines-Of([string]$file, [string]$heading, [int]$block, [int]$count) {
  $got = @(node $Pick $file $heading $block)
  if ($LASTEXITCODE -ne 0 -or $got.Count -ne $count) {
    Note "PROBLEM: block $block under '$heading' of $(Split-Path $file -Leaf) was not read as $count lines ($($got.Count) read)"
    Leave 1
  }
  return $got
}

# the processes of the render: those whose command line names the render folder, and the child that keeps the machine awake
function Render-Processes {
  return @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.CommandLine -like '*\render\snow-globe-4k\*' -or $_.CommandLine -like '*-NonInteractive -ExecutionPolicy Bypass -EncodedCommand*') })
}
function Start-Sampler([string]$name) {
  $file = Join-Path $env:PROOF_OUT "$name.sampler.txt"
  $job = Start-Job -ArgumentList $file -ScriptBlock {
    param($file)
    while ($true) {
      $now = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*\render\snow-globe-4k\*' -or $_.CommandLine -like '*-NonInteractive -ExecutionPolicy Bypass -EncodedCommand*' })
      $names = ($now | Group-Object Name | Sort-Object Name | ForEach-Object { "$($_.Count) $($_.Name)" }) -join ', '
      [System.IO.File]::AppendAllText($file, "$([DateTime]::UtcNow.Ticks)`t$($now.Count)`t$names`n")
      Start-Sleep -Milliseconds 700
    }
  }
  # the line that is looked at starts after the first look
  for ($i = 0; $i -lt 150 -and -not (Test-Path -LiteralPath $file); $i++) { Start-Sleep -Milliseconds 200 }
  if (-not (Test-Path -LiteralPath $file)) { Note "PROBLEM: the process that looks on while $name runs wrote no look within 30 s" }
  return $job
}
function Stop-Sampler($job, [string]$name) {
  $end = [DateTime]::UtcNow.Ticks
  Stop-Job $job | Out-Null
  Remove-Job $job -Force | Out-Null
  $seen = @{ most = 0; names = ''; ago = -1; looks = 0; first = [long]0; last = [long]0 }
  $file = Join-Path $env:PROOF_OUT "$name.sampler.txt"
  if (-not (Test-Path -LiteralPath $file)) { return $seen }
  $many = 0
  foreach ($l in [System.IO.File]::ReadAllLines($file)) {
    $p = $l.Split("`t")
    if ($p.Count -lt 3) { continue }
    $seen.looks++
    $n = [int]$p[1]
    if ($n -gt $seen.most) {
      $seen.most = $n
      $seen.names = $p[2]
    }
    if ($n -gt 1) { $many = [long]$p[0] }
    if ($p[2] -match 'chrome\.exe') {
      if (-not $seen.first) { $seen.first = [long]$p[0] }
      $seen.last = [long]$p[0]
    }
  }
  if ($many) { $seen.ago = [int](($end - $many) / 10000000) }
  return $seen
}
# The list of processes after a call has ended: all of them by name and number into a file, and those of the render
# into the notes. $seen is what the sampler saw while the call ran, which shows that there was a tree to end.
function Left-After([string]$name, [string]$what, $seen, [int]$atLeast, [string]$needs) {
  $now = @(Render-Processes)
  Start-Sleep -Seconds 5
  $later = @(Render-Processes)
  $all = @(Get-CimInstance Win32_Process | Sort-Object Name, ProcessId | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)" })
  [System.IO.File]::WriteAllLines((Join-Path $env:PROOF_OUT "$name.processes-after.txt"), [string[]]$all, $script:Utf8)
  $before = ''
  if ($seen) {
    $before = " While the call ran, $($seen.looks) looks saw up to $($seen.most) at once ($($seen.names)), the last time more than one $($seen.ago) s before the line ended."
    if ($seen.most -lt $atLeast -or ($needs -and $seen.names -notmatch $needs)) { Note "PROBLEM: the list of processes after ${what}: while the call ran the looks saw at most $($seen.most) at once ($($seen.names)), so the list proves no tree that was ended" }
  }
  if ($later.Count) {
    Note "PROBLEM: the list of processes after ${what}: $($later.Count) of the render are left 5 s after the line ended ($($now.Count) at its end).$before"
    foreach ($p in $later) { Note "  LEFT: $($p.ProcessId) $($p.Name) $(Short ([string]$p.CommandLine))" }
  } else {
    Note "the list of processes after ${what}: PASS, MEASURED of $($all.Count) processes on the machine none names the render folder in its command line and none keeps the machine awake for it ($($now.Count) at the end of the line, 0 after 5 s more).$before"
  }
  if ($script:Other) {
    $script:Other.Refresh()
    if ($script:Other.HasExited) {
      Note "PROBLEM: the other browser: a Chrome that the tool did not start is gone after $what"
      $script:Other = $null
    } else {
      Note "the other browser: PASS, MEASURED the Chrome this flow started before the first line (process $($script:Other.Id)) is still there after $what"
    }
  }
}

function Builder-Says([string]$name, [string]$words, [string]$control) {
  $script:B++
  Write-Lf $BuilderText @("$(Clock) by the clock of this machine, $words", $control)
  Line $name '0' "node $Root\tool\tools\relay.mjs builder-say --clone $Builder --text $BuilderText" "(?m)^SAID: BUILDER $($script:B) in [0-9a-f]{40}, pushed$"
}
function Pc-Says([string]$name, [string[]]$lines, [string]$line) {
  Write-Lf "$Root\notes\entry.txt" $lines
  Line $name '0' $line $Said
}
function Keep-Records {
  $keep = Join-Path $env:PROOF_OUT 'handoff'
  New-Item -ItemType Directory -Force -Path $keep | Out-Null
  foreach ($f in @(Get-ChildItem -LiteralPath $Hand -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(report-.*\.txt|.*\.json|job-.*\.log)$' -and $_.Length -lt 20000000 })) { Copy-Item -LiteralPath $f.FullName -Destination $keep }
  foreach ($f in @(Get-ChildItem -LiteralPath "$Hand\test" -File -Filter 'test-sheet-*.jpg' -ErrorAction SilentlyContinue)) { Copy-Item -LiteralPath $f.FullName -Destination $keep }
  if (Test-Path -LiteralPath $Origin) {
    foreach ($log in 'from-pc.md', 'from-builder.md') { [System.IO.File]::WriteAllLines((Join-Path $keep $log), [string[]]@(git -C $Origin show "${Branch}:relay/$log" 2>$null), $script:Utf8) }
    # what the channel holds is what leaves the machine: no text of it may name the folder of the user
    $named = @(git -C $Origin grep -I -l -i -E 'runneradmin|[\\/]Users[\\/]' $Branch 2>$null)
    if ($named.Count) {
      Note "PROBLEM: the channel names the folder of the user in $($named -join ', ')"
    } else {
      Note "MEASURED: no text of the channel names the folder of the user (git grep on $Branch for the account of this machine and for Users between two slashes finds nothing)"
    }
  }
}
function Leave([int]$code) {
  Keep-Records
  if ($script:Other) { & taskkill.exe /PID $script:Other.Id /T /F 2>&1 | Out-Null }
  if ($code -eq 0) { Note 'the flow ran to its end' }
  exit $code
}

Note "shell: Windows PowerShell $($PSVersionTable.PSVersion), execution policy $(Get-ExecutionPolicy) ($((Get-ExecutionPolicy -List | ForEach-Object { "$($_.Scope) $($_.ExecutionPolicy)" }) -join ', '))"
Note "git: $GitSays"
Note "node: $NodeSays"
if (Test-Path -LiteralPath $Root) { Note "PROBLEM: $Root is there before the first line" }
$Awake = @(Render-Processes).Count
if ($Awake) { Note "PROBLEM: $Awake processes read as the render's before the first line" }

# the folder of the installed Chrome and the folder of its chrome.dll by name, three times: before this flow starts
# a Chrome of its own, before the first doctor of the kickoff, and after the last line of the tools
$ChromeExe = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$ChromeDirs = @(Chrome-Folders $ChromeExe)
$ChromeList = "Get-ChildItem -Force -LiteralPath $(($ChromeDirs | ForEach-Object { "'$_'" }) -join ', ') | ForEach-Object { `$_.FullName }"
Line 'chrome-folders-first' '0' $ChromeList 'chrome\.exe'
$ChromeFirst = @($script:LastOut | Where-Object { $_.Trim() })

# a Chrome that is not the tool's own, started before the first line: it must still be there after every ended call
if (Test-Path -LiteralPath $ChromeExe) {
  # it has a temp folder of its own, so that what is new in the temp folder of the user is not this Chrome's
  $OtherTemp = Join-Path $env:RUNNER_TEMP 'another-chrome-temp'
  New-Item -ItemType Directory -Force -Path $OtherTemp | Out-Null
  $UserTemp = $env:TEMP
  $UserTmp = $env:TMP
  $env:TEMP = $OtherTemp
  $env:TMP = $OtherTemp
  $script:Other = Start-Process -FilePath $ChromeExe -ArgumentList @("--user-data-dir=$(Join-Path $env:RUNNER_TEMP 'another-chrome')", '--no-first-run', '--no-default-browser-check', 'about:blank') -PassThru
  $env:TEMP = $UserTemp
  $env:TMP = $UserTmp
} else {
  Note "PROBLEM: the other browser: no Chrome at $ChromeExe"
}

# the folders of the kickoff, with the channel on this machine in place of GitHub
$Kick = @(Lines-Of $Kickoff '-' 1 8)
foreach ($i in 1, 3, 4, 5, 6, 7, 8) {
  $must = ''
  if ($i -eq 8) { $must = 'HEAD is now at ' }
  Line "kickoff-$i" '0' $Kick[$i - 1] $must
  if (-not $script:LastOk) { Leave 1 }
}
git init --quiet --bare $Origin 2>&1 | Out-Null
Line 'channel-made' '0' "Set-Location $Root\tool; node $Root\tool\tools\relay.mjs init --tool $Kicked --repo $Origin --branch $Branch --render-branch render/4k --parts-branch $PartsBranch --dir $Builder --push" "(?m)^MADE: $Branch at [0-9a-f]{40} in .*, pushed$"
Set-Location -LiteralPath $Here
if (-not $script:LastOk) { Leave 1 }
Note "A SUBSTITUTION OF THE PROOF: the channel is the branch $Branch of $Origin, a bare copy on this machine that stands where GitHub stands, made by the channel's own tool as the kickoff's commit $Kicked has it, with the texts of that commit. The Builder's entries come from this flow, out of a second clone, $Builder."
Line 'kickoff-2' '0' ($Kick[1].Replace($env:STAGE_ZERO_REPO, $Origin))
if (-not $script:LastOk) { Leave 1 }
$SayLine = @(Lines-Of $Page 'To write an entry' 1 1)[0]
$WaitLine = @(Lines-Of $Page 'To wait' 1 1)[0]
if ($WaitLine -notmatch ' --after N$') {
  Note 'PROBLEM: the waiting line of the page does not end with --after N'
  Leave 1
}
$Wait = $WaitLine -replace ' --after N$', ''
Note "A SUBSTITUTION OF THE PROOF: the text of every entry of Claude Code is written by this flow into $Root\notes\entry.txt, as UTF-8 without a byte order mark and with LF, so what the file tool of Claude Code writes is not proven here. The guide gives the line of an entry in a fenced block at step 8 and at step 9 alone. The entry after a STOP, the entry of step 11 and the entry of step 12 it gives in words, so this flow puts those three lines together: the page's line for an entry, then --files and the report of the step. Where the short test leaves no sheets, its line is the guide's, cut after the report."
Pc-Says 'gate' @("After BUILDER 0. $(Clock), KICKOFF TAKEN. node $NodeSays, git $GitSays.") $SayLine

# step 3 of the page: the first doctor, the kickoff's own, which starts the installed Chrome by itself
Line 'chrome-folders-before' '0' $ChromeList 'chrome\.exe'
$ChromeBefore = @($script:LastOut | Where-Object { $_.Trim() })
$changed = Chrome-Changed $ChromeFirst $ChromeBefore
if ($changed) {
  Note "MEASURED: the Chrome that this flow started by itself, with no switch of the tools, changed the folders of the installed Chrome: $changed"
} else {
  Note "MEASURED: the Chrome that this flow started by itself, with no switch of the tools, laid no name into the folders of the installed Chrome: $($ChromeDirs -join ' and ') hold $($ChromeFirst.Count) names, a folder Extensions among them: $(@($ChromeFirst | Where-Object { $_ -match '\\Extensions$' }).Count -gt 0)"
}
$TempBeforeFirst = @(Temp-Names)
Temp-New 'before the first doctor of the kickoff, with no name counted as new,' $TempBeforeFirst
$FirstDoctor = @(Lines-Of $Page 'What you do on the kickoff alone' 1 1)[0]
$doctorSeconds = Timed { Line 'first-doctor' '1' $FirstDoctor '(?m)^FAIL: ' }
Set-Location -LiteralPath $Here
$Told = ''
try { $Told = [string](@(Get-Content -LiteralPath "$Root\notes\doctor.txt" -ErrorAction Stop | Where-Object { $_ -match '^CHROME: ' })[0]) } catch {}
if ($Told -notlike "* at $ChromeExe") { Note "PROBLEM: the first doctor of the kickoff did not start the Chrome whose folders are listed ($ChromeExe). Its report says: $(Short $Told)" }
$profiles = @(Get-ChildItem -LiteralPath "$Root\notes" -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'doctor-profile-*' })
if ($profiles.Count) { Note "PROBLEM: the first doctor left its profile under notes\: $($profiles.Name -join ', ')" }
Note "MEASURED: the first doctor of the kickoff took $doctorSeconds s. $(Short $Told)"
Temp-New 'after the first doctor of the kickoff, whose Chrome has the temp folder of the user,' $TempBeforeFirst
$DoctorNew = @($script:TempNew)
Note "MEASURED: the Chrome that this flow started by itself was started with a temp folder of its own, $OtherTemp, which holds $(@(Get-ChildItem -LiteralPath $OtherTemp -Force -ErrorAction SilentlyContinue).Count) names now"

# the folder of the film as the kickoff leaves it, then the commit of the render as a Builder entry names it
$FilmLines = @(Lines-Of $Readme 'What you do on the kickoff alone' 3 9)
Line 'film-init' '0' $FilmLines[0]
Line 'film-autocrlf' '0' $FilmLines[1]
Line 'film-remote' '0' $FilmLines[2]
$fetch = Timed { Line 'film-fetch' '0' $FilmLines[3] }
if (-not $script:LastOk) {
  Note 'PROBLEM: the large fetch failed, so no line after it could run'
  Leave 1
}
Line 'film-checkout' '0' $FilmLines[4] 'HEAD is now at '
$AtKickoff = [string](git -C $Film rev-parse HEAD)
$ci = Timed { Line 'npm-ci' '0' $FilmLines[5] }
Set-Location -LiteralPath $Here
$build = Timed { Line 'build' '0' $FilmLines[6] }
Set-Location -LiteralPath $Here
Line 'build-mark' '0' $FilmLines[7] '(?m)^\{"engineHash":"62116dac6f36b935"\}$'
Line 'film-clean' '0' $FilmLines[8]
if (@($script:LastOut | Where-Object { $_.Trim() }).Count) { Note 'PROBLEM: after npm ci and the build the folder of the film is not as the commit left it' }
Note "MEASURED: the fetch of the commit took $fetch s, npm ci $ci s and the build $build s"
Temp-New 'after the lines of the kickoff that install and build, counted from before its first doctor,' $TempBeforeFirst
Builder-Says 'builder-pin' 'the proof of the render tools on a hosted Windows machine: the commit of the render.' "RENDER PIN $Sha"
Line 'wait-pin' '0' "$Wait --after 0" '(?m)^NEW: BUILDER 1 to 1$' -Once
$PinLines = @(Lines-Of $Page 'When a Builder entry names a commit' 1 2)
Line 'pin-fetch' '0' ($PinLines[0].Replace('<the 40 characters>', $Sha))
Line 'pin-checkout' '0' ($PinLines[1].Replace('<the 40 characters>', $Sha)) 'HEAD is now at '
$Moved = [string](git -C $Film rev-parse HEAD)
$Dirty = @(git -C $Film status --porcelain | Where-Object { $_.Trim() })
if ($Kicked -eq $Sha) {
  Note 'PROBLEM: the commit of the render is the commit of the kickoff, so this run does not move the folder of the film to another commit'
} elseif ($AtKickoff -ne $Kicked -or $Moved -ne $Sha) {
  Note "PROBLEM: the folder of the film stood at $AtKickoff after the kickoff and stands at $Moved after the two lines of the page, where $Kicked and $Sha were wanted"
} elseif ($Dirty.Count) {
  Note "PROBLEM: after the two lines of the page the folder of the film is not as the commit of the render left it: $(Short ($Dirty -join ', '))"
} else {
  Note "MEASURED: the folder of the film was made, installed and built at the commit of the kickoff, $Kicked, and the two lines of the page moved it to the commit of the render, $Sha, with nothing changed there (git rev-parse HEAD before and after, git status --porcelain after)"
}

# from here on the guide, as it lies in the folder of the film
$PinBlank = @(Lines-Of $Guide 'Step 7. The check of the pin' 1 1)[0]
$PinLine = $PinBlank.Replace('<the 40 characters>', $Sha)
$Machine = @(Lines-Of $Guide 'Step 8. The packages, the build and the machine' 1 2)
$SayMachine = @(Lines-Of $Guide 'Step 8. The packages, the build and the machine' 2 1)[0]
$TestLine = @(Lines-Of $Guide 'Step 9. The short test' 1 1)[0]
$SayTest = @(Lines-Of $Guide 'Step 9. The short test' 2 1)[0]
$YesRender = @(Lines-Of $Guide 'Step 10. The yes for the render' 1 1)[0]
$RenderLine = @(Lines-Of $Guide 'Step 11. The render' 1 1)[0]
$CheckLine = @(Lines-Of $Guide 'Step 12. The check of the two files' 1 1)[0]
$YesSend = @(Lines-Of $Guide 'Step 13. The yes for the sending' 1 1)[0]
$StatusLine = @(Lines-Of $Guide 'How every line of this page behaves' 1 1)[0]
$Ffmpeg = @(Lines-Of $Guide 'If a program is missing' 1 5)

# step 7 and step 8, as the PC runs them: no switch of the tool's tests
Remove-Item Env:HANDOFF_TEST -ErrorAction SilentlyContinue
$TempAtFirst = @(Temp-Names)
$CacheAtFirst = Temp-Size 'node-compile-cache'
Line 'pin-unfilled' '127' $PinBlank 'reserved for future use'
Line 'pin' '0' $PinLine "(?m)^PASS: pin $Sha engine 62116dac6f36b935 plan f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8$"
if (-not $script:LastOk) {
  Note 'PROBLEM: the check of the pin did not pass, so nothing is drawn'
  Leave 1
}
$setup = Timed { Line 'setup' '0' $Machine[0] '(?m)^PASS: .*62116dac6f36b935' }
$first = Timed { Line 'doctor-first' '1' $Machine[1] '(?m)^FAIL: ' }
if (($script:LastOut -join "`n") -match 'If a program is missing') {
  Note 'MEASURED: the first doctor missed FFmpeg on this machine and named the section of the guide that puts it under programs\'
} else {
  Note 'the first doctor did not miss FFmpeg, so this machine has one of its own; the five lines of the guide are run all the same'
}
Note "MEASURED: setup took $setup s and the first doctor $first s"

# FFmpeg under programs\, the five lines of the guide
Line 'ffmpeg-folder' '0' $Ffmpeg[0]
$download = Timed { Line 'ffmpeg-download' '0' $Ffmpeg[1] }
Line 'ffmpeg-sum' '0' $Ffmpeg[2] '(?m)^PASS: the file is the one named here'
if ($script:LastOk) {
  $unpack = Timed { Line 'ffmpeg-unpack' '0' $Ffmpeg[3] }
  Line 'ffmpeg-version' '0' $Ffmpeg[4] '(?m)^ffmpeg version 8\.0\.1'
  Note "MEASURED: the download of FFmpeg took $download s and its unpacking $unpack s"
}

# the doctor again as the PC runs it: with every program there it opens the browser, and a machine without a card is refused
$second = Timed { Line 'doctor-without-a-card' '1' $Machine[1] '(?m)^FAIL: ' }
$DoctorSaid = $script:LastOut -join "`n"
if ($DoctorSaid -match 'If a program is missing') {
  Note 'PROBLEM: after the five lines of the guide the doctor still misses a program'
} elseif ($DoctorSaid -match 'not on a graphics card\. A film drawn this way would take weeks and is refused') {
  Note "MEASURED: with every program there the doctor took $second s and refused this machine because software draws on it: $(Short (Last-Line))"
} else {
  Note "with every program there the doctor took $second s and failed, for another reason than the one it gives where software draws: $(Short (Last-Line))"
}

Note 'A SUBSTITUTION OF THE PROOF: from here on the lines run with HANDOFF_TEST set, the switches of the tool''s own tests: software may draw, since this machine has no graphics card, and the film is made at the small size of those tests. The short test draws with the film''s own draw tool; the pictures of the render come from the stand in of the tests.'
$env:HANDOFF_TEST = 'small,software'
$watch = Start-Sampler 'doctor'
$From = [DateTime]::UtcNow.Ticks
$doctor = Timed { Line 'doctor' '0' $Machine[1] '(?m)^PASS: ' -Above '\(the folder programs of the render\), the picture encoder libx264 yes, the sound encoder aac yes' }
$DoctorOk = $script:LastOk
$Life = Stop-Sampler $watch 'doctor'
if (-not $DoctorOk) {
  Note 'PROBLEM: the doctor did not pass with FFmpeg under programs\, so nothing is drawn'
  Leave 1
}

# the doctor once more, ended by the tool at a time limit of the tool's tests while its browser is open, and the list
# of processes after it. The limit is the middle of the seconds in which the doctor before it had its Chrome.
$Limit = [Math]::Max(2, [int]($doctor * 0.6))
if ($Life.first) {
  $Opened = [int](($Life.first - $From) / 10000000)
  $Closed = [int](($Life.last - $From) / 10000000)
  $Limit = [Math]::Max(1, [int](($Opened + $Closed) / 2))
  Note "MEASURED: the doctor took $doctor s, and the looks saw its Chrome from second $Opened to second $Closed; the doctor that follows is ended in the middle of that, at $Limit s"
} else {
  Note "MEASURED: the doctor took $doctor s, and the looks saw no Chrome of its own; the doctor that follows is ended at 60 % of that, $Limit s"
}
$env:HANDOFF_TEST = "small,software,short-limit=$Limit"
$watch = Start-Sampler 'doctor-ended-at-its-limit'
Line 'doctor-ended-at-its-limit' '1' $Machine[1] 'was ended here with all it started' -Once
Left-After 'doctor-ended-at-its-limit' "the doctor that the tool ended at its limit of $Limit s" (Stop-Sampler $watch 'doctor-ended-at-its-limit') 3 'chrome\.exe'
$env:HANDOFF_TEST = 'small,software'
Line 'doctor-after-the-limit' '0' $Machine[1] '(?m)^PASS: '
if (-not $script:LastOk) {
  Note 'PROBLEM: after the doctor that was ended at its limit the doctor did not pass again, so nothing is drawn'
  Leave 1
}
Temp-New 'after setup and the five doctors' $TempAtFirst
$TempBeforeTest = @(Temp-Names)
Pc-Says 'say-machine' @("After BUILDER $($script:B). $(Clock), PIN, SETUP AND DOCTOR PASSED.") $SayMachine

# step 9, the short test with the film's own draw tool, and its entry with the sheets
$test = Timed { Line 'test' '0' $TestLine '(?m)^PASS: ' }
$TestPassed = $script:LastOk
$TestLast = Last-Line
$Sheets = @(Get-ChildItem -LiteralPath "$Hand\test" -File -Filter 'test-sheet-*.jpg' -ErrorAction SilentlyContinue)
Note "MEASURED: the short test took $test s; its sheets: $(($Sheets | ForEach-Object { "$($_.Name) $($_.Length) bytes" }) -join ', ')"
Temp-New 'after the short test' $TempBeforeTest
$word = 'FAILED'
if ($TestPassed) { $word = 'PASSED' }
if ($Sheets.Count -eq 3) {
  Pc-Says 'say-test' @("After BUILDER $($script:B). $(Clock), THE SHORT TEST $word.", $TestLast) $SayTest
} else {
  Note "PROBLEM: the short test left $($Sheets.Count) of its three sheets, so its entry carries the report alone"
  Pc-Says 'say-test' @("After BUILDER $($script:B). $(Clock), THE SHORT TEST $word. The test ended before it could make its sheets.", $TestLast) ($SayTest.Substring(0, $SayTest.IndexOf('report-test.txt') + 15))
}
if (-not $TestPassed) {
  Note 'A SUBSTITUTION OF THE PROOF: the short test did not pass, which the verdict counts. So that the lines after it are still proven in this run, a Builder entry says GO render.'
  Builder-Says 'builder-go-after-the-test' 'the proof: the short test did not pass on this machine, and the render of the stand in goes on all the same.' 'GO render'
}

# step 10 and step 11: the yes, the render, a STOP in its middle, the list of processes, the GO, the render to its end
Builder-Says 'builder-word' 'the proof: a word that asks for nothing, written before the yes for the render. No line of this flow reads it.' ''
$WordN = $script:B
Line 'approve-render' '0' $YesRender '(?m)^PASS: '
Note 'A SUBSTITUTION OF THE PROOF: for the render two more switches of the tool''s tests are set. The line of the render follows the work for 20 s a call, where the line of the PC follows it for 510 s. The render writes an entry of its own every 240 s, where the render of the PC writes one every 30 minutes.'
$env:HANDOFF_TEST = 'small,software,stand-in-draw,fast-watch,entry-seconds=240'
$TempBeforeRender = @(Temp-Names)
$watch = Start-Sampler 'render-stopped'
Line 'render-started' '3' $RenderLine '(?m)^RUNNING: ' -Once
$Named = @(Last-Line)
# the child that keeps the machine awake has its temp folder in the clone: the tool makes it before the child starts
$AwakeTemp = "$Film\out\work\t\awake"
if (Test-Path -LiteralPath $AwakeTemp) {
  Note "MEASURED: while the render runs, the temp folder of the child that keeps the machine awake is there in the clone, out\work\t\awake, and holds: $(Short ((@(Get-ChildItem -LiteralPath $AwakeTemp -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })) -join ', '))"
} else {
  Note 'PROBLEM: while the render runs, the temp folder of the child that keeps the machine awake is not there in the clone (out\work\t\awake)'
}
Line 'render-names-the-word' '3' $RenderLine '(?m)^RUNNING: ' -Once
$Named += Last-Line
if (@($Named | Where-Object { $_ -match "^RUNNING: BUILDER $WordN is new in the channel" }).Count) {
  Note "MEASURED: BUILDER $WordN, a word that the yes for the render brought into the clone and that no step had read, was named by one of the first two lines of the render"
} else {
  Note "PROBLEM: BUILDER $WordN, a word that the yes for the render brought into the clone and that no step had read, was not named by the first two lines of the render: $(Short $Named[0]) | $(Short $Named[1])"
}
Builder-Says 'builder-stop' 'the proof: a stop in the middle of the render.' 'STOP'
$stop = Timed { Line 'render-stopped' '1' $RenderLine 'says STOP: the render ended here' }
$StopLast = Last-Line
Left-After 'render-stopped' 'the render that a STOP ended' (Stop-Sampler $watch 'render-stopped') 3 'powershell\.exe'
Note "MEASURED: $stop s from the Builder's STOP in the channel to the last line of the render that names it"
Temp-New 'after the render that a STOP ended' $TempBeforeRender
if ($script:TempNew.Count) { Note "PROBLEM: the render that a STOP ended left $($script:TempNew.Count) new names in the temp folder of the user, where the child that keeps the machine awake has its temp folder in the clone: $(Short ($script:TempNew -join ', '))" }
$TempBeforeWait = @(Temp-Names)
Line 'wait-stop' '0' "$Wait --after $($script:B - 1)" "(?m)^NEW: BUILDER $($script:B) to $($script:B)$" -Once
Temp-New 'after the line that waits for a Builder entry' $TempBeforeWait
$TempBeforeWhole = @(Temp-Names)
Pc-Says 'say-stopped' @("After BUILDER $($script:B). $(Clock), THE RENDER ENDED AT THE STOP.", $StopLast) "$SayLine --files $Hand\report-render.txt"
Line 'render-held' '1' $RenderLine 'says STOP for render, and no later Builder entry says GO render' -Once
Builder-Says 'builder-go-render' 'the proof: the stop is lifted for the render alone.' 'GO render'
$GoN = $script:B
Builder-Says 'builder-word-again' 'the proof: a second word that asks for nothing, written behind the GO. No line of this flow reads it.' ''
$render = Timed { Line 'render' '0' $RenderLine '(?m)^PASS: the render is whole: 4608 pictures of the cut in 21 pieces and the opening in 2' }
$RenderLast = Last-Line
if (@($script:LastOut | Where-Object { $_ -match "^RUNNING: BUILDER $GoN to $($GoN + 1) are new in the channel" }).Count) {
  Note "MEASURED: after the GO the line of the render named BUILDER $GoN to $($GoN + 1) as new, the GO and the word behind it"
} else {
  Note "PROBLEM: after the GO no line of the render named BUILDER $GoN to $($GoN + 1) as new, the GO and the word behind it"
}
Left-After 'render' 'the render that ended whole' $null 0 ''
Temp-New 'after the render that ended whole' $TempBeforeWhole
$Own = @(git -C $Origin show "${Branch}:relay/from-pc.md" 2>$null | Where-Object { $_ -match 'RENDER GOES ON' })
if ($Own.Count -and $Own[0] -notmatch "^After BUILDER $GoN\. ") {
  Note "PROBLEM: the first entry of the render does not begin After BUILDER $GoN., the GO, which is the last Builder entry a step had read; BUILDER $($GoN + 1) only lay in the clone: $(Short $Own[0])"
} elseif ($Own.Count) {
  Note "MEASURED: the render took $render s after the GO and wrote $($Own.Count) entries of its own into the channel. The first begins After BUILDER $GoN., the GO, and not with BUILDER $($GoN + 1), which only lay in the clone: $(Short $Own[0])"
} elseif ($render -ge 300) {
  Note "PROBLEM: the render took $render s after the GO and wrote no entry of its own into the channel, with one due every 240 s"
} else {
  Note "PROBLEM: the render took $render s after the GO, too short for an entry of its own, with one due every 240 s, so this run does not prove the entries of the render"
}
Pc-Says 'say-render' @("After BUILDER $($script:B). $(Clock), THE RENDER IS WHOLE.", $RenderLast) "$SayLine --files $Hand\report-render.txt"

# step 12: the check, and its record held against the two files by this flow's own reading
$check = Timed { Line 'check' '0' $CheckLine '(?m)^PASS: both films are whole and proven' }
$CheckLast = Last-Line
$Bad = @()
try {
  $rec = Get-Content -Raw -LiteralPath "$Hand\check.json" | ConvertFrom-Json
  $marks = Get-Content -Raw -LiteralPath "$Film\render\film\MARKS.json" | ConvertFrom-Json
  if ($rec.verdict -ne 'PASS') { $Bad += "verdict $($rec.verdict)" }
  if ($rec.pin -ne $Sha) { $Bad += "pin $($rec.pin)" }
  if ($rec.engine -ne $marks.engine) { $Bad += "engine $($rec.engine)" }
  if ($rec.planSha256 -ne $marks.planSha256) { $Bad += "planSha256 $($rec.planSha256)" }
  if (@($rec.files).Count -ne 2) { $Bad += "$(@($rec.files).Count) files" }
  foreach ($f in @($rec.files)) {
    $fields = @($f.PSObject.Properties | ForEach-Object { $_.Name }) -join ','
    if ($fields -ne 'name,path,bytes,sha256') { $Bad += "the fields of a file are $fields" }
    if (-not ([string]$f.path).StartsWith("$Film\")) { $Bad += "the path $($f.path) is not whole" }
    if (-not (Test-Path -LiteralPath $f.path)) {
      $Bad += "no file at $($f.path)"
    } else {
      if ((Get-Item -LiteralPath $f.path).Length -ne $f.bytes) { $Bad += "$($f.name) has $((Get-Item -LiteralPath $f.path).Length) bytes and the record says $($f.bytes)" }
      if ((Get-FileHash -Algorithm SHA256 -LiteralPath $f.path).Hash.ToLower() -ne $f.sha256) { $Bad += "the sum of $($f.name) is not the one of the record" }
    }
  }
} catch {
  $Bad += "check.json could not be read: $($_.Exception.Message)"
}
if ($Bad.Count) {
  Note "PROBLEM: check.json does not hold what the sending reads: $($Bad -join '; ')"
} else {
  Note "MEASURED: the check took $check s; check.json says PASS with the pin of this run, the engine and the plan of the marks, and two files, each with name, path, bytes and sha256 alone, each path whole, the bytes and the SHA-256 equal to the file by Get-Item and Get-FileHash: $((@($rec.files) | ForEach-Object { "$($_.name), $($_.bytes) bytes" }) -join '; ')"
}
Pc-Says 'say-check' @("After BUILDER $($script:B). $(Clock), THE CHECK OF THE FILES PASSED.", $CheckLast) "$SayLine --files $Hand\report-check.txt"

# step 13: the STOP still holds the sending, until a Builder entry says GO send
Line 'approve-send-held' '1' $YesSend 'says STOP for send, and no later Builder entry says GO send'
Builder-Says 'builder-go-send' 'the proof: the stop is lifted for the sending.' 'GO send'
Line 'approve-send' '0' $YesSend '(?m)^PASS: '
Line 'status' '0' $StatusLine 'the records stand at step 14, send'
Temp-New 'at the end, counted from before the first line of the tool,' $TempAtFirst
$fate = @($DoctorNew | ForEach-Object {
  $it = Get-Item -LiteralPath (Join-Path $env:TEMP $_) -Force -ErrorAction SilentlyContinue
  if (-not $it) {
    "$_ is gone"
  } elseif ($it.PSIsContainer) {
    $size = Temp-Size $_
    "$_ is there, a folder of $($size.files) files and $($size.bytes) bytes"
  } else {
    "$_ is there, a file of $($it.Length) bytes"
  }
})
Note "MEASURED: of the $($DoctorNew.Count) names that were new in the temp folder of the user after the first doctor of the kickoff, at the end: $(Short-Of ($fate -join '; ') 900)"
if ($script:TempCache.files -ne $CacheAtFirst.files -or $script:TempCache.bytes -ne $CacheAtFirst.bytes) {
  Note "PROBLEM: Node's cache of compiled code in the temp folder of the user changed while the render's tool worked, from $($CacheAtFirst.files) files and $($CacheAtFirst.bytes) bytes to $($script:TempCache.files) files and $($script:TempCache.bytes) bytes: the tool tells every node process it starts to keep none"
} else {
  Note "MEASURED: Node's cache of compiled code in the temp folder of the user holds $($CacheAtFirst.files) files and $($CacheAtFirst.bytes) bytes before the first line of the render's tool and the same after its last: setup, the doctors, the short test, the render and the check laid nothing into it. What it holds came from the lines of the kickoff."
}

# The line that the guide gives the owner for the empty folders a wait line may leave in his temp folder. A machine
# does not always leave one, so the flow lays three folders there itself: an empty one of that form, which the line
# must take, and a full one of that form and an empty one of another name, which it must leave.
function Empty-Kept { return @(Get-ChildItem -LiteralPath $env:TEMP -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -cmatch '^[a-z0-5]{8}$' -and -not (Get-ChildItem -LiteralPath $_.FullName -Force) } | ForEach-Object { $_.Name }) }
$OwnerLine = [regex]::Match((Get-Content -Raw -LiteralPath $Guide), 'in a PowerShell of his own, which takes away the empty folders of that kind in his temp folder and nothing else: `([^`]+)`').Groups[1].Value
$KeptBefore = @(Empty-Kept)
$LaidEmpty = Join-Path $env:TEMP 'pr0of5aa'
$LaidFull = Join-Path $env:TEMP 'pr0of5bb'
$LaidOther = Join-Path $env:TEMP 'proof-of-the-flow'
foreach ($d in $LaidEmpty, $LaidFull, $LaidOther) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
[System.IO.File]::WriteAllText((Join-Path $LaidFull 'kept.txt'), 'a file of the proof')
Note "A SUBSTITUTION OF THE PROOF: a machine does not always leave an empty folder after a wait line, and this one left $($KeptBefore.Count). So for the line of the owner this flow lays three folders into the temp folder of the user itself: an empty one of that form, a full one of that form, and an empty one of another name."
if (-not $OwnerLine) {
  Note 'PROBLEM: the guide does not hold the line for the owner that takes away the empty folders in his temp folder'
} else {
  Line 'owner-clears-temp' '0' $OwnerLine
  $KeptAfter = @(Empty-Kept)
  if ($KeptAfter.Count -or (Test-Path -LiteralPath $LaidEmpty)) {
    Note "PROBLEM: after the line of the owner $($KeptAfter.Count) empty folders of that kind still lie in the temp folder of the user: $(Short ($KeptAfter -join ', '))"
  } elseif (-not ((Test-Path -LiteralPath (Join-Path $LaidFull 'kept.txt')) -and (Test-Path -LiteralPath $LaidOther))) {
    Note 'PROBLEM: the line of the owner took more than the empty folders of its one kind: the full folder of that form or the empty folder of another name is gone'
  } else {
    Note "MEASURED: the line that the guide gives the owner took away the empty folder of that kind which this flow laid and the $($KeptBefore.Count) which the machine had ($(Short ($KeptBefore -join ', '))), and left the full folder of that form and the empty folder of another name"
  }
}
Remove-Item -LiteralPath $LaidEmpty, $LaidFull, $LaidOther -Recurse -Force -ErrorAction SilentlyContinue
Line 'chrome-folders-after' '0' $ChromeList 'chrome\.exe'
$changed = Chrome-Changed $ChromeBefore @($script:LastOut | Where-Object { $_.Trim() })
if ($changed) {
  Note "PROBLEM: the folders of the installed Chrome do not hold the names they held before the first doctor of the kickoff: $changed"
} else {
  Note "MEASURED: the folders of the installed Chrome, $($ChromeDirs -join ' and '), hold the same $($ChromeBefore.Count) names after the last line of the tools as before the first doctor of the kickoff: no Chrome that the doctor of the kickoff or the render's tool started laid a name beside the binary"
}
# the sending: by the page of the sending tools where the run asks for it, and left out everywhere else
if ($env:PROOF_SEND) {
  . (Join-Path $Help 'send.ps1')
} else {
  Note 'NOT RUN: step 14 of the guide, the sending. The job that sends runs it by the page of the sending tools; this job ends at the yes for the sending.'
}

# Two measures that make no verdict. What Node does with a file that another process holds open, with the tool's
# patience and without it.
try {
  foreach ($l in @(node (Join-Path $Help 'held.mjs') $Film (Join-Path $env:RUNNER_TEMP 'held') 2>&1 | ForEach-Object { [string]$_ } | Where-Object { $_.Trim() })) { Note (Short-Of $l 900) }
} catch {
  Note "NOT MEASURED: the file that another process holds: $($_.Exception.Message)"
}
# What the execution policy of a PC does to the two lines of the guide whose commands Windows PowerShell keeps in
# script modules. Each child says its own policy first, and a script file shows that the policy is in force there.
try {
  $n = 0
  $file = Join-Path $env:RUNNER_TEMP 'policy-file.ps1'
  Write-Lf $file @("'a script file ran'")
  foreach ($policy in 'Restricted', 'AllSigned') {
    Under-Policy $policy 'the line of the guide for the sum of FFmpeg' $Ffmpeg[2]
    $n++
    $to = Join-Path $env:RUNNER_TEMP "policy-$n"
    Under-Policy $policy 'the line of the guide that unpacks FFmpeg, into another folder, and counted the files there' ($Ffmpeg[3].Replace("-DestinationPath $Root\programs", "-DestinationPath $to") + "; (Get-ChildItem -LiteralPath $to -Recurse -File).Count")
    Under-Policy $policy 'a script file of this flow, which that policy must refuse' "& '$file'"
  }
  Note "MEASURED, no verdict: the folder the guide's own line unpacked holds $(@(Get-ChildItem -LiteralPath "$Root\programs\ffmpeg-8.0.1-essentials_build" -Recurse -File -ErrorAction SilentlyContinue).Count) files"
} catch {
  Note "NOT MEASURED: the execution policy: $($_.Exception.Message)"
}
Leave 0
