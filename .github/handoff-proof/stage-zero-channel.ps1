# The channel in stage zero on the hosted Windows machine, in the order of the steps of the page. Dot sourced by
# stage-zero.ps1 when the run names a channel branch; the kickoff's second line has cloned that branch from GitHub
# into C:\render\snow-globe-4k\relay by then. Every line of Claude Code is taken out of the page as it stands in
# that clone, the page Claude Code would read. This job is given no leave to write to GitHub. So the gate proves
# what a push without access does, twice, and from there on the origin of the clone is a bare copy on this machine,
# which the notes name as a substitution: the push of the owner and every later entry go there.
$Relay = "$Root\relay"
$Page = "$Relay\relay\README.md"
$Origin = 'C:\render\proof-origin.git'
$Builder = 'C:\render\proof-builder'
$Tool = "node $Root\tool\tools\relay.mjs"
$NoBom = New-Object System.Text.UTF8Encoding($false)
function Write-Lf([string]$file, [string[]]$lines) { [System.IO.File]::WriteAllText($file, ($lines -join "`n") + "`n", $NoBom) }
function Page-Line([string]$heading, [int]$block, [int]$line, [int]$count) {
  $got = @(node $Pick $Page $heading $block)
  if ($LASTEXITCODE -ne 0 -or $got.Count -ne $count) {
    Note "PROBLEM: block $block under '$heading' of the page in the channel was not read as $count lines ($($got.Count) read)"
    exit 1
  }
  return $got[$line - 1]
}
function Awake-Children { return @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'EncodedCommand' }).Count }
function Clock { return (Get-Date).ToString('h:mm:ss tt', [System.Globalization.CultureInfo]::InvariantCulture) }
function Said([string]$what) { return ($script:LastOut -join "`n") -match $what }

# what the clone holds
$Held = @(git -C $Relay ls-files) -join ','
if ($Held -ne 'relay/KICKOFF.md,relay/README.md,relay/from-builder.md,relay/from-pc.md,vercel.json') { Note "the channel holds more than its five first files, which a rehearsal may: $Held" }
$Vercel = [System.IO.File]::ReadAllBytes("$Relay\vercel.json")
if ([System.Text.Encoding]::ASCII.GetString($Vercel) -ne "{`"git`":{`"deploymentEnabled`":false}}`n") { Note 'PROBLEM: vercel.json of the channel is not the 36 bytes that switch deployments off' } else { Note 'MEASURED: vercel.json of the channel is the 36 bytes that switch deployments off, as cloned on Windows' }
$Mine = ((Get-Content -Raw -LiteralPath (Join-Path $Texts 'README.md')) -replace "`r", '').Replace('{{TOOL_COMMIT}}', $env:GITHUB_SHA).Replace('{{RELAY_BRANCH}}', $env:PROOF_RELAY).Replace('{{RENDER_BRANCH}}', $env:STAGE_ZERO_RENDER_BRANCH).Replace('{{PARTS_BRANCH}}', $env:STAGE_ZERO_PARTS_BRANCH)
$Theirs = (Get-Content -Raw -LiteralPath $Page) -replace "`r", ''
if ($Theirs -ne $Mine.Replace('{{REPO}}', $env:STAGE_ZERO_REPO) -and $Theirs -ne $Mine.Replace('{{REPO}}', "$($env:STAGE_ZERO_REPO).git")) { Note 'the page in the channel is not the page of this commit; the lines of the entries, the wait and the commits below are those of the channel' } else { Note 'MEASURED: the page in the channel is the page of this commit with the repository, the commit and the branches filled in' }

$SayLine = Page-Line 'To write an entry' 1 1 1
$WaitLine = Page-Line 'To wait' 1 1 1
$SayDoctor = Page-Line 'What you do on the kickoff alone' 2 1 1
$Restart = Page-Line 'After a restart of yourself' 1 1 1
$PinLines = @(1..2 | ForEach-Object { Page-Line 'When a Builder entry names a commit' 1 $_ 2 })
$ToolLines = @(1..2 | ForEach-Object { Page-Line 'When a Builder entry names a commit' 2 $_ 2 })
$SendLines = @(1..2 | ForEach-Object { Page-Line 'When a Builder entry names a commit' 3 $_ 2 })
$PlainRead = Page-Line 'If the tool itself fails' 1 1 1
$PlainWrite = Page-Line 'If the tool itself fails' 2 1 1
if ($WaitLine -notmatch ' --after N$') {
  Note 'PROBLEM: the waiting line of the page does not end with --after N'
  exit 1
}
$Wait = $WaitLine -replace ' --after N$', ''
$OwnerPush = "git -C $Root\relay push"
if (-not $Theirs.Contains('`' + $OwnerPush + '`')) { Note 'PROBLEM: the page does not hold the line that the owner runs at the gate' }
$Sha = $env:GITHUB_SHA

# step 2 of the page, the gate: the first entry, on a machine that may not write to GitHub, then run again as it stands
$Before = Awake-Children
Write-Lf "$Root\notes\entry.txt" @("After BUILDER 0. $(Clock), KICKOFF TAKEN. node $NodeSays, git $GitSays.")
$s1 = Timed { Line 'gate-without-access' '1' $SayLine '(?m)^SAID: PC 1 in [0-9a-f]{40}, NOT PUSHED: ' }
$Refused = $script:LastOk
$s2 = Timed { Line 'gate-again-without-access' '1' $SayLine '(?ms)^SAME: this text is PC 1 already, and nothing was added a second time$.*^SAID: PC 1 in [0-9a-f]{40}, NOT PUSHED: ' }
if ($Refused -and $script:LastOk) { Note "MEASURED: without leave to write, the line of the gate ended after $s1 s with NOT PUSHED and exit code 1, and run again as it stands after $s2 s with SAME, NOT PUSHED and exit code 1; git asked nothing" }
if ($s1 -gt 150 -or $s2 -gt 150) { Note "PROBLEM: the line of the gate took $s1 s and $s2 s; a push without access must fail by itself, quickly" }

# A SUBSTITUTION OF THE PROOF: the origin of the clone from here on, standing where GitHub stood before PC 1
$Base = [string](git -C $Relay rev-parse "refs/remotes/origin/$env:PROOF_RELAY")
git clone --quiet --bare $Relay $Origin 2>&1 | Out-Null
git -C $Origin update-ref "refs/heads/$env:PROOF_RELAY" $Base
git -C $Relay remote set-url origin $Origin
git clone --quiet -c core.autocrlf=false --branch $env:PROOF_RELAY $Origin $Builder 2>&1 | Out-Null
if (-not (Test-Path -LiteralPath "$Builder\relay\from-pc.md")) {
  Note 'PROBLEM: the copy of the channel on this machine could not be made'
  exit 1
}
if ((Get-Content -Raw -LiteralPath "$Builder\relay\from-pc.md") -match '(?m)^## PC 1,') { Note 'PROBLEM: the copy of the channel holds PC 1 before the push of the owner' }
Note "A SUBSTITUTION OF THE PROOF: from here on origin of relay\ is $Origin, a bare copy on this machine that stands where GitHub stood before PC 1, and the Builder's entries come from a second clone of it, $Builder. The push of the owner and every line of Claude Code are run as the page has them."

# what the owner does at the gate, and the line of the gate again as it stands
Line 'owner-push' '0' $OwnerPush
$s3 = Timed { Line 'gate-pushed' '0' $SayLine '(?ms)^SAME: this text is PC 1 already, and nothing was added a second time$.*^SAID: PC 1 in [0-9a-f]{40}, pushed$' }
$AtGate = Since
Note "MEASURED: $AtGate s from the first line of the kickoff to PC 1 pushed and read back. Of these the line of the gate took $s1 s and $s2 s without access, which a PC with access does not spend, and $s3 s with it; the push went to the copy on this machine and not to GitHub."

# steps 3 and 4: the first doctor, and its report as the second entry
Step-Doctor
Line 'say-doctor' '0' $SayDoctor '(?m)^SAID: PC 2 in [0-9a-f]{40}, pushed$'

# steps 5 and 6: the programs of the render, and the third entry with their last lines
Step-Programs
Write-Lf "$Root\notes\entry.txt" (@("After BUILDER 0. $(Clock), the programs of the render on the hosted proof.") + $script:Programs)
Line 'say-programs' '0' $SayLine '(?m)^SAID: PC 3 in [0-9a-f]{40}, pushed$'

# step 7, before the word to the owner: the two lines of the page that would else run first after he has left
$Kept = @{ GIT_TERMINAL_PROMPT = $env:GIT_TERMINAL_PROMPT; GCM_INTERACTIVE = $env:GCM_INTERACTIVE }
Line 'leave-restart-line' '0' $Restart
Line 'leave-plain-read' '0' $PlainRead
foreach ($n in @($Kept.Keys)) { [Environment]::SetEnvironmentVariable($n, $Kept[$n], 'Process') }
$AtLeave = Since
Note "MEASURED: $AtLeave s from the first line of the kickoff to PC 3 pushed and read back, where Claude Code tells the owner that he may leave"

# step 8: the wait, with nothing new
$s = Timed { Line 'wait-nothing-new' '3' "$Wait --after 0 --seconds 20 --every 5 --alive-minutes 0" '(?m)^WAITING: no whole Builder entry after 0$' -Once }
$Awake = @($script:LastOut | Where-Object { $_ -match '^AWAKE: ' })
if ($Awake.Count -ne 1) { Note "PROBLEM: the waiting line printed $($Awake.Count) AWAKE lines" } else { Note "MEASURED on Windows, the waiting line after $s s: $($Awake[0])" }
if ($Awake.Count -eq 1 -and $Awake[0] -match 'could not|nothing keeps') { Note 'PROBLEM: the waiting line did not keep this machine awake' }

# after a restart: a wait of the session before that is still alive is shown by the line of the page, and ends by itself
$Alive = Start-Process -FilePath 'node' -ArgumentList @("$Root\tool\tools\relay.mjs", 'wait', '--clone', $Relay, '--after', '0', '--seconds', '25', '--every', '5') -PassThru
Start-Sleep -Seconds 5
Line 'restart-line' '0' $Restart 'relay\.mjs wait'
if ($Alive.WaitForExit(120000)) { Note 'MEASURED: the line of the page showed a wait that was left alive, and that wait ended by itself' } else { Note 'PROBLEM: the wait that was left alive did not end by itself in 120 s' }

# a Builder entry that names the three kinds of commit, each the commit of this run
Write-Lf 'C:\render\proof-builder-1.txt' @("$(Clock), the hosted proof: the three kinds of commit, each the commit of this run.", "TOOL COMMIT $Sha", "RENDER PIN $Sha", "SEND TOOLS $Sha")
Line 'builder-say-1' '0' "$Tool builder-say --clone $Builder --text C:\render\proof-builder-1.txt" '(?m)^SAID: BUILDER 1 in [0-9a-f]{40}, pushed$'
Line 'wait-new' '0' "$Wait --after 0" '(?m)^NEW: BUILDER 1 to 1$' -Once
foreach ($k in 'TOOL COMMIT', 'RENDER PIN', 'SEND TOOLS') { if (-not (Said "(?m)^$k $Sha$")) { Note "PROBLEM: the waiting line did not print the entry with its line $k" } }
$s = Timed { Line 'pin-fetch' '0' $PinLines[0].Replace('<the 40 characters>', $Sha) }
Note "MEASURED: the fetch of a commit that film\ holds already took $s s"
Line 'pin-checkout' '0' $PinLines[1].Replace('<the 40 characters>', $Sha) 'HEAD is now at '
$s = Timed { Line 'tool-commit-fetch' '0' $ToolLines[0].Replace('<the 40 characters>', $Sha) }
Note "MEASURED: the fetch of a commit that tool\ holds already took $s s"
Line 'tool-commit-checkout' '0' $ToolLines[1].Replace('<the 40 characters>', $Sha) 'HEAD is now at '
$s = Timed { Line 'send-tools-fetch' '0' $SendLines[0].Replace('<the 40 characters>', $Sha) }
$s2 = Timed { Line 'send-tools-checkout' '0' $SendLines[1].Replace('<the 40 characters>', $Sha) 'HEAD is now at ' }
$SendTop = @(Get-ChildItem -LiteralPath "$Root\send" -Force | Where-Object { $_.Name -ne '.git' -and $_.PSIsContainer } | ForEach-Object { $_.Name }) -join ', '
if (Test-Path -LiteralPath "$Root\send\tools\relay.mjs") { Note "MEASURED: send\, empty until then, took the commit in $s s and $s2 s; its folders: $SendTop" } else { Note 'PROBLEM: send\ does not hold its folder tools after the two lines of the page' }

# an entry that comes while the line of the page blocks, as it stands, with its 60 seconds between two readings
Write-Lf 'C:\render\proof-builder-2.txt' @("$(Clock), the hosted proof: an entry that comes while the PC waits.", 'STOP')
$Late = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -ArgumentList @('-NoProfile', '-NonInteractive', '-Command', "Start-Sleep -Seconds 20; $Tool builder-say --clone $Builder --text C:\render\proof-builder-2.txt *> C:\render\proof-builder-2.out.txt") -PassThru
$s = Timed { Line 'wait-blocks' '0' "$Wait --after 1" '(?m)^NEW: BUILDER 2 to 2$' -Once }
$Stopped = Said '(?m)^STOP: in BUILDER 2$'
if (-not $Late.WaitForExit(120000)) { Note 'PROBLEM: the late Builder entry did not end in 120 s' }
$LateSaid = ''
if (Test-Path -LiteralPath 'C:\render\proof-builder-2.out.txt') { $LateSaid = (Get-Content -Raw -LiteralPath 'C:\render\proof-builder-2.out.txt') }
if ($LateSaid -notmatch 'SAID: BUILDER 2 in [0-9a-f]{40}, pushed') { Note "PROBLEM: the late Builder entry did not say that it was pushed: $LateSaid" }
if ($Stopped) { Note "MEASURED: the line of the page blocked $s s, until the entry that came 20 s after its start was read, and named its STOP" } else { Note 'PROBLEM: the waiting line did not name the STOP of BUILDER 2' }
if ($s -lt 20 -or $s -gt 150) { Note "PROBLEM: the waiting line returned after $s s; wanted is the reading after the entry came, 60 s after its start" }

# the entry that says it is alive, by short times through the tool's own switches, and the Builder's reading with the age
Line 'wait-alive' '3' "$Wait --after 2 --seconds 6 --every 4 --alive-minutes 0.01" '(?m)^WAITING: no whole Builder entry after 2$' -Once
Line 'pc-read' '0' "$Tool pc-read --clone $Builder --after 0" '(?m)^READ: PC 1 to [0-9]+$'
$Read = $script:LastOut -join "`n"
$AliveEntries = [regex]::Matches($Read, '(?m)^ALIVE: waiting for a Builder entry after BUILDER 2\.$').Count
if ($AliveEntries -lt 1) { Note 'PROBLEM: the PC log holds no ALIVE entry after the wait with a short time' } else { Note "MEASURED: the wait with a short time added $AliveEntries ALIVE entries to the PC log and pushed them" }
$Last = 0
if ($Read -match '(?m)^READ: PC 1 to ([0-9]+)$') { $Last = [int]$Matches[1] }
if ($Last -ne 3 + $AliveEntries) { Note "PROBLEM: the PC log holds $Last entries where the three written and the $AliveEntries ALIVE entries are wanted" }
if ($Read -match "(?m)^AGE: PC $Last, the last entry of the PC, was committed [0-9]+ minutes? ago$") { Note "MEASURED: the Builder's reading names the age of the last entry of the PC: $($Matches[0])" } else { Note 'PROBLEM: the reading of the Builder does not name the age of the last entry of the PC' }
$Next = $Last + 1

# without the tool: the two lines of the page, with an entry written by hand as the page says
Line 'plain-read' '0' $PlainRead
$Log = "$Relay\relay\from-pc.md"
[System.IO.File]::AppendAllText($Log, "`n## PC $Next, 3:00 PM Mountain, December 2`n`nAfter BUILDER 2. The hosted proof: an entry written by hand, without the tool.`n`nEND OF ENTRY $Next`n", $NoBom)
Line 'plain-write' '0' $PlainWrite '(?m)^[0-9a-f]{40} PC entry by hand$'
Line 'pc-read-plain' '0' "$Tool pc-read --clone $Builder --after $Last" "(?m)^READ: PC $Next to $Next`$"

# what is left behind
Start-Sleep -Seconds 12
$After = Awake-Children
if ($After -gt $Before) { Note "PROBLEM: $($After - $Before) PowerShell children of the waiting line are left 12 s after it ended" } else { Note 'MEASURED: no PowerShell child of the waiting line is left 12 s after it ended' }
$Cr = 0
foreach ($f in 'from-pc.md', 'from-builder.md', 'README.md', 'KICKOFF.md') { if ([System.IO.File]::ReadAllBytes("$Relay\relay\$f") -contains 13) { $Cr++ } }
if ($Cr) { Note "PROBLEM: $Cr of four files of the channel hold a carriage return on Windows" } else { Note 'MEASURED: the two logs and the two texts of the channel hold no carriage return on Windows' }
$Dirty = @(git -C $Relay status --porcelain)
if ($Dirty.Count) { Note "PROBLEM: the clone of the channel is not clean at the end: $($Dirty -join '; ')" } else { Note 'MEASURED: the clone of the channel is clean at the end' }
$Named = 0
foreach ($n in @($env:USERNAME, $env:USERPROFILE)) {
  if ($n) { foreach ($f in 'from-pc.md', 'from-builder.md') { if ((Get-Content -Raw -LiteralPath "$Relay\relay\$f").ToLower().Contains($n.ToLower())) { $Named++ } } }
}
if ($Named) { Note 'PROBLEM: a log of the channel holds the name or the folder of the user of this machine' } else { Note 'MEASURED: neither log of the channel holds the name or the folder of the user of this machine' }
$Who = @(git -C $Relay log --format='%an <%ae>' | Sort-Object -Unique) -join '; '
if ($Who -eq 'Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>') { Note "MEASURED: every commit of the channel, those made on this machine among them, is by $Who" } else { Note "PROBLEM: the commits of the channel are by $Who" }
$Commits = @(git -C $Relay rev-list HEAD).Count
$Trailers = @(git -C $Relay log --format=%b | Where-Object { $_ -eq 'Co-authored-by: Perplexity <noreply@perplexity.ai>' }).Count
if ($Commits -eq $Trailers) { Note "MEASURED: each of the $Commits commits of the channel ends with the one trailer line" } else { Note "PROBLEM: the channel holds $Commits commits and $Trailers trailer lines" }
foreach ($f in 'from-pc.md', 'from-builder.md') { Copy-Item -LiteralPath "$Relay\relay\$f" -Destination (Join-Path $env:PROOF_OUT $f) }
(git -C $Relay log --format='%H %P | %an | %s' ) | Set-Content -LiteralPath (Join-Path $env:PROOF_OUT 'channel-log.txt')
