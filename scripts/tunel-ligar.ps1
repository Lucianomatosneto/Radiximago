# Liga o Radix em modo DEMONSTRACAO PELA INTERNET (Cloudflare Tunnel).
# Uso (PowerShell, na pasta do projeto):  .\scripts\tunel-ligar.ps1
# Depois acesse: https://app.radiximago.com.br
#
# 04/12/2026: o script confere a chave do tunel ANTES de ligar e PARA com
# mensagem clara se algo der errado (antes escrevia "Pronto" mesmo com erro).
Set-Location (Split-Path $PSScriptRoot -Parent)

# 1. A chave do tunel (CLOUDFLARE_TUNNEL_TOKEN) precisa estar no .env.
#    Confere sem mostrar a chave na tela: ela e uma senha.
$temChave = (Test-Path .env) -and ((Select-String -Path .env -Pattern '^CLOUDFLARE_TUNNEL_TOKEN=\S+' -Quiet))
if (-not $temChave) {
    Write-Host ""
    Write-Host "O tunel NAO foi ligado: falta a chave CLOUDFLARE_TUNNEL_TOKEN no arquivo .env." -ForegroundColor Red
    Write-Host "Como resolver (passo a passo em docs/TUNEL_CLOUDFLARE.md, Parte 2, itens 4 e 5):"
    Write-Host "  1. Em https://one.dash.cloudflare.com -> Networks -> Tunnels -> radix-pc -> Configure -> Docker,"
    Write-Host "     copie o texto depois de '--token ' (comeca com eyJ). E uma senha: nao envie a ninguem."
    Write-Host "  2. Rode: notepad .env"
    Write-Host "  3. Na ultima linha, escreva CLOUDFLARE_TUNNEL_TOKEN= e cole a chave logo depois do =,"
    Write-Host "     sem espacos e sem aspas. Salve (Ctrl+S) e rode este script de novo."
    Write-Host "O Radix continua funcionando normalmente em http://localhost:3000"
    exit 1
}

# 2. Diz as telas qual versao esta sendo publicada (aparece na Estacao):
#    "producao195@1a2b3c4", com "+" se houver codigo alterado a mao. Vem do
#    proprio git, para ninguem precisar lembrar de trocar o numero (RDX-083).
#    Se o git nao responder, publica do mesmo jeito e a tela diz que nao sabe.
$env:RADIX_VERSAO = ""
$ramo = git rev-parse --abbrev-ref HEAD
$codigo = git rev-parse --short=8 HEAD
if ($ramo -and $codigo) {
    $env:RADIX_VERSAO = "$ramo@$codigo"
    if (git status --porcelain --untracked-files=no) { $env:RADIX_VERSAO += "+" }
}

# 3. Liga tudo em modo tunel.
docker compose -f docker-compose.yml -f docker-compose.tunel.yml up -d --build
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "O tunel NAO foi ligado: o Docker mostrou um erro (veja as mensagens acima)." -ForegroundColor Red
    Write-Host "O Radix pode continuar em http://localhost:3000. Mande um print do erro para analise."
    exit 1
}
docker compose -f docker-compose.yml -f docker-compose.tunel.yml ps
Write-Host ""
Write-Host "Pronto. Endereco para compartilhar: https://app.radiximago.com.br" -ForegroundColor Green
Write-Host "As telas podem levar 1 a 3 minutos para abrir na primeira visita."
Write-Host "Mantenha o computador ligado e o Docker aberto enquanto quiser o link funcionando."
