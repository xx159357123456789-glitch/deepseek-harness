<#
.SYNOPSIS
  Import MIMIC/FAERS PostgreSQL credentials from a deployment dotenv file into
  this process's environment.

.DESCRIPTION
  The taolu MIMIC/FAERS tools read MIMIC_PG_HOST/PORT/USER/PASSWORD/DATABASE
  and FAERS_PG_* from the process environment at call time (REQ-W3-003/004).
  Every launch path (start-taolu.ps1, start-taolu-production.ps1,
  watchdog.ps1) calls this importer so the credentials come from one file.

  Only whitelisted variable names are imported; every other line of the file
  is ignored. Values are never echoed, logged, or returned. A missing file is
  a warning, not an error: the tools fail with CONFIGURATION naming the
  missing variable, which is the designed loud-failure path.

  Parses KEY=VALUE lines: the split is on the FIRST '=' (values may contain
  '='), blank lines and '#' comments are skipped, and one pair of surrounding
  quotes is stripped.
#>
[CmdletBinding()]
param(
  # The dotenv file holding the credentials. Lives outside this repository so
  # no secret is ever committed.
  [string]$Path = 'D:\claude\gongzuotai\gongzuotai\.env.local'
)

$AllowedPattern = '^(MIMIC_PG|FAERS_PG)_(HOST|PORT|USER|PASSWORD|DATABASE)$'

if (-not (Test-Path -LiteralPath $Path)) {
  Write-Warning "import-taolu-db-env: credential file not found at $Path; MIMIC/FAERS calls fail with CONFIGURATION until the variables are exported another way."
  return
}

$imported = 0
foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
  $trimmed = $line.Trim()
  if ($trimmed -eq '' -or $trimmed.StartsWith('#')) { continue }
  $sep = $trimmed.IndexOf('=')
  if ($sep -lt 1) { continue }
  $name = $trimmed.Substring(0, $sep).Trim()
  $value = $trimmed.Substring($sep + 1).Trim()
  if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
    $value = $value.Substring(1, $value.Length - 2)
  }
  if ($name -notmatch $AllowedPattern) { continue }
  # The Env: provider's enumeration can throw on case-duplicate variables in
  # inherited environments; the .NET accessors are immune to that quirk.
  [Environment]::SetEnvironmentVariable($name, $value)
  $imported++
}

Write-Host "import-taolu-db-env: imported $imported credential variable(s) from $Path (values never echoed)."

# Per-prefix completeness report, by variable NAME only — never by value.
foreach ($prefix in 'MIMIC_PG', 'FAERS_PG') {
  $missing = @()
  foreach ($suffix in 'HOST', 'PORT', 'USER', 'PASSWORD', 'DATABASE') {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable("${prefix}_$suffix"))) { $missing += "${prefix}_$suffix" }
  }
  if ($missing.Count -gt 0) {
    Write-Warning "import-taolu-db-env: incomplete credential set; missing: $($missing -join ', ')"
  }
}
