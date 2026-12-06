# RESULTADO — Fase M1: base de testes metrológicos (06/12/2026)

**Ramo:** `metrologia/fase-m1` (a partir de `redesign-ui`, já atualizado com o
PR 316 — que retirou a escala 2D do PR 310 e removeu `dicomweb_metadados.py`).
**Origem:** Diretriz Mestra §§3, 4 e 11.

Esta fase **MEDE e DOCUMENTA** a precisão de medidas e geometria sobre imagens
e volumes DICOM **sintéticos** de dimensões conhecidas. Só corrige defeito
comprovado por teste (teste antes). Nenhum dado clínico — tudo é gerado por
código em `backend/tests/metrologia/gerador.py`.

Entrega junto com `auditoria/metrologia/MATRIZ_metrologica.csv` (uma linha por
item, com tag/fundamento, tolerância, teste, resultado e evidência).

---

## 1. Inventário (PASSO 1) — onde a geometria é lida, usada, alterada ou gravada

| Ponto | Arquivo | O que faz com a geometria | Teste |
|---|---|---|---|
| Recorte da moldura | `app/modules/geometria_imagem.py:264-284` | muda só `Rows`/`Columns`; **preserva** `PixelSpacing` | `test_geometria_imagem.py` + novos |
| Giro 90/180/270 | `app/modules/geometria_imagem.py:287-312` | **troca** `PixelSpacing`/`ImagerPixelSpacing`/`NominalScannedPixelSpacing`/`PixelAspectRatio` no giro 90/270 | `test_geometria_imagem.py:156` + novos |
| Marcações acompanham | `app/modules/geometria_imagem.py:337-381` | coordenadas relativas (0–1) giram/recortam junto | `test_geometria_imagem.py` |
| Leitura do volume (TC) | `app/modules/reconstrucao/fonte.py:55-136`, `motor.py:64-104` | lê `PixelSpacing`→(dy,dx); **deriva `dz` do `ImagePositionPatient[2]`** (ignora `SpacingBetweenSlices`/`SliceThickness`); exige cortes axiais e espaçamento regular | `test_reconstrucao_motor.py` + novos |
| MPR ortogonal | `app/modules/reconstrucao/motor.py:302-351` | pixel quadrado = `min(espaçamento)`; reamostra; inverte sagital/coronal | `test_mpr_curadoria.py` + novos |
| Plano oblíquo | `app/modules/reconstrucao/motor.py:400-488` | grade em mm do paciente a partir de `ImageOrientationPatient`; devolve `canto` (= `ImagePositionPatient` exportado) | `test_serie_obliqua.py` + novos |
| Série derivada (gravação) | `app/modules/reconstrucao/dicom_derivado.py:126-195` | **grava** IOP/IPP/`PixelSpacing`/`SliceThickness`/`SpacingBetweenSlices` | `test_serie_obliqua.py` |
| Segmentação 3D | `app/modules/segmentacao3d.py:164-183` | `volume_mm3 = soma·dx·dy·dz` no grid da TC | `test_segmentacao3d.py` |
| Régua da prancha | `app/modules/prancha_cortes.py:55-137` | régua de 10 mm a partir de `PixelSpacing` | `test_prancha_cortes.py` |
| Anonimização | `app/modules/orthanc_client.py:160-235` | perfil PS3.15 Básico (**denylist**); `Keep/Replace/Remove` **não citam geometria** | `test_anonimizacao_regras.py` + novos |
| Protege volume | `app/modules/substituir_instancia.py:44-74` | proíbe girar/recortar corte de volume (presença de `ImagePositionPatient`) | `test_girar_imagem.py` |
| Foto de celular | `app/modules/foto_para_dicom.py:82` | **omite** `PixelSpacing` de propósito (sem escala real) | `test_foto_celular.py` |
| Medidas da Estação | `frontend/src/lib/estacao/` (cornerstone3D) e OHIF 2D | distância/ângulo/área em mm a partir do `PixelSpacing` do volume; OHIF 2D usa `PixelSpacing‖ImagerPixelSpacing` | Vitest (`estacao-cena`, `estacao-calibracao`, `ohif-tamanho-real`) |

Observação sobre o PR 316: a “portaria das imagens” **não altera mais
metadados** (o módulo `dicomweb_metadados.py` foi removido). Isso é **melhor**
para a geometria: o DICOM de origem passa sem edição de escala.

---

## 2. As quatro precisões (separadas, §4 da Diretriz)

1. **Dados originais** — a escala e a posição como vêm no cabeçalho DICOM
   (`PixelSpacing`, `ImagerPixelSpacing`, `ImagePositionPatient`). Itens
   `LEITURA-01..04`. **Medida e conferida.**
2. **Operações computacionais** — recorte, giro, MPR (axial/coronal/sagital/
   oblíquo), ida-e-volta. A dimensão física do objeto é preservada pela conta.
   Itens `OPER-05..13`. **Medida e conferida.**
3. **Geometria exportada** — o que o arquivo derivado/anonimizado declara
   (giro troca o `PixelSpacing`; série oblíqua grava IOP/IPP/espessura;
   anonimização preserva as tags). Itens `EXPORT-14..16` + `MEDIDA-18`.
   **Medida; 1 achado em aberto (exportação PNG/vídeo da Estação).**
4. **Objeto físico** — mm no arquivo = mm no mundo real. **FORA DO ESCOPO**
   desta fase (não há fantoma físico de referência); depende da calibração do
   aparelho de aquisição. A calibração pelo curador (`calibracao.py`) existe
   justamente para corrigir escala errada de origem. Item `FISICA-19`.

---

## 3. Tolerâncias (definidas ANTES de rodar, com motivo)

- **Dimensão linear 2D:** ±1 pixel. A borda de um objeto só é localizável
  dentro de um pixel (discretização); um objeto de N pixels pode ser medido
  como N ou N±1 conforme limiar/arredondamento.
- **Dimensão 3D ao longo de um eixo:** ±1 **voxel original** daquele eixo
  (`dx`, `dy` ou `dz`). A resolução física é limitada pelo espaçamento da
  **aquisição**, não pelo pixel quadrado reamostrado. Para o eixo z isso é
  `dz` (0,5 mm no anisotrópico), maior que o pixel de saída — a tolerância
  honra o limite real.
- **Diâmetro no plano oblíquo:** ±1 pixel de saída (= o menor voxel), pois o
  corte passa pelo centro e a borda do disco é localizada dentro de um pixel.
- **Ângulo:** ±1,0°. Com um segmento de ~120 px por lado, 1 px num extremo
  gira o vetor em `atan(1/120) ≈ 0,5°`; ±1° cobre os dois extremos.
- **Preservação de tags (recorte, anonimização, ida-e-volta):** igualdade
  exata (não há cálculo).

As medidas ficaram **exatas** sobre o valor discretizado (ex.: paralelepípedo
10×20×30 mm → axial 9,90×20,10 mm; coronal 30,00 mm; esfera de 12 mm → disco de
12,00 mm), bem dentro das tolerâncias.

---

## 4. Resultados por item

Detalhe completo em `auditoria/metrologia/MATRIZ_metrologica.csv`. Resumo:

- **APROVADO (13):** `LEITURA-04`, `OPER-05..11`, `OPER-13`, `EXPORT-14..16`,
  `MEDIDA-17` — todos acionam **código real** do Radix (backend pytest) ou
  **Vitest** existente do sistema.
- **PENDENTE (9):**
  - `LEITURA-01/02/03` e `OPER-12` — **rebaixados** (revisão do auditor): esses
    testes fazem a conta de mm/grau **no próprio teste**, não acionam o código
    de medida do Radix (a medida 2D/angular é do frontend OHIF/cornerstone).
    Validam o gerador e o princípio; a medida pelo código real é coberta, de
    forma qualitativa, por `estacao-cena`/`ohif-tamanho-real` (Vitest). Falta um
    Vitest **numérico** dedicado com objeto sintético anisotrópico (e 30°).
  - `MEDIDA-18` (exportação PNG/vídeo da Estação — achado), `FISICA-19` (objeto
    físico — fora do escopo), `SEG-20/21/22` (segmentação / malha / STL — não
    implementado nesta fase, §3 da Diretriz).
- **REPROVADO:** nenhum.

---

## 5. Defeitos comprovados por teste

**Nenhum.** O item que a tarefa pediu atenção — **giro 90/270 com pixel
anisotrópico** — já estava **correto**: `girar_dicom` troca o par
`PixelSpacing`/`ImagerPixelSpacing`/`NominalScannedPixelSpacing`/
`PixelAspectRatio` junto com a matriz (`geometria_imagem.py:300-308`). Agora há
teste **metrológico** comprovando que a dimensão física do objeto é invariante
ao giro (`OPER-06`). Como não houve defeito, não há commit de correção —
apenas a base de testes. **Nenhuma alteração de código-fonte do sistema.**

---

## 6. Mutações

### 6.1 Testes de SENSIBILIDADE da tolerância (não são mutação)

`backend/tests/metrologia/test_metro_sensibilidade.py` (antes chamado
`test_metro_mutacoes.py` — **renomeado** após a revisão do auditor, porque não
é teste de mutação). Cada caso faz, sobre o mesmo objeto sintético, a conta
CORRETA (dentro da tolerância) e uma conta ERRADA típica (fora dela), só para
provar que a **faixa de tolerância** escolhida separa o certo do errado — não
toca no código do sistema. 10 casos `S1..S10`.

### 6.2 MUTAÇÕES REAIS no código do sistema

Mutação de verdade: alterar o código-fonte, rodar os testes metrológicos, ver
se **pegam**, e restaurar com `git checkout` (nenhum código mutado é
commitado — confirmado: a árvore dos módulos ficou limpa ao final). Execução
em container **isolado** (`docker run --network none`, montando a cópia de
trabalho, sem banco/Orthanc de produção), rodando `pytest tests/metrologia`.

**Resultado: 8 de 10 mutações pegas** (as 2 restantes são de ORIENTAÇÃO, não de
tamanho — fora do escopo da metrologia desta fase, e cobertas por testes de
orientação já existentes: `test_geometria_imagem.py`, `test_serie_obliqua.py`).

| Mutação | Arquivo | O que muda | Classe | Pegou? | Detalhe |
|---|---|---|---|---|---|
| MUT-01 | geometria_imagem.py | giro 90/270 NÃO troca o PixelSpacing | metrológica | **SIM** | 3 testes quebraram |
| MUT-02 | geometria_imagem.py | giro na direção errada (horário↔anti-horário) | orientação | NÃO | medida de tamanho é invariante à direção; pego por `test_geometria_imagem` |
| MUT-03 | geometria_imagem.py | regravação (recorte/giro) reescala o PixelSpacing | metrológica | **SIM** | 7 testes quebraram |
| MUT-04 | reconstrucao/motor.py | dz (entre fatias) dobrado | metrológica | **SIM** | 10 testes quebraram |
| MUT-05 | reconstrucao/motor.py | PixelSpacing lido na ordem trocada [col, lin] | metrológica | **SIM** | 1 teste (in-plane anisotrópico) |
| MUT-06 | reconstrucao/motor.py | MPR com pixel = max(espaçamento) | metrológica | **SIM** | 1 teste |
| MUT-07 | reconstrucao/motor.py | MPR sem inverter sagital/coronal | orientação | NÃO | medida de tamanho é invariante à inversão; orientação é coberta à parte |
| MUT-08 | reconstrucao/motor.py | plano oblíquo com pixel = max(espaçamento) | metrológica | **SIM** | 1 teste |
| MUT-09 | reconstrucao/motor.py | remove a conferência de espaçamento irregular | metrológica | **SIM** | 1 teste (novo) |
| MUT-10 | orthanc_client.py | anonimização passa a remover o PixelSpacing | metrológica | **SIM** | 2 testes |

As mutações MUT-05 e MUT-09 só foram pegas depois de **acrescentar** dois
testes nesta revisão (`test_mpr_axial_in_plane_anisotropico` e
`test_montar_volume_rejeita_espacamento_irregular`). As MUT-02 e MUT-07 (não
pegas) ficam registradas como **lacuna conhecida** da metrologia de *tamanho*:
orientação/espelhamento não alteram dimensão, e a verificação deles é de outra
natureza (já existe em `test_geometria_imagem`/`test_serie_obliqua`).

---

## 7. Números (pytest / Vitest / catraca)

- **pytest — base metrológica nova:** **28 testes, 28 APROVADO** (rodados em
  container **isolado** `docker run --network none`, montando a cópia de
  trabalho, sem banco/Orthanc de produção):
  - `test_metro_leitura_2d.py` — 8
  - `test_metro_mpr_3d.py` — 8 (inclui `in_plane_anisotropico` e
    `rejeita_espacamento_irregular`, acrescentados na revisão)
  - `test_metro_anonimizacao.py` — 2
  - `test_metro_sensibilidade.py` — 10 (antes `test_metro_mutacoes.py`)
- **pytest — suíte completa:** validada no **CI** (workflow “Testes do
  backend”). As mudanças são **aditivas** (só novos arquivos em
  `backend/tests/metrologia/`), não alteram nenhum teste nem código existente.
- **Vitest / catraca:** a cobertura do frontend **não muda** — esta fase não
  toca em `frontend/src`. Os mínimos da catraca seguem em
  `vitest.config.ts`: linhas 88,8 / statements 86,2 / branches 80,0 /
  functions 84,1. **Nenhuma exclusão nova de cobertura; catraca não baixa.**
- **Fonte dos números completos:** o run do **CI** no PR (pytest, Vitest com
  cobertura, tsc, build, ESLint, ruff, mypy). As execuções locais da suíte
  completa não são ambiente fiel (o container de produção não monta a árvore
  `frontend/`; o Vitest local, fora do runner do CI, falha por ambiente) —
  por isso a validação completa é a do CI, não a local.

---

## 8. Pendências e achados

- **Achado `MEDIDA-18` (exportação da Estação):** o PNG/vídeo baixado captura
  só o canvas WebGL (`frontend/src/lib/estacao/cena.ts:1326-1350`); a **barra
  de escala** (`ScaleOverlayTool`) e as **medidas** ficam numa camada SVG e
  **não entram no arquivo**, que também **não declara escala**. Não é erro de
  medida na tela (as medidas na tela usam o `PixelSpacing` do volume e estão
  corretas) — é **fidelidade da exportação**. Sugestão: fase futura (desenhar
  a barra de escala no canvas ou gravar a escala junto). Não corrigido aqui
  por não ser defeito de precisão comprovado e por ser frontend fora do teste
  automático desta fase.
- **Ressalva da anonimização:** geometria eventualmente gravada em tags
  **privadas/vendor** é perdida (o perfil remove todas as tags privadas). O
  round-trip **completo pelo Orthanc** fica **PENDENTE** (precisa do serviço
  de rede; aqui cobrimos a função pura `regras_de_anonimizacao` e a etapa
  pydicom de recorte).
- **Segmentação / malha / STL (`SEG-20/21/22`):** PENDENTE — não implementado
  nesta fase (§3 da Diretriz). O código de volume existe
  (`segmentacao3d.empacotar`) e pode ser validado numa próxima fase.
- **Objeto físico (`FISICA-19`):** fora do escopo (sem fantoma físico).

---

## 9. Como rodar a base metrológica (sem tocar a produção)

A pasta de produção `C:\Users\lmnvo\Radiximago` **não** é usada para
desenvolvimento (§10.1). Trabalha-se na cópia `C:\Users\lmnvo\Radix-trabalho`,
**sem `docker compose`** a partir dela. Os testes metrológicos são pydicom/numpy
puros (não precisam de banco nem de Orthanc), então rodam num container
**isolado**:

```
docker run --rm --network none \
  -v "C:/Users/lmnvo/Radix-trabalho/backend:/app" -w /app \
  -e DATABASE_URL="postgresql://u:p@127.0.0.1:1/radix_teste" \
  -e JWT_SECRET_KEY=x -e ORTHANC_PASSWORD=x -e ENVIRONMENT=test \
  --entrypoint pytest radiximago-radix-api:latest -q tests/metrologia
```

`--network none` garante que nada é acessado fora do container. A validação
completa (todas as suítes) é a do **CI** no PR.

---

## 10. Uso da PRODUÇÃO nesta fase (resposta à pergunta 4 do auditor)

Resposta objetiva e honesta.

**Antes** da instrução de §10.1 (a mensagem "Pare agora"), rodei comandos
**DENTRO do container de produção `radix-api`** (via `docker compose exec`), que
faz parte da stack de produção em execução. Esses comandos:

- usaram `scripts/rodar_testes.py`, que cria/usa um banco **SEPARADO**
  `radix_imago_teste` no **mesmo servidor PostgreSQL** da produção (container
  `radix-postgres`) — **nunca** o banco do sistema `radix_imago`. O `conftest.py`
  **recusa** rodar em banco cujo nome não contenha "test";
- **não** acessaram o **Orthanc** (`radix-orthanc`): os testes metrológicos e os
  smoke tests são pydicom/numpy puros, sem nenhuma chamada ao Orthanc;
- foram: um smoke test de importação do gerador; `rodar_testes.py tests/metrologia`
  (os 26 testes); e uma tentativa da suíte completa (interrompida por limitação
  de ambiente) — sempre apontando para o banco de teste.

**O que foi a "restrição de usar a produção":** a sua instrução de que
`C:\Users\lmnvo\Radiximago` é a **produção** (§10.1) e não pode ser área de
trabalho. Ela veio **depois** dos comandos acima.

**Depois** da instrução: **não rodei mais nada contra a produção.** Movi tudo
para a cópia `Radix-trabalho`; a validação passou a ser o **CI**; e as mutações
reais desta revisão rodaram em container **isolado** (`docker run --network none`),
sem qualquer link ao banco/Orthanc de produção.

**Dado em risco:** nenhum. O banco de teste é separado e descartável; o Orthanc
não foi acessado. Com total transparência, porém: os comandos **executaram
dentro do container de produção** e **no servidor PostgreSQL de produção** (em
banco separado). Nenhum dado do sistema foi lido, escrito ou apagado.
