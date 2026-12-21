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

# 3. Seguranca: PARA so se houver mudanca em CODIGO RASTREADO nao salvo (um
#    arquivo do projeto editado a mao). Arquivos SOLTOS que voce guardou na
#    pasta (PDFs, videos, exports .mbox, docs proprios) sao "nao rastreados":
#    trocar de branch NAO os apaga, entao eles nao travam a atualizacao e NUNCA
#    devem ser apagados. Por isso ignoramos os nao rastreados aqui.
$pendencias = git status --porcelain --untracked-files=no
if ($pendencias) {
    Write-Host ""
    Write-Host "Ha mudanca em codigo do projeto nao salva - nao vou mexer para nao apagar seu trabalho." -ForegroundColor Red
    Write-Host "Veja o que e com:  git status"
    Write-Host "Se essa mudanca no CODIGO nao importa, desfaca so ela com:  git restore ."
    Write-Host "(Isso NAO apaga seus arquivos soltos - PDFs, videos, docs. Em duvida, mande um print.)"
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

# 6. Atualiza a ESTRUTURA do banco (migracoes Alembic) ANTES de liberar o acesso.
#    Por que (20/12/2026): o rebuild troca o CODIGO, mas nao mexe no banco. Se o
#    codigo novo espera uma coluna/tabela que ainda nao existe, o sistema quebra
#    (ex.: login 503 "column users.plano does not exist"). As migracoes do Radix
#    sao ADITIVAS (so acrescentam) e seguras; roda-se com os MESMOS arquivos
#    compose do tunel para acertar o conteiner. Se falhar, o script PARA e avisa.
Write-Host ""
Write-Host "Atualizando a estrutura do banco (migracoes)..." -ForegroundColor Cyan
docker compose -f docker-compose.yml -f docker-compose.tunel.yml exec -T radix-api alembic upgrade head
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "A atualizacao do banco (alembic upgrade) falhou - NAO conclua o login ainda." -ForegroundColor Red
    Write-Host "O site pode ficar instavel ate o banco ser atualizado. Mande um print desta tela para analise." -ForegroundColor Red
    exit 1
}
Write-Host "Banco atualizado." -ForegroundColor Green

Write-Host ""
Write-Host "Atualizado para a $maisNova e reconstruido." -ForegroundColor Green
Write-Host "No navegador: recarregue com Ctrl+Shift+R (cache limpo) e faca login de novo." -ForegroundColor Green
