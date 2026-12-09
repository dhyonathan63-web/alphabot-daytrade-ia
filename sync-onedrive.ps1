param(
  [string]$Message = "chore: sync AlphaBot + Omega para OneDrive"
)

$ErrorActionPreference = "Stop"
Set-Location "D:\robo-daytrade-ia"

# Atualiza backup leve do DNA campeao (sem logs pesados .jsonl nem .env)
if (Test-Path "D:\robo-daytrade-ia\data\champion_dna.json") {
  Copy-Item "D:\robo-daytrade-ia\data\champion_dna.json" "C:\Users\dhyon\OneDrive\Repos\champion_dna.backup.json" -Force
}

$branch = git rev-parse --abbrev-ref HEAD
Write-Host "[OneDrive Sync] Branch atual: $branch" -ForegroundColor Cyan

# Puxa novidades de outros agentes primeiro (rebase limpo)
git pull --rebase onedrive $branch 2>$null

# Salva alteracoes locais (ignorando .env, node_modules, data/, *.apk, android/)
git add -A
$pending = git status --porcelain
if ($pending) {
  git commit -m $Message
} else {
  Write-Host "[OneDrive Sync] Nenhuma alteracao nova para commitar." -ForegroundColor Yellow
}

# Envia SOMENTE para o repositorio local no OneDrive (nunca GitHub)
git push onedrive $branch
Write-Host "[OneDrive Sync] Concluido com sucesso em C:\Users\dhyon\OneDrive\Repos\robo-daytrade-ia.git" -ForegroundColor Green
