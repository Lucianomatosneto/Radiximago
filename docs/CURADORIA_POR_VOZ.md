# Curadoria por voz, busca por palavras e vocabulário controlado

Manual técnico do conjunto de funções que permite ao curador **preencher a ficha falando**, encontrar os **textos livres** na Pesquisa avançada e transformar os textos livres mais repetidos em **termos oficiais**.

## 1. Visão geral

```
Curador fala ──► navegador grava (webm/opus) ──► radix-api /voz/transcrever ──► radix-whisper (local)
                                                                                   │
            ficha salva como RASCUNHO ◄── regras fixas (vozCuradoria.ts) ◄── texto ◄┘
                    │
                    └─► auditoria: "transcricao_voz" e "preenchimento_por_voz"

Textos livres ("Outro", achados detalhados, descrição) ──► busca por palavras (/search?texto=)
            └─► tela Vocabulário: termos livres mais usados ──► promover a termo oficial (+ DeCS, sinônimos)
                     └─► ligar fichas antigas (após conferência) ──► filtro "Termo padronizado" + reconhecido pela voz
```

## 2. Componentes

| Parte | Arquivo | Função |
|---|---|---|
| Serviço de transcrição | `whisper/app.py`, `whisper/Dockerfile` | Whisper *small* (faster-whisper, int8, CPU). Modelo baixado na construção da imagem; carregado só no primeiro uso; descarregado após 10 min parado. Sem porta publicada. |
| Ponte no backend | `backend/app/modules/voz_router.py` | `POST /voz/transcrever` (curadoria, 30/min), `GET /voz/saude`. Não grava áudio. |
| Interpretador | `frontend/src/lib/vozCuradoria.ts` | Regras fixas: palavras-guia, valores, números por extenso, semelhança para erros de transcrição, "Não reconhecido". |
| Painel | `frontend/src/components/curadoria/PainelVoz.tsx` | Microfone (**espaço**, clique ou **Alt+V**), dúvidas, "Como falar" (ajuda, aviso do áudio, o que a voz preencheu e desfazer), salvamento como rascunho. |
| Busca por palavras | `backend/app/modules/busca_texto.py` | `unaccent` + busca de texto completo em português + `pg_trgm` (semelhança) + sinônimos. |
| Vocabulário | `backend/app/modules/vocabulario.py`, `vocabulario_router.py`, `frontend/src/app/vocabulario/page.tsx` | Termos oficiais, sinônimos, código DeCS, ligação ficha↔termo. |
| Banco de dados | migração `e1b4c7a9d2f6` | extensões `unaccent`, `pg_trgm`; tabelas `termos_vocabulario`, `sinonimos_termo`, `curation_termos`. |

## 3. Como o curador fala

| Fala | Resultado |
|---|---|
| "periapical", "masculino", "lesão periapical" | valor reconhecido diretamente |
| "qualidade boa", "dente 36 e 37" (ou "três seis"), "idade de 30 a 40", "sexo feminino" | campo correspondente |
| "alteração perda óssea vertical e cálculo" | marca as alterações |
| "marcação dois cárie" / "marcação dois outro: calcificação pulpar" | achado da marcação 2 |
| "achado outro: reabsorção cervical" | texto vai para **Achados detalhados** (se for termo oficial, liga o termo) |
| (na tela) o × de um termo em **Achados** | tira o termo e o mesmo nome do texto livre; dentro de uma frase, o nome fica |
| "descrição: … fim", "achados detalhados: …", "observações internas: …", "continuar descrição: …" | texto corrido |
| "desfazer", "salvar", "corrigir dente 36 para 46", "apagar descrição" | comandos |
| "próxima seção", "seção anterior" | troca a seção em destaque na coluna da ficha |
| (fala sem palavra-guia) com **Descrição**, **Achados detalhados** ou **Observações** em destaque | o texto vai para esse campo (acrescentado), até "fim" |
| "dois cárie" com **Marcações** em destaque | o mesmo que "marcação dois cárie" |

### 3.1 Tela da Curadoria em coluna

A imagem fica à esquerda (mesmo tamanho) e **todas as seções da ficha** ficam numa coluna à direita, com rolagem (`ColunaFichaCuradoria.tsx`, ordem em `lib/secoesCuradoria.ts`): Dados da imagem → Marcações → Alterações observadas → Achados detalhados → Achados por dente/região → Erro técnico → Descrição didática → Observações internas.

- No celular, a imagem fica em cima e a ficha embaixo, e a página rola (RDX-285). O microfone fica sempre na linha do título, também com a imagem ampliada: não há mais um segundo painel flutuante (RDX-284).
- Uma seção fica **em destaque** (borda teal). Setas **↓/↑** do teclado (fora de campos de texto), botões **▼/▲** ou clique trocam o destaque; a coluna rola sozinha.
- O painel de voz fica na linha do título; a fala vai para o item aceso na ficha. Depois de preencher, a coluna rola até a seção que recebeu o dado.
- Palavra-guia sempre vence o destaque ("dente 36" vai para Dados mesmo com Descrição em destaque).
- "Abrir marcação" (seção Marcações ou tecla **M**) abre a imagem de marcação grande à esquerda; o visualizador vira miniatura.
- O OHIF recebe `radixRecolherEstudos=1` e recolhe a coluna "Studies" (os dados agora estão na coluna do Rádix). Requer `docker compose restart radix-ohif`.

O que não for entendido vai para **Dúvidas**, com sugestão ("Você quis dizer…?") e botões de destino. Nada é aprovado automaticamente.

## 3.2 Recursos de laudo profissional (segurança, agilidade e qualidade)

Inspirados nos sistemas de laudo por voz mais usados em radiologia (PowerScribe — Nuance/Microsoft; Fluency — 3M/Solventum) e nos modelos de laudo estruturado da RSNA:

| Recurso | Como funciona no Rádix | Ganho |
|---|---|---|
| **Texto direto no campo** | O que foi reconhecido com certeza entra no campo e a seção **brilha em âmbar** por ~2 s. Não há lista "a conferir". | Agilidade |
| **Nada por adivinhação** | Palavra **parecida** (provável erro de transcrição) não entra sozinha: aparece em **Dúvidas** com "Você quis dizer…?" (1 clique). Palavra solta curta não gera dúvida por semelhança. | Segurança |
| **O sistema aprende** | Ao aceitar uma dúvida com **"Lembrar"**, a frase ouvida vira sinônimo (`POST /voz/frases`): alteração → tabela `frases_aprendidas_voz`; termo → `sinonimos_termo`. Gerência em **/macros**. | Qualidade crescente |
| **Macros (frases prontas)** | Menu **⚡ Macros** na coluna ou fala "macro <nome>". Preenchem descrição, achados, observações, alterações, tipo e qualidade. "Salvar esta ficha como macro". Nome parecido vira dúvida (nunca aplica sozinho). | Agilidade |
| **Conferência antes de aprovar** | Regras fixas (`lib/conferenciaFicha.ts`): **obrigatório** (anonimização, tipo) bloqueia; **atenção** (sexo, qualidade, dente citado no texto e não marcado, marcação sem achado, "Outro" sem texto, descrição "normal" com alterações marcadas, ficha sem achados, descrição vazia, dúvidas da voz pendentes) permite "Aprovar mesmo assim". Selo "✓ Conferida / ! N a revisar" na coluna e contagem em cada seção. | Qualidade |

Backend: `app/modules/macros.py`, `macros_router.py`, migração `a8c3e5f1b7d2`. Auditoria: `macro_criada`, `macro_editada`, `macro_desativada`, `voz_frase_aprendida`, `voz_frase_esquecida`.

## 3.3 Roteiro da curadoria (sem pular etapas, nada em branco)

- **Trilha de 8 passos** no topo da coluna: ✓ verde = seção concluída; número em destaque = seção atual; ▲▼ ao lado. Contador "N/8".
- Cada seção mostra o selo **Concluída / Pendente** e um **"?"** com exemplos do que falar no microfone e uma dica.
- Seções opcionais (Marcações, Alterações, Achados detalhados, Achados por dente, Erro técnico, Observações) só contam como concluídas com conteúdo **ou** com **"Nada a registrar"** (botão ou fala) — fica registrado que foram olhadas. Ao marcar, a coluna vai para a próxima pendente. Dados da imagem e Descrição exigem conteúdo (`lib/progressoFicha.ts`).
- Seções não revisadas entram na conferência antes de aprovar como "atenção".
- Imagem nova: a coluna volta ao passo 1 (topo) e o roteiro recomeça.
- **📘 Como laudar**: guia passo a passo (o que fazer, o que falar, dicas) que abre sozinho na primeira vez neste navegador e depois pelo botão (`GuiaLaudo.tsx`).

## 3.4 Seção única "Achados" (um achado = um registro)

Substitui o checklist de 26 caixinhas "Alterações observadas" e a seção "Achados por dente/região". A ficha passou de 8 para 7 seções.

- Cada achado é uma linha: **tipo** (mesma lista padronizada de 26 itens) + **dentes** + **região anatômica** + **marcações** (M1, M2…). O que faltar aparece em amarelo.
- **Imagem sem alterações**: um clique (guardado como `achado_principal = "normal"`); bloqueado quando há achados.
- Voz: "lesão periapical no dente 36, região periapical, marcação um"; "cárie em dentina no 37 e cálculo nos dentes 31 e 41"; "sem alterações".
- **Compatibilidade com a Pesquisa**: ao salvar, o backend (`curation/ficha.py::_sincronizar_achados`) substitui os achados estruturados da ficha e **deriva** `alteracoes_observadas` (tipos) e soma os dentes dos achados aos `dentes` da ficha. Buscas antigas continuam iguais; "achado + dente/região" passa a valer para todas as fichas novas.
- Fichas antigas (só com o checklist): ao abrir, cada alteração vira uma linha sem dente/região — nada se perde.
- Marcação ligada a um achado recebe o rótulo/cor equivalente (`lib/achadosFicha.ts::marcacoesSincronizadas`).
- Base: laudo estruturado (RSNA RadReport; DICOM SR TID 1500) e normalização de dados.

## 3.5 Ficha em 5 seções, palavras-chave e holofote

Seções: **Dados da imagem → Achados (marcações) → Erro técnico → Descrição didática → Observações internas**.

- **Holofote**: a seção em destaque fica iluminada e as outras escurecem; cada campo mostra a sua **palavra-chave de voz** (🎤).
- **Dados**: "anonimização confirmada" (só esta frase, seção 3.6); "pe", "in", "o", "pan", "tomografia" (tipo; "Tomografia (TCFC)" passou a existir); "idade 35" (Idade, antes "Faixa etária"; "até" opcional); "sexo m/f"; "dentes 36 e 37" (odontograma único, sem quadrantes); qualidade técnica em botões lado a lado.
- **Achados = marcações**: a imagem de marcação abre sozinha nesta seção; cada marcação (1, 2, 3…) vira um achado (tipo + dente + região). Voz: "um lesão periapical no dente 36. dois cárie em dentina". Achado falado sem número vai para a próxima marcação sem achado. Apagar a marcação apaga o achado. Sem lesões: "Imagem sem alterações". A seção "Achados detalhados" saiu (texto antigo continua visível se existir).
- **Erro técnico**: lista de 30 erros (`lib/errosTecnicos.ts`; enum `TipoErroTecnico`), mostrando só os possíveis para o tipo de exame — intraorais (gerais), panorâmica (gerais sem corte de cone + específicos) e TCFC (específicos). Salvos junto com a ficha (`PATCH /curation/{id}` → `erros_tecnicos`). Voz: nome do erro; "sem erro técnico" = nada a registrar.

## 3.6 Holofote item por item (Tab / seta para baixo)

- Tela dividida em duas metades: à **esquerda**, a fila de miniaturas e a
  imagem (sem a barra de botões "Marcar imagem / Ampliar / Voltar" por cima);
  à **direita**, a ficha de curadoria inteira, do topo até o fim da tela.
- O holofote anda **um item por vez**, nesta ordem: Anonimização validada →
  Tipo de radiografia → Idade → Gênero → Dentes → Qualidade técnica →
  Achados → Erro técnico → Descrição didática → Observações internas
  (`ETAPAS_FICHA` em `lib/secoesCuradoria.ts`).
- Cada imagem nova começa **sempre** em "Anonimização validada".
- O holofote **só muda** quando o curador aperta **Tab** ou **↓** (próximo) ou
  **Shift+Tab** ou **↑** (anterior). Falar, clicar num valor ou "Nada a
  registrar" **não** mudam o item sozinhos — o curador fala, confere e passa.
- O item aceso tem contorno e cor (e, na coluna larga, letras maiores); os outros ficam em cinza, mas
  sempre legíveis (contraste mínimo de 4,5 para 1). Um clique só numa
  opção de item em cinza já escolhe a opção e acende o item (RDX-279, pedido
  do Luciano em 30/12/2026; antes o primeiro clique só acendia).
  Se o clique muda o destaque, um segundo clique no mesmo lugar em menos de 0,4 s
  não vale: os itens mudam de tamanho, e ele cairia em outro item (RDX-283).
- Com o item aceso basta falar o **valor**: "pan"/"panorâmica" (tipo), "35" (idade), "m"/"feminino"
  (gênero), "36 e 37" (dentes), "boa" (qualidade). As palavras-guia
  ("idade 35", "sexo f"...) continuam valendo em qualquer item.
- **Anonimização**: só a frase "anonimização confirmada" marca (RDX-262, decisão do Luciano de 31/12/2026). "Ok", "sim" ou
  "anonimizada" não marcam, porque uma conversa perto do microfone aberto podia confirmar; a tela responde com a frase certa.
  A frase precisa ser um trecho próprio da fala, sem negação nem pergunta em volta ("anonimização confirmada?" não marca).
  A marca feita com o mouse ou o teclado não mudou.
- Idade agora é uma caixa única (idade exata); "Sexo" passou a se chamar
  "Gênero"; a seção Dados não mostra mais status, "Pendente" nem "?"; os
  números 1–5 da trilha foram removidos.
- Observação: se o curador clicar dentro da imagem do OHIF (iframe), as teclas
  vão para o visualizador; basta clicar na ficha para o Tab/↓ voltar a valer.

## 3.7 Escuta contínua (microfone aberto a curadoria toda) e tela em metades

- O curador aperta a **barra de espaço** para abrir o microfone: ele fica
  aberto em todos os itens (`lib/escutaContinua.ts`) até o passo "Aprovar".
  Espaço de novo (ou o botão, ou Alt+V) pausa/retoma.
- Caixa de voz enxuta: desde 23/11/2026 fica na **linha do título** (uma
  linha só no alto da tela, em todos os tipos de exame), só com o **ícone**
  do microfone (cor = estado). O texto "Pressione espaço para curar com
  áudio (ferramenta em teste)" aparece ao passar o mouse. Ao lado: "Como
  laudar", "Macros", "Descartar", "Imagem X de Y" e a caixa "Modalidade".
  Erro ou retorno da voz ocupam uma linha curta, cortada com "…".
- O item aceso pelo holofote fica **50% maior** (CSS `zoom: 1.5`) para
  leitura mais fácil, sem passar da metade direita da tela.
  Erros e dúvidas da voz aparecem só quando existem. A barra "Ficha de
  curadoria / Faltam N / lembrete de teclas" foi removida.
- O sistema percebe quando o curador fala e quando para (detecção de
  atividade de voz — "VAD"): mede o volume ~25 vezes por segundo e compara
  com o ruído de fundo da sala. Cada fala separada por uma pausa curta
  (~0,55 s) vira um trecho, transcrito pelo Whisper local em **modo rápido**
  (busca gulosa, beam 1). Trechos só com ruído são descartados no navegador.
- Se o painel de voz sai da tela (ficha apagada, volta à lista) ou a imagem muda com uma pergunta "Usar esta fala" sem resposta, ou
  com falas por entender, elas não entram em ficha nenhuma, e a tela diz
  quantas eram (RDX-281). Antes, a fala atrasada levava a ficha inteira da
  imagem anterior para a que estivesse aberta.
- Os trechos são transcritos **um de cada vez**, na ordem em que foram
  falados (RDX-279: o serviço de voz já atende um por vez, e mandar todos
  juntos só fazia os pedidos esperarem até a internet cortar). A tela conta os
  segundos, diz quantas falas faltam e avisa a partir de 15 s; aos 90 s
  desiste daquela fala e diz que ela não foi usada. Fala de antes de o
  microfone ser fechado, entendida mais de 10 s depois e com ele já reaberto,
  vira pergunta ("Usar esta fala") em vez de entrar sozinha. A fala entendida
  só com "Aprovar" aceso também vira pergunta (RDX-281); antes, sumia sem aviso. Ela
  vale para o item que estava aceso quando foi dita. Se havia outra fala na fila
  nesse momento, a tela não tem como saber o item: vale o que estiver aceso no
  clique (RDX-283). O aviso de fala não usada
  fica na tela até a pessoa clicar em "Entendi". O holofote é atualizado na hora, então a fala seguinte já
  vai para o item certo, mesmo com o curador falando rápido.
- **O holofote anda sozinho** quando o item foi resolvido pela fala
  (`itemResolvidoPelaFala`): anonimização, tipo, idade, gênero, dentes e
  qualidade assim que preenchidos; Achados quando todas as marcações têm
  achado (ou "sem alterações"); Erro técnico quando um erro é registrado ou
  "sem erro técnico". Descrição e observações (texto livre) só avançam com
  "pronto"/"próximo".
- Comandos falados (a fala inteira): "próximo", "pronto", "seguinte",
  "pula" → próximo item; "voltar", "anterior" → item anterior. Tab/↓ e
  Shift+Tab/↑ continuam valendo.
- O botão do microfone (ou Alt+V) pausa/retoma a escuta. Verde = aberto;
  verde forte = ouvindo uma fala; cinza = pausado.
- Limite do servidor: 120 trechos por minuto por usuário.

- **Passo final "Aprovar"**: depois de Observações internas (por voz
  "não"/"pronto" ou Tab), o holofote vai para o botão **Aprovar**, que fica
  com Salvar e Segunda opinião **no fim da ficha** (depois da
  última caixa; no topo ficou só "← Imagem X de Y →"), o microfone **fecha** e **Enter** faz a aprovação final (passa
  pela conferência; só com avisos, o foco já fica em "Aprovar mesmo assim",
  então Enter de novo confirma). A imagem seguinte abre com o holofote em
  "Anonimização validada" e o microfone **reabre sozinho**.
- Com o aviso "Confira a imagem antes de validar" aberto, o microfone fica fechado e
  as teclas não chegam à ficha. Ele só sai depois de marcar a ciência e clicar em
  "Continuar"; aí o microfone reabre sozinho (RDX-338).
- **Setas ←/→ dentro do item aceso** (`lib/opcoesTeclado.ts`): anonimização
  marca/desmarca; tipo, gênero e qualidade trocam a opção; em dentes e erro
  técnico as setas andam um cursor (contorno amarelo) e **Enter** marca/
  desmarca (curadoria manual, sem áudio).
- **Oclusal, panorâmica e tomografia (ficha em cartões, 23/11/2026):**
  imagem em cima e, embaixo, cartões **baixos** (40% da altura da 1ª
  versão) que cabem sem rolar (só "Achados" rola se houver muitas
  marcações). O que não cabia virou mais cartões: decíduos, odontograma
  superior e inferior, erros gerais e "do exame", observações e aprovar.
  Aparecem 3 por vez, com o cartão do item aceso no meio. Teclado
  (decisão do Luciano): **Tab / Shift+Tab** andam entre os itens,
  **← →** passam pelas opções do item aceso e **↑ ↓** não fazem nada. O
  item aceso não cresce (sem o `zoom: 1.5`), para não passar da borda.
- Itens opcionais aceitam resposta negativa (a fala inteira): **"não"**,
  "nenhum", "nada" — e também "sem erro técnico", "sem descrição", "sem
  observações". O item fica anotado na ficha ("Sem observações") e conta
  como concluído. Descrição didática passou a ser opcional.
- O que o **estudante** vê: "Descrição", "Achados detalhados" e "Erro
  técnico" só aparecem quando o curador registrou algo (nada de "—" vazio).
  Observações internas nunca aparecem para o estudante. A Pesquisa, Minhas
  imagens e Compartilhadas passaram a receber `erros_tecnicos` da API.
- Achados: clicar em "Abrir marcação", marcar as lesões (numeradas) e, com
  Achados aceso, Enter → "um lesão periapical. dois cárie em dentina" → Enter.
- Metade **esquerda**: miniaturas (5 por vez, setas ‹ › trocam o grupo) e a
  imagem. Metade **direita**: barra "Imagem X de Y" (Salvar, Aprovar...),
  painel de voz e a ficha.
- Saíram da tela: "Nenhuma marcação. Desenhe as lesões...", o selo
  "Pendente", o "Resumo automático da imagem (usado pela Pesquisa)" — que
  continua sendo gerado e usado pela Pesquisa, só não aparece — e o botão
  "Próximo: ...". Item concluído mostra só um ✓ verde.

## 4. Segurança e LGPD

- **Áudio não sai da máquina do Rádix** e não é gravado (fica só em memória durante a transcrição).
- Serviço de voz **sem porta exposta**; só o backend fala com ele, e o backend exige perfil de curadoria.
- **Auditoria**: `transcricao_voz` (duração e tempo de processamento, sem o conteúdo) e `preenchimento_por_voz`; vocabulário: `vocabulario_*`.
- **Correção guardada junto (30/12/2026, RDX-269):** com o rascunho já guardado, pela voz ou pelo Salvar, a mudança feita à
  mão também é guardada sozinha, 2 segundos depois ou ao trocar de imagem. Enquanto falta, a tela diz "Mudança ainda não
  guardada". Esvaziar idade, sexo, qualidade ou dentição passa a apagar o valor no servidor. A ficha que nunca foi salva
  continua sendo solta ao sair.
- **Giro e saída (RDX-272):** o giro espera 0,6 s para juntar os cliques. Sair da imagem, salvar ou aprovar antes disso grava
  o giro na hora; se ele falhar, a pessoa fica na imagem e vê o motivo. "Desfazer" da voz depois de um giro devolve as
  marcações já na posição nova. Uma gravação que cai sem resposta com outra ficha aberta avisa numa janela, e não na ficha errada.
- **Desistir do rascunho (RDX-261):** a tela diz "Rascunho guardado há 5 s" e oferece **Desistir do rascunho**, com
  confirmação. Apaga a ficha inteira, e a imagem volta para a fila. Regras em `docs/REGRAS_DE_NEGOCIO.md`.
- **Troca de imagem (RDX-277):** número, imagem e ficha trocam juntos, quando a ficha nova chega. Até lá, a tela continua
  inteira na anterior, com "Abrindo a imagem 2…". Se a abertura falha, nada muda, e a tela diz. A ficha nunca salva só é solta
  depois que a outra abriu. Se uma gravação ou um giro falha nesse meio tempo, a pessoa fica na imagem e vê o motivo; repetir
  sai.
- **Humano no controle**: a voz só gera rascunho; aprovar continua manual; termos só viram oficiais com aprovação.
- Teto de memória do container (1,6 GB) e descarregamento do modelo quando ocioso.

## 5. Instalação

```
docker compose exec radix-api alembic upgrade head      # tabelas e extensões
docker compose build radix-whisper                       # baixa o modelo (precisa de internet, só uma vez; ~500 MB)
docker compose up -d radix-whisper
docker compose restart radix-api radix-frontend
```

Para trocar o modelo (ex.: `base`, mais leve), altere `args: MODELO` no `docker-compose.yml` e reconstrua.

## 6. Testes

- Backend: `docker compose exec radix-api pytest` (inclui `test_vocabulario.py`, `test_voz.py`).
- Serviço de voz (sem baixar modelo): `cd whisper && pytest test_app.py`.
- Interpretador: `cd frontend && npx tsx testes/vozCuradoria.teste.ts`.
- Conferência: `cd frontend && npx tsx testes/conferencia.teste.ts`.
- Macros e frases aprendidas: `docker compose exec radix-api pytest tests/test_macros.py`.

## 7. Dados para a dissertação

| Indicador | Como obter |
|---|---|
| Tempo por ficha com e sem voz | `curation_history`/`audit_logs` (criação → aprovação) separando fichas com `preenchimento_por_voz` |
| Tempo de transcrição | `audit_logs.detalhes` de `transcricao_voz` (`processamento_s`, `duracao_s`) |
| Cobertura das regras | proporção de trechos em "Não reconhecido" (registrar em sessões de avaliação) |
| Evolução do vocabulário | nº de termos promovidos e de fichas ligadas ao longo do tempo; proporção de "Outro" |
| Usabilidade | questionário SUS |

Referências de apoio: Whisper (Radford et al., 2022, *Robust Speech Recognition via Large-Scale Weak Supervision*); DeCS/MeSH (BIREME/OPAS); princípio *human-in-the-loop*.

## Dicas do reconhecimento: o que foi medido (30/12/2026, RDX-260)

Cada fala curta vai ao Whisper com uma "dica": as palavras esperadas naquele item (`DICAS_ETAPA`, em
`backend/app/modules/voz_router.py`). No teste da versão 218, "radiografia periapical do dente trinta e seis" saiu
"Adiografia" e "Periapical. Dentino 36". A causa principal era a dica, que não tinha as palavras "radiografia" nem "dente".

Medido com o modelo da instalação (small) e **voz sintética** (espeak-ng, três vozes). Cada transcrição passou pelo
interpretador do sistema (`interpretar()`), e o que conta é **o que a ficha receberia sozinha**, com o número falado em
algarismos ou por extenso:

- **Frase do teste:** "radiografia periapical do dente trinta e seis", 3 falas; certa = tipo e dente certos.
- **Tipo:** 27 falas que dizem o tipo do exame.
- **Dente:** 30 falas variadas e mais 96 ("dente onze" a "dente quarenta e oito", os 32 permanentes).
- **Ruído:** 9 trechos sem fala; conta se algo foi preenchido ou se a tela mudou de item.

| Dica | Frase do teste | Tipo certo | Dente certo | Dente errado | Ruído virou algo |
|---|---|---|---|---|---|
| `curto`, antes | 0 de 3 | 16 de 27 | 3 de 126 | 1 de 126 | 0 de 9 |
| `curto`, dentes por extenso ("Dente quarenta e oito") | 3 de 3 | 23 de 27 | 10 de 30 | **5 de 30** | 2 de 9 |
| `curto`, só as palavras soltas "Radiografia", "Dente" e "Dentes" | 0 de 3 | 18 de 27 | 3 de 126 | 0 de 126 | 0 de 9 |
| **`curto`, em uso** | 3 de 3 | 24 de 27 | 12 de 126 | 2 de 126 | 0 de 9 |
| `tipo`, antes | 0 de 3 | 22 de 27 | 0 de 126 | 0 de 126 | 0 de 9 |
| `tipo`, com "Radiografia periapical do dente" | 3 de 3 | 25 de 27 | 8 de 30 | 0 de 30 | **8 de 9** |
| **`tipo`, em uso** | 1 de 3 | 23 de 27 | 12 de 126 | 0 de 126 | 0 de 9 |

As duas opções com mais acertos em 30 falas foram recusadas: uma preenchia dente errado, e a outra inventava "Oclusal"
quando ninguém falava. Outras cinco variações foram medidas só nas falas variadas e não superaram as escolhidas. Na dica
`tipo` anterior, uma das 96 falas de dente também virou "Interproximal"; na nova, nenhuma.

**Limites:** com voz sintética quase nenhum número de dente é reconhecido, com qualquer dica. Os totais não valem como
precisão do sistema, e a diferença entre 1 e 2 dentes errados em 126 não permite dizer qual dica é mais segura nesse ponto.
A dica `curto` ainda pode errar o dente: a pessoa precisa conferir a ficha. Falta medir com vozes reais.

A tabela vale **sem item em destaque**. Com **Dentes** em destaque, todo número solto vira dente, e a dica `curto` erra 25 das
126 falas sintéticas (24 com a dica anterior). Essa dica entra quando a fala anterior ainda está sendo processada; nos outros
casos, com Dentes em destaque, vale a dica própria do item `dentes`, que **não foi medida**.

Regras que acompanham:

- palavra parecida com "dente" antes de um número de dente vira dúvida com o botão "Dente 36"; nada é preenchido sozinho;
- essa dúvida se responde pelo botão ou repetindo "dente 36", que a tira da lista quando ela é só sobre o dente ("fratura no
  dentino 36" continua lá, por causa da fratura; RDX-267). Falar só "36" ou "um" não a aceita: pode ser a idade;
- o botão não aparece em frase de apagar ou corrigir, nem quando o número é de anos;
- palavra parecida com "radiografia", quando é tudo o que sobrou da fala, é ignorada, em vez de sugerir tomografia;
- ao despausar, o que foi dito durante a pausa é descartado.

### "Anonimização confirmada" (01/01/2027, RDX-315)

Só essa frase marca o item (RDX-262). A pergunta era se ela devia entrar na dica `anonimizacao`, para ser mais reconhecida.
Medido com o modelo da instalação (small) e **voz sintética** (Piper, cinco vozes, quatro do Brasil e uma de Portugal), com e sem
chiado: 90 falas da frase, 200 falas de conversa ("ok", "sim, está confirmado", "autorização confirmada", "a anonimização
ainda não foi feita"…) e 40 ruídos sem fala. O que conta é se `interpretar()` marcaria o item.

| Dica | Frase marcou | Conversa marcou | Ruído marcou |
|---|---|---|---|
| sem dica | 45 de 90 | 0 de 200 | 0 de 40 |
| **`anonimizacao`, em uso** ("Ok. Anonimizada. Sim. Validada.") | 68 de 90 | **0 de 200** | 0 de 40 |
| em uso + a frase | 86 de 90 | 1 de 200 | 0 de 40 |
| só a frase | 82 de 90 | **2 de 200** | 0 de 40 |
| palavras soltas ("Anonimização. Confirmada. …") | 81 de 90 | 1 de 200 | 0 de 40 |
| **`curto`, em uso** (fala anterior ainda em andamento) | 70 de 90 | 0 de 200 | 0 de 40 |

**Decisão 1: a dica fica como está.** Com a frase nela, "anestesia confirmada" virou "Anonimização confirmada."; só com a
frase, até "a anonimização ainda não foi feita" virou. Confirmar sem ninguém ter confirmado é o pior erro possível aqui.

**Decisão 2: "Anonização confirmada" não marca.** É a grafia errada mais comum da frase (16 das 22 perdas), e aceitá-la
levaria a 84 de 90. Mas é também o que o serviço escreve ao ouvir "harmonização", "ionização", "sonorização" ou
"colonização confirmada": em 160 falas parecidas com a frase, sairia assim em 17. A tela passa a responder com a frase certa,
como já fazia com "anonimizada", e a pessoa repete ou clica.

**O que continua possível:** nas mesmas 160 falas parecidas, uma ("a monitorização confirmada", na voz de Portugal) saiu como
"Anonimização confirmada." e marcou. Isso já acontecia. O item fica à vista na tela, e quem aprova a ficha confere antes.

**Limites:** voz sintética não mede a precisão com pessoas. A frase colada em outra, sem pausa, continua sem marcar, de
propósito.

### Com voz de pessoa (30/12/2026, versão 219; RDX-268)

O Luciano falou 5 vezes "radiografia periapical do dente trinta e seis", com o Tipo em destaque. Uma voz, um computador,
uma frase: é um primeiro sinal, não uma medida de precisão.

- As palavras saíram certas em 3 de 5; nas outras 2, "A diografia" e o número separado ("30 e 6"; "30. E6").
- "Periapical" virou achado nas 5: o vocabulário tem um termo com esse nome, e ele vencia o tipo no empate. Agora o tipo
  e o sexo vencem o termo, menos com Achados em destaque ou quando a mesma frase (até o ponto) já tem um achado ou algo não
  entendido ("achado cisto periapical").
- "dente 30 e 6" passa a valer 36, porque 20, 30 e 40 não são dentes: só com o 6 em algarismo e se a fala acaba ali ou
  segue com pontuação, outro dente ou palavra-guia. Com ponto no meio ("30. E6") ou outra continuação, a tela pergunta,
  com o botão "Dente 36". "Dente 30 e uma cárie" não vira dente 31. Número de dente errado não sugere mais achados, como "Dente incluso".

- Também (RDX-271): "idade 30 e 6 anos" é 36, e não de 6 a 30; com ponto no meio ou outra coisa logo depois, a tela
  pergunta. "Remover", "tirar", "excluir" e parecidos antes de "dente 36" valem como "apagar"; antes, acrescentavam o
  dente. "Não remover" e "o paciente vai tirar" não são pedido: viram dúvida, e os dentes ficam como estão. Vale para a frase inteira, até o ponto. Se o pedido de tirar ou corrigir não for
  entendido, o dente vira dúvida. Em "dente 36, 25 a 30 anos", o 25 é idade.

- E (RDX-267): "exame periapical", "raio x periapical" e "radiografia digital periapical" são o tipo, e não um termo. "Dentes
  46, 47 e 30 anos" guarda os dois dentes. Em "dentes 46, 25 e 30 anos", só o 46: 25 e 30 podem ser uma faixa de idade.
- E (RDX-279): "radiografia periapical" é o tipo mesmo quando a frase inteira foi aprendida como sinônimo de um termo, e
  também com Achados aceso. "Periapical" sozinho, com Achados aceso, continua sendo o termo. Nas dúvidas, a sugestão do
  item aceso vem primeiro.
- E (RDX-282): "ótima", "boa" ou "ruim" com outro item aceso viram dúvida com o botão "Qualidade: …"; antes, vinham sem
  sugestão. A dúvida mostra só o que a pessoa falou, sem a palavra-guia que a tela acrescenta ("dentes", "idade").

Essas transcrições são casos de teste em `frontend/testes/vozCuradoria.teste.ts`.
