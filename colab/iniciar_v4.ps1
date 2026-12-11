param(
  [string]$Root = "D:\AlphaBot-Lab",
  [switch]$InstallAtLogon,
  [switch]$DashboardOnly
)
$ErrorActionPreference = "Stop"
$Here = $PSScriptRoot
$Root = [IO.Path]::GetFullPath($Root)
New-Item -ItemType Directory -Path $Root -Force | Out-Null
$Venv = Join-Path $Here ".venv"
$Python = Join-Path $Venv "Scripts\python.exe"
if (!(Test-Path $Python)) {
  if (Get-Command py -ErrorAction SilentlyContinue) { & py -3 -m venv $Venv }
  else { & python -m venv $Venv }
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível preparar Python." }
}
& $Python -m pip install numpy pandas requests scikit-learn joblib threadpoolctl xgboost lightgbm
if ($LASTEXITCODE -ne 0) { throw "Falha na instalação das dependências." }
# Torch is optional on local CPU; existing V3 comparison requires torch + synced V1 and V3 artifacts.
& $Python (Join-Path $Here "arena_v4.py") --self-test
if ($LASTEXITCODE -ne 0) { throw "Autoteste falhou." }
$Runner = Join-Path $Here "local_supervisor.py"
$Mode = if ($DashboardOnly) { " --dashboard-only" } else { "" }
$Args = '"' + $Runner + '" --root "' + $Root + '"' + $Mode
if ($InstallAtLogon) {
  $Action = New-ScheduledTaskAction -Execute $Python -Argument $Args -WorkingDirectory $Here
  $Trigger = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
  $Settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName "AlphaBot-Arena-V4" -Action $Action -Trigger $Trigger -Settings $Settings -Description "Pesquisa simulada local, sem corretora" -Force | Out-Null
  Start-ScheduledTask -TaskName "AlphaBot-Arena-V4"
} else {
  Start-Process -FilePath $Python -ArgumentList $Args -WorkingDirectory $Here
}
Write-Host "Painel: http://127.0.0.1:5175/"
Write-Host "Dados: $Root"
Write-Host "Para painel Colab + PC, use como Root a pasta AlphaBot real do Google Drive para computador."
Start-Process "http://127.0.0.1:5175/"
