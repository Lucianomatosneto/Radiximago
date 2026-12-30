# HOMOLOGACAO: uma copia do Radix, separada, para ensaiar uma versao antes de publicar (RDX-014).
# Uso (PowerShell, na pasta do projeto):
#   .\scripts\homologacao.ps1 ligar                       a versao em desenvolvimento (redesign-ui)
#   .\scripts\homologacao.ps1 ligar -Versao producao218   uma versao ja preparada
#   .\scripts\homologacao.ps1 acesso     mostra e-mails e senhas novas para entrar
#   .\scripts\homologacao.ps1 codigo     mostra o codigo de 6 numeros do momento
#   .\scripts\homologacao.ps1 estado     o que esta ligado e quanta memoria usa
#   .\scripts\homologacao.ps1 desligar   libera a memoria e guarda os dados de ensaio
#   .\scripts\homologacao.ps1 apagar     apaga os dados de ensaio
#
# Nao mexe na producao: usa outra pasta (ao lado desta), outro banco, outras portas
# e senhas sorteadas. Passo a passo: docs/HOMOLOGACAO.md
param(
    [Parameter(Position = 0)][ValidateSet("ligar", "acesso", "codigo", "estado", "desligar", "apagar")][string]$Acao = "estado",
    [string]$Versao = "redesign-ui",
    # vazio = "<nome desta pasta>-homologacao", ao lado desta
    [string]$Pasta = "",
    [int]$EsperaSegundos = 5
)
$aqui = Split-Path $PSScriptRoot -Parent
$marca = ".homologacao" # so uma pasta criada por este script tem este arquivo
$projeto = "radix-homologacao"

function Parar([string[]]$Linhas) {
    Write-Host ""
    foreach ($linha in $Linhas) { Write-Host $linha -ForegroundColor Red }
    Write-Host "A producao nao foi tocada."
    exit 1
}

if (-not $Pasta) {
    # rodando de dentro da propria copia, a pasta e ela
    if (Test-Path -LiteralPath (Join-Path $aqui $marca)) { $Pasta = $aqui } else { $Pasta = "$aqui-homologacao" }
}
$Pasta = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Pasta)
$existe = Test-Path -LiteralPath $Pasta
if ($existe -and -not (Test-Path -LiteralPath (Join-Path $Pasta $marca))) {
    Parar "A pasta $Pasta existe e nao foi criada por este script. Nao vou mexer nela."
}
if (-not $existe -and $Acao -ne "ligar") { Parar "A homologacao ainda nao foi criada. Rode antes:  .\scripts\homologacao.ps1 ligar" }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Parar "Nao encontrei o Docker neste computador." }

$env_ = Join-Path $Pasta ".env"
$versaoNaTela = ""
# Todo comando do Docker passa por aqui: sempre com o arquivo, o .env e o nome da homologacao.
# Um valor definido no terminal valeria mais que o do .env: estes saem de cena e voltam como estavam.
function Compose {
    $nomes = "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "ORTHANC_PASSWORD", "ORTHANC_AET", "RADIX_VERSAO"
    # so pelo Env: do PowerShell. SetEnvironmentVariable(nome, $null) deixa a variavel VAZIA no
    # PowerShell 7.5, e a producao, atualizada depois na mesma janela, usaria senhas vazias.
    $antes = @{}
    foreach ($nome in $nomes) {
        if (Test-Path "Env:$nome") {
            $antes[$nome] = (Get-Item "Env:$nome").Value
            Remove-Item "Env:$nome"
        }
    }
    if ($versaoNaTela) { $env:RADIX_VERSAO = $versaoNaTela }
    try {
        docker compose --project-name $projeto --project-directory $Pasta --env-file $env_ -f (Join-Path $Pasta "docker-compose.homologacao.yml") @args
    } finally {
        if (Test-Path Env:RADIX_VERSAO) { Remove-Item Env:RADIX_VERSAO }
        foreach ($nome in $antes.Keys) { Set-Item "Env:$nome" $antes[$nome] }
    }
}
function Semear([string]$Pedido) { Compose exec -T radix-api python -m scripts.semear_homologacao $Pedido }

function Sortear([int]$Bytes = 32) {
    $sorteio = New-Object byte[] $Bytes
    $gerador = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $gerador.GetBytes($sorteio)
    $gerador.Dispose()
    return -join ($sorteio | ForEach-Object { $_.ToString("x2") })
}

if ($Acao -eq "acesso") {
    Write-Host "Senhas novas (as de antes deixam de valer):" -ForegroundColor Cyan
    Semear "acesso"
    if ($LASTEXITCODE -ne 0) { Parar "A homologacao nao respondeu. Rode antes:  .\scripts\homologacao.ps1 ligar" }
    Write-Host "Administrador e curador pedem tambem um codigo:  .\scripts\homologacao.ps1 codigo"
    exit 0
}
if ($Acao -eq "codigo") {
    Semear "codigo"
    if ($LASTEXITCODE -ne 0) { Parar "A homologacao nao respondeu. Rode antes:  .\scripts\homologacao.ps1 ligar" }
    exit 0
}
if ($Acao -eq "estado") {
    Compose ps
    $ligados = @(Compose ps --quiet)
    if ($ligados) { docker stats --no-stream --format "table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}" $ligados }
    else { Write-Host "A homologacao esta desligada." }
    exit 0
}
if ($Acao -eq "desligar") {
    Compose stop
    if ($LASTEXITCODE -ne 0) { Parar "O Docker mostrou um erro (veja acima)." }
    Write-Host "Homologacao desligada. Os dados de ensaio continuam guardados." -ForegroundColor Green
    exit 0
}
if ($Acao -eq "apagar") {
    $resposta = Read-Host "Apagar o banco e as imagens DE ENSAIO da homologacao? Digite APAGAR e Enter (qualquer outra coisa cancela)"
    if ("$resposta".Trim() -cne "APAGAR") { Write-Host "Cancelado. Nada foi apagado." -ForegroundColor Yellow; exit 0 }
    if (-not (Test-Path -LiteralPath $env_)) { Set-Content -LiteralPath $env_ -Value "" } # o Docker Compose exige o arquivo
    Compose down --volumes --rmi local
    if ($LASTEXITCODE -ne 0) { Parar "O Docker mostrou um erro (veja acima)." }
    Remove-Item -LiteralPath $env_ -Force # as senhas eram do banco que acabou de ser apagado
    Write-Host "Dados de ensaio apagados. A pasta $Pasta continua no computador; pode ser apagada a mao." -ForegroundColor Green
    exit 0
}

# --- ligar ---
# 1. O codigo, numa pasta separada. Cada passo pode ser repetido: se a internet cair no meio, basta rodar de novo.
$endereco = "$(git -C $aqui remote get-url origin)"
if (-not $endereco) { Parar "Nao encontrei o endereco do GitHub nesta pasta." }
if (-not $existe) {
    Write-Host "Criando a pasta da homologacao: $Pasta" -ForegroundColor Cyan
    New-Item -ItemType Directory -Path $Pasta | Out-Null
    Set-Content -LiteralPath (Join-Path $Pasta $marca) -Value "Pasta criada pelo scripts/homologacao.ps1. Nao e a producao."
}
git init --quiet $Pasta
# se a pasta nao tiver o seu proprio git, os comandos abaixo valeriam para a pasta de cima
$acima = "$(git -C $Pasta rev-parse --show-prefix)"
if ($LASTEXITCODE -ne 0 -or $acima) { Parar "A pasta $Pasta esta com o git estragado. Nao vou mexer nela." }
git -C $Pasta config remote.origin.url $endereco
git -C $Pasta config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"
git -C $Pasta fetch --quiet origin --prune
if ($LASTEXITCODE -ne 0) { Parar "Nao consegui falar com o GitHub. Confira a internet e rode de novo." }
git -C $Pasta rev-parse --verify --quiet "refs/remotes/origin/$Versao" | Out-Null
if ($LASTEXITCODE -ne 0) { Parar "A versao '$Versao' nao existe no GitHub. O nome e como producao218." }
git -C $Pasta cat-file -e "refs/remotes/origin/${Versao}:docker-compose.homologacao.yml"
if ($LASTEXITCODE -ne 0) { Parar "A versao '$Versao' e de antes da homologacao existir. Escolha uma mais nova." }
git -C $Pasta checkout --quiet --force --detach "refs/remotes/origin/$Versao"
if ($LASTEXITCODE -ne 0) { Parar "Nao consegui trocar o codigo da homologacao para $Versao." }

# 2. Senhas proprias, sorteadas uma vez. Nada vem do .env da producao.
if (-not (Test-Path -LiteralPath $env_) -or -not (Select-String -LiteralPath $env_ -Pattern "^POSTGRES_PASSWORD=\S" -Quiet)) {
    $sobras = docker volume ls --quiet --filter "label=com.docker.compose.project=$projeto"
    if ($LASTEXITCODE -ne 0) { Parar "O Docker nao respondeu. Confira se ele esta aberto e rode de novo." }
    if ($sobras) {
        Parar "Ha dados de ensaio de uma copia de antes, e as senhas dela se perderam com a pasta.", "Rode  .\scripts\homologacao.ps1 apagar  e depois ligue de novo."
    }
    $senhaBanco = Sortear 24
    $linhas = @(
        "# Senhas da HOMOLOGACAO, sorteadas pelo scripts/homologacao.ps1. Nao copie as da producao para ca.",
        "ENVIRONMENT=test",
        "POSTGRES_USER=radix_homologacao",
        "POSTGRES_PASSWORD=$senhaBanco",
        "POSTGRES_DB=radix_homologacao",
        "DATABASE_URL=postgresql://radix_homologacao:$senhaBanco@radix-postgres:5432/radix_homologacao",
        "JWT_SECRET_KEY=$(Sortear)",
        "MFA_TOTP_JANELA=1",
        "ORTHANC_URL=http://radix-orthanc:8042",
        "ORTHANC_USERNAME=admin",
        "ORTHANC_PASSWORD=$(Sortear 24)",
        "DICOMWEB_URL=http://radix-orthanc:8042/dicom-web",
        "ORTHANC_AET=RADIXHOMOLOG",
        "DICOM_PORTA=4343",
        "ANONIMIZACAO_CHAVE_UID=$(Sortear)",
        "DADOS_PACIENTE_CHAVE=$(Sortear)",
        "WHISPER_CHAVE=$(Sortear)",
        "FRONTEND_URL=http://localhost:3100",
        "OHIF_BASE_URL=http://localhost:3101",
        "OHIF_URL=http://radix-ohif",
        "SMTP_HOST=radix-mailpit",
        "SMTP_PORT=1025",
        "SMTP_USE_TLS=false"
    )
    # sem BOM: o Docker leria a marca como parte da primeira linha
    [System.IO.File]::WriteAllText($env_, (($linhas -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding $false))
}

# 3. Liga
Write-Host "Ligando a homologacao com $Versao. A primeira vez demora varios minutos..." -ForegroundColor Cyan
$versaoNaTela = "homologacao/$Versao@$(git -C $Pasta rev-parse --short=8 HEAD)"
Compose up -d --build
if ($LASTEXITCODE -ne 0) { Parar "A homologacao nao ligou (veja as mensagens acima)." }

# 4. Banco e dados inventados. O servidor de imagens leva alguns segundos para responder.
Compose exec -T radix-api alembic upgrade head
if ($LASTEXITCODE -ne 0) { Parar "O banco da homologacao nao foi atualizado (veja acima). Se a versao de antes era mais nova que esta, use 'apagar' e ligue de novo." }
for ($vez = 1; ; $vez++) {
    Compose exec -T radix-api python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health/geral')" 2>$null
    if ($LASTEXITCODE -eq 0) { break }
    if ($vez -ge 24) { Parar "O banco ou o servidor de imagens da homologacao nao respondeu." }
    Start-Sleep -Seconds $EsperaSegundos
}
Semear "preparar"
if ($LASTEXITCODE -ne 0) { Parar "Nao consegui preparar as contas e o exame de ensaio (veja acima)." }

Write-Host ""
Write-Host "Homologacao ligada, com $Versao." -ForegroundColor Green
Write-Host "Telas:             http://localhost:3100"
Write-Host "E-mails (falsos):  http://localhost:8125"
Write-Host "Para entrar:       .\scripts\homologacao.ps1 acesso"
Write-Host "Ao terminar:       .\scripts\homologacao.ps1 desligar"
