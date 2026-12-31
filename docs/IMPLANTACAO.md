# Colocar o Radix Imago na internet (radiximago.com.br)

> **Preparado, mas sem uso.** Hoje o site sai do computador do Luciano pelo túnel: ver [`TUNEL_CLOUDFLARE.md`](TUNEL_CLOUDFLARE.md). Este guia é para quando houver um servidor próprio.

Guia passo a passo para quem não é da área de TI. Tempo estimado: 1 a 2 horas
na primeira vez.

## Como vai ficar

| Endereço | O que é |
|---|---|
| `https://app.radiximago.com.br` | as telas do sistema (login, curadoria, pesquisa...) |
| `https://api.radiximago.com.br` | a "cozinha" do sistema (o navegador conversa com ela) |
| `https://viewer.radiximago.com.br` | o visualizador de imagens (OHIF) |
| `https://radiximago.com.br` | só redireciona para o `app.` |

Tudo roda num **servidor alugado (VPS)**, com os mesmos containers do
computador. A diferença está em `docker-compose.prod.yml`:

- só o **Caddy** fica aberto para a internet (portas 80 e 443). Ele cria e
  renova sozinho o **cadeado HTTPS** (certificado gratuito da Let's Encrypt)
  e repassa cada endereço ao serviço certo;
- Orthanc, banco de dados, API e visualizador ficam **fechados** para fora;
- as telas são **compiladas** (mais rápidas) e o serviço de voz (Whisper)
  fica desligado;
- o cookie de login vale para `app.`, `api.` e `viewer.` (`COOKIE_DOMAIN`),
  para o visualizador saber quem está logado;
- a página técnica da API (`/docs`) é desligada.

> **Dados:** nesta etapa, só imagens de **teste ou anonimizadas**. Nunca
> envie ao servidor imagens com dados de pacientes.

---

## Passo 1 – Alugar o servidor (VPS)

Sugestão: **Hostinger VPS KVM 2** (2 processadores, 8 GB de memória, 100 GB).

1. Acesse <https://www.hostinger.com.br/servidor-vps> e escolha **KVM 2**.
2. Na configuração:
   - **Localização:** Brasil (São Paulo), para ficar mais rápido;
   - **Sistema operacional:** "Sistema operacional puro" → **Ubuntu 24.04**;
   - crie uma **senha root** forte e guarde-a num gerenciador de senhas.
3. Ao terminar, anote o **endereço IP** do servidor (ex.: `203.0.113.10`),
   que aparece no painel da Hostinger (hPanel → VPS).

## Passo 2 – Apontar o domínio para o servidor (registro.br)

1. Entre em <https://registro.br> → **radiximago.com.br** → **DNS** →
   **Editar zona** (modo avançado, o mesmo em que você colocou os registros
   da Brevo).
2. **Não apague** os registros da Brevo (brevo-code, brevo1/brevo2,
   _dmarc, login...).
3. Adicione 5 registros do tipo **A**, todos com o **IP do servidor**:

| Nome | Tipo | Valor |
|---|---|---|
| (vazio) | A | IP do servidor |
| `www` | A | IP do servidor |
| `app` | A | IP do servidor |
| `api` | A | IP do servidor |
| `viewer` | A | IP do servidor |

4. Clique em **Salvar**. Pode levar de alguns minutos até 2 horas. Para
   conferir, abra <https://dns.google/query?name=app.radiximago.com.br&type=A>.
   Quando aparecer o IP, está pronto.

## Passo 3 – Entrar no servidor

No **PowerShell** do seu computador:

```powershell
ssh root@IP_DO_SERVIDOR
```

Na primeira vez, digite `yes` e depois a senha root. Daqui em diante, os
comandos são digitados **no servidor**, onde o terminal mostra
`root@...:~#`.

## Passo 4 – Preparar o servidor (uma vez só)

```bash
# atualizar o sistema
apt update && apt upgrade -y

# instalar o Docker (site oficial)
curl -fsSL https://get.docker.com | sh

# firewall: deixar entrar só SSH (22), HTTP (80) e HTTPS (443)
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw --force enable

# atualizacoes de seguranca automaticas
apt install -y unattended-upgrades
```

## Passo 5 – Baixar o Radix

```bash
cd ~
git clone -b redesign-ui https://github.com/Lucianomatosneto/radiximago.git
cd radiximago
```

Se o repositório for **privado**, o Git pede usuário e senha:

- **usuário:** o seu usuário do GitHub;
- **senha:** um **token**. Crie em <https://github.com/settings/personal-access-tokens>
  → *Fine-grained token* → só o repositório `radiximago` → permissão
  *Contents: Read-only*.

## Passo 6 – Criar o arquivo de configuração (.env) do servidor

```bash
cp env-producao.example .env
openssl rand -base64 48 | tr -d '/+=' | cut -c1-48
```

O comando `openssl` gera uma chave aleatória a cada execução. Rode-o
**quatro vezes** e use uma chave diferente em cada um destes campos:

- `POSTGRES_PASSWORD`, repetindo a mesma no lugar de `REPITA_A_SENHA` em
  `DATABASE_URL`;
- `JWT_SECRET_KEY`;
- `ORTHANC_PASSWORD`;
- `WHISPER_CHAVE`.

Para editar o arquivo:

```bash
nano .env
```

**Opcional — foto pelo celular (Fase 1):** os valores abaixo já têm
padrão no código e só precisam ir para o `.env` se forem mudados depois
dos testes com aparelhos reais:

- `FOTO_JANELA_MINUTOS=5` (tempo para concluir o envio da foto);
- `FOTO_JANELA_TOLERANCIA_SEGUNDOS=30` (folga só para a foto terminar de
  subir em rede lenta);
- `FOTO_TAMANHO_MAX_MB=10`.

Visualizador OHIF (12/11/2026, ASVS 3.5.5):

- `RADIX_ORIGEM_CONFIAVEL`: endereço das **telas** do Radix, sem barra no fim
  (padrão `http://localhost:3000`; no servidor, `https://app.radiximago.com.br`,
  já definido no `docker-compose.prod.yml`). Só esse endereço pode mostrar o
  OHIF em moldura e trocar mensagens com ele. Valor inválido impede o OHIF de
  ligar (veja `docker compose logs radix-ohif`).

Login em duas etapas (12/11/2026, ASVS 6.5.5):

- `MFA_TOTP_JANELA=0` (padrão): só o código do aplicativo do momento vale
  (no máximo 30 s). Use `1` apenas se muitos celulares estiverem com o relógio
  atrasado: vale também o código anterior (até 60 s). Outros valores impedem
  a API de ligar.

Ainda no arquivo, preencha:

- `SMTP_USER` e `SMTP_PASSWORD`: os **mesmos** da Brevo que já funcionam no
  seu computador;
- `CADDY_EMAIL`: um e-mail seu, que recebe avisos sobre o cadeado HTTPS.

Para salvar: **Ctrl+O**, **Enter**. Para sair: **Ctrl+X**.

## Passo 7 – Ligar o Radix

Crie um atalho para o comando longo:

```bash
echo "alias radix='cd ~/radiximago && docker compose -f docker-compose.yml -f docker-compose.prod.yml'" >> ~/.bashrc
source ~/.bashrc
```

Construa e ligue tudo. A primeira vez demora de 10 a 20 minutos.

```bash
radix up -d --build
```

Crie as tabelas do banco e o primeiro administrador:

```bash
radix exec radix-api alembic upgrade head
radix exec radix-api python criar_admin.py
```

Para conferir se está tudo de pé, use `radix ps`: todos devem aparecer como
"Up" ou "running".

## Passo 8 – Testar

1. Abra <https://app.radiximago.com.br>. O cadeado deve aparecer.
2. Faça login com o administrador criado.
3. Envie uma imagem **de teste** e abra-a no visualizador.
4. Em **Integrações**, faça o teste de e-mail. O link do e-mail agora abre
   no celular também, porque não é mais `localhost`.

Se algo der errado, veja os registros de cada serviço:

```bash
radix logs --tail 50 radix-caddy      # cadeado/HTTPS e enderecos
radix logs --tail 50 radix-api        # sistema
radix logs --tail 50 radix-frontend   # telas
```

O problema mais comum é o **cadeado não ser criado** porque o DNS (Passo 2)
ainda não chegou. Espere o `dns.google` mostrar o IP e rode
`radix restart radix-caddy`.

## Atualizar o sistema (quando houver versão nova no GitHub)

> **Sempre rode o `alembic upgrade head` logo depois de atualizar o código.**
> Se o código novo usar uma coluna que o banco ainda não tem, as telas dão
> erro até a atualização do banco. Foi o que aconteceu em 01/11/2026. Nesse
> intervalo, a API responde "o sistema está sendo atualizado", e o Painel
> administrativo avisa "falta aplicar a atualização do banco de dados".

```bash
radix exec radix-backup sh -c 'ls -lh /backups | tail -3'   # confere o ultimo backup
cd ~/radiximago && git pull
radix up -d --build
radix exec radix-api alembic upgrade head
radix restart radix-ohif   # o visualizador so le a configuracao ao ligar
```

> **Visualizador (OHIF):** o `ohif/app-config.template.js` é lido **só quando
> o contêiner `radix-ohif` liga**. O `up -d --build` não o reinicia, porque a
> imagem dele é fixa. Por isso, mudanças no visualizador (painel Tomografia,
> mouse, tamanho real) só aparecem depois do `restart radix-ohif` e de
> recarregar a página com Ctrl + F5. Foi o que aconteceu em 23/11/2026.

### Ensaio de restauração do backup (sem risco)

Um backup que nunca foi restaurado não é garantia. O serviço `radix-backup` faz o ensaio
**sozinho, uma vez por semana**: liga um PostgreSQL temporário dentro do próprio contêiner, sem
rede, restaura nele a cópia mais recente, confere e apaga tudo. **Não altera o banco do sistema**
(só lê a versão e as contagens, para comparar). Se reprovar, repete a cada dia até passar.

O resultado aparece em **Integrações → Armazenamento** e fica em `backups/ensaio/`
(`ultimo.json` e `historico.txt`). Para rodar na hora:

```bash
docker compose exec radix-backup sh /testar-restauracao.sh
```

Confere a versão do esquema, as tabelas principais, a proteção da auditoria e a abertura e o
tamanho do último backup do Orthanc. A leitura completa das imagens, que demora, é opcional:
`docker compose exec -e COMPLETO=1 radix-backup sh /testar-restauracao.sh`. Pode passar de meia hora sem ser dado como interrompido. Se o ensaio não conseguir ler o banco do sistema, ele aprova a cópia, mas avisa que não comparou as contagens (RDX-168), e a tela Integrações também diz isso (RDX-258).

Termina com "ENSAIO APROVADO" ou lista os `[ERRO]`.

Desde 27/12/2026 (RDX-021): rodar o ensaio à mão não dispara mais uma rodada extra de
cópias; uma tabela que volta vazia reprova sempre que o sistema tem dados nela (se for o
primeiro registro, feito depois da cópia, o ensaio seguinte passa); e o ensaio morto à
força, por exemplo com o computador desligado, é registrado como interrompido na rodada
seguinte e repetido.

## Cópias de segurança (backup)

- O serviço `radix-backup` grava, uma vez por dia, às 3h de Brasília (`BACKUP_HORA` no `docker-compose.yml`), uma cópia do banco e das
  imagens em `~/radiximago/backups` (mantém as 14 mais recentes, por até 14 dias).
- As cópias com mais de 13 dias só são apagadas depois que uma cópia nova dá certo. Se a nova tiver menos da
  metade do tamanho de uma das guardadas, as antigas ficam até sair pela quantidade, e o registro mostra `AVISO`:
  algo pode ter sumido do sistema. Depois de uma limpeza grande de propósito, esse aviso é esperado (RDX-258).
- Se o computador estiver desligado ou suspenso às 3h, a cópia é feita assim que ele voltar. Reiniciar o serviço não
  repete a cópia do dia (RDX-280). Antes, ela saía a cada 24 horas do último reinício, muitas vezes no meio do
  uso. Quando o processador está disputado, o site e o ditado passam na frente da cópia (`cpu_shares`).
- Para fazer uma cópia agora: `docker compose exec radix-backup sh /backup.sh --agora`. Ela ocupa uma das 14 vagas das diárias.
- Mudou `BACKUP_HORA` no `docker-compose.yml`? O `restart` não aplica; é preciso recriar: `radix up -d radix-backup` no servidor ou, no notebook do Luciano, o `atualizar.ps1`.
- Cópia com data futura, de um relógio que já foi acertado, é a primeira a sair quando faltam vagas, menos a mais nova delas. Se uma cópia vencida não puder ser apagada, o registro mostra `AVISO`.
- A espera entre as cópias é feita em pedaços de até 15 minutos, para uma suspensão do computador não atrasar a próxima.
- Se o banco não responder (por exemplo, ainda ligando), o serviço espera até 5
  minutos e depois tenta copiar **só o banco** a cada 15 minutos, até conseguir.
  Se a cópia das imagens falhar, o arquivo fica como `.incompleto` e não conta entre as cópias guardadas.
  Enquanto isso, o registro mostra `Backup INCOMPLETO`. Para conferir:
  `docker logs radix-backup --tail 30`.
- O `atualizar.ps1` reinicia o serviço quando os scripts dele mudam (RDX-258). Se você mudar o `scripts/backup.sh`
  de outro jeito, reinicie para ele usar o
  arquivo novo: `docker compose restart radix-backup`.
- Essa cópia fica **no mesmo servidor**. Ative também o **backup semanal da
  Hostinger** (hPanel → VPS → Backups) e, de vez em quando, baixe uma cópia
  para o seu computador:

```powershell
scp -r root@IP_DO_SERVIDOR:~/radiximago/backups C:\Users\lmnvo\Radiximago_backups_servidor
```

## Pausar e reativar

### Pausa curta (o servidor continua pago)

```bash
radix stop     # tira o Radix do ar; banco e imagens ficam guardados
radix start    # volta exatamente como estava
```

### Pausa longa (cancelar o servidor para parar de pagar)

**1. Gerar a cópia completa.** No servidor:

```bash
cd ~/radiximago
bash scripts/copia-completa.sh
```

O resultado é **um único arquivo** com o banco, as imagens, as fotos de
perfil e o `.env`. No fim, o script mostra o comando para baixá-lo.

**2. Baixar a cópia para o seu PC.** No PowerShell do PC:

```powershell
mkdir C:\Users\lmnvo\Radiximago_copias
scp root@IP_DO_SERVIDOR:/root/radiximago/copias/radix-copia-completa-DATA.tar.gz C:\Users\lmnvo\Radiximago_copias\
```

- Troque `DATA` pelo nome exato que o script mostrou.
- Confira que o arquivo chegou e tem tamanho maior que zero.
- ⚠️ O arquivo contém as senhas do `.env`. Guarde-o só no seu PC ou num
  pendrive. Nunca no GitHub nem por e-mail.

**3. Cancelar o VPS no painel da Hostinger.**

- O domínio radiximago.com.br **não** é cancelado: ele é pago à parte, no
  registro.br.
- Enquanto isso, se quiser, o Radix pode ser mostrado pelo túnel no seu PC
  (docs/TUNEL_CLOUDFLARE.md).

### Reativar depois

1. Contrate um VPS novo e faça os **Passos 1 a 5** deste guia. No Passo 2,
   aponte o domínio para o **IP novo**.
   - **Pule o Passo 6**: o `.env` vem dentro da cópia.
   - **Pule o Passo 7**: a restauração liga tudo.
2. Envie a cópia do PC para o servidor. No PowerShell do PC:

   ```powershell
   scp C:\Users\lmnvo\Radiximago_copias\radix-copia-completa-DATA.tar.gz root@IP_NOVO:/root/
   ```

3. Restaure. No servidor:

   ```bash
   cd ~/radiximago
   echo "alias radix='cd ~/radiximago && docker compose -f docker-compose.yml -f docker-compose.prod.yml'" >> ~/.bashrc
   bash scripts/restaurar-copia.sh ~/radix-copia-completa-DATA.tar.gz
   ```

   Digite `RESTAURAR` quando o script pedir.
4. Abra <https://app.radiximago.com.br>: os usuários, as imagens e as
   curadorias estarão como antes.

> Para ganhar segurança, ensaie uma vez: gere a cópia, restaure-a no mesmo
> servidor e confira que tudo continua lá. Faça isso antes de precisar
> de verdade.

## Modo desenvolvimento x versão compilada (erro "Unexpected end of JSON input")

No computador de desenvolvimento as telas rodam em **modo desenvolvimento**
(`next dev`): cada arquivo alterado é recompilado na hora. Enquanto
recompila, o Next.js às vezes mostra a tela de erro *"Runtime SyntaxError:
Unexpected end of JSON input"* (`loadManifest`). Isso acontece porque ele
tentou ler um arquivo interno que estava sendo regravado. O erro some ao
recarregar a página e **não é um defeito do Rádix**.

No servidor (`docker-compose.prod.yml`) e no túnel (`docker-compose.tunel.yml`)
as telas são **compiladas** uma vez só, antes de ligar (`Dockerfile.prod`:
`next build` e depois `next start`). Sem recompilação, esse erro não tem como
acontecer. Conferido em 01/11/2026 (B4 da auditoria do administrador):
`next build` sem erros, e 200 aberturas seguidas de Usuários, Painel,
Configurações, Integrações e Auditoria na versão compilada, todas com
resposta 200 e nenhum `loadManifest` no registro.

Para usar a versão compilada **no próprio computador** (localhost), no
PowerShell:

```powershell
cd C:\Users\lmnvo\Radiximago
docker compose -f docker-compose.yml -f docker-compose.telas-compiladas.yml up -d --build radix-frontend
```

Para voltar ao modo desenvolvimento:

```powershell
docker compose up -d --build radix-frontend
```

Na versão compilada, alterações nas telas só aparecem depois de rodar o
primeiro comando de novo.

## O que fica fora desta primeira versão (de propósito)

- **Voz (Whisper):** desligado para economizar memória. Para ligar depois:
  `radix --profile voz up -d --build`.
- **Porta DICOM 4242** (envio direto do aparelho): fechada. As imagens entram
  pelo envio na própria tela do sistema.
  Para abrir depois: cadastrar cada aparelho na tela **Aparelhos da rede**
  (só o administrador; o Radix recusa os demais) e liberar a porta 4242 no
  firewall **só** para os IPs desses aparelhos.
- **Dados reais de pacientes:** só depois de revisar a LGPD, o termo do
  Comitê de Ética e o contrato com o provedor (operador de dados).
