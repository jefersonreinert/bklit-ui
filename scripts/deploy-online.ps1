# Publishes the online app (Worker "casa-brasa") from this PC, then rebuilds
# the desktop build. The PC's .env.local (local keys and localhost URLs) is
# moved out of the folder during the online build so it is never bundled;
# the online build uses .env.production (bridge URLs) and the secrets already
# stored on the Worker in Cloudflare.
#
# Run: powershell -ExecutionPolicy Bypass -File scripts\deploy-online.ps1

$ErrorActionPreference = "Continue"
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
$env:NEXT_TELEMETRY_DISABLED = "1"
$Root = "C:\Users\user\bklit-ui\apps\dashboard"
$Hold = "C:\Users\user\bklit-ui\.env.local.desktop-hold"
$Task = "Casa Brasa Local"

function Stop-App {
  $app = (Get-NetTCPConnection -LocalPort 3004 -State Listen -ErrorAction SilentlyContinue).OwningProcess
  if ($app) { Stop-Process -Id $app -Force }
}

Set-Location $Root
# keep the supervisor from restarting the app on a half-built .next
Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -like "*casa-brasa-local.ps1*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Stop-App

$ok = $false
Move-Item "$Root\.env.local" $Hold -Force
try {
  Write-Host "== online build"
  & "C:\Program Files\nodejs\node.exe" node_modules\@opennextjs\cloudflare\dist\cli\index.js build
  if ($LASTEXITCODE -ne 0) { throw "online build failed" }
  Write-Host "== deploy casa-brasa"
  & "C:\Program Files\nodejs\node.exe" node_modules\@opennextjs\cloudflare\dist\cli\index.js deploy
  if ($LASTEXITCODE -ne 0) { throw "deploy failed" }
  $ok = $true
} finally {
  Move-Item $Hold "$Root\.env.local" -Force
  Write-Host "== desktop build"
  & pnpm run build
  if ($LASTEXITCODE -ne 0) { Write-Host "desktop build failed" }
  Start-ScheduledTask -TaskName $Task
}
if ($ok) { Write-Host "== done" } else { exit 1 }
