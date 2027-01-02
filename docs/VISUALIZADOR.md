# Visualizadores de imagem do Rádix

## Qual visualizador abre hoje (conferido no código em 01/01/2027)

| Onde | O que abre |
|---|---|
| Imagem única: Pesquisa, Minhas imagens, Compartilhadas comigo, tela da imagem aprovada, segunda opinião e radiografia na Curadoria | O **visualizador nativo** do Rádix (`VisualizadorNativo2D`, motor Cornerstone3D), sem alternativa (RDX-312 e RDX-332). Se a imagem não abre, a tela diz o motivo e oferece "Tentar de novo" |
| Tomografia na Curadoria | A **Estação de trabalho**, embutida na tela |
| Tomografia no visualizador em sequência (Pesquisa, Minhas imagens, Compartilhadas comigo) | O visualizador nativo, que passa os cortes; o botão "Estação de trabalho" abre a Estação |
| Tomografia na tela da imagem aprovada e na segunda opinião | O visualizador nativo, sem botão da Estação |
| Imagens enviadas, recebidas ou para analisar | O nativo, também na tomografia com qualquer número de cortes (RDX-312). A tomografia que a Estação sabe montar (CT, MR ou PT, com 10 cortes ou mais) tem o botão **Estação de trabalho**, que abre sem a ficha: dá para ver e medir, mas não pintar. Quem pode abrir é o mesmo de antes; a portaria das imagens confere cada pedido (RDX-382) |
| Várias imagens lado a lado, no visualizador em sequência | O nativo, em todos os tamanhos do seletor (até 20 quadros, RDX-311), com o exame DICOM disponível. Se alguma imagem da página não tem exame DICOM, a página aparece em figuras paradas |
| Tela "Imagens selecionadas" | O nativo na imagem em foco; as outras aparecem como figura parada |

O visor abre pelo **número do estudo** (`study_instance_uid`), que o servidor informa em cada lista. Antes, a tela o tirava de dentro do link do OHIF (`viewer_url`), que sai na etapa 3.

**Exame com mais de uma série** (imagem de localização, série gerada pela Estação): abre a série da imagem. O visor pergunta ao servidor (`GET /visualizador/serie/{id}`, com a mesma permissão da portaria) só quando o estudo tem mais de uma. Se o servidor não responde, a tela diz e oferece "Tentar de novo", em vez de abrir outra série sem avisar. Se o cadastro não sabe a série, abre a primeira com cortes (RDX-327).

**Decisão em vigor (31/12/2026):** só o visualizador nativo. Nenhuma tela abre ou cita o OHIF. O contêiner, a configuração e os testes dele ficam até a etapa 3 (RDX-313), para poder voltar a uma versão anterior.

As seções abaixo são o registro de cada mudança, com data. As anteriores a 15/12/2026 que dizem "o OHIF continua sendo o visualizador das radiografias" ou que a Estação abre sozinha por cima do visualizador descrevem aquela época: **vale a tabela acima**.

## O OHIF, fora das telas desde a RDX-332

Os ajustes do Rádix no **OHIF Viewer v3.9** ficam em `ohif/app-config.template.js`,
que é carregado por ele. Nenhum ajuste de visualização, no nativo ou no OHIF, muda o
arquivo DICOM: só muda a forma de ver a imagem na tela.

## Mouse prático (todos os visualizadores, 23/11/2026)

| Ação | Resultado |
|---|---|
| Roda do mouse | Zoom no ponto do cursor. Na tomografia, a roda passa os cortes e **Ctrl + roda** dá zoom |
| Botão esquerdo (arrastar) | Move a imagem |
| Botão direito (arrastar) | Brilho e contraste (janela/nível) |
| Botão do meio (arrastar) | Zoom |
| Duplo clique | A imagem volta a caber no quadro |

No quadro **3D** da tomografia, o botão esquerdo **gira o volume**, que é o comportamento do OHIF.

## Tamanho real (todos os visualizadores, 23/11/2026)

- **1:1**: um pixel da imagem ocupa um pixel da tela.
- **Tamanho real**: mostra a imagem em milímetros de verdade. Para isso, a
  imagem precisa ter a medida do pixel (`PixelSpacing` ou
  `ImagerPixelSpacing`) e a tela precisa ter sido calibrada uma vez.
- **Medida duvidosa na tomografia** (24/11/2026): se uma tomografia (CT) diz que
  o campo da imagem passa de **35 cm** (o maior lado × a medida do pixel), a
  medida não é confiável, porque é maior que uma cabeça. Nesse caso, o
  "Tamanho real" fica desligado, e a dica explica o motivo e o tamanho que o
  arquivo informa; o 1:1 continua funcionando. É o caso das 2 tomografias do
  acervo (base pública STS-Tooth/Integrity): os arquivos originais informam
  pixel de **1,0 mm** em 512 × 512, ou seja, um campo de 51 cm. A conta estava
  certa, mas o dado não, e por isso a imagem ficava enorme (3,86x).
- **Calibrar tela** (aprimorada em 23/11/2026, conforme a especificação do Luciano). Há três jeitos:
  - **Cartão** (padrão, o mais preciso): um passo a passo guiado. A barra é ajustada até a largura de um cartão bancário (85,6 mm, padrão ISO/IEC 7810), com ajuste fino de 1 px.
  - **Régua**: a barra é ajustada até medir 50, 100 ou 150 mm numa régua encostada na tela, também com ajuste fino de 1 px. Serve para quem não tem cartão à mão.
  - **Tamanho da tela**: de 11,6" a 49", ou "Outro tamanho", com o valor conferido entre 5 e 120 polegadas. O Rádix calcula pela resolução da tela. É **só uma ajuda**, porque as polegadas anunciadas não garantem a escala.
- A calibração fica **salva neste navegador**, com o método, a data, a resolução e o zoom da tela. Só o **Salvar** grava; **Cancelar** não mexe na calibração anterior. **Recomeçar** volta a barra ao início, e **Apagar calibração salva** remove a calibração.
- **Situação**, ao lado dos botões:
  - **Tela não calibrada**;
  - **Tela calibrada**;
  - **Recalibrar a tela**: a resolução ou o zoom da tela mudaram desde a calibração (outro monitor, por exemplo).
  - Depois de salvar, aparece "Calibração concluída ✓".

## Painel "Tomografia" (23/11/2026, revisto no mesmo dia)

O painel aparece só quando a série aberta é uma tomografia, ou seja, modalidade
CT com vários cortes. Os controles ficam **em coluna, à direita da imagem**, e
o painel é recolhível.

| Grupo | Opções | Como funciona |
|---|---|---|
| Planos | Axial · Sagital · Coronal · 3D | Cada plano é marcado ou desmarcado com um clique, e a tela mostra **só os planos marcados**: 1 plano ocupa um quadro, 2 ficam lado a lado, 3 ficam três lado a lado e 4 ficam em 2 × 2. O último plano marcado não desmarca. O exame abre com os 4. O Rádix registra no OHIF um protocolo para cada combinação (`radix-planos-…`), com quadros de volume (reconstrução multiplanar) |
| Janela | Osso · Partes moles · Dentes · Original | Valores em HU: Osso 3000/900, Partes moles 1000/150 (escolhidas em 23/11/2026 comparando no exame TC01 do acervo; as antigas 2000/500 e 400/40 ficavam estouradas na TCFC), Dentes 3000/1000. Quando o exame **não está em HU** (por exemplo, valores de 0 a 4095), o Rádix acha o ar e o pico das partes moles no próprio exame e converte as janelas para a escala dele (ar = −1000 HU; pico = 40 HU). "Original" volta à janela do exame |
| 3D | (só osso) | O quadro 3D abre direto com o volume **só do osso**, usando a predefinição `CT-Bone`, convertida para a escala do exame do mesmo jeito |
| Espessura | 0,625 · 2 · 5 · 10 mm | 0,625 mm é o corte fino. As outras espessuras fazem um "corte grosso" pela **média** dos cortes, como nos programas de TCFC |
| Referência | Linhas de referência | Em cada quadro de plano aparece a linha do corte que está no **quadro ativo**, aquele em que o curador está passando os cortes. Usa a ferramenta `ReferenceLines` do OHIF. Vem ligada; o botão desliga e liga |
| Miniatura | (automática) | Com **um plano só** na tela, abaixo da data, no canto de cima à esquerda, aparece uma miniatura com a linha do corte aberto: no axial, o sagital com uma linha horizontal; no coronal, o sagital com uma linha vertical; no sagital, o coronal com uma linha vertical. A miniatura é montada do próprio volume carregado. Com mais de um plano na tela ela não aparece, porque as linhas de referência ficam nas imagens grandes |

**Quadro de informações ao lado da tomografia (corrigido em 30/11/2026):** com
as informações da imagem abertas ao lado ("Quadro ampliado"), o quadro fica à
direita do **conjunto** dos quadros da tomografia (axial, sagital, coronal e 3D),
com a altura toda, e o painel "Tomografia" acompanha a área das imagens
encolhida. Antes o quadro se encaixava ao lado só do axial e cobria o sagital e o
painel.

## Reconstrução panorâmica (23/11/2026)

1. Na Curadoria, com uma ficha de tomografia aberta, o atalho
   **"Reconstrução panorâmica"** abre a tela de traçar a curva
   (`/curadoria/reconstrucao`).
2. O curador escolhe a altura do corte axial e a faixa MIP, até a arcada
   aparecer inteira. Depois clica pontos no meio da arcada, de um lado ao
   outro. A tela mostra uma prévia da curva suave, a mesma spline do
   servidor.
3. Ele ajusta a faixa da panorâmica, o intervalo e a largura dos cortes e
   clica em **Gerar**.
4. No visualizador, o painel "Tomografia" ganha o grupo **Reconstrução**,
   com os botões **Panorâmica reconstruída** e **Cortes transversais**. Cada
   botão abre num quadro só a série mais nova daquele tipo. Os botões de
   Visualização voltam à tomografia.

### Canal mandibular (23/11/2026)

1. Na tela de reconstrução, em **Reconstruções já feitas**, o curador clica
   em **Marcar canal mandibular**. A panorâmica gerada aparece.
2. Ele clica pontos ao longo do canal, do forame mandibular ao forame
   mentual. Depois clica em **Outro lado** e marca o segundo canal. O 1º
   traçado fica amarelo e o 2º, ciano.
3. Em **Gravar canal**, o servidor gera duas séries novas, em cor: **Panorâmica
   com canal** (o traço) e **Cortes com canal** (uma marca na altura do canal
   em cada corte, sobre a faixa da panorâmica).
4. No visualizador, o grupo **Reconstrução** do painel Tomografia ganha os
   botões **Panorâmica com canal** e **Cortes com canal**.

Limite: a panorâmica mostra a altura do canal ao longo da arcada, mas não se
ele está mais para lingual ou vestibular. Nos cortes, a marca indica só a
altura. É material de ensino, não diagnóstico.

As séries geradas ficam no mesmo exame, para visualizar e ensinar. Elas não entram na fila da curadoria. Regras completas: `docs/REGRAS_DE_NEGOCIO.md`, seção 1.13.

**Limitações conhecidas:**

- A tomografia odontológica (TCFC/CBCT) nem sempre usa unidades Hounsfield
  calibradas. Por isso, as janelas são pontos de partida, e o ajuste fino é
  feito com o botão direito do mouse.
- O OHIF não tem reconstrução panorâmica curva nem cortes transversais ao
  longo da arcada. Por isso o Rádix gera esses recursos no servidor, como
  séries novas (seção acima).
- O canal mandibular é marcado na panorâmica (seção acima). A posição vestibulolingual dele não é marcada.

## Estação de trabalho da tomografia (30/11/2026, etapa 1a)

Além do OHIF, a tomografia pode ser aberta na **Estação de trabalho**, um
visualizador do próprio Rádix montado com o mesmo motor gráfico do OHIF
(cornerstone3D 5.24), mas com tela, painéis e ferramentas nossos. O botão
**"Estação de trabalho"** aparece no visualizador de imagens sempre que a imagem
é uma série de tomografia; ele abre `/estacao?estudo=<UID>&serie=<UID>` numa
nova aba. O OHIF continua disponível e é a alternativa se algo falhar.

**Qualidade (pedido do Luciano: "sem perder qualidade no MPR").** O motor pode
reduzir o volume na placa de vídeo para economizar memória ("lossy
downsampling"). Na Estação isso fica **desligado** em todas as fases (no fim,
durante a interação e durante a carga), e a interpolação entre voxels é linear.
A barra de baixo mostra **"Resolução total · sem redução"** e o tamanho do
voxel; se um dia o motor precisar reduzir, ela mostra o aviso em amarelo em vez
de mostrar uma imagem pior sem dizer. Código: `frontend/src/lib/estacao/motor.ts`.

| Parte da tela | O que tem |
|---|---|
| Barra de cima | Voltar, nome da série, **layouts** (2 × 2 com 3D, plano principal grande + três, três planos lado a lado, um quadro), atalhos, tela cheia, painel |
| Barra da esquerda | Ferramenta do botão esquerdo: **Linhas** (mover e GIRAR os planos — MPR oblíquo), janela, mover, zoom; medidas: **distância, ângulo, densidade (HU), área elíptica, retângulo e seta**; restaurar ângulos, restaurar zoom e foto do quadro (PNG) |
| Quadros | Axial (vermelho), sagital (amarelo), coronal (verde) e 3D (azul). A cor é do plano mostrado, também em série gravada em coronal ou sagital. Cada quadro mostra a cor das suas linhas, as **letras de orientação** (D/E, A/P, S/I, que acompanham o plano girado), corte, zoom e janela, e a régua de escala em mm. Duplo clique amplia/restaura |
| Painel da direita | Série (se houver mais de uma), matriz, voxel e escala; **janelas** Osso 3000/900, Partes moles 1000/150, Dentes 3000/1000, Implante 4000/1500, Original, Inverter e Nitidez (só na tela); **espessura** fino/1/2/5/10 mm em **MIP, Média ou MinIP** (o "fino" é a resolução original); planos oblíquos; **3D** com predefinições, limiar, vistas, recorte e foto (etapa 1c, abaixo); **lista de medidas** com apagar uma ou todas |
| Barra de baixo | Posição (mm) e densidade sob o cursor, carga do volume e o selo de qualidade |

**Nova tela (RDX-038, desligada por padrão).** O botão "Nova tela", no alto, põe a imagem em 65% ou mais da janela e junta o painel em seis modos: Ver, Medir, Reconstruir, Segmentar, Planejar e Ensinar. O mesmo botão volta à tela anterior. A escolha fica no navegador, e o exame aberto não muda. Em Segmentar, enquanto o volume carrega, o painel diz que as ferramentas de pintura esperam por ele, com a porcentagem; o painel não rola para o lado (RDX-222).

Mouse nos planos: esquerdo = ferramenta escolhida; direito = janela; meio =
mover; roda = cortes; Ctrl + roda = zoom. No 3D: esquerdo gira, meio move,
direito e roda dão zoom. Teclado: L W M Z (navegação), D A H R Q T (medidas),
1–4 (layouts), F (tela cheia), I (inverter), P (painel), ? (atalhos), Esc
(volta às Linhas).

**Exames fora de HU.** Muitas TCFC vêm em 0–4095. A Estação acha o ar e o pico
das partes moles no próprio exame e converte (ar = −1000 HU; pico = 40 HU), a
mesma regra do OHIF; janelas, densidade e limiar do osso usam essa conversão
(o valor aparece com "≈").

**Acesso às imagens.** A Estação pede as imagens em `/dicom-web` **da própria
tela**; o Next.js repassa para a **portaria das imagens** (`radix-orthanc-cors`,
variável `RADIX_DICOMWEB_INTERNO`), que confere o login e se a pessoa pode ver
aquele estudo, exatamente como no OHIF. A senha do Orthanc nunca chega ao
navegador. Nada é gravado: medidas, janelas e ângulos ficam só na tela.

### Linhas mais práticas e guia do primeiro acesso (01/12/2026)

Pedido do Luciano: *"mais prático para manipular as barras... que qualquer leigo
no primeiro acesso consiga trabalhar"*.

- **Bolinhas de girar sempre visíveis**, maiores (raio 7 px) e preenchidas com a
  cor do plano; **área de clique maior** (16 px nas bolinhas, 10 px nas linhas).
  A ferramenta "Linhas" do Radix (`frontend/src/lib/estacao/linhas.ts`) entra no
  lugar da do motor com o mesmo nome; o cálculo de mover e girar continua o do
  cornerstone3D.
- **Girar sem arrastar**, no painel "Planos oblíquos": botões de 1° e 5° nos dois
  sentidos, teclas **[ ]** (1°) e **Shift + [ ]** (5°), e o **ângulo digitado**
  (vai direto a ele). Gira as linhas do quadro ativo em volta do cruzamento
  (fórmula de Rodrigues, `cena.girarLinhas`). A **inclinação** de cada plano
  aparece no painel e no canto do quadro (∠ 12,5°).
- **Símbolo de girar** (seta em arco) dentro de cada bolinha.
- **Controles no canto de cada quadro**, para quem não usa botão do meio nem
  Ctrl + roda: lupas (zoom + e −), **cruz de setas** (aperte e arraste para mover
  a imagem) e **sol** (aperte e arraste: para os lados muda o contraste, para
  cima clareia e para baixo escurece; o 3D não tem). Pelo teclado, as setas
  movem 10 px por toque (`cena.zoomPasso`, `moverArrastando`, `janelaArrastando`).
- **Dica da ferramenta** na barra de baixo: o que o botão esquerdo faz com a
  ferramenta escolhida.
- **Guia rápido** de 5 passos (quadros, linhas, mouse, medidas, painel): abre
  sozinho no primeiro acesso (lembrado só neste navegador, sem dado pessoal) e
  de novo pelo botão **?** da barra de cima.

### Série por angulação (etapa 1b, 30/11/2026)

Pedido do Luciano: *"gerar séries originadas do volume pela angulação desejada,
diferente da aquisição original"*. Só **curador e administrador** veem o
painel **"Gerar série por angulação"** (o servidor confere de novo).

1. Com a ferramenta **Linhas**, gire os planos até o corte ficar alinhado com a
   estrutura (ex.: longo eixo de um dente).
2. Clique no quadro cujo plano vai ser a série (axial, sagital ou coronal).
3. No painel: trecho **de/até** em mm (medido a partir do corte atual, ao longo
   da perpendicular), **intervalo** entre cortes e um nome opcional. A
   espessura e o modo (fino, MIP, Média, MinIP) são os da seção "Espessura do
   corte".
4. **Gerar série no estudo** → confirmação → o servidor calcula e grava.

Como o servidor calcula (`backend/app/modules/reconstrucao/motor.py`,
`plano_obliquo` e `corte_obliquo`): cada pixel é o valor do volume naquele
ponto, por **interpolação trilinear**; o pixel tem o tamanho do **menor voxel**
do exame (nada é reduzido) e a imagem cobre toda a tomografia vista naquele
plano. Na faixa, vários planos a cada voxel são combinados (média, máximo ou
mínimo). Limites: até 400 cortes, 2048 pixels por lado e um teto de cálculo por
pedido; uma reconstrução por vez no servidor.

Como grava (`dicom_derivado.gerar_instancia_reformatada`): série **nova** de
**tomografia reformatada** (CT Image Storage, `ImageType`
DERIVED\SECONDARY\REFORMATTED) **no mesmo estudo** e no mesmo referencial
(`FrameOfReferenceUID`), com a **posição e a orientação** de cada corte, a
referência à série de origem e a descrição dos parâmetros. Assim a série nova
abre como volume no OHIF e na própria Estação: o 1º quadro passa a se chamar
**"Plano da série"** e mostra os cortes como foram gerados, e os outros planos
continuam funcionando. Quem gerou, quando e com quais parâmetros ficam na
tabela `reconstrucoes_mpr` (plano `obliquo`) e na auditoria
(`reconstrucao_obliqua`). A tomografia original não muda, e os cortes gerados
não entram na fila nem na pesquisa como imagens novas.

Rotas: `POST /reconstrucao/serie/{serie_uid}/obliqua` e
`GET /reconstrucao/serie/{serie_uid}/obliqua` (lista). Testes:
`backend/tests/test_serie_obliqua.py` (plano reto reproduz o corte original;
uma esfera continua um disco do mesmo raio em qualquer ângulo; faixa; DICOM
gerado; permissões) e as telas da Estação.

### 3D avançado (etapa 1c, 30/11/2026)

Seção **3D** do painel (`frontend/src/lib/estacao/transferencia.ts`, funções puras e
testadas, e `cena.ts`):

| Recurso | Como funciona |
|---|---|
| Predefinições | **Osso** (limiar automático de Otsu acima das partes moles), **Dentes** (Otsu de novo, só com o que é mais denso que o osso: esmalte, dentina, restaurações), **Pele** (superfície do rosto, −500 HU), **Vias aéreas** (o contrário: só o ar, em azul, −450 HU; usar o recorte para tirar o ar de fora da cabeça) e **MIP 3D** (projeção de máxima intensidade, parecida com uma radiografia em qualquer ângulo, sem sombra) |
| Limiar | Ajuste manual em HU (convertido para a escala do exame); trocar a predefinição volta ao automático |
| Vistas | Frente, Trás, Direita, Esquerda, Cima, Baixo (câmera no sistema do paciente) |
| Recorte 3D | Uma caixa por eixo (D–E, A–P, I–S, com os lados lidos das direções do volume), seis planos de corte. Só o 3D muda; os planos continuam inteiros. A caixa é reposta quando o 3D gira (o motor mexe nos planos de corte a cada giro) |
| 3D fino | Mais amostras por raio (metade da distância): mais nítido, um pouco mais lento |
| Foto do 3D | PNG do quadro 3D, mesmo com outro quadro ativo |

Conferido num Chrome com o volume sintético: dentes sem o osso, MIP, vista lateral, pele, e o recorte que continua valendo depois de girar o 3D.

### A Estação como tela da tomografia (04/12/2026)

Decisão do Luciano (01/12/2026, "Tudo na Estação"): **a tomografia abre na
Estação de trabalho**; o OHIF continua sendo o visualizador das radiografias.

| O quê | Como funciona |
|---|---|
| Abrir | No visualizador em sequência (Pesquisa, Minhas imagens, Compartilhadas comigo), com **uma imagem na tela** e a imagem atual sendo uma tomografia (série de cortes), a Estação abre sozinha por cima do visualizador, já na série da ficha. Na **grade** (várias imagens lado a lado), continua o visualizador. Se a lista de séries do exame não chega, continua o visualizador |
| Voltar | O botão **"Visualizador"** volta ao visualizador antigo (OHIF, com o painel "Tomografia") daquela imagem; o botão **"Estação de trabalho"** da barra reabre |
| Sequência | **‹ 2/5 ›** no alto: passa para a imagem anterior ou a próxima sem sair. Radiografia volta ao visualizador; outra tomografia abre na Estação. Com a Estação na tela, as teclas (setas, Esc, R) são dela, não do visualizador |
| Barra de ações | **Imprimir** (prancha), **⬇ Imagens (ZIP)**, **⬇ DICOM (ZIP)**, **★ Minhas imagens** e **Enviar** (para o meu e-mail ou para outra pessoa do Rádix). São as mesmas ações, com as mesmas regras, da barra do visualizador; o resultado (salva, erro) aparece na própria barra |
| Ficha | Primeira seção do painel da direita: **Ficha da curadoria e anotações** — a mesma descrição do "i" do visualizador (exame, achados, marcações, descrição didática), as **Minhas anotações** e o número da imagem |

A página `/estacao?estudo=...` continua existindo, e as imagens enviadas também a usam (sem ficha, sem barra de ações
e sem navegação), para abrir uma série da pasta pessoal.

### Panorâmica a partir do volume (04/12/2026)

Seção **Panorâmica (a partir do volume)** do painel da Estação:

1. No axial, a pessoa passa os cortes (roda do mouse) até a arcada aparecer
   inteira e clica em **Traçar arcada no axial**.
2. Cada clique no axial marca um ponto no **meio** da arcada, de um lado ao
   outro (mínimo 3, máximo 60). A curva suave aparece por cima do axial e
   acompanha o zoom e o deslocamento. O clique não chega às outras
   ferramentas; a roda continua passando os cortes. **Backspace** tira o
   último ponto e **Esc** para de traçar.
3. Escolhe a **faixa** (espessura da panorâmica), o **intervalo** e a
   **largura** dos cortes transversais. Os limites são os mesmos do servidor.
4. **Gerar panorâmica na minha pasta** (qualquer perfil que pode abrir a
   tomografia: a panorâmica e os cortes vão para a pasta pessoal; o passador
   mostra a panorâmica e depois cada corte) ou **Publicar panorâmica no
   estudo** (curador e administrador: séries novas no estudo, a mesma rotina da
   tela de reconstrução da Curadoria).

Os pontos vão em **pixels da série** (coluna e linha do corte axial original),
calculados a partir do clique pelo próprio volume. O cálculo é o do servidor
(`calcular_panoramica`, o mesmo da Curadoria). Rotas: `POST /pasta/panoramica`
e `POST /reconstrucao/serie/{serie_uid}/panoramica` (a Estação conhece a série,
não a ficha). Auditoria: `pasta_panoramica` e `reconstrucao_panoramica`.

**Correção junto (04/12/2026):** as linhas dos planos (PR #224) davam um erro a
cada movimento do mouse perto delas, porque a função original do motor era
chamada sem o seu contexto. Com isso, a área maior para pegar a linha também
não valia. Agora as duas coisas funcionam (teste em `vitest/estacao-linhas.test.ts`).

Testes: `backend/tests/test_panoramica_estacao.py`, `vitest/estacao-arcada.test.ts`,
`vitest/estacao-cena.test.ts` (clique vira ponto; o clique não chega às
ferramentas) e `telas/estacao.test.tsx`. Conferido num Chrome com o volume
sintético: 7 pontos na arcada viram os pixels certos da série (simétricos em
volta do centro), a curva acompanha o zoom, e o pedido sai com faixa, intervalo
e largura.

Testes: `telas/visualizador-sequencial.test.tsx` (abre sozinha, ficha, barra,
teclas, voltar e reabrir, navegação, grade), `telas/estacao.test.tsx` (barra,
ficha, navegação) e `telas/etiqueta-marcacoes.test.tsx` (ficha no modo painel).
Conferido num Chrome: Minhas imagens → "Ver em sequência" com uma tomografia e
uma radiografia — a Estação abre com a ficha e a barra; Enviar, Imprimir e
"outra pessoa" abrem por cima dela; a radiografia volta ao visualizador.

### Visual: grafite neutro com vidro (04/12/2026)

Decisão do Luciano (paleta C, "grafite neutro", **só dentro da Estação**): fundo
grafite quase preto; barra de cima, coluna de ferramentas, painel e rodapé em
**vidro** (leve gradiente, borda fina e reflexo em cima); botões neutros. O
verde-água do Rádix fica só como **detalhe**: a barrinha da ferramenta ativa, o
foco do teclado e as mensagens de sucesso. Motivo: na leitura de imagens o olho
se adapta ao escuro, e cor forte nos controles compete com a imagem. Todos os
estilos ficam num arquivo só (`frontend/src/components/estacao/estilo.ts`).

### Pasta pessoal: reformatação e aquisição em rotação (01/12/2026)

Pedido do Luciano: *"gerar diversas imagens em rotação superior, inferior,
direita, esquerda ... escolher quantas imagens ... gerar reformatação conforme
eixo que desejar inserindo início dos cortes e fim dos cortes e estas devem ficar
salvas na pasta daquele estudo do usuário que fez"*. Decisões dele: a pasta é
visível **só para quem gerou**; **todos os perfis** que podem abrir a tomografia
podem gerar.

| Recurso | Como funciona |
|---|---|
| Reformatação pelo eixo escolhido | a mesma seção da série por angulação (gire as linhas, escolha De/Até/intervalo, espessura e modo). Botão **"Salvar na minha pasta"** para todos; **"Gerar série no estudo"** continua só para curador e administrador |
| Aquisição em rotação (3D) | quantas fotos **para a esquerda, para a direita, para cima e para baixo** (0 a 18 cada) e o **passo** em graus (1 a 45). A Estação gira a câmera do 3D a partir da vista atual (a "frente"), fotografa cada passo (PNG, até 1024 px), devolve a câmera ao lugar e envia tudo. Ordem do "filme": E_n…E_1, frente, D_1…D_n, C_n…C_1, B_1…B_n; cada foto leva o rótulo ("Esquerda 30°") |
| Minha pasta deste estudo | lista do que a pessoa gerou nesta tomografia, com o espaço usado (barra); **Ver** abre um passador (setas, barra, teclado, "tocar" como filme); **Abrir na Estação** (reformatação com 10 cortes ou mais); **ZIP** com os PNG; **apagar** com confirmação |

**Onde fica:** cada pessoa tem, por tomografia de origem, um **estudo DICOM
privado** no Orthanc (outro `StudyInstanceUID`, `StudyDescription` "RADIX - Pasta
pessoal (derivadas)", mesmo paciente já anonimizado). A reformatação é gravada
como tomografia reformatada; a rotação, como Secondary Capture colorida (RGB,
`ImageType` DERIVED/SECONDARY/RENDERIZACAO_3D, `ReferencedSeriesSequence` apontando
a série de origem). O registro fica em `pasta_itens` (quem gerou, origem, tipo,
parâmetros, instâncias). A **portaria das imagens** só libera o estudo privado
para o dono; a sincronização com o Orthanc ignora essas instâncias. A tomografia
original não muda.

**Limites (servidor):** 1 GB e 300 itens por pessoa (409 "Sua pasta está cheia");
até 18 fotos por direção; cada PNG ≤ 4 MB e ≤ 2048 px, conferido pela assinatura e
aberto com a PIL; quantidade de arquivos = soma das direções + 1; uma geração por
vez no servidor. Falha no meio do envio apaga o que já tinha ido ao Orthanc.

Rotas: `GET /pasta?estudo=`, `POST /pasta/reformatacao`, `POST /pasta/rotacao`
(multipart), `GET /pasta/{id}/imagem/{n}`, `GET /pasta/{id}/zip`,
`DELETE /pasta/{id}` (outra pessoa recebe 404). Auditoria: `pasta_reformatacao`,
`pasta_rotacao3d`, `pasta_item_baixado`, `pasta_item_apagado`.
Testes: `backend/tests/test_pasta.py`, `vitest/estacao-rotacao.test.ts` (ordem e
câmera de cada foto), `vitest/estacao-cena.test.ts` (giro, redução e volta da
câmera), `telas/estacao-pasta.test.tsx` e `telas/estacao.test.tsx`. Conferido num
Chrome com o volume sintético: as 7 fotos de um giro (2/2/1/1 a 30°) saem nas
direções certas (esquerda mostra o lado esquerdo, cima olha de cima).

**Próxima etapa (já combinada):** 1d — planejamento
de implante (biblioteca, posição nos planos e no 3D, distância ao canal
mandibular).

**Testes:** `vitest/estacao.test.ts` (escala, Otsu, janelas, letras),
`vitest/estacao-cena.test.ts` (lógica do motor com um motor falso),
`vitest/estacao-motor.test.ts` (qualidade sem redução),
`telas/estacao.test.tsx` e `telas/estacao-pagina.test.tsx` (tela, página e
dados). O desenho real foi conferido num Chrome com um volume sintético
(`auditoria/ferramentas/estacao/servidor_dicomweb_teste.py`), em modo de
desenvolvimento e na montagem de produção (com a CSP valendo).

## Estação: projeções, recorte e medidas (05/12/2026, Documento Mestre 4.5, 4.6 e 4.7)

| O quê | Como ficou |
|---|---|
| **MIP, MinIP e Média** "não funcionavam" | A projeção só existe com o corte **espesso**. Com "Fino" (o padrão), o botão do modo não mudava nada na tela. Escolher o modo com "Fino" passa a usar **10 mm**. Ao trocar de série, a espessura e o modo que a tela mostra são **reaplicados** na série nova (antes ficavam só no botão). Conferido no Chrome com o volume sintético: as três projeções mudam a imagem |
| **Recorte** dentro/fora | "Manter a caixa" (recortar **fora** da área: fica só o que está dentro) e "Remover a caixa" (recortar **dentro** da área: some o interior e fica o resto). "Remover" usa uma **cópia dos voxels só para o 3D**, com o interior apagado (valor do ar). Os planos axial, sagital e coronal e o exame original não mudam; a cópia some ao voltar para "Manter" ou "Sem recorte" |
| **Medidas em mm** | Calculadas do próprio DICOM: tamanho do pixel (Pixel Spacing) e espaçamento entre cortes, nunca do tamanho da tela. Sem Pixel Spacing no exame, aparece o aviso de que a escala em mm **não é garantida**. Sempre aparece o aviso de **uso educacional**: as medidas não são validadas para planejamento cirúrgico (decisão do Luciano, 05/12/2026, coerente com o Documento Técnico Oficial: o Rádix não é software médico) |
| **HU sob o mouse** | Já existia: a barra de status mostra a posição (mm) e a densidade. "HU" quando o exame está em Hounsfield; "≈ HU" quando a escala do aparelho é convertida |

## Nova tela de visualização das selecionadas (05/12/2026, Documento Mestre partes 3 e 6)

"Ver selecionadas", nas telas Resultados da busca, Minhas imagens e Compartilhadas comigo, abre uma tela própria do Rádix (`components/visualizacao/VisualizacaoSelecionadas.tsx`), em tela inteira e com o visual grafite/vidro da Estação.

| Parte | Como funciona |
|---|---|
| Esquerda (65%) | As imagens, começando em **2x2** (também 1x1 e 1x2), com páginas quando há mais imagens. As marcações do curador são desenhadas pelo próprio Rádix, sem OHIF, e o botão "Marcações" liga e desliga. Clicar escolhe a imagem; o duplo clique abre o visualizador completo |
| Divisória | Arrastável (45% a 80%) ou ajustável pelas setas do teclado, para reorganizar o espaço |
| Direita (35%), modo **Curadoria** | A ficha completa da imagem escolhida: exame, achados, marcações com o "?", descrição, as minhas anotações e os identificadores: nº da imagem, nº da ficha e ID (a Pintura também mostra a ficha e a imagem) |
| Direita, modo **Estrutura marcada** | Escolhe a marcação. Mostra a **imagem só com ela**, a **identificação** (achado e dente, por extenso), **como se reconhece na radiografia** (anatomia do dente, ficha do achado com os principais achados radiográficos, ou a definição do Vocabulário, sempre com a fonte; abre sozinho) e as informações da curadoria |
| **Trabalhar com a imagem** (parte 6) | Abre a imagem escolhida no visualizador completo de sempre: OHIF com medidas para a radiografia, Estação com MPR, 3D, projeções, recorte, pasta e panorâmica para a tomografia. Ao fechar, volta para a nova tela. Assim nada do que existia se perde |
| Teclado | Setas passam a imagem; Esc fecha |
| Idiomas | Os textos da tela e as listas da curadoria (achados, estruturas, qualidade) seguem o idioma escolhido. Os textos livres escritos pelo curador continuam no idioma em que foram escritos; traduzi-los exige campos revisados pelo curador (decisão pendente, ver diagnóstico) |

**Sem ícone de impressão separado** (parte 7.1): a impressão fica dentro da prancha do "Salvar como", na Pesquisa, em Minhas imagens, em Compartilhadas comigo e no visualizador.

## Melhores momentos e prancha (05/12/2026, Documento Mestre 6.1, 7.2 e 7.3)

- **Na Estação** (seção "Melhores momentos"), "Registrar este momento" captura o **quadro escolhido** como está na tela, com plano, corte, total de cortes e a **posição no estudo** (ponto focal, em mm). A pessoa escreve a estrutura anatômica, a descrição e as informações complementares.
  - A lista mostra a miniatura e permite apagar.
  - Só quem registrou vê. A guarda é de 1 ano, e os registros saem junto com a conta (mesma regra da pasta pessoal, Política 1.3).
  - O PNG é conferido (até 4 MB e 2048 px) e regravado sem metadados.
- **Na prancha**, quando as imagens escolhidas têm melhores momentos da pessoa, aparece a opção "Melhores momentos (tomografia)". Já vem tudo marcado, e dá para escolher quais entram; eles vão depois das imagens, com plano, corte, posição, estrutura e textos. A opção se adapta: sem registros, não aparece.
- **Pré-visualizar a prancha**: mostra o PDF dentro da própria janela antes de baixar, imprimir ou enviar. A política de conteúdo passou a aceitar `blob:` em `frame-src`, só para o PDF gerado pela própria tela. Isso também conserta a impressão, que abria o mesmo PDF num quadro escondido.

## Segmentação e reconstrução 3D da estrutura pintada (05/12/2026, Documento Mestre 5)

| Item | Como funciona |
|---|---|
| Pintar (5.1) | Curadoria → tomografia → aba **Pintura**: pincel inteligente, pincel, varinha, laço, **pontos nas extremidades** (5.2), apagar, preencher buracos, suavizar, desfazer/refazer, nos planos axial, sagital e coronal. |
| Mesma estrutura em vários cortes | A estrutura é identificada pelo **nome** (ex.: "Dente 36"). O quadro **Estruturas desta tomografia** lista todas, com o número de cortes pintados. **Continuar aqui** cria a mesma estrutura (nome, dente e cor) no corte aberto. Uma estrutura nova com um nome que já existe em outro corte recebe a mesma cor. |
| 3D (5.3) | Botão **3D** de cada estrutura. O servidor (`backend/app/modules/segmentacao3d.py`, rota `GET /segmentacoes/ficha/{id}/estrutura3d?nome=`) junta os cortes pintados num volume **no grid da própria tomografia** (cortes × linhas × colunas, espaçamento do DICOM) e devolve só a caixa em volta da estrutura, com 1 bit por voxel. O navegador (`components/segmentacao/cena3dEstrutura.ts`, vtk.js) desenha a superfície (*marching cubes*). |
| Apagar a estrutura inteira (RDX-156, 25/12/2026) | A lixeira em "Estruturas desta tomografia" tira a estrutura dos três planos, com uma confirmação que diz em quantos cortes ela está pintada. A lixeira de "Pintadas neste corte" chama-se "Apagar só deste corte". A apagada fica em `segmentacoes_apagadas` por 30 dias (no máximo 200 do exame, em cada área; eram 10 até a RDX-235, e a mais antiga sumia antes do prazo, sem aviso) e volta por "Estruturas apagadas": desenho, cor, dente e faixa de densidade; as versões anteriores de cada corte não voltam. Se a estrutura foi refeita, recuperar soma. Rotas, nas duas áreas: `DELETE …/ficha/{id}/estrutura?nome=`, `GET …/ficha/{id}/apagadas`, `POST …/ficha/{id}/apagadas/{lote}/recuperar`. Quem pode: os mesmos que já podiam apagar e pintar. Apagada a estrutura, o "Desfazer" da gravação dela (dente rápido ou semente em 3D) sai da tela; para trazê-la de volta, **Recuperar** (RDX-302). |
| Linha escudo, no servidor (RDX-166, 27/12/2026) | Contorno fechado no axial, válido do corte inicial ao final: um tubo no exame. Uma por estrutura (pelo nome) em cada área, em `segmentacoes_escudos`, com os pontos em frações da imagem. Com ela ligada, criar, alterar, lote, desfazer lote e publicar recusam (422) todo ponto **novo** fora do tubo, nos três planos; o que já estava fora fica até alguém pedir para apagar, e então cada corte guarda a versão de antes. A linha acompanha a estrutura ao trocar o nome, apagar, recuperar e publicar. Recuperar uma estrutura apagada devolve também o que já estava fora. A conta (`segmentacoes_escudo.py`) é igual à da tela (`frontend/src/lib/linhaEscudo.ts`), conferida pelos mesmos casos. Rotas em `segmentacoes_escudo_router.py`. Limite: no 3D, os cortes preenchidos entre dois pintados são suavizados e podem passar da linha em 1 ou 2 pontos. |
| Linha escudo, nas telas (RDX-157, 27/12/2026) | Seção **Linha escudo**, no painel da pintura da tomografia (nos quadros da Estação, na tela separada e na Curadoria), para a estrutura que está sendo pintada. **Desenhar a linha**: volta com o mouse no axial; ao soltar, fecha e vale em todos os cortes. **Contornar a pintura** faz o mesmo sem mouse, em volta do que está pintado no corte. Depois: ligar e desligar, corte inicial e final, apagar. Tracejada nos três planos. Pincel, inteligente, varinha, laço, pontos, sementes, propagar, suavizar, buracos, versões anteriores e desfazer param nela; a semente em 3D é cortada antes da prévia. O filtro de densidade só diminui o volume, nunca pinta. Pintura que já estava fora só sai com confirmação. Código: `components/segmentacao/useLinhaEscudo.ts` e `LinhaEscudo.tsx`. Medido em exame artificial com a casca do osso clara como a raiz, sem a regra dos dentes de uma raiz: Dice de 0,61 a 0,62 sem a linha e de 0,87 a 0,88 com ela. Em exame real nada foi medido |
| Linha escudo nos três planos (RDX-205, 28/12/2026) | Pedido do Luciano. A linha pode ser desenhada em qualquer dos quadros: axial, sagital ou coronal, a começar por qualquer um. Cada plano guarda uma linha, que vale em todos os cortes dele, e só se pinta onde **todas** deixam. O limite que resulta aparece nos três quadros, tracejado; o desenho do próprio plano, fino. O painel diz em que planos há linha, e cada uma pode ser refeita ou apagada sozinha. O Dente rápido sugere o axial e o plano do comprimento do dente (sagital na frente, coronal atrás), e os pontos dele têm de cair dentro de todas. Vale para todas as ferramentas, para a semente em 3D e no servidor, com a mesma conta (`backend/tests/dados/linha_escudo.json`). Linhas que não se encontram são recusadas. Banco: `segmentacoes_escudos` ganha `sagital` e `coronal`, nulas (migração `c0e2a4f6b8d1`); as linhas de antes continuam iguais. Limite: a linha é uma por plano, reta ao longo dele: não muda de forma de um corte para outro |
| Linha escudo, ajustar arrastando (RDX-236, 29/12/2026) | Pedido do Luciano. Nos três quadros, quadradinhos nos cantos e no meio dos lados do limite: arrastar um deles move aquele lado, e grava ao soltar. Esc desiste; o que ficou pintado fora continua pedindo confirmação. O lado anda por inteiro, em todos os cortes e em todas as linhas que o seguram, e o lado oposto não anda (`ajustarLimite`); no sagital e no coronal, em cima e embaixo muda a faixa de cortes. Com linha inclinada e de poucos pontos, o lado pode parar até 2 pontos da imagem do lugar em que foi solto. Pelo teclado: Tab até o quadradinho, setas (Shift = 10 pontos), Enter grava. Com o dente rápido já calculado, o botão "Calcular o dente" volta a aparecer, para refazer com a linha nova. |
| Quadradinhos da linha escudo em limite estreito (RDX-241, 31/12/2026) | Do teste da versão 216: no sagital e no coronal, a 100% de zoom, faltavam os quadradinhos de cima e de baixo. Eles só apareciam em lado com mais de 66 pontos da tela. Como os dos cantos ficam para fora, eles cabem a partir de uns 22. O do meio só não aparece quando cobriria o de um canto: em limite mais estreito que isso, ou encostado na borda do quadro. |
| Linha escudo com a ferramenta Linhas na mão (RDX-301, 31/12/2026) | Do teste da versão 222: com Linhas ligada, a tecla N não fazia nada, e, depois de "Desenhar a linha" no Dente rápido, o traço movia as linhas de referência. Agora os dois largam a ferramenta da Estação. As outras teclas continuam sendo da ferramenta que está na mão. |
| Linha escudo, o número do dente (RDX-232, 31/12/2026) | Do teste da versão 215: estrutura com nome livre e ainda sem tinta perdia o número do dente ao recarregar, e o Dente rápido pedia o número de novo. Agora o número vai junto com a linha escudo (coluna `dente` em `segmentacoes_escudos`, migração `d1f3b5a7c9e2`, que só acrescenta). Linha gravada antes disso continua sem número até ser mexida; se o nome for o sugerido ("Dente 46"), o número vem do nome, como antes. Criar de novo com o mesmo nome também usa o número da linha, seja qual for o do seletor (RDX-297) |
| "Sair da conta" longe do X do 3D (RDX-234, 31/12/2026) | Do teste da versão 215: o botão "Sair da conta" ficava no canto direito da barra da Estação, no lugar exato do X que fecha a janela 3D, e um clique duplo encerrava a sessão. Ele agora fica do lado esquerdo, depois de "Visualizador", longe do X em qualquer largura. Além disso, por meio segundo depois do X, cliques naquele mesmo lugar são ignorados: o segundo de um duplo não aciona o que fica por baixo. |
| Aviso de carga diz o que está na tela (RDX-263, 31/12/2026) | Do teste da versão 218: por uns 15 segundos a Estação ficou preta e já dizia, com 1% da carga, "Os cortes já podem ser usados". Agora diz "Carregando o volume…", com a porcentagem, até o corte do meio aparecer no axial; depois, que ele já está na tela. A frase antiga também prometia demais: enquanto o volume baixa, o axial é só uma prévia, sem ferramentas. |
| A tinta ao pular de corte (RDX-209, 28/12/2026) | A RDX-180 adianta 4 cortes de cada lado; pular para mais longe esperava a lista e as seções do servidor, e parecia que o corte não estava pintado. Agora a pintura feita naquele plano, que a lista do exame já traz, aparece na hora, até a do corte carregar (`data-previa-da-tinta`). Quando não há nada em mãos (dente pintado no axial visto no sagital, por exemplo) e a espera passa de 0,3 s, o quadro diz "Carregando a pintura…". Com um traço ainda a caminho do servidor, logo depois de uma gravação em lote ou no modo Contorno, a prévia não aparece, e vale o aviso |
| A tinta no axial depois do Dente rápido (RDX-231, 29/12/2026) | Do teste da versão 215 em exame real: no axial, a tinta sumia de 0,5 a 0,7 s por corte, sem aviso; no sagital e no coronal, não. **O sumiço não se repetiu na bancada**, com 8 estruturas, máscaras de 512 × 512 e as respostas do servidor atrasadas: a imagem da tela, quadro a quadro, tinha a tinta. O que se achou é uma diferença que bate com o relato: nesse intervalo, só no axial, a tinta da lista era mostrada por recorte de CSS (`mask-image`), que o navegador abre por conta própria. Se ela não aparece, a tela não tem como saber, e por isso não avisa. Agora: (1) a tinta da lista é desenhada em pontos, antes de o navegador mostrar o corte, com as máscaras do plano já abertas (`lib/mascarasAbertas.ts`), e a que o navegador ainda não abriu não conta como tinta: em 0,3 s vem o aviso; (2) a seção da estrutura em uso é pedida primeiro: com muitas estruturas, a dela não chegava a tempo de o corte seguinte abrir pintado; (3) a seção vazia de outra estrutura não esconde mais o aviso "Carregando a pintura…"; (4) quando o motor já mostra outro corte, a tinta do anterior some na hora (provado só com o motor simulado: na bancada esse instante não apareceu). **Só o teste no exame real diz se resolveu** |
| Dente rápido, a conta (RDX-177, 27/12/2026) | O dente inteiro a partir de 6 pontos (coroa, ápice de cada raiz, mesial, distal, vestibular e lingual) e da linha escudo, sem inteligência artificial. Os pontos montam uma forma esperada; na faixa em volta dela, a conta da semente em 3D leva a divisa para a borda da imagem. Onde não há borda, vale a forma esperada, e a faixa de cortes sai em `estimados`. O interior sai cheio, com a polpa. Nada passa da linha escudo nem dos cortes dela. Roda fora da tela, com andamento e cancelamento. Código: `lib/denteRapido.ts`. Medido **só em exame artificial** (incisivo superior, pré-molar inferior, molares de 2 e de 3 raízes; 30 tremores de mão em cada caso). Dice com erro de 1 voxel em cada ponto: 0,97 a 0,99 com osso comum, 0,91 a 0,97 com raiz e osso de tons iguais e 0,94 a 0,96 com a casca do osso clara. Com erro de 2 voxels, o pior caso caiu para 0,93, 0,87 e 0,90. Ponto a mais que a conta não atende (um "fora" no meio do dente) sai em `ignorados`. Limites medidos: dente de cima encostado na coroa, sem borda entre os dois, entra em até 3% do volume; raiz muito curva (5 a 7 mm) sai com Dice de 0,70 a 0,87 e pede pontos a mais. Em exame real nada foi medido |
| Dente rápido, a raiz e os pontos a mais (RDX-199, 28/12/2026) | Defeito achado no primeiro teste em exame real (dente 11): faltava tinta no meio do dente e na raiz. A tela leva o axial para um corte só, e nele o incisivo é fino da frente para trás; a conta levava essa medida para a raiz inteira. Agora, no dente de uma raiz, a espessura no colo é no mínimo 78% da largura maior da coroa (valor escolhido em exame artificial). E o ponto a mais muda a forma esperada daquele lado do dente (de uma raiz, ou do tronco do molar) também nos cortes vizinhos, cada vez menos (cai para uns 60% a 1/5 do comprimento da raiz). Medido **só em exame artificial**, incisivo com os quatro lados no mesmo corte: Dice de 0,69 para 0,98 com osso comum e de 0,67 para 0,92 com raiz e osso de tons iguais. Limites: com tons iguais, no terço da ponta do incisivo de cima ainda falta de 30 a 50% da raiz, e a tela avisa que estimou; no incisivo de baixo, ver a RDX-202; nas raízes já separadas do molar, o ponto a mais corrige só em volta dele |
| Dente rápido, os lados como guia e a coroa do molar (RDX-206, 28/12/2026) | Do teste em exame real da versão 212. (1) Um clique 4 pontos para dentro tirava até um terço da raiz. Agora cada um dos quatro lados é um guia: a conta procura a borda da imagem perto dele, na linha que une o par de lados; com dentes encostados, usa o vale entre os dois esmaltes; sem borda clara, ou com o clique a menos de 2 pontos dela, fica o clique (`ladosNaBorda`). Medido só em exame artificial, com 4 pontos de erro para dentro ou para fora, nos 4 tipos de dente e 3 de osso: a área de cada corte muda no máximo 15%, com o dente alinhado à imagem, voxel de 0,3 mm e a linha escudo folgada. Fora disso a revisão mediu até 34% com voxel de 0,4 mm, 35% com a linha escudo colada no dente e 28% com metal no dente vizinho. O que enche o canal (polpa, pino de metal ou outro material) não conta como borda: ela é julgada pelo tom da dentina do próprio dente, medido no anel da raiz em volta do canal (`tomDaDentina`). Em 1920 contas em exame artificial, com e sem material no canal, de tons e larguras diferentes, e os lados marcados da coroa ao meio da raiz: com um clique 4 pontos para dentro, o Dice médio subiu em todos os tipos de dente (no pré-molar, de 0,82 para 0,93), e só 1 conta piorou mais de 0,02 (0,886 para 0,861). Limite: no incisivo com raiz e osso de tons iguais, um clique 2 pontos para fora engrossava a raiz e acertava mais por acaso; agora sai como o clique certo, até 0,05 de Dice abaixo. (2) O esmalte que encosta no vizinho ia para o vizinho, porque não há borda entre os dois: no molar inferior faltavam de 13 a 19% da coroa acima dos pontos. O miolo da coroa agora chega ao esmalte no sentido do vizinho (`MIOLO_DO_CONTATO`). (3) O esmalte da frente do incisivo ficava sem tinta (RDX-215, teste da versão 214): com o esmalte bem mais claro que a dentina, a passagem de um para o outro parecia borda, e o "fora" entrava pelo contato com o vizinho e corria por dentro do esmalte. Agora a disputa não vê diferença acima do tom da dentina: os dois são dente. No incisivo artificial de borda gasta, a parte da coroa pintada foi de 29 a 78% para 97% ou mais. Limites: com o dente de cima encostado na coroa inteira, sem borda nenhuma, a tinta invade o de cima em até 4% do volume no molar pouco inclinado (ver a RDX-230) e 1,5% no pré-molar (antes, 0,6%), e o último corte da linha escudo evita; no pré-molar com esmalte duas vezes mais claro que a dentina e o clique 4 pontos para dentro, ainda sai só 70% da coroa. Em exame real nada foi medido |
| Dente rápido, o incisivo de baixo (RDX-202, 29/12/2026) | A conta passa a usar o número do dente (`dente`, em `MarcasDoDente`); a tela sempre o tem. Em 31, 32, 41 e 42, a espessura da raiz no colo é no mínimo 1,06 vez a largura da coroa (proporção de 5,3 para 5 mm, de memória dos livros de anatomia dental: **conferir a fonte antes de citar**); nos outros dentes, nada muda. Medido **só em exame artificial**. O ganho depende da altura em que os quatro lados são marcados. Na parte mais larga da coroa: Dice de 0,93 para 0,97 com osso comum, de 0,84 para 0,89 com raiz e osso de tons iguais e de 0,87 para 0,92 com a casca clara. No corte a que a tela leva, mais perto da raiz, o ganho é pequeno: de 0,973 para 0,975, de 0,870 para 0,880 e de 0,914 para 0,918, e às vezes nenhum. A revisão separada mediu 622 contas em outras quatro formas: Dice médio de 0,853 para 0,864, osso ou vizinho pintado a mais de 4,4% para 5,6%, e 23 contas pioraram mais de 0,01. Limites: em raiz arredondada, com os lados marcados em alturas diferentes, piora (de 0,764 para 0,708 no pior caso medido); com tons iguais, perto da ponta falta de 40 a 80% da área, e o aviso de trecho estimado não cobre os últimos 2 mm; um clique 4 pontos fora do lugar muda a área de um corte em até 48% (35% antes; nos outros dentes, 15%), mas o dente inteiro continua melhor que com a conta de antes; incisivo de leite não foi medido. Em exame real nada foi medido |
| Dente rápido, a raiz medida na imagem (RDX-229, 29/12/2026) | Do teste da versão 215 em exame real (dente 11): faltavam o canto mesial e a raiz do lado do palato, e um clique 4 pontos para dentro mudava a raiz em 39%. A forma esperada era um oval simétrico, com a espessura da raiz tirada da coroa; no exame, o corte é largo na frente e estreito atrás, e a raiz passa uns 40% do esperado. Agora, nos dentes de uma raiz: (1) a parte mais larga da seção fica na altura em que M e D foram marcados (`maisLargo`); (2) a borda da raiz é procurada na imagem, em 25 alturas e 4 lados (`medirRaiz`), e a forma se alarga onde ela é claramente maior. Só vale com borda em metade das alturas e com alturas vizinhas de acordo; sem isso, fica a forma esperada. Para a ponta, a parte não passa do que se mede na metade de perto da coroa: a casca clara do osso segue ao lado da raiz e enganava. Medido só em exame artificial, 216 casos sorteados contra a versão 215: Dice médio de 0,936 para 0,945; no incisivo triangular, de 0,832 para 0,888, e com o contraste do exame, de 0,865 para 0,956 (12 casos). O revisor sorteou outros 220: de 0,919 para 0,930. **Limites:** com a casca do osso tão clara quanto a raiz, incisivo comum e pré-molar pintam quase o dobro de osso a mais (de uns 6 a 8% para 10 a 12% do dente), e o Dice cai cerca de 0,014; nos sorteios, 5 de 216 e 14 de 220 pioraram mais de 0,01 (no pior, 0,03), quase todos assim ou com raiz e osso de tons iguais, em que quase não há ganho. Molares não mudam. A conta demora uns 20 a 30% a mais |
| Dente rápido, o esmalte mesial do molar (RDX-230, 29/12/2026) | Do teste da versão 215 em exame real (dente 46): faltava esmalte na face mesial da coroa. Reproduzido em exame artificial com as medidas dos pontos daquele teste: coroa caída para mesial, cúspide marcada a distal, a 3,9 mm do meio, e linha escudo rente ao dente. O miolo da coroa acompanhava a cúspide marcada, e o lado oposto ficava em disputa com o dente vizinho. Agora, nos dentes de 2 ou mais raízes: (1) a cúspide marcada só diz a altura, e não a inclinação; (2) o miolo para antes do alto da coroa, medido em cortes axiais, para não entrar no ar nem no dente de cima; (3) na coroa, onde dois esmaltes se encostam, a divisa vai para o fundo do vale entre eles (`acertarNaBorda`). Medido só em exame artificial. No caso reproduzido, o quarto mesial da coroa do molar de baixo foi de 65 a 70% para 98% ou mais pintado (no pior corte, de 39% para 92%); no molar de cima, de 55 a 60% para 91% ou mais (no pior corte, 76%). Em 170 exames sorteados contra a conta anterior (molares e pré-molar de 2 raízes): Dice médio de 0,951 para 0,955, 20 melhoraram mais de 0,01 e nenhum piorou mais de 0,002. Em outros 128, com metal no canal: de 0,929 para 0,933, 15 melhoraram mais de 0,01, e o pior caiu 0,008 (pré-molar com metal muito claro). Com o dente de cima encostado na coroa inteira, sem borda, o molar invade menos: em 5 casos, o pior foi de 4 a 11% para 3 a 8% do volume; quanto mais inclinado, pior. Dentes de uma raiz não mudam. **Limites:** no contato ainda pode faltar 1 ponto de esmalte; a faixa menor que faltava na altura dos quatro lados (corte 102 do teste) não se repetiu no exame artificial. Em exame real nada foi medido |
| Dente rápido, a coroa do pré-molar (RDX-249, 31/12/2026) | Do teste em exame real de 30/12/2026 (dente 15): faltava o esmalte das cúspides, e a coroa saía aberta. O exame real não está na bancada. Em exame artificial, com um pré-molar de cima novo (duas cúspides, sulco e raiz escavada), o mesmo defeito aparece em dois casos: (1) os quatro lados marcados mais perto do colo, a 40% do caminho da coroa à ponta da raiz ou mais (a tela leva a 25%); (2) a cúspide marcada 2 mm antes da ponta. Agora, no caso 1, a conta sobe os lados para a parte mais larga da coroa e alarga na proporção usada para a raiz; no caso 2, leva o ponto até a borda da imagem. Vale para pré-molar e molar no caso 1, e para todos no caso 2. **Medido só em exame artificial:** Dice de 0,86 para 0,98 (lados a 45%) e de 0,80 para 0,97 (os dois juntos). Limites: com o dente de baixo encostado na cúspide, sem borda entre os dois, o caso 2 melhora pouco; a superfície do 3D (RDX-176) não mudou. |
| Dente rápido, nas telas (RDX-178, 28/12/2026) | Nova tela, modo Segmentar, ferramenta **Dente rápido** (tecla N); plano Workstation, área pessoal. Precisa de um dente com número e da linha escudo. Pede um ponto de cada vez, com o nome certo pelo número do dente (FDI) e o melhor plano; os pontos aparecem nos três planos. Um ápice por raiz (o número de raízes vem do dente e pode ser mudado). Marcadas a coroa e as raízes, o axial vai para a altura dos quatro lados. No último ponto, calcula, grava como pintura normal e abre o 3D. Arrastar um ponto, ou marcar um a mais (dentro ou fora), refaz: a gravação anterior sai e a nova entra. Um Ctrl+Z tira a gravação inteira; os pontos ficam. Se alguém pintou por cima depois, a tela pergunta o que fazer (RDX-207). A tela diz os cortes estimados e os pontos não atendidos. Os pontos ficam guardados com a estrutura (RDX-207). Código: `components/estacao/useDenteRapido.tsx` e `lib/roteiroDoDente.ts`; a gravação, dividida com a semente em 3D, em `components/estacao/useGravarNoVolume.tsx`. Para retirar o recurso: reverter o PR desta tarefa; a pintura já gravada continua, como pintura comum |
| Dente rápido, clique que não vale (RDX-233, 31/12/2026) | Do teste da versão 215 (dente 46): um clique para marcar a raiz se perdeu, e nada foi dito. Agora todo clique que não marca diz por quê, no próprio quadro em que foi feito, por 8 segundos ou até o clique seguinte (as perguntas e os erros do painel ficam onde estão; o segundo clique de um duplo não avisa; o aviso fica na outra metade do quadro, para não cobrir o ponto, e em quadro de celular mostra só a primeira frase: RDX-298): em cima de um ponto já marcado, deste corte ou de até 3 vizinhos (a tela o pega para arrastar); quadro ainda trocando de corte ou inclinado; fora da imagem; conta em andamento; sem número do dente, sem linha escudo ou com o volume ainda carregando. Ponto fora da linha escudo continua aceito, para arrastar, mas o aviso aparece na hora, e o painel lembra enquanto houver um fora. Qual desses foi o caso do teste não se sabe. |
| Dente rápido, desfazer um ajuste (RDX-242, 31/12/2026) | Do teste da versão 216: depois de arrastar um ponto, um Ctrl+Z tirava o dente inteiro, deixava o ponto no lugar novo e dizia que voltou ao que era antes. Agora cada Ctrl+Z volta um ajuste (ponto arrastado ou ponto a mais): os pontos de antes voltam, e o dente é calculado e gravado de novo com eles. Sem mais ajustes, o Ctrl+Z tira o dente. Se o ajuste não entrou (cancelado, recusado ou sem rede), o Ctrl+Z volta aos pontos do dente pintado. A lista de ajustes vale enquanto a estrutura está escolhida; se a linha escudo mudou, o dente é refeito dentro da linha de agora, e, se os pontos de antes não cabem nela, a tela diz e o Ctrl+Z seguinte tira o dente. Se houve retoque com o pincel depois do ajuste, os pontos voltam e a tela pergunta o que fazer com a pintura. O botão "Desfazer" do painel continua tirando a gravação inteira |
| Dente rápido, metal largo no molar (RDX-223, 31/12/2026) | O tom da dentina é medido num anel da raiz. Metal com dois terços da largura do dente, ou mais, ocupava também esse anel e passava por dentina. Agora, se o miolo é quase branco e o anel é bem mais claro que a beira, vale o tom da beira. Medido só em exame artificial, contra a versão 214, com metal de 65 a 80% da largura, em 157 casos: melhor ou igual em quase todos, e até 0,01 pior em casos raros; coincidência com o gabarito (Dice) de 0,86 a 0,99 nos 96 em que todos os dentes têm metal. Sem metal na raiz, nada muda. **Limite:** quanto mais largo e claro o metal, pior o resultado (molar de cima com 80%: 0,86 a 0,98), porque a claridade dele borra a borda do dente. Exame real com metal não verificado. |
| Dente rápido, aviso até a ponta da raiz (RDX-228, 31/12/2026) | Com raiz e osso de tons iguais, a tela diz em quais cortes o contorno foi estimado. O trecho parava antes do fim da raiz, justo onde mais falta tinta. Agora vai até a ponta marcada. **Limite que continua:** nesses exames, a tinta pode parar 2 ou 3 cortes antes da ponta, e o fim da raiz sai fino. |
| Dente rápido, raiz menos áspera (RDX-300, 31/12/2026) | Do teste da versão 222 (dente 15): a coroa fechou, mas a raiz tinha nódulos salientes e sulcos. Reproduzido em exame artificial com grumos claros de osso encostados na raiz: a tinta entrava neles, ou parava antes. Agora, na raiz única, a conta olha quanto a divisa se afasta da forma esperada em cada lado e altura, tira a média com os vizinhos (uns 15 graus e 4% do comprimento) e deixa os que destoam contarem pouco. Só muda a tinta onde a divisa se afasta dessa média mais que 5% do raio (por inteiro a partir de 10%). A tinta em si não é alisada, porque isso encolheria a raiz. Medido só em exame artificial: a aspereza da superfície caiu de 0,52 a 0,67 ponto para 0,42 a 0,49, contra 0,31 a 0,36 de um dente sem grumos; a coincidência com o gabarito (Dice) subiu de 0,951 a 0,965 para 0,965 a 0,970. **Limites:** o ganho é na superfície lisa; a coincidência muda pouco. Sem grumos, a raiz triangular ou escavada perde de 0,002 a 0,003, e até 0,010 se o sulco for fundo; não vale para dente de várias raízes, nem para a coroa, nem em volta dos pontos a mais; os últimos 8% da raiz ficam como estão. Quanto da irregularidade vem da montagem do 3D não foi medido. Exame real não verificado. |
| Dente rápido, a divisa acertada pelo tom em volta (RDX-306, que abrange a RDX-304; 31/12/2026) | Medido em 19 dentes de 4 tomografias públicas (STS-3D-Tooth, CC BY 4.0), que não ficam no repositório: faltava de 12 a 27% do dente. Só metade disso tem tom de dente; o resto é o contorno dos dentistas, mais folgado que a borda da imagem, e não é perseguido. A falta é maior na raiz curva, porque a forma esperada tem a raiz quase reta. Agora, depois da disputa, a conta mede em volta de cada lugar o tom logo dentro e logo fora da divisa: do meio dos dois para cima, entra na tinta. Para não seguir o grão da imagem, conta junto a tinta em volta, e troca de um ponto sozinho não vale. **Limites da regra:** não mexe em volta de um ponto a mais; do lado de um ponto "dentro" não tira tinta, e do lado de um "fora" não põe; não mexe nos últimos 5% da raiz nem no contato com o dente vizinho; quanto mais parecido o tom do osso com o da raiz, menos ela muda, até não mudar nada. **Medido** (média dos 19, com 4 cliques diferentes em cada, imagem limpa e com ruído somado): falta de 18,1% para 17,0% e de 19,4% para 17,8%; tinta fora do dente, de 5,3% para 5,2% e de 6,6% para 6,5%; aspereza de 8,6 para 7,8 e de 9,8 para 8,3. Em exame artificial com raiz curva, a coincidência (Dice) do incisivo de baixo foi de 0,77 para 0,80. **Limites:** é um passo, e não o fim da tinta que falta; com casca clara de osso ou grumos encostados na raiz ela ainda pode pintar um pouco mais de osso; a conta do dente leva mais tempo; as constantes foram escolhidas nesses mesmos dentes; são 4 pacientes, com cliques simulados, e isso não valida precisão. |
| Dente rápido guardado (RDX-207, 28/12/2026) | Os pontos, o número de raízes e o que a última gravação mudou em cada corte ficam no servidor, na área pessoal, com a estrutura (tabela `segmentacoes_dentes_rapidos`, migração `b9d1f3a5c7e8`, que só cria essa tabela). São gravados junto com a pintura, no mesmo commit. Ao reabrir o exame, ou voltar a um dente, os pontos reaparecem, e arrastar um deles tira o dente antigo e põe o novo. De cada corte fica a impressão digital da pintura: se ela mudou (um retoque, por exemplo), nada é trocado sem perguntar. As escolhas são **Trocar a pintura** (a de antes vai para "Estruturas apagadas", por até 30 dias, com o limite de 200 estruturas por exame; no mesmo commit; a linha escudo e o filtro de densidade continuam), **Somar** (só quando a pintura é de outra ferramenta) e **Deixar como está**. Os pontos acompanham trocar o nome, apagar e recuperar a estrutura; não vão junto ao publicar no acervo. Limites: ao refazer, se o servidor falhar de vez entre tirar o dente antigo e pôr o novo, o antigo não vai para as apagadas, e a tela avisa que ele saiu; dente feito antes desta mudança não tem pontos guardados, e a tela pergunta se troca; pontos marcados sem terminar o dente não ficam. Rota: `GET /segmentacoes-pessoais/ficha/{id}/dentes-rapidos`. Código: `segmentacoes_dentes.py`, `useDenteRapido.tsx` e `useGravarNoVolume.tsx` |
| Cor do 3D (RDX-179, 28/12/2026) | Na janela 3D, o dente abre em branco, com a sombra desenhando o relevo, na tela e na foto (PNG). As outras estruturas abrem na cor da pintura. Dá para trocar: branca, a da pintura ou outra; a troca vale até fechar a janela. É dente o que tem o nome sugerido pelo sistema, em qualquer dos 4 idiomas, ou nome livre com número de dente, menos canal, lesão, restauração, osso, polpa e implante. Nos cortes e na estrutura mostrada dentro do 3D da tomografia, a cor da pintura continua. O STL não guarda cor. Código: `ehDente` em `lib/segmentacao3d.ts` e `components/segmentacao/Estrutura3d.tsx` |
| Gravações ao mesmo tempo (RDX-141, 26/12/2026) | A auditoria é uma fila só: cada registro prende a fila até o fim da gravação. Por isso, toda rota de pintura prende primeiro a pintura e só depois escreve na auditoria. Rota nova tem de seguir a mesma ordem (`travar=True` ao buscar a pintura); `test_pintura_ao_mesmo_tempo.py` confere |
| Cortes não pintados | Entre dois cortes **axiais** pintados a até 12 cortes de distância, os cortes do meio são preenchidos misturando as duas pinturas (só no 3D; a pintura do curador não muda). Pode ser desligado na tela do 3D. |
| Na tela do 3D | Girar (arrastar), aproximar/afastar (roda), deslocar (botão do meio), vistas prontas, superfície suavizada ou sem suavizar, opacidade, **Atualizar** depois de refinar a pintura, **Baixar modelo 3D (STL)** e foto PNG. |
| Superfície lisa (RDX-310; refeita na RDX-360, 01/01/2027) | Na superfície suavizada, na foto, no STL e na estrutura dentro do 3D da tomografia, a pintura (0 ou 1 por voxel) vira a **distância até a borda** dela (`frontend/src/lib/superficie3d.ts`). Essa distância passa por uma média com limite (cerca de 0,3 mm) e é calculada também entre os voxels: os triângulos saem de uma grade com o dobro de pontos em cada sentido. Canal, pino e ponta fina ficam com uma média menor ou como foram pintados, para não sumir, e a boca do canal fica aberta. O volume da malha pronta é medido, e a borda anda um pouco até ele ficar a menos de 0,5% do pintado. Em dentes artificiais com a borda irregular, as rugas caem a menos da metade, e 95% da superfície fica a até 0,25 mm da pintura (voxel de 0,2 a 0,5 mm; com corte de 2 mm ou voxel de 1 mm, até 0,45 mm). |
| O que a superfície lisa esconde | A ponta da raiz encurta de 0,1 a 0,55 mm, e uma ponta de pintura solta, até 0,7 mm. Com voxel de 0,3 mm, uma cova de 0,6 mm de fundo aparece com 0,2 mm; um caroço de 0,9 mm de altura, com 0,2 mm; e trinca rasa de 1 a 3 voxels perde metade do fundo ou mais. Um furo de 1 voxel, curto e aberto na parede, pode ficar tampado. Um farelo de 1 a 3 voxels pode não aparecer. A janela avisa, e **Sem suavizar** mostra os voxels. A pintura guardada e o volume informado não mudam. Não corrige tinta que falta nem caroço pintado no osso. Não medido em dente real dentro do sistema. |
| Tempo e limites da superfície lisa | De 3 a 4 vezes mais triângulos. No navegador de teste, a tela para de 0,4 a 1,0 s ao montar um dente (antes, 0,3 a 0,4 s) e de 2 a 2,5 s nas caixas maiores. Caixa com mais de cerca de 1 milhão de voxels (com folga) usa a grade de sempre. Acima de 2 milhões (mandíbula inteira), ou se a conta não chegar ao volume pintado (peça de 1 ou 2 voxels; voxel muito mais comprido na horizontal), vale a superfície de antes. |
| Densidade na superfície (RDX-362, 01/01/2027) | Em **Densidade**, na janela 3D, há três modos: **Superfície** (o de sempre), **Densidade** e **Transparente**. No modo Densidade, a cor compara cada ponto com o miolo da **própria estrutura** (100%): de 88% a 125% fica a cor de dente; azul é menos denso; laranja, mais denso, e pode ser escondido. Acima de 190% vale o mesmo laranja do fim da legenda. A leitura é a média de 0,4, 0,6 e 0,8 mm abaixo da superfície, com o ruído alisado só por pontos de dentro da pintura (`frontend/src/lib/densidade3d.ts`). Clicar, tocar ou apertar Enter com o foco no 3D lê um ponto, e o valor aparece sobre o 3D: porcentagem e HU (com "≈" quando é estimativa). Ao fechar a janela, axial, sagital e coronal vão a esse ponto; em exame de cortes inclinados, a tela diz que não dá. A foto sai com a legenda; o STL, a pintura e o volume não mudam. Abre desligada. |
| Modo Transparente (RDX-363, 02/01/2027) | Desenha a estrutura por dentro, com o vtk.js que o Radix já usa (licença BSD-3), só com o que está dentro da pintura. O que tem densidade parecida com a do miolo fica transparente; azul é bem menos denso (até uns 65%): polpa, canal, perda de estrutura ou tinta fora do dente; branco é mais denso. A camada de fora da pintura, de 1 voxel, não entra, porque mistura o dente com o que está ao lado e sairia azul sem ser; em peça muito fina, entra; em cortes de 2 mm, isso esconde bastante. Canal fino (0,6 mm, por exemplo) pode não aparecer em azul: **não aparecer não quer dizer que não há canal**. A leitura no ponto continua sendo a da superfície, e não a do que está por dentro. Ligar leva cerca de 0,6 s no navegador de teste, sem placa de vídeo; em 10 trocas e reaberturas a memória ficou em 42 MB. Se um desenho passar de 4 segundos, a tela avisa e volta à Superfície; se a placa de vídeo parar, também avisa, e os modos e a foto ficam desligados até abrir a janela de novo. Canal **não pintado** aparece como vão, e não em azul. Não conferido em exame real dentro do sistema. |
| Tinta fora do dente (RDX-364, 02/01/2027) | Na janela 3D de um **dente**, aberta por quem pinta, **Procurar tinta fora do dente** aponta pedaços da pintura que são finos (menos de 1,7 mm) ou pouco densos (menos de 60% do miolo) demais para serem dente, com mais de 1,5 mm³, até 6 por vez. **Nada sai sozinho:** cada pedaço aparece em rosa no 3D e nos três cortes, na própria janela, com **Tirar** e **Manter**. Pode errar: canal, sulco entre raízes e parte menos densa do dente também podem ser apontados. Tirar vale nos três planos, de uma vez, ou em nenhum; cada corte guarda como estava em "Versões anteriores", a auditoria registra quem aceitou, e **Desfazer** devolve tudo o que saiu por aquela janela (se ninguém pintou depois). Precisa de todos os cortes axiais pintados. Sem IA e sem peça nova: a conta é nossa (`frontend/src/lib/tintaFora.ts`), com a ideia da largura mínima do efeito Local Threshold do projeto SlicerSegmentEditorExtraEffects, do 3D Slicer (licença BSD-3; nenhum trecho copiado). O servidor só tira o que a pessoa aceitou (`segmentacoes_retirada_router.py`). No ensaio, com 14 dentes de tomografias públicas, 14 de 18 sugestões estavam certas; a conta da tela foi comparada com a do ensaio só em exames artificiais, e deu os mesmos pedaços. Não conferido em exame real dentro do sistema. |
| Completar a tinta que falta (RDX-366, 02/01/2027) | Na mesma janela 3D de um **dente**, **Completar a tinta que falta** propõe a tinta que falta em volta da pintura, até 0,7 mm. **Nada entra sozinho:** a proposta aparece em rosa no 3D e nos três cortes, com **Acrescentar** e **Deixar como está**. Nunca entra em outra estrutura da mesma área nem passa da linha escudo ligada; o servidor confere de novo ao gravar. Canal e cavidade cercados de tinta continuam vazios. Entra nos cortes axiais, todos ou nenhum, e pode criar cortes novos nas pontas; cada corte guarda como estava, e a auditoria registra quem aceitou (`segmentacao_tinta_completada`). **Desfazer** é um só para esta proposta e para a tinta tirada: volta tudo o que mudou por aquela janela; se alguém pintou no mesmo corte entre duas mudanças, volta só a última, e a tela avisa. Sem IA e sem peça nova: a conta é nossa (`frontend/src/lib/completarTinta.ts`), com o método random walker (L. Grady, 2006) como está no scikit-image (BSD-3), e dá os mesmos voxels que ele em 6 exames artificiais. Prova do método em 14 dentes reais, no ensaio de 01/01/2027: 82% do acrescentado certo, nenhum dente pior; a conta da tela, medida nos mesmos dentes em 02/01/2027 (RDX-378), também deu 82%. Limites: pode errar onde raiz e osso têm o mesmo tom; canal claro que a tinta deixa aberto para fora pode receber tinta; em exame sem o tamanho do pixel, a distância é contada em pontos, e a tela avisa. |
| Escala que não é de dente (RDX-383 e RDX-381, 02/01/2027) | Exame **não calibrado** avisa no alto da janela 3D que o tamanho, a superfície, a densidade e as sugestões de tinta podem sair errados, e leva a **Calibrar medidas**. Se nessa escala o dente passar de 40 mm, ou se o ponto for de 0,7 mm ou mais (o alcance da conta), a tela diz que a escala não combina com um dente, e **Procurar tinta fora do dente** e **Completar a tinta que falta** contam em pontos da imagem, como se o menor lado do ponto tivesse 0,3 mm (`frontend/src/lib/escalaDoDente.ts`). É um remendo: o tamanho, o volume, a superfície e a densidade continuam na escala do exame, e o certo é calibrar. Exame calibrado, ou com tamanho de dente, não muda. Limites: tomografia não calibrada com ponto verdadeiro de 0,7 mm ou mais também conta em pontos, e a procura pode apontar pedaço que não está fora; escala errada que não passa desses limites (0,27 declarado 0,5, ou menor lado de até 0,3 mm) continua em milímetros, só com o aviso geral. Canal pintado que sai pela ponta da raiz continua podendo ser apontado (RDX-381). Conferido só em exames artificiais. |
| O que a densidade não diz | Não é HU calibrado nem diagnóstico, e não compara exames nem aparelhos. Azul pode ser canal, polpa, parte menos densa ou **tinta que pegou fora do dente**: conferir nos cortes. Um voxel de tinta a mais em toda a volta já deixa a peça inteira azul-clara. A coroa costuma ficar laranja, porque o miolo que vale 100% é dentina, e o esmalte é mais denso. Muito metal ou esmalte desloca o 100%. Estrutura de miolo pouco denso (menos de 300 HU, estimado) não recebe cor: a tela mostra só o tom. Sem escala confirmada, a profundidade é aproximada. Os limites de cor foram escolhidos a olho em 5 dentes de uma base pública. |
| Quem recebe os tons | `GET /segmentacoes/ficha/{id}/estrutura3d?tons=true`: os tons vão no mesmo pedido da pintura, com a mesma regra de quem a vê e o mesmo plano, e **só dos voxels pintados**. |
| Correspondência espacial | O STL fica em milímetros e na posição da estrutura dentro da tomografia (origem da caixa + espaçamento do DICOM): encaixa no volume original. |
| Quem vê | As mesmas regras da pintura: curadoria sempre; os demais só em imagem aprovada ou compartilhada com a pessoa. Só leitura: nada é gravado. |
| Dentro do 3D da Estação | Seção **Estruturas pintadas (3D)** no painel da Estação (aparece quando a ficha tem estrutura pintada): marcar uma estrutura a põe **dentro do quadro 3D, por cima do volume, no lugar certo** (posição do paciente do DICOM: `grade_paciente_mm` + caixa). Volta sozinha quando o volume é recarregado. O ícone de cubo abre a tela própria do 3D. |
| Limites | Uso educacional (não validado para planejamento cirúrgico). A interpolação é só entre cortes axiais. Em tomografia com cortes inclinados, a estrutura não é posta sobre o volume (o servidor manda `grade_paciente_mm` nulo); a tela própria do 3D continua funcionando. |

## Início e Fim dos cortes (05/12/2026)

Pedido do Luciano: um jeito mais prático de escolher onde a série
reformatada começa e termina, sem digitar milímetros.

| Passo | O que fazer |
|---|---|
| 1 | No quadro de plano (axial, sagital, coronal), passe os cortes com a roda do mouse até o primeiro corte desejado e clique em **"Início"** |
| 2 | Passe até o último corte e clique em **"Fim"** |
| 3 | O painel mostra "Início: Axial, corte X de N", "Fim: …" e a distância em mm. Aparece **"Como quer dividir o trecho?"**: **Por quantidade** (você diz quantas imagens; a distância entre elas é calculada) ou **Por espessura** (0,5 / 1 / 2 / 3 / 5 mm ou outro valor; fatias encostadas, em média, e o número de imagens é calculado). O resumo mostra o resultado antes de gerar e avisa se passar dos limites (0,2 a 10 mm entre imagens; até 400 imagens) |
| 3b | **"Ver em 3D só este trecho"**: o quadro 3D mostra apenas o volume entre Início e Fim, no eixo marcado (soma com a caixa de recorte). "Ver o 3D inteiro" desfaz |
| 4 | "Salvar na minha pasta" (ou "Gerar série no estudo") usa o plano e a posição do **Início**, mesmo que a tela já esteja em outro corte |
| 5 | As imagens geradas aparecem logo abaixo, como **ícones (miniaturas)**, na mesma tela; clicar num ícone abre o passador naquela imagem |

Regras:

- Início e Fim precisam ser marcados no **mesmo quadro** e com a mesma
  angulação; se não, aparece um aviso e a marca não é aceita.
- O quadro 3D não tem plano: não marca.
- Com Início e Fim marcados, os campos De/Até/Intervalo ficam escondidos; "Limpar Início e Fim" volta ao ajuste manual.
- "Limpar Início e Fim" apaga as duas marcas.
- No máximo 48 miniaturas aparecem na tela (as demais seguem na pasta).

Código: `frontend/src/lib/estacao/inicioFim.ts` (cálculo),
`frontend/src/components/estacao/MiniaturasGeradas.tsx` (ícones) e
`EstacaoTrabalho.tsx`. Testes: `vitest/estacao-inicio-fim.test.ts` e
`telas/estacao.test.tsx` ("Inicio e Fim…").

## Onda 1 do plano da Estação (05/12/2026)

Plano completo em `claude/pedidos/PLANO_estacao_recursos_por_perfil_2026-12-05.md` (projeto).

| Recurso | Onde | Como usar |
|---|---|---|
| **Desfazer / Refazer** | seção "Medidas" | botões ou **Ctrl+Z** / **Ctrl+Y** (ou Ctrl+Shift+Z). Vale para criar, mover e **apagar** medidas; "Apagar todas" é desfeito de uma vez. As linhas que cruzam os planos não entram no histórico |
| **Nome das medidas** | lista de medidas | clique no nome (ex.: "Distância 1") e escreva, ex.: "Altura 36" |
| **Protocolos de 1 clique** | seção "Protocolos de 1 clique" | Implante, Terceiro molar, Endodontia, ATM, Vias aéreas: cada um arruma quadros, quadro ativo, janela, espessura, ferramenta e 3D (`frontend/src/lib/estacao/protocolos.ts`). Depois, tudo continua ajustável. Uso educacional |
| **Filtros da imagem** | seção "Janela" | Normal, Realçar bordas (nitidez 60%), Menos ruído (suavização 50%), e os dois deslizantes para ajuste fino |

## Onda 2: aula guiada e modo exercício (05/12/2026)

Seção **"Aula guiada e exercício"** da Estação (componente `AulaGuiada.tsx`; rotas em `backend/app/modules/aulas_router.py`; tabelas `roteiros_aula` e `roteiros_aula_grupos`).

**Professor** (e pesquisador, curador, administrador, que são os perfis que criam grupos):
1. "Nova aula" → título.
2. **"+ Esta cena"**: guarda o cruzamento das linhas (posição em mm), quadros, quadro ativo, janela e espessura, mais um título e um texto.
3. **"+ Pergunta"**: ponha o cruzamento das linhas sobre a estrutura e clique; escreva a estrutura (resposta) e o raio (mm, padrão 5). O aluno acerta se clicar dentro do raio.
4. Os passos podem subir, descer, sair, ou ser atualizados com a tela atual. Salvar. Até 30 passos e 100 aulas.
5. **Compartilhar**: escolher grupos SEUS; quem participa e pode abrir o exame vê a aula.

**Apresentar** (dono e alunos): uma janela na parte de baixo mostra o título e o texto, com Anterior/Próximo. A Estação vai sozinha para cada cena (`cena.irPara`). Nas perguntas, o próximo clique num quadro de plano vai ao servidor, que responde acerto ou erro, a distância e a resposta certa; "Ver a resposta" leva o cruzamento até ela.

**LGPD (decisão do Luciano, 05/12/2026):** a resposta do aluno é corrigida na hora e **nada é guardado**: nem acerto, nem ponto clicado, nem registro de auditoria. O aluno nunca recebe a resposta certa antes de responder (o servidor tira `alvo`, `resposta` e `raio_mm` do que envia). A auditoria registra só criar, editar, compartilhar e apagar, sem os textos. As aulas saem junto com a conta do dono.

Testes: `backend/tests/test_aulas.py`; `telas/estacao.test.tsx` ("professor monta a aula…", "aluno apresenta…"); `vitest/estacao-cena.test.ts` (cruzamento das linhas, irPara, clique).

## Onda 3 (parte 1): perfil de densidade e prancha de cortes (05/12/2026)

- **Perfil de densidade** (item 6). Na lista de medidas, cada **distância** ganha o botão de gráfico (ícone de pulso), que mostra a densidade (HU) ao longo da linha: menor, maior e média; os trechos acima do limiar escolhido (400, 700 ou 1000 HU) ficam realçados, com o total em mm. Serve para ver as corticais e o osso medular ao medir o rebordo. Código: `cena.perfilDaMedida`, `lib/estacao/perfil.ts` e `PerfilDensidade.tsx`. Uso educacional: na tomografia de feixe cônico os HU são aproximados.
- **Prancha de cortes em PDF** (item 8). Em "Minha pasta", cada item tem o botão **"Prancha PDF"**: folha A4 com os cortes numerados (12 por folha; a rota aceita 6, 12 ou 20), a legenda gravada em cada corte, uma régua de 10 mm calculada do tamanho do pixel e o aviso educacional no rodapé. A imagem é desenhada a partir do próprio DICOM, com a janela gravada na geração. Rota `GET /pasta/{id}/prancha` (só o dono; auditoria `pasta_prancha_cortes`); código `backend/app/modules/prancha_cortes.py`.

## Onda 3 (parte 2): implante virtual e alerta do canal (05/12/2026)

Seção **"Planejamento educacional (implante e canal)"**, que começa fechada. Ela traz sempre o aviso *"Uso educacional, não validado para planejamento clínico"*.

- **Canal mandibular** (item 7). "Marcar canal" faz cada clique num quadro de plano virar um ponto; "Parar", "Desfazer ponto" e "Limpar" controlam a marcação. Os pontos aparecem em laranja por cima dos cortes, apagados quando estão longe (mais de 1,5 mm) do corte da tela.
- **Implante virtual** (item 5). É um cilindro genérico, sem marca comercial: diâmetro de 3,3 a 5 mm e comprimento de 6 a 15 mm. "Colocar no cruzamento" põe o centro no cruzamento das linhas e o eixo na vertical da tela do quadro ativo; para inclinar, gire as linhas. Ele aparece como retângulo nos planos que contêm o eixo (tracejado quando o corte está longe) e como círculo no plano atravessado.
- **Folga e margem.** A folga é a menor distância do canal à superfície do cilindro de pontas retas, com o canal percorrido a cada 0,1 mm. Abaixo da margem (padrão 2 mm, ajustável) aparece o alerta em vermelho, e o ponto do canal mais próximo fica circulado. Se o cilindro invade o canal, a tela diz quantos mm.
- Contas em `lib/estacao/implante.ts` (testes `vitest/estacao-implante.test.ts`); tela em `PlanejamentoImplante.tsx`. Nada é guardado: tudo vale só para a sessão.

## Painel da Estação em ícones (05/12/2026)

O painel da direita virou uma **grade de ícones com o nome embaixo**: Protocolos, Série, Janela, Espessura, Ângulo, 3D, Medidas, Reformatar, Panorâmica, Minha pasta, Momentos, Aula e Implante, mais Estruturas e Ficha quando existem. **Ao passar o mouse**, aparece a descrição do que cada um faz. Clicar mostra só aquela seção logo abaixo; o ícone de Medidas mostra quantas medidas existem. As seções escondidas continuam funcionando por trás: uma aula em apresentação, o canal marcado ou uma captura não se perdem ao trocar de ícone. Código: `GRUPOS_PAINEL`, `Grupo` e `GradeDoPainel` em `EstacaoTrabalho.tsx`; textos em `Estacao.grupos`.

## Vídeo para aula (05/12/2026, item 13 do plano da Estação)

Ícone **Vídeo** no painel da direita. Grava um vídeo para aulas e slides:

- **Rolagem dos cortes** do quadro 2D ativo (axial, sagital ou coronal).
  Escolha do corte e até o corte, use **Todos** ou **Usar Início/Fim**, se
  as marcas estiverem no mesmo plano. "De 80 até 20" grava de trás para
  frente.
- **Volta do 3D**: uma volta completa (360°) a partir da vista atual, com a
  duração escolhida (2 a 30 s).
- **Velocidade**: 4 a 30 quadros por segundo (padrão 12). No máximo 600
  quadros por vídeo; acima disso, os cortes são pulados por igual.
- **Formato**: MP4 (H.264) quando o navegador grava MP4, como o Chrome e o
  Edge atuais; senão, WebM. O lado maior do vídeo tem até 1280 px.

**Como funciona** (`lib/estacao/video.ts` para a matemática e
`Cena.gravarVideo` para a gravação):

1. Cada quadro é desenhado com o gravador do navegador (MediaRecorder)
   pausado.
2. O gravador grava exatamente 1/fps segundo daquele quadro. Assim a
   velocidade do vídeo é a escolhida, mesmo num computador lento.
3. No fim, a vista volta para onde estava.

**Privacidade (LGPD)**:
- O vídeo é montado no próprio navegador e baixado pela pessoa. Nada vai
  para o servidor e nada é registrado.
- Só a imagem entra no vídeo, com a marca "Rádix Imago · uso educacional".
- Medidas, linhas e textos da tela não entram.

**Testes**:
- `vitest/estacao-video.test.ts` (matemática);
- `telas/estacao.test.tsx` (tela);
- conferido num Chrome real com o volume sintético: MP4 de 128 cortes com
  a duração certa, e a volta do 3D de 12 quadros.

## Carregamento em fila (05/12/2026, item 4 do plano da Estação)

**Problema.** A Estação disparava todos os cortes da tomografia de uma vez:
128 pedidos simultâneos no volume de teste, e 400 a 600 numa tomografia
real. Com demora na rede, como no túnel da Cloudflare, o navegador
"engasgava".

**Mudança.** O motor passou a pedir no máximo 16 cortes por vez
(`PEDIDOS_SIMULTANEOS`, em `lib/estacao/motor.ts`). Nada é reduzido: cada
corte continua chegando inteiro, na resolução original.

**Medidas.** Feitas num Chrome real, com a tomografia sintética de 128
cortes:

| Situação | Antes | Depois |
|---|---|---|
| Demora simulada de 150 ms por corte | 99,6 s | 15,8 s |
| Rede local, sem demora | 14,0 s | 14,5 s (igual) |

Com 8, 16 ou 32 pedidos por vez o tempo foi praticamente o mesmo (15–16 s).
O que importa é não disparar todos de uma vez.

**Testado e descartado.** Duas outras ideias não mostraram ganho e ficaram
de fora:
- o carregamento "intercalado" do motor (um corte a cada 4 primeiro);
- mais "ajudantes" de decodificação.

**Pendente de decisão (LGPD/segurança).** Guardar as tomografias no
navegador, para reabrir na hora em outro dia, entra em conflito com a regra
já adotada de que "o navegador guarda só preferências" (ASVS 14.3.3). Só
será feito se o responsável decidir. Dentro da mesma sessão, o exame já
aberto continua na memória e reabre sem baixar de novo.

A demora do túnel foi simulada; o ganho real deve ser conferido em
https://app.radiximago.com.br.

## Fim do visualizador de tomografia antigo (05/12/2026)

**Decisão do responsável.** "Esta workstation não deve mais existir, pois já
temos a nova workstation [...] usando o cornerstone". Em seguida, ele
escolheu: "Estação dentro da Curadoria" e "Tudo o que é antigo".

**O que mudou na Curadoria.** Quando a ficha é de uma tomografia (exame com
vários cortes), a **Estação de trabalho** abre embutida no lugar do OHIF,
com a ficha embaixo, como antes.
- A Estação embutida não tem "Voltar" nem "Sair", porque a Curadoria tem os
  dela.
- Ela só responde ao teclado depois de um clique dentro dela, para não
  disputar os atalhos da ficha.
- O servidor passou a informar a série em `GET /curation/{ref}/viewer-url`
  (`series_instance_uid`).

**O que foi removido.**
- O painel "Tomografia" do OHIF (`ohif/app-config.template.js`, cerca de
  1.070 linhas): planos, janelas, espessura, 3D só osso, reconstrução, MPR
  oblíquo e limiar automático.
- A tela MPR antiga (`/curadoria/mpr`), o botão "⊞ MPR" e as rotas
  `POST/GET /reconstrucao/{ref}/mpr` e `/{ref}/mpr/{id}/imagem.png`.
- A tela de Reconstrução panorâmica antiga (`/curadoria/reconstrucao`) e o
  botão dela.

**O que continua.**
- **Radiografias 2D**: seguem no OHIF, com as marcações e a pintura de
  sempre. O OHIF continua sendo o visualizador das radiografias.
- **Marcação na tomografia** ("Abrir marcação", `MarcadorTomografia`): é
  uma ferramenta própria do Radix e não dependia do OHIF.
- **Marcar o canal mandibular**: saiu da tela antiga e foi para a Estação.
  Em **Panorâmica**, depois de "Publicar panorâmica no estudo", o botão
  "Marcar canal mandibular" abre a marcação numa janela.
- **Séries já gravadas pelas ferramentas antigas** (panorâmicas, canal,
  MPR): continuam nos exames e na tela da imagem aprovada.

**Limpeza futura.** As rotas `GET /reconstrucao/{ref}/lista`,
`GET /{ref}/axial.png` e `POST /reconstrucao/{ref}` ficaram sem tela que as
use. Ficaram no servidor por enquanto porque os testes do motor da
panorâmica dependem delas.

**Para a dissertação.** O Documento Técnico cita o OHIF. Ele segue como
visualizador das radiografias 2D e do estudante. Para a tomografia, o Radix
passou a usar a Estação própria, feita com o mesmo motor de imagens do OHIF
(cornerstone3D).

## Apagar a medida pelo mouse e setas de desfazer (05/12/2026)

**Pedido do Luciano.** "Colocar o mouse em cima e aparecer um mínimo ícone
nela que não atrapalhe a visualização, mas que sirva para apagar" e
"precisa ter nas telas a setinha desfazer a última ação".

**Na Estação.**
- **"x" de apagar.** Com o mouse parado sobre uma medida (distância,
  ângulo, densidade, área, retângulo ou seta), aparece um "x" de 20 px logo
  acima da ponta mais alta dela. Clicar apaga a medida, e Ctrl+Z traz de
  volta. O "x" some meio segundo depois que o mouse sai. Enquanto um botão
  do mouse está apertado (desenhando ou arrastando), o "x" não aparece.
  - A busca olha só as ferramentas de medida, para não confundir com as
    linhas de referência que cruzam os planos.
  - Ela também olha só o que aparece no corte atual daquele quadro
    (`Cena.medidaPerto`).
- **Setas de desfazer e refazer** ficam sempre à vista, no alto da barra
  de ferramentas da esquerda (antes estavam só no painel Medidas e no
  Ctrl+Z / Ctrl+Y).

**Na marcação da Curadoria** (`MarcadorAchado`, usado na radiografia e na
tomografia):
- Novo botão "↶ Desfazer".
- Ele volta, um passo de cada vez, até 50 passos: desenho, arraste, giro,
  esticar, remoção e troca de achado.
- Um clique que não muda nada não conta como passo.

**Testes.** `telas/estacao.test.tsx` e `telas/marcador-achado.test.tsx`.
Também conferido num Chrome real: desenhar uma distância, passar o mouse,
apagar pelo "x" e desfazer pela seta.

## Correções do relatório de teste (06/12/2026)

Relatório feito pelo Claude in Chrome na Estação (entrada pelo Visualizador e
pela Curadoria de tomografia). Cada item: causa → correção.

**P0**
- **BUG-01/05 (ferramenta errada responde ao botão esquerdo):** o Cornerstone
  *acumula* botões a cada `setToolActive`; trocar de ferramenta deixava a
  anterior também no botão esquerdo. Agora `escolherFerramenta` deixa passiva
  toda ferramenta que ainda tinha o botão esquerdo antes de ativar a nova
  (`lib/estacao/cena.ts`).
- **Erro "reading 'actor'":** clicar no 3D antes de ele carregar. As
  ferramentas Girar/Recorte 3D esperam o volume existir (`protegerFerramentas3d`).
- **BUG-03 (série "não encontrada" em Minha pasta, Momentos, Aula, publicar
  panorâmica, série por ângulo):** o Radix guarda a série pelo ID interno do
  Orthanc, e a Estação pedia pelo UID DICOM. Agora a busca aceita os dois
  (`orthanc_client.ids_internos_da_serie`, `orthanc_references.chaves_da_serie`)
  e o viewer-url devolve o UID DICOM.
- **BUG-02 (voxel 1,00 mm):** depende do cabeçalho do exame. Script só de
  leitura: `backend/scripts/diagnostico_tomografia.py`.

**P1/P2**
- Rótulos da área, retângulo e densidade em português, com a mesma conversão
  de densidade do painel (≈ HU quando o exame não está em HU).
- Seta com texto: caixa própria ("Sem texto" / "Colocar").
- Teclado: ↑/↓ passa 1 corte, PageUp/PageDown passa 10; Esc fecha os atalhos.
- Tela cheia: a Estação entra em tela cheia mesmo dentro da Curadoria.
- "Apagar todas" pede confirmação (dois cliques).
- Cabeçalho que rola em vez de esconder botões; menus da Curadoria por cima
  (z-50) e fechando com Esc; aviso "Microfone ligado".
- Margem do implante limitada a 0,5–5 mm.
- Foto da tela com a marca de uso educacional.
- **BUG-10 (carga lenta pelo túnel):** a portaria das imagens agora comprime
  também os cortes (`gzip_types *` em `location /`, nível 1). Medido no teste:
  um corte de 73.846 bytes chegou com 42.934 bytes, imagem idêntica.

**Testes.** `vitest/estacao-cena.test.ts`, `telas/estacao.test.tsx`,
`telas/curadoria.test.tsx`, `tests/test_pasta.py`,
`tests/test_segunda_opiniao_abre_imagem.py`, `auditoria/ferramentas/nginx/testar_portaria.sh`.

## Calibração das medidas pelo curador (06/12/2026)

Relatório de teste, BUG-02; decisão do Luciano. O tamanho do pixel vem do
cabeçalho DICOM, e arquivos de origem externa podem trazer valor errado (a
tomografia do acervo informa 1,00 mm e a arcada media 343 mm, cerca de 3× o
real).

- **Onde:** Estação → painel **Medidas**. Todos veem de onde vem a escala
  ("do próprio arquivo" ou "calibrada pelo curador", com quem e a referência).
- **Quem calibra:** curador e administrador (botão **Calibrar medidas**):
  - *Pela distância*: meça algo de tamanho conhecido com a ferramenta
    Distância (ex.: coroa do 11, cerca de 8,5 mm) e digite o tamanho real;
  - *Digitar o pixel*: quando se sabe o voxel do aparelho.
- **Dois passos (RDX-037, 23/12/2026):** calibrar troca a escala na hora, mas
  a marca "não calibrado" só sai depois de **conferir em um segundo objeto** de
  tamanho conhecido, diferente do primeiro. O servidor aceita até 5% ou 1 pixel
  de diferença, o que for maior, e pede objeto com 10 pixels ou mais. Fica
  registrado quem conferiu, quando, o objeto, o medido e o real. Calibrar de
  novo pede nova conferência. Calibração anterior a 23/12/2026 conta como ainda
  não conferida.
- **O que foi feito na escala antiga (RDX-070, RDX-071 e RDX-151):** séries
  geradas pelo Radix e posições dos melhores momentos ganham "não calibrado" se
  a calibração do exame mudar depois.
- **Como vale:** uma calibração por série (UID DICOM), para todos que a abrem.
  O arquivo no acervo não muda. A Estação multiplica tamanho do pixel,
  posição dos cortes e espessura pelo fator antes de montar o volume; o
  servidor faz a mesma conta nas reconstruções (panorâmica, série por ângulo,
  3D das estruturas). Gravar e desfazer vão para a auditoria
  (`calibracao_medidas`, `calibracao_conferida`, `calibracao_medidas_desfeita`).
- **Código:** `backend/app/modules/calibracao.py` (tabela `calibracoes_serie`,
  rotas `/calibracao/serie/{uid}`), `reconstrucao/fonte.py` (`fator`),
  `frontend/src/lib/estacao/calibracao.ts`, `components/estacao/CalibrarMedidas.tsx`.
- **Testes:** `tests/test_calibracao.py`, `vitest/estacao-calibracao.test.ts`,
  `telas/estacao-calibrar-medidas.test.tsx`.

### Medidas que ficam guardadas (RDX-036, 23/12/2026)

- **Onde:** Estação → painel **Medidas**. Ao reabrir a série, voltam as mesmas
  medidas, com nome, número do corte (o clique leva até ele) e autor.
- **De quem:** cada pessoa vê só as suas.
- **O que se guarda:** a posição na imagem, nunca o valor em mm. Se o curador
  calibrar a escala depois, o valor sai corrigido. O arquivo não muda.
- **Falha:** o aviso aparece sobre a imagem, com "Tentar de novo", e o sistema
  insiste sozinho. Sair da página com medida não gravada pede confirmação.
- **Versões anteriores:** até 15 por série, no mesmo painel.
- **Limites:** 200 medidas por série; medida feita com as linhas giradas só
  aparece no quadro com a mesma inclinação; radiografias ainda não guardam.
- **Código:** `backend/app/modules/medidas_guardadas.py`,
  `frontend/src/lib/estacao/medidasGuardadas.ts`, `components/estacao/MedidasSalvas.tsx`.
- **Testes:** `tests/test_medidas_guardadas.py`, `vitest/medidas-guardadas.test.ts`,
  `estacao-real/medidas-guardadas.spec.ts` (motor de verdade).

### Radiografias 2D (BUG-16) — correção RETIRADA em 06/12/2026 (tarde)

> **Atualização de 07/12/2026:** o problema foi resolvido por outro caminho,
> conferido no OHIF de verdade — ver "Régua em pixels quando a imagem não tem
> escala" no fim deste documento. O texto abaixo fica como registro do que foi
> tentado antes.

- **Situação em 06/12: REPROVADO, problema aberto.** Numa radiografia sem tamanho de
  pixel confiável, a régua do visualizador (OHIF) continua mostrando "mm",
  contando 1 pixel = 1 mm (foi o 1380 mm do relatório de teste).
- **O que foi tentado (PR 310) e por que saiu.** A portaria passou a mandar os
  metadados das séries pelo Radix, que tirava o tamanho do pixel das 2D
  esperando que a régua mostrasse "px". Isso nunca foi conferido num OHIF de
  verdade. O código do OHIF 3.9.2 (Cornerstone3D 2.2.20) mostra o contrário:
  sem o tamanho do pixel ele assume 1 mm e escreve "mm". Além disso, as séries
  que o próprio Radix gera a partir da tomografia (panorâmica reconstruída e
  cortes transversais: modalidade OT, com o tamanho de pixel certo) eram
  tratadas como "radiografia 2D" e perdiam a escala; e a calibração "pela
  linha" não fechava a conta. Detalhes no Projeto:
  `claude/diretriz-mestra/01_DIAGNOSTICO_TECNICO_GERAL_2026-12-06.md`, seção 7.3.
- **O que foi retirado:** o desvio de `/metadata` na portaria, a rota
  `/visualizador/dicomweb-metadados`, o botão "Escala" da Curadoria 2D e o
  aviso `radix-medida` do visualizador. A portaria voltou a entregar os
  metadados do Orthanc sem mexer neles.
- **O que ficou:** o selo do "tamanho real" continua dizendo **Tela não
  calibrada / Tela calibrada / Recalibrar a tela** (ele fala da TELA, não da
  escala da imagem). A calibração da tomografia (acima) não mudou.
- **Regra daqui em diante:** nada que mude a escala mostrada ao usuário entra
  sem ensaio no visualizador de verdade (Diretriz Mestra, §10.7 e §11).
  Decisão de 06/12 (D5): o destino da medida 2D é a Estação; enquanto isso, o
  objetivo provisório é não mostrar milímetros em imagem sem escala confiável.
- **Testes que guardam a regra:** `tests/test_portaria_nao_altera_metadados.py`
  e `auditoria/ferramentas/nginx/testar_portaria.sh` (nginx de verdade).

## Relatório consolidado de 06/12/2026 — itens do visualizador 2D

- **BUG-17 (gravar o giro para todos):** na 1ª vez em cada imagem, curador e
  administrador escolhem entre **Gravar para todos** e **Só nesta tela**. Cliques
  seguidos com a pergunta aberta esperam a mesma resposta.
- **BUG-18 (foco do teclado):** contorno verde-água de 3 px em todo elemento com
  foco do teclado (`globals.css`, camada base), escuro no tema claro.
- **BUG-29/42 (menus atrás do quadro):** "Baixar" e "Enviar" (e o painel "outra
  pessoa") abrem num menu flutuante por cima de tudo (`MenuFlutuante.tsx`). Com o
  quadro da curadoria aberto, as setas de navegação ficam ao lado dele.
- **BUG-30 (holofote):** sem marcação em destaque, o holofote escurece fora de
  todas as marcações visíveis (no OHIF e na imagem marcada do Radix).
- **BUG-32 (apagar anotação pessoal):** confirmação num quadro que não expira
  sozinho ("Apagar esta anotação?" / "Apagar todas as anotações?").
- **BUG-33 (Integrações):** os serviços começam em "verificando" (cinza) até a
  resposta chegar; a barra do topo mostra "Carregando…" enquanto confere a sessão
  (e "Visitante" só sem login ou sem internet).
- **BUG-34 (sessão expira sem aviso):** 5 minutos antes do fim, um quadro mostra
  a contagem e o botão "Continuar conectado". A consulta `GET /auth/sessao` só
  lê o vencimento (não renova); o botão chama `/auth/me`, que renova. Perto do
  limite de 12 h, pede para entrar de novo (`components/AvisoSessao.tsx`).
- **BUG-20 (Vocabulário lento, ~19 s):** a contagem "quantas a busca devolve"
  fazia várias consultas por termo. A lista agora vem sem ela
  (`sem_contagem_na_busca=true`) e a tela pede o número só dos termos à vista
  (`GET /vocabulario/contagem-busca?ids=`); a lista mostra 50 por vez, com filtro.
- **BUG-21 (Segunda opinião):** em janelas de até 1280 px a fila começa recolhida
  e o painel da ficha cede largura ao visualizador (antes ele ficava com ~350 px).
- **BUG-22/31 (OHIF em inglês):** idioma pt-BR, diálogo "Track measurements"
  desligado (`disableConfirmationPrompts`), textos restantes trocados na tela,
  "W/L" vira "Larg. · Nív." e a tecla Delete apaga a medida selecionada. Estes
  ajustes dependem da versão do OHIF: conferir na tela depois de atualizar.
  **Atenção:** na versão de 06/12 a troca do "W/L" e a tecla Delete **não
  funcionavam** no OHIF de verdade (reconferência de 06/12, item C-6). Foram
  refeitas em 07/12 — ver "Bancada do visualizador" no fim deste documento.
- **BUG-28 (cabeçalho da Curadoria 2D empilhado):** o grupo microfone/Como
  laudar/Macros/Descartar tinha `flex-1` e ficava com a sobra da linha; agora tem
  o tamanho do conteúdo e desce inteiro para a linha de baixo quando não cabe.
- **P2 (06/12/2026):** título da aba espera até 30 s pelo `<h1>` (BUG-23);
  campo "+ sinônimo" com rótulo acessível (BUG-24); menu de Macros explica
  quando não há macro ativa (BUG-26); "Sexo" no lugar de "Gênero" (BUG-38);
  "Envio de arquivos" no lugar de "Upload" (BUG-39); topo, menu e tela dividem
  um só pedido de sessão (BUG-45).
- **Autorização no servidor:** `tests/test_estudante_403_em_rotas_restritas.py`
  descobre sozinho todas as rotas protegidas por `exigir_perfis` que não incluem
  o estudante (152 em 06/12/2026) e confere que cada uma responde 403.

## Bancada do visualizador e correção do item C-6 (07/12/2026)

**O problema.** A reconferência de 06/12 reprovou o item C-6: no visualizador
2D a tecla Delete não apagava a medida e o canto da imagem continuava mostrando
"W: 255 L: 128". A correção de 06/12 (PR 313) tinha sido escrita para um OHIF
imaginado: chamava um comando que não existe no OHIF 3.9.2
(`deleteActiveAnnotation`) e esperava "W: 255 L: 128" num texto só, quando o
OHIF escreve quatro pedaços separados ("W:", "255", "L:", "128"). Os testes das
telas imitavam esse OHIF imaginado e por isso passavam. É o mesmo tipo de erro
do PR 310 (BUG-16).

**A bancada.** `auditoria/ferramentas/ohif-bancada/` liga o **OHIF de verdade**
(o pacote oficial `@ohif/app`, na versão que o `docker-compose.yml` usa), com o
`app-config.js` gerado do repositório e duas imagens inventadas (uma sem tamanho
de pixel, outra com 0,5 mm). Os testes ficam em
`auditoria/ferramentas/frontend-testes/ohif-real/ohif.spec.ts` e rodam com
`npm run ohif` (naquela pasta). Como usar e os limites: `LEIA-ME.md` da bancada.
Desde 07/12/2026 (decisão D13) ela roda em todo pedido de mescla, como 7ª
verificação automática do GitHub (`.github/workflows/testes-visualizador.yml`).

**O que mudou no visualizador** (`ohif/app-config.template.js`, bloco "OHIF EM
PORTUGUÊS"):

| O quê | Como ficou | Conferido na bancada |
|---|---|---|
| Tecla Delete | Apaga a(s) medida(s) selecionada(s) pelo serviço de medidas do OHIF (`measurementService.remove`), o mesmo caminho do menu "Apagar medida"; some da lista e da imagem. Digitando num campo ou com um diálogo aberto, não apaga | sim |
| Janela no canto da imagem | "Larg. 255 Nív. 128" (largura e nível, os nomes da Estação). A troca vale só dentro do canto da imagem (`.viewport-overlay`) | sim |
| Datas | "Jan 1, 2026" e "01-Jan-2026" viram "01/01/2026" | sim (a do canto da imagem) |
| Menus e dicas | 25 textos que o OHIF mostra em inglês mesmo em pt-BR passam a aparecer em português (lista abaixo) | sim |

Textos trocados (inglês → português): Annotation → Seta com texto (no menu da
régua; nos diálogos, "Anotação"); Freehand ROI
→ Área à mão livre; Spline ROI → Área por curva; Livewire tool → Contorno
assistido; Reset View → Restaurar a vista; Flip Horizontal → Espelhar na
horizontal; Image Slice Sync → Sincronizar cortes; Reference Lines → Linhas de
referência; Image Overlay → Textos sobre a imagem; Cobb Angle → Ângulo de Cobb;
Zoom-in → Lupa; Calibration → Calibrar por linha; Dicom Tag Browser → Dados
DICOM da imagem; Magnify Probe → Lupa com valor do ponto; Ultrasound Directional
→ Direcional (ultrassom); Window Level Region → Janela por região; Window Level
→ Janela (brilho e contraste); More Measure Tools → Mais ferramentas de medida;
More Tools → Mais ferramentas; 3D Rotate → Girar em 3D; Capture → Capturar
imagem; Studies → Estudos; Segmentations → Segmentações; e os dois avisos
"Select a 3D/an MPR viewport to enable this tool" → "Abra uma vista 3D/MPR para
usar esta ferramenta". Os nomes seguem os da Estação quando a ferramenta é a
mesma.

**Diálogos e painel de medidas (mesmo dia, pedido seguinte).** Os diálogos de
anotação do OHIF 3.9.2 não têm `role="dialog"`: são uma caixa arrastável
(`.DraggableItem`). Por isso "Save", "Cancel" e a pergunta da calibração
continuavam em inglês, e a troca geral de "Annotation" dava o título "Seta com
texto" ao diálogo do **rótulo da medida**. Agora: Save → Salvar; Cancel →
Cancelar; Actual Physical distance (mm) → Distância real (mm); o diálogo do
texto chama-se "Anotação" e o campo traz a dica "Digite o texto"; no painel de
medidas, Measurements (3) → Medidas (3), Delete All → Apagar todas, (empty) →
(sem rótulo). (O botão "Create SR" chegou a ser traduzido para "Gravar medidas
(SR)"; pela decisão D10 ele passou a ficar escondido — ver abaixo.) A tecla Delete também não
apaga a medida enquanto uma dessas caixas está aberta.

**Nomes do Rádix no lugar dos do OHIF (decisão D14, 07/12/2026).** Três nomes
da tradução do próprio OHIF foram trocados pelos do Rádix: "Tamanho" →
**"Distância"** (a régua; o mesmo nome da Estação), "Prova" → **"Valor do
ponto"** (era tradução errada de *probe*) e "Navegar Stacks" → **"Passar as
imagens"**. A troca vale só no menu das ferramentas e na dica dos botões; fora
dali as mesmas palavras não mudam ("Tamanho real" continua igual).

**Botão "Create SR" escondido (decisão D10, 07/12/2026).** No painel de medidas
do OHIF havia o botão "Create SR", que tenta **gravar** no estudo um relatório
DICOM com as medidas. O Rádix não emite laudos, e a portaria das imagens só
deixa gravar quem é administrador (os demais recebiam erro). O botão foi tirado
da tela e do teclado; "CSV" (baixa as medidas num arquivo, sem gravar nada) e
"Apagar todas" continuam. A proteção de verdade continua sendo a portaria, no
servidor: esconder o botão só evita o clique por engano.

**BUG-16 na bancada.** A bancada reproduziu o defeito: na imagem sem tamanho
de pixel, a régua mostrava "321 mm" para 321 pixels (o OHIF assume 1 mm). Na
imagem com 0,5 mm, o mesmo traço mede 160 mm (certo). A correção veio no mesmo
dia: ver a seção seguinte.

**Testes:** `telas/ohif-portugues.test.tsx` (refeito com o HTML e os nomes
copiados do OHIF de verdade) e `ohif-real/ohif.spec.ts` (testes no OHIF de
verdade; com o código de 06/12 falham janela, Delete, menus, dicas, diálogos,
painel de medidas e a régua sem escala).

## Régua em pixels quando a imagem não tem escala (07/12/2026, BUG-16, decisão D5)

**Decisão D5 (06/12/2026).** O destino da medida nas radiografias 2D é a
Estação. Enquanto isso, o objetivo provisório é **não mostrar milímetros em
imagem sem escala confiável**. Esta seção é esse provisório.

**O problema.** Quando a imagem não traz o tamanho do pixel (radiografia
enviada por foto, por exemplo), o OHIF 3.9.2 assume 1 pixel = 1 mm e a régua
escreve "mm" — o "1380 mm" do relatório de teste.

**Como ficou.**

| Imagem | O que a régua mostra | Mudou? |
|---|---|---|
| Sem tamanho de pixel (nem `PixelSpacing` nem `ImagerPixelSpacing`) | **px** nas distâncias e **px²** nas áreas | sim |
| A mesma, depois de "Calibrar por linha" (ferramenta do OHIF) | **mm User**, com a escala que a pessoa informou; vale só naquela tela, até recarregar; nada é gravado | não (já funcionava) |
| Com tamanho de pixel no arquivo (as séries que o Rádix gera da tomografia) | mm | não |
| Radiografia de aparelho só com o tamanho do pixel **no detector** (`ImagerPixelSpacing`) | mm, medido no plano do detector, sem corrigir a ampliação | a medida não; ganhou um aviso (decisão D9, abaixo) |
| Ultrassom | regra própria do OHIF | não |

**Como funciona.** O Cornerstone (motor de imagens do OHIF) já tem um jeito de
saber que uma imagem não tem escala: a calibração do tipo `Uncalibrated`. Com
ela, ele mesmo escreve "px" e "px²". O Rádix só **avisa** o Cornerstone, pela
porta dos provedores de metadados (`cornerstone.metaData.addProvider`),
respondendo à pergunta `calibratedPixelSpacing` para as imagens sem tamanho de
pixel. A prioridade do aviso é −1; a da ferramenta "Calibrar por linha" é 0 —
por isso a calibração feita pela pessoa na tela vence. Se alguma imagem já
estiver na tela quando o aviso é registrado, o quadro refaz a conta
(`calibrateSpacing`), sem mudar zoom, posição nem janela. Código:
`ohif/app-config.template.js`, bloco "MEDIDA SEM ESCALA".

**Por que este caminho e não o do PR 310.** O PR 310 tirava o tamanho do pixel
dos metadados no servidor, esperando que o OHIF mostrasse "px". Ele mostra
"mm". E, ao mexer nos metadados, tirava a escala de séries que tinham escala
certa. Agora os metadados **não são tocados** (a portaria continua entregando o
que o Orthanc tem): a mudança é só no que a régua escreve, e só para a imagem
que realmente não tem escala.

**Conferido no OHIF de verdade** (bancada, `ohif-real/ohif.spec.ts`):
sem escala → "321 px", elipse em "px²", bidirecional em "px", nenhum "mm" na
imagem nem na lista; depois de calibrar a linha como 100 mm → "100 mm User";
com 0,5 mm → "160 mm" (metade dos pixels); radiografia só com o pixel do
detector → continua em mm; e o OHIF ainda tem as portas usadas
(`addProvider`, `calibrateSpacing`, tipo `Uncalibrated`). A lógica do aviso
está em `telas/ohif-medida-sem-escala.test.tsx`.

**Aviso em cima da imagem (decisões D15 e D9 do responsável, 07/12/2026).**
Um texto curto no canto de baixo de cada imagem, logo acima da janela
(Larg./Nív.), diz de onde vem a unidade da régua:

| Imagem | Aviso |
|---|---|
| Sem escala | **"Imagem sem escala: medidas em pixels"** (D15) |
| Radiografia de aparelho que só traz o tamanho do pixel **no detector** (`ImagerPixelSpacing`, sozinho ou repetido no `PixelSpacing`) | A régua continua em mm, com o aviso **"Medidas em mm no detector (ampliação não corrigida)"** (D9) |
| Com escala do exame; escala já corrigida no aparelho (os dois campos com valores diferentes); ultrassom | Nenhum |
| Depois que a pessoa calibra pela linha | Nenhum (a régua passa a dizer "mm User") |

O aviso é por imagem (com várias imagens na tela, cada uma tem o seu), não
pega o mouse (dá para medir por cima dele) e é atualizado uma vez por segundo.
Conferido no OHIF de verdade (bancada) e em
`telas/ohif-medida-sem-escala.test.tsx`.

**Ponto que continua aberto.** "mm User" é o texto do próprio Cornerstone para
"calibrado por quem está usando". Não foi traduzido (o texto é redesenhado a
cada movimento).

**Limites.** Uso educacional; não validado para planejamento clínico. A
conferência final é na homologação, com a imagem Docker do OHIF (a bancada usa
o pacote do npm da mesma versão).

## Correções da reconferência de 06/12 (07/12/2026)

Itens da reconferência que eram defeito de tela, corrigidos na linha de
desenvolvimento (cada um num pedido de mescla próprio, com teste antes):

- **C-4 (menus "Baixar" e "Enviar" não apareciam em tela cheia).** Em tela
  cheia o navegador só mostra o elemento que está em tela cheia e o que está
  **dentro** dele. O menu flutuante era pendurado no fim da página (fora dele):
  abria e não aparecia — e o visualizador abre em tela cheia. Agora o menu é
  pendurado dentro do elemento em tela cheia (`MenuFlutuante.tsx`) e acompanha
  quando a tela cheia entra ou sai. **Esc** fecha só o menu e devolve o foco ao
  botão. Testes: `telas/menu-flutuante.test.tsx`.
- **B-5, C-2 e N-1 (perguntas de confirmação fora da vista).** As perguntas de
  "Minha pasta", "Panorâmica" e "Aula" da Estação eram desenhadas dentro do
  painel da direita e rolavam com ele; a de apagar anotação ficava atrás em
  tela cheia. Todas as perguntas de `useConfirmacao` passam a ser desenhadas
  por cima de tudo (camada 350), dentro do elemento em tela cheia quando há um.
  Testes: `telas/confirmacao-por-cima.test.tsx`.
- **D-8 (vários pedidos de sessão por tela).** Topo, menu, aviso de sessão e a
  tela perguntavam `GET /auth/me` cada um por si. Agora dividem um só pedido, e
  a resposta válida vale por 2 segundos (`lib/sessao.ts`); ao entrar no sistema
  a resposta guardada é descartada. Não muda a regra da sessão (60 minutos
  parado, 12 horas no total). Testes: `vitest/sessao-uma-pergunta.test.ts`.
- **N-3 (menu "Macros" da Curadoria não fechava com Esc).** Com o menu aberto,
  Esc fecha só o menu e devolve o foco ao botão, mesmo com o foco fora do campo
  de busca; a tecla não segue para a tela de trás (no visualizador fora da tela
  cheia, Esc fecharia o visualizador inteiro). Testes: `telas/menu-macros.test.tsx`.

- **N-9 (apagar um "melhor momento" sem perguntar).** Na Estação, "Apagar este
  momento" apagava no primeiro clique, e o momento salvo não tem volta. Agora
  abre a pergunta "Apagar este momento?", dizendo qual; Cancelar e Esc não
  apagam. Testes: `telas/melhores-momentos.test.tsx`. (O "Apagar todas" das
  medidas continua com o segundo clique: ele pode ser desfeito com Ctrl+Z.)

O que estes testes **não** garantem: o comportamento da tela cheia de verdade
(o navegador simulado dos testes não tem tela cheia; ela é imitada). Conferir
na homologação: abrir o visualizador em tela cheia e usar "Baixar" e "Enviar";
na Estação, rolar o painel até o fim e pedir para apagar um item da pasta.

## Mosaico no nativo, até 20 imagens (31/12/2026, RDX-311)

Primeira etapa da retirada do OHIF. No visualizador em sequência, todos os tamanhos do seletor abrem no nativo.

- **Um motor para todas as imagens 2D abertas.** O navegador aceita 16 áreas de desenho por página. Com uma por imagem, a grade parava em 4. Agora elas dividem uma (`entrarNoMotor2d` e `sairDoMotor2d`, em `lib/estacao/motor.ts`): o motor desenha um quadro de cada vez e copia para a tela. Se a placa de vídeo parar, todos os quadros avisam, e o "Tentar de novo" abre outro motor.
- **Tamanho do quadro.** O motor é de todos: quando um quadro muda de tamanho, só a imagem dele é reenquadrada. O zoom das vizinhas fica.
- **Quadro escolhido.** Tocar num quadro o escolhe: a ficha e a tecla R passam a ser dele. Acima de 4 quadros, só o escolhido mostra a barra de ferramentas. Clique duplo abre só aquela imagem.
- **Giro (botão e tecla R).** Vale também com uma imagem só. Antes, no nativo, o curador gravava o giro sem ver a imagem girar.
- **Marcações.** Destacar pela ficha, isolar com um clique (de novo, ou Esc, volta) e holofote seguem as regras que o OHIF seguia. As de quem respondeu um compartilhamento aparecem em rosa tracejado.
- **Setas do teclado.** Trocam de página no layout atual. Numa caixa de texto ou na barra de cortes, valem para ela.

Testes: `estacao-real/mosaico-de-10.spec.ts` (motor de verdade, 10 e 20 imagens), `telas/visualizador-sequencial.test.tsx`, `telas/camada-marcacoes-nativo.test.tsx`, `vitest/estacao-motor.test.ts`.

Limite: com 20 imagens numa tela de notebook, a barra de cortes da tomografia fica do tamanho do puxador; a roda do mouse passa os cortes (RDX-317).

## Curadoria: a marcação acompanha o giro gravado (31/12/2026, RDX-323)

Ao girar na Curadoria, o visor nativo mostra a imagem girada sem carregar o arquivo de novo. As marcações da ficha passam para a posição do arquivo novo, e o visor as girava outra vez: elas saíam do lugar, e o curador podia redesenhar no lugar errado. Agora a Curadoria informa quanto já foi gravado (`giroGravado`), e o visor desconta o que ainda está só na tela. A marcação desenhada depois do giro é guardada na posição do arquivo novo. Teste com o motor de verdade: `estacao-real/giro-na-curadoria.spec.ts`.

## Visor 2D: imagem girada cabe no quadro (01/01/2027, RDX-342)

O Cornerstone ajusta a imagem ao quadro como se ela estivesse em pé. Girada 90 graus, a que não é quadrada passava da borda (ou ficava pequena) até reabrir. `motor2d.ts` refaz a conta a cada giro e a cada mudança de tamanho do quadro, mantendo, no giro, o zoom da pessoa na mesma proporção. Mudar o tamanho do quadro volta a imagem ao ajuste inteiro.

## Visor 2D: marcação em imagem com ponto que não é quadrado (01/01/2027, RDX-353)

Há imagens em que a distância entre as linhas é diferente da distância entre as colunas. As funções `imageToWorldCoords` e `worldToImageCoords`, do Cornerstone, trocam as duas: a marcação da ficha aparecia fora do lugar, e a que a pessoa desenhava era guardada no lugar errado. `motor2d.ts` passou a fazer a conta com a posição, a direção e o espaçamento da imagem que o motor desenhou. Não atinge imagem com ponto quadrado, nem as medidas da régua, que usam outra conta.

Limite: marcação desenhada antes desta correção, no visor nativo, em imagem com ponto que não é quadrado, continua como foi guardada. Vale conferir e refazer.

## Image Studio em janela estreita (01/01/2027, RDX-341)

- O menu de quantidade de imagens cabe inteiro na tela (conferido de 320 a 1366 px) e rola se faltar altura.
- No mosaico, as setas ficam uma em cima da outra, na margem, sem cobrir botões dos quadros.
- O quadro é escolhido ao soltar o mouse, e não ao apertar: a troca muda o cabeçalho e a barra de baixo, os quadros mudam de altura, e o clique se perdia.
- A ficha no tamanho normal ocupa metade do quadro da imagem (à direita, ou embaixo em quadro em pé); antes cobria a imagem inteira. Em quadro pequeno (9, 20 imagens), fica ao lado dele, com pelo menos 260 x 200 pontos, para os botões caberem.

## Image Studio: Estação de trabalho a partir do mosaico (01/01/2027, RDX-348)

Com 2 ou mais quadros, o botão "Estação de trabalho" não fazia nada. Agora abre a tomografia do quadro ativo, e "Visualizador" traz o mosaico de volta. As setas da Estação vão à imagem vizinha, e não à outra página. Enquanto a lista de séries do exame não chega, o botão diz que está abrindo. Se ela não vier, a Estação não abre (poderia montar outro volume), a tela avisa, e um novo clique tenta de novo. Limite: na volta, cada quadro recomeça no corte de abertura (na tomografia, o do meio).

## Visor 2D: desfazer e apagar medidas, por quadro (01/01/2027, RDX-339)

O histórico do Cornerstone é um só para a página: Ctrl+Z num quadro tirava a régua de outro. Agora cada quadro anota o que foi feito nele (`frontend/src/lib/estacao/medidas2d.ts`): medida feita, movida ou apagada, com a posição de antes e a de depois.

- **Desfazer** e **Refazer** (botões, Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z) agem no quadro em que a pessoa clicou por último, e levam ao corte da medida. Onde o giro é gravado no arquivo (Curadoria), só as medidas voltam por ali.
- **Apagar a medida escolhida** (lixeira, Delete ou Backspace): a escolhida é a última feita, movida ou clicada, em verde. A lixeira fica sempre ao lado do Refazer, apagada quando não há medida escolhida, para os botões não mudarem de lugar (RDX-350).
- Com o mesmo exame em dois quadros, a medida é uma só, e o passo fica no quadro em que foi feito. Se o outro a mudou depois, o passo antigo é pulado, inclusive o de criar.
- Com uma medida pela metade, desfazer e apagar desistem só dela.
- Trocar de imagem ou de layout, ou clicar em outro quadro, com uma medida pela metade desiste dela. Antes, a régua parava de funcionar na página toda (RDX-345).
- Limites: trocar de imagem ou de layout zera o histórico, não as medidas. As medidas do visor 2D continuam só na página (RDX-093).
- **Medida quase nula (RDX-352):** a que termina com menos de 3 pontos da tela é descartada. No toque, a que só começou (um toque só) também; com o mouse, ela espera o segundo clique.
- **Clique que só muda de quadro (RDX-347):** com a régua ligada nos dois quadros, o clique num quadro em que a pessoa não estava não começa uma medida nele. Arrastar mede, e clicar numa medida a escolhe. No quadro em que ela já está, a medida por dois cliques continua.
- **Trocar de imagem com a ponta de uma medida presa no mouse (RDX-352):** a medida fica onde estava naquele instante, e a régua continua funcionando.

## Tomografia: a marcação aparece só no corte dela (31/12/2026, RDX-322)

A marcação de tomografia guarda o plano e o corte em que foi feita, e as coordenadas valem só ali. O visor 2D nativo desenhava todas em todos os cortes. Agora:

- a marcação da ficha, a sugerida e a estrutura pintada aparecem só no corte delas; a marcação sem corte, como a de radiografia, aparece sempre. A pessoal feita neste visor ainda não guarda o corte, e continua em todos;
- um aviso no quadro diz quantas estão em outros cortes, e um toque leva à próxima; em quadro baixo ele fica curto, para não cobrir as ferramentas. Escolher uma marcação na lista de informações também leva ao corte dela;
- as do plano sagital ou coronal não existem nos cortes gravados: o visor só avisa quantas são. Elas abrem na leitura da tomografia, na página da imagem;
- o número do corte segue a contagem do servidor (de baixo para cima, `lib/estacao/contagem.ts`). Série gravada de cabeça para baixo saía contada ao contrário.

Limites: a marcação guarda o número do corte, não a série. Em estudo com mais de uma série, o visor do mosaico abre a primeira, que pode não ser a marcada. Teste com o motor de verdade: `estacao-real/marcacao-por-corte.spec.ts`.

## Uma tomografia na tela: setas ao lado da imagem (31/12/2026, RDX-319)

No visualizador em sequência, com uma imagem só, a seta de próxima ficava sobre a barra de cortes, e o puxador não arrastava no meio do curso. Com tomografia, as setas de imagem e de série ficam agora fora da imagem, uma em cima da outra, como no mosaico. Na radiografia, que não tem barra, continuam sobre a imagem. As setas têm fundo escuro, para aparecerem também no tema claro. Teste com o motor de verdade: `estacao-real/seta-e-barra.spec.ts`.

## Tomografia abre no corte do meio (02/01/2027, RDX-343)

O visualizador 2D abria a tomografia no corte 1, que costuma ser todo preto e parecia erro. Decisão do Luciano (01/01/2027): abrir sempre no corte do **meio**, também quando há marcação em outro; o aviso "ir ao corte N" leva até ela. Vale para tomografia e ressonância (modalidades CT, MR e PT) em todo lugar que usa este visor; radiografias na mesma série continuam abrindo na primeira. O número do corte é o mesmo de antes e das outras telas: só muda onde começa. Recarregar a mesma imagem, como depois de calibrar, continua no corte em que a pessoa estava. Testes: `telas/visualizador-nativo-2d.test.tsx` e, no motor de verdade, `estacao-real/um-visor-so.spec.ts`.
