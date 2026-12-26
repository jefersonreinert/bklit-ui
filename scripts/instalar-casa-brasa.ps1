# Casa Brasa - installs the project on a new PC from the transfer package
# (made by scripts\exportar-pacote.ps1). Run it from the unzipped package folder:
#
#   powershell -ExecutionPolicy Bypass -File .\instalar-casa-brasa.ps1            (desktop + web app)
#   powershell -ExecutionPolicy Bypass -File .\instalar-casa-brasa.ps1 -Servidor  (also the server)
#
# Only ONE PC may be the server: turn the old one off first.

param(
  [string]$Pasta = "$HOME\bklit-ui",
  [switch]$Servidor
)

$ErrorActionPreference = "Stop"
$Pac = $PSScriptRoot
$GitHub = "https://github.com/jefersonreinert/bklit-ui.git"

function Step([string]$msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }

function Copy-Dir([string]$from, [string]$to) {
  if (-not (Test-Path $from)) { Write-Host "   (nao veio no pacote: $from)"; return }
  robocopy $from $to /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "falhou ao copiar $from" }
}

function Update-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

function Need([string]$cmd, [string]$id, [string]$name) {
  if (Get-Command $cmd -ErrorAction SilentlyContinue) { return }
  Write-Host "   instalando $name (o winget pode pedir confirmacao)..."
  winget install -e --id $id
  Update-Path
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "$name nao foi instalado. Instale manualmente e rode este script de novo."
  }
}

function Invoke-Native([string]$what, [scriptblock]$run) {
  & $run
  if ($LASTEXITCODE -ne 0) { throw "$what falhou (codigo $LASTEXITCODE)" }
}

Step "1/8 programas necessarios"
Update-Path
Need "git" "Git.Git" "Git"
Need "node" "OpenJS.NodeJS.LTS" "Node.js"
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Invoke-Native "instalar pnpm" { npm install -g pnpm@9 }
  Update-Path
}
$Node = (Get-Command node).Source

Step "2/8 codigo em $Pasta"
if (Test-Path $Pasta) { throw "A pasta $Pasta ja existe. Apague/renomeie ou use -Pasta outro\caminho." }
Invoke-Native "git clone" { git clone (Join-Path $Pac "codigo.bundle") $Pasta }
Invoke-Native "git remote" { git -C $Pasta remote set-url origin $GitHub }

Step "3/8 alteracoes, segredos e banco"
Copy-Dir (Join-Path $Pac "alteracoes") $Pasta
Copy-Dir (Join-Path $Pac "segredos") $Pasta
Copy-Dir (Join-Path $Pac "banco") (Join-Path $Pasta "apps\dashboard\.convex\local\default")
Copy-Dir (Join-Path $Pac "browsers") (Join-Path $Pasta "services\.browsers")
Copy-Dir (Join-Path $Pac "casabrasa-home") "$HOME\.casabrasa"
Copy-Dir (Join-Path $Pac "convex-binaries") "$env:LOCALAPPDATA\convex\binaries"

Step "4/8 dependencias (pnpm install - demora)"
Push-Location $Pasta
try { Invoke-Native "pnpm install" { pnpm install } } finally { Pop-Location }

Step "5/8 dependencias dos servicos e robos"
foreach ($s in "mt5-relay", "wine-monitor-sync", "whatsapp-bridge") {
  $d = Join-Path $Pasta "services\$s"
  if (Test-Path (Join-Path $d "package.json")) {
    Push-Location $d
    try { Invoke-Native "npm install ($s)" { npm install --no-audit --no-fund } } finally { Pop-Location }
  }
}
# lightspeed-sync and tableo-sync share wine-monitor-sync's playwright
foreach ($s in "lightspeed-sync", "tableo-sync") {
  $link = Join-Path $Pasta "services\$s\node_modules"
  if (-not (Test-Path $link)) {
    New-Item -ItemType Junction -Path $link -Target (Join-Path $Pasta "services\wine-monitor-sync\node_modules") | Out-Null
  }
}

Step "6/8 gerando o app (next build - uns 10 minutos)"
Push-Location (Join-Path $Pasta "apps\dashboard")
try {
  $env:NODE_OPTIONS = "--max-old-space-size=3072"
  Invoke-Native "gen-icons" { & $Node scripts/gen-icons.mjs }
  Invoke-Native "copy-zxing" { & $Node scripts/copy-zxing.mjs }
  Invoke-Native "next build" { & $Node node_modules/next/dist/bin/next build }
} finally { Pop-Location; Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue }

Step "7/8 app desktop"
$setup = Join-Path $Pac "Casa Brasa Setup 0.1.0.exe"
if (Test-Path $setup) { Start-Process $setup -Wait } else { Write-Host "   (instalador nao veio no pacote)" }

Step "8/8 servidor"
$script = Join-Path $Pasta "scripts\casa-brasa-local.ps1"
if ($Servidor) {
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName "Casa Brasa Local" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName "Casa Brasa Local"
  Write-Host "   servidor ligado (tarefa 'Casa Brasa Local'). Log: apps\dashboard\.tunnel\stack.log"
  if (-not (Test-Path "C:\Program Files\Tailscale\tailscale.exe")) {
    Write-Host "   FALTA o Tailscale: instale (https://tailscale.com/download) e entre na mesma conta para o app online funcionar." -ForegroundColor Yellow
  }
  Write-Host "   Deixe o PC sem suspender na tomada (Configuracoes > Energia)." -ForegroundColor Yellow
} else {
  Write-Host "   pulado (este PC nao e o servidor). Para ligar depois:"
  Write-Host "   powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
}

Write-Host "`nPronto! Projeto em $Pasta" -ForegroundColor Green
Write-Host "Apague o pacote (zip e pasta) e tire do Google Drive: ele tem senhas e chaves." -ForegroundColor Yellow
