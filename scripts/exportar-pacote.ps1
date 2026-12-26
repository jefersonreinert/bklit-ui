# Casa Brasa - builds the package that moves the whole project to another PC.
#
# Holds what GitHub does not: the database, the secrets, ~\.casabrasa, the
# changes not yet committed, the Convex and Playwright binaries and the desktop
# installer, plus the code itself as a git bundle (no GitHub login needed).
#
# Run:  powershell -ExecutionPolicy Bypass -File scripts\exportar-pacote.ps1
# Out:  %USERPROFILE%\CasaBrasa-transferencia\CasaBrasa-pacote.zip
#
# The zip holds passwords and keys: keep it private, delete it after use.

param([string]$Destino = "$HOME\CasaBrasa-transferencia")

$ErrorActionPreference = "Stop"
$Repo = Split-Path $PSScriptRoot -Parent
$Dash = Join-Path $Repo "apps\dashboard"
$Node = "C:\Program Files\nodejs\node.exe"
$Pac = Join-Path $Destino "pacote"
$Zip = Join-Path $Destino "CasaBrasa-pacote.zip"

function Step([string]$msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }

# robocopy: exit codes below 8 mean success
function Copy-Dir([string]$from, [string]$to, [string[]]$extra = @()) {
  if (-not (Test-Path $from)) { Write-Host "   (nao existe: $from)"; return }
  robocopy $from $to /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP @extra | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "falhou ao copiar $from" }
}

function Copy-File([string]$from, [string]$to) {
  if (-not (Test-Path $from)) { Write-Host "   (nao existe: $from)"; return }
  New-Item -ItemType Directory -Force (Split-Path $to -Parent) | Out-Null
  Copy-Item $from $to -Force
}

New-Item -ItemType Directory -Force $Destino | Out-Null
if (Test-Path $Pac) { Remove-Item -Recurse -Force $Pac }
if (Test-Path $Zip) { Remove-Item -Force $Zip }
New-Item -ItemType Directory -Force $Pac | Out-Null

Step "1/7 codigo (git bundle)"
git -C $Repo bundle create (Join-Path $Pac "codigo.bundle") --all
if ($LASTEXITCODE -ne 0) { throw "git bundle falhou" }

Step "2/7 alteracoes ainda nao enviadas ao GitHub"
$alt = Join-Path $Pac "alteracoes"
$files = git -C $Repo ls-files -m -o --exclude-standard
foreach ($f in $files) {
  $src = Join-Path $Repo $f
  if (Test-Path $src -PathType Leaf) { Copy-File $src (Join-Path $alt $f) }
}
Write-Host "   $(@($files).Count) arquivos"

Step "3/7 segredos"
$seg = Join-Path $Pac "segredos"
Copy-File (Join-Path $Dash ".env.local") (Join-Path $seg "apps\dashboard\.env.local")
foreach ($f in "selfhosted.env", "bridge-secret", "tunnel-mode.txt") {
  Copy-File (Join-Path $Dash ".tunnel\$f") (Join-Path $seg "apps\dashboard\.tunnel\$f")
}
Copy-Dir (Join-Path $Repo "services\.robots") (Join-Path $seg "services\.robots") @("/XF", "*.log", "*.err")

Step "4/7 banco Convex (copia segura com o banco ligado)"
$data = Join-Path $Dash ".convex\local\default"
$banco = Join-Path $Pac "banco"
New-Item -ItemType Directory -Force $banco | Out-Null
$js = "const {DatabaseSync,backup}=require('node:sqlite');const db=new DatabaseSync(process.argv[1],{readOnly:true});backup(db,process.argv[2]).then(n=>{console.log('   paginas copiadas: '+n);db.close()}).catch(e=>{console.error(e);process.exit(1)})"
& $Node -e $js (Join-Path $data "convex_local_backend.sqlite3") (Join-Path $banco "convex_local_backend.sqlite3")
if ($LASTEXITCODE -ne 0) { throw "backup do banco falhou" }
Copy-Dir (Join-Path $data "convex_local_storage") (Join-Path $banco "convex_local_storage")
Copy-File (Join-Path $data "config.json") (Join-Path $banco "config.json")
Copy-File (Join-Path $data "dashboard.json") (Join-Path $banco "dashboard.json")

Step "5/7 ~\.casabrasa, Convex e navegadores dos robos"
Copy-Dir "$HOME\.casabrasa" (Join-Path $Pac "casabrasa-home")
Copy-Dir "$env:LOCALAPPDATA\convex\binaries" (Join-Path $Pac "convex-binaries")
Copy-Dir (Join-Path $Repo "services\.browsers") (Join-Path $Pac "browsers")

Step "6/7 instalador do app desktop e script de instalacao"
Copy-File (Join-Path $Repo "apps\desktop\release\Casa Brasa Setup 0.1.0.exe") (Join-Path $Pac "Casa Brasa Setup 0.1.0.exe")
Copy-File (Join-Path $PSScriptRoot "instalar-casa-brasa.ps1") (Join-Path $Pac "instalar-casa-brasa.ps1")
@"
CASA BRASA - instalar no outro PC
=================================
1. Extraia este zip numa pasta (ex: Downloads\CasaBrasa-pacote).
2. Abra o PowerShell nessa pasta e rode:

   powershell -ExecutionPolicy Bypass -File .\instalar-casa-brasa.ps1

   Para este PC virar o SERVIDOR (banco + app online + MT5 + robos):

   powershell -ExecutionPolicy Bypass -File .\instalar-casa-brasa.ps1 -Servidor

   So UM PC pode ser servidor. Antes, desligue o servidor no PC antigo.

3. Para o app online funcionar a partir deste PC: instale o Tailscale
   (https://tailscale.com/download) e entre na MESMA conta.

ATENCAO: este pacote tem senhas e chaves. Nao compartilhe e apague do
Google Drive / Downloads depois de instalar.
"@ | Set-Content (Join-Path $Pac "LEIA-ME.txt") -Encoding utf8

Step "7/7 compactando (pode levar alguns minutos)"
& "$env:SystemRoot\System32\tar.exe" -a -c -f $Zip -C $Pac .
if ($LASTEXITCODE -ne 0) { throw "falhou ao criar o zip" }
Remove-Item -Recurse -Force $Pac

$gb = [math]::Round((Get-Item $Zip).Length / 1GB, 2)
Write-Host "`nPronto: $Zip ($gb GB)" -ForegroundColor Green
