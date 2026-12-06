# Radix Imago — Inventário de registros (logs)

| Campo | Valor |
|---|---|
| Versão do documento | 1.13 — 12/11/2026 |
| Base | OWASP ASVS 5.0: 16.1.1 (inventário); apoio a 16.2.x, 16.3.x, 16.4.x e 14.2.4 |
| Conferido com | `backend/app/modules/audit_logs.py`, `admin_router.py`, chamadas `AuditLog(...)` e `logger.*` no código, `whisper/app.py`, `docker-compose.yml` |

**Registro** é a anotação automática do que acontece no sistema: quem fez o quê, quando e com que resultado. Serve para investigar incidentes e, no Radix, também como **dado de pesquisa** (rastreabilidade da curadoria).

## 1. Onde ficam (ASVS 16.1.1)

| Registro | Onde | O que contém | Quem acessa | Retenção |
|---|---|---|---|---|
| **Auditoria** | tabela `audit_logs` (PostgreSQL) | quando (`criado_em`, com fuso), quem (`usuario_id`; vazio = o próprio sistema), **de onde** (`ip`, `rota`), o quê (`acao`, `entidade`, `entidade_id`), resultado (`sucesso`, `negado`, `alerta` (a verificação de integridade achou problema; desde 01/11/2026), `erro`), detalhes e **lacre** encadeado | **administrador**, pela tela de auditoria (`GET /admin/audit-logs`, só leitura) | **5 anos**, apagados automaticamente depois disso (`app/modules/retencao.py`; mesmo prazo de guarda de dados de pesquisa da Res. CNS 466/2012) |
| Histórico das fichas | tabela `curation_history` | mudanças de estado com justificativa | curadoria | permanente (pesquisa) |
| Sessões | tabela `sessoes_usuario` | início, fim e motivo do encerramento; data e versão do **aceite do termo de ciência** daquela sessão | o sistema | 30 dias após encerradas |
| Saída da API | saída padrão do container `radix-api` (`docker compose logs radix-api`) | em **JSON**, uma linha por evento (`app/core/registro_json.py`): horário UTC, nível, origem e mensagem. Inclui endereço de rede, método, caminho e código de cada pedido (uvicorn) e erros inesperados com o rastro técnico | quem administra o servidor | **até 5 arquivos de 10 MB por serviço** (`x-registros` no `docker-compose.yml`); os mais antigos são descartados |
| Portaria e visualizador (nginx) | saída de `radix-orthanc-cors` e `radix-ohif` | endereço de rede, caminho (inclui UIDs de estudo **anonimizados**), código | quem administra o servidor | idem |
| Orthanc | saída de `radix-orthanc` | recebimentos DICOM, erros | quem administra o servidor | idem |
| Serviço de voz | saída de `radix-whisper` | carga do modelo, tempo, tipo do erro. **Não registra o que foi falado** | quem administra o servidor | idem |
| Backup | saída de `radix-backup` | início, fim e falhas da cópia diária | quem administra o servidor | idem |

## 2. Eventos registrados na auditoria

| Grupo | Ações (`acao`) |
|---|---|
| Autenticação | `login` (com "com segundo fator" nos detalhes quando houve código), `falha_login`, `conta_travada_por_tentativas` (a trava progressiva começou: 15 minutos, 1 hora ou 24 horas; o dono recebe e-mail e, no nível de 24 horas, os administradores também), `logout`, `troca_senha`, `falha_troca_senha`, `solicitacao_redefinicao_senha`, `redefinicao_senha` |
| Login em duas etapas | `falha_segundo_fator`, `segundo_fator_ativado`, `segundo_fator_desativado`, `codigo_recuperacao_usado`, `novos_codigos_recuperacao`, `codigos_recuperacao_regenerados` (códigos antigos invalidados por segurança, novos gerados no login), `segundo_fator_redefinido_pelo_admin` (detalhes: meios de conferência da identidade, da lista fechada, e sessões encerradas), `segundo_fator_redefinido_pelo_servidor` (roteiro `redefinir_segundo_fator.py`) |
| Sessões | `encerramento_sessao_pelo_usuario`, `encerramento_outras_sessoes` ("Meus acessos"), `encerramento_sessoes_pelo_admin`, `encerramento_sessoes_de_todos` |
| Cadastro | `solicitacao_acesso_registrada`, `confirmacao_email_solicitacao`, `falha_confirmacao_email`, `aprovacao_solicitacao_acesso`, `aprovacao_automatica_solicitacao` (só estudante, liberado ao confirmar o e-mail, desde 01/11/2026; antes também professor e pesquisador), `rejeicao_solicitacao_acesso`, `solicitacao_duplicada_descartada` (o e-mail confirmado já tinha conta; o pedido não vai para a fila, desde 01/11/2026), `falha_envio_email` (e-mail de confirmação ou de redefinição de senha não saiu — só o tipo do erro, sem o link; desde 01/11/2026, só depois de 3 tentativas quando a falha é passageira; o Painel administrativo mostra as dos últimos 7 dias) |
| Instituições (30/11/2026) | `cadastro_instituicao_registrado` (formulário público "Cadastre sua instituição"; aguarda a confirmação do e-mail), `confirmacao_cadastro_instituicao` (e-mail confirmado; vai para a fila do Rádix), `falha_confirmacao_cadastro_instituicao` (senha errada na confirmação), `aprovacao_instituicao` (administrador do Rádix aprovou, com ajustes de nome e sigla; cria a instituição e o 1º administrador dela), `recusa_instituicao` (com motivo), `edicao_instituicao`, `suspensao_instituicao`, `reativacao_instituicao`, `vinculo_nomes_instituicao` (textos antigos de instituição ligados a uma instituição cadastrada), `indicacao_administrador_instituicao` (o administrador da instituição indicou um 2º administrador), `aprovacao_administrador_instituicao` e `recusa_administrador_instituicao` (decisão do Rádix sobre a indicação). As ações do administrador da instituição sobre pessoas (aprovar pedido, bloquear, encerrar acessos, redefinir o 2º fator) usam as mesmas ações de antes, com "[administrador da instituição #N]" nos detalhes |
| Usuários | `criacao_usuario`, `edicao_usuario`, `bloqueio_usuario`, `desbloqueio_usuario` (desde 01/11/2026; antes a reativação também ficava como `bloqueio_usuario`, com "foi desbloqueado" nos detalhes), `exclusao_usuario`, `atualizacao_foto_perfil`, `remocao_foto_perfil` |
| Segurança (automáticos, `app/core/registro_seguranca.py`) | `acesso_negado`, `origem_recusada`, `limite_excedido`, `entrada_recusada`, `erro_inesperado` (desde 01/11/2026, com **código de referência**, o mesmo da mensagem mostrada ao usuário e do registro do servidor; `banco_desatualizado` quando falta a atualização do banco e a resposta é 503), `verificacao_integridade_auditoria` |
| Imagens | `upload_imagem`, `upload_sem_preambulo_dicom`, `importacao_orthanc`, `anonimizacao_automatica`, `acesso_imagem_negado`, `imagem_girada` (curador, com o ângulo e os arquivos antigo e novo), `triagem_modalidade` (curador ou administrador diz o tipo de exame de várias imagens da fila de uma vez: o tipo, quantas e quais), `reconstrucao_panoramica` (curador ou administrador gera a panorâmica reconstruída e os cortes transversais de uma tomografia: quantos cortes, números das séries novas, faixa, intervalo e largura; as séries ficam no mesmo estudo e a tomografia original não muda), `reconstrucao_mpr` (curador ou administrador salva uma reconstrução multiplanar na tela MPR da Curadoria: plano, quantos cortes, número da série nova, intervalo e faixa; a série fica no mesmo estudo, com autoria e data na tabela reconstrucoes_mpr, e a tomografia original não muda), `reconstrucao_obliqua` (30/11/2026, Estação de trabalho: curador ou administrador gera uma série pela angulação escolhida: quantos cortes, número da série nova, intervalo e faixa; a série é uma tomografia reformatada no mesmo estudo, com autoria, data e o plano na tabela reconstrucoes_mpr, plano "obliquo", e a tomografia original não muda), `pasta_reformatacao` e `pasta_rotacao3d` (01/12/2026, Estação de trabalho, qualquer perfil que pode abrir a tomografia: salva na PRÓPRIA pasta uma reformatação pelo eixo escolhido, com início, fim e intervalo dos cortes, ou uma aquisição em rotação do 3D, com quantas imagens para cada lado e o passo em graus; as imagens vão para um estudo privado da pessoa, que só ela abre, e a tomografia original não muda), `pasta_panoramica` (04/12/2026, Estação de trabalho, qualquer perfil que pode abrir a tomografia: panorâmica e cortes transversais a partir dos pontos da arcada clicados no axial, salvos na PRÓPRIA pasta; o registro leva a faixa, o intervalo, a largura e quantos pontos — a curadoria que publica no estudo pela Estação continua registrando `reconstrucao_panoramica`), `pasta_item_baixado` (a pessoa baixa um item da própria pasta em ZIP: quantas imagens), `pasta_prancha_cortes` (05/12/2026: a pessoa baixa a prancha de cortes em PDF de um item da própria pasta — quantos cortes e quantos por folha; o nome do item não vai para o registro), `pasta_itens_vencidos` (04/12/2026, sem usuário: a limpeza diária apagou itens da pasta pessoal com mais de 1 ano; só a quantidade), `pasta_item_apagado` (a pessoa apaga um item da própria pasta: quantas imagens saíram do Orthanc), `momento_registrado` (05/12/2026, Estação: melhor momento registrado — referência do exame, plano e corte; a imagem e os textos ficam só para a pessoa), `momento_apagado` (a pessoa apagou um melhor momento), `aula_criada`, `aula_editada`, `aula_compartilhada` e `aula_apagada` (05/12/2026, Estação: aula guiada da tomografia do professor, pesquisador, curador ou administrador — só quantos passos e perguntas, ou com quantos grupos foi compartilhada; o título e os textos não vão para o registro. As respostas dos alunos às perguntas são corrigidas na hora e **não** são registradas nem guardadas), `calibracao_medidas` e `calibracao_medidas_desfeita` (06/12/2026, BUG-02: curador ou administrador calibra a escala das medidas de uma série — tamanho do pixel antes e depois, método, e na calibração pela distância o tamanho real e a estrutura medida — ou desfaz, voltando ao valor do arquivo; o arquivo DICOM não muda), `marcacao_canal_mandibular` (curador ou administrador marca o canal mandibular na panorâmica reconstruída: quantos traçados, qual reconstrução e os números das séries novas desenhadas), `exportacao_marcacoes_tc` (24/11/2026: curador ou administrador baixa o JSON das marcações da tomografia; quantas marcações e medidas foram no arquivo. O arquivo é montado no navegador, que avisa o servidor antes de baixar; sem o registro, não baixa), `moldura_recortada` (roteiro `recortar_molduras.py`), `curadorias_zeradas` (roteiro `zerar_curadorias.py`, com a quantidade apagada de cada tabela), `prancha_gerada` e `prancha_enviada_email` (prancha de estudo: quantas imagens, quantas por folha e quais fichas) |
| Envio de imagens por todos os perfis (08/11/2026) | `foto_convertida_dicom` (foto JPG/PNG virou DICOM; os metadados do celular são descartados), `imagem_enviada_analise` (o dono mandou para um professor ou curador analisar; detalhes: o número do usuário de quem analisa), `imagem_analise_para_fila` (quem analisa colocou na fila de curadoria), `imagem_analise_devolvida` (devolvida ao dono com recado — o recado não vai para a auditoria), `imagem_pessoal_retirada` (o dono retirou uma imagem "só para mim"; fica desativada, nada é apagado). O `upload_imagem` passa a dizer o destino ("fila", "pessoal" ou "analise") |
| Dados do paciente no envio do estudante (29/11/2026, ponto 14) | `dados_paciente_informados` (quem enviou informou ou atualizou os dados e o termo; detalhes: tipo do termo e resumo SHA-256 — **nunca** nome, nascimento, prontuário ou queixa), `dados_paciente_lidos` e `termo_paciente_lido` (quem enviou ou o analista escolhido leu; o conteúdo não vai para a auditoria), `dados_paciente_anonimizados` (identificação apagada; motivo: fila da curadoria, retirada pelo dono ou prazo de 30 dias; detalhes: resumo SHA-256 do termo guardado para auditoria) |
| Grupos e envio a pessoas (08/11/2026) | `grupo_envio_criado`, `grupo_envio_editado` (quantos membros), `grupo_envio_apagado`, `imagem_enviada_pessoas` (professor/curador mandou uma imagem a pessoas e grupos; quantas pessoas novas e quantos grupos — sem nomes) |
| Grupos com entrada consentida (17/11/2026) | Ninguém entra direto num grupo: `grupo_convite_enviado`, `grupo_convite_cancelado` (o dono), `grupo_convite_aceito`, `grupo_convite_recusado` (a pessoa convidada), `grupo_pedido_enviado`, `grupo_pedido_cancelado` (o estudante), `grupo_pedido_autorizado`, `grupo_pedido_recusado` (o dono), `grupo_participante_retirado` (o dono tirou), `grupo_participante_saiu` (a pessoa saiu). Detalhes: só o número de cadastro da pessoa, sem nomes. Convites e pedidos sem resposta vencem em 30 dias (ficam como "vencido" na tabela de convites e pedidos, grupo_entradas). |
| Link de convite do grupo (22/11/2026) | `grupo_link_criado` (o dono gerou; detalhes: validade e quantos links anteriores foram cancelados), `grupo_link_cancelado` (o dono cancelou), `grupo_entrada_por_link` (a pessoa abriu o link e confirmou; detalhes: só o número de cadastro). O código do link **nunca** vai para a auditoria; o banco guarda só o resumo SHA-256 (tabela grupo_links_convite). |
| Grupos: modo aula e comentários (17/11/2026) | `grupo_imagem_enviada` (o dono enviou uma imagem aprovada ao grupo; detalhes: número da ficha, quantas marcações e destaques, se aceita comentários — **sem a mensagem**), `grupo_imagem_retirada`, `grupo_comentarios_ligados`, `grupo_comentarios_desligados` (o dono), `grupo_comentario_enviado`, `grupo_comentario_apagado` (o participante), `grupo_comentario_respondido` (o dono). **O texto dos comentários nunca vai para a auditoria.** |
| Sugestão do professor na ficha (08/11/2026) | `sugestao_professor_enviada` (o professor mandou a ficha preenchida para a fila do curador), `sugestao_professor_guardada` (guardou a imagem com as marcações em Minhas imagens). No histórico da ficha: `envio_ao_curador` e `sugestao_assumida` (o curador abriu a sugestão e virou o curador da ficha) |
| Ficha assumida pelo administrador (24/11/2026) | `ficha_assumida`: o administrador abriu a ficha em andamento de outro curador e virou o curador dela. Os detalhes guardam a ficha, o administrador e o curador anterior; no histórico da ficha, a mesma ação com o nome de quem estava |
| Aparelhos da rede (08/11/2026) | `aparelho_cadastrado`, `aparelho_alterado` (diz se o nome DICOM ou o endereço mudou), `aparelho_liberado`, `aparelho_bloqueado` (só o administrador), `aparelho_testado` (teste de conexão; resultado "erro" quando o aparelho não respondeu). A `anonimizacao_automatica` passa a dizer de qual aparelho a imagem veio, ou que veio de aparelho NÃO cadastrado. O endereço IP do aparelho fica só no cadastro, não nos detalhes |
| Prancha enviada por link (08/11/2026) | `prancha_enviada_link` (uma por pessoa que recebeu; detalhes: o número do usuário e as fichas — o recado não entra), `prancha_recebida_aberta` (quem recebeu abriu a prancha) |
| Termos de Uso e Política de Privacidade (10/11/2026) | `termos_uso_aceitos` (primeiro acesso, nova versão ou troca de perfil; detalhes: versão, perfil e o início do resumo SHA-256 do texto aceito — o aceite completo fica na tabela de aceites dos termos), `termos_uso_recusados` (não aceitou; a sessão é encerrada com o motivo "termos_recusados") |
| Termo de ciência após o login (10/11/2026) | `termo_ciencia_aceito` (a cada login; detalhes: a versão do texto), `termo_ciencia_recusado` (não aceitou; a sessão é encerrada com o motivo "termo_recusado") |
| Consentimento da pesquisa (TCLE) — modo desafio (24/11/2026) | `consentimento_pesquisa_aceito` (o usuário aceitou o TCLE da pesquisa; detalhes: a versão), `consentimento_pesquisa_revogado` (revogou; os novos resultados deixam de ser guardados), `consulta_resultados_desafio` (30/11/2026: o administrador consultou ou baixou em CSV os resultados, com os estudantes por código, sem nome). Só acontece com o TCLE configurado no servidor (`TCLE_PESQUISA_VERSAO`) |
| Aviso da tela Enviar imagem (22/11/2026) | `aviso_envio_ciente` (a pessoa marcou "Estou ciente" ao entrar na tela: a imagem não tem finalidade diagnóstica e a original vai ao prontuário do paciente conforme o protocolo da instituição; detalhes: a versão do texto) |
| Foto pelo celular — Fase 1 (10/11/2026) | `foto_janela_aberta` (abriu a janela de envio; detalhes: a duração), `foto_recebida` (foto aceita; detalhes: o número da janela, a confirmação "sem dados do paciente" e o resultado da leitura de texto antes do Orthanc), `foto_convertida_dicom` (agora só para foto vinda do celular), `foto_enviada_analise` (foto mandada para um professor ou curador analisar; detalhes: o número do usuário), `foto_recusada` (detalhes: só o **motivo** — tempo esgotado, comprovante reutilizado, de outro usuário, substituído por janela mais nova ou inválido, arquivo grande ou inválido —, nunca o conteúdo). `imagem_pessoal_retirada` passa a valer também para imagem em análise |
| Anexos da curadoria (08/11/2026) | `anexo_curadoria_adicionado` (imagem anexada à ficha; detalhes: número do anexo, tipo e tamanho em pixels — o nome do arquivo não entra), `anexo_curadoria_removido` |
| Curadoria | `edicao_curadoria`, `preenchimento_por_voz`, `aprovacao` (com o resultado da verificação de texto na imagem), `descarte`, `solicitacao_segunda_opiniao`, `resposta_segunda_opiniao`, `aprovacao_pos_segunda_opiniao`, `descarte_pos_segunda_opiniao`, `anotacao_segunda_opiniao_incorporada` e `anotacao_segunda_opiniao_dispensada` (o que quem pediu a segunda opinião fez com cada anotação do revisor; o efeito na ficha fica também no histórico da curadoria) |
| Achados e erros técnicos | `criacao_achado`, `edicao_achado`, `exclusao_achado`, `criacao_erro_tecnico`, `edicao_erro_tecnico`, `exclusao_erro_tecnico` |
| Segmentação (pintura de estruturas) | `segmentacao_criada`, `segmentacao_alterada`, `segmentacao_apagada` (estrutura, dente e quantos pixels foram pintados — **sem a imagem**) |
| Vocabulário e macros | `vocabulario_termo_criado`, `vocabulario_termo_editado`, `vocabulario_sinonimo_criado`, `vocabulario_sinonimo_removido`, `vocabulario_fichas_vinculadas`, `vocabulario_ficha_desvinculada`, `vocabulario_carga_vtri`, `macro_criada`, `macro_editada`, `macro_desativada` |
| Limpeza de dados de demonstração | `limpeza_dados_demo` (gravada pelo script `scripts/limpar_dados_demo.py` quando roda com `--executar`; detalhes: quantos usuários e compartilhamentos saíram — nunca nomes) |
| Curadoria arquivada | `arquivamento` (com o motivo) e `desarquivamento`, na auditoria e no histórico da ficha: imagem aprovada que sai de circulação sem ser apagada, e volta (18/11/2026) |
| Curadoria reaberta | `curadoria_reaberta` e, no histórico da ficha, `reabertura_edicao` (curador reabre uma ficha aprovada ou descartada para editar depois do envio; status anterior e novo) |
| Sugestões de melhoria | `sugestao_enviada` (com o perfil de quem enviou), `sugestao_andamento_alterado` (administrador; andamento anterior e novo) |
| Compartilhamento | `compartilhamento_imagem`, `resposta_compartilhamento`, `compartilhamento_desfeito`, `convite_criado` (05/12/2026: convite de 7 dias para quem ainda não tem cadastro; quantas imagens — o link leva só ao cadastro e o servidor guarda só o resumo do código), `convite_aceito` (a pessoa, já cadastrada e logada, aceitou o convite; quem convidou), `convite_compartilhado` (quem convidou autorizou: id do destinatário e quantas imagens foram para "Compartilhadas comigo"), `convite_revogado` (quem convidou cancelou; a situação anterior) |
| Voz | `transcricao_voz` (duração e tempo, **sem o texto**), `voz_frase_aprendida`, `voz_frase_esquecida` |

A lista acima é conferida automaticamente com o código (`tests/test_documentacao_confere.py`): ação nova sem documentação faz o teste falhar.

**Endereço de rede (01/11/2026, M6):**
- No **servidor** e no **túnel**, a API grava o endereço real de quem acessou. Ela confia no endereço informado pelo Caddy ou pela Cloudflare (`FORWARDED_ALLOW_IPS`), porque só esses intermediários alcançam a API.
- O Nginx do visualizador agora repassa esse endereço na conferência de acesso às imagens. Antes, a auditoria do visualizador gravava o endereço do próprio Nginx (172.18.0.2).
- No **computador de desenvolvimento**, o Docker não repassa o endereço real, e todos os acessos aparecem como 172.18.0.1. A tela mostra esses endereços com "(rede interna do Docker – acesso local)".

**Na tela Auditoria (01/11/2026, M3):**
- Toda ação aparece com nome em português, como "Imagem girada" ou "Usuário reativado", em vez do código. Os nomes ficam em `frontend/src/lib/acoesAuditoria.ts`, e o teste `test_auditoria_legivel.py` falha se uma ação documentada acima ficar sem nome.
- O filtro agrupa as ações por tema e mostra quantas vezes cada uma aparece. Ações antigas fora desta lista entram em "Outras".
- Também dá para filtrar por usuário e por período.
- "Agrupar registros iguais no mesmo segundo" junta, só na leitura, eventos repetidos, como várias recusas de acesso disparadas por uma mesma página. Todos os registros continuam gravados.
- A coluna "Sobre o quê" usa nomes padronizados, como "Ficha nº 12" ou "Imagem nº 3".
- Os detalhes aparecem rotulados: o que aconteceu, o pedido (rota), o endereço de rede e o número do registro.

## 3. O que **nunca** vai para os registros (ASVS 16.2.5)

- senhas (nem erradas);
- resumos de senha;
- códigos de link;
- cookie de sessão;
- `jti`;
- segredo do aplicativo autenticador, códigos de 6 números e códigos de recuperação;
- conteúdo do `.env`.

Isso é comprovado por:
- `test_16_3_1_e_16_2_5` (o login não guarda a senha);
- `test_16_2_5_sem_smtp_em_producao_o_codigo_do_link_nao_vai_para_o_registro`;
- os códigos dos links vão **depois do `#`**, parte do endereço que nunca chega ao servidor, e por isso não aparecem nos registros de acesso.

**Exceções conhecidas e aceitas:**
- `falha_login` com e-mail não cadastrado guarda o **e-mail digitado**, que serve para detectar ataques. É dado pessoal (N2, `DADOS_E_PRIVACIDADE.md`).
- Em **desenvolvimento**, sem servidor de e-mail, o corpo do e-mail aparece na saída da API, para testes. Em produção, não.

## 4. Proteções dos registros (grupo 2 do Nível 2, 18/10/2026)

| Item ASVS | Como é atendido | Comprovação |
|---|---|---|
| 16.2.1 — quando, onde, quem, o quê | todo registro de auditoria ganha `ip` e `rota` automaticamente, a partir do pedido em andamento (`app/core/contexto_pedido.py`) | `test_16_2_1_registro_guarda_ip_e_rota` |
| 16.3.2 — acesso negado | resposta 403 → `acesso_negado`, com usuário e rota; as imagens já tinham `acesso_imagem_negado` | `test_16_3_2_acesso_negado_por_perfil_e_registrado` |
| 16.3.3 — tentativas de burlar controles | 429 → `limite_excedido`; pedido de outro site → `origem_recusada`; dado recusado (422) → `entrada_recusada`. **Freio:** o mesmo evento, do mesmo endereço e na mesma rota, é gravado no máximo **1 vez por minuto**, para que um ataque não lote o banco | `test_16_3_3_...` (2 testes) |
| 16.3.4 — erros inesperados | erro 500 → `erro_inesperado` na auditoria (visível ao administrador). O rastro técnico vai só para a saída do servidor; o usuário vê mensagem genérica | `test_16_3_4_...` |
| 16.2.4 — formato legível por ferramentas | auditoria em colunas (consultável) e saída dos containers em JSON | `test_16_2_4_saida_do_servidor_em_json` |
| 16.2.3 — só nos destinos documentados | tabela `audit_logs` + saída dos containers com tamanho limitado (seção 1) | este documento |
| 16.4.2 — proteção contra alteração | **(a)** o banco **recusa** alterar qualquer registro e só deixa apagar os que passaram do prazo de guarda (gatilho `radix_auditoria_protegida`); **(b)** cada registro tem um **lacre** (SHA-256 do conteúdo + lacre do anterior), calculado **pelo banco**. Se alguém com superusuário desligar a proteção e mudar um registro, a corrente quebra e `GET /admin/audit-logs/integridade` aponta qual. **(c) Gravações simultâneas (01/11/2026):** o número (`id`) do registro passou a ser dado **dentro** da trava do lacre (migração `f5d1b3a7c9e2`). Antes, dois pedidos ao mesmo tempo podiam entrar na corrente fora da ordem dos números. Foi isso que gerou os 4 "problemas" vistos em 25/10 (registros 6309 a 6316), sem nenhum registro alterado. Esses elos antigos **não foram reescritos**: a verificação confere cada um com o lacre de um vizinho próximo (até 20 registros antes ou depois) e informa à parte, como "fora de ordem por pedidos simultâneos". Conteúdo alterado ou registro apagado continua sendo denunciado. A Auditoria e o Painel administrativo mostram o resultado da última verificação e o botão **Verificar agora** | `test_16_4_2_...` (2 testes, inclusive adulteração simulada); `test_auditoria_integridade_concorrente.py` (corrida com 6 gravadores, elo antigo fora de ordem, adulteração desse elo) |
| 14.2.4 — retenção | auditoria por 5 anos; sessões por 30 dias; saída dos containers limitada a 50 MB por serviço | `test_14_2_4_prazo_de_guarda_igual_no_codigo_e_no_banco` |

**Ainda pendente (implantação):**
- **16.4.3:** enviar os registros para um sistema **separado** do servidor do Radix. Hoje ficam no mesmo banco e no mesmo disco; o lacre detecta adulteração, mas não impede quem controla o servidor inteiro;
- **13.2.2:** a aplicação usar um usuário do banco **sem** permissão de superusuário. Hoje ela poderia, em tese, desligar os gatilhos, e o lacre denunciaria.

## 5. Histórico

| Versão | Data | Alteração |
|---|---|---|
| 1.0 | 18/10/2026 | Criação (auditoria OWASP ASVS 5.0, Nível 2) |
| 1.1 | 18/10/2026 | Grupo 2: ip/rota, eventos de segurança, lacre e proteção, JSON, retenção |
| 1.2 | 19/10/2026 | Ações do login em duas etapas |
| 1.3 | 20/10/2026 | Giro da imagem pelo curador e recorte da moldura branca |
| 1.4 | 08/11/2026 | Envio de imagens por todos os perfis (estudante: só para mim / análise) |
| 1.5 | 08/11/2026 | Grupos de envio e imagens enviadas a pessoas |
| 1.6 | 08/11/2026 | Sugestão do professor na ficha de curadoria |
| 1.7 | 08/11/2026 | Aparelhos de raio X da rede: cadastro, liberação, bloqueio e teste |
| 1.8 | 08/11/2026 | Prancha enviada a outras pessoas por link com login |
| 1.9 | 08/11/2026 | Informações adicionais e anexos de imagem na curadoria |
| 1.10 | 10/11/2026 | Foto do negatoscópio pelo celular (Fase 1): janela de 5 minutos, recusas com motivo |
| 1.11 | 10/11/2026 | Termo de ciência após o login: aceite e recusa |
| 1.12 | 10/11/2026 | Termos de Uso e Política de Privacidade: aceite e recusa |
| 1.13 | 12/11/2026 | Login em duas etapas: `codigos_recuperacao_regenerados` |
