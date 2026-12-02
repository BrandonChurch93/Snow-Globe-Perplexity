# Stage zero of the 4K render on a hosted Windows machine, in Windows PowerShell: what Claude Code does on the
# kickoff alone. Every line that is run is taken out of tools/relay/KICKOFF.md and tools/relay/README.md as they
# stand in the commit of this run, and is run in the folder those texts name, C:\render\snow-globe-4k.
# What it is given: GITHUB_SHA, and PROOF_RELAY, the channel branch to rehearse on (empty leaves the channel out).
# This machine has no graphics card, so the wanted answer of the first doctor here is FAIL with exit code 1.
$Help = $PSScriptRoot
. (Join-Path $Help 'proof.ps1')
$Root = 'C:\render\snow-globe-4k'
$Texts = Join-Path (Split-Path (Split-Path $Help -Parent) -Parent) 'tools\relay'
$Pick = Join-Path $Help 'stage-zero-lines.mjs'
$env:STAGE_ZERO_REPO = 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git'
$env:STAGE_ZERO_TOOL_COMMIT = $env:GITHUB_SHA
$env:STAGE_ZERO_RELAY_BRANCH = $env:PROOF_RELAY
if (-not $env:PROOF_RELAY) { $env:STAGE_ZERO_RELAY_BRANCH = 'no-channel-in-this-run' }
$env:STAGE_ZERO_RENDER_BRANCH = 'render/4k'
$env:STAGE_ZERO_PARTS_BRANCH = 'film/4k-parts'
Note "shell: Windows PowerShell $($PSVersionTable.PSVersion)"
Note ("git: " + (git --version))
Note ("node: " + (node --version))
Note ("git core.autocrlf of this machine: " + ((git config --show-origin --get-all core.autocrlf) -join ' '))
if (Test-Path -LiteralPath $Root) { Note "PROBLEM: $Root is there before the kickoff" }

# the kickoff's own lines
$Kick = @(node $Pick (Join-Path $Texts 'KICKOFF.md') '-' 1)
if ($LASTEXITCODE -ne 0 -or $Kick.Count -ne 7) {
  Note "PROBLEM: the block of the kickoff was not read as seven lines ($($Kick.Count) read)"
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
$ToolHead = git -C "$Root\tool" rev-parse HEAD
Note "MEASURED head of tool\: $ToolHead, STATED the commit of this run: $env:GITHUB_SHA"
if ($ToolHead -ne $env:GITHUB_SHA) {
  Note 'PROBLEM: tool\ does not stand at the commit of this run'
  exit 1
}
$GitBytes = (Get-ChildItem -Recurse -Force -File -LiteralPath "$Root\tool\.git" | Measure-Object -Property Length -Sum).Sum
Note ("MEASURED: tool\.git holds {0:N0} bytes after the fetch of one commit" -f $GitBytes)
$Cr = 0
foreach ($f in 'tools\relay\README.md', 'tools\relay-doctor.mjs', 'tools\lib\relay-doctor.mjs') {
  if ([System.IO.File]::ReadAllBytes((Join-Path "$Root\tool" $f)) -contains 13) { $Cr++ }
}
if ($Cr) { Note "PROBLEM: $Cr of three files of tool\ hold a carriage return" } else { Note 'MEASURED: three files of tool\ hold no carriage return' }

# a Chrome that is not the doctor's own, started before the doctor: it must still be there after it
$ChromeExe = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$Other = $null
if (Test-Path -LiteralPath $ChromeExe) {
  $OtherProfile = Join-Path $env:RUNNER_TEMP 'another-chrome'
  $Other = Start-Process -FilePath $ChromeExe -ArgumentList @("--user-data-dir=$OtherProfile", '--no-first-run', '--no-default-browser-check', 'about:blank') -PassThru
  Start-Sleep -Seconds 8
  if ($Other.HasExited) {
    Note 'PROBLEM: the other browser: the Chrome this flow started before the doctor ended by itself, so nothing is proven about it'
    $Other = $null
  }
} else {
  Note "PROBLEM: the other browser: no Chrome at $ChromeExe"
}

# the first doctor, the line of the channel's page
$Doc = @(node $Pick (Join-Path $Texts 'README.md') 'What you do on the kickoff alone' 1)
if ($Doc.Count -ne 1) {
  Note 'PROBLEM: the line of the first doctor was not read out of the page'
  exit 1
}
Line 'doctor' '1' $Doc[0] '(?m)^FAIL: '
foreach ($f in 'doctor.txt', 'doctor.json') {
  $p = Join-Path "$Root\notes" $f
  if (Test-Path -LiteralPath $p) {
    Copy-Item -LiteralPath $p -Destination (Join-Path $env:PROOF_OUT $f)
    if ((Get-Content -Raw -LiteralPath $p) -match 'runneradmin|[\\/]Users[\\/]') { Note "PROBLEM: notes\$f names the user's own folder" }
  } else {
    Note "PROBLEM: the doctor did not write notes\$f"
  }
}
$Left = @(Get-ChildItem -LiteralPath "$Root\notes" -Force | Where-Object { $_.Name -like 'doctor-profile-*' })
if ($Left.Count) { Note "PROBLEM: the doctor left its profile under notes\: $($Left.Name -join ', ')" } else { Note 'MEASURED: no profile of the doctor is left under notes\' }
$Mine = @(Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" | Where-Object { $_.CommandLine -match 'doctor-profile-' })
if ($Mine.Count) { Note "PROBLEM: $($Mine.Count) Chrome processes of the doctor are left" } else { Note 'MEASURED: no Chrome process that carries the profile of the doctor is left' }
if ($Other) {
  $Other.Refresh()
  if ($Other.HasExited) {
    Note 'PROBLEM: the other browser: a Chrome that the doctor did not start is gone after the doctor'
  } else {
    Note "the other browser: PASS, MEASURED the Chrome this flow started before the doctor (process $($Other.Id)) is still there after it"
  }
}

# Node put into the folder, the five lines of the page, and the doctor run by that Node
$NodeLines = @(node $Pick (Join-Path $Texts 'README.md') 'If Node is missing or older than version 20' 1)
if ($NodeLines.Count -ne 5) {
  Note "PROBLEM: the lines for Node were not read as five lines ($($NodeLines.Count) read)"
  exit 1
}
Line 'node-folder' '0' $NodeLines[0]
Line 'node-download' '0' $NodeLines[1]
Line 'node-sum' '0' $NodeLines[2] '(?m)^PASS: the file is the one named here'
if ($script:LastOk) {
  Line 'node-unpack' '0' $NodeLines[3]
  Line 'node-version' '0' $NodeLines[4] '(?m)^v22\.23\.5$'
  $FolderNode = $NodeLines[4] -replace ' --version$', ''
  Line 'doctor-by-the-node-of-the-folder' '1' ($FolderNode + $Doc[0].Substring(4)) '(?m)^NODE: v22\.23\.5 at C:\\render\\snow-globe-4k\\programs\\'
}

if ($Other) {
  $Other.Refresh()
  if ($Other.HasExited) { Note 'PROBLEM: the other browser: it is gone after the second doctor' }
  & taskkill.exe /PID $Other.Id /T /F 2>&1 | Out-Null
}

if ($env:PROOF_RELAY) { . (Join-Path $Help 'stage-zero-channel.ps1') }
Note 'the flow ran to its end'
exit 0
