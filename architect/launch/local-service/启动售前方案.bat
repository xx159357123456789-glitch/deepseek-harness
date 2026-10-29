@echo off
rem Taolu Agent one-click launcher. Double-click this file; it runs
rem start-local.ps1 in the same directory via Windows PowerShell.
rem First run performs one-time setup automatically (no input needed).
rem NOTE: keep this file pure ASCII -- cmd.exe parses batch files in the
rem system ANSI codepage and any non-ASCII byte breaks line parsing.
rem Unblock the two entry binaries first: files extracted from a browser
rem download may carry Mark-of-the-Web, which makes Windows block or
rem slow-check the bundled node.exe on colleague machines.
powershell -NoProfile -Command "Unblock-File -LiteralPath '%~dp0start-local.ps1','%~dp0node\node.exe' -ErrorAction SilentlyContinue"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1" %*
if errorlevel 1 (
  echo.
  echo [START FAILED] Please send a screenshot of this window to the administrator,
  echo along with the service log shown above (if any).
  pause
)
