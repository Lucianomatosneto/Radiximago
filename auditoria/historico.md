# Histórico de auditorias

Estados: **NOVO**, **RECORRENTE**, **RESOLVIDO** (só após reteste), **AGRAVADO**, **ABERTO**.

## Auditoria 01 — 11/11/2026 — commit `8112dd5`

Backend: 604/604 testes. Auditoria da API: 9/9. Frontend: 181/181 + Vitest 11/11 + Playwright 4/4. TypeScript OK. `npm audit` 0 vulnerabilidades. k6: 0 falhas, p95 7,9 ms. Detalhes: `relatorios/2026-11-11_auditoria-01.md` e `..._adendo-infraestrutura.md`.

| ID | Gravidade | Assunto | Estado |
|---|---|---|---|
| A-01 | ALTO | Pillow 12.3.0 com 40 vulnerabilidades (corrige em 13.0.0) | NOVO |
| M-01 | MÉDIO | Senha antiga do banco no histórico público (≠ senha atual) | RECORRENTE (já conhecido pelo projeto) |
| M-02 | MÉDIO | Falha silenciosa ao apagar original na anonimização | NOVO (a confirmar impacto) |
| M-03 | MÉDIO | Orthanc em `:latest` | NOVO |
| M-04 | MÉDIO | Portas expostas no host (4242, 8000, 8042, 3001) | NOVO (suspeita) |
| M-05 | MÉDIO | Pré-checklist de produção pendente (restam: rotação de credenciais, Next.js 14.2.35). **CORS: RESOLVIDO** (reteste: origem desconhecida recusada) | RECORRENTE / parcialmente RESOLVIDO |
| B-01..03, S-01 | BAIXO | Qualidade do código (Ruff) | NOVO |
| S-02 | MÉDIO | Desempenho da tela de login (globo 3D), a confirmar em dispositivo real | NOVO (suspeita) |
| B-04 | BAIXO | 403 erros de tipo em 50 arquivos (Mypy, referência oficial = GitHub Actions) | NOVO |
| B-05 | BAIXO | 6 erros e 22 avisos (ESLint) | NOVO |
| B-06 | BAIXO | `/uploads` (fotos de perfil) público por decisão; nomes imprevisíveis não verificados | NOVO |
| B-07 | BAIXO | `/health/*` responde 200 mesmo com serviço fora do ar | NOVO |
| — | — | Conflito `yarn.lock` × `package-lock.json` | RESOLVIDO (conferido no código) |

## 2026-11-11 — Validação na esteira do GitHub (PR #2, código bebd516)
- Rodaram com sucesso: testes-backend (604/604 + 9/9 auditoria), testes-frontend (181/181 + Vitest 11/11), E2E Playwright (4/4), qualidade, segurança.
- Segurança: pip-audit 40, npm audit 0, Gitleaks 0, Semgrep 0, ESLint 6 erros/22 avisos, Mypy 403/50 arquivos.
- Gitleaks 0 não contradiz M-01 (regra padrão não reconhece senha dentro de URL de banco).
- VALIDADOS pelo canário (commit bc9164e): Gitleaks varreu 426 commits (0 achados; canário = 1). Semgrep rodou 231 regras em 261 arquivos (0 achados; canário = 1).
- Ainda não executados no GitHub: desempenho, zap-passivo, sonarcloud, auditoria-semanal.

## 2026-11-11 — SonarCloud integrado (modo automático, branch main). Achados dele ficam como SUSPEITA até verificação no código.

## 2026-11-12 — Leitura do relatório ZAP passivo (Radix isolado, localhost:3000)
ZAP 2.17.0: 2 Médios (CSP unsafe-inline em script e style), 6 Baixos, 9 Informativos. Nenhum Alto. Nada foi corrigido.
| ID | Severidade | Status | Achado |
|---|---|---|---|
| Z-01 | MÉDIO | CONFIRMADO (código) / impacto real = SUSPEITA | Formulários de login, esqueci-senha e solicitar-acesso sem `method="post"` (só `onSubmit` em JS). Se enviados antes de o JS carregar (ou com JS falhando), o navegador usa GET e e-mail/senha vão para a URL (histórico, logs, Referer). O ZAP, que não executa JS, enviou GET com `senha=ZAP`. |
| Z-02 | BAIXO | CONFIRMADO | Cabeçalho `X-Powered-By: Next.js` exposto (falta `poweredByHeader: false` no next.config). |
| Z-03 | MÉDIO | CONFIRMADO, limite já declarado | CSP com `'unsafe-inline'` em script-src e style-src (documentado em docs/SEGURANCA.md). |
| Z-04 | BAIXO | CONFIRMADO | Faltam COEP, COOP, CORP e Permissions-Policy. |
| Z-05 | INFO | PROVÁVEL FALSO POSITIVO | "Base64 Disclosure" em imagens .webp (texto aleatório de bytes). |
| Z-06 | INFO | NÃO VERIFICÁVEL | "Big Redirect" na raiz; requer análise na 1ª auditoria. |

## 2026-11-12 — Auditoria 02 (autenticação, permissões, anonimização DICOM) — relatório em relatorios/2026-11-12_auditoria-02-*.md
- M-02: CONFIRMADO (código + teste com Orthanc falso). Novos: A-02 (login sem limite por conta, BAIXO/MÉDIO), A-03 (enumeração por tempo, BAIXO). Z-01 e Z-02 ligados ao escopo.
- Nenhum CRÍTICO. Nada foi corrigido; correções aguardam autorização.
- Adendo da Auditoria 02 (máquina do responsável): proxy do Orthanc devolve 401 sem login (5 rotas), banco/Whisper não expostos, Orthanc só aceita aparelhos cadastrados. M-03 CONFIRMADO (orthanc:latest). M-04 reduzido a BAIXO (resta modo túnel). I-04: portas em 0.0.0.0 no modo dev (suspeita).

## 2026-11-12 — Auditoria 03 (geral)
- Relatorio: auditoria/relatorios/2026-11-12_auditoria-03-geral.md. ASVS reavaliado (22 reprovados na matriz 18-19/10; L1 so TLS, a retestar), radon, tamanhos, S-01, Q-01/Q-02. Nada alterado no Radix.

## 2026-11-12 — Fechamento da Auditoria 03
- Correções fundidas em redesign-ui (PRs #3, #26, #4 e Dependabot seguro). Auditoria semanal 43280023341 verde. Login: Lighthouse 61→89, TBT 8,7 s→0,27 s. pip-audit: 0.
- S-01 medido com dados sintéticos: texto livre escala linearmente (3 s com 30 mil fichas e erro de digitação); filtros normais rápidos. Registrado como melhoria futura (índice GIN em coluna de texto normalizado). Ferramenta: auditoria/scripts/medir_busca.py (PR #34).

## 2026-11-12 — Registro de 10 a 12/11 (Termos v1.1, autoria, Sonar lotes 1–3)
- Fonte: handoff do Claude Code (Project: claude/auditoria/HANDOFF_auditoria_continua_2026-11-12.md e RELATORIO_sonar_lotes_1_2_3_2026-11-12.md). Detalhes na seção 10 do relatório 2026-11-12_auditoria-03-geral.md.
- Autoria (retirada de PPGINFOS/UFSC dos textos do usuário): já no GitHub. Termos v1.1 (6 commits), Sonar lote 1 (19) e lote 3 (17): pacotes .mbox NÃO aplicados em 12/11.
- Sonar 53 problemas: lote 1 = 18 correções seguras; lote 2 = decisões (S3516 falso positivo; autoFocus manter 10, remover 1, aguardando decisão); lote 3 = acessibilidade, exige teste manual. Correção à tarefa: S6848 resolvido com papéis ARIA, não com botão (botão com campo dentro seria HTML inválido).
- Pendências jurídicas e de produção listadas na seção 10 do relatório. Continua valendo: só dados de teste/anonimizados até aprovação do CEP.

## 2026-11-12 (noite) — Resultado da tarefa de pendências (Claude Code)
- Fonte: RESULTADO_pendencias_2026-11-12.md e matriz_asvs_mudancas_2026-11-12.csv (Project). Seis branches prontas, PRs ainda não abertos; detalhes e conferências na seção 11 do relatório 2026-11-12_auditoria-03-geral.md.
- Achados novos (segundo fator): 6.5.2 códigos de recuperação em SHA-256 sem sal (MÉDIA); 6.5.5 código do aplicativo vale ~90 s (BAIXA); 3.5.5 OHIF confia na origem de quem o emoldura (BAIXA); 6.4.4 INCONCLUSIVO (falta procedimento de conferência de identidade).
- Cobertura do frontend medida localmente: 7,7% (832/10.798 linhas). O SonarCloud só mostra depois de juntar o PR da branch auditoria/cobertura-frontend.
- Matriz ASVS: 15 linhas reavaliadas (7 mudam de situação). A matriz completa não está no repositório; ferramenta auditoria/scripts/aplicar_mudancas_matriz.py aplica o CSV de mudanças e imprime a contagem.

## 2026-11-12 (noite) — Situação dos branches no GitHub (conferida pela auditoria)
- Troca na aplicação dos pacotes: os branches correcoes/sonar-lote-1 e -lote-3 já existiam vazios localmente; o Lote 1 entrou na redesign-ui LOCAL e o Lote 3 no branch local sonar-lote-1. Correção feita pelo Luciano sem force push (avanço dos branches vazios). A redesign-ui do GitHub não foi afetada.
- Conferido no GitHub: lote-1 = 19 commits; termos-v1-1 = 7, cobertura-frontend = 7, matriz-asvs-2026-11-12 = 3, loaders-try-catch = 5 (contando sobre o lote 1); lote-3 = 18 (base a4559fe, sem o lote 1 por dentro; mergeia sem conflito de texto depois dele).
- Teste de fusão feito pela auditoria (sem publicar): redesign-ui + lote-1 + termos + cobertura + matriz + loaders + lote-3, nessa ordem, sem conflito; `tsc --noEmit` sem erros; `autoFocus` do solicitar-acesso removido.
- Ordem de junção: "Create a merge commit" (nunca squash): 1) lote-1; 2) termos, cobertura, matriz, loaders; 3) lote-3 só após o teste manual de 8 passos; 4) apagar o branch antigo correcoes/termos-v1-1 (6 commits, incompleto, sem test_termos_v11.py).

## 2026-11-12 (madrugada) — Parte 2 juntada e Parte 3 (F, H, J) com PRs abertos
- PRs #46 a #51 juntados em `redesign-ui` (merge commit) com checagens verdes: #46 carregadores com try/catch; #47 S6439 (A); #48 códigos de recuperação 24 caracteres em Argon2id e janela do código (B, C); #49 cloudflared fixado (G); #50 OHIF só com a origem das telas (D); #51 procedimento de identidade (E).
- Parte 3 (feita pela auditoria neste chat, **sem juntar**): #52 aviso de "sem conexão" nas ações (F); #53 registro dos dois meios de conferência ao redefinir 2 etapas (H, ASVS 6.4.4); #54 ESLint 6→0 erros e Ruff 21 imports sobrando (J). Mypy 406 (CI: 403) só relatado. Detalhes: `relatorios/RESULTADO_parte3_2026-11-12.md`.
- Matriz ASVS: mudanças da parte 2 em `matriz/mudancas_2026-11-12_parte2.csv` (6.5.2, 6.5.5, 3.5.5 aprovados após reteste; 3.4.6 evidência ampliada; 6.4.4 segue inconclusivo até juntar o #53). Aplicar depois do arquivo de 12/11 com `scripts/aplicar_mudancas_matriz.py`.
- Decisões pendentes do Luciano: juntar #52/#53/#54; `MFA_TOTP_JANELA` 0 (padrão) ou 1.

## 2026-12-04 — Mypy zerado (pendência A6)
- Mypy: **106 → 0** erros de tipo em 107 arquivos do backend, sem mudança de comportamento (1148 testes passando).
- Principais correções: a expressão que transforma o perfil em texto estava copiada em 12 módulos e virou uma função (`perfil_texto`, em `users.py`); buscas em listas do banco trocadas de `.any()` (obsoleto no SQLAlchemy 2.1) para `any_()`, com o SQL gerado idêntico (conferido); `Image.LANCZOS`/`BILINEAR` para `Image.Resampling.*`; referências que "não podem faltar" (grupo, imagem recebida) passam a responder 404/500 explícito em vez de quebrar com erro genérico.
- Só duas supressões (`type: ignore`), justificadas no próprio código: `Settings()` (os campos vêm do `.env`) e o tratador do limite de requisições (tipagem do Starlette).
