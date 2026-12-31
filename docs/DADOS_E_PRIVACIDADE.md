# Radix Imago — Dados, classificação e privacidade

| Campo | Valor |
|---|---|
| Versão do documento | 2.6 — 22/12/2026 |
| Responsável | Luciano de Matos Neto (PPGINFOS/UFSC) |
| Base | OWASP ASVS 5.0: 14.1.1, 14.1.2, 8.1.2, 8.2.3 e 14.2.4; LGPD (Lei 13.709/2018), art. 5º, 6º, 11, 12, 13 e 46 |
| Conferido com | código do commit em que este arquivo entrou: modelos em `backend/app/modules/*.py`, rotas e `docker-compose.yml` |

O Radix Imago é uma plataforma **acadêmica** de ensino e pesquisa com radiografias odontológicas **anonimizadas**. Não é sistema assistencial, não emite laudo e não substitui prontuário.

## 1. Níveis de proteção

| Nível | O que é | Exemplos no Radix |
|---|---|---|
| **N4 — Dado pessoal sensível de saúde identificável** (LGPD art. 5º II e art. 11) | imagem ou dado que permite saber **de quem** é o exame | arquivo DICOM **original**, antes da anonimização (nome, ID, nascimento, texto gravado na imagem); **dados do paciente e termo de autorização** informados pelo estudante no envio para análise (29/11/2026) |
| **N3 — Segredo** | permite se passar por alguém ou entrar no sistema | resumo da senha, código de redefinição/confirmação, sessão (JWT e `jti`), chaves e senhas do `.env` |
| **N2 — Dado pessoal** (LGPD art. 5º I) | identifica um usuário do sistema | nome, e-mail, instituição, foto de perfil, registros de auditoria com e-mail digitado |
| **N1 — Dado acadêmico interno** | conteúdo de trabalho, não identifica paciente | fichas de curadoria, observações internas, pareceres, anotações, recados de compartilhamento |
| **N0 — Dado acadêmico liberado** | pode ser visto por todos os usuários logados | imagem **anonimizada** com ficha **aprovada** (descrição didática, achados) |

> Imagem anonimizada (ano do exame, idade e sexo) é tratada no Radix como **dado anonimizado**. A LGPD (art. 12) só a considera fora do seu alcance se a reidentificação não for possível "com esforço razoável". Por isso a análise formal de risco de reidentificação continua **pendente**, com o orientador e o CEP, antes de imagens de pacientes reais (ver `claude/auditoria/resultados_testes_dicom.md`).

## 2. Inventário: onde cada dado fica

| Dado | Onde fica | Nível | Retenção |
|---|---|---|---|
| DICOM original identificável | Orthanc, **por segundos ou minutos**: apagado logo após a anonimização; imagens do aparelho são anonimizadas em até `ANONIMIZACAO_AUTOMATICA_SEGUNDOS` (60 s) | N4 | não é retido |
| DICOM anonimizado | Orthanc (volume `orthanc_data`); referência em `orthanc_references` | N0/N1 | enquanto houver uso acadêmico; desativação lógica (`ativo=false`) |
| Ajustes de enquadramento e posição (moldura branca recortada; giro de 90°/180°/270° pelo curador) | no próprio arquivo DICOM anonimizado (`ImageType` = DERIVED, `DerivationDescription`); resultado em `orthanc_references.enquadramento` e `giro_graus`; quem girou, na auditoria | N0/N1 | junto com a imagem |
| Reconstrução panorâmica e cortes transversais da tomografia (23/11/2026) | séries **novas** no Orthanc, no mesmo estudo da tomografia já anonimizada (copiam só os dados do estudo já anonimizados; `ImageType` = DERIVED; `DerivationDescription` e `ReferencedSeriesSequence` apontam a série de origem); registro em `reconstrucoes_tomografia` (quem gerou, quando, pontos da curva e medidas, instâncias gravadas); a tomografia original não é alterada | N0/N1 | junto com a tomografia (o registro é apagado com ela) |
| Canal mandibular na reconstrução (23/11/2026) | trajeto marcado pelo curador (pontos na panorâmica reconstruída) na coluna `canal` de `reconstrucoes_tomografia`, com quem marcou e quando; séries **novas** desenhadas em cor no mesmo estudo (mesmas regras das séries reconstruídas). Não é dado de paciente | N0/N1 | junto com a tomografia (o registro é apagado com ela) |
| Pintura nos cortes da tomografia (24/11/2026): plano e corte de cada máscara pintada | `segmentacoes_curadoria.plano`/`corte` — sem dado pessoal | N0/N1 | como a pintura (apagada com a ficha) |
| Pasta pessoal da Estação de trabalho (01/12/2026): reformatações, fotos do 3D em rotação e panorâmicas com cortes transversais (04/12/2026) geradas por uma pessoa | estudo DICOM **privado** por pessoa e tomografia de origem, no Orthanc (copia só os dados já anonimizados do estudo; `ImageType` DERIVED); registro em `pasta_itens` (quem gerou, origem, tipo, parâmetros, instâncias). Só quem gerou vê. Não é dado de paciente novo | N0/N1 | **1 ano** a partir de quando foi gerado (a tela mostra a data; a limpeza diária apaga as imagens no Orthanc e o registro — `pasta_itens_vencidos`); antes disso, quando a pessoa apagar; **apagada junto com a conta** (exclusão pelo administrador). Limite de 1 GB por pessoa |
| Medidas da tomografia na ficha (24/11/2026): régua e ângulo do curador (tipo, plano, corte, pontos) | `curations.medidas` (JSONB) — sem dado pessoal | N0/N1 | permanente, como a ficha |
| Pintura ainda não salva (22/12/2026) | armazenamento **do navegador** de quem pinta, até o servidor confirmar; serve para não perder o traço se a página fechar antes. Leva só o desenho da pintura e os números do usuário, da ficha e da estrutura (sem a imagem, nome, e-mail ou dado do paciente). Só é reenviada pelo próprio usuário | N1/N2 | sai do navegador quando o servidor confirma, quando a pessoa descarta ou quando a estrutura é apagada; no máximo 30 dias: os vencidos saem ao abrir qualquer tela do Rádix naquele navegador (sem abrir o Rádix, nada pode apagá-los) |
| Exportação das marcações da tomografia (24/11/2026) | arquivo JSON gerado **no navegador** do curador, a partir das marcações que ele já vê na ficha; o servidor não recebe nem guarda nada novo. Leva só a referência interna do exame anonimizado, a geometria e as marcações em mm (sem nome, e-mail ou dado do paciente). Antes de baixar, a tela avisa o servidor, que registra na auditoria quem exportou, de qual exame e quantas marcações e medidas (`exportacao_marcacoes_tc`, 24/11/2026); sem o registro, o arquivo não é baixado | N0/N1 | fica com quem baixou |
| Consentimento da pesquisa (TCLE) — 24/11/2026: quem aceitou, qual versão, quando, e a revogação | `consentimentos_pesquisa` | N2 | enquanto a conta existir (prova do consentimento); apagada com a conta |
| Resultados do modo desafio (24/11/2026): só contagens (total de lesões, encontradas, palpites), por usuário e ficha, com a versão do TCLE. **Gravados só com o registro ligado, o TCLE configurado e o consentimento do estudante** (padrão: desligado) | `resultados_desafio` | N2 | até o fim da pesquisa; apagados com a conta ou a ficha (CASCADE) |
| Dados do paciente no envio do estudante (29/11/2026, ponto 14): nome, nascimento, sexo, nº do prontuário (opcional), queixa curta (opcional) e o **termo de autorização** assinado | tabela `dados_paciente_envio`, **separada da imagem** (nunca entra no DICOM nem no Orthanc); identificação e termo **cifrados** (Fernet, chave própria `DADOS_PACIENTE_CHAVE`). Leem só quem enviou e o analista escolhido (Professor, Curador ou Pesquisador); o administrador não lê. Base legal: consentimento específico do titular (LGPD art. 11, I), pelo termo | N4 | identificação **apagada** ao ir para a fila da curadoria, na retirada pelo dono ou após **30 dias** sem movimento; ficam **faixa etária (5 anos) e sexo** (sugestão na ficha) e o **termo cifrado** com o resumo SHA-256 na auditoria, só para auditoria (sem tela de leitura). **Uso real só após aprovação do CEP** |
| Usuário: nome, e-mail, instituição, perfil, foto | `users`; foto em `backend/uploads/avatars` (nome gerado pelo servidor) | N2 | conta excluída fica marcada (`excluido`), sem apagar o histórico |
| Resumo da senha | `users.senha_hash` (Argon2id; as anteriores a 19/10/2026 em bcrypt, custo 12, até o próximo login) | N3 | substituído a cada troca |
| Login em duas etapas: segredo do aplicativo, último código aceito, resumos dos códigos de recuperação | `users.totp_segredo_cifrado` (**cifrado**), `totp_ultimo_passo`, `codigos_recuperacao` (só resumo SHA-256) | N3 | apagados ao desligar ou redefinir |
| Código de redefinição de senha | `users.reset_token` — **só o resumo SHA-256** | N3 | 60 min, uso único |
| Pedido de acesso (nome, e-mail, instituição, motivo, resumo da senha) | `access_requests` — código de confirmação só como resumo SHA-256; desde 30/11/2026 também `instituicao_id` (instituição escolhida na lista) | N2/N3 | mantido como histórico da decisão |
| Instituições (30/11/2026): nome, sigla, cidade, UF, país, tipo, situação | `instituicoes` — dado institucional, não pessoal | N0 | enquanto existir |
| Cadastro de instituição: dados da instituição e do 1º administrador (nome, e-mail, cargo, resumo da senha), declaração de representação e versão do Termo de Adesão aceita | `pedidos_instituicao` — código de confirmação só como resumo SHA-256; a senha passa para a conta ao aprovar | N2/N3 | mantido como histórico da decisão |
| Indicação de 2º administrador da instituição | `indicacoes_admin_instituicao` (quem indicou, quem foi indicado, decisão do Rádix) | N2 | histórico da decisão |
| Sessões (`jti`, início, fim, motivo, endereço de rede, **resumo** do aparelho — ex.: "Chrome · Windows" —, último uso, data e versão do aceite do termo de ciência) | `sessoes_usuario`; o texto completo do navegador **não** é guardado (minimização) | N3 (`jti`) / N2 (origem) | apagadas 30 dias após encerradas |
| Fichas, achados, erros técnicos, histórico, segunda opinião | `curations`, `achados`, `erros_tecnicos`, `curation_history`, `curation_reviews` | N0/N1 | permanente (rastreabilidade científica) |
| Informações adicionais e anexos da ficha (texto livre e imagens anexadas pelo curador) | `curations.informacoes_adicionais`; tabela `anexos_curadoria`; arquivos em `backend/anexos_curadoria` (**fora** da pasta pública `uploads`, entregues só pela API com login; regravados sem metadados). Não passam pela anonimização do DICOM: a tela avisa para não anexar nada com nome, data ou número do paciente | N1 | junto com a ficha; o anexo removido é apagado do disco |
| Foto do negatoscópio enviada pelo celular (Fase 1) | a foto recebida **não é guardada**: o servidor a reconstrói, tira os dados do celular, tarja o texto gravado na imagem e grava só o DICOM tratado no Orthanc. `orthanc_references.formato_entrada = "foto"`; dono, destino e quem analisa em `orthanc_references` | N1 (DICOM tratado) | igual ao DICOM anonimizado; a foto original não é retida |
| Janelas de envio de foto (quem abriu, quando, quando venceu, quando foi usada) | `janelas_envio_foto` | N1 | apagadas automaticamente após 30 dias |
| Aceites dos Termos de Uso e da Política de Privacidade (versão, perfil, data, resumo SHA-256 do texto aceito) | `aceites_termos_uso` | N2 | enquanto a conta existir (prova do aceite) |
| Observações internas da ficha | `curations.observacoes_internas` | N1 | permanente |
| Anotações pessoais | `anotacoes_imagem` (de cada usuário) | N1 | até o usuário apagar |
| Imagens salvas e compartilhamentos (recados) | `saved_images`, `compartilhamentos_imagem` | N1 | até o usuário apagar/desfazer |
| Melhores momentos da Estação (05/12/2026): imagem do quadro (PNG regravado, sem metadados), plano, corte, posição em mm (com o tamanho do pixel usado) e os textos de quem registrou | `melhores_momentos` | N1 | como a pasta pessoal (Política 1.3, cláusulas 3 e 7): só a pessoa vê; 1 ano e apagados com a conta |
| Estruturas pintadas que a pessoa apagou de todos os cortes (25/12/2026): nome, dente, cor e o desenho de cada corte, sem a imagem | `segmentacoes_apagadas` | N1 | 30 dias, as 10 mais recentes por exame (na área pessoal, por pessoa, e apagadas com a conta); depois, a limpeza diária apaga |
| Linha escudo de cada estrutura pintada (27/12/2026): nome da estrutura, número do dente (31/12/2026), contorno em frações da imagem e cortes em que vale, sem a imagem | `segmentacoes_escudos` | N1 | Até a pessoa apagar. Na área da ficha, sai com a ficha; na pessoal, com a conta. Se a estrutura for apagada inteira, fica guardada com ela, no mesmo prazo de 30 dias |
| Convites para quem ainda não tem cadastro (05/12/2026): quem convidou, quais imagens, recado, quem aceitou e datas; o código do link fica só como resumo SHA-256 | `convites_cadastro` | N1 | 7 dias de validade; apagado pela limpeza diária 90 dias depois de vencido, revogado ou compartilhado (e com a conta de quem convidou) |
| Grupos (17/11/2026): nome do grupo, quem participa, quando e como entrou (convite aceito, pedido autorizado, link de convite ou "anterior"), convites e pedidos com a resposta; link de convite (22/11/2026: só o resumo SHA-256 do código, validade de 7 dias, cancelamento e quantas pessoas entraram) | `grupos_envio` (com `aceita_pedidos`), `grupos_envio_membros`, `grupo_entradas`, `grupo_links_convite` | N1 | até o dono apagar o grupo (apaga participantes, convites e pedidos); quem sai deixa de constar; convites e pedidos sem resposta vencem em 30 dias |
| Grupos — imagens enviadas em modo aula (17/11/2026): mensagem do dono, marcações e destaques **da aula** (a ficha oficial não muda), chave de comentários; comentários particulares entre cada participante e o dono | `grupo_envios_curados`, `grupo_comentarios`; quando cada participante viu as imagens pela última vez (`grupos_envio_membros.imagens_vistas_em`, só para o aviso de "imagem nova") | N1 | até o dono retirar a imagem ou apagar o grupo (apaga os comentários juntos); o participante apaga os próprios comentários quando quiser; some do grupo se a ficha deixar de estar aprovada |
| Vocabulário, macros, frases de voz | `termos_vocabulario`, `sinonimos_termo`, `macros_curadoria`, `frases_aprendidas_voz` | N1 | permanente |
| Áudio da curadoria por voz | **não é gravado**: vai à memória do serviço de voz, vira texto e é descartado | N1 | não é retido |
| Registros de auditoria (inclui endereço de rede de quem agiu) | `audit_logs` (ver `docs/REGISTROS.md`) | N2 | **5 anos**, apagados automaticamente; protegidos contra alteração (lacre) |
| Cópias de segurança | `./backups` no servidor (Postgres e Orthanc), diárias, 14 mais recentes, e do banco também as 10 últimas feitas antes de publicar, todas por até 14 dias; exceção: se a cópia nova tiver menos da metade do tamanho de uma guardada, as antigas ficam até sair pela quantidade | igual à origem (até N3) | 14 dias; **sem criptografia e sem cópia fora do servidor** (pendente) |

### 2.1 Recorte da moldura branca e giro (20/10/2026)

Muitos leitores de placa gravam a radiografia dentro de uma **moldura branca** maior, sem informação, e algumas imagens chegam **deitadas**. Os dois ajustes são feitos no arquivo **já anonimizado** (`backend/app/modules/geometria_imagem.py`):

| Ajuste | Quando | O que garante |
|---|---|---|
| **Recorte da moldura** | automático, na entrada, depois da anonimização dos metadados e **antes** da leitura de texto (OCR) — texto impresso só na moldura sai junto com ela | só corta se **dois lados inteiros** forem claros e uniformes; a parte descartada precisa ser ≥ 97% igual à moldura; a radiografia que sobra fica com ≥ 15% da área. Na dúvida, a imagem fica como está (`incerto`). Nenhum pixel da radiografia é alterado. |
| **Giro** | manual, pelo curador, em passos de 90° (botões na Curadoria, com sugestão pelos dentes marcados: superiores com coroas para baixo, inferiores para cima) | **sem perda**: só troca os pixels de lugar (girar de volta devolve a mesma matriz). O arquivo recebe identificador novo (`SOPInstanceUID`) no mesmo estudo e série; marcações e anotações giram junto. Cortes de tomografia não são girados (fariam parte de um volume). |

Nos dois casos o arquivo fica marcado como **imagem derivada** (`ImageType` = DERIVED) e o ajuste fica escrito no próprio arquivo (`DerivationDescription`) e na auditoria (`imagem_girada`, `moldura_recortada`). As imagens recebidas antes de 20/10/2026 são recortadas pelo roteiro `backend/recortar_molduras.py` — primeiro em **simulação**, que grava figuras para conferência (pasta `backend/recortes_simulacao/`, fora do Git), e só depois com `--aplicar`, após um backup. Desde 23/11/2026, a **modalidade preliminar** (tipo de exame para o filtro da fila da Curadoria) das imagens antigas é preenchida pelo roteiro `backend/preencher_tipo_preliminar.py` (simulação primeiro, depois `--aplicar`); ele só lê a modalidade e o tamanho da imagem no DICOM — nenhum dado de paciente.

**Limite honesto (para a dissertação):** o recorte é um retângulo; se a placa estiver torta dentro da moldura, sobra um pouco de branco nos cantos (o recorte nunca avança sobre a parte escura). A posição correta continua sendo decisão do curador: o sistema sugere, mas não gira sozinho.

## 3. Requisitos de proteção por nível (ASVS 14.1.2)

| Proteção | N4 | N3 | N2 | N1 | N0 |
|---|---|---|---|---|---|
| Quem acessa | ninguém pela aplicação | ninguém lê o valor; só o sistema confere | o próprio usuário e o administrador | perfis da curadoria (e o dono, nas anotações e nos recados) | todos os logados |
| Criptografia em trânsito | rede interna; **HTTPS na implantação** (risco aceito) | idem | idem | idem | idem |
| Guardado como | não é guardado | resumo (Argon2id/SHA-256), cifrado (segredo do aplicativo) ou só no `.env` | texto no banco | texto no banco | texto no banco |
| Cache do navegador | — | cookie `HttpOnly` | `no-store` | `no-store` | `no-store`; imagens com cache próprio |
| Pode ir para registro (log) | nunca | nunca | só o necessário (e-mail em falha de login) | não | não |
| Pode sair do sistema | nunca | nunca | e-mail transacional ao próprio dono | não | sim: download e e-mail, pelo próprio usuário |
| Retenção | apagado na anonimização | prazos da seção 2 | seção 2 | seção 2 | seção 2 |

**Testes que comprovam parte desta tabela:**
- `test_exposicao_de_dados.py`: N3 nunca sai em resposta; N1 não sai para estudante ou professor;
- `test_anonimizacao_regras.py` e `resultados_testes_dicom.md`: N4 não é retido;
- `test_politica_senha.py` e `test_password_reset.py`: N3 só como resumo.

## 4. Acesso por campo (ASVS 8.1.2)

Perfis (`backend/app/modules/auth.py`):
- administrador;
- suporte;
- curador;
- professor;
- pesquisador;
- estudante;
- administrador_instituicao (30/11/2026): gerencia **só** as pessoas da própria instituição e só dos perfis estudante, professor, curador e pesquisador (aprovar pedidos, bloquear, encerrar acessos, redefinir o 2º fator); vê a atividade (ação, resultado e data) só dessas pessoas; nunca vê outra instituição, nunca cria administradores e não vê a auditoria geral. Tudo conferido no servidor (`app/modules/instituicoes.py`; quem está fora do escopo recebe 404).

| Recurso / campo | Estudante, pesquisador | Professor | Curador, suporte | Administrador |
|---|---|---|---|---|
| Imagem e ficha **aprovada**: tipo, dentes, achados, descrição didática, marcações | ver | ver | ver | ver |
| Ficha: **observações internas**, histórico, curador, segunda opinião | — | — | ver e editar | ver e editar |
| Ficha pendente, em análise ou descartada | — | — | ver e editar | ver e editar |
| Enviar imagem DICOM | — | sim | sim | sim |
| Enviar **foto** de radiografia (celular, janela de 5 min) | estudante: sim (só para mim ou análise); pesquisador: — | sim | curador: sim; suporte: — | sim |
| Ver foto/imagem **ainda não aprovada** | só a **própria**, ou a que foi enviada para ele analisar | idem | curador: as da fila; suporte: todas | todas |
| Sincronizar, ativar ou desativar imagens | — | — | só suporte | sim |
| Relatórios — **"Fichas por curador"** (18/11/2026) | — | — | curador e suporte: só a **posição** ("Curador 1" = quem mais curou) e o número de curadorias, **sem nome, cadastro ou instituição**; o nome não chega ao navegador. Desde 22/11/2026, a linha **do próprio curador** vem com o nome dele, e ele vê os **próprios dados** (as fichas dele por situação) | **com os nomes** (só o administrador do Rádix), e **cada curador por situação** |
| Própria conta: nome, instituição, foto, senha | editar | editar | editar | editar |
| Outros usuários: nome, e-mail, perfil, situação | — | — | — | ver e editar |
| Anotações | só as **suas** (desde 27/10/2026 o compartilhamento leva apenas a anotação escrita na caixa do próprio compartilhamento, nunca as anotações pessoais) | idem | idem | idem |
| Compartilhamento: o remetente vê o **e-mail que ele mesmo digitou**; o destinatário vê só o **nome** do remetente | | | | |
| **Grupos** (17/11/2026): criar e cuidar do próprio grupo; convidar; autorizar ou recusar pedidos; ver **todos** os participantes do próprio grupo | pesquisador: sim; estudante: — | sim | curador: sim; suporte: — | sim |
| **Grupos**: procurar pelo nome (vê só o nome do grupo e quem o criou) e pedir para entrar | estudante: sim; pesquisador: — | — | — | — |
| **Grupos**: aceitar ou recusar convite; ver os grupos de que participa; sair. O participante **não** vê a lista dos colegas | sim | sim | sim | sim |
| **Grupos — modo aula**: enviar imagem aprovada ao grupo, ligar/desligar comentários, ver todas as conversas e responder | só o dono do grupo (pesquisador: sim) | só o dono | curador: só o dono; suporte: — | só o dono |
| **Grupos — imagens do grupo**: ver as imagens enviadas e a **própria** conversa; comentar (se o dono permitiu); apagar o próprio comentário. Não vê os comentários dos colegas | só participantes | só participantes | só participantes | só participantes |
| Registros de auditoria | — | — | — | ver (nunca editar ou apagar pela aplicação) |
| Resumo da senha, códigos, `jti` | nunca | nunca | nunca | nunca |

**Implementação:**
- **por função:** `exigir_perfis(PERFIS_*)` em cada rota;
- **por dado:** filtro de dono, como `AnotacaoImagem.usuario_id == usuario.id`, e filtro de status `aprovada` na busca;
- **por campo:** cada rota monta a resposta com campos escolhidos, sem devolver o objeto inteiro do banco.

**Prova automática:** `tests/test_exposicao_de_dados.py`.

### 4.1 Acesso por campo na escrita (ASVS 8.2.3)

Cada pedido que grava dados aceita **só os campos daquela ação**. Campo a mais é ignorado; ele não chega ao banco. Por isso ninguém aprova uma ficha, troca o curador responsável, muda o próprio perfil ou bloqueia alguém mandando o campo "escondido" no pedido.

Campos sensíveis (perfil, situação, dono, bloqueio, e-mail) só são aceitos nestas entradas:

| Entrada | Campo | Quem envia |
|---|---|---|
| Pedido de acesso | e-mail; perfil **pretendido** (curador ou estudante; quem decide é o administrador) | público |
| Esqueci a senha | e-mail | público |
| Aprovar pedido de acesso | perfil concedido | administrador; administrador da instituição (só estudante, professor, curador e pesquisador, e só pedidos da instituição dele) |
| Criar usuário | e-mail, perfil | administrador |
| Compartilhar imagem | e-mail do destinatário | quem compartilha |
| Editar termo do vocabulário / macro | ativo | curadoria |

A troca de **situação da ficha** acontece só pelas ações próprias (aprovar, descartar, segunda opinião), que conferem as regras de `REGRAS_DE_NEGOCIO.md`.

**Prova automática:** `tests/test_nivel2_grupo4.py`, com dois tipos de teste:
- `test_8_2_3_campos_sensiveis_so_entram_onde_foi_decidido` lê o contrato da API e **falha** se um campo sensível aparecer em qualquer outra entrada;
- testes de ataque: curador mandando `status`/`curador_id`, estudante tentando se promover, administrador mandando `bloqueado`/`email` na edição. Nada disso é gravado.

## 5. Direitos do titular (LGPD art. 18) — situação atual

| Direito | Como é atendido hoje |
|---|---|
| Confirmação, acesso e correção | o usuário vê e edita nome, instituição e foto; o administrador corrige o restante |
| Eliminação | exclusão de conta pelo administrador (marca `excluido`, bloqueia o acesso e mantém a trilha de auditoria por obrigação de rastreabilidade); desde 04/12/2026 apaga também a pasta pessoal da Estação (imagens e registros) |
| Informação sobre compartilhamento | fornecedores listados na Política de Privacidade, cláusulas 5 e 6: **Brevo** (envio de e-mail: nome e e-mail) e, desde a versão 1.4 (13/12/2026), **Cloudflare** (entrega do site pelo túnel: endereço de rede e dados técnicos do navegador durante o acesso; não guarda o acervo nem o banco). Nenhum dado vai para serviço de IA externo |

**Pendências registradas:**
- criptografia e cópia externa dos backups;
- termo de uso e privacidade para os usuários: **feito em 10/11/2026** (`/termos`, aceite versionado; ver REGRAS_DE_NEGOCIO 1.11). A Política de Privacidade publicada descreve este inventário para os usuários e precisa ser revista sempre que ele mudar;
- análise de risco de reidentificação (orientador/CEP).
- pasta pessoal da Estação: prazo de guarda (1 ano) e exclusão com a conta **feitos em 04/12/2026**; incluída na **Política de Privacidade publicada, versão 1.3 dos termos** (04/12/2026, decisão do controlador): todos aceitam de novo no próximo acesso (`tests/test_termos_v13.py`).

## 6. Histórico

| Versão | Data | Alteração |
|---|---|---|
| 1.0 | 18/10/2026 | Criação (auditoria OWASP ASVS 5.0, Nível 2) |
| 1.1 | 18/10/2026 | Acesso por campo na escrita (seção 4.1, ASVS 8.2.3) |
| 1.2 | 19/10/2026 | Senhas em Argon2id; dados do login em duas etapas |
| 1.3 | 20/10/2026 | Recorte da moldura branca e giro da imagem (seção 2.1) |
| 1.4 | 08/11/2026 | Prancha enviada a outra pessoa (`pranchas_enviadas`): guarda só o **pedido** (quem enviou, quem recebe, quais fichas, as escolhas e o recado), nunca o arquivo; o e-mail leva só o link (exige login). Aparelhos da rede (`aparelhos_rede`): nome, local, nome DICOM e IP do aparelho — dados do equipamento, não de pessoas |
| 1.5 | 08/11/2026 | Informações adicionais e anexos da curadoria (`anexos_curadoria`): imagens regravadas sem metadados, fora da pasta pública, vistas só por quem abre a imagem curada aprovada |
| 1.6 | 10/11/2026 | Foto do negatoscópio pelo celular (Fase 1): foto original não retida, tarja no aparelho e no servidor antes do Orthanc, `janelas_envio_foto` (30 dias); matriz de acesso: estudante envia foto, dono vê a própria |
| 1.7 | 10/11/2026 | Termo de ciência a cada login: aceite registrado na sessão e na auditoria |
| 1.8 | 10/11/2026 | Termos de Uso e Política de Privacidade publicados (`/termos`), aceites em `aceites_termos_uso` |
| 1.9 | 11/11/2026 | Termos de Uso e Política de Privacidade v1.1: desidentificação x anonimização; instituição de origem como controladora e Rádix como operador nas imagens de pacientes; bases legais corrigidas (sem Marco Civil art. 15 e sem art. 7º, IV/16, II, que exigem pessoa jurídica ou órgão de pesquisa); transferência internacional pela Resolução CD/ANPD nº 19/2024; prazos do art. 19; cópias de segurança em até 14 dias; foro do consumidor |
| 1.10 | 17/11/2026 | Grupos com entrada consentida: ninguém entra direto (convite aceito ou pedido autorizado), busca só por estudantes mostrando só o nome do grupo e quem o criou, dono vê todos os participantes, participante não vê os colegas; tabela `grupo_entradas` (vence em 30 dias) |
| 1.11 | 17/11/2026 | Grupos: modo aula (marcações e destaques só do envio, ficha oficial intacta), imagens do grupo só para participantes, comentários particulares (D4) e fora da auditoria |
| 1.12 | 18/11/2026 | "Fichas por curador" e atividade recente: nomes dos curadores só para o administrador; curador e suporte veem a posição no ranking e o número de curadorias, sem identificar ninguém |
| 1.13 | 22/11/2026 | Termos de Uso e Política de Privacidade v1.2: grupos (entrada só com convite aceito ou pedido autorizado; quem vê o quê; modo aula sem alterar a ficha; comentários particulares; prazos de guarda). Todos aceitam de novo no próximo acesso |
| 1.14 | 22/11/2026 | Link de convite para grupos: tabela `grupo_links_convite` (só o resumo do código; 7 dias; um ativo por grupo); entrar pelo link só com login e confirmando; origem "link" em quem entrou |
| 1.15 | 22/11/2026 | Relatórios: o curador vê o próprio nome na linha dele e os próprios dados ("Meus dados"); o administrador vê cada curador por situação. Os colegas continuam só pela posição |
| 1.16 | 23/11/2026 | Reconstrução panorâmica e cortes transversais da tomografia: séries derivadas no mesmo estudo (sem dado novo de paciente) e tabela `reconstrucoes_tomografia` |
| 1.17 | 23/11/2026 | Canal mandibular na reconstrução: coluna `canal` em `reconstrucoes_tomografia` e séries desenhadas no mesmo estudo |
| 1.18 | 24/11/2026 | Exportação das marcações da tomografia em JSON, gerada no navegador, sem dado pessoal |
| 1.19 | 24/11/2026 | Medidas da tomografia na ficha (`curations.medidas`) |
| 1.20 | 24/11/2026 | Pintura nos cortes da tomografia (`segmentacoes_curadoria.plano`/`corte`) |
| 1.21 | 24/11/2026 | Exportação das marcações da tomografia passa a ser registrada na auditoria |
| 1.22 | 24/11/2026 | Consentimento da pesquisa e resultados do modo desafio (registro desligado até o TCLE) |
| 2.1 | 30/11/2026 | Instituições e perfil administrador da instituição (cadastro, aprovação pelo Rádix, escopo por instituição) |
| 2.2 | 01/12/2026 | Pasta pessoal da Estação de trabalho (inventário); pendências de prazo de guarda e de exclusão com a conta |
| 2.3 | 04/12/2026 | Pasta pessoal também guarda panorâmicas (pontos da arcada em pixels da série; sem dado pessoal) |
| 2.4 | 04/12/2026 | Pasta pessoal: prazo de guarda de 1 ano (limpeza diária) e exclusão junto com a conta |
| 2.5 | 04/12/2026 | Política de Privacidade publicada (termos 1.3) passa a descrever a pasta pessoal |
| 2.6 | 22/12/2026 | Pintura ainda não salva fica no navegador de quem pinta até a confirmação do servidor, por até 30 dias (inventário) |
