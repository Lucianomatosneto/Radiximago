# Workstation: decisões e diagnósticos

O que ainda vale dos registros das sessões WORKSTATION-2 (22/12/2026). O andamento das tarefas fica na fila, não aqui.

## Decisões em vigor

| Item | Decisão |
|---|---|
| N1-01 | A ficha com trabalho feito não é apagada ao sair sem salvar. A pintura pessoal pertence à pessoa e ao exame (RDX-030): na tomografia vale a série; na radiografia, a imagem, porque uma série pode trazer várias. Se a ficha for apagada, a pintura fica sem ficha e a próxima ficha do exame a recebe. |
| N1-02 | O motor descarta o pedido de redimensionar quando já há um desenho agendado. `redimensionar()` em `cena.ts` espera a vez, e um ResizeObserver vigia os quadros. O zoom é guardado em relação ao quadro: 100% é a imagem inteira. |
| N1-03 | Ao trocar de plano, a imagem anterior some na hora. Ao passar cortes, só some se a nova demorar mais de 0,3 s. Regra em `useImagemEmDia.ts`. |
| RDX-059 | O traço é guardado no navegador antes do envio e só sai com a confirmação do servidor (`pinturaPendente.ts`). A fila é uma por estrutura e vale para a página inteira; cada aba guarda na própria chave. O reenvio leva a versão esperada, e o servidor recusa (409) se a pintura mudou. Com a pergunta aberta, aquela estrutura não aceita pintura. Limite conhecido: duas abas pintando a mesma estrutura ao mesmo tempo, vale a última. |
| RDX-035 | Versões anteriores ficam no servidor, uma por estrutura em cada corte. Guarda a cada 2 minutos de pintura, ou quando o desenho perde 20% ou mais. São até 15; ao encher, sai a que está entre duas muito próximas. Voltar grava o desenho escolhido como um traço comum, então dá para desfazer. Falha de rede ou erro 5xx é tentada de novo sozinha (5 s, 10 s… até 1 min). |
| RDX-036 | As medidas da Estação ficam no servidor, por pessoa e série (`medidas_guardadas.py`, `medidasGuardadas.ts`). Guarda a posição na imagem (coluna, linha e corte, com casas decimais), nunca o valor em mm: calibrar depois acerta o valor. A lista é gravada inteira, com número de versão; se outra janela gravou antes, as duas são juntadas, medida a medida, e na dúvida a medida fica. Enquanto a lista do servidor não chega, nada é gravado. O que falta gravar fica só na memória da página, com aviso antes de sair: guardar no navegador pediria nova decisão do Luciano. Versões anteriores: até 15, a cada 2 minutos ou quando alguma medida sai. A memória da página só volta à tela depois de o servidor dizer quem está com a sessão, porque a pessoa pode ter mudado sem recarregar. Lista que chega com o volume carregando, ou no meio de um desenho, espera, e o que foi feito nesse intervalo é somado. O desfazer começa do zero ao abrir o exame e sempre que a lista é trocada (versão anterior ou outra janela). "Sair" espera a gravação por até 4 segundos. Limites: até 200 medidas por série; medida feita com as linhas giradas só aparece no quadro com a mesma inclinação, mas continua na lista; o visualizador de radiografias ainda não guarda medidas. |
| RDX-037 | Calibrar tem dois passos. O 1º troca a escala de todos os valores em mm e do STL. O 2º mede outro objeto conhecido, e só ele tira a marca "não calibrado". O servidor aceita até 5% ou 1 pixel de diferença, o que for maior, e pede objeto com 10 pixels ou mais; os limites são escolha técnica, à espera da avaliação do Luciano (`TOLERANCIA` em `calibracao.py`). Calibração anterior conta como não conferida. Na radiografia a tela não recarrega: as réguas já feitas voltam ao mesmo ponto da imagem e o valor é recalculado (`acertarReguas` em `motor2d.ts`). |
| RDX-038 | A nova tela (seis modos, imagem com 65% ou mais da janela em 1278 × 987) fica atrás da chave `workstation_v2`, desligada por padrão. O botão "Nova tela", no alto da Estação, liga e desliga, e a escolha fica no navegador. São os mesmos quadros, painel e estados, só com outra arrumação (`modos.ts`, `NovaTela.tsx`); por isso trocar com o exame aberto não perde nada nem baixa o exame de novo. Quem criar um recurso no painel escolhe o modo dele em `GRUPOS_DO_MODO`. |
| RDX-039 | Na nova tela, a barra da esquerda mostra as seis ferramentas de medir só no modo Medir. Se uma delas for ligada por atalho, a tela vai para Medir; por protocolo, a tela fica no modo e as ferramentas aparecem. Sair de Medir a desliga, para um clique não criar medida sem querer. Desfazer, zoom, mover, janela, linhas, foto e salvar ficam em todos os modos. |
| RDX-040 | No modo Segmentar da nova tela, pinta-se nos próprios quadros (`PinturaNosQuadros.tsx`). Embaixo está a imagem do motor, então corte, zoom e brilho são os que já estavam na tela. Cada quadro 2D recebe um `PintorSegmentacao`, o mesmo da Curadoria, com a propriedade `quadro`; ferramenta, pincel e estrutura escolhida são divididos entre os três (`pinturaNoQuadro.ts`). `encaixeDoCorte()` em `cena.ts` diz onde a imagem do corte está no quadro, e o ponto pintado vira ponto da imagem, com casas decimais. Quadro inclinado não aceita pintura. O botão esquerdo pinta; a roda, o botão direito e o do meio continuam da Estação. Com o botão apertado, o corte não muda. Escolher uma ferramenta da barra larga o pincel; escolher uma de pintar o pega de volta. A estrutura só vai para o servidor com o primeiro traço de cada corte. Se essa criação falhar por rede, servidor ou sessão vencida, a página insiste, mesmo com outro corte aberto; esse primeiro desenho fica só na memória da página, com aviso antes de sair. Se a série aberta não é a que o servidor usa na pintura, a tela oferece a Pintura separada. Pontos e sementes ainda não aplicados somem ao trocar de corte, como na Pintura separada. |
| N2-01 | Fechar um motor passa por `destruirMotor()` (`motor.ts`): solta a imagem 3D guardada e a área de desenho. Cada motor abre 1 área, não 7; o navegador aceita 16 por página. Se a placa parar, a Estação avisa e oferece "Recarregar imagem". |
| RDX-082 | Data e hora saem no fuso do navegador (`FusoDoNavegador`, em volta de todas as telas). Sem ele, os textos usam o fuso do servidor, que é UTC. A bancada roda as telas em UTC para acusar a volta do defeito. |
| RDX-081 | Marca posta na página inteira (`html[data-...]`) precisa ser tirada quando a tela sai. A de largura de leitura, da `Topbar`, ficava depois do Início e encolhia os quadros da Estação para 2 px. |
| N2-02 | Desfazer com uma medida pela metade tira só ela. O histórico do motor é um só para a página inteira. |
| N2-03 | Na aba Pintura, a barra de cima comanda a imagem do pintor. Escolher um pincel desliga a régua. |
| N2-04 | Propagar vai de um em um corte. O miolo da pintura fica dentro, o que está longe fica fora, e só uma faixa de 2 pixels em volta da borda é decidida pela imagem do vizinho (`levarAoVizinho`). Para quando a estrutura acaba. No exame sintético e num dente artificial com ruído, Dice de 0,90 ou mais em cada corte; antes, de 0,71 a 0,97. Partes finas da pintura encolhem menos, para um canal não sumir. Limites: a borda acompanha até 2 ou 3 pixels por corte, e mudança mais rápida (como a ponta de um cilindro) pede correção à mão; se uma parte fina separada termina antes do resto, ela continua pintada; anel de esmalte de 3 pixels que anda fica em 0,89 a 0,91; se a estrutura acaba dentro de uma camada fina do mesmo tom, solta no escuro, essa camada pode ser pintada. |
| RDX-028 | O contorno fechado com preenchimento é a ferramenta Laço: não precisa terminar no ponto de partida. Volume conferido na esfera e no cilindro sintéticos, com erro de até 2% (é a precisão da ferramenta; o traço feito à mão pesa mais). |
| RDX-029 | A conta das sementes roda em segundo plano (`sementesEmSegundoPlano.ts`), com aviso e Cancelar; sem esse recurso no navegador, roda na tela como antes. A conta (`growCut`) só olha a frente que cresce, com resultado igual ao anterior ponto a ponto. Imagem de 1024 × 1024 neste ambiente: de 42 s para 5 s, com a tela parada no máximo 0,1 s. |
| N2-05 | "Propagar" fica clicável sem estrutura escolhida e explica o que falta. |
| N2-06 | O número do corte é o do servidor em todas as telas: axial de baixo para cima, sagital pelas colunas, coronal pelas linhas. A Estação converte a contagem do motor em `quadroDosCortes()` (`cena.ts`), lendo a câmera. A roda e as setas continuam andando no mesmo sentido de antes; no axial, para baixo o número diminui. |
| N2-07 | A Pintura abre no cruzamento das linhas da Estação, e ao fechar a Estação vai para onde a Pintura parou (`posicaoNoExame` e `irParaPosicao` em `cena.ts`). Só vale com a mesma série nas duas telas (`serie_uid` em `/geometria`). Trocar de plano na Pintura e na Curadoria continua no mesmo ponto. Com a Pintura aberta, o teclado é só dela e a passagem automática para. |
| N2-08 | A geometria da tomografia é pedida até 3 vezes. Falha de rede ou erro 5xx mostra aviso com "Tentar de novo"; 422 quer dizer "não é tomografia" e não mostra nada. |
| N2-08 | Erros 500, 502 e 503 levam o cabeçalho CORS, só para as origens permitidas. Sem ele o navegador esconde o erro real. |
| N2-09 | O servidor guarda na memória o último exame lido, um só, até 400 MB, por 10 minutos sem uso (`_UltimoExame` em `reconstrucao/fonte.py`). Medido com 400 cortes de 512 × 512: a 2ª chamada caiu de 4,9 s para 0,3 s, com 210 MB a mais. O máximo medido foi 409 MB a mais, com 780 cortes. Exame que passa do limite continua sendo lido a cada chamada: mais de 800 cortes de 512 × 512, ou mais de 400 se a densidade tiver casas decimais. |
| N2-10 | "Apagar todas" tira só as medidas do exame aberto. As linhas de referência e a barra de escala ficam na mesma memória do motor e continuam. Pinturas são guardadas no servidor e não são afetadas. |
| N2-11 | Esc fecha a apresentação da aula e não chega ao atalho da Estação. Num campo de texto, ou com outra janela por cima, o Esc é dela. |
| N2-13 | O curador escolhe a reconstrução panorâmica que abre primeiro. Sem escolha: canal marcado, depois curva em formato de arco (só geometria), depois a mais recente (`reconstrucao/padrao.py`). A ordem espera a confirmação do Luciano. |

## Exame sintético

Tomografia artificial, sem paciente, com objetos de tamanho e densidade conhecidos: `backend/tests/exame_sintetico.py`.

- Esfera de raio 8 mm e 1500 HU, cerca de 2144,7 mm³.
- Cilindro de raio 8 mm, altura 20 mm e 1000 HU, cerca de 4021,2 mm³.
- Duas marcas em extremos opostos, para conferir a numeração dos cortes.
- Variante sem tamanho de pixel, para conferir o aviso de medida não calibrada. Limite atual: a geometria do servidor responde erro 500 para ela e a Estação não a carrega (RDX-057).

Para ver a Estação desenhando este exame e medir a imagem: [bancada da Estação](../../auditoria/ferramentas/estacao/LEIA-ME.md).

Para gerar os arquivos DICOM, a partir de `backend/`: `python -m scripts.gerar_exame_sintetico pasta`.

## Diagnósticos dos itens abertos

| Item | O que já se sabe |
|---|---|
| N1-04 não calibrado (RDX-064) | Levar a situação de calibração da série até cada número mostrado e até o STL. Marcar errado uma medida calibrada seria pior que não marcar. |
| N2-11 X coberto | O painel da aula usa `z-[60]`; conferir o da ficha de dentes. |
| N2-12 tarja | Mexe na anonimização: só com decisão do Luciano. |
