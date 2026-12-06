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

- **APROVADO (15):** `LEITURA-01..04`, `OPER-05..13`, `EXPORT-14..16`,
  `MEDIDA-17`.
- **PENDENTE (6):** `MEDIDA-18` (exportação PNG/vídeo da Estação — achado),
  `FISICA-19` (objeto físico — fora do escopo), `SEG-20/21/22`
  (segmentação / malha / STL — não implementado nesta fase, §3 da Diretriz).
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

## 6. Mutações (10 — o pedido era ≥ 8)

Cada mutação mostra a conta correta dentro da tolerância e uma conta com erro
típico FORA dela, provando que o teste pega o defeito
(`backend/tests/metrologia/test_metro_mutacoes.py`):

1. **M1** giro 90° sem trocar o `PixelSpacing` (pixel anisotrópico).
2. **M2** assumir 1 mm por pixel (ignorar o `PixelSpacing`).
3. **M3** ler o `PixelSpacing` na ordem trocada `[coluna, linha]`.
4. **M4** recorte reescalando o `PixelSpacing` pela razão do corte.
5. **M5** ângulo calculado em pixels, sem converter pelo spacing (anisotrópico).
6. **M6** usar `dy` no lugar de `dz` (espaçamento entre fatias).
7. **M7** confiar no `SpacingBetweenSlices` da tag em vez de derivar do `IPP`.
8. **M8** MPR sem reamostrar para pixel quadrado (medir z em pixels de x).
9. **M9** plano oblíquo com pixel = `max(espaçamento)` em vez de `min`.
10. **M10** anonimização removendo o `PixelSpacing`.

---

## 7. Números (pytest / Vitest / catraca)

- **pytest — base metrológica nova:** **26 testes, 26 APROVADO** (rodados em
  isolamento no container de teste do projeto, banco separado
  `radix_imago_teste`):
  - `test_metro_leitura_2d.py` — 8
  - `test_metro_mpr_3d.py` — 6
  - `test_metro_anonimizacao.py` — 2
  - `test_metro_mutacoes.py` — 10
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

## 9. Como rodar a base metrológica

Área de trabalho separada da produção (a pasta de produção
`C:\Users\lmnvo\Radiximago` **não** é usada para desenvolvimento — §10.1).

```
# na cópia de trabalho, com o container de teste do projeto:
docker compose exec radix-api python scripts/rodar_testes.py tests/metrologia -q
```

O gerador e os testes não usam nenhum dado real; o banco usado é o
`radix_imago_teste` (separado), nunca o do sistema.
