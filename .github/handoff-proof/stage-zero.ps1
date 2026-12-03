# Stage zero of the 4K render on a hosted Windows machine, in Windows PowerShell: what Claude Code does on the
# kickoff alone, in the order of the channel's page. Every line that is run is taken out of tools/relay/KICKOFF.md
# and tools/relay/README.md as they stand in the commit of this run, and is run in the folder those texts name,
# C:\render\snow-globe-4k. What it is given: GITHUB_SHA, and PROOF_RELAY, the channel branch to rehearse on (empty
# leaves the channel and its entries out). This machine has no graphics card, so the wanted answer of the first
# doctor here is FAIL with exit code 1. The seconds of the notes are counted from the first line of the kickoff.
$Help = $PSScriptRoot
. (Join-Path $Help 'proof.ps1')
$Root = 'C:\render\snow-globe-4k'
$Texts = Join-Path (Split-Path (Split-Path $Help -Parent) -Parent) 'tools\relay'
$Pick = Join-Path $Help 'stage-zero-lines.mjs'
$Here = (Get-Location).Path
$env:STAGE_ZERO_REPO = 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity'
$env:STAGE_ZERO_TOOL_COMMIT = $env:GITHUB_SHA
$env:STAGE_ZERO_RELAY_BRANCH = $env:PROOF_RELAY
if (-not $env:PROOF_RELAY) { $env:STAGE_ZERO_RELAY_BRANCH = 'no-channel-in-this-run' }
$env:STAGE_ZERO_RENDER_BRANCH = 'render/4k'
$env:STAGE_ZERO_PARTS_BRANCH = 'film/4k-parts'
$NodeSays = [string](node --version)
$GitSays = ([string](git --version)) -replace '^git version ', ''

function Timed([scriptblock]$what) {
  $from = Get-Date
  & $what | Out-Null
  return [int]((Get-Date) - $from).TotalSeconds
}
function Since { return [int]((Get-Date) - $script:T0).TotalSeconds }
function Bytes-Of([string]$dir) { return '{0:N0}' -f (Get-ChildItem -Recurse -Force -File -LiteralPath $dir | Measure-Object -Property Length -Sum).Sum }
function Lines-Of([string]$heading, [int]$block, [int]$count) {
  $got = @(node $Pick (Join-Path $Texts 'README.md') $heading $block)
  if ($LASTEXITCODE -ne 0 -or $got.Count -ne $count) {
    Note "PROBLEM: block $block under '$heading' of the page was not read as $count lines ($($got.Count) read)"
    exit 1
  }
  return $got
}

# step 3 of the page: the first doctor
function Step-Doctor {
  if ($script:Other) {
    $script:Other.Refresh()
    if ($script:Other.HasExited) {
      Note 'PROBLEM: the other browser: the Chrome this flow started before the kickoff ended by itself, so nothing is proven about it'
      $script:Other = $null
    }
  }
  $doc = @(Lines-Of 'What you do on the kickoff alone' 1 1)
  $s = Timed { Line 'doctor' '1' $doc[0] '(?m)^FAIL: ' }
  Note "MEASURED: the first doctor took $s s"
  foreach ($f in 'doctor.txt', 'doctor.json') {
    $p = Join-Path "$Root\notes" $f
    if (Test-Path -LiteralPath $p) {
      Copy-Item -LiteralPath $p -Destination (Join-Path $env:PROOF_OUT $f)
      if ((Get-Content -Raw -LiteralPath $p) -match 'runneradmin|[\\/]Users[\\/]') { Note "PROBLEM: notes\$f names the user's own folder" }
    } else {
      Note "PROBLEM: the doctor did not write notes\$f"
    }
  }
  $left = @(Get-ChildItem -LiteralPath "$Root\notes" -Force | Where-Object { $_.Name -like 'doctor-profile-*' })
  if ($left.Count) { Note "PROBLEM: the doctor left its profile under notes\: $($left.Name -join ', ')" } else { Note 'MEASURED: no profile of the doctor is left under notes\' }
  $mine = @(Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" | Where-Object { $_.CommandLine -match 'doctor-profile-' })
  if ($mine.Count) { Note "PROBLEM: $($mine.Count) Chrome processes of the doctor are left" } else { Note 'MEASURED: no Chrome process that carries the profile of the doctor is left' }
  if ($script:Other) {
    $script:Other.Refresh()
    if ($script:Other.HasExited) {
      Note 'PROBLEM: the other browser: a Chrome that the doctor did not start is gone after the doctor'
    } else {
      Note "the other browser: PASS, MEASURED the Chrome this flow started before the kickoff (process $($script:Other.Id)) is still there after the doctor"
    }
  }
}

# step 5 of the page: the render's folder with the commit whole, npm ci and the build, then the empty folder of the sending tools
function Step-Programs {
  $film = @(Lines-Of 'What you do on the kickoff alone' 3 9)
  $send = @(Lines-Of 'What you do on the kickoff alone' 4 4)
  Line 'film-init' '0' $film[0]
  Line 'film-autocrlf' '0' $film[1]
  Line 'film-remote' '0' $film[2]
  $fetch = Timed { Line 'film-fetch' '0' $film[3] }
  if ($script:LastOk) {
    Note "MEASURED: the large fetch took $fetch s, and film\.git holds $(Bytes-Of "$Root\film\.git") bytes after it"
    $checkout = Timed { Line 'film-checkout' '0' $film[4] 'HEAD is now at ' }
    $ci = Timed { Line 'npm-ci' '0' $film[5] }
    $ciLast = @($script:LastOut | Where-Object { $_.Trim() } | Select-Object -Last 3)
    Set-Location -LiteralPath $Here
    $build = Timed { Line 'build' '0' $film[6] }
    $buildLast = @($script:LastOut | Where-Object { $_.Trim() } | Select-Object -Last 3)
    Set-Location -LiteralPath $Here
    Line 'build-mark' '0' $film[7] '(?m)^\{"engineHash":"62116dac6f36b935"\}$'
    $mark = @($script:LastOut | Where-Object { $_.Trim() }) -join ' '
    Line 'film-clean' '0' $film[8]
    $dirty = @($script:LastOut | Where-Object { $_.Trim() })
    Note "MEASURED: the checkout of the commit took $checkout s, npm ci $ci s and the build $build s"
    $script:Programs = @("The fetch of the commit took $fetch s, the checkout $checkout s, npm ci $ci s and the build $build s.", 'The last lines of npm ci:') + $ciLast + @('The last lines of the build:') + $buildLast + @("The eighth line printed: $mark")
    if ($dirty.Count) {
      Note "PROBLEM: after npm ci and the build the folder of the film is not as the commit left it: $($dirty -join '; ')"
      $script:Programs += "The ninth line printed: $($dirty -join '; ')"
    } else {
      Note 'MEASURED: after npm ci and the build the ninth line, git status of film\, prints nothing'
      $script:Programs += 'The ninth line printed nothing.'
    }
  } else {
    Note 'PROBLEM: the large fetch failed, so the lines after it in the folder of the film were not run'
    $script:Programs = @('The large fetch failed. Its last lines:') + @($script:LastOut | Where-Object { $_.Trim() } | Select-Object -Last 3)
  }
  Line 'send-init' '0' $send[0]
  Line 'send-autocrlf' '0' $send[1]
  Line 'send-remote' '0' $send[2]
  Line 'send-sparse' '0' $send[3]
}

# Node put into the folder, the five lines of the page, then the doctor and npm by that Node
function Step-Node {
  $lines = @(Lines-Of 'If Node is missing or too old' 1 5)
  $doc = @(Lines-Of 'What you do on the kickoff alone' 1 1)
  Line 'node-folder' '0' $lines[0]
  Line 'node-download' '0' $lines[1]
  Line 'node-sum' '0' $lines[2] '(?m)^PASS: the file is the one named here'
  if ($script:LastOk) {
    $s = Timed { Line 'node-unpack' '0' $lines[3] }
    Note "MEASURED: the unpacking of Node took $s s"
    Line 'node-version' '0' $lines[4] '(?m)^v22\.23\.5$'
    $folderNode = $lines[4] -replace ' --version$', ''
    Line 'doctor-by-the-node-of-the-folder' '1' ($folderNode + $doc[0].Substring(4)) '(?m)^NODE: v22\.23\.5 at C:\\render\\snow-globe-4k\\programs\\'
    $prefix = ''
    if ((Get-Content -Raw -LiteralPath (Join-Path $Texts 'README.md')) -match '`(\$env:Path = ''[^'']+'' \+ \$env:Path;)`') { $prefix = $Matches[1] }
    if ($prefix) {
      Line 'npm-by-the-node-of-the-folder' '0' "$prefix (Get-Command npm.cmd).Source; npm.cmd --version" '(?m)^C:\\render\\snow-globe-4k\\programs\\node-v22\.23\.5-win-x64\\npm\.cmd$'
    } else {
      Note 'PROBLEM: the page does not hold the words that put the Node of the folder on the path of a line with npm.cmd'
    }
  }
  if ($script:Other) {
    $script:Other.Refresh()
    if ($script:Other.HasExited) { Note 'PROBLEM: the other browser: it is gone after the second doctor' }
    & taskkill.exe /PID $script:Other.Id /T /F 2>&1 | Out-Null
  }
}

Note "shell: Windows PowerShell $($PSVersionTable.PSVersion)"
Note "git: $GitSays"
Note "node: $NodeSays"
Note ("git core.autocrlf of this machine: " + ((git config --show-origin --get-all core.autocrlf) -join ' '))
if (Test-Path -LiteralPath $Root) { Note "PROBLEM: $Root is there before the kickoff" }

# a Chrome that is not the doctor's own, started before the first line of the kickoff: it must still be there after the doctor
$ChromeExe = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$script:Other = $null
if (Test-Path -LiteralPath $ChromeExe) {
  $OtherProfile = Join-Path $env:RUNNER_TEMP 'another-chrome'
  $script:Other = Start-Process -FilePath $ChromeExe -ArgumentList @("--user-data-dir=$OtherProfile", '--no-first-run', '--no-default-browser-check', 'about:blank') -PassThru
} else {
  Note "PROBLEM: the other browser: no Chrome at $ChromeExe"
}

# the kickoff's own lines
$script:T0 = Get-Date
$Kick = @(node $Pick (Join-Path $Texts 'KICKOFF.md') '-' 1)
if ($LASTEXITCODE -ne 0 -or $Kick.Count -ne 8) {
  Note "PROBLEM: the block of the kickoff was not read as eight lines ($($Kick.Count) read)"
  exit 1
}
$i = 0
foreach ($l in $Kick) {
  $i++
  if ($l -match '^git clone ' -and -not $env:PROOF_RELAY) {
    Note "NOT RUN: line $i of the kickoff, the clone of the channel, because this run names no channel branch"
    continue
  }
  $must = ''
  if ($i -eq $Kick.Count) { $must = 'HEAD is now at ' }
  Line "kickoff-$i" '0' $l $must
  if (-not $script:LastOk) { exit 1 }
}
$AtTool = Since
$ToolHead = git -C "$Root\tool" rev-parse HEAD
Note "MEASURED head of tool\: $ToolHead, STATED the commit of this run: $env:GITHUB_SHA"
if ($ToolHead -ne $env:GITHUB_SHA) {
  Note 'PROBLEM: tool\ does not stand at the commit of this run'
  exit 1
}
$Top = @(Get-ChildItem -LiteralPath "$Root\tool" -Force | Where-Object { $_.Name -ne '.git' } | ForEach-Object { $_.Name })
$Files = @(Get-ChildItem -Recurse -Force -File -LiteralPath "$Root\tool" | Where-Object { $_.FullName -notlike "$Root\tool\.git\*" }).Count
Note "MEASURED: $AtTool s from the first line of the kickoff to its last; tool\.git holds $(Bytes-Of "$Root\tool\.git") bytes after the thin fetch of one commit, and tool\ holds $Files files outside it, at its root: $($Top -join ', ')"
if (-not (Test-Path -LiteralPath "$Root\tool\tools\relay.mjs")) {
  Note 'PROBLEM: tool\ does not hold tools\relay.mjs'
  exit 1
}
foreach ($d in 'src', 'public', 'assets-full') {
  if (Test-Path -LiteralPath (Join-Path "$Root\tool" $d)) { Note "PROBLEM: tool\ holds the folder $d, which the thin fetch of the kickoff leaves out" }
}
$Cr = 0
foreach ($f in 'tools\relay\README.md', 'tools\relay-doctor.mjs', 'tools\lib\relay-doctor.mjs') {
  if ([System.IO.File]::ReadAllBytes((Join-Path "$Root\tool" $f)) -contains 13) { $Cr++ }
}
if ($Cr) { Note "PROBLEM: $Cr of three files of tool\ hold a carriage return" } else { Note 'MEASURED: three files of tool\ hold no carriage return' }

if ($env:PROOF_RELAY) { . (Join-Path $Help 'stage-zero-channel.ps1') } else { Step-Doctor; Step-Programs }
Step-Node
Note 'the flow ran to its end'
exit 0
