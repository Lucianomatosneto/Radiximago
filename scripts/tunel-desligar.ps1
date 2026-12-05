# Desliga o tunel e volta o Radix ao modo normal (http://localhost:3000).
# Uso (PowerShell, na pasta do projeto):  .\scripts\tunel-desligar.ps1
#
# 04/12/2026: funciona mesmo sem a chave do tunel no .env (o radix-cloudflared
# e removido pelo nome, sem ler o docker-compose.tunel.yml) e PARA com
# mensagem clara se o Docker der erro.
Set-Location (Split-Path $PSScriptRoot -Parent)
docker rm -f radix-cloudflared 2>$null | Out-Null
docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Algo deu errado ao voltar para o modo normal (veja as mensagens acima)." -ForegroundColor Red
    Write-Host "Mande um print do erro para analise."
    exit 1
}
Write-Host ""
Write-Host "Tunel desligado. O Radix voltou para http://localhost:3000" -ForegroundColor Green
