# The sending of the two films on a hosted Windows machine, in Windows PowerShell: what Claude Code does from the
# Builder entry SEND TOOLS to the entry THE FILES ARE SENT. Dot sourced by render.ps1 after the yes for the
# sending, where the run asks for it, so the folder of the film stands at its pin with the genuine record of the
# check. The four lines that make send\ are those of the kickoff, the two lines that fill it are those of the
# channel's page, and the one line of the sending is the line of SEND-THE-FILMS.md as it lies in send\ at the
# commit that the Builder entry names. It is run again while its exit code is 3, as the page says, and its last
# three lines go into the entry word for word. What stands in for the real job is named in the notes as A
# SUBSTITUTION OF THE PROOF: the Builder of this proof is this flow; the films are the two small ones of this
# machine, so their names stand in the line where the page has the names of the films at 3840 x 2160; the parts go
# to a branch of the fixture, which the kickoff of this proof names; the right to push comes from the token of the
# run; and the four lines of the kickoff run here and not before the render.
$Send = "$Root\send"
$SendRecord = "$Send\out\work\send-films"
$ToolsOfTheRun = Join-Path (Split-Path (Split-Path $Help -Parent) -Parent) 'tools'
function Free-MiB { return [int][math]::Floor((Get-PSDrive -Name C).Free / 1MB) }
# the SHA-256 of the index of the checkout of the film
function Index-Sha {
  try { return (Get-FileHash -Algorithm SHA256 -LiteralPath "$Film\.git\index" -ErrorAction Stop).Hash.ToLower() } catch { return 'not read' }
}
# every file of film\ outside node_modules, with its length and the time of its last writing
function Film-Files {
  $all = @{}
  foreach ($f in @(Get-ChildItem -LiteralPath $Film -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike "$Film\node_modules\*" })) { $all[$f.FullName] = "$($f.Length) $($f.LastWriteTimeUtc.Ticks)" }
  return $all
}

# the folder of the sending tools, as the kickoff leaves it
$SendInit = @(Lines-Of $Readme 'What you do on the kickoff alone' 4 4)
Line 'send-init' '0' $SendInit[0]
Line 'send-autocrlf' '0' $SendInit[1]
Line 'send-remote' '0' $SendInit[2]
Line 'send-sparse' '0' $SendInit[3]
Note 'A SUBSTITUTION OF THE PROOF: the four lines of the kickoff that make send\ run here, after the yes for the sending; on the PC they run in step 5 of the kickoff, before the render.'

# the Builder's entry: the commit of the sending tools, the page to read there, and the one sender the line may run.
# The Builder of this proof reads the 64 characters off its own checkout of that commit.
$Digest = [string](@(node (Join-Path $ToolsOfTheRun 'send-films.mjs') digest)[0])
if ($Digest -notmatch '^[0-9a-f]{64}$') {
  Note "PROBLEM: the digest of the sender in the run's own checkout could not be read: $(Short $Digest)"
  Leave 1
}
Builder-Says 'builder-send-tools' "the proof: the sending tools. The page to read there is $Send\SEND-THE-FILMS.md, and the line of step 14 of the guide is not run. SENDER $Digest" "SEND TOOLS $env:GITHUB_SHA"
Line 'wait-send-tools' '0' "$Wait --after $($script:B - 1)" "(?m)^NEW: BUILDER $($script:B) to $($script:B)$" -Once
$Seen = $script:LastOut -join "`n"
$ToolsSha = [regex]::Match($Seen, '(?m)^SEND TOOLS ([0-9a-f]{40})\s*$').Groups[1].Value
$Named = [regex]::Match($Seen, '\bSENDER ([0-9a-f]{64})\b').Groups[1].Value
$NamedPage = [regex]::Match($Seen, 'C:\\render\\snow-globe-4k\\send\\[A-Za-z0-9-]+\.md').Value
if (-not ($ToolsSha -and $Named -and $NamedPage)) {
  Note "PROBLEM: the waiting line did not print the Builder entry with its line SEND TOOLS, the path of the page and the 64 characters after SENDER (read: '$ToolsSha', '$NamedPage', '$Named')"
  Leave 1
}
$SendLines = @(Lines-Of $Page 'When a Builder entry names a commit' 3 2)
$sendFetch = Timed { Line 'send-tools-fetch' '0' ($SendLines[0].Replace('<the 40 characters>', $ToolsSha)) }
Line 'send-tools-checkout' '0' ($SendLines[1].Replace('<the 40 characters>', $ToolsSha)) 'HEAD is now at '
if (-not (Test-Path -LiteralPath $NamedPage)) {
  Note "PROBLEM: the page that the Builder entry names is not in send\ after the two lines of the channel's page: $NamedPage"
  Leave 1
}
$SendTop = @(Get-ChildItem -LiteralPath $Send -Force | Where-Object { $_.Name -ne '.git' -and $_.PSIsContainer } | ForEach-Object { $_.Name }) -join ', '
Note "MEASURED: send\, empty until then, took the commit $ToolsSha in $sendFetch s; its folders: $SendTop; the folder of the film stands at $([string](git -C $Film rev-parse HEAD))"

# the one line of the page, as it lies in send\, with its two places filled out of the entries
$PageLine = @(Lines-Of $NamedPage 'The line' 1 1)[0]
$Checked = Get-Content -Raw -LiteralPath "$Hand\check.json" | ConvertFrom-Json
$Names = (@($Checked.files) | ForEach-Object { [string]$_.name }) -join '/'
$TheLine = $PageLine.Replace('<the 64 characters>', $Named).Replace('<the 40 characters>', $Sha).Replace(' --branch film/4k-parts ', " --branch $PartsBranch ")
$from = $TheLine.IndexOf('--names "')
$to = -1
if ($from -ge 0) { $to = $TheLine.IndexOf('"', $from + 9) }
if ($from -lt 0 -or $to -lt 0 -or $TheLine -match '<the ' -or -not $TheLine.Contains(" --branch $PartsBranch ") -or -not $Names) {
  Note "PROBLEM: the line of the page could not be filled: $(Short-Of $TheLine 600)"
  Leave 1
}
$TheLine = $TheLine.Substring(0, $from) + "--names `"$Names`"" + $TheLine.Substring($to + 1)
Note "A SUBSTITUTION OF THE PROOF: the line of the page is run as it lies in send\ at $ToolsSha, with the 64 characters of the Builder entry and the 40 characters of the RENDER PIN entry in its two places. Two more words of it are other than on the page: the branch, $PartsBranch, which the kickoff of this proof names under THE BRANCHES, as the page says for a kickoff that names another one; and the names, $Names, which are the two small films that this machine drew and that check.json names, where the page has the names of the films at 3840 x 2160."
if (-not $env:PROOF_TOKEN) {
  Note 'PROBLEM: the run gave this job no token, so nothing can be pushed to GitHub'
  Leave 1
}
$env:GH_TOKEN = $env:PROOF_TOKEN
& gh auth setup-git 2>&1 | Out-Null
Note 'A SUBSTITUTION OF THE PROOF: the right to push to GitHub comes from the token of this run, which gh hands to git as its helper (gh auth setup-git, after the render and before the sending); on the PC it is the owner''s own sign in.'

$FilmBefore = Film-Files
$FreeBefore = Free-MiB
Pc-Says 'say-sending-begins' @("After BUILDER $($script:B). $(Clock), THE SENDING BEGINS.") $SayLine
# the index of the film's checkout before the sending, and whether a git status that may write would write it anew:
# asked of a copy of the index, so that the question touches nothing of the folder of the film
$IndexStale = 'not measured'
try {
  $IndexCopy = Join-Path ([System.IO.Path]::GetTempPath()) 'index-of-the-film-copy'
  Copy-Item -LiteralPath "$Film\.git\index" -Destination $IndexCopy -Force -ErrorAction Stop
  $copyBefore = (Get-FileHash -Algorithm SHA256 -LiteralPath $IndexCopy -ErrorAction Stop).Hash
  $env:GIT_INDEX_FILE = $IndexCopy
  & git -C $Film status --porcelain 2>&1 | Out-Null
  Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $IndexCopy -ErrorAction Stop).Hash -ne $copyBefore) { $IndexStale = 'yes' } else { $IndexStale = 'no' }
} catch {}
Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue
$IndexBefore = Index-Sha
$sendSeconds = Timed { Line 'send' '0' $TheLine '(?m)^SENT: ' }
$SendCode = $script:LastCode
$IndexSent = Index-Sha
$Out = @($script:LastOut | Where-Object { $_.Trim() })
$Last3 = @($Out | Select-Object -Last 3)
$Json = $null
try { $Json = $Last3[1] | ConvertFrom-Json } catch {}
$EntryFiles = ([string](@($Out | Where-Object { $_ -match '^FILES FOR THE ENTRY: ' }) | Select-Object -Last 1)) -replace '^FILES FOR THE ENTRY: ', ''
$Whole = $Last3.Count -eq 3 -and $Last3[0] -eq 'SENDER EXIT CODE: 0' -and $Json -and $Json.way -eq 'done' -and $Last3[2] -match '^SENT: ' -and $EntryFiles
if (-not $Whole) { Note "PROBLEM: the last three lines of the line of the page are not the exit code 0 of the sender, its last line of JSON with the way done, and SENT, with the files for the entry above them: $(Short-Of ($Last3 -join ' | ') 700)" }
$First = 'THE FILES ARE SENT.'
if ($SendCode -ne 0) { $First = 'THE SENDING STOPPED.' }
$EntryLine = $SayLine
if ($EntryFiles) { $EntryLine = "$SayLine --files $EntryFiles" }
Pc-Says 'say-sent' (@("After BUILDER $($script:B). $(Clock), $First") + $Last3) $EntryLine
if ($sendSeconds -lt 1200) { Note "NOT RUN: the entry THE SENDING GOES ON, which the page asks for where the last entry is 20 minutes old: the sending of this run took $sendSeconds s" }

# the end stands: the same line again prints the same three lines and calls nothing
$Calls = @()
try { $Calls = @(Get-Content -LiteralPath "$SendRecord\send-1\calls.jsonl" | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json }) } catch {}
Line 'send-again' '0' $TheLine '(?m)^SENT: ' -Once
$Again = @($script:LastOut | Where-Object { $_.Trim() } | Select-Object -Last 3)
$CallsAfter = @()
try { $CallsAfter = @(Get-Content -LiteralPath "$SendRecord\send-1\calls.jsonl" | Where-Object { $_.Trim() }) } catch {}
if (($Again -join "`n") -ne ($Last3 -join "`n") -or $CallsAfter.Count -ne $Calls.Count) {
  Note "PROBLEM: the same line run again did not print the same last three lines with no new call of the sender ($($Calls.Count) calls before, $($CallsAfter.Count) after)"
} else {
  Note "MEASURED: the same line run again printed the same last three lines, word for word, and called the sender no more ($($Calls.Count) calls in the record before and after)"
}

# the index of the film's checkout after the sending and after the same line again
$IndexAfter = Index-Sha
if ($IndexBefore -notmatch '^[0-9a-f]{64}$' -or $IndexSent -ne $IndexBefore -or $IndexAfter -ne $IndexBefore) {
  Note "PROBLEM: the index of the checkout of the film, $Film\.git\index, is not the same after the sending as before it: SHA-256 $IndexBefore before the sending, $IndexSent after it, $IndexAfter after the same line again"
} else {
  Note "MEASURED: the index of the checkout of the film, $Film\.git\index, has the SHA-256 $IndexBefore before the sending, $IndexSent after it and $IndexAfter after the same line again: equal. Would a git status that may write have written it anew before the sending, asked of a copy of the index outside the folder of the film: $IndexStale"
}

# what the sending left: the record, the room, the folder of the film, the processes
$FreeAfter = Free-MiB
$FilmAfter = Film-Files
$Changed = @($FilmAfter.Keys | Where-Object { $FilmBefore[$_] -ne $FilmAfter[$_] }) + @($FilmBefore.Keys | Where-Object { -not $FilmAfter.ContainsKey($_) })
$Left = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'film-parts\.mjs|send-films\.mjs' })
$Ways = @($Calls | ForEach-Object { [string]$_.way }) -join ', '
Note "MEASURED: the line of the page ran $sendSeconds s in all, in $(@($Calls).Count) calls of the sender (the ways: $Ways); its exit code at the end was $SendCode. Free on C: before the sending $FreeBefore MiB, after it $FreeAfter MiB."
if ($Changed.Count) {
  Note "MEASURED: of the files of film\ outside node_modules, $($FilmBefore.Count) before the sending, these $($Changed.Count) are new, gone or written again after it: $(Short-Of (($Changed | Sort-Object | Select-Object -First 12 | ForEach-Object { $_.Substring($Film.Length + 1) }) -join ', ') 900)"
} else {
  Note "MEASURED: of the files of film\ outside node_modules, $($FilmBefore.Count) before the sending, none is new, gone or written again after it (name, length and time of the last writing)"
}
if ($Left.Count) { Note "PROBLEM: after the sending $($Left.Count) processes of the sender or of the launcher still live" } else { Note 'MEASURED: after the sending no process lives whose command line names the sender or the launcher (Win32_Process)' }
if ($Json) { Note "MEASURED: the last line of JSON names the branch $($Json.branch), the commit $($Json.head) and the manifest $($Json.manifestSha256); the receiver takes these three" }
$KeepSend = Join-Path $env:PROOF_OUT 'send-films'
New-Item -ItemType Directory -Force -Path $KeepSend | Out-Null
if (Test-Path -LiteralPath $SendRecord) { Copy-Item -LiteralPath $SendRecord -Destination $KeepSend -Recurse -Force }
Copy-Item -LiteralPath $NamedPage -Destination $KeepSend -Force
[System.IO.File]::WriteAllLines((Join-Path $KeepSend 'the-line.txt'), [string[]]@($TheLine), $script:Utf8)
# the two small films themselves, so that the receiving end can hold its joined files against them byte for byte
$KeepFilms = Join-Path $env:PROOF_OUT 'films'
New-Item -ItemType Directory -Force -Path $KeepFilms | Out-Null
foreach ($f in @($Checked.files)) { if ((Test-Path -LiteralPath $f.path) -and (Get-Item -LiteralPath $f.path).Length -lt 200000000) { Copy-Item -LiteralPath $f.path -Destination $KeepFilms -Force } }
