# Lightspeed Backoffice login on this PC (Windows version of login.sh).
#
# Opens a normal browser window with the sync's profile so a PERSON logs in
# and ticks Cloudflare's "Verify you are human". The session (about 14 days)
# stays in the profile; the sync then reads the reports on its own.
#
#   powershell -File login.ps1 vinomad     (or the-brew)
#
# Then MINIMIZE the window (do not close it): the login lives only while
# this browser is open, and the sync reuses it (port below) every 5 minutes.

param([string]$Bar = "vinomad")

$Robots = "C:\Users\user\bklit-ui\services\.robots"
$Profile = Join-Path $Robots "lightspeed\$Bar"
# Same browser as the sync (ROBOT_BROWSER in robots.env), else Edge
$Browser = (Get-Content (Join-Path $Robots "robots.env") | Where-Object { $_ -match '^ROBOT_BROWSER=' } | ForEach-Object { ($_ -split '=', 2)[1] }) |
  Select-Object -First 1
if (-not $Browser) { $Browser = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" }
if (-not (Test-Path $Browser)) { Write-Host "Browser not found: $Browser"; exit 1 }
New-Item -ItemType Directory -Force $Profile | Out-Null
# Same port as KEEP_PORTS in sync.mjs
$Ports = @{ "vinomad" = 9321; "ribs-house" = 9322; "the-brew" = 9323 }
$Port = $Ports[$Bar]
Start-Process $Browser -ArgumentList @(
  "--user-data-dir=`"$Profile`"", "--remote-debugging-port=$Port", "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check",
  "--window-size=1100,1300", "https://pos-admin.lsk.lightspeed.app/"
)
Write-Host "Lightspeed login opened for $Bar. Log in, then MINIMIZE the window (do not close it)."
