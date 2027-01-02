# Radix Imago — Documento de Segurança

| Campo | Valor |
|---|---|
| Versão do documento | 1.31 — 30/12/2026 |
| Responsável | Luciano de Matos Neto (PPGINFOS/UFSC) |
| Referência | OWASP Application Security Verification Standard (ASVS) 5.0.0 — alvo: **Nível 2** |
| Atende diretamente | ASVS 2.1.1, 5.1.1, 6.1.1, 6.3.1 (com o código), 7.1.1, 7.1.2, 8.1.1, 15.1.1 |
| Revisão | A cada mudança que afete autenticação, autorização, arquivos ou dependências, e no mínimo a cada 6 meses |

**Documentos complementares** (mesma pasta `docs/`):

| Documento | Assunto | ASVS |
|---|---|---|
| `DADOS_E_PRIVACIDADE.md` | inventário e classificação dos dados (LGPD), proteção por nível, acesso por campo | 14.1.1, 14.1.2, 8.1.2 |
| `REGRAS_DE_NEGOCIO.md` | consistência entre campos, fluxo da ficha, limites anti-abuso, funções pesadas | 2.1.2, 2.1.3, 2.2.3, 2.3.2, 2.4.1, 15.1.3, 15.2.2 |
| `CRIPTOGRAFIA.md` | inventário criptográfico, política de chaves e segredos, agilidade | 11.1.1, 11.1.2, 11.2.2 |
| `COMUNICACOES.md` | todas as conexões entre as partes do sistema | 13.1.1, 13.2.1 |
| `REGISTROS.md` | inventário dos registros (logs) | 16.1.1 |
| `sbom/radix-imago-sbom.cdx.json` | lista de componentes (CycloneDX 1.5), gerada por `scripts/gerar_sbom.py` | 15.1.2 |

> Este documento descreve **as regras que o sistema aplica**. Cada regra cita onde ela está implementada e qual teste automatizado a comprova. Divergência entre este texto e o código é um defeito a corrigir.

---

## 1. Dados tratados (resumo)

| Dado | Exemplo | Proteção |
|---|---|---|
| Conta do usuário | nome, e-mail, perfil, senha (só o resumo Argon2id), segredo do login em duas etapas (cifrado) | login obrigatório; só administrador gerencia contas |
| Imagens DICOM | radiografias odontológicas | anonimização automática no envio; acesso pela portaria das imagens (seção 5) |
| Ficha de curadoria | achados, descrição didática, observações internas | estudante não vê observações internas; só fichas aprovadas aparecem na busca |
| Anotações pessoais | texto livre do usuário | só o dono vê/edita; o compartilhamento leva só a anotação escrita nele |
| Registros de auditoria | quem, o quê, quando, resultado | só administrador consulta; sem senha, áudio ou texto ditado |

O acervo atual é composto por imagens obtidas na internet, sem identificação. **Antes de receber imagens de pacientes**, devem estar resolvidos: aprovação no Comitê de Ética (CEP), remoção de texto gravado nos pixels e revisão dos campos DICOM mantidos (ver `claude/auditoria/resultados_testes_dicom.md`).

## 2. Regras de validação de entrada (ASVS 2.1.1 e 2.2.1)

**Princípio:** toda validação que importa é feita **no servidor** (FastAPI/Pydantic). A validação nas telas é só conforto para o usuário. Valor fora da regra → resposta **422** e nada é gravado.

| Tipo de dado | Regra | Onde |
|---|---|---|
| Listas fechadas (tipo de radiografia, sexo, qualidade, achado, região, erro técnico, perfil, origem) | só valores da lista (*enum*) | modelos em `app/modules/curations.py`, `achados.py` |
| Dentes | numeração FDI de dentes permanentes válida (11–18, 21–28, 31–38, 41–48) | `DENTES_PERMANENTES` |
| Quadrante | 1 a 4 | `search_router.py` |
| Idade | 0 a 120 | `search_router.py`, ficha |
| Coordenadas das marcações | entre 0 e 1 (proporção da imagem) | `curation/schemas.py` |
| Paginação | `skip ≥ 0`; `limit` de 1 a 200 | `search_router.py` |
| E-mail | formato válido (`EmailStr`) | `auth.py` |
| Senha | política única (seção 3.3) | `politica_senha.py` |
| Anotação | 1 a 2000 caracteres | `anotacoes_router.py` |
| Recado de compartilhamento | 1 a 500 caracteres | `compartilhamentos_router.py` |
| Termo do vocabulário | 2 a 150 caracteres | `vocabulario_router.py` |
| Macro de curadoria | nome 2–80, frase 3–150, valor 1–60 | `macros_router.py` |
| Achado "Outro" | exige descrição não vazia | `curation/achados.py` |
| Busca textual | caracteres curinga (`%`, `_`) tratados como texto | `busca_texto.py` |

### 2.1 Tamanhos máximos (ASVS 2.2.1)
Definidos num só lugar, `app/core/limites.py`, e repetidos nas caixas de texto das telas (`maxLength`) para o usuário não perder texto ao salvar.

| Campo | Máximo |
|---|---|
| Descrição didática, achados detalhados, observações internas | 8 000 caracteres (as macros geram até 4 000) |
| Motivo de descarte/revisão, pareceres, observações, descrição de achado e de erro técnico | 2 000 |
| "Outro" de uma marcação | 500 |
| Nome / e-mail / instituição | 150 / 150 / 200 (= colunas do banco; antes, nome maior dava erro 500) |
| Senha recebida | 256 (a política de senha é mais estrita) |
| Código de link | 200 |
| Listas da ficha | dentes 52, marcações 200, achados 100, termos 200, erros técnicos 50, alterações 50 |
| Pasta pessoal (01/12/2026) | nome 40; até 18 fotos por direção (73 arquivos); cada PNG 4 MB e 2048 px; 1 GB e 300 itens por pessoa |

Testes: `tests/test_limites_entrada.py`.

**Garantia geral (ASVS 1.3.3):** o teste `test_1_3_3_todo_texto_recebido_tem_tamanho_maximo` lê o contrato da API (OpenAPI) e falha se algum campo de texto ou lista recebido, no corpo, no endereço ou na consulta, não tiver limite ou lista fechada. Na primeira execução ele achou **4 lacunas**, todas corrigidas:
- o formulário de login aceitava e-mail e senha de qualquer tamanho, e o e-mail digitado ia **inteiro** para a auditoria (`falha_login`); agora, acima de 150/256 caracteres → 422, antes de consultar o banco;
- o identificador de acesso em "Meus acessos";
- o filtro de situação dos pedidos de acesso;
- dois campos das macros.

Também neutralizados antes de **contextos perigosos**:
- todo valor posto em link (`href`) dos e-mails passa por `escape`;
- nomes de arquivo nos cabeçalhos HTTP só levam caracteres seguros (seção 6);
- a busca trata `%` e `_` como texto.

### 2.2 Dados sensíveis fora dos endereços (ASVS 14.2.1)
- O crachá de login vai **só em cookie**, nunca no endereço.
- Os links dos e-mails ("esqueci a senha" e confirmação de cadastro) levam o código **depois do `#`** (`/redefinir-senha#token=...`). Essa parte do endereço não sai do navegador: não chega ao servidor nem a registros de servidores e proxies. A tela lê o código e o **apaga da barra de endereço** na hora (`frontend/src/lib/codigoDoLink.ts`). Links antigos com `?token=` continuam aceitos e também são apagados.
- Os códigos são de uso único, expiram e ficam no banco só como resumo (seção 3.2).

### 2.3 A API devolve só o necessário (ASVS 15.3.1)
- Nenhuma resposta traz resumo de senha, códigos de link ou o identificador interno da sessão.
- Estudante, professor e pesquisador não recebem as **observações internas** da ficha nem o e-mail de outros usuários; a ficha completa é só para a curadoria.
- Comprovação automática: `tests/test_exposicao_de_dados.py` percorre **todas** as rotas de leitura do contrato da API com cada perfil e procura esses dados. Tem controle positivo: o teste falha se não encontrar a ficha, para provar que a varredura enxergou os dados.

**Testes que comprovam (validação):** `test_fdi_invalido_e_rejeitado`, `test_busca_fdi_invalido_e_rejeitado`, `test_outro_sem_descricao_e_rejeitado`, auditoria T-VAL-01/02 (15/10/2026).

## 3. Autenticação e defesas contra força bruta (ASVS 6.1.1 e 6.3.1)

### 3.1 Limites de tentativas (sem login: por endereço de rede; com login: por conta)
| Função | Limite | Ao estourar |
|---|---|---|
| Login (`POST /auth/login`) | 5 por minuto | resposta 429 por 1 minuto |
| Login, **por conta** (trava progressiva, 18/11/2026) | 10 senhas erradas em 15 min → **15 minutos**; 20 em 1 hora → **1 hora**; 30 em 24 horas → **24 horas**. Nunca é permanente sozinha | 429 com o motivo (`codigo: conta_travada`) e o tempo (`minutos`); a tela explica e indica "Esqueci minha senha". O dono recebe e-mail quando a trava começa; no nível de 24 horas, os administradores também. Auditoria: `conta_travada_por_tentativas` |
| Esqueci a senha | 3 por minuto | 429 |
| Formulários públicos para o mesmo e-mail (cadastros somados; "esqueci a senha" à parte) | 5 por hora, por endereço de e-mail digitado (RDX-253) | 429 |
| Redefinir a senha | 10 por minuto | 429 |
| Pedir acesso (cadastro) | 5 por minuto | 429 |
| Confirmar e-mail do cadastro | 10 por minuto; o link é **invalidado** após 5 senhas erradas | 429 / link bloqueado |
| Compartilhar imagem / responder | 20 por minuto | 429 |
| Transcrição de voz | 120 por minuto | 429 |
| Qualquer outra rota (limite geral) | 600 por minuto | 429 |

Implementação: biblioteca `slowapi` (`@limiter.limit` em cada rota) e um "vigia" próprio para o limite geral (`app/core/rate_limit.py`). Os limites de e-mail, ZIP, envio de DICOM e sincronização, por hora, estão em `REGRAS_DE_NEGOCIO.md`, seção 3. Testes: `test_rate_limit_no_login`, `tests/test_anti_abuso.py`.

### 3.1.1 Robôs que trocam de endereço e pedidos enviados juntos (13/12/2026)
Achados da conferência com listas de segurança publicadas por desenvolvedores (`claude/auditoria/CONFERENCIA_checklists_instagram_2026-12-13.md` no Projeto):

| Ataque | Defesa | Teste |
|---|---|---|
| **Inventar o próprio endereço.** Com `FORWARDED_ALLOW_IPS=*`, o uvicorn usava o **primeiro** endereço do cabeçalho `X-Forwarded-For`, que o visitante escreve; um robô trocava de "IP" a cada tentativa e escapava dos limites por endereço | Produção (túnel e Caddy) confia só nas redes internas (`127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`). Vale o **último** endereço externo da lista, que a Cloudflare ou o Caddy escreveu | `tests/test_ip_real_atras_do_proxy.py` |
| **Trocar de endereço IPv6.** Um cliente recebe um bloco /64 inteiro | Sem login, os limites contam IPv6 pelo bloco /64 (`endereco_agrupado`) | idem |
| **Mandar 20 a 30 tentativas juntas.** Todas liam a mesma contagem de falhas, ainda baixa, e passavam | Login: cada tentativa reserva a vez da conta no PostgreSQL (`pg_try_advisory_xact_lock`); quem chega com outra em andamento recebe 429 (`codigo: tentativa_em_andamento`) na hora, sem fila. Código do aplicativo: a tentativa é contada **antes** de conferir o código, numa operação só | `tests/test_tentativas_simultaneas.py` |
| **Alcançar a API direto pela rede Wi-Fi.** No modo túnel as portas ficavam em todas as interfaces | No modo internet, as portas 8000, 3000, 3001 e 8042 ficam só em `127.0.0.1`. O túnel usa a rede interna do Docker. A porta DICOM 4242 continua aberta de propósito (entrada dos aparelhos) | `test_tunel_deixa_as_portas_so_neste_computador` |
| **Sem HSTS no modo túnel.** Só o Caddy mandava `Strict-Transport-Security`; a avaliação no endereço público mostrou que faltava (ASVS 3.4.1) | Em produção a API manda `max-age=31536000`; as telas também, quando montadas para a API em `https://` (`next.config.mjs`) | `tests/test_hsts_e_saude_interna.py` |
| **Saúde detalhada aberta.** `/health/database` e `/health/orthanc` mostravam a qualquer visitante o estado do banco e das migrações (ASVS 13.4.5); só o Caddy as escondia | Em produção respondem só a pedidos de dentro do servidor (loopback ou rede interna) e a administrador/suporte logado (painéis); os demais recebem 404. `/health` simples continua aberto. Desde 27/12/2026 (RDX-076) há também `/health/geral`, aberto e com limite de 20 pedidos por minuto, para o vigia de fora: diz só se o sistema está inteiro (200) ou não (503), sem contar qual parte parou | idem |
| **Cookie sem prefixo** (ASVS 3.3.1). Sem o prefixo, um site falso em `http://` conseguiria gravar um cookie de sessão por cima do verdadeiro | Em produção o cookie se chama `__Secure-access_token`: o navegador só o aceita vindo por HTTPS e com `Secure`. `__Host-` não é possível porque a sessão vale em app., api. e viewer. (3.3.3 não se aplica). A portaria das imagens lê os dois nomes e prefere o novo; o login apaga o cookie antigo. Na publicação, todos entram de novo uma vez | `test_cookie_de_sessao_tem_prefixo_secure_em_producao` e seguintes |
| **Código-fonte gravável e testes na produção** (ASVS 15.2.3). No modo túnel a API montava a pasta `backend` inteira (gravável) e a imagem levava testes, fotos de perfil e anexos da curadoria | `.dockerignore` tira testes, DICOM de teste e dados de usuários da imagem; no modo túnel a API roda o código da imagem e só monta as pastas de dados | `test_imagem_da_api_nao_leva_testes_nem_dados_de_usuarios`, `test_tunel_roda_o_codigo_da_imagem_e_so_monta_pastas_de_dados` |

### 3.2 Outras defesas
- Mensagem **igual** para e-mail inexistente e senha errada ("Email ou senha incorretos"); "esqueci a senha" sempre responde a mesma frase (não revela quais e-mails existem).
- Senhas guardadas só como resumo **Argon2id** (as anteriores a 19/10/2026, em bcrypt, são convertidas no próximo login).
- Todas as falhas de login são registradas na auditoria (`falha_login`), o que permite ao administrador identificar ataques.
- Conta suspeita pode ser **bloqueada** pelo administrador; o bloqueio vale na hora.
- Código de redefinição: aleatório (256 bits), validade de 60 minutos, uso único; no banco fica **só o resumo SHA-256** do código (ASVS 6.4.1), como na confirmação de e-mail.
- Não existem contas padrão; o primeiro administrador é criado por `criar_admin.py`, que pede a senha no terminal.

### 3.3 Política de senha (ASVS 6.2.1, 6.2.4, 6.2.5, 6.2.8, 6.2.9, 6.2.12)
Uma única função (`app/core/politica_senha.py`) decide se uma senha **nova** pode ser usada, em todas as entradas: cadastro público, troca da própria senha, redefinição ("esqueci") e criação de conta pelo administrador.

| Regra | Valor | Justificativa |
|---|---|---|
| Tamanho mínimo | 8 caracteres | ASVS 6.2.1 |
| Tamanho máximo | 128 caracteres, com qualquer acento ou símbolo | ASVS 6.2.9 pede ao menos 64. O Argon2id lê a senha **inteira** (ASVS 6.2.8); antes, com bcrypt, o limite era 64 caracteres e 72 bytes |
| Senhas comuns | recusadas (11.663 senhas, ignorando maiúsculas) | ASVS 6.2.4 pede ao menos as 3 000 mais comuns |
| Senhas **vazadas** | recusadas: as 100 mil senhas mais frequentes em vazamentos (base Have I Been Pwned, lista do NCSC do Reino Unido); ficam as 46.476 com 8 caracteres ou mais | ASVS 6.2.12. Checagem **local**: nada sai do servidor (decisão de 19/10/2026) |
| Contexto | recusa senha igual ao e-mail, à parte antes do "@" ou ao nome | ASVS 6.2.11 |
| Composição | **não** exige maiúscula/número/símbolo | ASVS 6.2.5: regras de composição levam a senhas previsíveis; incentiva-se frase curta |

- Lista: `app/core/senhas_comuns.txt` — lista "passwords" do zxcvbn 4.5.0 (licença MIT), filtrada para 8 a 64 caracteres, mais senhas comuns no Brasil e palavras do contexto (Radix, UFSC, odontologia, perfis). Fica dentro do sistema: **nenhuma senha é enviada a serviço externo**.
- Lista de vazadas: `app/core/senhas_vazadas.txt` (SecLists, licença MIT, `100k-most-used-passwords-NCSC.txt`, baixada em 19/10/2026).
- Senhas já cadastradas continuam valendo; a regra se aplica na próxima troca.
- Testes: `tests/test_politica_senha.py`, `tests/test_password_reset.py`.

### 3.4 Login em duas etapas (ASVS 6.3.3; decisão de 19/10/2026)

| Perfil | Situação |
|---|---|
| Administrador, suporte, curador, administrador da instituição (30/11/2026) | **obrigatório**: no 1º login depois da atualização, a pessoa cadastra um aplicativo autenticador (Google ou Microsoft Authenticator) lendo um QR code |
| Professor, pesquisador, estudante | **opcional**: liga e desliga em "Meus acessos" (desligar exige senha **e** código) |

Como funciona:
1. **Senha certa** → em vez da sessão, a pessoa recebe um "vale" de 5 minutos, que **não abre nada** no sistema;
2. **código do aplicativo** (6 números, troca a cada 30 s) → a sessão é aberta.

Proteções:
- cada código vale **uma vez** e só no intervalo de 30 s do momento (ASVS 6.5.5). A configuração `MFA_TOTP_JANELA` permite aceitar também o código anterior (até 60 s) para celular com relógio atrasado; padrão **0**. O código do intervalo seguinte nunca é aceito;
- cada "vale" aceita no máximo **5 tentativas** e é usado uma vez só;
- as rotas têm limite de 10 pedidos por minuto;
- quem já tem aplicativo cadastrado **não** cadastra outro só com a senha (impede o invasor de trocar o celular);
- o segredo do aplicativo fica **cifrado** no banco (`CRIPTOGRAFIA.md`).

**Celular perdido:**
- **8 códigos de recuperação** de uso único, mostrados uma vez no cadastro. Podem ser gerados de novo em "Meus acessos". Cada um tem **24 caracteres** em 6 grupos (cerca de 119 bits) e fica no banco só como resumo **Argon2id com sal**, o mesmo das senhas (ASVS 6.5.2, desde 12/11/2026). Os códigos antigos (8 caracteres, resumo SHA-256) foram **invalidados** pela migração `f1a3c5e7b9d2`: no próximo login com o aplicativo, o sistema gera os novos, mostra uma vez e registra `codigos_recuperacao_regenerados`;
- sem eles, o **administrador** usa "Redefinir 2 etapas" na tela Usuários, depois de confirmar a identidade da pessoa por outro meio;
- se quem perdeu foi o próprio administrador, existe um roteiro no servidor: `docker compose exec radix-api python redefinir_segundo_fator.py`.

#### 3.4.1 Perdeu o celular e os códigos: como confirmar a identidade (ASVS 6.4.4)

O requisito pede que, quando alguém perde o segundo fator, a identidade seja conferida com a **mesma força** do cadastro. Procedimento a seguir (redigido em 12/11/2026):

1. **Quem pede:** a própria pessoa, nunca um colega em nome dela.
2. **Quem autoriza e executa:** um **administrador** do Radix, que **não** pode ser a própria pessoa. Para o próprio administrador, quem executa é quem administra o servidor, pelo roteiro `redefinir_segundo_fator.py`, seguindo os mesmos passos de conferência.
3. **Como confirmar a identidade (os dois passos são obrigatórios):**
   - a pessoa escreve **a partir do e-mail cadastrado na conta** (o e-mail da instituição dela). O administrador **responde para esse endereço**, e não para outro que a mensagem indicar, pedindo a confirmação;
   - **e** um segundo meio independente: conversa **presencial** ou por **videochamada**, com documento com foto, **ou** confirmação por escrito do **responsável acadêmico** da pessoa (orientador, coordenador ou chefia), pelo e-mail institucional dele.
4. **Nunca** se redefine o segundo fator só com um e-mail, uma ligação ou uma mensagem de aplicativo, nem a pedido de terceiros, nem com "urgência" alegada. Pressa é um sinal comum de golpe.
5. **Prazo:** até **2 dias úteis** depois de concluída a conferência. Se a conferência não fechar, o pedido é recusado e a pessoa é avisada pelo e-mail cadastrado.
6. **Execução:** tela Usuários → "Redefinir 2 etapas". O sistema apaga o cadastro do aplicativo e os códigos, **encerra todas as sessões** da pessoa e registra `segundo_fator_redefinido_pelo_admin` (quem fez, para quem, quando, de onde **e quais meios de conferência foram usados**). No próximo login, se o perfil exige, a pessoa cadastra o aplicativo de novo.
7. **Registro da conferência:** o administrador anota, fora do sistema e **sem cópia de documentos**, data, os dois meios usados e quem confirmou, e guarda junto da mensagem de pedido. Não se guarda foto nem número de documento (LGPD: só o necessário).

**Registro da conferência no sistema (implementado em 12/11/2026, ASVS 6.4.4):** ao clicar em "Redefinir 2 etapas", o administrador escolhe, em uma **lista fechada**, os meios que usou (e-mail cadastrado, presencial, videochamada, responsável acadêmico) e confirma que seguiu este procedimento. O botão só funciona com **dois meios diferentes** marcados, e o servidor **confere de novo** (recusa com erro 422 se vier menos de dois, repetidos, fora da lista, ou sem a confirmação). A auditoria `segundo_fator_redefinido_pelo_admin` passa a guardar **quais meios** foram usados, sem campo de texto livre, sem documento e sem dado pessoal. O roteiro do servidor (`redefinir_segundo_fator.py`, para o próprio administrador) segue só o procedimento escrito. **Limite:** o sistema registra o que o administrador declarou, e não consegue provar que a conferência de fato aconteceu; por isso o passo 7 (anotação fora do sistema) continua valendo.

**Limite declarado:** como é **parcial** (estudantes, professores e pesquisadores podem entrar só com a senha), o item 6.3.3 continua **reprovado** na matriz. A escolha foi do responsável, para não exigir celular de estudantes, que só veem imagens já anonimizadas e aprovadas.

Testes: `tests/test_segundo_fator.py` (18 testes, 6 deles da conferência de identidade) e `tests/test_mfa_codigos_fortes.py` (códigos de recuperação e janela do código).

**Bloqueio progressivo por conta:** implementado em 18/11/2026 (seção 3.1). Não existe bloqueio definitivo automático, de propósito: ele deixaria qualquer pessoa travar a conta de um colega só digitando o e-mail dele (recomendação do NIST SP 800-63B e da OWASP). O bloqueio definitivo continua sendo decisão do administrador. Mensagens da tela de login: senha errada, conta travada (com o tempo), muitas tentativas da mesma rede, conta bloqueada e conta inativa têm textos diferentes; "conta bloqueada" e "conta inativa" só aparecem depois da senha certa. **Limite aceito:** a mensagem de conta travada só aparece para e-mails cadastrados, então quem tentar 10 vezes descobre que aquele e-mail existe (já era assim antes); o ganho de explicar a trava a quem é dono da conta foi considerado maior.

## 4. Sessão (ASVS 7.1.1 e 7.1.2)

| Regra | Valor | Justificativa |
|---|---|---|
| Onde fica o "crachá" (token JWT) | cookie `HttpOnly`, `SameSite=Lax` (inacessível a scripts da página); em produção, `Secure` e nome `__Secure-access_token` (13/12/2026) | evita roubo por XSS e cookie gravado por site falso |
| Inatividade | **60 minutos** sem uso encerram a sessão | equilíbrio entre segurança e sessões de curadoria longas |
| Renovação | enquanto o usuário usa o sistema, o crachá é renovado automaticamente (após metade da validade) | não desconectar quem está trabalhando |
| Duração máxima absoluta | **12 horas** desde o login, mesmo com uso contínuo | ASVS 3.3.2 (v4) / 7.3.2 (v5): reautenticação periódica |
| Sessões simultâneas | **permitidas, sem limite** (ex.: computador da clínica e notebook) | uso acadêmico em vários locais; cada sessão é rastreada e pode ser encerrada |
| Sair | encerra a sessão **no servidor** (cópia do crachá deixa de valer) e pede ao navegador para limpar o cache, nos dois endereços: o da API e, desde 25/12/2026 (RDX-143), o das telas, onde ficam os cortes das tomografias (`frontend/src/lib/sair.ts`). Recusar um termo também limpa. Fechar o navegador sem sair, ou a sessão vencer sozinha, não limpa | ASVS 7.4.1, 14.3.1 |
| Armazenamento do navegador | guarda só preferências (tema, guias já vistos, menu, nova tela da Estação). Única exceção, decidida pelo Luciano em 22/12/2026: a pintura ainda não salva, por até 30 dias (os vencidos saem ao abrir qualquer tela do Rádix; se ninguém abrir o Rádix naquele navegador, nada pode apagá-los), sem a imagem do exame nem dado pessoal além do número interno do usuário. Outra conta não vê nem envia; quem tem acesso técnico ao computador poderia achar o desenho | ASVS 14.3.3 |
| Novo login no mesmo navegador | encerra a sessão anterior daquele navegador | ASVS 7.2.4 |
| Trocar a senha | encerra as sessões dos **outros** aparelhos; o atual continua | ASVS 7.4.3 |
| Redefinir a senha ("esqueci") | encerra **todas** as sessões | quem esqueceu pode ter perdido o controle da conta |
| Conta bloqueada, inativa ou excluída | acesso recusado na hora, em qualquer sessão | ASVS 7.4.2 |
| **Meus acessos** (menu do perfil) | o usuário vê cada acesso aberto (aparelho resumido, endereço de rede, início, último uso) e encerra um ou todos os outros; nunca os de outra pessoa | ASVS 7.5.2 |
| Administrador | encerra todos os acessos de um usuário (tela Usuários) ou de **todos** (menos o dele) — ex.: incidente | ASVS 7.4.5 |
| Dado que afeta a autenticação | só a senha pode mudar, e **exige a senha atual**; ninguém troca o e-mail de uma conta; não há MFA (decisão pendente, grupo 6) | ASVS 7.5.1 |
| Crachá (JWT) | além de assinatura e validade, precisa dizer **quem emitiu** (`iss=radix-imago`), **para quem** (`aud=radix-imago-api`) e **para que** (`tipo=sessao`); faltando ou diferente → recusado | ASVS 9.2.2, 9.2.3 |

Implementação: `app/modules/sessoes.py` (tabela `sessoes_usuario`), `app/core/sessao.py`, `app/modules/auth.py`. Testes: `tests/test_sessao.py`, `tests/test_sessoes_revogaveis.py`.

## 5. Autorização (ASVS 8.1.1)

### 5.1 Por função (o que cada perfil pode fazer)
| Função | Admin | Suporte | Curador | Professor | Estudante | Pesquisador | Admin da instituição |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Gerenciar usuários e pedidos de acesso | ✅ | — | — | — | — | — | só da própria instituição e só estudante, professor, curador e pesquisador (aprovar pedidos, bloquear, encerrar acessos, redefinir o 2º fator); não cria, não edita, não exclui |
| Ativar/desativar imagens, sincronizar com o Orthanc | ✅ | ✅ | — | — | — | — | — |
| Enviar imagens e ver a fila do que enviou | ✅ | ✅ | ✅ | ✅ | — | — | — |
| Enviar imagem pela tela "Enviar imagem" (arquivo ou câmera do celular): estudante escolhe "só para mim" ou "para análise" de um professor/curador; professor, curador e admin mandam para a fila (desde 08/11/2026) | ✅ | — | ✅ | ✅ | ✅ | — | — |
| Criar os próprios grupos de envio e mandar imagens a pessoas e grupos (quem recebe vê a imagem; ela continua na fila de curadoria) | ✅ | — | ✅ | ✅ | — | — | — |
| Preencher a ficha de curadoria (tipo, região, achados, desenhos, descrição) **só das imagens que enviou**, como sugestão: enviar ao curador ou guardar em Minhas imagens. Não aprova nem descarta | ✅ | — | ✅ | ✅ | — | — | — |
| Analisar imagens enviadas por estudantes (colocar na fila de curadoria ou devolver com recado) — só quem foi escolhido | — | — | ✅ | ✅ | — | — | — |
| Cadastrar, liberar e bloquear **aparelhos de raio X da rede** (tela "Aparelhos da rede"); o suporte só vê a lista e testa a conexão. Aparelho não cadastrado ou bloqueado tem o envio **recusado** pelo Orthanc (nome DICOM e IP conferidos) | ✅ | só vê e testa | — | — | — | — | — |
| Enviar a prancha a outras pessoas (qualquer usuário cadastrado e ativo): vai **só um link que exige login**; só quem recebeu abre. O PDF anexado só vai para o próprio e-mail | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Curadoria — **gravar** (editar fichas, achados, aprovar, descartar, segunda opinião, voz, macros, vocabulário) | ✅ | — | ✅ | — | — | — | — |
| Curadoria — **só ler** (fichas, fila, indicadores) | ✅ | ✅ | ✅ | — | — | — | — |
| Indicadores e relatórios | ✅ | ✅ | ✅ | — | — | — | — |
| Auditoria | ✅ | — | — | — | — | — | — |
| Pesquisar, visualizar, salvar, anotar e compartilhar imagens aprovadas | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Instituições: aprovar ou recusar cadastros, editar nome e sigla, suspender, aprovar o 2º administrador, ligar nomes antigos (30/11/2026) | ✅ | — | — | — | — | — | — |
| Ver as atividades (ação, resultado e data, sem detalhes) das pessoas de uma instituição | ✅ todas | — | — | — | — | — | só da própria |
| Indicar o 2º administrador da própria instituição (só vale com a aprovação do administrador do Rádix) | — | — | — | — | — | — | ✅ |
| Resultados do modo desafio, com pseudônimo `P-xxxxxxxx` (30/11/2026; registro desligado até o TCLE) | ✅ | — | — | — | — | — | — |
| Reconstruções da tomografia (panorâmica, canal, MPR, série por angulação da Estação): **criar** | ✅ | — | ✅ | — | — | — | — |

Fonte única: constantes `PERFIS_ADMIN`, `PERFIS_IMAGENS`, `PERFIS_CURADORIA` (leitura), `PERFIS_CURADORIA_ESCRITA`, `PERFIS_ENVIO_IMAGENS` em `app/modules/auth.py`, aplicadas por `exigir_perfis(...)` em cada rota. O administrador da instituição (30/11/2026) entra pelas constantes `PERFIS_GESTAO_PESSOAS` e `PERFIS_GERIDOS_PELA_INSTITUICAO` de `app/modules/instituicoes.py`; o escopo (só a própria instituição, só os 4 perfis, instituição ativa) é conferido em cada rota por `filtrar_usuarios_do_escopo` e `conferir_alvo_no_escopo`, e quem está fora recebe **404** (não revela que a pessoa existe). **Toda** rota exige login, exceto login, cadastro, senha, verificação de saúde, Termos e, desde 30/11/2026, o cadastro público de instituição, a confirmação do e-mail dele e a lista pública de instituições ativas (só nome e sigla), todas com limite de tentativas. A lista aprovada de rotas públicas é conferida por `auditoria/testes_api/test_rotas_exigem_login.py`.

### 5.2 Por dado (o que cada pessoa pode ver)
| Dado | Regra |
|---|---|
| Resultados da pesquisa | só fichas **aprovadas** de imagens **ativas** |
| Imagens no visualizador (portaria das imagens) | admin: tudo; suporte: tudo, só leitura; curador: imagens cadastradas no Radix; demais: só aprovadas ou compartilhadas com a própria pessoa. Listas gerais e API do Orthanc: só admin/suporte |
| Anotações pessoais | só o autor; quem recebe um compartilhamento vê só a anotação escrita no próprio compartilhamento e pode ocultá-la **só para si** |
| Imagens salvas | só o dono |
| Medidas da Estação de trabalho (RDX-036, 23/12/2026) | só o autor lê, grava e volta a uma versão anterior, e só enquanto puder abrir a série; o servidor recusa (403) se a sessão mudou de pessoa com a tela aberta. Nada fica no armazenamento do navegador. Testes: `test_medidas_guardadas.py` |
| Pasta pessoal da Estação de trabalho (01/12/2026): reformatações, aquisições em rotação e panorâmicas (04/12/2026) | **só quem gerou** (lista, imagem, ZIP, apagar; outra pessoa recebe 404, sem saber que existe); o estudo privado no Orthanc só passa pela portaria das imagens para o dono; gera quem pode abrir a tomografia (mesma regra da portaria) |
| Compartilhamentos | só imagens aprovadas; só remetente e destinatário veem |
| Observações internas da ficha | só perfis de curadoria |
| Ranking de curadores | cada curador vê só a própria posição |
| Pessoas e pedidos de acesso, para o administrador da instituição (30/11/2026) | só os da própria instituição e só dos 4 perfis; administrador, suporte e outros administradores da instituição ficam fora; com a instituição suspensa, nada |
| Lista pública de instituições | só as **ativas**, só nome e sigla |
| Dados do paciente e termo no envio do estudante (29/11/2026) | só quem enviou e o analista escolhido, enquanto a imagem está em análise ou devolvida; o administrador **não** lê; cada leitura vai para a auditoria sem o conteúdo; a identificação é apagada ao ir para a curadoria, ao ser retirada ou após 30 dias |
| Marcações locais da resposta a um compartilhamento (29/11/2026) | ficam **só na resposta** (quem respondeu e quem recebeu a resposta); nunca alteram a ficha da curadoria |
| Resultados do modo desafio | só o administrador; só contagens, por pseudônimo, sem nome, e-mail ou número de cadastro; cada consulta vai para a auditoria |

Testes: `test_auth.py`, `test_acesso_imagens.py`, `test_saved_images.py`, `test_compartilhamentos.py`, `test_achados_api.py` (IDOR), `test_search_golden_rule.py`; desde 30/11/2026 também `test_instituicoes.py` (13 testes "deve negar" e "deve funcionar" do escopo por instituição), `test_dados_paciente_envio.py`, `test_marcacoes_locais_compartilhamento.py`, `test_mpr_curadoria.py`, `test_desafio_resultados_avaliacao.py`; e `test_serie_obliqua.py` (série por angulação: só curador e administrador; estudante e professor recebem 403). Desde 01/12/2026, `test_pasta.py` e, desde 04/12/2026, `test_panoramica_estacao.py` (publicar no estudo: estudante recebe 403) (pasta pessoal: só o dono vê, baixa e apaga; portaria do estudo privado; limites de PNG, quantidade e espaço).

## 5.1 Proteção no navegador (ASVS 3.2.1, 3.4.4–3.4.6, 3.5.1, 3.5.2)

**Pedidos que alteram dados** (POST, PUT, PATCH, DELETE) vindos de um navegador só são aceitos se a origem for a tela do Radix (`ORIGENS_PERMITIDAS` em `app/core/cabecalhos.py`, a mesma lista do CORS). Outro site → **403**, mesmo que o usuário esteja logado e mesmo com formulário HTML simples. Isso protege contra CSRF (falsificação de pedido entre sites). Pedidos sem navegador (scripts, testes, o servidor do Next.js) não trazem origem e seguem a regra normal de login.

| Cabeçalho | API (`app/core/cabecalhos.py`) | Telas (`frontend/next.config.mjs`) | Para quê |
|---|---|---|---|
| `X-Content-Type-Options` | `nosniff` | `nosniff` | o navegador não "adivinha" o tipo: foto enviada nunca vira página ou script |
| `Referrer-Policy` | `no-referrer` | `same-origin` | endereços internos não vazam para outros sites |
| `X-Frame-Options` + `frame-ancestors` | `DENY` / `'none'` | `DENY` / `'none'` | nenhum site embute o Radix em moldura (*clickjacking*). O Radix continua mostrando o OHIF em moldura |
| `Content-Security-Policy` | `default-src 'none'` em JSON e imagens; `sandbox` em `/uploads` | **lista fechada** (ASVS 3.4.3): só a própria tela, a API e o OHIF (em moldura); `object-src 'none'`, `base-uri 'none'`, `form-action 'self'` | conteúdo da API nunca executa nada; nas telas, script, moldura ou conexão para outro site é recusado pelo navegador |

- Exceção: a documentação interativa da API (`/docs`) não recebe a CSP restrita, porque usa scripts. Deve ser desligada no servidor de produção.
- **Limite declarado da CSP das telas:** `'unsafe-inline'` em scripts e estilos continua permitido, porque o Next.js escreve pequenos scripts dentro da página e o tema é aplicado antes da primeira pintura. Tirá-lo exige "nonce" por resposta, exigência do Nível 3. `'unsafe-eval'` e `ws:` só existem em desenvolvimento (`npm run dev`).
- **Estação de trabalho (30/11/2026):** a CSP das telas ganhou `'wasm-unsafe-eval'`, que só permite **compilar WebAssembly** (os decodificadores de imagem DICOM do motor de imagens são WebAssembly). Ele **não** libera `eval()` de texto; `'unsafe-eval'` continua só em desenvolvimento. Conferido na montagem de produção num Chrome real: a Estação carrega o volume inteiro sem nenhuma recusa da política. As imagens da Estação são pedidas em `/dicom-web` da própria tela e repassadas pelo Next.js à **portaria das imagens** (`radix-orthanc-cors`), que faz a mesma conferência do OHIF (login + permissão do estudo, `auth_request` → `/visualizador/autorizar`) a cada pedido; o repasse nunca vai direto ao Orthanc (teste `tests/test_estacao_trabalho.py`).
- **Comprovação em navegador real (18/10):** 12 telas visitadas com o administrador, inclusive o visualizador com o OHIF em moldura, e **nenhuma** recusa da política. Já script, `<object>`, moldura, `<base>` e conexão para um site de fora, inseridos à força na página, foram **todos recusados** pelo navegador.
- **OHIF (porta 3001 / `viewer.`), desde 12/11/2026 (ASVS 3.4.6 e 3.5.5):** responde `Content-Security-Policy: frame-ancestors <telas do Radix>`, então só as telas do Radix mostram o visualizador em moldura. O endereço das telas vem da configuração `RADIX_ORIGEM_CONFIAVEL` (`http://localhost:3000` no computador; `https://app.radiximago.com.br` no servidor). O cabeçalho vai em cada bloco do Nginx da imagem, porque um `add_header` dentro de um bloco faz o bloco ignorar os do servidor. **Não** se envia `X-Frame-Options`: ele só sabe `DENY`/`SAMEORIGIN`, e telas e OHIF são origens diferentes, então ele quebraria o visualizador; o `frame-ancestors` o substitui nos navegadores atuais. As mensagens entre as telas e o OHIF (`postMessage`) só são aceitas dessa mesma origem, nos dois lados; antes, o OHIF confiava em quem o colocava em moldura (`document.referrer`). Montagem: `ohif/gerar-config.sh` (origem inválida impede o OHIF de ligar). Testes: `tests/test_ohif_origem_confiavel.py`, inclusive com um Nginx de verdade conferindo o cabeçalho.
- Pendente (implantação): cabeçalhos no proxy do Orthanc (porta 8042).
- Testes: `tests/test_protecao_navegador.py`.

## 6. Arquivos enviados (ASVS 5.1.1)
| Envio | Quem | Tipos aceitos | Extensão esperada | Tamanho máximo | Tamanho descompactado | Validação e destino |
|---|---|---|---|---|---|---|
| Imagem DICOM (tela) | administrador, suporte, curador, professor | DICOM (Part 10; sem cabeçalho "DICM" só se tiver SOPClassUID e SOPInstanceUID) | `.dcm` ou sem extensão (a extensão **não** decide; o conteúdo decide) | 50 MB (`MAX_UPLOAD_SIZE_MB`) | **arquivos compactados (.zip, .rar, .7z, .gz) são recusados** antes do Orthanc. A imagem DICOM comprimida (JPEG) só é descompactada na memória para o OCR; não há limite explícito de dimensões (risco baixo, limitado pelos 50 MB) | lido pelo `pydicom`; anonimizado; texto tarjado; original apagado |
| Imagem DICOM (aparelho, porta 4242) | só aparelho cadastrado e liberado (nome DICOM + IP) | DICOM | — | o que o Orthanc aceitar | o Orthanc não descompacta nada no protocolo DICOM | anonimizada automaticamente em até 60 s |
| Foto de radiografia pelo celular (Fase 1) | estudante, professor, curador, administrador — só dentro da **janela de 5 minutos** (comprovante assinado de uso único, `janela_foto.py`) e com a confirmação "sem dados do paciente" | JPG, PNG (WebP também é lido) | qualquer (o nome é ignorado) | 10 MB; 40 megapixels | não se aplica | tipo real pela assinatura; imagem **reconstruída** pelo Pillow (sai sem EXIF/GPS), tons de cinza, DICOM Secondary Capture OT; texto na imagem tarjado **antes** do Orthanc; o arquivo recebido não é guardado. `/envios` recusa foto (só DICOM) |
| Foto de perfil | o próprio usuário | JPG, PNG, WebP | qualquer (o nome enviado é ignorado; o servidor gera nome e extensão) | 5 MB | não se aplica | conteúdo real conferido pela assinatura do arquivo; servida com `nosniff` e CSP `sandbox` |
| Anexo da curadoria | quem pode editar a ficha (curador, administrador, professor no rascunho dele) | JPG, PNG, WebP | qualquer (nome guardado limpo só para exibição; no disco, nome sorteado) | 10 MB; até 10 por ficha; lado maior até 4000 px | não se aplica | aberto e **regravado** pelo Pillow (sai sem EXIF/GPS); pasta fora de `/uploads`; entregue só pela API com login, `nosniff` e `no-store`; quem não edita a ficha recebe 403; na imagem curada, só de ficha aprovada |
| Áudio da curadoria por voz | curadoria | áudio do navegador | — | 10 MB | não se aplica | só na memória; vira texto e é descartado |

**Nome do arquivo nas respostas (ASVS 5.4.1):** toda resposta de arquivo (miniatura, ZIP, foto de perfil) leva `Content-Disposition` com um nome **gerado pelo servidor** (`radix-imago-12.png`), nunca o nome enviado pelo usuário. Só letras sem acento, números, `.`, `-` e `_` entram no cabeçalho (`disposicao_de_arquivo` em `app/core/cabecalhos.py`). Comprovado por análise do código (toda `Response(content=...)` define o nome) e por teste (`test_5_4_1_...`).

Arquivo fora da regra → **422**, e nada é gravado. Arquivo malicioso disfarçado de imagem é recusado pela assinatura (`T-UPL-03`, auditoria de 15/10). Antivírus: **não há** por enquanto (ASVS 5.4.3, risco aceito em 19/10/2026 até a implantação, seção 9).

## 6.1 Anonimização das imagens DICOM (LGPD; auditoria TST-DICOM-01 a 03)

Toda imagem passa pela mesma função, `_registrar_referencia_se_nova` (`app/modules/images_router.py`), tanto no envio manual quanto na chegada pelo aparelho:

1. **Metadados** (`regras_de_anonimizacao` em `app/modules/orthanc_client.py`). A base é o perfil padrão DICOM PS3.15 aplicado pelo Orthanc. Por cima dele, as regras do Radix, decididas pelo responsável em 18/10/2026:

| Dado | Regra | Motivo |
|---|---|---|
| Nome, IDs, nascimento, endereço, telefone, médicos, instituição, aparelho, textos livres, tags privadas | removidos (perfil padrão) | identificam direta ou indiretamente |
| Sequência de equipamento (`ContributingEquipmentSequence`) | **removida explicitamente** | o perfil do Orthanc 1.12.2 **não** a remove; traz clínica e número de série |
| Datas do exame | só o **ano** (vira 01/01/AAAA) | data exata + idade + sexo pode reidentificar em grupo pequeno |
| Horas | removidas | idem |
| Idade | mantida em anos; **90 ou mais vira "090Y"** | valor didático; idades muito altas são raras (regra HIPAA Safe Harbor) |
| Sexo | mantido | valor didático; sozinho não identifica |
| UIDs (estudo, série, imagem, referência espacial) | **calculados** a partir do original com uma chave secreta do servidor (HMAC-SHA256, `ANONIMIZACAO_CHAVE_UID`), desde 18/11/2026; antes, sorteados | sem a chave, não há como ligar de volta ao original; o mesmo exame original gera sempre os mesmos UIDs, então os **cortes de uma tomografia ficam juntos** e um **arquivo repetido é reconhecido** (achados DICOM-ACH-01/02 do dossiê) |
| Paciente | nome fixo `ANONIMIZADO`; identificador fictício calculado a partir do **estudo** original | exames diferentes da mesma pessoa **não** ficam ligados entre si no Radix |
| Método usado | gravado em `DeidentificationMethod` | rastreabilidade |

2. **Texto gravado nos pixels** (`app/modules/texto_na_imagem.py`). O Tesseract (OCR que roda no próprio servidor) procura texto na imagem e o cobre com tarja preta. O resultado fica na imagem (`texto_na_imagem`: `sem_texto`, `tarjado` ou `nao_verificado`), e a tela de curadoria mostra um aviso ao lado de "Anonimização validada".
   - Filtros contra falso texto: confiança ≥ 60% (≥ 80% para palavras de 2 a 3 caracteres) e altura típica de texto impresso.
   - Imagens com vários quadros, em formato não suportado ou sem OCR disponível ficam como `nao_verificado` e não são alteradas.
   - **Limite:** o OCR reduz o risco, não o elimina. Texto pequeno, inclinado ou com pouco contraste pode escapar, e uma tarja pode cobrir uma área pequena de anatomia. Por isso a aprovação continua exigindo "Anonimização validada" marcada pelo curador, e a auditoria registra o resultado da verificação.

3. **O original identificável é apagado** logo após a anonimização.
   - **Arquivo repetido:** reenviar um arquivo que o Radix já tem gera a mesma imagem anonimizada; o Orthanc responde "já guardada" e o Radix devolve o registro existente, sem criar cópia e **sem tocar na imagem do acervo** (o original repetido é apagado do mesmo jeito). A tela avisa "esta imagem já está no Radix".
   - **Chave:** é uma técnica de **pseudonimização**. A chave fica só no `.env`; em produção o sistema não liga sem ela. Perder ou trocar a chave não estraga as imagens, mas o Radix deixa de reconhecer arquivos já recebidos — por isso ela entra no plano de cópias de segurança.

4. **Chegada pelo aparelho (porta 4242):** a anonimização é **automática**, a cada `ANONIMIZACAO_AUTOMATICA_SEGUNDOS` (padrão 60). Antes dependia de alguém clicar em "Sincronizar". Cada imagem tratada fica na auditoria (`anonimizacao_automatica`).

Testes: `tests/test_anonimizacao_regras.py`. Teste de ponta a ponta com Orthanc real em `claude/auditoria/resultados_testes_dicom.md`.

## 7. Correção de componentes vulneráveis (ASVS 15.1.1)

**Verificação:** `pip-audit -r backend/requirements.txt`, `pip-audit -r whisper/requirements.txt` e `npm audit --omit=dev` (pasta `frontend`) — **mensalmente** e **antes de cada entrega**.

**Imagens do Docker (RDX-016):** toda segunda-feira, `.github/workflows/imagens-docker.yml` verifica cada imagem dos três arquivos `docker-compose` da instalação (o comum, o `prod` e o `tunel`) com o Grype: as prontas (banco, Orthanc, OHIF, nginx, cloudflared, caddy, mailpit) e as montadas aqui (servidor, telas e voz). A página da execução mostra só números, porque o repositório é público; o nome de cada falha fica em Security, Code scanning. Ela não impede integrações: conta. Falha crítica ou alta com correção segue os prazos abaixo.

| Gravidade da falha (pela base de vulnerabilidades) | Prazo máximo para corrigir |
|---|---|
| Crítica | 7 dias |
| Alta | 30 dias |
| Média | 90 dias |
| Baixa | na próxima manutenção programada |

- Sem correção disponível: documentar o risco, avaliar se a função afetada é usada e aplicar mitigação.
- Componente sem manutenção (ex.: biblioteca abandonada): planejar a troca.
- Falhas em ferramentas usadas só na montagem do sistema (não expostas a usuários) seguem os mesmos prazos, mas podem ser agrupadas na manutenção seguinte.
- Situação em 15/10/2026: 0 falhas conhecidas nas bibliotecas de produção (backend, voz e frontend); 7 avisos em ferramentas de montagem (Tailwind 3).
- **19/10/2026:** os 7 avisos foram resolvidos com a atualização para o **Tailwind 4.3.3**, que não usa mais as ferramentas afetadas (`braces`, `micromatch`, `chokidar`, `postcss-selector-parser`). Resultado: `npm audit` sem nenhuma falha (incluindo ferramentas de montagem), `pip-audit` sem falhas no backend e na voz.
  - A aparência das telas foi conferida antes e depois: 44 capturas de tela, 21 telas nos temas escuro e claro. Diferenças só nos dados (novos registros e acessos) e de poucos pixels.
  - Efeito colateral: o Tailwind 4 exige navegadores de 2023 em diante (Chrome 111, Edge 111, Firefox 128, Safari 16.4).

**Revisão dos PRs do Dependabot (04/12/2026).** Um PR "verde" não basta: os testes do GitHub usam Python e Node fixos e não montam as imagens do Docker. Classificação:
- **aplicadas** (correção ou versão menor, testadas): pydantic-settings 2.16.3, python-multipart 0.0.34, pylibjpeg-libjpeg 2.5.0, next-intl 4.16.3, postcss 8.5.34, glob 14.0.7 e cross-spawn 7.1.2 (ferramentas de auditoria), actions/setup-python v7, zaproxy/action-baseline 0.15.0, cloudflared 2026.11.2, mailpit v1.33;
- **não aceitas agora** (o `dependabot.yml` registra o motivo e não as reabre): Python 3.15 e Node 26 nas imagens (os testes usam 3.11 e a LTS), TypeScript 7 e Next 16 (migrações planejadas), bcrypt 5 (quebra o passlib das senhas antigas) e PostgreSQL 19 (versão principal muda o formato dos dados; só com cópia e migração);
- **SQLAlchemy 2.0 → 2.1.8 (aplicada depois, no mesmo dia):** na 2.1, o endereço `postgresql://` passou a usar o driver psycopg 3 por padrão; o Rádix usa o psycopg2. A configuração agora escreve o driver no endereço (`postgresql+psycopg2://`), e o `.env` de quem já tem o sistema continua valendo (`tests/test_config_banco.py`);
- **segunda leva (mesmo dia):** aplicadas opentelemetry-api 1.45.3, SQLAlchemy 2.1.9, psycopg2-binary 2.9.13, lucide-react 1.85.0, mailpit v1.34 e minimatch (ferramenta); **não aceitas**: numpy 2.5 (não existe para o Python 3.11 do servidor), bcrypt 4.1 ou mais nova (o passlib lê um campo que saiu e escreve erro nos registros a cada início — sobe junto com a saída do passlib, trabalho futuro) e vtk.js de versão principal (acompanha o cornerstone);
- **cornerstone 5.24 → 5.25 (motor da Estação, mesmo dia):** os quatro pacotes juntos, versões exatas (o Dependabot os propunha separados); o vtk.js continua 36.4.1, a versão que o próprio cornerstone 5.25 pede. Conferido no Chrome: linhas dos planos, cliques, 3D (predefinições, limiar, recorte), aquisição em rotação e traçado da arcada;
- **terceira leva (mesmo dia):** **passlib 1.7.4 → 1.9.5**. O projeto original estava parado desde 2020; a continuação (publicada antes como `libpass`, já distribuída por Debian, Ubuntu, Gentoo e Alpine) voltou ao nome `passlib`. Conferido: senha antiga (bcrypt) certa, errada e marcada para virar Argon2id; senha nova em Argon2id. Com ela, o **bcrypt 4.3** funciona sem o erro nos registros e entrou também. O **bcrypt 5** continua fora: senha com mais de 72 bytes contra uma senha antiga daria erro em vez de "senha errada". Aplicadas também pyotp 2.12.2, email-validator 2.4.0, uvicorn 0.55.0, httpx 0.29.0 e @types/node e @types/react (tipos);
- **three 0.187** (animação 3D da tela de login): conferida no Chrome;
- **FastAPI 0.143 → 0.165** (com o opentelemetry-api fixo em 1.45.x): suíte completa passou; **vtk.js** passa a ser ignorado pelo Dependabot (é a versão exata que o cornerstone pede);
- **dependem de teste no Docker** (ficam abertas): faster-whisper/tokenizers/huggingface-hub (voz), Orthanc (digest novo) e OHIF 3.13.
- **29/12/2026 (RDX-238):** `semver` 7.8.5 → 7.8.6 (média; só o `sharp`, que ajusta imagens no servidor das telas, a usa). **Pillow 13.0.0, CVE-2026-137940 (média), sem versão corrigida:** a falha está no ImageMath, que o Rádix não usa; `tests/test_dependencias_com_aviso.py` reprova quem passar a usar. A exceção em `auditoria/config/excecoes_seguranca.json` vence em **21/01/2027**: sem correção até lá, a verificação "seguranca" volta a reprovar, e a exceção precisa ser revista. Prazo: conferir a cada mês se saiu a correção e atualizar em até 90 dias depois dela.
- **30/12/2026 (RDX-017):** aplicadas FastAPI 0.168.4 (servidor e voz), uvicorn 0.58.0 (servidor e voz), python-multipart 0.0.37 (servidor e voz), opentelemetry-api 1.46.2, next-intl 4.17.4, lucide-react 1.94.0, postcss 8.5.35, @types/node 26.6.12, Orthanc (digest novo) e **av 12.3 → 18.1.1** (lê o áudio na voz). **Não aceita: av 19**, que só existe para o Python 3.12 ou mais novo, e a voz usa o 3.11. O PR dela estava verde porque nada montava a voz; agora `.github/workflows/voz.yml` monta a imagem e transcreve uma fala feita por computador a cada mudança em `whisper/`. O Orthanc novo foi ligado de verdade por `homologacao.yml`: recebeu 80 cortes pelo caminho do sistema e mostrou um corte no visualizador. Não foram comparados, campo a campo, os arquivos anonimizados pelo velho e pelo novo, nem ensaiada a volta ao velho com os dados já usados pelo novo: copiar os dados do Orthanc antes de publicar. **Adiada: cloudflared 2026.12.2**, pela regra de esperar 2 semanas da publicação (ver o comentário no `docker-compose.tunel.yml`).
- **30/12/2026 (RDX-251):** as imagens das telas passam do Node 20 para o **Node 22**, o mesmo dos testes do GitHub (`tests/test_node_das_telas.py` confere). O Node 20 deixou de receber correções em abril de 2026. O Node 22 recebe até abril de 2027: antes disso, mudar os testes e as imagens juntos para o 24.
- **02/01/2027 (RDX-371):** **Pillow 13.0.0 → 13.1.0**, publicada no mesmo dia. Corrige a CVE-2026-137940 e dezenas de outras falhas da 13.0.0, uma crítica e algumas altas, em partes que abrem ou reduzem imagem, e o Rádix abre imagem enviada por usuário. Por isso não se esperaram as 2 semanas usadas em outras peças. A exceção em `auditoria/config/excecoes_seguranca.json` foi apagada, e `tests/test_dependencias_com_aviso.py` passa a reprovar a volta a uma versão anterior. Conferido com imagens artificiais, nas duas versões: anexo, foto para DICOM, giro e recorte da máscara de pintura, marcação, prancha, canal e busca de texto para a tarja saem iguais; a miniatura de imagem grande muda 1 nível em 255 (até 9 com transparência), sem efeito visível. A 13.1.0 é mais rígida com EXIF danificado, a etiqueta que o celular grava na foto: o Rádix lê só a orientação e, se ela não puder ser lida, segue sem girar (`tests/test_exif_danificado.py`). Em alguns danos do EXIF de JPEG, a própria biblioteca passa a recusar o arquivo, e a pessoa recebe "imagem inválida".
- **02/01/2027 (RDX-376):** o anexo da curadoria ainda podia levar o comentário de um JPEG e o perfil de cor de um PNG de origem. Agora só os pontos e a transparência são regravados; `tests/test_imagem_regravada.py` confere comentário, EXIF, XMP, perfil de cor e textos em JPEG, PNG e WebP. Vale para anexo novo: o que já está guardado não foi alterado. Foto para DICOM não tinha o problema, e as miniaturas partem de PNG feito pelo próprio servidor.



## 8. Registros de auditoria (resumo)
Tabela `audit_logs`: usuário, ação, entidade, resultado, detalhes e horário (com fuso). Registra: login (sucesso/falha), troca e redefinição de senha (com nº de outras sessões encerradas), ações de curadoria, compartilhamentos, transcrições de voz (só duração) e **acessos negados às imagens**. Nunca registra senhas, áudio ou texto ditado.

## 9. Decisões e riscos aceitos
| Data | Decisão | Risco aceito | Condição para encerrar |
|---|---|---|---|
| 15/10/2026 | HTTPS/TLS será implementado na fase final (servidor externo) | tráfego sem criptografia enquanto o uso for local e sem dados de pacientes | configurar TLS e retestar ASVS 3.3.1, 3.4.1 e V12 na implantação |
| 19/10/2026 | **Antivírus (ASVS 5.4.3) só no servidor da implantação**: o ClamAV (antivírus livre) consome 1 a 1,5 GB de memória, que o computador de desenvolvimento não tem sobrando | por enquanto, arquivos enviados não passam por antivírus. Risco reduzido: o DICOM é lido e **regravado** pela anonimização (o arquivo original é apagado), compactados são recusados, e a foto de perfil é conferida pela assinatura e servida sem execução (`sandbox`) | instalar o ClamAV como serviço próprio no servidor, examinar todo envio antes do Orthanc e retestar 5.4.3 |
| 18/10/2026 | Senha do banco de dados local ficou no histórico do Git (`alembic.ini`, corrigido no código em 18/10). Troca da senha adiada para a implantação | repositório **privado**, sem outros colaboradores; banco só no computador do responsável | **criar o banco do servidor externo com senha nova e forte** (nunca a antiga); trocar antes se alguém novo receber acesso ao repositório ou se ele ficar público |
| 05/12/2026 | **Portaria das imagens com memória de 30 s** (desempenho): o proxy do Orthanc guarda a resposta "pode" (204) do backend por 30 segundos, separada por pessoa (cookie de login), método e estudo. "Não pode" (403) e "sem login" (401) nunca são guardados; endereços com `..` ou `%2e` não aproveitam a memória (teste: `auditoria/ferramentas/nginx/testar_portaria.sh`) | se o acesso de alguém a um estudo for retirado (ou a sessão encerrada pelo administrador), essa pessoa ainda pode carregar imagens **desse estudo** por até 30 s; o encerramento de sessão continua valendo para todo o resto do sistema na hora | reduzir para 0 (desligar `proxy_cache` em `orthanc/cors-proxy.conf.template`) se a política exigir revogação instantânea |

### 9.1 Onde ficam os segredos (ASVS 13.3.1)
- Senhas e chaves (banco, JWT, Orthanc, e-mail, serviço de voz) ficam **só** no arquivo `.env`, que o `.gitignore` impede de ir para o Git. O modelo sem valores é o `.env.example`.
- `alembic/env.py` lê `DATABASE_URL` do `.env`; o `alembic.ini` não tem endereço nem senha.
- Antes de cada entrega: `git grep -n -i "password\|senha\|secret"` para conferir que nenhum segredo entrou no código.

## 10. Histórico do documento
| Versão | Data | Alteração |
|---|---|---|
| 1.0 | 15/10/2026 | Criação, a partir da auditoria OWASP ASVS 5.0 (pasta `claude/auditoria/` do projeto) |
| 1.1 | 18/10/2026 | Política de senha (seção 3.3) e código de redefinição guardado só como resumo |
| 1.2 | 18/10/2026 | Segredos fora do `alembic.ini` (seção 9.1) e risco aceito da senha no histórico do Git |
| 1.3 | 18/10/2026 | Proteção no navegador: conferência de origem e cabeçalhos (seção 5.1) |
| 1.4 | 18/10/2026 | Tamanhos máximos (2.1), códigos fora dos endereços (2.2) e exposição de dados (2.3) |
| 1.5 | 18/10/2026 | Anonimização DICOM revisada: datas só com ano, idade 90+, sequência de equipamento, texto nos pixels, anonimização automática na chegada (seção 6.1) |
| 1.6 | 18/10/2026 | Índice dos documentos complementares; seção 6 completa (5.1.1) |
| 1.7 | 18/10/2026 | Meus acessos, encerramento pelo administrador, reautenticação e crachá com emissor/público/tipo (seção 4) |
| 1.24 | 30/11/2026 | Revisão ASVS das rotas criadas depois de 13/11: autorização por instituição (5.1 e 5.2, coluna do administrador da instituição), rotas públicas novas, dados do paciente, marcações locais, MPR e resultados do desafio; 2 etapas obrigatória para o administrador da instituição (3.4) |
| 1.25 | 30/11/2026 | Estação de trabalho da tomografia: `'wasm-unsafe-eval'` na CSP das telas e repasse `/dicom-web` só pela portaria das imagens (5.1) |
| 1.26 | 30/11/2026 | Série por angulação da Estação de trabalho (etapa 1b): mesma regra de criação das reconstruções (curador e administrador) |
| 1.27 | 01/12/2026 | Pasta pessoal da Estação (5.2 e 2.1): só quem gerou vê; estudo privado liberado na portaria só para o dono; limites de envio |
| 1.28 | 04/12/2026 | Panorâmica na Estação: na pasta pessoal (qualquer perfil que abre a tomografia) ou publicada no estudo pela série (só curador e administrador, a mesma regra da Curadoria); `test_panoramica_estacao.py` |
| 1.29 | 04/12/2026 | Revisão dos PRs do Dependabot: aplicadas as seguras; recusadas as de versão principal arriscada (seção 7) |
| 1.30 | 05/12/2026 | Desempenho: memória de 30 s da portaria das imagens e compressão das listas DICOMweb no proxy do Orthanc (risco aceito na seção 9) |
| 1.31 | 30/12/2026 | Limite de formulários públicos por endereço de e-mail (seção 3.1; RDX-253) |
| 1.23 | 18/11/2026 | Anonimização (6.1): UIDs calculados com chave secreta (`ANONIMIZACAO_CHAVE_UID`) no lugar do sorteio — cortes de tomografia no mesmo exame, arquivo repetido reconhecido sem tocar na imagem do acervo; paciente fictício por estudo |
| 1.22 | 12/11/2026 | "Redefinir 2 etapas" exige dois meios de conferência de identidade (lista fechada) e registra quais na auditoria (3.4.1, ASVS 6.4.4) |
| 1.21 | 12/11/2026 | Procedimento de conferência de identidade quando o segundo fator é perdido (3.4.1, ASVS 6.4.4) e lacuna do registro na auditoria |
| 1.20 | 12/11/2026 | OHIF: `frame-ancestors` só para as telas do Radix e origem das mensagens vinda da configuração (`RADIX_ORIGEM_CONFIAVEL`), ASVS 3.4.6 e 3.5.5 (seção 5.1) |
| 1.19 | 12/11/2026 | Login em duas etapas (3.4): códigos de recuperação com ~119 bits em Argon2id (ASVS 6.5.2), antigos invalidados e trocados no próximo login; código do aplicativo só no intervalo do momento, `MFA_TOTP_JANELA` (ASVS 6.5.5) |
| 1.18 | 10/11/2026 | Foto de radiografia pelo celular (seção 6): janela de 5 minutos com comprovante de uso único (tipo próprio de token, não abre sessão), confirmação obrigatória, tarja antes do Orthanc; `/envios` só DICOM |
| 1.17 | 08/11/2026 | Anexos da curadoria (seção 6): regravados sem metadados, fora da pasta pública, só com login |
| 1.16 | 08/11/2026 | Prancha a outras pessoas só por link com login (`/prancha/enviar`, `/prancha/recebidas`); quem não é o destinatário recebe 404 |
| 1.15 | 08/11/2026 | Aparelhos da rede: só aparelhos cadastrados e liberados pelo administrador enviam imagens pela porta 4242 (`DicomAlwaysAllowStore=false`, `DicomCheckModalityHost=true`); lista mantida pelo Radix (`aparelhos_router.py`) |
| 1.14 | 08/11/2026 | Professor preenche fichas como sugestão (só das imagens dele); o curador não vê o rascunho antes do envio; só o curador aprova (conferir_acesso_ficha) |
| 1.13 | 08/11/2026 | Grupos de envio (cada professor/curador cuida dos seus; membros não se veem) e envio de imagens a pessoas; portaria passa a liberar a imagem para quem a recebeu |
| 1.12 | 08/11/2026 | Envio de imagens por todos os perfis (seção 5.1): imagens "só para mim" e em análise ficam fora da fila, da pesquisa e da portaria do curador; só quem enviou e quem foi escolhido as veem |
| 1.11 | 02/11/2026 | Suporte só lê a curadoria (5.1) |
| 1.10 | 19/10/2026 | Tailwind 4: fim dos 7 avisos das ferramentas de montagem (seção 7) |
| 1.9 | 19/10/2026 | Grupo 6: Argon2id e senhas de até 128 caracteres, lista de senhas vazadas (3.3), login em duas etapas (3.4), antivírus como risco aceito até a implantação (9) |
| 1.8 | 18/10/2026 | Grupo 4: CSP completa nas telas (5.1), nome de arquivo definido pelo servidor (6), chave do serviço de voz (9.1); limites em `REGRAS_DE_NEGOCIO.md` |

## Troca da senha do banco de dados (05/12/2026)

**Situação verificada:** nenhuma senha real do banco aparece no histórico do
GitHub. O `.env` nunca foi enviado (`.gitignore`) e os exemplos usam só
textos de modelo (`REPITA_A_SENHA`, `ci_descartavel`). O banco também não
fica exposto: o PostgreSQL não abre porta no computador, e o túnel da
Cloudflare só publica o site, a API e o visualizador. A troca é uma
**precaução**, porque o repositório é público.

**Como trocar:** rode `.\scripts\trocar-senha-banco.ps1` (PowerShell, na
pasta do projeto, com o Radix ligado). O script:

1. guarda uma cópia do `.env`;
2. sorteia uma senha forte (64 caracteres hexadecimais), que não aparece na
   tela;
3. troca a senha dentro do banco. Se der erro, para sem mexer no `.env`;
4. grava a senha nova em `POSTGRES_PASSWORD` e `DATABASE_URL`;
5. religa a API e a cópia de segurança;
6. confere se a API voltou a falar com o banco (`/health/database`).

Os dados do banco não são apagados. Para desfazer, rode
`.\scripts\trocar-senha-banco.ps1 -Voltar`, que restaura a última cópia.

**No servidor externo**, todas as senhas e chaves devem ser trocadas de novo
(item 1 da lista de pré-produção).
