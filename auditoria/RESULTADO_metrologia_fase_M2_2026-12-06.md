# RESULTADO — Fase M2: metrologia das ferramentas de medida e da exportação (06/12/2026)

**Ramo:** `metrologia/fase-m2` (a partir de `redesign-ui`). **Origem:** Diretriz
Mestra §§3, 4 e 11; pendências da Fase M1 (PR 318, itens `LEITURA-01/02/03`,
`OPER-12`, `MEDIDA-18`). **Trabalho só na cópia** `C:\Users\lmnvo\Radix-trabalho`;
nada contra containers/banco/Orthanc de produção (§10.1).

Fecha as pendências da M1 que dependem do FRONTEND: (A) provar que as medidas
usam a escala certa; (B) levar a escala para a imagem/vídeo exportados. Só dados
sintéticos (metadados DICOM inventados nos testes).

---

## 1. Funções encontradas (onde a escala é escolhida/entregue)

A conta pixel→mm é do **cornerstone3D/OHIF** (biblioteca externa). O que o Radix
controla — e o que foi testado — é **escolher e entregar** a escala, e **rotular**
a unidade/escala. Pontos reais:

| Papel | Arquivo | Função |
|---|---|---|
| Entregar o Pixel Spacing ao cornerstone (sem trocar o eixo) | `frontend/src/lib/estacao/dados.ts:65` | `carregarSerie` → `metaDataManager.add` |
| Calibração do curador (sobrescreve a escala) | `frontend/src/lib/estacao/calibracao.ts:58` | `aplicarCalibracao` (puro) |
| Detectar ausência de escala | `frontend/src/lib/estacao/cena.ts:64` | `temPixelSpacing` → `semEscalaFisica` |
| Rótulo da medida (mm/px, mm²/px²) | `frontend/src/lib/estacao/escala_texto.ts` (novo) | `textoDistancia`, `textoArea` |
| Texto da medida na lista | `frontend/src/lib/estacao/cena.ts:1504` | `avisarMedidas` |
| Escolha PixelSpacing vs ImagerPixelSpacing (2D/OHIF) | `ohif/app-config.template.js:906` | `inst.PixelSpacing \|\| inst.ImagerPixelSpacing` |
| Rótulo de escala na exportação | `frontend/src/lib/estacao/escala_texto.ts` (novo) | `textoDeEscalaExport` |
| Carimbo do rodapé (foto + vídeo) | `frontend/src/lib/estacao/carimbo.ts` (novo) | `desenharCarimbos` |

---

## 2. Tolerâncias (definidas ANTES, com motivo)

- **Dimensão linear / escala declarada:** ±1 pixel (discretização). Nos textos
  a comparação é de **igualdade exata** da string (sem cálculo aproximado); o
  valor declarado tem de bater com o Pixel Spacing.
- **Ângulo:** ±1,0° (1 px num extremo de ~120 px ≈ 0,5°).
- **Ordem do eixo (anisotrópico):** igualdade exata de `[linha, coluna]` (nunca
  trocados).

---

## 3. Resultados (religação da matriz)

Detalhe em `auditoria/metrologia/MATRIZ_metrologica.csv` (8 colunas, aspas em
todos os campos, conferido com `csv.reader`).

- **PARTE A — ferramentas de medida:**
  - `LEITURA-01` (PixelSpacing isotrópico) → **APROVADO** — `ohif-tamanho-real.test.tsx` + `estacao-escala-entrega.test.ts`.
  - `LEITURA-02` (anisotrópico, eixo certo) → **APROVADO** — `estacao-escala-entrega.test.ts` (ordem `[0,1; 0,2]` preservada) + `estacao-escala-texto.test.ts`.
  - `LEITURA-03` (só ImagerPixelSpacing) → **APROVADO** — `ohif-tamanho-real.test.tsx`.
  - `OPER-12b` (entrega da escala anisotrópica) → **APROVADO** — `estacao-escala-entrega.test.ts`.
  - `OPER-12` (número do ângulo 30° anisotrópico) → **PENDENTE** — o ângulo é do
    cornerstone `AngleTool` (mundo mm); a ENTREGA da escala está testada
    (OPER-12b) e a matemática do ângulo sob anisotropia está provada no backend
    (OPER-11, PR 318). Falta um teste **e2e** com o cornerstone real (jsdom não
    tem o motor). Não aprovo sem teste numérico.
  - `MEDIDA-17` (medidas usam a escala; mm com escala) → **APROVADO** — `estacao-cena.test.ts`.
  - `MEDIDA-19` (sem escala → "px", nunca "mm") → **APROVADO** — DEFEITO da M1
    corrigido (teste antes, correção depois): `estacao-escala-texto.test.ts` +
    `estacao-cena.test.ts` (exame sem Pixel Spacing).
- **PARTE B — exportação:**
  - `MEDIDA-18` (escala na foto/vídeo) → **APROVADO** — `estacao-cena.test.ts`
    (a foto carimba `pixel do exame: X × Y mm` = espaçamento; sem escala →
    `escala desconhecida`), `estacao-carimbo.test.ts`, `estacao-escala-texto.test.ts`.
- **Resumo:** 19 APROVADO, 5 PENDENTE, 0 REPROVADO (os PENDENTE: `OPER-12`,
  `FISICA-19`, `SEG-20/21/22`).

---

## 4. Defeitos (teste antes, correção depois)

1. **Medida mostrava "mm" sem escala física (M1, item 4).** `avisarMedidas`
   sempre punha "mm"/"mm²", mesmo quando o exame não traz Pixel Spacing (o motor
   usa 1 mm/pixel). **Correção:** com `semEscalaFisica`, a distância sai em "px"
   e a área em "px²" (via `textoDistancia`/`textoArea`). O aviso visual já existia
   (`CalibrarMedidas.tsx`); agora a própria medida não finge mm.
2. **Exportação não levava a escala (M1, `MEDIDA-18`).** A foto/vídeo só
   carimbavam a marca d'água. **Correção:** `desenharCarimbos` passa a carimbar
   também `pixel do exame: X × Y mm` (ou `escala desconhecida`) no rodapé, nos
   **dois formatos** (foto e vídeo).

**Escolha da solução (B):** rodapé com o tamanho do pixel do exame (= Pixel
Spacing), em vez de embutir a camada SVG da barra de escala/medidas no canvas.
Motivo: é a solução mais simples que funciona igual em PNG e vídeo (um texto no
canvas), não depende de rasterizar SVG, e o valor é verificável contra o Pixel
Spacing do volume. A barra de escala interativa da tela (SVG) continua só na
tela; embuti-la no canvas fica como melhoria futura.

---

## 5. Mutações REAIS no código do sistema (7 — o pedido era ≥ 6)

Alterar o código, rodar os testes metrológicos, ver se pegam, restaurar com
`git checkout` (nada mutado é commitado — árvore dos módulos confirmada limpa).
Execução no host (Vitest), sem produção. **7 de 7 pegas.**

| Mutação | Arquivo | O que muda | Pegou? | Testes quebrados |
|---|---|---|---|---|
| MUT-F1 | escala_texto.ts | distância sempre "mm" (ignora falta de escala) | **SIM** | 2 |
| MUT-F2 | escala_texto.ts | exportação declara mm mesmo sem escala física | **SIM** | 2 |
| MUT-F3 | escala_texto.ts | exportação troca a ordem do spacing (dy × dx) | **SIM** | 2 |
| MUT-F4 | escala_texto.ts | área sempre "mm²" (ignora falta de escala) | **SIM** | 2 |
| MUT-F5 | cena.ts | `avisarMedidas` fixa "mm" na distância | **SIM** | 1 |
| MUT-F6 | carimbo.ts | exportação não carimba a escala | **SIM** | 4 |
| MUT-F7 | app-config.template.js | OHIF usa ImagerPixelSpacing havendo PixelSpacing | **SIM** | 1 |

Cobrem os exemplos pedidos: trocar a ordem do spacing (F3), usar
ImagerPixelSpacing quando há PixelSpacing (F7), exportação sem escala (F6),
mostrar mm sem escala (F1/F4/F5). "Ângulo em pixels" não tem código Radix a
mutar (o ângulo é do cornerstone) — ver `OPER-12`.

---

## 6. Números (Vitest / catraca / pytest)

- **Vitest (arquivos do M2), rodados em isolamento na cópia:** **74 testes, 74
  passam** em 6 arquivos — `estacao-escala-texto` (7), `estacao-carimbo` (2),
  `estacao-escala-entrega` (2), `estacao-cena` (44; +3 do M2), `estacao-calibracao`
  (37→inalterado), `telas/ohif-tamanho-real` (+1).
- **Catraca (cobertura do frontend):** as funções novas (`escala_texto.ts`,
  `carimbo.ts`) e as mudanças no `cena.ts` entram cobertas pelos testes novos; a
  refatoração do carimbo **removeu** linhas duplicadas não cobertas do laço de
  vídeo. Mínimos em `vitest.config.ts` (linhas 88,8 / statements 86,2 / branches
  80,0 / functions 84,1) seguem iguais; **nenhuma exclusão nova**. A verificação
  global da catraca é a do **CI** (as execuções locais da suíte completa não são
  ambiente fiel — faltam deps/ambiente de algumas telas).
- **pytest:** inalterado (M2 não toca no backend).
- **Qualidade:** `tsc --noEmit` limpo; ESLint sem erros nos arquivos alterados.

---

## 7. O que segue PENDENTE

- `OPER-12` — número do ângulo anisotrópico: precisa de teste **e2e** com
  cornerstone real (o ângulo é calculado pela lib externa; jsdom não roda o
  motor). A base (entrega da escala) está testada; a matemática está provada no
  backend (PR 318).
- Barra de escala interativa (SVG da tela) embutida no canvas exportado — optou-se
  pelo rodapé de texto; embutir o SVG fica para fase futura.
- `FISICA-19` (objeto físico) — fora do escopo; `SEG-20/21/22`
  (segmentação/malha/STL) — não implementado nesta fase (§3).

---

## 8. Produção não foi tocada

Todo o trabalho foi na cópia `C:\Users\lmnvo\Radix-trabalho`. Não rodei
`docker compose` a partir dela. Os testes do frontend rodaram no **host** (Node),
sem banco nem Orthanc. As mutações rodaram no host, com `git checkout`
restaurando cada arquivo. Nenhum container, banco ou Orthanc de produção foi
usado.
