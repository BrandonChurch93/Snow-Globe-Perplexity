# Helpers of the proof workflow, for Windows PowerShell. Dot sourced by the script of each job.
# Line NAME WANT COMMAND [what it must say] [-Once] [-Above what its output must say as well]
#   runs the command while it answers RUNNING, and records it with its exit code and its last line.
#   WANT is the exit code that is wanted, or the word any.
#   Where a flow sets $script:LastLineDecides, a line of the render's tool, of the channel's tool or of its doctor
#   must say it in the last line of its last call, the line that decides for Claude Code. Every other line says it
#   anywhere in its output.
$ErrorActionPreference = 'Continue'
if (-not $env:PROOF_OUT) { $env:PROOF_OUT = Join-Path $env:RUNNER_TEMP 'proof-out' }
New-Item -ItemType Directory -Force -Path $env:PROOF_OUT | Out-Null
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)

function Add-Text([string]$file, [string]$text) {
  [System.IO.File]::AppendAllText((Join-Path $env:PROOF_OUT $file), $text + "`n", $script:Utf8)
}

function Note([string]$text) {
  Write-Host $text
  Add-Text 'notes.txt' $text
}

function Line {
  param([string]$Name, [string]$Want, [string]$Cmd, [string]$Must = '', [switch]$Once, [string]$Above = '')
  $evidence = ''
  $n = 0
  $code = 0
  $all = New-Object System.Collections.Generic.List[string]
  do {
    $n++
    Write-Host "::group::$Name, MEASURED call ${n}: $Cmd"
    $global:LASTEXITCODE = 0
    try {
      if ($Cmd.StartsWith('cd ')) { $ErrorActionPreference = 'Stop' }
      & ([ScriptBlock]::Create($Cmd)) 2>&1 | ForEach-Object { Write-Host $_; $all.Add([string]$_) }
      $code = $global:LASTEXITCODE
    } catch {
      $code = 127
      $all.Add("PowerShell could not run the line: $($_.Exception.Message)")
      Write-Host "PowerShell could not run the line: $($_.Exception.Message)"
    }
    Write-Host '::endgroup::'
    Write-Host "   MEASURED exit code $code"
  } while ($code -eq 3 -and -not $Once -and $n -lt 400)
  [System.IO.File]::WriteAllLines((Join-Path $env:PROOF_OUT "$Name.out.txt"), $all, $script:Utf8)
  $last = ''
  foreach ($l in $all) { if ($l.Trim()) { $last = $l } }
  $last = $last -replace '[\r\n\t]', ' '
  $whole = $last.TrimEnd()
  if ($last.Length -gt 600) { $last = $last.Substring(0, 600) }
  $ok = 'yes'
  if ($Want -ne 'any' -and "$code" -ne $Want) { $ok = 'no' }
  $said = $all -join "`n"
  if ($Must -and $script:LastLineDecides -and $Cmd -match 'tools[\\/](handoff|relay|relay-doctor)\.mjs') {
    if ($whole -notmatch $Must) {
      $ok = 'no'
      $last = "(the last line does not say: $Must) $last"
    }
  } elseif ($Must -and $said -notmatch $Must) {
    $ok = 'no'
    $last = "(the output does not say: $Must) $last"
  }
  if ($Above -and $said -notmatch $Above) {
    $ok = 'no'
    $last = "(the output does not say: $Above) $last"
  }
  $tsvCmd = $Cmd.Replace("`t", ' ')
  Add-Text 'results.tsv' ("$Name`t$tsvCmd`t$code`t$Want`t$ok`t$n`t$last`t$evidence")
  $script:LastOut = $all
  $script:LastCode = $code
  $script:LastOk = $ok -eq 'yes'
}
