# The channel in stage zero on the hosted Windows machine. Dot sourced by stage-zero.ps1 when the run names a channel
# branch; the kickoff's second line has cloned that branch from GitHub into C:\render\snow-globe-4k\relay by then.
# Every line of Claude Code is taken out of the page as it stands in that clone, the page Claude Code would read.
# This job is given no leave to write to GitHub. So the first entry proves what a push without access does, and from
# there on the origin of the clone is a bare copy on this machine, which the notes name as a substitution.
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
function Timed([scriptblock]$what) {
  $from = Get-Date
  & $what | Out-Null
  return [int]((Get-Date) - $from).TotalSeconds
}
function Awake-Children { return @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'EncodedCommand' }).Count }

# what the clone holds
$Held = @(git -C $Relay ls-files) -join ','
if ($Held -ne 'relay/KICKOFF.md,relay/README.md,relay/from-builder.md,relay/from-pc.md,vercel.json') { Note "the channel holds more than its five first files, which a rehearsal may: $Held" }
$Vercel = [System.IO.File]::ReadAllBytes("$Relay\vercel.json")
if ([System.Text.Encoding]::ASCII.GetString($Vercel) -ne "{`"git`":{`"deploymentEnabled`":false}}`n") { Note 'PROBLEM: vercel.json of the channel is not the 36 bytes that switch deployments off' } else { Note 'MEASURED: vercel.json of the channel is the 36 bytes that switch deployments off, as cloned on Windows' }
$Mine = (Get-Content -Raw -LiteralPath (Join-Path $Texts 'README.md')) -replace "`r", ''
$Theirs = (Get-Content -Raw -LiteralPath $Page) -replace "`r", ''
if ($Theirs -ne $Mine.Replace('{{REPO}}', $env:STAGE_ZERO_REPO) -and $Theirs -ne $Mine.Replace('{{REPO}}', ($env:STAGE_ZERO_REPO -replace '\.git$', ''))) { Note 'the page in the channel is not the page of this commit; the lines below are those of the channel' } else { Note 'MEASURED: the page in the channel is the page of this commit with the repository filled in' }

$FirstSay = Page-Line 'What you do on the kickoff alone' 2 1 1
$SayLine = Page-Line 'To write an entry' 1 1 1
$WaitLine = Page-Line 'To wait' 1 1 1
$CommitLines = @(1..5 | ForEach-Object { Page-Line 'When a Builder entry names a commit' 1 $_ 5 })
$PlainRead = Page-Line 'If the tool itself fails' 1 1 1
$PlainWrite = Page-Line 'If the tool itself fails' 2 1 1
if ($WaitLine -notmatch ' --after N$') {
  Note 'PROBLEM: the waiting line of the page does not end with --after N'
  exit 1
}
$Wait = $WaitLine -replace ' --after N$', ''

# the first entry, the line of the page as it stands, on a machine that may not write to GitHub
$Before = Awake-Children
$s = Timed { Line 'say-without-access' 'any' $FirstSay '(?m)^SAID: PC 1 in [0-9a-f]{40}, (pushed|NOT PUSHED: )' }
if ($script:LastCode -eq 1 -and (($script:LastOut -join "`n") -match '(?m)^SAID: PC 1 in [0-9a-f]{40}, NOT PUSHED: ')) {
  Note "MEASURED: without leave to write, the first entry ended after $s s with NOT PUSHED and exit code 1; git asked nothing"
} elseif ($script:LastCode -eq 0) {
  Note "this machine could write to GitHub after all: the first entry was pushed to $env:PROOF_RELAY in $s s"
} else {
  Note "PROBLEM: the first entry ended with $script:LastCode after $s s and neither pushed nor said NOT PUSHED"
}
if ($s -gt 150) { Note "PROBLEM: the first entry took $s s; a push without access must fail by itself, quickly" }

# A SUBSTITUTION OF THE PROOF: the origin of the clone from here on
git clone --quiet --bare $Relay $Origin 2>&1 | Out-Null
git -C $Relay remote set-url origin $Origin
git clone --quiet -c core.autocrlf=false --branch $env:PROOF_RELAY $Origin $Builder 2>&1 | Out-Null
if (-not (Test-Path -LiteralPath "$Builder\relay\from-pc.md")) {
  Note 'PROBLEM: the copy of the channel on this machine could not be made'
  exit 1
}
Note "A SUBSTITUTION OF THE PROOF: from here on origin of relay\ is $Origin, a bare copy of the clone on this machine, and the Builder's entries come from a second clone of it, $Builder. Every line of Claude Code is run as the page has it."

Write-Lf "$Root\notes\entry.txt" @('The hosted proof: an entry through the line of the page.', 'The first entry was made without leave to write to GitHub; it goes up with this one.')
Line 'say-entry' '0' $SayLine '(?m)^SAID: PC 2 in [0-9a-f]{40}, pushed$'

$s = Timed { Line 'wait-nothing-new' '3' "$Wait --after 0 --seconds 20 --every 5 --alive-minutes 0" '(?m)^WAITING: no whole Builder entry after 0$' -Once }
$Awake = @($script:LastOut | Where-Object { $_ -match '^AWAKE: ' })
if ($Awake.Count -ne 1) { Note "PROBLEM: the waiting line printed $($Awake.Count) AWAKE lines" } else { Note "MEASURED on Windows, the waiting line after $s s: $($Awake[0])" }
if ($Awake.Count -eq 1 -and $Awake[0] -match 'could not|nothing keeps') { Note 'PROBLEM: the waiting line did not keep this machine awake' }

Write-Lf 'C:\render\proof-builder-1.txt' @('The hosted proof: take this commit of the tool.', "TOOL COMMIT $env:GITHUB_SHA")
Line 'builder-say-1' '0' "$Tool builder-say --clone $Builder --text C:\render\proof-builder-1.txt" '(?m)^SAID: BUILDER 1 in [0-9a-f]{40}, pushed$'
Line 'wait-new' '0' "$Wait --after 0" '(?m)^NEW: BUILDER 1 to 1$' -Once
if (-not (($script:LastOut -join "`n") -match "(?m)^TOOL COMMIT $env:GITHUB_SHA$")) { Note 'PROBLEM: the waiting line did not print the entry with its TOOL COMMIT line' }
$s = Timed { Line 'tool-commit-fetch' '0' $CommitLines[3].Replace("$Root\film", "$Root\tool").Replace('<the 40 characters>', $env:GITHUB_SHA) }
Note "MEASURED: the fetch of a commit that tool\ holds already took $s s"
Line 'tool-commit-checkout' '0' $CommitLines[4].Replace("$Root\film", "$Root\tool").Replace('<the 40 characters>', $env:GITHUB_SHA) 'HEAD is now at '

# an entry that comes while the line of the page blocks, as it stands, with its 60 seconds between two readings
Write-Lf 'C:\render\proof-builder-2.txt' @('The hosted proof: an entry that comes while the PC waits.', 'STOP')
$Late = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -ArgumentList @('-NoProfile', '-NonInteractive', '-Command', "Start-Sleep -Seconds 20; $Tool builder-say --clone $Builder --text C:\render\proof-builder-2.txt *> C:\render\proof-builder-2.out.txt") -PassThru
$s = Timed { Line 'wait-blocks' '0' "$Wait --after 1" '(?m)^NEW: BUILDER 2 to 2$' -Once }
if (-not $Late.WaitForExit(120000)) { Note 'PROBLEM: the late Builder entry did not end in 120 s' }
$LateSaid = ''
if (Test-Path -LiteralPath 'C:\render\proof-builder-2.out.txt') { $LateSaid = (Get-Content -Raw -LiteralPath 'C:\render\proof-builder-2.out.txt') }
if ($LateSaid -notmatch 'SAID: BUILDER 2 in [0-9a-f]{40}, pushed') { Note "PROBLEM: the late Builder entry did not say that it was pushed: $LateSaid" }
if (($script:LastOut -join "`n") -match '(?m)^STOP: in BUILDER 2$') { Note "MEASURED: the line of the page blocked $s s, until the entry that came 20 s after its start was read, and named its STOP" } else { Note 'PROBLEM: the waiting line did not name the STOP of BUILDER 2' }
if ($s -lt 20 -or $s -gt 150) { Note "PROBLEM: the waiting line returned after $s s; wanted is the reading after the entry came, 60 s after its start" }

# the entry that says it is alive, by short times through the tool's own switches
Line 'wait-alive' '3' "$Wait --after 2 --seconds 6 --every 4 --alive-minutes 0.01" '(?m)^WAITING: no whole Builder entry after 2$' -Once
Line 'pc-read' '0' "$Tool pc-read --clone $Builder --after 0" '(?m)^READ: PC 1 to [0-9]+$'
$Read = $script:LastOut -join "`n"
$Alive = [regex]::Matches($Read, '(?m)^ALIVE: waiting for a Builder entry after BUILDER 2\.$').Count
if ($Alive -lt 1) { Note 'PROBLEM: the PC log holds no ALIVE entry after the wait with a short time' } else { Note "MEASURED: the wait with a short time added $Alive ALIVE entries to the PC log and pushed them" }
$Last = 0
if ($Read -match '(?m)^READ: PC 1 to ([0-9]+)$') { $Last = [int]$Matches[1] }
if ($Last -ne 2 + $Alive) { Note "PROBLEM: the PC log holds $Last entries where the two written and the $Alive ALIVE entries are wanted" }
$Next = $Last + 1

# without the tool: the two lines of the page, with an entry written by hand as the page says
Line 'plain-read' '0' $PlainRead
$Log = "$Relay\relay\from-pc.md"
[System.IO.File]::AppendAllText($Log, "`n## PC $Next, 3:00 PM Mountain, December 2`n`nThe hosted proof: an entry written by hand, without the tool.`n`nEND OF ENTRY $Next`n", $NoBom)
Line 'plain-write' '0' $PlainWrite '(?m)^[0-9a-f]{40} pc entry$'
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
$Who = @(git -C $Relay log --format='%an <%ae>' -- relay/from-pc.md | Sort-Object -Unique) -join '; '
Note "MEASURED: the commits of the PC log are by $Who"
foreach ($f in 'from-pc.md', 'from-builder.md') { Copy-Item -LiteralPath "$Relay\relay\$f" -Destination (Join-Path $env:PROOF_OUT $f) }
(git -C $Relay log --format='%H %P | %an | %s' ) | Set-Content -LiteralPath (Join-Path $env:PROOF_OUT 'channel-log.txt')
