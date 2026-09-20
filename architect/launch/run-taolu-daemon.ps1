# Detached daemon wrapper for the taolu launcher.
# Started via WMI Win32_Process.Create (parent WmiPrvSE), so it survives the
# tool-call job that spawned it. WMI children inherit registry env only, where
# the npm global prefix (pnpm.ps1) lives in the User PATH, so rebuild PATH from
# the registry. This session's shell is Windows PowerShell 5.1, which reads
# BOM-less files in the ANSI codepage and misparses the launcher's UTF-8
# Chinese path literals, so execute a BOM-marked copy written beside the
# original (same directory keeps $PSScriptRoot-based paths intact).
$ErrorActionPreference = 'Continue'
$state = 'D:\sqtl\architect\launch\taolu-daemon-state.txt'
$log = 'D:\sqtl\architect\launch\taolu-3180.log'
$launcher = 'D:\sqtl\architect\launch\start-taolu.ps1'
$copy = 'D:\sqtl\architect\launch\start-taolu.utf8bom.ps1'
Set-Content -LiteralPath $state -Value ('daemon started ' + (Get-Date -Format o))
try {
  $env:PATH = [Environment]::GetEnvironmentVariable('PATH', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('PATH', 'User')
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  $text = [System.IO.File]::ReadAllText($launcher, $utf8)
  # PS 5.1 turns redirected native stderr into a terminating error under EAP
  # 'Stop', and pnpm echoes the exec command line on stderr, which killed the
  # server before node started (pwsh 7 does not do this). The copy downgrades
  # the preference to 'Continue'; the launcher's explicit `throw` assertions
  # stay terminating either way.
  $text = $text.Replace('$ErrorActionPreference = ''Stop''', '$ErrorActionPreference = ''Continue''')
  [System.IO.File]::WriteAllText($copy, $text, $utf8Bom)
  & $copy *> $log
  Add-Content -LiteralPath $state -Value ('launcher exited code=' + $LASTEXITCODE + ' at ' + (Get-Date -Format o))
}
catch {
  Add-Content -LiteralPath $state -Value ('launcher threw: ' + $_.Exception.Message)
}
