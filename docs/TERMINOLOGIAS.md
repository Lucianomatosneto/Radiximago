# Terminologias de referência (DeCS 2026)

Atualizado em 06/12/2026 (fase F1 do plano `claude/vtri/PLANO_integracao_DeCS2026_Radix_2026-12-06.md`).

## O que é

O Rádix guarda uma **edição oficial** de uma terminologia num esquema próprio do PostgreSQL, o `terminologia`. Hoje essa edição é o **DeCS 2026**, da BIREME/OPAS/OMS, nos idiomas en, pt, es, es-ES e fr.

Esse esquema é a **camada de referência**:

- é **somente leitura**;
- a curadoria do Rádix nunca altera esses dados;
- as decisões do curador ficam nas tabelas do vocabulário, a partir da fase F3.

| Tabela | Conteúdo |
|---|---|
| `fonte` | A terminologia: sigla, detentor e aviso de copyright |
| `edicao` | Versão (2026), licença, vencimento e situação (`importando`, `ativa` ou `arquivada`). Só pode haver **uma** edição ativa por fonte |
| `importacao`, `arquivo_importado` | Histórico de cargas: quem fez, quando, contagens e SHA-256 de cada XML |
| `descritor`, `descritor_arvore`, `descritor_texto` | Código oficial (D003731, DDCS…), árvores, e nome e anotação por idioma |
| `conceito`, `relacao_conceito` | Conceitos (M…) e relações NRW/BRD/REL |
| `termo` | Um registro por conceito, idioma e texto (normalizado sem acento), com a origem: `mesh`, `bireme` ou `bireme_local` |
| `nota_escopo` | Definição por idioma. **Nunca** é traduzida automaticamente |

**Chave da ligação com o Rádix:** o código do descritor (`descritor.ui`). O texto do termo nunca é usado como identificador.

## Licença (BIR-DIR-317/26)

- **Os XML ficam fora do repositório**, que é público. Ficam em `C:\Radix_Imago\Terminologias`, apontada no `.env` por `RADIX_TERMINOLOGIAS`.
  - O `docker-compose` monta essa pasta **somente leitura** em `/terminologias`, dentro do `radix-api`.
  - O `.gitignore` recusa `dados_licenciados/` e `*decs*.xml/.zip/.gz`.
- **Os testes usam só dados inventados:** `backend/tests/dados/terminologia/vocab_ficticio_*.xml`.
- **Nenhuma rota da API expõe a terminologia.** O teste `test_nenhuma_rota_da_api_expoe_a_terminologia` garante isso.
  - A partir da fase F4, a busca vai usar os termos com limite de resultados e sem exportação (cláusula 5.7).
- **A auditoria guarda só contagens**, nunca termos ou definições.

## Proteção contra alteração

Cada tabela do esquema tem um gatilho, criado na migração `a2c4e6f8b0d1`, que **recusa** `INSERT`, `UPDATE`, `DELETE` e `TRUNCATE`.

- A única exceção é a transação do importador. Ela liga `SET LOCAL radix.terminologia_importador = 'sim'`, que vale só até o fim daquela transação.
- Um erro de programação na curadoria ou na busca não consegue mudar o DeCS.

## Como importar

PowerShell, na pasta do Rádix, com o Docker ligado.

| Passo | Comando | Grava? |
|---|---|---|
| 1. Simular | `docker compose exec radix-api python scripts/importar_terminologia.py` | Não (nem usa o banco) |
| 2. Backup | `pg_dump`, como em `docs/IMPLANTACAO.md` | — |
| 3. Gravar (F2) | `... importar_terminologia.py --aplicar --backup-feito` | Sim. Uma transação; a edição fica `importando` |
| 4. Ativar | `... importar_terminologia.py --ativar` | Sim. A ativa anterior vira `arquivada` |

A mesma edição não entra duas vezes: o importador recusa e nada é gravado.

## O que o leitor trata

Estes pontos vêm da auditoria dos 5 arquivos reais, em 06/12/2026.

1. **O idioma vem do nome do arquivo** (`bireme_decs_<eng|por|spa|esp|fre>2026.xml`), porque o es-ES também declara `LanguageCode="spa"`.
2. **Os arquivos pt, es e fr repetem o inglês** do MeSH (`T…`) e os termos em inglês do DeCS (`engd…`). O inglês entra **só do arquivo inglês**; nos outros, essas repetições são contadas e deixadas de fora.
3. **Nome no formato `Português[English]`:** é separado em duas partes.
4. **Espaços e quebras de linha** em volta dos textos são limpos.
5. **Termo sem `TermUI`** (82 mil no es-ES, e alguns em todos os arquivos) é aceito, com o código vazio.
   - Se o texto for igual a um termo inglês do mesmo descritor, ele **fica** e é contado.
   - No es-ES e no fr, quase sempre é a mesma palavra nas duas línguas (ex.: "abdomen").
   - Os poucos casos de inglês real no arquivo pt (3) vão para a revisão da curadoria (F3).
   - Um código de conceito no lugar do código do termo (`M…`, em D017778) é recusado e contado.
5b. **O mesmo conceito duas vezes no mesmo descritor** (um "esboço" vazio, como em D003142 e D000088642) vira um conceito só. Vale a marca de "preferido" da ocorrência que tem termos.
6. **`IsPermutedTermYN` vazio** vira "desconhecido" (`NULL`), não "não".
7. **Mesmo texto no mesmo conceito e idioma** (comparado sem acento) entra uma vez só. As repetições são contadas.
8. **Termo de outro idioma perdido no arquivo** (prefixo inesperado) é contado, com exemplos (só o código), e deixado de fora.
9. **A equivalência entre idiomas é sempre pelo código** do descritor e do conceito. Por exemplo: o es-ES põe "manchas blancas del esmalte" no conceito de cárie, enquanto o pt tem "Mancha Branca Dentária" como conceito separado.

**Segurança do XML:** o arquivo vem da BIREME (fonte confiável) e é lido com `xml.etree.ElementTree`. Essa biblioteca não busca entidades externas, e o expat atual limita a expansão de entidades.

## Rollback (voltar atrás)

| Nível | Como |
|---|---|
| Edição | `--ativar` com a edição anterior, que volta a ser a usada. Nada é apagado |
| Carga com erro | Automático: a transação é desfeita e a auditoria registra `terminologia_importacao` com `falha` |
| Estrutura | `alembic downgrade e1a3c5e7b9d2`, que apaga o esquema `terminologia` (só dados de referência, reimportáveis), mais o `pg_dump` se for preciso |

## Testes

- `tests/test_terminologia_leitor.py`: leitor e simulação, sem banco.
- `tests/test_terminologia_importacao.py`: carga, rollback, idempotência, ativação, trava de somente leitura, auditoria e ausência de rotas.

Para rodar:

```powershell
docker compose exec radix-api python scripts/rodar_testes.py tests/test_terminologia_leitor.py tests/test_terminologia_importacao.py -q
```

## Fase F3: vocabulário do Rádix ligado ao DeCS (06/12/2026)

É a **camada de curadoria**: o que o Rádix decide sobre o DeCS. Fica em duas tabelas novas, criadas pela migração `b4e6a8c0d2f4`. O esquema `terminologia` não é tocado.

| Tabela | Conteúdo |
|---|---|
| `vocabulario_mapeamento` | Termo do Rádix → descritor do DeCS, numa edição fixa. Guarda o tipo SKOS (`exactMatch`, `closeMatch`, `broadMatch`, `narrowMatch` ou `relatedMatch`) e a situação (`a_conferir`, `validado` ou `rejeitado`), com quem decidiu e quando |
| `vocabulario_rotulo` | Nome do termo em pt, en, es e fr, com a origem (`radix`, `decs` ou `equipe`) e a situação (`a_conferir` ou `validado`) |

**Como rodar** (`scripts/ligar_vocabulario_decs.py`; padrão: simulação):

1. **Gravar:** `--aplicar --backup-feito`.
2. **Relatório para a revisão:** `--relatorio /app/docs/vtri/ligacao_F3_relatorio.json`. Ele tem textos do DeCS; a pasta `backend/docs/vtri/*.json` é ignorada pelo Git.

**Regras:**

- **Termo só com nome em inglês** (318 da carga do VTRI) recebe o **nome oficial em português** do DeCS. O nome em inglês vira sinônimo, para a busca continuar a achá-lo até a F4.
- **Nome da tela do Rádix** continua igual. Se o DeCS usa outro nome, a ligação entra como `closeMatch` e a diferença vai para a revisão da professora.
- **Definição em português:** vem da nota de escopo do DeCS, com a fonte. Nunca substitui texto de curador e nunca é traduzida automaticamente.
- **Sinônimos:** só os do conceito **preferido**. Termos de conceitos mais específicos não são sinônimos.
- **Situação inicial:** tudo nasce `a_conferir`. A validação vem nas telas da F5.

**Simulação com os dados reais (sem banco):**

- Os 403 itens entram: 318 ganham o nome oficial em português e 20 são termos da equipe sem DeCS.
- **383 ligações:** 357 `exactMatch` e 26 `closeMatch`, estas para revisão. Exemplo: "Panorâmica" ↔ "Radiografia Panorâmica".
- **383 definições** em português.
- **623 sinônimos** em português.
- **Rótulos:** en 403, es 400, fr 383.

**Desfazer:**

- `scripts/carregar_vtri_provisorio.py --desativar` desativa os termos criados pela carga, sem apagar nada; ou
- `alembic downgrade a2c4e6f8b0d1` mais a restauração do backup.

## Fase F4: busca em 5 idiomas (06/12/2026)

`app/modules/terminologia/busca.py`. O que a pessoa digita passa por este caminho:

1. O texto digitado em pt, en, es, es-ES ou fr, ou o código (ex.: `D003731`), é comparado **exatamente** com os termos do DeCS, sem acento e sem diferença de maiúsculas.
2. O texto encontrado leva ao **descritor**.
3. O descritor leva aos **termos do Rádix ligados** a ele (`vocabulario_mapeamento`).
4. Esses termos entram na busca que já existia: nome, sinônimos e fichas ligadas.

| Onde | O que muda |
|---|---|
| `busca_texto.termos_relacionados` | Além do nome e dos sinônimos do Rádix, traz os termos alcançados pelo DeCS. Isso vale para a busca por palavras e para os termos `texto:` |
| `GET /search` | Novo campo `explicacao_busca`: para cada texto buscado, os termos que vieram pelo DeCS e por quê. Mostra o descritor, o idioma, se bateu no nome preferido, num sinônimo ou num conceito mais específico, e a situação da ligação |
| `GET /vocabulario/sugestoes-multilingue?q=&idioma=` | Autocompletar: termos do Rádix cujo descritor tem um termo do DeCS que **começa** com o que foi digitado. Exige login, pelo menos 3 letras e devolve no máximo 10 |

**Regras:**

- **Edição:** só a edição **ativa** do DeCS é usada.
- **Situação da ligação:** ligações `a_conferir` e `validado` entram na busca; `rejeitado` nunca entra. A explicação mostra a situação, para a tela avisar quando a ligação ainda não foi conferida.
- **Licença:** a resposta traz só o texto que bateu com o que a pessoa digitou. Nunca devolve listas do DeCS.
- **Busca no texto livre da ficha:** continua com o dicionário português, porque a ficha é escrita em português. Os outros idiomas chegam pelo vocabulário.

## Fase F5 (API): curadoria das ligações (07/12/2026)

`app/modules/vocabulario_ligacao_router.py`. As telas usam estas rotas (desenho aprovado em 07/12/2026; ver "Fase F5 (telas)" abaixo).

| Rota | Quem | O que faz |
|---|---|---|
| `GET /vocabulario/ligacoes?filtro=&q=&skip=&limit=` | curadoria (admin, suporte, curador) | Lista as ligações da edição ativa, até 100 por página, com o nome oficial em pt, en, es e fr, os nomes do Rádix por idioma e contagens. Filtros: `a_conferir`, `validado`, `rejeitado` e `nome_diferente` (tipo ≠ igual) |
| `POST /vocabulario/ligacoes/{id}/decisao` | admin, curador | `{"acao":"validar"\|"rejeitar","tipo":"exactMatch…","justificativa":"…"}`. Validar confirma também os nomes por idioma ainda "a conferir". Grava quem decidiu e quando, com auditoria (`vocabulario_ligacao_decidida`) |
| `PUT /vocabulario/rotulos/{id}` | admin, curador | Corrige ou confirma o nome num idioma. Texto trocado passa a ter origem `equipe`. Auditoria: `vocabulario_rotulo_conferido` |
| `GET /vocabulario/fonte-oficial` | curadoria | Tela "Terminologias": edição ativa, licença, conteúdo por idioma, importações (com o SHA-256 de cada arquivo) e situação das ligações |
| `GET /vocabulario/descritor-do-achado?texto=&idioma=` | qualquer pessoa com login | "?" do achado na imagem aberta: um descritor por pedido. Traz o código, os nomes do Rádix em en/es/fr (camada de curadoria), a definição oficial (nota de escopo do conceito preferido) no idioma da tela (sem ela, em português) e os links da fonte e do MeSH. Ligação rejeitada ou inexistente: 404 |
| `GET /vocabulario/descritores-ligados` | curadoria | Lista de achados da curadoria (07/12/2026): para cada termo com ligação não rejeitada, o código e os nomes oficiais pt/en/es/fr. A tela mostra "D016399 · DeCS: Abscesso Periapical" ao lado do termo e também acha o termo pelo nome oficial em outro idioma. O curador continua escolhendo o termo do Rádix. Só os descritores ligados, nunca o vocabulário inteiro |

Uma ligação **rejeitada** sai da busca (F4). O DeCS (esquema `terminologia`) nunca muda.

## Fase F5 (telas, 07/12/2026)

Desenho aprovado pelo Luciano em 07/12/2026. Todas as telas em pt, en, es e fr e sempre com o crédito da fonte.

| Tela | Onde | O que mostra |
|---|---|---|
| Busca do estudante | Pesquisa avançada, caixa de termos (`BuscaTermos` com `multilingue`) | Enquanto se digita, também sugere termos do Rádix achados pelo DeCS em outro idioma ("encontrado por “Dental Caries” · inglês", com o código). Depois da busca, a caixa **"Por que estas imagens apareceram"** (`ExplicacaoBuscaDecs`) conta o caminho e avisa quando a ligação ainda está a conferir |
| Imagem aberta | "?" de cada marcação (`DefinicaoAchado`) | Termo do DeCS ligado ao achado: código, nomes em en/es/fr, definição oficial (substitui a do Vocabulário; a ficha do achado continua com prioridade), links DeCS/MeSH, crédito e "Material de ensino. Não é laudo nem diagnóstico." |
| Curadoria das ligações | `/vocabulario/ligacoes` (admin e curador decidem; suporte só consulta) | Filtros com contagens (a conferir, nome diferente do DeCS, validadas, rejeitadas), busca pelo termo, tipo da relação (5 tipos SKOS), nomes por idioma editáveis, justificativa, Validar/Rejeitar |
| Terminologias | `/integracoes/terminologias` (curadoria; link em Integrações e em Vocabulário) | Somente leitura: edição ativa, licença (avisa quando o vencimento não foi registrado), ligações, conteúdo por idioma (es-ES = só busca) e histórico das importações com o SHA-256 |

Testes: `backend/tests/test_curadoria_ligacoes_decs.py` e `auditoria/ferramentas/frontend-testes/telas/decs-f5.test.tsx` (dados inventados).

## Fase F6 (validação): medição da busca nas imagens (07/12/2026)

`app/modules/terminologia/avaliacao.py` e `scripts/medir_busca_multilingue.py`. **Somente leitura**: a transação é aberta como `READ ONLY`, então não precisa de backup.

```powershell
docker compose exec radix-api python scripts/medir_busca_multilingue.py
```

**Método**
- **Padrão-ouro:** as fichas aprovadas, de imagem ativa, que o curador ligou ao termo do Rádix (`curation_termos`). É o julgamento do especialista que já está no sistema.
- **Consulta:** o nome preferido do descritor em cada idioma (pt, en, es, es-ES, fr).
- **Busca:** a mesma condição de texto do `/search`.
- **Medidas:** precisão, revocação e F1 (micro e macro), separadas por idioma e pela situação da ligação.
- **Linha de base:** a mesma consulta com a ponte do DeCS desligada, para mostrar o ganho da F4.
- **Tempo do autocompletar:** p50 e p95, com a meta de p95 abaixo de 300 ms.

**Licença:** o resultado contém só códigos, contagens e medidas, nunca textos do DeCS.

**Limite:** só entram as ligações cujo termo tem ao menos uma imagem relevante. O número de imagens do acervo limita o tamanho da amostra, e isso deve ser dito na dissertação.

## Fase F6 (validação): revisão independente e kappa (07/12/2026)

Esta etapa mede quanto a professora e um segundo revisor concordam sobre as ligações ao DeCS.

- **Tela:** `/vocabulario/revisao-independente`. Administrador e curador respondem; o link fica em Vocabulário e na curadoria das ligações.
- **Revisão cega:** cada revisor vê só o termo do Rádix e o descritor (código e nome oficial). Não vê o tipo proposto, a decisão oficial nem as respostas dos outros.
- **Resposta:** um dos 5 tipos SKOS ou "rejeitar". Teclas 1 a 6 escolhem a resposta; Enter salva.
- **Gravação:** cada parecer fica em `vocabulario_revisao_independente` (migração `c6e8a0b2d4f6`), com auditoria `vocabulario_revisao_independente`. O parecer **não muda** a ligação. A decisão oficial continua na curadoria das ligações e deve ser tomada depois, por consenso.
- **Concordância:** `GET /vocabulario/revisao-independente/concordancia`, só para o administrador e só com números agregados. Mostra o kappa de Cohen de cada par de revisores, de dois modos:
  - (a) nas 6 respostas;
  - (b) só "aceitar x rejeitar".
  A leitura do valor segue Landis & Koch (1977).
- **Desfazer:** `alembic downgrade b4e6a8c0d2f4`. Apaga só a tabela e os pareceres.
- **Pendência:** o segundo revisor ainda não foi definido. A participação dele pode precisar entrar no CEP/TCLE; confirmar com o orientador.

## Cada idioma do site com os seus termos (07/12/2026)

Pedido do Luciano: no site em português aparecem só o nome e os sinônimos em
português; em inglês, só os em inglês; e assim por diante. Vale para três
telas: **Vocabulário controlado**, **Ligações com o DeCS** e a **lista de
achados da ficha** (curadoria).

- **Um descritor por vez**, em ordem alfabética no idioma do site (sem
  diferença de maiúsculas e acentos). Setas ‹ › (e as teclas ← → fora das
  caixas de texto) passam para o anterior e o seguinte; na lista de achados,
  ↑ ↓ e Enter.
- **Caixa de busca** para achar um descritor pelo nome (em qualquer idioma),
  sinônimo ou código.
- **Ícone de globo** dentro do cartão: abre o nome e os sinônimos nos outros
  idiomas. No Vocabulário, dá para acrescentar ou tirar sinônimos de cada
  idioma por ali; nas Ligações, conferir o nome em cada idioma.
- Termo sem nome no idioma do site: aparece em português, com o aviso
  "ainda sem nome em …".
- A ficha **continua guardando o termo do Rádix (em português)**: só a tela muda.

| O quê | Onde |
|---|---|
| `sinonimos_termo.idioma` (pt/en/es/fr; vazio = português) | migração `d8f0b2c4e6a8` (só acrescenta a coluna) |
| `GET /vocabulario?com_nomes=true` | nome do termo em en/es/fr (`vocabulario_rotulo`); só perfis que preenchem/conferem fichas |
| `POST /vocabulario/termos/{id}/sinonimos` | aceita `idioma` (a tela manda o idioma do site, ou o escolhido no globo) |
| `GET /vocabulario/ligacoes?idioma=en` | ordem alfabética e busca pelo nome no idioma; devolve os sinônimos com o idioma |

**Sinônimos antigos (sem idioma).** A carga do VTRI guardou sinônimos em pt,
en e es juntos. O script `scripts/classificar_idioma_sinonimos.py` preenche
o idioma de cada um, nesta ordem: arquivo do VTRI (se estiver no servidor),
nome do termo em cada idioma, termos do descritor do DeCS ligado, termo igual
em outro descritor do DeCS. Só lê o DeCS (nenhum texto é copiado), nunca
troca um idioma já preenchido e grava a auditoria
`vocabulario_sinonimos_idioma` (só contagens). O que não for descoberto fica
como português e aparece no relatório.

```powershell
docker compose exec radix-api python scripts/classificar_idioma_sinonimos.py            # simula
docker compose exec radix-api python scripts/classificar_idioma_sinonimos.py --aplicar  # grava
```

### Definição no idioma do site (07/12/2026)

A descrição do termo também segue o idioma do site (cartão do Vocabulário e
"?" da imagem aberta). Para cada idioma, nesta ordem:

1. a definição **escrita pela equipe** nesse idioma (tabela nova
   `vocabulario_definicao`, migração `e0a2c4e6f8b0`, sempre com a fonte);
2. a **definição anterior** do termo (`termos_vocabulario.definicao`), se
   for desse idioma — a da carga do VTRI veio do MeSH e conta como inglês
   (a fonte diz "MeSH"/"inglês"); a escrita pelo curador, como português;
3. a **definição oficial do DeCS** nesse idioma (nota de escopo do conceito
   preferido do descritor ligado), lida do DeCS com o crédito — nunca copiada.

| O quê | Onde |
|---|---|
| `GET /vocabulario/termos/{id}/definicoes` | as 4 definições do termo, com a origem (equipe, antiga, DeCS); perfis de curadoria; um termo por pedido |
| `PUT /vocabulario/termos/{id}/definicoes/{idioma}` | a equipe escreve (ou apaga, com texto vazio) a definição num idioma; exige fonte; auditoria `vocabulario_definicao_idioma` |
| `GET /vocabulario/definicao?texto=&idioma=` | "?" da imagem: a da equipe no idioma; senão a antiga, com `idioma_definicao` (a tela prefere a oficial do DeCS quando a antiga é de outro idioma) |

Nada foi copiado nem apagado: a definição antiga continua no banco.
