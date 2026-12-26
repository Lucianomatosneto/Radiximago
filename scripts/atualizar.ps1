# ATUALIZA O RADIX PARA A PRODUCAO MAIS NOVA e reconstroi (modo tunel).
# Uso (PowerShell, na pasta do projeto):  .\scripts\atualizar.ps1
# Voltar para uma versao de antes:        .\scripts\atualizar.ps1 -Versao producao208
#
# Por que existe (17/12/2026): trocar de branch no git NAO reconstroi o site,
# e o tunel-ligar.ps1 reconstroi o codigo que ESTIVER no checkout. Entao, se o
# git nao estava na producao nova, o rebuild usava o codigo antigo e parecia
# que "nada subia". Este script faz, em um comando so e na ordem certa:
#   1. traz a lista de versoes do GitHub e confere a internet
#   2. mostra a versao que vai entrar e pede confirmacao
#   3. copia o banco
#   4. troca o git para ela e reconstroi pelo tunel (chama o tunel-ligar.ps1)
#   5. atualiza a estrutura do banco e anota em backups\publicacoes.log
# Ate a copia do banco (passo 3), nada muda no site: parar ali nao tira nada do ar.
param(
    # producaoNNN; vazio = a de numero mais alto
    [string]$Versao = "",
    # so com orientacao: publica mesmo que a copia do banco falhe
    [switch]$SemCopia,
    # a internet que oscila: quantas vezes tentar, e quanto esperar entre elas
    [int]$Tentativas = 4,
    [int]$EsperaSegundos = 10,
    # de onde a reconstrucao baixa programas
    [string[]]$Sites = @("registry-1.docker.io", "registry.npmjs.org", "pypi.org")
)
Set-Location (Split-Path $PSScriptRoot -Parent)

function Parar([string[]]$Linhas) {
    Write-Host ""
    foreach ($linha in $Linhas) { Write-Host $linha -ForegroundColor Red }
    exit 1
}
$nadaMudou = "Nada foi mudado: o site continua na versao de antes."

# 1. Traz a lista de ramos do GitHub (sem mexer no site ainda). Em 23/12/2026 a
#    rede falhava em 3 de cada 10 consultas (RDX-091): por isso as tentativas.
for ($vez = 1; ; $vez++) {
    git fetch origin --prune
    if ($LASTEXITCODE -eq 0) { break }
    if ($vez -ge $Tentativas) {
        Parar "Nao consegui falar com o GitHub em $Tentativas tentativas. O mais provavel e a internet deste computador.", $nadaMudou, "Espere a internet firmar, ou troque de rede, e rode o mesmo comando de novo."
    }
    Write-Host "O GitHub nao respondeu (tentativa $vez de $Tentativas). Tentando de novo em $EsperaSegundos segundos..." -ForegroundColor Yellow
    Start-Sleep -Seconds $EsperaSegundos
}

# 2. Escolhe a versao entre as que o passo 1 JA trouxe. Antes havia outra consulta
#    ao GitHub aqui; quando so ela falhava, a tela dizia que nao havia versao.
$ramos = @(git for-each-ref "--format=%(refname)" refs/remotes/origin |
    ForEach-Object { $_ -replace "^refs/remotes/origin/", "" } |
    Where-Object { $_ -match "^producao\d+$" })
if (-not $ramos) {
    Parar "Falei com o GitHub, mas nao ha nenhuma versao de producao la. Avise para analise.", $nadaMudou
}
if ($Versao) {
    if ($ramos -notcontains $Versao) { Parar "A versao '$Versao' nao existe no GitHub. O nome e como producao208.", $nadaMudou }
    $maisNova = $Versao
} else {
    $maisNova = $ramos | Sort-Object { [int]($_ -replace "producao", "") } | Select-Object -Last 1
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

# 4. Mostra o que vai acontecer e pede confirmacao (RDX-013).
$atual = "$(git rev-parse --abbrev-ref HEAD)"
$numeroAtual = 0
if ($atual -match "^producao(\d+)$") { $numeroAtual = [int]$Matches[1] }
$voltando = [int]($maisNova -replace "producao", "") -lt $numeroAtual
$migracoes = @(git diff --name-only --diff-filter=A HEAD "origin/$maisNova" -- backend/alembic/versions).Count
Write-Host ""
Write-Host "Versao de agora:         $atual ($(git log -1 --format=%h HEAD))"
Write-Host "Versao que vai entrar:   $maisNova ($(git log -1 --format=%h "origin/$maisNova"))" -ForegroundColor Cyan
if ($voltando) {
    Write-Host "E uma versao ANTERIOR: o site volta a ser como era nela. O banco e os dados ficam como estao." -ForegroundColor Yellow
    Write-Host "Depois, para ficar nela, nao rode o atualizar.ps1 sem -Versao: ele publica a de numero mais alto." -ForegroundColor Yellow
}
elseif ($migracoes -gt 0) { Write-Host "Muda a estrutura do banco: sim ($migracoes)" }
else { Write-Host "Muda a estrutura do banco: nao" }
$resposta = Read-Host "Publicar a $maisNova agora? Digite S e Enter (qualquer outra tecla cancela)"
if ("$resposta".Trim() -notmatch "^(s|sim)$") {
    Write-Host "Cancelado. $nadaMudou" -ForegroundColor Yellow
    exit 0
}

# 5. A internet aguenta a reconstrucao? Melhor parar aqui do que no meio.
foreach ($site in $Sites) {
    for ($vez = 1; ; $vez++) {
        try { [void][System.Net.Dns]::GetHostAddresses($site); break } catch {
            if ($vez -ge $Tentativas) {
                Parar "A internet esta falhando: nao encontrei $site em $Tentativas tentativas, e a reconstrucao precisa dele.", $nadaMudou, "Espere a internet firmar, ou troque de rede, e rode o mesmo comando de novo."
            }
            Write-Host "A internet falhou ao procurar $site (tentativa $vez de $Tentativas)..." -ForegroundColor Yellow
            Start-Sleep -Seconds $EsperaSegundos
        }
    }
}

# 6. Copia o banco ANTES de mexer. Fica junto das copias diarias e sai com elas,
#    depois das 14 mais recentes. So conta se o arquivo abre (pg_restore --list).
$copia = "radix-imago-$(Get-Date -Format yyyyMMdd-HHmmss)-antes-da-$maisNova.dump"
Write-Host ""
Write-Host "Copiando o banco..." -ForegroundColor Cyan
docker exec radix-backup sh -c "cd /backups/postgres && pg_dump --format=custom --file=$copia.parcial && test -s $copia.parcial && pg_restore --list $copia.parcial > /dev/null && mv $copia.parcial $copia || { rm -f $copia.parcial; exit 1; }"
if ($LASTEXITCODE -eq 0) {
    Write-Host "Copia do banco pronta: backups\postgres\$copia" -ForegroundColor Green
} elseif ($SemCopia) {
    $copia = "SEM COPIA"
    Write-Host "A copia do banco falhou. Seguindo sem ela, como pedido (-SemCopia)." -ForegroundColor Yellow
} else {
    Parar "Nao consegui copiar o banco, entao parei.", $nadaMudou, "Confira se o Docker esta aberto e rode de novo. Se repetir, mande um print desta tela."
}

# O livro das publicacoes: o que entrou, quando, e com que copia do banco.
function Anotar([string]$Resultado) {
    Add-Content -Path (Join-Path "backups" "publicacoes.log") -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') | $atual -> $maisNova | copia: $copia | $Resultado"
}
function EnsinarAVoltar {
    if ($numeroAtual -gt 0 -and $atual -ne $maisNova) {
        Write-Host "Para voltar a versao de antes:  .\scripts\atualizar.ps1 -Versao $atual"
    }
}

# 7. Troca o git para a versao escolhida (ajusta a branch local ao GitHub).
Write-Host ""
Write-Host "Atualizando para a $maisNova ..." -ForegroundColor Cyan
git checkout -B $maisNova "origin/$maisNova"
if ($LASTEXITCODE -ne 0) {
    Anotar "FALHOU ao trocar o codigo"
    Parar "Nao consegui trocar para a $maisNova (git checkout falhou). Mande um print para analise."
}
Write-Host "Agora em: $(git log --oneline -1)" -ForegroundColor Green

# 8. Reconstroi pelo tunel (reutiliza o tunel-ligar.ps1, que ja confere a chave).
Write-Host ""
Write-Host "Reconstruindo o site (pode levar alguns minutos)..." -ForegroundColor Cyan
& "$PSScriptRoot\tunel-ligar.ps1"
if ($LASTEXITCODE -ne 0) {
    $codigo = $LASTEXITCODE
    Anotar "FALHOU ao reconstruir"
    Write-Host "Se as mensagens acima falam em 'timeout', 'lookup' ou 'network', foi a internet: rode o mesmo comando de novo." -ForegroundColor Yellow
    EnsinarAVoltar
    exit $codigo
}

# 9. Atualiza a ESTRUTURA do banco (migracoes Alembic) ANTES de liberar o acesso.
#    Por que (20/12/2026): o rebuild troca o CODIGO, mas nao mexe no banco. Se o
#    codigo novo espera uma coluna/tabela que ainda nao existe, o sistema quebra
#    (ex.: login 503 "column users.plano does not exist"). As migracoes do Radix
#    sao ADITIVAS (so acrescentam) e seguras; roda-se com os MESMOS arquivos
#    compose do tunel para acertar o conteiner. Se falhar, o script PARA e avisa.
#    Voltando a uma versao anterior nao roda: ela nao conhece as mudancas mais novas
#    do banco, e funciona com elas, porque so acrescentam.
if (-not $voltando) {
    Write-Host ""
    Write-Host "Atualizando a estrutura do banco (migracoes)..." -ForegroundColor Cyan
    docker compose -f docker-compose.yml -f docker-compose.tunel.yml exec -T radix-api alembic upgrade head
    if ($LASTEXITCODE -ne 0) {
        Anotar "FALHOU ao atualizar o banco"
        Write-Host ""
        Write-Host "A atualizacao do banco (alembic upgrade) falhou - NAO conclua o login ainda." -ForegroundColor Red
        Write-Host "O site pode ficar instavel ate o banco ser atualizado. Mande um print desta tela para analise." -ForegroundColor Red
        Write-Host "A copia do banco de antes: $copia"
        EnsinarAVoltar
        exit 1
    }
    Write-Host "Banco atualizado." -ForegroundColor Green
}
Anotar "publicada"

Write-Host ""
Write-Host "Atualizado para a $maisNova e reconstruido." -ForegroundColor Green
Write-Host "No navegador: recarregue com Ctrl+Shift+R (cache limpo) e faca login de novo." -ForegroundColor Green
EnsinarAVoltar
