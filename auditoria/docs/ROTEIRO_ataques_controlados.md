# Roteiro de ataques controlados ao Radix Imago

Versão 1 — 13/12/2026. Ferramenta: `auditoria/ferramentas/ataques_controlados.py`.

## Para que serve

Responder, com prova, à pergunta "o Radix resiste aos ataques mais comuns?".
O roteiro faz de fora o que um invasor faria e diz, item por item, se o sistema **RESISTIU** ou **FALHOU**.
Ele **não apaga nem altera dados**: só faz leituras e tentativas de login com senha errada.

## Onde rodar

| Ambiente | Pode? | Por quê |
|---|---|---|
| Cópia local (`http://localhost`) | **Sim, sempre** | é o lugar certo para experimentos (Diretriz Mestra, 06/12/2026) |
| Produção (`radiximago.com.br`) | Só com autorização escrita do responsável, registrada no `REGISTRO_DE_DECISOES.md` | cada tentativa vira registro permanente na auditoria (5 anos); a conta de teste fica travada; a Cloudflare pode bloquear o seu próprio endereço |

O roteiro **recusa** um alvo que não seja `localhost`, a menos que receba `--producao-autorizada`.

## Antes de começar

1. Ligue o Radix no modo normal (`docker compose up -d`), **sem** o túnel.
2. Crie uma **conta de teste** com perfil estudante (por exemplo, `ataque.teste@exemplo.com`). **Nunca use a sua conta de administrador**: ela seria travada por até 24 horas.

## Como rodar (PowerShell, na pasta do projeto)

```powershell
python auditoria\ferramentas\ataques_controlados.py --email ataque.teste@exemplo.com
```

O resultado aparece na tela, uma linha por ataque, e termina com o resumo.
Código de saída 0 = nenhuma falha; 1 = alguma falha.

## O que cada ataque tenta e o que se espera

| Ataque (lista de origem) | O que o roteiro faz | Esperado |
|---|---|---|
| Entrar sem login (`/admin`, trocar ID) | pede `/auth/me`, `/users/`, `/admin/stats`, `/admin/audit-logs`, `/search`, `/images/` sem login | 401, 403 ou 404 |
| Documentação e monitoramento expostos | `/docs`, `/redoc`, `/openapi.json`, `/health/database`, `/health/orthanc` | na internet: 404. Na cópia local ficam abertos de propósito (aparecem como ATENCAO) |
| Cabeçalhos de segurança | lê os cabeçalhos das telas e da API | `nosniff`, `X-Frame-Options`, CSP; em `https://`, também HSTS |
| Pedido vindo de outro site (CSRF) | login com `Origin: https://site-atacante.example` | 403 |
| Injeção de SQL e de script | 5 cargas maliciosas no e-mail e na senha | recusa sem erro 500, sem mensagem do banco e sem devolver o script |
| Descobrir quais e-mails existem | compara a resposta de e-mail inexistente com a de senha errada | respostas iguais |
| Força bruta inventando o próprio IP | 8 senhas erradas, cada uma "dizendo" vir de um IP diferente | 429 a partir da 6ª (o IP inventado é ignorado) |
| Rajada simultânea | 20 senhas erradas ao mesmo tempo | no máximo 10 conferidas, nenhuma resposta 500 |

## O que o roteiro NÃO cobre (e o que cobre cada lacuna)

- **Ataques com login** (trocar o número da imagem, virar administrador, campos protegidos): cobertos pelos testes automáticos a cada PR (`test_8_2_*`, anti-IDOR).
- **Varredura ampla de vulnerabilidades**: o OWASP ZAP passivo roda no GitHub (`.github/workflows/zap-passivo.yml`).
- **Derrubar o site com volume (DDoS)**: não fazer. Na cópia local não prova nada, e na internet a proteção é da Cloudflare.
- **Teste de invasão profissional**: recomendado antes de uso com dados reais de pacientes. Este roteiro é uma autoavaliação.

## Como registrar para a dissertação

Guarde a saída (por exemplo, `... > auditoria\relatorios\ataques_AAAA-MM-DD.txt`) e cite como evidência E2 (execução reproduzível) na matriz ASVS.

## Primeira execução (13/12/2026, ambiente de desenvolvimento do Claude, API local com a configuração de produção)

Resultado: **18 verificações, 0 falhas**. Destaque:

```
[RESISTIU] Forca bruta inventando o proprio IP (8 tentativas): respostas [401, 401, 401, 401, 401, 429, 429, 429]
[RESISTIU] Rajada de 20 senhas erradas ao mesmo tempo: 0 conferidas (maximo 10), 20 recusadas, 0 erros do servidor
```

**Controle negativo** (a mesma API com a configuração antiga, `FORWARDED_ALLOW_IPS=*`):

```
[FALHOU  ] Forca bruta inventando o proprio IP (8 tentativas): respostas [401, 401, 401, 401, 401, 401, 401, 401]
```

Ou seja: antes da correção (PR #430), um robô que inventava o próprio IP nunca era barrado pelo limite por endereço; depois, é barrado na 6ª tentativa. Este par (antes/depois) é a evidência E2 do achado de 13/12/2026.
