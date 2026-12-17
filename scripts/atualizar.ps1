# ATUALIZA O RADIX PARA A PRODUCAO MAIS NOVA e reconstroi (modo tunel).
# Uso (PowerShell, na pasta do projeto):  .\scripts\atualizar.ps1
#
# Por que existe (17/12/2026): trocar de branch no git NAO reconstroi o site,
# e o tunel-ligar.ps1 reconstroi o codigo que ESTIVER no checkout. Entao, se o
# git nao estava na producao nova, o rebuild usava o codigo antigo e parecia
# que "nada subia". Este script faz, em um comando so e na ordem certa:
#   1. descobre a producaoNNN mais nova no GitHub
#   2. troca o git para ela (git checkout + traz as mudancas)
#   3. reconstroi pelo tunel (chama o tunel-ligar.ps1)
Set-Location (Split-Path $PSScriptRoot -Parent)

# 1. Traz a lista de ramos do GitHub (sem baixar codigo ainda).
git fetch origin --prune
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Nao consegui falar com o GitHub (git fetch falhou). Confira a internet e tente de novo." -ForegroundColor Red
    exit 1
}

# 2. Descobre a producao mais nova (maior numero): producao108, producao109, ...
$ramos = git ls-remote --heads origin "producao*" |
    ForEach-Object { ($_ -split "`t")[1] -replace "refs/heads/", "" } |
    Where-Object { $_ -match "^producao\d+$" }
$maisNova = $ramos | Sort-Object { [int]($_ -replace "producao", "") } | Select-Object -Last 1
if (-not $maisNova) {
    Write-Host ""
    Write-Host "Nao encontrei nenhuma branch de producao no GitHub. Avise para analise." -ForegroundColor Red
    exit 1
}

# 3. Seguranca: se houver mudancas locais nao salvas, PARA (para nao apagar nada).
$pendencias = git status --porcelain
if ($pendencias) {
    Write-Host ""
    Write-Host "Ha mudancas locais nao salvas nesta pasta - nao vou mexer para nao apagar nada." -ForegroundColor Red
    Write-Host "Se essas mudancas nao importam, descarte com:  git restore . ; git clean -fd"
    Write-Host "Depois rode este script de novo. (Em caso de duvida, mande um print para analise.)"
    exit 1
}

# 4. Troca o git para a producao mais nova (ajusta a branch local ao GitHub).
Write-Host ""
Write-Host "Atualizando para a $maisNova ..." -ForegroundColor Cyan
git checkout -B $maisNova "origin/$maisNova"
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Nao consegui trocar para a $maisNova (git checkout falhou). Mande um print para analise." -ForegroundColor Red
    exit 1
}
Write-Host "Agora em: $(git log --oneline -1)" -ForegroundColor Green

# 5. Reconstroi pelo tunel (reutiliza o tunel-ligar.ps1, que ja confere a chave).
Write-Host ""
Write-Host "Reconstruindo o site (pode levar alguns minutos)..." -ForegroundColor Cyan
& "$PSScriptRoot\tunel-ligar.ps1"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "Atualizado para a $maisNova e reconstruido." -ForegroundColor Green
Write-Host "No navegador: recarregue com Ctrl+Shift+R (cache limpo) e faca login de novo." -ForegroundColor Green
