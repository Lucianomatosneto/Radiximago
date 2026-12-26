# Bancada do visualizador (OHIF de verdade)

Criada em 07/12/2026, depois da reconferência de 06/12 (item C-6).

## Para que serve

O Rádix muda o visualizador OHIF "por fora", com o arquivo
`ohif/app-config.template.js`: traduções, tecla Delete, mouse, "tamanho real",
marcações do curador etc.

Os testes das telas (`frontend-testes/telas/ohif-*.test.tsx`) rodam num
navegador simulado, **sem o OHIF**. Neles o OHIF é imitado por quem escreve o
teste. Se a imitação estiver errada, o teste passa e a produção falha. Isso já
aconteceu duas vezes:

| Pedido de mescla | O que supunha | O que o OHIF 3.9.2 faz de verdade |
|---|---|---|
| PR 310 (BUG-16) | sem o tamanho do pixel, a régua mostraria "px" | assume 1 pixel = 1 mm e escreve "mm" |
| PR 313 (BUG-22 e BUG-31) | existia o comando `deleteActiveAnnotation`; "W: 255 L: 128" era um texto só | o comando não existe; são 4 pedaços de texto separados |

A bancada fecha essa lacuna: ela abre o **OHIF de verdade** (o pacote oficial,
na mesma versão que o `docker-compose.yml` usa na produção), com o
`app-config.js` gerado do arquivo do repositório, e confere o resultado num
navegador de verdade.

**Regra do projeto** (`docs/VISUALIZADOR.md`, com base na Diretriz Mestra,
§10.7 e §11): nada que mude a escala mostrada ao usuário entra sem ensaio no
visualizador de verdade. A bancada estende o mesmo cuidado a tudo o que depende
do comportamento do OHIF.

## O que tem nesta pasta

| Arquivo | O que faz |
|---|---|
| `servir.sh` | Descobre a versão do OHIF no `docker-compose.yml`, baixa o pacote oficial `@ohif/app` dessa versão (uma vez só, para `.cache/`), gera o `app-config.js` do mesmo jeito que o container faz e liga o servidor |
| `servidor.py` | Servidor de ensaio: entrega os arquivos do OHIF, o `app-config.js` e um DICOMweb de mentira com três imagens **inventadas** (um degradê com faixas). Só atende no próprio computador (127.0.0.1) |
| `../frontend-testes/playwright.ohif.config.ts` | Configuração do Playwright (o "robô" que usa o navegador): liga a bancada sozinho |
| `../frontend-testes/ohif-real/ohif.spec.ts` | Os testes |

Nenhum dado de pessoa: as três imagens são geradas por conta (degradê), com o
nome de paciente "ENSAIO^BANCADA".

| Estudo de ensaio | Imagem | Para testar |
|---|---|---|
| `1.2.826.0.1.3680043.10.1337.1` | 600 × 400, **sem** tamanho de pixel | radiografia que chegou sem escala (BUG-16) |
| `1.2.826.0.1.3680043.10.1337.2` | 600 × 400, **0,5 mm** por pixel | séries com escala certa (as que o Rádix gera da tomografia) |
| `1.2.826.0.1.3680043.10.1337.3` | 600 × 400, raio X digital só com o pixel **do detector** (0,2 mm) | radiografia de aparelho |

## Como rodar

Precisa de: Node.js (o mesmo dos testes das telas), internet na primeira vez
(baixa cerca de 60 MB) e um Python com `pydicom` e `numpy` (já são bibliotecas
do backend).

```bash
cd auditoria/ferramentas/frontend-testes
npm ci            # só na primeira vez
npm run ohif
```

No computador de quem desenvolve, para usar o Chrome já instalado e um Python
específico:

```bash
PLAYWRIGHT_CHROME_DO_SISTEMA=/usr/bin/google-chrome PYTHON=/caminho/do/python npm run ohif
```

Para **olhar** o visualizador da bancada no navegador (sem os testes):

```bash
bash auditoria/ferramentas/ohif-bancada/servir.sh
# depois abra: http://127.0.0.1:8765/viewer?StudyInstanceUIDs=1.2.826.0.1.3680043.10.1337.1
```

## O que os testes conferem hoje

1. O visualizador abre a imagem, em português, com a marca do Rádix, sem erro de JavaScript.
2. No canto da imagem aparece "Larg." e "Nív." (e não "W:" e "L:") e a data em dia/mês/ano.
3. A tecla **Delete** apaga a medida selecionada: ela some da lista e da imagem.
4. Delete **não** apaga quando a pessoa está digitando num campo.
5. Os menus da régua e de "mais ferramentas" não têm texto em inglês, e
   trazem os nomes do Rádix ("Distância", "Valor do ponto", "Passar as imagens").
6. As dicas dos botões e o painel da direita não têm texto em inglês; a dica
   da régua diz "Distância".
7. Os diálogos de anotação ("Calibrar por linha" e o texto da seta) estão em
   português, com os botões Salvar e Cancelar.
8. O menu do botão direito na medida e o painel de medidas estão em português;
   o diálogo do rótulo da medida chama-se "Anotação"; o botão que grava no
   estudo ("Create SR") não aparece.
9. Com tamanho de pixel de 0,5 mm, a régua mede em mm, a metade do número de pixels.
10. **BUG-16:** sem tamanho de pixel, a régua mede em "px" e as áreas em "px²";
    não aparece "mm" na imagem nem na lista.
11. Sem escala, depois de "Calibrar por linha", a régua volta a medir em mm com
    a escala informada.
12. Radiografia de aparelho (só o pixel do detector): continua em mm.
    - Avisos em cima da imagem: "Imagem sem escala: medidas em pixels" (some
      depois de calibrar pela linha) e "Medidas em mm no detector (ampliação não
      corrigida)"; nenhum aviso na imagem com escala.
13. O OHIF desta versão ainda tem as "portas" que o Rádix usa (avisa quando uma
    atualização do OHIF tirar alguma).

## Como usar ao mudar o `app-config.template.js`

1. Escreva (ou ajuste) o teste em `ohif-real/ohif.spec.ts` e veja-o **falhar**.
2. Faça a mudança.
3. Rode `npm run ohif` e veja passar.
4. Os testes das telas (`telas/ohif-*.test.tsx`) continuam valendo para os
   detalhes; quando imitarem o OHIF, copie o HTML e os nomes **daqui**, não de
   memória.

## Limites (o que a bancada NÃO garante)

- O pacote do npm e a imagem Docker da produção são a **mesma versão** do OHIF
  (3.9.2), montadas pela equipe do OHIF, mas não são o mesmo arquivo: os nomes
  internos dos arquivos diferem. A conferência final de cada versão continua
  sendo na homologação, com a imagem Docker.
- As imagens vêm de um DICOMweb de mentira, não do Orthanc. Aqui não se testam
  a portaria das imagens (nginx), o login nem as marcações gravadas no Rádix.
- O navegador desenha por software (sem placa de vídeo). Serve para conferir
  comportamento e textos, não desempenho.
- Desde 07/12/2026 (decisão D13 do responsável) a bancada é a **7ª verificação
  automática** dos pedidos de mescla no GitHub
  (`.github/workflows/testes-visualizador.yml`). Desde 26/12/2026 ela roda em 4
  partes ao mesmo tempo (o OHIF e três pedaços da bancada da Estação), porque
  numa só passava do limite de 60 minutos; fica verde só se todas passarem. Ela depende do registro do npm
  estar no ar para baixar o pacote do OHIF; se ele falhar, basta rodar a
  verificação de novo.
