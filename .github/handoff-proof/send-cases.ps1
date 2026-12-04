# The cases of the sending on a hosted Windows machine, in Windows PowerShell, beside the job that sends by the
# page: the launcher of the sending with the sender itself, on a film that this job lays, with a bare folder of the
# machine in the place of GitHub. The whole sending is run once as a line of PowerShell, with the two dashes and the
# quoted words that the line of the page has, and again while its exit code is 3. The other cases are begun by
# send-cases.mjs, which writes a row for each: stop, no line of JSON, new-clone twice with a higher bound of new
# places and once with the 0 of the page, wait, a call out of time, a hard end, and the index of the film's checkout
# before and after. What stands in for the real job is named in the notes as A SUBSTITUTION OF THE PROOF.
$Help = $PSScriptRoot
. (Join-Path $Help 'proof.ps1')
$Base = 'C:\render\send-cases'
$Cases = Join-Path $Help 'send-cases.mjs'
Note "shell: Windows PowerShell $($PSVersionTable.PSVersion)"
Note "git: $(([string](git --version)) -replace '^git version ', '')"
Note "node: $([string](node --version))"
Note "MEASURED: free on C: before the cases, $([int][math]::Floor((Get-PSDrive -Name C).Free / 1MB)) MiB"
Line 'cases-laid' '0' "node $Cases lay $Base"
if (-not $script:LastOk) {
  Note 'PROBLEM: the film of the cases could not be laid, so no case ran'
  exit 1
}
$TheLine = [string](@(Get-Content -LiteralPath "$Base\line.txt")[0])
$seconds = (Measure-Command { Line 'case-whole-in-powershell' '0' $TheLine '(?m)^SENT: ' }).TotalSeconds
$Out = @($script:LastOut | Where-Object { $_.Trim() })
$Last3 = @($Out | Select-Object -Last 3)
$Json = $null
try { $Json = $Last3[1] | ConvertFrom-Json } catch {}
if ($Last3.Count -ne 3 -or $Last3[0] -ne 'SENDER EXIT CODE: 0' -or -not $Json -or $Json.way -ne 'done' -or $Last3[2] -notmatch '^SENT: ') {
  Note "PROBLEM: the last three lines of the whole sending, run as a line of PowerShell, are not the exit code 0 of the sender, its last line of JSON with the way done, and SENT: $(($Last3 -join ' | '))"
} else {
  Note "MEASURED: the whole sending, run as a line of PowerShell with the two dashes and the quoted words, ended SENT after $([int]$seconds) s; its last three lines are the exit code 0 of the sender, its last line of JSON with the way done, and SENT"
}
Line 'cases' '0' "node $Cases cases $Base"
$Keep = Join-Path $env:PROOF_OUT 'records'
New-Item -ItemType Directory -Force -Path $Keep | Out-Null
foreach ($d in @(Get-ChildItem -LiteralPath $Base -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'send\out\work') })) {
  Copy-Item -LiteralPath (Join-Path $d.FullName 'send\out\work') -Destination (Join-Path $Keep $d.Name) -Recurse -Force
}
$Left = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'film-parts\.mjs|send-films\.mjs|hooks[\\/]pre-receive' })
if ($Left.Count) { Note "PROBLEM: after the cases $($Left.Count) processes of the sender, of the launcher or of the receiving end still live: $(($Left | ForEach-Object { ""$($_.Name) $($_.ProcessId)"" }) -join ', ')" } else { Note 'MEASURED: after the cases no process lives whose command line names the sender, the launcher or the hook of the receiving end (Win32_Process)' }
Note "MEASURED: free on C: after the cases, $([int][math]::Floor((Get-PSDrive -Name C).Free / 1MB)) MiB"
Note 'the flow ran to its end'
exit 0
