# Mostrar o Radix pela internet a partir do seu computador (Cloudflare Tunnel)

O Radix continua rodando **no seu PC**, mas qualquer pessoa com o link
consegue abrir `https://app.radiximago.com.br`.

```
Visitante → Cloudflare ⇄ túnel ⇄ seu PC (Docker: telas, API, visualizador)
```

O programa `cloudflared` roda dentro do Docker e **liga de dentro para
fora**, até a Cloudflare. As visitas voltam por essa ligação. Isso traz três
vantagens:

- nenhuma porta do seu roteador é aberta;
- o cadeado HTTPS vem pronto;
- é grátis.

**Limites:**

- o link só funciona com o **PC ligado e o Docker aberto**;
- a velocidade depende da internet da sua casa.

**Dados:** use só imagens de **teste ou anonimizadas**. O túnel mostra
apenas o Radix, nunca as pastas do seu computador.

---

## Parte 1 – Passar o DNS do domínio para a Cloudflare (uma vez só)

Hoje quem responde "onde fica radiximago.com.br" é o registro.br. O túnel
exige que essa resposta passe a vir da Cloudflare. O domínio **continua
sendo seu e continua registrado no registro.br**: só muda quem cuida da
"lista telefônica".

1. Crie a conta grátis em <https://dash.cloudflare.com/sign-up>.
2. No painel, clique em **Add a domain** (Adicionar domínio) e digite
   `radiximago.com.br`. Escolha **Quick scan for DNS records** (procura
   rápida dos registros).
3. Escolha o plano **Free** (US$ 0).
4. A Cloudflare mostra os registros que encontrou. **Confira se estão os
   7 da Brevo**:

   | Tipo | Nome | Conteúdo |
   |---|---|---|
   | TXT | `radiximago.com.br` | `brevo-code:...` |
   | CNAME | `brevo1._domainkey` | `b1.radiximago-com-br.dkim.brevo.com` |
   | CNAME | `brevo2._domainkey` | `b2.radiximago-com-br.dkim.brevo.com` |
   | TXT | `_dmarc` | `v=DMARC1; ...` |
   | CNAME | `login` | `login-radiximago-com-br.brand.brevosend.com` |
   | CNAME | `r.login` | `login-radiximago-com-br.r.brand.brevosend.com` |
   | CNAME | `img.login` | `login-radiximago-com-br.img.brand.brevosend.com` |

   - Se faltar algum, clique em **Add record** e crie-o igual à tabela.
   - **Importante:** nos 5 registros **CNAME** da Brevo, clique na nuvem
     laranja até ela ficar **cinza ("DNS only" / Somente DNS)**. Com a nuvem
     laranja, os e-mails do Radix deixam de ser autenticados.
5. Clique em **Continue**. A Cloudflare mostra **2 nameservers** (os
   "endereços da nova lista telefônica"), por exemplo
   `ana.ns.cloudflare.com` e `bob.ns.cloudflare.com`. Deixe a página aberta.
6. Em <https://registro.br>, entre em **radiximago.com.br** → **DNS** →
   **Alterar servidores DNS**:
   - apague os servidores atuais e cole os **2 da Cloudflare**;
   - se aparecerem campos de **DNSSEC**, deixe-os **vazios**;
   - clique em **Salvar**.
7. Volte à Cloudflare e clique em **Check nameservers**. Pode levar de
   minutos a algumas horas. Quando o domínio aparecer como **Active**,
   chega também um e-mail da Cloudflare.
8. Na Brevo (**Remetentes, domínios e IPs → Domínios**), confira se
   radiximago.com.br continua **autenticado**.

## Parte 2 – Criar o túnel (uma vez só)

1. No painel da Cloudflare, abra **Zero Trust**: menu à esquerda ou
   <https://one.dash.cloudflare.com>.
   - Se for a primeira vez, ele pede um nome de equipe (qualquer um, ex.:
     `radiximago`) e o plano **Free**.
   - Ele pode pedir um cartão mesmo no plano grátis. A cobrança é US$ 0.
2. Vá em **Networks → Tunnels**. Em algumas contas o caminho aparece como
   **Networks → Connectors**.
3. Clique em **Create a tunnel** → **Cloudflared**, dê o nome `radix-pc` e
   salve.
4. Em **Choose your environment**, escolha **Docker**. Aparece um comando
   assim:
   `docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token eyJh...`
   Copie **só o texto depois de `--token `** (o que começa com `eyJ`). Esse
   texto é uma **senha**: não envie para ninguém, nem para o Claude.
   Não rode esse comando: o Radix já liga o túnel com uma **versão fixa** do
   `cloudflared`, definida no `docker-compose.tunel.yml` (o painel mostra
   `:latest`, que mudaria sozinho sem revisão).
5. No seu PC, abra o `.env` do Radix no Bloco de Notas:
   ```powershell
   cd C:\Users\lmnvo\Radiximago
   notepad .env
   ```
   No final do arquivo, acrescente uma linha com o token e salve:
   ```
   CLOUDFLARE_TUNNEL_TOKEN=eyJh...(o texto copiado)
   ```
6. Na Cloudflare, clique em **Next** e cadastre os 3 endereços em
   **Public Hostnames**, um de cada vez:

   | Subdomain | Domain | Type | URL |
   |---|---|---|---|
   | `app` | radiximago.com.br | HTTP | `radix-frontend:3000` |
   | `api` | radiximago.com.br | HTTP | `radix-api:8000` |
   | `viewer` | radiximago.com.br | HTTP | `radix-ohif:80` |

   Clique em **Save tunnel**. A Cloudflare cria sozinha os registros de DNS
   desses 3 endereços.

## Parte 3 – Ligar e desligar (sempre que quiser)

No PowerShell, na pasta do projeto:

```powershell
cd C:\Users\lmnvo\Radiximago
.\scripts\tunel-ligar.ps1
```

A primeira vez demora alguns minutos, porque as telas são compiladas.
Depois, abra <https://app.radiximago.com.br> e compartilhe o link.

- No painel da Cloudflare, o túnel `radix-pc` deve aparecer como
  **HEALTHY** (saudável).
- Enquanto o túnel estiver ligado, **você também** usa o Radix por
  `https://app.radiximago.com.br`. O login pelo `localhost` não funciona
  nesse modo.

Para voltar ao modo normal de trabalho (`http://localhost:3000`):

```powershell
.\scripts\tunel-desligar.ps1
```

Se o PowerShell recusar rodar o script ("execução de scripts desabilitada"),
use uma vez:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\tunel-ligar.ps1
```

## Publicar uma versão nova, e voltar para a de antes

```powershell
.\scripts\atualizar.ps1
```

1. Traz do GitHub a lista de versões. Se a internet falhar, tenta 4 vezes antes de desistir.
2. Mostra a versão de agora, a que vai entrar e se ela muda a estrutura do banco, e pergunta. Só `S` publica; qualquer outra resposta cancela.
3. Confere se a internet encontra o endereço dos sites de onde a reconstrução baixa programas.
4. Copia o banco para `backups\postgres`, com o nome da versão no arquivo. Sem a cópia, não publica. Ficam as 10 últimas cópias feitas antes de publicar, por até 14 dias, numa conta separada das 14 diárias.
5. Troca o código, reconstrói o site e atualiza o banco.
6. Anota em `backups\publicacoes.log` a data, a versão de antes, a nova, a cópia e o resultado.

Se parar até o passo 4, nada mudou: o site continua na versão de antes.

**Para voltar**, por exemplo, à 208:

```powershell
.\scripts\atualizar.ps1 -Versao producao208
```

O código volta; o banco e os dados ficam como estão. As mudanças do banco só acrescentam, por isso a versão de antes deve funcionar com elas. O script pergunta ao próprio banco em que ponto ele está antes de decidir se há o que atualizar. Depois de voltar, rodar o comando sem `-Versao` publica de novo a de número mais alto. Isso também serve para voltar a uma versão anterior a este comando, mas ela traz o `atualizar.ps1` antigo, que publica sem perguntar.

`-SemCopia` publica mesmo que a cópia do banco falhe. Só com orientação: se der errado, não há cópia da hora para restaurar.

## Se algo der errado

Desde 04/12/2026 os scripts `tunel-ligar.ps1` e `tunel-desligar.ps1` **param e avisam em vermelho** quando algo dá errado (antes o `tunel-ligar.ps1` escrevia "Pronto" mesmo com erro). O `tunel-ligar.ps1` confere a chave do túnel antes de ligar, sem mostrá-la na tela.

**Conferir a versão no ar:** abra uma tomografia na Estação de trabalho. Ao lado do título aparece, por exemplo, `v194 · 096e7a78`: o número da versão e o código dela no GitHub. Um `+` no fim quer dizer que havia código alterado à mão no computador. "versão não informada" quer dizer que as telas foram montadas por outro caminho, sem o `tunel-ligar.ps1`, ou que o git não respondeu na hora. Recarregue com Ctrl+Shift+R antes de conferir.

```powershell
docker compose -f docker-compose.yml -f docker-compose.tunel.yml logs --tail 30 radix-cloudflared
docker compose -f docker-compose.yml -f docker-compose.tunel.yml logs --tail 30 radix-api
```

| Mensagem | O que significa |
|---|---|
| "O tunel NAO foi ligado: falta a chave…" (do `tunel-ligar.ps1`) ou "required variable CLOUDFLARE_TUNNEL_TOKEN is missing" | falta a linha do token no `.env` (Parte 2, passos 4 e 5). Para conferir sem mostrar a chave: `(Select-String -Path .env -Pattern '^CLOUDFLARE_TUNNEL_TOKEN=.+').Count` deve dar **1** |
| `.env` salvo como `.env.txt` pelo Bloco de Notas | `Test-Path .env.txt` dá **True**: renomeie com `Rename-Item .env.txt .env` (se já existir um `.env`, junte a linha do token nele) |
| "Unauthorized" / "Invalid tunnel secret" no cloudflared | token copiado errado; copie de novo, sem espaços |
| página da Cloudflare "Error 1033" | o túnel está desligado: rode `tunel-ligar.ps1` |
| página da Cloudflare "Bad gateway 502" | o Radix ainda está ligando; espere 1 minuto |

## Cadastro de novas pessoas

Só **estudante** é aprovado automaticamente depois de confirmar o e-mail. Professor, curador e pesquisador esperam a aprovação do administrador na tela **Usuários**. Com o link público, qualquer pessoa pode se cadastrar como estudante e ver as imagens de teste aprovadas.

Se quiser restringir na fase de demonstração, há duas saídas:

- criar você mesmo as contas, pela tela **Usuários**;
- pedir para o cadastro voltar a exigir a aprovação do administrador.

## Depois: servidor alugado

Quando o Radix for para o servidor (docs/IMPLANTACAO.md), o DNS já estará na
Cloudflare. A forma mais simples é rodar **este mesmo túnel no servidor** e
desligá-lo no PC: os links compartilhados continuam iguais.
