# Casa Brasa - local stack on this PC
#
# Keeps running, and restarts when one of them stops:
#   1. Convex backend (database)        http://127.0.0.1:3210 (+ HTTP actions on 3211)
#   2. Dashboard (next start)           http://localhost:3004   (the desktop app loads it)
#   3. Two Cloudflare quick tunnels     3210 and 3211 -> *.trycloudflare.com
#   4. Tells the casa-brasa-api Worker the tunnel URLs, so the fixed address
#      https://casa-brasa-api.casabrasa.workers.dev always reaches this PC.
#
# Run:  powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts\casa-brasa-local.ps1
# Log:  apps\dashboard\.tunnel\stack.log

$ErrorActionPreference = "Continue"
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")

$Repo = Split-Path $PSScriptRoot -Parent
$Root = Join-Path $Repo "apps\dashboard"
$Node = "C:\Program Files\nodejs\node.exe"
$Cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
$Bridge = "https://casa-brasa-api.casabrasa.workers.dev"
$Dir = Join-Path $Root ".tunnel"
$Data = Join-Path $Root ".convex\local\default"
New-Item -ItemType Directory -Force $Dir | Out-Null

# one copy only
$mutex = New-Object System.Threading.Mutex($false, "Global\CasaBrasaLocalStack")
if (-not $mutex.WaitOne(0)) { exit 0 }

function Write-Log([string]$msg) {
  $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Add-Content -Path (Join-Path $Dir "stack.log") -Value $line -Encoding utf8
}

function Test-Port([int]$port) {
  [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Start-Backend {
  if (Test-Port 3210) { return }
  $cfg = Get-Content (Join-Path $Data "config.json") | ConvertFrom-Json
  $bin = (Get-ChildItem "$env:LOCALAPPDATA\convex\binaries" -Recurse -Filter convex-local-backend.exe |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
  if (-not $bin) { Write-Log "convex-local-backend.exe not found"; return }
  $a = @("--port", "3210", "--site-proxy-port", "3211",
    "--instance-name", $cfg.deploymentName, "--instance-secret", $cfg.instanceSecret,
    "--local-storage", (Join-Path $Data "convex_local_storage"),
    (Join-Path $Data "convex_local_backend.sqlite3"))
  Start-Process $bin -ArgumentList $a -WorkingDirectory $Data -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $Dir "backend.log") -RedirectStandardError (Join-Path $Dir "backend.err.log") | Out-Null
  Write-Log "convex backend started"
}

function Start-App {
  if (Test-Port 3004) { return }
  if (-not (Test-Path (Join-Path $Root ".next\BUILD_ID"))) { Write-Log "no production build (.next): run pnpm --filter dashboard build"; return }
  Start-Process $Node -ArgumentList @("node_modules\next\dist\bin\next", "start", "-p", "3004") -WorkingDirectory $Root -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $Dir "app.log") -RedirectStandardError (Join-Path $Dir "app.err.log") | Out-Null
  Write-Log "dashboard started on 3004"
}

function Start-Relay {
  if (Test-Port 8790) { return }
  $relayDir = "$Repo\services\mt5-relay"
  Start-Process $Node -ArgumentList @("server.mjs") -WorkingDirectory $relayDir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $Dir "relay.log") -RedirectStandardError (Join-Path $Dir "relay.err.log") | Out-Null
  Write-Log "mt5 relay started (EA 127.0.0.1:8787, http 8790)"
}

# Background removal of photos ("Remover fundo"), called by Convex only
function Start-Rembg {
  if (Test-Port 7010) { return }
  $rembgDir = "$Repo\services\rembg"
  if (-not (Test-Path "$rembgDir\vendor\key.txt")) { return }
  Start-Process $Node -ArgumentList @("server.mjs") -WorkingDirectory $rembgDir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $Dir "rembg.log") -RedirectStandardError (Join-Path $Dir "rembg.err.log") | Out-Null
  Write-Log "background removal started on 7010"
}

# Read-only robots that used to run on the VPS (services\*-sync): each opens
# a headless browser with its login and posts a snapshot to the local Convex.
# Settings and tokens: services\.robots\robots.env; logins: services\.robots\secrets.
$RobotsDir = "$Repo\services\.robots"
$Robots = @(
  @{ Name = "lightspeed"; Dir = "$Repo\services\lightspeed-sync"; Every = 5; Needs = $null },
  @{ Name = "winemonitor"; Dir = "$Repo\services\wine-monitor-sync"; Every = 15; Needs = "bytheglass.txt" },
  @{ Name = "tableo"; Dir = "$Repo\services\tableo-sync"; Every = 10; Needs = "tableo.env" }
)
$RobotRuns = @{}

function Start-Robots {
  $envFile = Join-Path $RobotsDir "robots.env"
  if (-not (Test-Path $envFile)) { return }
  foreach ($line in [IO.File]::ReadAllLines($envFile)) {
    $i = $line.IndexOf("=")
    if ($i -gt 0 -and -not $line.StartsWith("#")) { Set-Item -Path ("env:" + $line.Substring(0, $i)) -Value $line.Substring($i + 1) }
  }
  foreach ($r in $Robots) {
    $run = $RobotRuns[$r.Name]
    if ($run -and -not $run.Proc.HasExited) { continue }
    if ($run -and ((Get-Date) - $run.At).TotalMinutes -lt $r.Every) { continue }
    if ($r.Needs -and -not (Test-Path (Join-Path $RobotsDir "secrets\$($r.Needs)"))) { continue }
    $log = Join-Path $Dir "robot-$($r.Name).log"
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.old" -Force }
    $p = Start-Process $Node -ArgumentList @("sync.mjs") -WorkingDirectory $r.Dir -WindowStyle Hidden -PassThru `
      -RedirectStandardOutput $log -RedirectStandardError "$log.err"
    $RobotRuns[$r.Name] = @{ Proc = $p; At = Get-Date }
  }
}

$Tunnels = @{}
$TunnelSpecs = @(
  @{ Name = "api"; Port = 3210; Check = "/version" },
  @{ Name = "site"; Port = 3211; Check = "/journal/ping" },
  @{ Name = "relay"; Port = 8790; Check = "/health" }
)

function Start-Tunnel([string]$name, [int]$port) {
  $log = Join-Path $Dir "$name.log"
  Remove-Item $log -ErrorAction SilentlyContinue
  $p = Start-Process $Cloudflared -ArgumentList @("tunnel", "--no-autoupdate", "--protocol", "http2", "--url", "http://127.0.0.1:$port") `
    -WindowStyle Hidden -RedirectStandardError $log -RedirectStandardOutput (Join-Path $Dir "$name.out") -PassThru
  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep 1
    $m = Select-String -Path $log -Pattern "https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
  $Tunnels[$name] = @{ Proc = $p; Url = $url; Fails = 0 }
  Write-Log "tunnel $name -> $url"
}

function Stop-Tunnel([string]$name) {
  $t = $Tunnels[$name]
  if ($t -and $t.Proc -and -not $t.Proc.HasExited) { Stop-Process -Id $t.Proc.Id -Force -ErrorAction SilentlyContinue }
  $Tunnels.Remove($name)
}

function Register-Bridge([hashtable]$payload) {
  $secretFile = Join-Path $Dir "bridge-secret"
  if (-not (Test-Path $secretFile)) { Write-Log "no bridge-secret file"; return $false }
  $body = $payload | ConvertTo-Json -Compress
  try {
    Invoke-RestMethod -Method Post -Uri "$Bridge/__bridge" -Body $body -ContentType "application/json" `
      -Headers @{ "x-bridge-secret" = (Get-Content $secretFile -Raw).Trim() } -TimeoutSec 20 | Out-Null
    Write-Log "bridge registered ($($payload.api))"
    return $true
  } catch {
    Write-Log "bridge register failed: $($_.Exception.Message)"
    return $false
  }
}

function Test-Tunnel([string]$name, [string]$path) {
  $t = $Tunnels[$name]
  if (-not $t -or -not $t.Url -or $t.Proc.HasExited) { return $false }
  try {
    Invoke-WebRequest -Uri ($t.Url + $path) -UseBasicParsing -TimeoutSec 15 | Out-Null
    return $true
  } catch {
    # an HTTP error status still means the tunnel reached the backend, but
    # 52x/530 come from Cloudflare itself: the tunnel lost its connection
    $r = $_.Exception.Response
    if (-not $r) { return $false }
    $code = [int]$r.StatusCode
    return ($code -gt 0 -and $code -lt 520)
  }
}

# ---- Tunnel mode -----------------------------------------------------------
# .tunnel\tunnel-mode.txt holds one word:
#   tailscale  - fixed address through Tailscale Funnel (default)
#   cloudflare - Cloudflare quick tunnels (*.trycloudflare.com, change often)
# Change the word and the supervisor switches within a minute.
$ModeFile = Join-Path $Dir "tunnel-mode.txt"
if (-not (Test-Path $ModeFile)) { Set-Content -Path $ModeFile -Value "tailscale" -Encoding ascii }
$Tailscale = "C:\Program Files\Tailscale\tailscale.exe"
# Funnel allows only these public ports: 443 = Convex, 8443 = HTTP actions, 10000 = MT5 relay
$FunnelPorts = @(
  @{ Public = 443; Local = 3210 },
  @{ Public = 8443; Local = 3211 },
  @{ Public = 10000; Local = 8790 }
)

function Get-TunnelMode {
  $m = ""
  try { $m = (Get-Content $ModeFile -Raw -ErrorAction Stop).Trim().ToLower() } catch {}
  if ($m -eq "cloudflare") { return "cloudflare" }
  return "tailscale"
}

function Get-TailscaleHost {
  try {
    $s = & $Tailscale status --json 2>$null | ConvertFrom-Json
    if ($s.BackendState -ne "Running") { return $null }
    return "https://" + $s.Self.DNSName.TrimEnd(".")
  } catch { return $null }
}

function Enable-Funnel {
  foreach ($f in $FunnelPorts) {
    & $Tailscale funnel --bg "--https=$($f.Public)" "http://127.0.0.1:$($f.Local)" 2>&1 | Out-Null
  }
  Write-Log "tailscale funnel on"
}

function Disable-Funnel {
  & $Tailscale funnel reset 2>&1 | Out-Null
  Write-Log "tailscale funnel off"
}

Write-Log "stack starting"
$registered = $false
$lastRegister = Get-Date "2000-01-01"
$RetryAt = @{}
$Backoff = @{}
$lastCheck = Get-Date "2000-01-01"
$mode = ""
$TsHost = $null
$TsFails = 0

while ($true) {
  Start-Backend
  Start-App
  Start-Relay
  Start-Rembg
  if (Test-Port 3211) { Start-Robots }

  $want = Get-TunnelMode
  if ($want -ne $mode) {
    Write-Log "tunnel mode: $want"
    if ($want -eq "tailscale") {
      foreach ($spec in $TunnelSpecs) { Stop-Tunnel $spec.Name }
      Enable-Funnel
    } elseif ($mode -eq "tailscale") {
      Disable-Funnel
    }
    $mode = $want
    $registered = $false
    $TsFails = 0
  }

  if ($mode -eq "tailscale") {
    if (-not $TsHost) { $TsHost = Get-TailscaleHost }
    # every minute: is the fixed address still answering?
    if ($TsHost -and ((Get-Date) - $lastCheck).TotalSeconds -ge 60) {
      $lastCheck = Get-Date
      try {
        Invoke-WebRequest -Uri "$TsHost/version" -UseBasicParsing -TimeoutSec 15 | Out-Null
        $TsFails = 0
      } catch {
        $TsFails++
        if ($TsFails -ge 3) {
          Write-Log "tailscale address unreachable, turning funnel on again"
          $TsHost = Get-TailscaleHost
          Enable-Funnel
          $TsFails = 0
        }
      }
    }
    if ($TsHost -and (-not $registered -or ((Get-Date) - $lastRegister).TotalMinutes -ge 10)) {
      $registered = Register-Bridge @{ api = $TsHost; site = "$TsHost`:8443"; relay = "$TsHost`:10000" }
      $lastRegister = Get-Date
    }
    Start-Sleep 10
    continue
  }

  foreach ($spec in $TunnelSpecs) {
    $name = $spec.Name
    if (-not $Tunnels[$name] -or $Tunnels[$name].Proc.HasExited -or -not $Tunnels[$name].Url) {
      # after a failed start, wait: retrying every 10 s keeps Cloudflare's
      # quick-tunnel limit (HTTP 429) going
      if ($RetryAt[$name] -and (Get-Date) -lt $RetryAt[$name]) { continue }
      Stop-Tunnel $name
      Start-Tunnel $name $spec.Port
      if ($Tunnels[$name].Url) {
        $Backoff[$name] = 0
        $RetryAt.Remove($name)
      } else {
        $Backoff[$name] = [Math]::Min(15, [Math]::Max(2, 2 * [int]$Backoff[$name]))
        $RetryAt[$name] = (Get-Date).AddMinutes($Backoff[$name])
        Write-Log "tunnel $name failed, next try in $($Backoff[$name]) min"
      }
      $registered = $false
    }
  }

  # every minute: are the tunnels still reachable from the internet?
  if (((Get-Date) - $lastCheck).TotalSeconds -ge 60) {
    $lastCheck = Get-Date
    foreach ($spec in $TunnelSpecs) {
      $name = $spec.Name
      if (-not $Tunnels[$name]) { continue }
      if (Test-Tunnel $name $spec.Check) { $Tunnels[$name].Fails = 0 }
      else {
        $Tunnels[$name].Fails++
        if ($Tunnels[$name].Fails -ge 3) { Write-Log "tunnel $name unreachable, restarting"; Stop-Tunnel $name }
      }
    }
  }

  # (re)register after a change, and every 10 minutes in case KV lost it
  if ($Tunnels["api"] -and $Tunnels["site"] -and $Tunnels["api"].Url -and $Tunnels["site"].Url -and
      (-not $registered -or ((Get-Date) - $lastRegister).TotalMinutes -ge 10)) {
    $payload = @{ api = $Tunnels["api"].Url; site = $Tunnels["site"].Url }
    if ($Tunnels["relay"] -and $Tunnels["relay"].Url) { $payload.relay = $Tunnels["relay"].Url }
    $registered = Register-Bridge $payload
    $lastRegister = Get-Date
  }

  Start-Sleep 10
}
