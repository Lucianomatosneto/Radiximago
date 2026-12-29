# Radix Imago — Criptografia e gestão de chaves

| Campo | Valor |
|---|---|
| Versão do documento | 1.3 — 30/11/2026 |
| Base | OWASP ASVS 5.0: 11.1.1 (política de chaves), 11.1.2 (inventário), 11.2.2 (agilidade) |
| Conferido com | `backend/app/core/security.py`, `config.py`, `modules/auth.py`, `modules/mfa.py`, `modules/sessoes.py`, `core/email.py`, `docker-compose.yml`, `modules/dados_paciente.py`, `modules/uids_anonimizados.py`, `modules/desafio.py` (30/11/2026) |

Glossário rápido:
- **Resumo (hash):** "impressão digital" de um dado. Não dá para voltar ao original.
- **Assinatura (HMAC):** prova de que um dado foi criado por quem tem a chave e não foi alterado.
- **Criptografia em trânsito (TLS/HTTPS):** "cadeado" da conexão.

## 1. Inventário (ASVS 11.1.2)

| Uso | Algoritmo | Força | Biblioteca | Onde |
|---|---|---|---|---|
| Guardar senhas | **Argon2id** (resumo lento e "caro em memória", com "sal"): 19456 KiB de memória, 2 passadas, 1 linha de execução, o mínimo recomendado pela OWASP. Lê a senha **inteira** (o bcrypt só lia 72 bytes). Desde 19/10/2026 | adequada (OWASP, recomendação principal) | `passlib` + `argon2-cffi` | `security.py` (`pwd_context`) |
| Senhas antigas (antes de 19/10/2026) | **bcrypt**, custo 12: só **conferidas**; no login certo são regravadas em Argon2id | adequada | `passlib` + `bcrypt` | `security.py`, `auth.py` |
| Segredo do login em duas etapas (TOTP) | guardado **cifrado** com Fernet (AES-128-CBC + HMAC-SHA256); chave de 256 bits **derivada** da `JWT_SECRET_KEY` por HKDF-SHA256 (contexto `radix-imago/totp/v1`) | adequada | `cryptography` | `mfa.py` (`_cofre`) |
| Dados do paciente e termo de autorização no envio do estudante (29/11/2026) | **cifrados** com Fernet (AES-128-CBC + HMAC-SHA256); chave de 256 bits derivada por HKDF-SHA256 (contexto `radix-imago/dados-paciente/v1`) da **chave própria** `DADOS_PACIENTE_CHAVE`; em produção, sem a chave, a função fica desligada (503). Resumo SHA-256 do termo na auditoria | adequada | `cryptography` | `dados_paciente.py` (`cofre`) |
| Códigos do aplicativo (TOTP, RFC 6238) | HMAC-SHA1 sobre o relógio, 6 números a cada 30 s, segredo de 160 bits, cada código aceito **uma vez** e só no intervalo do momento (`MFA_TOTP_JANELA=0`; 1 aceita também o anterior) | padrão da RFC (o SHA-1 aqui é usado só como HMAC, uso aceito) | `pyotp` | `mfa.py` |
| Códigos de recuperação | 8 códigos aleatórios de 24 caracteres, ~119 bits (`secrets`); no banco só o **resumo Argon2id com sal** (mesmos parâmetros das senhas) | adequada (ASVS 6.5.2); antes de 12/11/2026 eram ~40 bits em SHA-256, invalidados pela migração `f1a3c5e7b9d2` | `secrets`, `passlib`/`argon2-cffi` | `mfa.py` |
| Assinar a sessão (JWT) | **HMAC-SHA256 (HS256)**, algoritmo fixo; `alg: none` e outros recusados | 256 bits (chave ≥ 32 bytes, obrigatória em produção) | `PyJWT` | `security.py`, `config.py` |
| Identificador da sessão (`jti`) | aleatório, `secrets.token_urlsafe(32)` | 256 bits | Python `secrets` | `sessoes.py` |
| Códigos dos links (redefinição, confirmação de e-mail) | aleatório, `secrets.token_urlsafe(32)`; no banco só o **resumo SHA-256** | 256 bits | `secrets`, `hashlib` | `auth.py` |
| Envio de e-mail | TLS via STARTTLS (`SMTP_USE_TLS=true`) ou direto na porta 465. `SMTP_USE_TLS=false` só vale para a caixa de teste no próprio computador; para fora, o envio é recusado (RDX-239) | depende do provedor | `smtplib` | `email.py` |
| Navegador ↔ Radix | **HTTPS: ainda não** (risco aceito até a implantação, `SEGURANCA.md` seção 9) | — | nginx (na implantação) | — |
| Serviços internos (API ↔ Orthanc, banco, voz) | sem TLS; rede interna do Docker (ASVS 12.3.x, grupo de implantação) | — | — | `docker-compose.yml` |
| UIDs DICOM novos na anonimização (desde 18/11/2026) | **HMAC-SHA256** do UID original com a chave própria `ANONIMIZACAO_CHAVE_UID` (tipo do UID na conta), virando `2.25.<128 bits>`: os cortes de uma tomografia ficam no mesmo exame e o arquivo repetido é reconhecido, sem guardar o UID original | 128 bits no UID; chave com no mínimo 32 caracteres | Python `hmac`, `hashlib` | `uids_anonimizados.py` |
| Código de participante do modo desafio (`P-xxxxxxxx`, 30/11/2026) | **HMAC-SHA256** do número da conta com chave **derivada** da `JWT_SECRET_KEY` por HKDF-SHA256 (contexto `radix-imago/desafio-pseudonimo/v1`); só os 8 primeiros caracteres (32 bits) aparecem. Serve para separar participantes nos resultados sem nome, e-mail ou número de cadastro | adequada para pseudônimo (não é senha nem segredo) | `cryptography`, Python `hmac` | `desafio.py` (`codigo_participante`) |

Proibidos no código (conferido por `test_11_4_3_e_11_5_1`):
- MD5 ou SHA-1 para segurança;
- o módulo `random` para segredos;
- algoritmos escritos à mão.

## 2. Segredos e chaves (política — ASVS 11.1.1)

| Segredo | Para que serve | Onde fica | Se vazar |
|---|---|---|---|
| `JWT_SECRET_KEY` | assina as sessões | `.env` (fora do Git) | alguém poderia forjar sessões → **trocar já** |
| `POSTGRES_PASSWORD` | acesso ao banco | `.env` | leitura e alteração de todos os dados |
| `ORTHANC_PASSWORD` | API e portaria acessam o Orthanc | `.env` | acesso às imagens sem passar pelo Radix |
| `SMTP_PASSWORD` | envio de e-mail | `.env` | envio de e-mails em nome do Radix |
| `WHISPER_CHAVE` | a API se identifica para o serviço de voz | `.env` | uso do serviço de voz por outro programa da rede interna |
| `ANONIMIZACAO_CHAVE_UID` | calcula os UIDs DICOM novos na anonimização (18/11/2026) | `.env` | quem tiver a chave **e** um UID original poderia conferir se aquele exame está no acervo |
| `DADOS_PACIENTE_CHAVE` | cifra os dados do paciente e o termo no envio do estudante (29/11/2026) | `.env`; em produção, sem ela, a função fica desligada | com uma cópia do banco, leitura das identificações ainda não apagadas (no máximo 30 dias) e dos termos |

**Regras:**
1. **Geração:** sempre com gerador criptográfico, por exemplo:
   ```
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
   48 bytes, acima do mínimo de 32. Nunca usar palavras, datas ou senhas reaproveitadas.
2. **Guarda:** só no `.env` do servidor, que o `.gitignore` impede de ir para o Git. Permissão de leitura só para o administrador do servidor (`chmod 600 .env`). O `.env.example` traz os nomes, nunca os valores.
3. **Distribuição:** pessoalmente ou por canal cifrado; nunca por e-mail, chat ou documento compartilhado.
4. **Troca (rotação):**
   - na implantação, **todas as senhas e chaves são novas**; nenhuma do ambiente local é reaproveitada. Isso encerra o risco aceito da senha que ficou no histórico do Git;
   - a cada 12 meses;
   - imediatamente se houver suspeita de vazamento, saída de alguém com acesso ao servidor ou exposição acidental (Git, captura de tela).
5. **Efeito da troca:**
   - a troca da `JWT_SECRET_KEY` **encerra todas as sessões**, e todos entram de novo. Ela também **invalida os cadastros do login em duas etapas** (a chave que protege os segredos é derivada dela): quem tinha o aplicativo cadastra de novo no próximo login. Na implantação isso não pesa, porque o banco começa vazio;
   - a troca da `JWT_SECRET_KEY` também **muda os códigos de participante** do modo desafio (P-xxxxxxxx); exportar os resultados antes, se a análise ainda estiver em andamento;
   - a troca da `ANONIMIZACAO_CHAVE_UID` faz os arquivos enviados de novo **não** serem reconhecidos como repetidos (o que já está no acervo não muda);
   - a troca da `DADOS_PACIENTE_CHAVE` torna **ilegíveis** as identificações e os termos guardados até ali. Trocar só quando a fila de análise estiver vazia, ou aceitar a perda (os dados são temporários);
   - a da senha do banco ou do Orthanc exige atualizar o `.env` e reiniciar os serviços (`docker compose up -d`).
6. **Cópia de segurança dos segredos:** o `.env` **não** entra no backup automático, de propósito. O responsável guarda uma cópia num gerenciador de senhas pessoal.
7. **Destruição:** valores antigos são apagados após a troca. Não ficam em arquivos, históricos de terminal ou anotações.
8. **Futuro (ASVS 13.3.1):** na implantação, avaliar um cofre de segredos (Docker secrets ou equivalente) no lugar do `.env`.

## 3. Agilidade criptográfica (ASVS 11.2.2)

| O que trocar | Como, sem reescrever o sistema |
|---|---|
| Algoritmo ou custo das **senhas** | editar a lista em `security.py` (`pwd_context`). Foi assim que o Radix passou de bcrypt para Argon2id em 19/10/2026, sem ninguém precisar trocar de senha. Senhas antigas continuam entrando e são **regravadas no padrão novo no próximo login** (`senha_precisa_atualizar`), comprovado por `test_11_2_2_senha_em_padrao_antigo_e_regravada_no_login` |
| Algoritmo da **sessão** | `JWT_ALGORITHM` no `.env`. A troca encerra as sessões atuais |
| Resumo dos **códigos de link** | função única `_resumo_token` em `auth.py`. Códigos pendentes deixam de valer, como na migração de 18/10 |
| Tamanho dos **segredos** | `secrets.token_urlsafe(N)` em um ponto por uso; `JWT_CHAVE_MIN_BYTES` em `config.py` |

## 4. Histórico

| Versão | Data | Alteração |
|---|---|---|
| 1.0 | 18/10/2026 | Criação (auditoria OWASP ASVS 5.0, Nível 2). Também passou a vigorar: chave do JWT com 32 bytes ou mais obrigatória em produção, e regravação automática de senhas em padrão antigo |
| 1.1 | 19/10/2026 | Senhas em Argon2id (bcrypt só para conferir as antigas); segredos do login em duas etapas cifrados; `WHISPER_CHAVE` na política de segredos |
| 1.2 | 12/11/2026 | Códigos de recuperação em Argon2id com ~119 bits (ASVS 6.5.2); código do aplicativo só no intervalo do momento (ASVS 6.5.5) |
| 1.3 | 30/11/2026 | Revisão ASVS das rotas novas: inventário corrigido (UIDs da anonimização deixaram de ser do Orthanc em 18/11) e ampliado (código de participante do desafio, agora com chave derivada por HKDF); `ANONIMIZACAO_CHAVE_UID` e `DADOS_PACIENTE_CHAVE` na política de segredos, com o efeito de cada troca |
