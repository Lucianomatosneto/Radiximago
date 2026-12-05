# Troca a senha do banco de dados (PostgreSQL) do Radix, com seguranca.
#
# Uso (PowerShell, na pasta do projeto, com o Docker aberto e o Radix ligado):
#   .\scripts\trocar-senha-banco.ps1           -> troca a senha
#   .\scripts\trocar-senha-banco.ps1 -Voltar   -> volta a senha anterior
#
# O que faz, passo a passo:
#   1. Guarda uma copia do .env (.env.antes-troca-senha-DATA-HORA).
#   2. Sorteia uma senha nova e forte (64 letras/numeros) - ninguem precisa
#      decorar: ela fica so no .env.
#   3. Troca a senha DENTRO do banco. Se der erro aqui, PARA sem mexer no .env.
#   4. Escreve a senha nova no .env (POSTGRES_PASSWORD e DATABASE_URL).
#   5. Religa os servicos que usam o banco (API e copia de seguranca).
#   6. Confere se a API voltou a falar com o banco.
# A senha NUNCA aparece na tela. Os dados do banco nao sao apagados.
#
# 05/12/2026: criado para a troca de senha pendente (precaucao: repositorio
# publico). Nenhuma senha real foi encontrada no historico do GitHub.
param([switch]$Voltar)

# 'Continue': no PowerShell 5, avisos do Docker na saida de erro virariam
# falha com 'Stop'. Cada passo confere o resultado ($LASTEXITCODE) por conta.
$ErrorActionPreference = 'Continue'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Parar($mensagem) {
    Write-Host ""
    Write-Host $mensagem -ForegroundColor Red
    exit 1
}

function LerValor($linhas, $nome) {
    $linha = $linhas | Where-Object { $_ -match "^$nome=" } | Select-Object -First 1
    if (-not $linha) { return $null }
    return $linha.Substring($nome.Length + 1).Trim()
}

function GravarEnv($caminho, $linhas) {
    # UTF-8 sem BOM: o Docker le o .env errado quando ha BOM no comeco
    [System.IO.File]::WriteAllLines((Join-Path (Get-Location) $caminho), [string[]]$linhas, (New-Object System.Text.UTF8Encoding($false)))
}

function ArquivosCompose() {
    $temTunel = (Select-String -Path .env -Pattern '^CLOUDFLARE_TUNNEL_TOKEN=\S+' -Quiet)
    $saida = @('-f', 'docker-compose.yml')
    if ($temTunel) { $saida += @('-f', 'docker-compose.tunel.yml') }
    return $saida
}

function TrocarNoBanco($usuario, $banco, $senha) {
    # o comando vai pela "entrada" do psql (e nao na linha de comando), para
    # a senha nao aparecer na lista de processos
    $sql = "ALTER USER `"$usuario`" WITH PASSWORD '$senha';"
    $sql | docker compose exec -T radix-postgres psql -q -U $usuario -d $banco -v ON_ERROR_STOP=1 | Out-Null
    return ($LASTEXITCODE -eq 0)
}

function ReligarEConferir() {
    Write-Host "Religando a API e a copia de seguranca (pode levar 1 minuto)..."
    $arquivos = ArquivosCompose
    docker compose @arquivos up -d | Out-Null
    if ($LASTEXITCODE -ne 0) { return $false }
    $codigo = "import urllib.request,sys; r=urllib.request.urlopen('http://localhost:8000/health/database', timeout=5); sys.exit(0 if r.status==200 else 1)"
    for ($i = 1; $i -le 24; $i++) {
        Start-Sleep -Seconds 5
        docker compose exec -T radix-api python -c $codigo 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return $true }
    }
    return $false
}

if (-not (Test-Path .env)) { Parar "Nao achei o arquivo .env nesta pasta. Rode o script dentro de C:\Users\lmnvo\Radiximago." }
$linhas = Get-Content .env
$usuario = LerValor $linhas 'POSTGRES_USER'
$banco = LerValor $linhas 'POSTGRES_DB'
$atual = LerValor $linhas 'POSTGRES_PASSWORD'
if (-not $usuario -or -not $banco -or -not $atual) { Parar "O .env nao tem POSTGRES_USER, POSTGRES_DB e POSTGRES_PASSWORD preenchidos. Nada foi mudado." }
if (-not (LerValor $linhas 'DATABASE_URL')) { Parar "O .env nao tem a linha DATABASE_URL. Nada foi mudado." }

$ligado = (docker compose ps --status running -q radix-postgres 2>$null)
if (-not $ligado) { Parar "O banco (radix-postgres) nao esta ligado. Abra o Docker Desktop, rode .\scripts\tunel-ligar.ps1 e tente de novo. Nada foi mudado." }

if ($Voltar) {
    $copia = Get-ChildItem -Filter '.env.antes-troca-senha-*' -Force | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $copia) { Parar "Nao achei nenhuma copia .env.antes-troca-senha-*. Nada foi mudado." }
    $anterior = LerValor (Get-Content $copia.FullName) 'POSTGRES_PASSWORD'
    Write-Host "Voltando a senha guardada em $($copia.Name)..."
    if (-not (TrocarNoBanco $usuario $banco $anterior)) { Parar "O banco recusou a troca. Nada foi mudado. Mande um print desta tela." }
    Copy-Item $copia.FullName .env -Force
    if (ReligarEConferir) {
        Write-Host ""
        Write-Host "Pronto: a senha anterior voltou e o Radix esta funcionando." -ForegroundColor Green
    } else {
        Parar "A senha voltou, mas a API ainda nao respondeu. Espere 2 minutos e abra o Radix; se nao abrir, mande um print."
    }
    exit 0
}

# 1. copia do .env
$copia = ".env.antes-troca-senha-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
Copy-Item .env $copia
Write-Host "1/5 Copia do .env guardada em $copia"

# 2. senha nova: 32 bytes aleatorios em hexadecimal (so 0-9 e a-f, sem
#    simbolos que atrapalhem o endereco do banco)
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$nova = -join ($bytes | ForEach-Object { $_.ToString('x2') })
Write-Host "2/5 Senha nova sorteada (nao aparece na tela)"

# 3. troca dentro do banco
if (-not (TrocarNoBanco $usuario $banco $nova)) { Parar "O banco recusou a troca. O .env NAO foi mudado e tudo continua como antes. Mande um print desta tela." }
Write-Host "3/5 Senha trocada dentro do banco"

# 4. escreve no .env
$novas = foreach ($l in $linhas) {
    if ($l -match '^POSTGRES_PASSWORD=') { "POSTGRES_PASSWORD=$nova" }
    elseif ($l -match '^(DATABASE_URL=[^:]+://[^:/@]+:)[^@]*(@.*)$') { $Matches[1] + $nova + $Matches[2] }
    else { $l }
}
GravarEnv '.env' $novas
Write-Host "4/5 Senha nova escrita no .env"

# 5 e 6. religa e confere
if (ReligarEConferir) {
    Write-Host "5/5 A API conversou com o banco usando a senha nova"
    Write-Host ""
    Write-Host "Pronto: senha do banco trocada e Radix funcionando." -ForegroundColor Green
    Write-Host "A copia $copia guarda a senha ANTIGA: depois de usar o Radix normalmente por alguns dias, pode apagar."
} else {
    Write-Host ""
    Write-Host "A API ainda nao respondeu com a senha nova." -ForegroundColor Yellow
    Write-Host "Espere 2 minutos e abra o Radix. Se nao abrir, rode:  .\scripts\trocar-senha-banco.ps1 -Voltar"
    exit 1
}
