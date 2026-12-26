# "Renovar Lightspeed" (Desktop shortcut): opens, in front, the login window
# of every bar whose last sync asked for a login. Edge fills the e-mail and
# password it saved in that bar's window; the person ticks "Verify you are
# human", clicks Log in and minimizes the window (never closes it).

$Repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$Log = Join-Path $Repo "apps\dashboard\.tunnel\robot-lightspeed.log"
$Bars = @("vinomad", "ribs-house", "the-brew")

$need = @()
if (Test-Path $Log) {
  $lines = Get-Content $Log -Tail 60
  foreach ($b in $Bars) {
    $last = $lines | Where-Object { $_ -match " ${b}: (ok|FAILED)" } | Select-Object -Last 1
    if ($last -and $last -match "FAILED") { $need += $b }
  }
}

Add-Type -AssemblyName PresentationFramework
if ($need.Count -eq 0) {
  [System.Windows.MessageBox]::Show("Todos os bares estao conectados ao Lightspeed. Nada a fazer.", "Lightspeed") | Out-Null
  exit 0
}
foreach ($b in $need) {
  & (Join-Path $PSScriptRoot "login.ps1") $b | Out-Null
  [System.Windows.MessageBox]::Show(
    "Janela do Lightspeed aberta para: $b`n`n1. Confira o e-mail e a senha (o Edge preenche sozinho depois da primeira vez; na primeira, digite e clique em Salvar senha).`n2. Marque 'Verify you are human' e clique em Log in.`n3. MINIMIZE a janela (nao feche).`n`nClique OK aqui quando terminar.",
    "Lightspeed - $b") | Out-Null
}
