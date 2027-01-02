# Radix Imago — Regras de negócio, limites e funções pesadas

| Campo | Valor |
|---|---|
| Versão do documento | 1.56 — 30/12/2026 |
| Base | OWASP ASVS 5.0: 2.1.2, 2.1.3, 2.2.3, 2.3.2, 2.4.1, 15.1.3 e 15.2.2 |
| Conferido com | `backend/app/modules/curation/*.py`, `auth.py`, `compartilhamentos_router.py`, `search_router.py`, `voz_router.py`, `images_router.py`, `app/core/limites.py`, `app/core/rate_limit.py`, `docker-compose.yml` |

Regra de ouro: **toda regra abaixo é aplicada no servidor**. A tela pode ajudar, mas não decide. Quando uma regra é violada, a resposta é **422** (dado inválido), **409** (estado não permite) ou **429** (excesso de pedidos), e **nada é gravado pela metade**. Um pedido inteiro é uma única transação no banco, comprovada por `test_2_3_3_operacao_invalida_nao_grava_nada_pela_metade`.

## 1. Consistência entre campos (ASVS 2.1.2)

| Regra | Onde |
|---|---|
| `idade_min` ≤ `idade_max`; as duas entre 0 e 120 (na ficha **e na busca**) | `curation/ficha.py`, `search_router.py` |
| Cada marcação tem as coordenadas do próprio formato: oval e retângulo → posição e tamanho; seta → cauda e ponta | `curation/schemas.py` (`Marcacao`) |
| Dentes só na numeração FDI de permanentes (11–18, 21–28, 31–38, 41–48), sem repetição | `curation/ficha.py`, `curation/achados.py` |
| Achado com "dente não identificado" **não pode** informar dentes | `curation/achados.py` |
| Achado do tipo "Outro" **exige** descrição | `curation/achados.py` |
| Imagem com achados registrados **não pode** ser marcada como "sem alterações" | `curation/ficha.py` |
| Os resumos `dentes` e `alteracoes_observadas` da ficha **são calculados** a partir dos achados (o usuário não os define em separado) | `curation/ficha.py` (`_sincronizar_achados`) |
| Termos do vocabulário ligados à ficha precisam existir | `curation/ficha.py` |
| **Achados e termos numa lista só** (08/11/2026): o achado de cada marcação vem de uma única lista (achados padronizados + termos do vocabulário marcados "nas curadorias"); escolher um termo liga a ficha a ele (e é isso que faz a imagem aparecer na Pesquisa avançada); tirar a marcação desliga. "Outros" acrescenta um termo novo e o curador escolhe se ele aparece na Pesquisa avançada (`na_busca`) e nas próximas curadorias (`nas_curadorias`); dá para mudar depois na tela Vocabulário. Só curador e administrador acrescentam termos | `curation/ficha.py`, `vocabulario_router.py`, `busca_termos.py` |
| **Definição de cada termo** (22/11/2026, pedido do vídeo): curador e administrador escrevem a definição do termo na tela Vocabulário, **sempre com a fonte** (o servidor recusa definição sem fonte; apagar a definição apaga a fonte). Por direito autoral (Lei 9.610/98), a fonte é o DeCS (BIREME/OPAS, com a menção da edição) ou o texto do próprio curador. Qualquer pessoa logada vê a definição no **"?"** de cada marcação do visualizador; o termo é achado pelo nome ou por um sinônimo; termo inativo ou sem definição recebe o mesmo aviso | `vocabulario_router.py` |
| **Informações adicionais e anexos** (08/11/2026): na caixa "Achados" o curador pode ligar um texto livre e anexar imagens (JPEG, PNG ou WebP; até 10 por ficha, 10 MB cada; o servidor regrava a imagem sem metadados). **Não entram na Pesquisa avançada**; só aparecem para quem abre a imagem curada (ícone de clipe), e só de ficha aprovada. Acrescenta e remove quem pode editar a ficha | `anexos_curadoria.py`, `curation/ficha.py` |
| Uma imagem tem **no máximo uma** ficha; imagem desativada não recebe ficha | `curation/ficha.py` |
| Limites de tamanho de textos e listas | `app/core/limites.py` (ver `SEGURANCA.md`, seção 2.1) |

### 1.1 Vocabulário, busca e relatórios (01/11/2026)

- **O que entra na busca:** só fichas **aprovadas** com a imagem **ativa**. O Vocabulário mostra, para cada termo:
  - quantas fichas estão ligadas (em qualquer situação);
  - quantas delas já estão aprovadas;
  - quantas imagens a busca devolve, pela mesma regra da Pesquisa avançada. Esse número inclui o nome ou sinônimo escrito no texto da ficha.

  Uma ficha ligada mas ainda pendente aparece com o aviso "ainda não aprovada".
- **Região anatômica padrão:** se o curador não escolher a região de um achado, vale a região padrão do tipo de achado (`REGIAO_PADRAO_POR_ACHADO` em `backend/app/modules/achados.py`). Exemplos:
  - perdas ósseas, cálculo e alargamento do ligamento → Periodonto;
  - lesão periapical → Região periapical;
  - cáries, restaurações e coroa → Coroa;
  - reabsorções e fratura radicular → Raiz;
  - alteração do seio maxilar → Seio maxilar.

  A escolha do curador sempre prevalece. A busca por região também acha as fichas antigas pelo mesmo mapa.
- **Regiões que a imagem mostra:** a ficha tem o campo "Regiões que a imagem mostra" (`curations.regioes_imagem`), separado das regiões dos achados. **Desde 22/11/2026 ele não aparece mais na tela da Curadoria** (decisão do Luciano): o curador não marca nem desmarca; o campo é preenchido sozinho pelo padrão do tipo de exame.
  - Panorâmica e tomografia já vêm com as regiões do exame (`REGIOES_PADRAO_POR_EXAME`). Panorâmica: maxila, mandíbula, osso alveolar, canal mandibular, seio maxilar e ATM. Tomografia: maxila, mandíbula e osso alveolar, porque o campo de visão varia.
  - Periapical, interproximal e oclusal começam vazias. Senão, toda periapical "teria" coroa e raiz, e o filtro não separaria nada.
  - Ficha antiga, sem o campo: a busca usa o padrão do tipo de exame.
  - O filtro "Região anatômica" da Pesquisa avançada e o termo `regiao:` usam a mesma regra: achado na região, região padrão do achado ou região que a imagem mostra.
- **Termo inativo:** um termo desativado no Vocabulário sai da busca. O termo `vocab:` responde 422 ("está inativo"), a busca por texto ignora os seus sinônimos e a contagem "na busca" fica 0. As ligações com as fichas continuam guardadas.
- **Curadoria × Busca:** o teste `tests/test_curadoria_x_busca.py` confere duas coisas: que as listas da Curadoria (achados, regiões, erros técnicos e grupos) são as mesmas da Busca e do servidor, e que cada valor gravado é encontrado pela `/search`.
- **Relatório "Fichas por achado":** conta as **alterações observadas** marcadas na Curadoria. O antigo campo "achado principal" não é mais preenchido. Uma ficha com vários achados conta em cada um deles.
- **"Dificuldade" removida do relatório:** a Curadoria não tem campo para preenchê-la, então o cartão mostrava sempre vazio. Se um dia for necessária, deve entrar primeiro como campo da ficha e filtro da busca.

### 1.2 Envio da prancha por e-mail (01/11/2026)

- **Confirmação antes de enviar:** a tela mostra o e-mail do destinatário. O próprio e-mail aparece **completo**; o de outra pessoa aparece **mascarado** (`g•••o@hotmail.com`), com o domínio inteiro para conferir erros de digitação. A regra geral do sistema é que nenhuma tela mostra o e-mail completo de outro usuário (`test_exposicao_de_dados.py`). A tela mostra também o que vai anexado (1 PDF, N imagens, F folhas). O envio só sai depois de clicar em **Confirmar envio**. O botão fica desabilitado durante o envio, para não mandar duas vezes.
- **Para quem (mudou em 08/11/2026, etapa E — decisão do Luciano):**
  - **para o próprio e-mail**: vai o **PDF anexado**, como antes (`prancha_enviada_email`);
  - **para outras pessoas**: **qualquer perfil** escolhe **qualquer usuário cadastrado e ativo**, pelo nome ou pelo e-mail (busca a partir de 3 letras; e-mail mascarado), ou um dos próprios grupos. Vai **só um link que exige login** — a imagem não sai do sistema. O recado de quem enviou fica só dentro do Radix, não vai no e-mail. Quem recebe abre em **Pranchas recebidas**; a prancha é montada na hora, só com as imagens que continuam aprovadas (`prancha_enviada_link`, `prancha_recebida_aberta`). Até 30 pessoas por envio.

  Nunca há e-mail digitado livre para fora do sistema.
- **Botão único "Enviar" (04/12/2026, decisão do Luciano — fim da duplicidade):** "Enviar por e-mail", "Compartilhar" e "Enviar para pessoas ou grupos" viraram **um só botão "Enviar"**, com duas partes:
  - **Para o meu e-mail:** esta imagem (ou as selecionadas, em Minhas imagens) e a **prancha em PDF**. Na janela da prancha, o e-mail vai **só para a própria pessoa**: a opção "para outras pessoas (link)" saiu de lá.
  - **Para outra pessoa do Rádix:** na tela de uma imagem, o formulário de compartilhar (pessoa, recado, permitir resposta, convite de cadastro, desfazer). No Banco de imagens e em Minhas imagens, as **selecionadas** para pessoas e, para quem cria grupos, grupos.
  - Na **grade** (várias imagens lado a lado), "outra pessoa" fica no quadro de cada imagem, para não haver dúvida sobre qual imagem vai.
  - O servidor não mudou: as regras, os limites e a auditoria de cada envio continuam os mesmos. A rota `/prancha/enviar` continua existindo e **Pranchas recebidas** continua mostrando as que já chegaram, mas a tela não oferece mais esse caminho.
- **Escolhas em todas as saídas (baixar, imprimir, e-mail):** 1, 2 ou 3 imagens por folha; **quais dados** vão ao lado da imagem (tipo e qualidade, região/dentes, achados, descrição didática, lista de marcadores); e se os marcadores aparecem **sobre** a imagem. Formato: PDF ou imagem (PNG).
- **Provável erro de digitação:** domínios como `hotmai.com` ou `gmial.com` geram o aviso "você quis dizer …?". A lista fica em `app/core/email_digitacao.py` e `lib/emailDigitacao.ts`, e um teste confere que as duas são iguais. O aviso aparece:
  - no cadastro;
  - na criação de usuário;
  - na lista de usuários, para cadastros que já existem;
  - na confirmação da prancha.

  Ele só avisa, **não bloqueia**, porque o domínio pode existir. A correção de um cadastro é feita pelo administrador.

### 1.3 Erro técnico × tipo de exame (01/11/2026)

- A API aceita só os erros técnicos do tipo de exame da ficha. A regra é a mesma da tela: `ERROS_POR_EXAME` em `app/modules/achados.py` e `errosParaTipo` em `lib/errosTecnicos.ts`, e um teste confere as duas.
  - Periapical, interproximal e oclusal aceitam os erros gerais.
  - A panorâmica aceita os gerais, menos o corte de cone, e mais os erros próprios da panorâmica.
  - A tomografia aceita só os erros de tomografia.
  - Os valores antigos (legado) continuam válidos nos exames intraorais e na panorâmica.
- Erro incompatível recebe **422** com a mensagem "O erro técnico … não se aplica a …". Vale para o POST, para o PATCH do erro e para a lista completa no PATCH da ficha. Nunca há "sucesso sem salvar".
- Ao trocar o tipo de exame na Curadoria, os erros que não valem para o novo tipo saem da ficha.
- O mesmo erro técnico não pode ser registrado duas vezes na mesma ficha: a API responde **409**.

### 1.4 Contagens de imagens em cada tela (01/11/2026)

As telas contam coisas diferentes, de propósito, e cada uma explica o seu número:

| Tela | O que conta |
|---|---|
| Relatórios: "Imagens" | **Todas** as imagens ativas, em qualquer situação (`contar_imagens_por_situacao`). |
| Imagens recebidas: "Aguardando curadoria" | Sem ficha, pendentes e em análise. O detalhe separa quantas ainda **esperam o recorte da moldura** (`aguarda_recorte`). |
| Curadoria: "Imagem X de Y" | Só imagens **sem ficha e já sem moldura** (recortada ou sem borda). A dica ao passar o mouse informa quantas esperam o recorte (`aguardando_recorte` em `/curation/pending`). |
| Início e Painel administrativo: "Aguardando segunda opinião" | O número grande conta as **imagens nessa situação**. Embaixo, "Pedidos em aberto" conta os **pedidos** de segunda opinião ainda sem decisão final (solicitados ou já respondidos), e quantos deles são de **imagens aprovadas** — a imagem aprovada que recebe pedido continua aprovada, por isso não entra no número grande. Os pedidos são uma informação à parte e não entram na soma da conferência (`segunda_opiniao_pedidos` em `/admin/stats`; decisão D12, 07/12/2026). |

### 1.6 Imagens recebidas por perfil (01/11/2026)

- **Curador, administrador e suporte:** veem a lista de todas as imagens recebidas.
- **Professor:** vê só as imagens DICOM que **ele mesmo enviou**. Desde 08/11/2026 quem enviou fica na coluna `orthanc_references.enviado_por_id` (antes, só no registro de auditoria `upload_imagem`). É o princípio do mínimo necessário (LGPD), decidido pelo Luciano no QA com perfil professor.
- Nenhum desses perfis vê, pela lista, imagens ainda não aprovadas: a prévia continua bloqueada.

### 1.11 Termos de Uso e Política de Privacidade (10/11/2026)

- Documentos: **Termos de Uso** (gerais), um **Anexo por perfil** (estudante, professor, curador, pesquisador, suporte, administrador) e a **Política de Privacidade**. Textos em `backend/app/termos_texto/`; responsável e controlador: Luciano de Matos Neto (pessoa física); canal do titular: privacidade@radiximago.com.br.
- **Aceite obrigatório** no primeiro acesso, a cada **nova versão** e quando o **perfil muda** (o anexo muda). A caixa "Li e concordo" só libera depois de rolar os textos até o fim. Sem o aceite, o servidor recusa tudo (403 `termos_uso_pendentes`), menos os próprios termos, o termo de ciência, `/auth/me` e `/auth/logout`. "Não aceito" encerra a sessão.
- Cada aceite fica em `aceites_termos_uso` com versão, perfil, data e o resumo SHA-256 do texto exato aceito, e na auditoria.
- Os textos ficam **sempre disponíveis, também sem login**, em `/termos` (link no rodapé do login e no menu do usuário), com impressão em PDF.
- Nova versão: alterar os textos, `TERMOS_VERSAO`, `TERMOS_VIGENCIA` e `TERMOS_MUDANCAS` em `termos_uso.py`.

### 1.10 Termo de ciência após o login (10/11/2026)

- A **cada login** (cada sessão nova), depois da senha e do segundo fator, a pessoa marca: *"Estou ciente de que as imagens são usadas exclusivamente para ensino e pesquisa e não têm validade para diagnóstico."*
- **Sem o aceite, não entra:** o servidor responde 403 (`termo_ciencia_pendente`) a tudo, menos ao próprio termo, a `/auth/me` e a `/auth/logout`. "Não aceito" encerra a sessão e volta ao login.
- O aceite fica na sessão (data e versão do texto) e na auditoria. Se o texto mudar, a versão (`TERMO_CIENCIA_VERSAO`, em `termo_ciencia.py`) é trocada.
- **As telas só pedem dados depois do aceite** (07/12/2026, decisão D11). O `/auth/me` informa o que falta aceitar (`termos_uso_pendentes`, `termo_ciencia_pendente`). Enquanto faltar um aceite, as telas, o menu, a barra do topo e o envio do convite pendente **não fazem pedido nenhum** além dessa pergunta e dos próprios termos. Antes, cada tela pedia os seus dados logo depois do login, o servidor recusava (403) e cada recusa virava uma linha "Acesso negado" na Auditoria, a cada login de toda pessoa. A regra continua sendo do servidor: sem o aceite ele recusa tudo. Uma recusa `termo_ciencia_pendente` ou `termos_uso_pendentes` na Auditoria passa a indicar um pedido feito **fora das telas** (ou uma tela desatualizada), e merece atenção. Peças: `frontend/src/lib/sessao.ts` e `lib/useVerificarSessao.ts`; teste `telas/termo-antes-dos-dados.test.tsx`.

### 1.9 Envio de imagens por todos os perfis e foto pelo celular (08 e 10/11/2026)

**Quem envia e para onde** (decisões do Luciano, 08/11/2026, mantidas em 10/11):

| Perfil | Destinos | Como |
|---|---|---|
| Estudante | **Só para mim** (Minhas imagens) ou **Enviar para análise** de UM professor ou curador | só pela **foto** (o envio de DICOM bruto continua restrito à equipe) |
| Professor, curador, administrador | **Fila de curadoria** ou **Só para mim** | arquivo DICOM ou foto |
| Pesquisador, suporte | não enviam | — |

- Quem analisa (professor ou curador escolhido) coloca na fila de curadoria ou devolve com recado. **Só o curador publica** no banco geral, aprovando a ficha.
- Imagem ainda não aprovada é vista só pelo **dono**, por **quem foi escolhido para analisar**, pela **curadoria** (se estiver na fila) e pelo administrador. Qualquer outra pessoa recebe "não encontrada" (404), sem saber que ela existe (`visivel_para`).
- O dono pode **retirar** a própria imagem enquanto ela está "só para mim" **ou em análise** (desde 10/11/2026). Depois que entra na fila de curadoria, não.
- **Aviso com aceite (22/11/2026):** ao entrar em Enviar imagem, a pessoa lê que a imagem não tem finalidade diagnóstica e que a original deve ser anexada ao prontuário do paciente conforme o protocolo da instituição, e marca **Estou ciente**. Sem isso a tela não libera o envio. O aceite fica na auditoria (`aviso_envio_ciente`, com a versão `AVISO_ENVIO_VERSAO`).
- **Arquivar (desde 18/11/2026):** curador ou administrador pode **arquivar** uma ficha **aprovada**, com motivo obrigatório. A imagem sai da pesquisa, do visualizador dos estudantes, das pranchas, dos compartilhamentos e dos grupos (toda liberação exige ficha aprovada), mas **nada é apagado**. **Desarquivar** devolve a ficha a "aprovada". Ficha arquivada não pode ser aprovada nem descartada direto; para corrigir, reabre-se para edição. Fica no histórico e na auditoria (`arquivamento`, `desarquivamento`).
- **Tomografia (exame em volume, desde 18/11/2026):** os cortes da mesma série entram na fila como **um item só** (o primeiro corte que chegou, com o selo "TC · N cortes"). A ficha, a aprovação e a pesquisa valem para o **exame inteiro**, e o visualizador abre todos os cortes. O aviso de texto na imagem considera **todos os cortes** (pior caso). Cortes não são girados nem recortados um a um (desalinharia o volume). Radiografias, inclusive séries de periapicais, continuam uma imagem por item.
  - O agrupamento vale também para **Imagens recebidas**, **Minhas imagens**, **Para analisar** e as **contagens dos painéis** (um exame conta uma vez). Retirar, desativar/reativar, mandar para análise, colocar na fila ou devolver valem para **todos os cortes** do exame.
  - **Cortes enviados por pessoas diferentes (28/12/2026, RDX-184):** se a mesma tomografia tem cortes de mais de uma pessoa, cada uma retira ou manda para análise só os cortes dela; quem analisa decide só o pedido daquela pessoa. O corte de outra pessoa não esconde o exame nas listas nem na fila. A fila mostra o corte que já tem a ficha ou, sem ficha, o primeiro que chegou à fila. Desativar e reativar (administrador e suporte) continuam valendo para o exame inteiro. **Guardar em Minhas imagens** e **Enviar ao curador** levam todos os cortes do professor, menos os que estão em análise e os que já têm outra ficha. Exceção: se o primeiro corte da fila tem um rascunho que o professor ainda não enviou, o exame espera fora da fila até ele enviar ou guardar, mesmo com cortes de outra pessoa, para não nascer uma segunda ficha. O curador não assume esse rascunho; o administrador pode (`orthanc_references.py`: `propagar_ao_exame`, `filtro_exame_unico`)
  - **Lista de marcação do professor (30/12/2026, RDX-189):** a tomografia é um item só: o corte que já tem o rascunho dele ou, sem rascunho, o primeiro que chegou. Ela sai da lista quando a sugestão é enviada. Se houver dois rascunhos no mesmo exame, feitos antes desta regra, os dois continuam na lista, para nenhum trabalho sumir.

**Foto do negatoscópio pelo celular — Fase 1 (10/11/2026, `docs/ESPECIFICACAO_FASE1_FOTO_CELULAR.md`):**

- Toda foto (JPG, PNG) entra **só** por `/envios/foto`. O envio comum (`/envios`) aceita **só DICOM**: não há atalho que pule as regras abaixo.
- **Janela de 5 minutos:** ao tocar em "Enviar foto da radiografia", o servidor abre uma janela e devolve um comprovante de **uso único** e a hora de término pelo **relógio do servidor** (mudar a hora do celular não muda nada). O envio precisa chegar até o término **mais 30 segundos** de folga para rede lenta. Depois disso: recusado (410), "O tempo para enviar acabou. Comece de novo." Abrir uma nova janela cancela a anterior (uma por conta). Comprovante já usado, de outra pessoa ou cancelado é recusado. Se a foto for recusada por problema do **arquivo**, a janela volta a valer dentro do tempo que resta. Valores em `FOTO_JANELA_MINUTOS` e `FOTO_JANELA_TOLERANCIA_SEGUNDOS` (`.env`).
- **No celular:** girar, recortar e **tarja** gravada nos pixels; a foto é reduzida (lado maior até 2048 px) e regravada em JPEG, o que descarta os dados do celular. A versão sem tarja não sai do aparelho.
- **Confirmação obrigatória:** "Confirmo que a imagem não mostra dados que identifiquem o paciente." Sem ela, o servidor recusa (422).
- **No servidor:** confere o tipo real pelos primeiros bytes; até **10 MB** (`FOTO_TAMANHO_MAX_MB`) e 40 megapixels; reconstrói a imagem, converte em tons de cinza e monta um DICOM **Secondary Capture**, modalidade **OT**, sem escala (`PixelSpacing`) e sem nenhum dado do usuário. O **texto gravado na foto é procurado e tarjado antes** de qualquer gravação no Orthanc; depois segue o caminho de sempre (anonimização, leitura de texto, recorte da moldura, registro).
- A ficha de uma foto nasce com **modalidade OT**. A foto não tem escala real: nenhuma medida em milímetros vale para ela.
- O destinatário é **reconferido no envio** (precisa continuar professor ou curador ativo).
- Foto de exame de **paciente real** só depois da aprovação do CEP e do checklist de dados reais (a tela avisa).

### 1.7 Proteção das contas de administrador (01/11/2026)

- Ninguém **bloqueia** nem **exclui a própria conta**. A API responde 422, e na tela a própria linha mostra "(você)" no lugar de Bloquear, Encerrar acessos e Excluir.
- Ninguém bloqueia nem exclui o **último administrador ativo**: a API responde 409 "Cadastre outro administrador antes".
- **Bloquear** e **Encerrar acessos** pedem confirmação, que diz quem será afetado e o que acontece. **Excluir** já tinha uma janela própria de confirmação. "Encerrar acessos de todos" também pede confirmação. Tudo fica na Auditoria.

### 1.8 Pedido de acesso de quem já tem conta (01/11/2026, M2)

- Quem preenche o cadastro (de pessoa ou de instituição) com um e-mail que já tem conta, ou pedido em análise, vê a mesma resposta de sempre. A dona do e-mail recebe um aviso, com o nome do cadastro dela e sem nada do que foi escrito no formulário (RDX-252, 30/12/2026). Se o e-mail falha, a resposta também é igual para todos. "Esqueci a senha" responde antes de falar com o servidor de e-mail.
- Um pedido feito antes de a conta existir e confirmado depois, com a conta já ativa, **não vai para a fila**: fica "rejeitado" com o motivo "Este e-mail já tem conta" (auditoria `solicitacao_duplicada_descartada`). A pessoa recebe a orientação de entrar com a conta existente ou usar "Esqueci a senha".
- Na tela Usuários, um pedido pendente cujo e-mail já tem conta mostra "Este e-mail já tem conta (perfil)", e o botão **Aprovar** fica desligado. Aprovar criaria uma conta duplicada ou trocaria o perfil por esse caminho. Para mudar o perfil, edite a conta existente.

### 1.12 Dentição, decíduos, odontograma de situação e estruturas fora dos dentes (23/11/2026)

- **Dentição** (decídua, mista ou permanente) vale em **todos os tipos** de exame. É opcional.
- Os **dentes decíduos** (notação FDI 51–55, 61–65, 71–75, 81–85) valem em todos os tipos: na ficha, nos achados, na segunda opinião e na pesquisa (inclusive nos filtros de arcada, lado e quadrante). Eles aparecem na tela com dentição **mista** ou **decídua**.
- Dente decíduo **não combina** com dentição **permanente**: o servidor recusa (422). Na tela, trocar para "Permanente" tira os decíduos da ficha e do odontograma.
- **Odontograma de situação** (só na tela da **panorâmica**): o curador clica no dente e escolhe como ele está (ausente, incluso/impactado, cárie, restaurado, tratamento endodôntico, implante, prótese, supranumerário). Um dente pode ter mais de uma situação. Situação repetida e dente sem situação são limpos; dente fora da notação FDI é recusado (422).
- **Estruturas e achados fora dos dentes** (seios maxilares, ATM/côndilos, canal mandibular, perda óssea generalizada, ateroma carotídeo, sialolito, tonsilolito, processo estiloide alongado, lesão óssea radiolúcida ou radiopaca): **só na panorâmica**. Em outro tipo de exame o servidor recusa (422); lista vazia sempre pode (limpar).
- Pesquisa: filtros `denticao`, `situacao_dente` (algum dente com aquela situação) e `estrutura`, só sobre fichas aprovadas, como os demais. Na tela da Pesquisa avançada são três listas, e o odontograma da busca mostra os decíduos ao clicar em **Decíduos (51–85)**.
- O dente de cada **achado** também pode ser decíduo quando a dentição da ficha é mista ou decídua.
- São dados da **imagem anonimizada**, não do paciente: nada identifica a pessoa.

### 1.13 Reconstrução panorâmica da tomografia (23/11/2026)

- Serve para **visualizar e ensinar** (decisão do Luciano). A panorâmica reconstruída e os cortes transversais viram **séries novas no mesmo estudo** da tomografia. Elas não entram na fila da curadoria nem na pesquisa como radiografia, e a sincronização com o Orthanc não as importa.
- **Quem gera:** curador ou administrador. **Quem vê:** quem já pode ver a tomografia, pela mesma regra do estudo no visualizador.
- **Na Estação de trabalho (04/12/2026):** os pontos são clicados direto no axial da Estação. **Qualquer perfil** que pode abrir a tomografia gera a panorâmica e os cortes **na própria pasta pessoal** (só a pessoa vê; `pasta_panoramica`); **publicar no estudo** continua só para curador e administrador, com as mesmas regras desta seção.
- **Só tomografia:** modalidade CT com pelo menos 10 cortes axiais, do mesmo tamanho e igualmente espaçados, em arquivos de um quadro. O que não serve é recusado com uma explicação (422).
- **Parâmetros:** de 3 a 60 pontos dentro do corte axial; faixa da panorâmica de 0,5 a 40 mm; intervalo entre cortes de 0,2 a 10 mm; largura do corte de 5 a 80 mm.
- **Proteção do servidor:**
  - uma reconstrução por vez (a segunda recebe 409 "há outra reconstrução em andamento");
  - o volume é lido corte a corte, guardando só a região da arcada;
  - limite de 250 milhões de voxels.
- A tomografia original **não muda**. Cada reconstrução fica na auditoria (`reconstrucao_panoramica`).
- Com mais de uma reconstrução, abre primeiro a que o curador escolheu. Sem escolha: a que tem o canal marcado, depois a de curva em formato de arco, depois a mais recente. É só a ordem de abrir, não uma avaliação clínica.
- **Canal mandibular (23/11/2026, decisões do Luciano):**
  - o curador marca o trajeto do canal **na panorâmica reconstruída**: de 1 a 2 traçados (os dois lados), cada um com 2 a 60 pontos dentro da imagem;
  - o canal aparece **desenhado em séries novas**, em cor (RGB), no mesmo estudo: "Panorâmica com canal" (traço amarelo no 1º traçado, ciano no 2º) e "Cortes com canal" (marca na **altura** do canal em cada corte, sobre a faixa da panorâmica);
  - **limite declarado:** a panorâmica é a média de uma faixa, então mostra a altura do canal ao longo da arcada, mas não a posição vestibulolingual dele. A marca do corte indica só a altura;
  - a reconstrução original não muda. Marcar de novo gera séries novas, e a mais nova vale no visualizador. O último trajeto fica registrado na reconstrução. Auditoria: `marcacao_canal_mandibular`;
  - material de ensino, **não diagnóstico** e não serve para planejar implante.

### 1.14 Origem da região anatômica do achado (30/11/2026, VTRI)

- Cada achado guarda **de onde veio a região**: `curador` (o curador escolheu ou confirmou) ou `sugerida` (o sistema deduziu do tipo de achado, `REGIAO_PADRAO_POR_ACHADO`). Sem região, a origem fica vazia.
- Na ficha, a região sugerida aparece com o botão **"sugerida · confirmar"**. Confirmar, ou escolher outra na lista, torna a região uma afirmação do curador. Salvar a ficha sem confirmar **não** transforma a sugestão em afirmação.
- Trocar o tipo do achado atualiza só a região sugerida; a escolhida pelo curador nunca é trocada pelo sistema.
- **Busca:** a região continua achando as duas (nada some para o estudante). Com **"Só regiões confirmadas pelo curador"** (`regiao_confirmada=true`), entram só os achados com região do curador e as regiões marcadas por ele em "Regiões da imagem"; ficam de fora as deduzidas (do achado, das fichas antigas e do tipo de exame).
- **Achados que já existiam** (migração `c3e5a7b9d1f2`): região igual à padrão do achado ficou `sugerida` (pode ter sido deduzida); região diferente da padrão ficou `curador` (só o curador poderia ter escolhido).
- Para a dissertação: rastreabilidade da proveniência do dado, separando a afirmação do especialista da inferência automática.
- Testes: `backend/tests/test_origem_regiao_achado.py`, `frontend/testes/fichaCuradoria.teste.ts`, telas `coluna-ficha` e `pesquisa`.

### 1.15 Convite para quem ainda não tem cadastro (05/12/2026, Documento Mestre 8.2 e 8.3)

| Regra | Onde |
|---|---|
| Quem compartilha gera um convite para imagens **aprovadas e ativas** (até 50); o link aparece uma única vez e leva **só ao cadastro** — não há rota que devolva imagem, DICOM ou curadoria a partir do código | `convites_router.py` |
| Validade de **7 dias**, uso único, revogável a qualquer momento; o código é guardado só como resumo SHA-256 | `convites.py` |
| Aceitar o convite (depois do cadastro e do login) **não dá acesso**: quem convidou vê o nome de quem aceitou e **autoriza**; só então as imagens vão para "Compartilhadas comigo" | `convites_router.py` |
| Respostas iguais para código errado, vencido, revogado ou já usado; quem convidou não aceita o próprio convite | `convites_router.py` |
| Auditoria: `convite_criado`, `convite_aceito`, `convite_compartilhado`, `convite_revogado` | `docs/REGISTROS.md` |

### 1.5 Acesso negado (01/11/2026)

Toda tela restrita leva à mesma página `/acesso-negado?de=<página>`. Ela mostra a página pedida e o "erro 403", e o botão volta para o início **do perfil**. Antes, `/usuarios` ia para o login e o botão levava ao painel do administrador.

## 2. Fluxo da ficha (estados permitidos)

```
pendente ─┐
          ├─(editar)→ em_analise ─┬─ aprovar ──→ aprovada   (final)
          │                       ├─ descartar → descartada (final)
          │                       └─ pedir 2ª opinião → segunda_opiniao ─┬─ aprovar → aprovada
          │                                                              └─ descartar → descartada
aprovada ── pedir 2ª opinião (continua aprovada e na Pesquisa) ─┬─ manter → aprovada
                                                                └─ arquivar → arquivada
```

| Regra | Onde |
|---|---|
| Só se edita ficha **pendente** ou **em análise** | `curation/common.py` (`STATUS_EDITAVEIS`) |
| **Aprovar exige "anonimização validada"** marcada pelo curador (LGPD) | `curation/common.py` (`_executar_aprovacao`) |
| **Aprovar exige os campos mínimos preenchidos, que dependem do modo de curadoria** (`modo_curadoria`). **Os dois modos** exigem tipo de radiografia e localização (dente ou região; desde 22/11/2026, como a região só vem do padrão de panorâmica e tomografia, nas outras radiografias o curador marca os dentes — na oclusal, a arcada `maxila`/`mandíbula` conta como região). **Modo `completa`** exige, além disso, achado, qualidade técnica e descrição didática (curadoria cheia). **Modo `metadados`** (caminho leve "só anonimização + região", 15/12/2026, pedido do Luciano) **não** exige achado, qualidade nem descrição; em troca exige **idade (faixa etária)** e **gênero**, que ajudam a busca — a imagem entra na Pesquisa por tipo/região/dente, sem patologia curada. Faltando algum, o servidor recusa (422) e registra a tentativa na auditoria; o botão da tela não é a única barreira (02/11/2026) | `curation/common.py` (`_campos_minimos_faltando`) |
| **Só administrador e curador gravam na curadoria** (editar ficha, achados, aprovar, descartar, segunda opinião, voz, macros, vocabulário). O **suporte só lê** (02/11/2026) | `auth.py` (`PERFIS_CURADORIA_ESCRITA`) |
| Descartar exige justificativa | `curation/common.py` |
| **Marcar a lesão no corte da tomografia** (23/11/2026, decisão do Luciano: "opção 1"): na tomografia, o modo de marcação mostra um corte de cada vez. O curador escolhe o plano (axial, sagital ou coronal) e passa os cortes com a barra, a roda do mouse ou as setas. Depois desenha como nas radiografias (oval, retângulo ou seta). Cada marcação guarda o **plano e o número do corte** (`plano`/`corte`, sempre juntos), e a tela mostra só as marcações do corte aberto. A lista "Marcações do exame" leva a cada uma. A imagem do corte vem de `GET /reconstrucao/{ref}/plano.png`, em pixels quadrados (mm), com o alto da cabeça em cima no sagital e no coronal. Para isso, o servidor guarda na memória o volume do último exame em 8 bits. As telas que desenham sobre a miniatura (Pesquisa, Minhas imagens etc.) não mostram as marcações de tomografia, porque elas ficam num corte. A pintura (segmentação) nos cortes chegou em 24/11/2026: veja abaixo | `reconstrucao/fonte.py`, `reconstrucao/router.py`, `curation/schemas.py`, `MarcadorTomografia.tsx` |
| **Ferramentas da curadoria de tomografia** (24/11/2026, pedido do Luciano: recursos dos melhores sistemas, práticos para ensino e pesquisa e prontos para a IA): roda/setas passam 1 corte, PageUp/PageDown 10, Home/End vão ao primeiro e ao último; cada plano mostra quantas marcações tem. Atalhos (24/11/2026), com a imagem em foco (basta clicar nela): A, S e C trocam o plano; R liga a régua; G liga o ângulo. **Três planos** (24/11/2026, recurso 7; botão ou T): axial, sagital e coronal lado a lado, com um cursor 3D comum. Cada quadro mostra o corte que passa pelo cursor, com uma cruz amarela; clicar num ponto leva os outros planos e o corte aberto ao mesmo lugar, e o duplo clique faz daquele quadro o plano principal, onde se marca. Zoom (botões ou Ctrl + roda), deslocar (botão do meio), brilho/contraste (botão direito) e inverter mudam **só a tela**: as marcações continuam nas mesmas coordenadas e só o botão esquerdo desenha. **Régua (mm) e ângulo (graus)** no corte: ficam só na tela, no corte em que foram feitas, e **não entram na ficha**; a medida depende do tamanho do pixel que o exame declara. **Exportar marcações (JSON)**: baixa as marcações do exame em mm (centro, largura, altura, inclinação, início/fim da seta, plano, corte e posição do corte), num formato aberto (`radix-imago/marcacoes-tomografia`, versão 1) para pesquisa e para treinar ou avaliar IA no futuro. Leva só a referência interna do exame anonimizado; **não é laudo**. **Medida duvidosa** (24/11/2026, decisão do Luciano, opção A): quando o exame declara um campo maior que 35 cm (maior que uma cabeça, como nas 2 tomografias da base pública, com pixel de 1 mm), a tela de marcação avisa que os milímetros da régua só servem para comparar dentro do exame (os ângulos continuam valendo), e a exportação leva `medida_duvidosa: true` | `MarcadorTomografia.tsx`, `MedidasTomografia.tsx`, `lib/tomografia.ts`, `MarcadorAchado.tsx` |
| **Continuar a ficha em andamento** (23/11/2026, pedido do Luciano): abrir uma imagem já cria a ficha "em análise". A fila da Curadoria mostra também as fichas **pendentes ou em análise do próprio curador**, marcadas como "em andamento", e elas contam na modalidade. Abrir de novo devolve a mesma ficha. As fichas em andamento de outro curador continuam fora da fila dele | `curation/consultas.py`, `curation/ficha.py` |
| **Panorâmica e canal para quem estuda** (24/11/2026, pedido do Luciano, recurso 5): na tela da imagem aprovada, a seção "Panorâmica reconstruída e cortes transversais" aparece quando o curador gerou uma reconstrução da tomografia. A panorâmica mostra uma linha amarela no corte aberto, e clicar nela abre o corte transversal daquele ponto (a mesma regra do servidor). Barra, roda e setas passam os cortes. "Mostrar canal mandibular", quando o curador marcou o canal, troca as imagens pelas versões com o canal desenhado, com o aviso de que os cortes mostram só a altura do canal. Havendo mais de uma reconstrução, o usuário escolhe qual. Rotas `GET /search/{ficha}/tomografia/reconstrucoes` (sem dizer quem gerou) e `.../reconstrucoes/{rec}/imagem.png?tipo=panoramica|corte&n=&canal=`, com a mesma regra de ouro do /search | `search_router.py`, `ReconstrucoesTomografia.tsx` |
| **Tomografia curada para quem estuda: lesões marcadas, régua e ângulo** (24/11/2026, pedido do Luciano): na tela da imagem aprovada (`/visualizar/[id]`), abaixo do visualizador, a seção "Lesões deste exame" lista as marcações do curador que têm plano e corte. Ela abre na primeira lesão, e cada lesão leva ao corte dela, com a marcação desenhada. Planos (botões ou A/S/C), barra, roda, setas, PageUp/PageDown e Home/End passam os cortes; há miniatura localizadora, régua (mm) e ângulo (graus), só na tela, e o aviso de medida duvidosa. O corte vem de `GET /search/{ficha}/tomografia/plano.png` e a geometria de `GET /search/{ficha}/tomografia/geometria`, com a **mesma regra de ouro do /search**: ficha aprovada, imagem ativa e qualquer usuário logado. Ficha não aprovada ou imagem desativada: 404; imagem que não é tomografia: 422 (a seção não aparece). **Modo desafio** (24/11/2026): as marcações e a lista somem, e a tela abre no axial do meio. O estudante passa os cortes e clica onde acha que está cada lesão, em qualquer plano, com no máximo lesões + 2 palpites. "Revelar resposta" mostra as marcações e quantas ele encontrou: o palpite e a lesão são levados ao mesmo espaço 3D em mm, e acerta quem cai dentro da lesão (metade do maior lado da marcação) ou a até 5 mm dela; na seta, vale a ponta. **Resultados para a pesquisa** (24/11/2026, decisão do Luciano: "inserir no sistema, mas não rodar até conseguirmos o TCLE"): ao revelar, a tela envia ao servidor **só as contagens** (total de lesões, encontradas, palpites), sem as coordenadas dos cliques (`POST /desafio/{ficha}/resultado`). O servidor só **guarda** com duas travas abertas: `DESAFIO_REGISTRO_ATIVO=true` **e** `TCLE_PESQUISA_VERSAO` configurada, com o estudante tendo **aceitado essa versão** do TCLE sem revogar (`/desafio/consentimento`: ver, aceitar, revogar; aceitar e revogar ficam na auditoria). Faltando qualquer uma, descarta e diz o motivo. **Padrão: desligado**; a tela de aceite do TCLE será feita quando o texto for aprovado pelo comitê de ética. Apagar o usuário ou a ficha apaga os resultados. **Medidas e pintura do curador** (24/11/2026): no corte aberto aparecem as medidas gravadas na ficha (régua e ângulo, com o valor calculado pela geometria, na lista "Medidas do curador neste corte") e as estruturas que o curador pintou naquele corte (`GET /segmentacoes/ficha/{id}`, ficha aprovada), com a caixa "Mostrar pintura do curador". No modo desafio, as duas só aparecem depois de revelar a resposta | `search_router.py`, `LeituraTomografia.tsx`, `LocalizadorTomografia.tsx` |
| **Pintar a lesão nos cortes da tomografia** (24/11/2026, pedido do Luciano, recurso 8): na marcação da tomografia, a aba **Pintura** traz o mesmo pincel das radiografias (pincel, pincel inteligente, varinha, laço, pontos, apagar, desfazer) sobre a imagem do **corte aberto**. Cada corte pintado é uma estrutura gravada com o **plano e o número do corte** (`segmentacoes_curadoria.plano`/`corte`, sempre juntos). Uma lesão que passa por vários cortes fica em várias estruturas com o mesmo nome: é a máscara de cada corte, dado valioso para treinar IA. Passar o corte troca a pintura; na aba Pintura, a roda do mouse é do zoom do pincel, os cortes passam pelas setas e as letras são atalhos do pincel. A tomografia tem limite próprio (`MAX_CORTES_PINTADOS_POR_FICHA` = 400), sem gastar o limite de 30 estruturas da radiografia. A auditoria registra o corte. A contagem de estruturas da pesquisa (miniaturas) só conta a pintura da radiografia | `segmentacoes.py`, `segmentacoes_router.py`, `PintorSegmentacao.tsx`, `MarcadorTomografia.tsx`, migration `e7a9c1d3f5b8` |
| **Medidas da tomografia na ficha** (24/11/2026, pedido do Luciano, recurso 6): a régua (mm) e o ângulo (graus) que o curador faz num corte passam a ser **dado da ficha** (`curations.medidas`). Cada medida guarda o tipo (régua com 2 pontos; ângulo com 3, sendo o do meio o vértice), o plano, o corte e os pontos em fração da imagem do corte. O **valor não é guardado**: a tela calcula pela geometria do exame, para nunca ficar diferente dos pontos. Entram na ficha quando ela é salva (`PATCH /curation/{id}` com `medidas` substitui a lista; sem o campo, nada muda; no máximo 50). A leitura da ficha e a pesquisa (ficha aprovada) devolvem as medidas, e a exportação JSON as leva com o valor e a unidade | `curations.py`, `curation/schemas.py`, `curation/ficha.py`, `MarcadorTomografia.tsx`, `lib/tomografia.ts`, migration `d6f8b0c2e4a6` |
| **O administrador assume fichas em andamento de outro curador** (24/11/2026, pedido do Luciano, opção A, depois de as 2 tomografias "sumirem": estavam em análise com o "Curador Demonstração"): na fila do **administrador** aparecem também as fichas pendentes ou em análise de qualquer curador, com o selo "Com <nome>". Ao abrir, o administrador **assume** a ficha (vira o curador dela); fica no histórico da ficha (`ficha_assumida`, com o nome de quem estava) e na auditoria (com o curador anterior). Curador comum e suporte continuam sem ver nem abrir as fichas de outro; fichas aprovadas, descartadas ou em segunda opinião não voltam | `curation/consultas.py`, `curation/ficha.py`, `FilaCuradoriaHorizontal.tsx` |
| **Números dos painéis só com imagens ativas** (23/11/2026, pedido do Luciano): Início, Painel administrativo, Relatórios e "Minhas estatísticas" contam só fichas de imagens **ativas**. Isso vale para o total de fichas, as fichas por situação, tipo, qualidade e achado, as fichas por curador, a atividade recente, "Meus dados", as aprovadas no mês e a classificação. Ao desativar ou reativar uma imagem, os números mudam na hora, sem roteiro | `curations.py` (`so_fichas_ativas`), `admin_router.py`, `curation/consultas.py` |
| **Manter só o acervo da avaliação** (23/11/2026, pedido do Luciano): o roteiro `manter_somente_acervo.py` desativa as imagens que não estão na lista do acervo (o `envio.csv` do envio de 22/11/2026). É a mesma desativação da tela de Imagens: nada é apagado, cada exame ganha um registro `desativacao_imagem` em nome do administrador e pode ser reativado. A tomografia fica ou sai inteira. O roteiro simula antes, só grava com `--aplicar` e para se a lista estiver vazia ou não achar nenhuma imagem | `manter_somente_acervo.py`, `images_router.py` |
| Ficha aprovada ou descartada não é reprocessada (exceção: a decisão de uma segunda opinião pedida para ficha aprovada, abaixo) | `aprovacao_descarte.py`, `segunda_opiniao.py` |
| Fila da Curadoria: só imagens ativas, sem ficha e **sem moldura** (enquadramento `recortada` ou `sem_borda`); as incertas, não verificadas ou anteriores ao recorte automático só entram depois de passar por `recortar_molduras.py` | `curation/consultas.py` |
| **Modalidade da fila** (23/11/2026, pedido do Luciano; Manual do Bloco 6, item 7): cada imagem entra com uma modalidade preliminar — a informada por quem enviou (opcional, um dos tipos de radiografia) ou a reconhecida na entrada (tomografia = DICOM CT; panorâmica = DICOM PX ou imagem bem mais larga que alta; o resto = "intraoral", porque periapical, interproximal e oclusal têm o mesmo DICOM). Com mais de uma modalidade na fila, a Curadoria **pergunta qual o curador quer curar** antes de abrir a 1ª imagem; a caixa "Modalidade" troca depois. Trocar não fecha a imagem aberta nem perde o que foi escrito: se ela não está na fila escolhida, a tela avisa e oferece abrir a primeira (02/01/2027, RDX-349). A ficha nova começa com o tipo informado por quem enviou (o curador confere). Imagens anteriores ficam "não informado" até o roteiro `preencher_tipo_preliminar.py` | `curation/consultas.py`, `images_router.py`, `envios_router.py` |
| **Triagem da modalidade** (23/11/2026): periapical, interproximal e oclusal só se separam olhando a imagem. Na tela Curadoria → Triagem, curador ou administrador seleciona várias imagens da fila e diz o tipo de uma vez (até 100 por vez). Só mudam imagens ativas e na fila (sem ficha, ou com a sugestão do professor aguardando curador, cuja ficha tem o tipo corrigido e registrado no histórico); fica na auditoria (`triagem_modalidade`) e vira o tipo inicial da ficha. **Corrigir** (23/11/2026): a mesma tela tira uma imagem da modalidade errada e põe na certa (em "Mostrar" escolhe-se a modalidade e "Mover para" a correta); na Curadoria, com uma modalidade escolhida, o atalho "Corrigir modalidade" abre a triagem dela. As miniaturas da grade vêm reduzidas (até 400 pixels), só para escolher; ampliar abre a imagem inteira (RDX-303) | `curation/triagem.py` |
| Segunda opinião: exige motivo; uma em aberto por ficha; **quem pediu não pode responder** | `curation/segunda_opiniao.py` |
| Segunda opinião de **imagem retirada do acervo** (31/12/2026, RDX-318): sai da fila do curador que revisa, e ele não dá parecer, porque a portaria não lhe mostra a imagem. Quem pediu continua vendo o pedido, marcado "imagem retirada do acervo". Administrador e suporte também, porque abrem a imagem: nada muda no que eles veem e fazem. Se a imagem for reativada, o pedido volta para todos | `curation/consultas.py`, `curation/segunda_opiniao.py` |
| Segunda opinião de **ficha já aprovada** (22/11/2026, pedida por curador ou administrador em Minhas imagens, uma por ficha): a ficha **continua aprovada e na Pesquisa** durante a revisão; quem pediu pode acrescentar as anotações à ficha; a decisão é **manter aprovada** ou **arquivar** (com motivo; sai de circulação, nada é apagado). Descartada e arquivada continuam sem segunda opinião | `curation/segunda_opiniao.py` |
| Segunda opinião por item: o revisor avalia cada item da ficha (concordo / ajustar / discordo, com anotação e, nos itens com lista de valores, um valor proposto) e dá uma avaliação geral em escala tipo RADPEER (concordo / discordância menor / discordância importante); toda anotação que não seja "concordo" precisa de texto, valor proposto ou marcação sugerida; no item **Marcações na imagem** o revisor pode **desenhar novas marcações** (até o mesmo limite de marcações da ficha), que quem pediu vê **tracejadas em rosa** na imagem enquanto a anotação está a decidir e, se acrescentar à curadoria, passam a fazer parte das marcações da ficha (22/11/2026); **só quem pediu (ou o administrador) acrescenta ou dispensa** cada anotação, enquanto a ficha aguarda a decisão; nada é apagado | `curation/segunda_opiniao.py` |
| Toda mudança de estado fica no histórico (`curation_history`) e na auditoria | `curation/common.py` |

**Outras regras de negócio:**
- Pedido de acesso: o e-mail precisa ser confirmado (link de 24 h, invalidado após 5 senhas erradas). Desde 01/11/2026 (auditoria do administrador, A3, decisão do Luciano), **só estudante** entra assim que confirma o e-mail (auditoria `aprovacao_automatica_solicitacao`, quem aprovou: o sistema). **Professor, curador e pesquisador** sempre dependem da aprovação do administrador (`aprovacao_solicitacao_acesso`, com o nome de quem aprovou), porque professor e curador trabalham com a curadoria e o envio de imagens. Entre 28/10 e 01/11, professor e pesquisador também entravam sozinhos. O administrador pode bloquear a conta ou trocar o perfil a qualquer momento.
- Compartilhamento: só imagem aprovada; não se compartilha consigo mesmo; o destinatário precisa ter conta. Desde 22/11/2026 a pessoa é escolhida **pelo nome** (a mesma busca da prancha, com o e-mail mascarado; vai o `usuario_id`) ou pelo e-mail, como antes; pessoa inativa ou inexistente recebe a mesma resposta neutra. Quem recebe vê só a anotação escrita na caixa do compartilhamento (as "Minhas anotações" de quem enviou são privadas e não vão junto) e pode escondê-la só da própria visão, sem apagar os dados de quem enviou. **Responder** a quem compartilhou só é possível se quem compartilhou marcou **"Permitir que a pessoa responda"** (`permite_resposta`; desmarcado por padrão; os compartilhamentos anteriores a 22/11/2026 continuam permitindo; a resposta volta permitindo resposta, para a conversa seguir).
- **Um endereço, uma conta** (30/12/2026, RDX-253): letras maiúsculas e minúsculas no e-mail são a mesma pessoa na entrada, no cadastro, na aprovação e em "Esqueci a senha". Conta nova é gravada em minúsculas; conta antiga fica como está e entra com qualquer grafia. Se já houver duas contas que só diferem nisso, a grafia exata vence (`conta_por_email.py`).
- Conta: o administrador não pode excluir a própria conta. Conta bloqueada, inativa ou excluída perde o acesso na hora, em qualquer sessão.

**Desistir de um rascunho (30/12/2026, RDX-261):** quem está fazendo a ficha pode apagar o próprio rascunho, e a imagem volta para a fila (`POST /curation/{id}/desistir`; auditoria `rascunho_desistido`). A resposta é 409, com o motivo, e nada é apagado quando: a ficha é de outra pessoa (vale também para o administrador); já passou por aprovação, descarte ou segunda opinião, mesmo que tenha sido reaberta; começou com um professor, e quem pede é o curador; outra pessoa consta no histórico (quem só abriu a imagem não conta) ou ligou um termo do vocabulário a ela; ou há pintura, anexo, anotação, compartilhamento ou qualquer outro trabalho ligado a ela, contando a estrutura apagada que ainda pode ser recuperada. O que mudou na própria imagem (giro, tarja) continua. Diferente de **Descartar**, que tira a imagem da fila e pede motivo.

## 3. Limites por usuário e globais (ASVS 2.1.3, 2.3.2 e 2.4.1)

**Quem é contado:** com login, a **conta** (assim a turma inteira atrás do mesmo endereço de rede da UFSC não divide o mesmo limite, e um robô não escapa trocando de endereço); sem login, o **endereço de rede**. Valores em `app/core/rate_limit.py`; o teste `test_limites_anti_abuso_documentados_sao_os_do_codigo` confere esta tabela com o código. Acima do limite, a resposta é **429** com a mensagem "Muitos pedidos em pouco tempo…".

| Função | Limite | Por quem | Onde |
|---|---|---|---|
| **Qualquer rota da API** (limite geral) | 600 por minuto | conta (ou endereço) | `app/core/rate_limit.py` (`limite_geral`) |
| Login | 5 por minuto | endereço de rede | `auth.py` |
| Esqueci a senha | 3 por minuto | endereço de rede | `auth.py` |
| **Formulários públicos, para o mesmo e-mail** (30/12/2026) | 5 por hora nos cadastros (pedir acesso e cadastrar instituição, somados) e, à parte, 5 por hora em "Esqueci a senha"; igual para quem tem e para quem não tem conta. Risco aceito: outra pessoa pode gastar o limite de um e-mail, mas a dona já terá recebido um link válido por 60 minutos; com o servidor de e-mail fora do ar, as tentativas também contam | endereço de e-mail digitado | `app/core/rate_limit.py` (`limitar_por_destinatario`) |
| Redefinir senha | 10 por minuto | endereço de rede | `auth.py` |
| Pedir acesso | 5 por minuto | endereço de rede | `auth.py` |
| Confirmar e-mail | 10 por minuto; 5 senhas erradas invalidam o link | endereço de rede / pedido | `auth.py` |
| Compartilhar / responder | 20 por minuto | conta | `compartilhamentos_router.py` |
| **Grupos** (17/11/2026): procurar grupo pelo nome (só estudantes; pelo menos 3 letras, até 20 resultados) | 30 por minuto | conta | `grupos_router.py` |
| **Grupos**: pedir para entrar (estudante) e convidar (dono do grupo) | 20 por minuto; um convite ou pedido pendente por pessoa em cada grupo; vencem em 30 dias | conta | `grupos_router.py` |
| **Grupos**: enviar imagem ao grupo (modo aula; só imagem aprovada e ativa; mensagem até 1.000 letras, até 50 marcações) | 30 por minuto | conta | `grupos_aula_router.py` |
| **Grupos**: comentar uma imagem do grupo e responder (comentário particular, até 500 letras) | 20 por minuto | conta | `grupos_aula_router.py` |
| **Grupos** (22/11/2026): gerar link de convite (só o dono; um ativo por grupo; vale 7 dias) | 10 por minuto | conta | `grupos_router.py` |
| **Grupos**: ver o grupo pelo link de convite (antes de confirmar) | 20 por minuto | conta | `grupos_router.py` |
| **Grupos**: entrar no grupo pelo link de convite (só com login e confirmando) | 10 por minuto | conta | `grupos_router.py` |
| Transcrição de voz | 120 trechos por minuto; áudio de até 10 MB | conta | `voz_router.py` |
| **E-mail com uma imagem** (para o próprio e-mail) | 20 por hora | conta | `search_router.py` |
| **E-mail com várias imagens** | 5 por hora; até 10 imagens por e-mail | conta | `search_router.py` |
| **Download `.zip` de série** (imagens ou DICOM, somados) | 20 por hora; até 1.000 cortes no ZIP de imagens | conta | `search_router.py` |
| **Prancha** (folha com as imagens à esquerda e as informações à direita; baixar ou imprimir) | 60 por hora; até 30 imagens por prancha; montagem conta como trabalho pesado (no máximo 2 ao mesmo tempo) | conta | `prancha_router.py` |
| **Prancha por e-mail** (PDF para o próprio e-mail, ou link para outras pessoas) | 5 envios por hora; até 15 imagens por prancha (PDF) e até 30 pessoas por envio (link); busca de pessoas: 60 por minuto | conta | `prancha_router.py` |
| **Envio de DICOM** | 300 por hora; 50 MB por arquivo; compactados recusados | conta | `images_router.py` |
| **Foto pelo celular** (Fase 1) | 30 por hora; 10 MB e 40 megapixels por foto; abrir a janela de envio: 30 por hora | conta | `envios_router.py` |
| **Sincronizar com o Orthanc** | 10 por hora | conta (administrador/suporte) | `images_router.py` |
| **Sugestão de melhoria** | 10 por hora | conta | `sugestoes.py` |
| **Girar imagem** (Curadoria) | 30 por minuto; um giro por vez em cada imagem | conta (curadoria) | `curation/orientacao.py` |
| Foto de perfil | 5 MB; JPG/PNG/WebP | por pedido | `users_router.py` |
| Busca | até 200 resultados por página | por pedido | `search_router.py` |
| Sessão | 60 min de inatividade; 12 h no máximo | por sessão | `app/core/sessao.py` |

**Fora do limite geral, de propósito:**
- a portaria das imagens (`/visualizador/autorizar`): o visualizador pede um corte por vez, e uma tomografia tem centenas. A rota só responde "pode/não pode";
- as checagens de saúde (`/health`).

**Por que o limite geral é um "vigia" próprio:** o modo automático da biblioteca `slowapi` não encontra as rotas na versão do FastAPI usada (0.143) e deixava tudo passar. O teste `test_2_4_1_limite_geral_em_todas_as_rotas` revelou isso; a correção usa o mesmo contador da biblioteca.

## 4. Funções pesadas e como evitar indisponibilidade (ASVS 15.1.3)

| Função | Por que pesa | Proteção (ASVS 15.2.2) |
|---|---|---|
| Transcrição de voz (Whisper) | modelo de IA, CPU e memória | serviço separado com teto de 1,6 GB de RAM e 4 CPUs; 120 trechos/min; o modelo é descarregado após 10 min parado |
| Anonimização + OCR do texto na imagem | leitura completa da imagem (cerca de 1 a 10 s por imagem) | 1 imagem por envio; 50 MB por arquivo; 300 envios por hora; chegada pelo aparelho em ciclos de 60 s |
| Download `.zip` de uma série (vários cortes) | monta o arquivo na memória | só fichas aprovadas; 20 por hora; até 1.000 cortes no ZIP de imagens (acima disso, o DICOM); no máximo **2 ao mesmo tempo** no servidor inteiro, e o terceiro recebe 503 ("tente de novo em instantes") em vez de esperar na fila |
| E-mail com imagens (individual e lote) | renderiza imagens e envia por SMTP | 20 por hora (uma imagem); 5 por hora com até 10 imagens por e-mail (lote); sempre para o e-mail da própria conta |
| Prancha (PDF/PNG) | busca as imagens e desenha as folhas | só fichas aprovadas; 60 por hora (baixar/imprimir) com até 30 imagens; 5 por hora por e-mail com até 15 imagens; divide as 2 vagas de trabalho pesado com os ZIPs |
| Sincronizar com o Orthanc | percorre todo o acervo | só administrador/suporte; 10 por hora |
| Girar imagem / recortar moldura | lê e regrava o arquivo DICOM inteiro (cerca de 1 s) | giro: só curadoria, 30 por minuto, um por vez em cada imagem (trava do registro); recorte das imagens antigas: só pelo roteiro no servidor |
| Busca com texto livre | consulta com `ILIKE` | texto até 150 caracteres; 200 por página; limite geral |

O teto de **2 ZIPs ao mesmo tempo** (`MAX_ZIPS_SIMULTANEOS`) vale para o servidor inteiro, não por pessoa.

**Conduta em caso de sobrecarga:**
- o Whisper fora do ar não derruba a API: a curadoria segue sem voz;
- o Orthanc fora do ar não derruba a API (`test_16_5_2`);
- o administrador pode bloquear um usuário abusivo na hora.

## 5. Histórico

| Versão | Data | Alteração |
|---|---|---|
| 1.0 | 18/10/2026 | Criação (auditoria OWASP ASVS 5.0, Nível 2) |
| 1.1 | 18/10/2026 | Grupo 4: limites de e-mail, ZIP, envio e sincronização; limite geral por conta; teto de ZIPs simultâneos; coerência de idade na busca e de marcações |
| 1.2 | 20/10/2026 | Limite do giro de imagem na Curadoria; recorte da moldura branca |
| 1.3 | 01/11/2026 | Vocabulário × busca, região anatômica padrão, relatório por achado, Dificuldade removida do relatório |
| 1.4 | 01/11/2026 | Regiões que a imagem mostra (campo da Curadoria e padrão por tipo de exame) no filtro de região |
| 1.5 | 01/11/2026 | Prancha por e-mail: confirmação com destino visível, destinatário cadastrado e aviso de erro de digitação |
| 1.6 | 01/11/2026 | Erro técnico recusado (422) quando não combina com o tipo de exame |
| 1.7 | 01/11/2026 | Erro técnico repetido (409), termo inativo fora da busca, teste Curadoria × Busca |
| 1.8 | 01/11/2026 | Contagens explicadas em cada tela, página única de acesso negado, explicação de quem pode receber um compartilhamento |
| 1.9 | 01/11/2026 | Professor vê em Imagens recebidas só o que enviou; texto "Só para mim" trocado (a equipe vê todas as pastas) |
| 1.10 | 01/11/2026 | Proteção das contas de administrador (M1); só estudante é aprovado automaticamente (A3) |
| 1.11 | 02/11/2026 | Suporte só lê a curadoria; aprovação exige os campos mínimos no servidor |
| 1.12 | 08/11/2026 | Prancha: escolha dos dados e 1 por folha; envio a qualquer usuário só por link com login (seção 1.2) |
| 1.13 | 08/11/2026 | Achados das marcações e termos do vocabulário numa lista só, com "Outros" (seção 1) |
| 1.14 | 08/11/2026 | Informações adicionais e anexos de imagem na curadoria, fora da Pesquisa avançada (seção 1) |
| 1.15 | 10/11/2026 | Envio por todos os perfis (08/11) e foto do negatoscópio pelo celular com janela de 5 minutos (seção 1.9); limite da foto (seção 3); professor identificado por `enviado_por_id` (seção 1.6) |
| 1.16 | 10/11/2026 | Termo de ciência a cada login (seção 1.10) |
| 1.17 | 10/11/2026 | Termos de Uso, anexos por perfil e Política de Privacidade com aceite versionado (seção 1.11) |
| 1.18 | 22/11/2026 | Pedidos do vídeo das telas: Regiões da imagem fora da Curadoria (seção 1); compartilhar escolhendo a pessoa pelo nome; aviso com aceite em Enviar imagem (seção 1.9) |
| 1.19 | 22/11/2026 | Grupos: tela única (Grupos que criei / Grupos de que participo) e link de convite (7 dias, um ativo por grupo, só o resumo do código no banco, entrar só confirmando; limites na seção 3) |
| 1.20 | 22/11/2026 | Compartilhadas comigo: filtro por tipo, recebidas de colegas em grade e responder só com permissão de quem compartilhou; Minhas imagens: filtro por tipo e enviadas por mim em grade |
| 1.21 | 22/11/2026 | Segunda opinião: o revisor desenha marcações sugeridas no item Marcações na imagem (seção 2) |
| 1.22 | 22/11/2026 | Segunda opinião de ficha já aprovada: continua na Pesquisa; manter ou arquivar (seção 2) |
| 1.23 | 22/11/2026 | Definição de cada termo do vocabulário, com fonte, no "?" das marcações (seção 1) |
| 1.24 | 23/11/2026 | Modalidade da fila da Curadoria: escolher o tipo de exame antes de abrir; tipo informado no envio (seção 2) |
| 1.25 | 23/11/2026 | Triagem da modalidade em lote (periapical, interproximal, oclusal) (seção 2) |
| 1.26 | 23/11/2026 | Dentição, dentes decíduos, odontograma de situação e estruturas fora dos dentes na ficha (seção 1.12) |
| 1.27 | 23/11/2026 | Triagem também corrige imagens que estão na modalidade errada ("Mover para"; atalho "Corrigir modalidade" na Curadoria) (seção 2) |
| 1.28 | 23/11/2026 | Reconstrução panorâmica e cortes transversais da tomografia (seção 1.13) |
| 1.29 | 23/11/2026 | Roteiro para manter ativo só o acervo da avaliação (desativação reversível, com auditoria) (seção 2) |
| 1.30 | 23/11/2026 | Canal mandibular marcado na panorâmica reconstruída e desenhado em séries novas (seção 1.13) |
| 1.31 | 23/11/2026 | Painéis e relatórios contam só fichas de imagens ativas (seção 2) |
| 1.32 | 23/11/2026 | Fila mostra as fichas em andamento do próprio curador, para continuar (seção 2) |
| 1.33 | 23/11/2026 | Marcação de lesão no corte da tomografia (plano e corte) (seção 2) |
| 1.34 | 24/11/2026 | Ferramentas da curadoria de tomografia: navegação rápida, zoom, brilho/contraste, régua, ângulo e exportação das marcações em mm (seção 2) |
| 1.35 | 24/11/2026 | O administrador vê e assume fichas em andamento de outro curador, com histórico e auditoria (seção 2) |
| 1.36 | 24/11/2026 | Aviso de medida duvidosa na marcação da tomografia e na exportação (seção 2) |
| 1.37 | 24/11/2026 | Atalhos de teclado na marcação da tomografia (seção 2) |
| 1.38 | 24/11/2026 | Tomografia curada para quem estuda: lesões marcadas nos cortes, régua e ângulo (seção 2) |
| 1.40 | 24/11/2026 | Panorâmica reconstruída, cortes transversais e canal para quem estuda (seção 2) |
| 1.41 | 24/11/2026 | Medidas da tomografia (régua e ângulo) gravadas na ficha (seção 2) |
| 1.42 | 24/11/2026 | Três planos sincronizados na marcação da tomografia (seção 2) |
| 1.43 | 24/11/2026 | Pintura (segmentação) nos cortes da tomografia (seção 2) |
| 1.44 | 24/11/2026 | Modo desafio na tomografia curada (seção 2) |
| 1.45 | 24/11/2026 | Quem estuda vê as medidas e a pintura do curador na tomografia (seção 2) |
| 1.46 | 24/11/2026 | Resultados do modo desafio para a pesquisa, desligados até o TCLE (seção 2) |
| 1.47 | 30/11/2026 | Origem da região do achado: confirmada pelo curador × sugerida pelo sistema (seção 1.14) |
| 1.48 | 04/12/2026 | Botão único "Enviar": para o meu e-mail ou para outra pessoa do Rádix; a prancha por e-mail vai só para a própria pessoa (seção 1.2) |
| 1.49 | 04/12/2026 | Panorâmica pela Estação de trabalho: na pasta pessoal (qualquer perfil) ou no estudo (curadoria) (seção 1.13) |
| 1.50 | 07/12/2026 | Painel: o cartão "Aguardando segunda opinião" informa também os pedidos em aberto e quantos são de imagens aprovadas (seção 1.4; decisão D12) |
| 1.51 | 07/12/2026 | As telas só pedem dados depois do aceite dos termos (seção 1.10; decisão D11) |
| 1.52 | 15/12/2026 | Campos mínimos para liberar dependem do modo de curadoria: `metadados` ("só anonimização + região") exige idade e gênero no lugar de achado/qualidade/descrição; `completa` segue como antes (regra de aprovação) |
| 1.53 | 28/12/2026 | Tomografia com cortes de pessoas diferentes: cada ação alcança só os cortes da pessoa, e o corte alheio não esconde o exame; rascunho não enviado do professor não é assumido pelo curador (seção 1.9; RDX-184) |
| 1.54 | 30/12/2026 | Tomografia como um item só na lista de marcação do professor (seção 1.9; RDX-189) |
| 1.55 | 30/12/2026 | Um endereço, uma conta: maiúsculas e minúsculas iguais no e-mail (seção 2); limite de formulários públicos por hora para o mesmo e-mail (seção 3; RDX-253) |
| 1.56 | 30/12/2026 | Desistir do próprio rascunho (seção 2; RDX-261) |
