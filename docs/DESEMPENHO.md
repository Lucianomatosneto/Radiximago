# Desempenho do Radix Imago

Registro das medidas para o sistema carregar mais rápido, com o motivo de
cada uma (para a dissertação: decisões de arquitetura justificadas).

## 05/12/2026 — o que estava lento e o que mudou

| Onde | Problema | Medida | Ganho esperado |
|---|---|---|---|
| Telas (radix-frontend) | Rodavam em **modo desenvolvimento** (`next dev`): cada página era compilada na hora em que era aberta e a pasta do Windows era vigiada o tempo todo (`WATCHPACK_POLLING`), gastando processador | **Telas compiladas por padrão** (`Dockerfile.prod`: `next build` uma vez + `next start`). O modo desenvolvimento ficou em `docker-compose.modo-desenvolvimento.yml` | Páginas abrem na hora (sem "compilando…"); menos memória e processador; some o erro "Unexpected end of JSON input (loadManifest)" |
| Portaria das imagens (radix-orthanc-cors) | Cada corte da tomografia (centenas por série) gerava uma consulta ao backend (login + banco) antes de seguir ao Orthanc | **Memória de 30 s** da resposta "pode", por pessoa + método + estudo (`proxy_cache` do Nginx). Risco aceito em `docs/SEGURANCA.md` seção 9 | A 1ª fatia de um estudo consulta o backend; as demais, não |
| Listas DICOMweb | Metadados de séries/cortes em JSON grande, sem compressão | **gzip** para `application/dicom+json` e JSON no proxy | Listas viajam ~5× menores |
| Anonimização automática (radix-api) | A cada minuto o laço perguntava ao Orthanc "de onde veio?" para CADA corte de tomografia enviada pela tela (centenas de pedidos por minuto, visíveis nos registros) | **Memória das instâncias que não vieram de aparelho** (a origem nunca muda); podada a cada volta | O laço passa a fazer só 1 pedido por minuto (a lista) quando não chega nada novo |

O que **já** seguia boas práticas de sistemas de imagem e foi mantido:

- Estação de trabalho: volume em *streaming* (`cornerstoneStreamingImageVolume`), cortes
  decodificados em paralelo por *web workers* (até 4), sem reduzir a resolução.
- Miniaturas e prévias com `ETag`/cache no navegador. Só baixam as que estão à vista, ou quase; vão 4 por vez, e nenhuma nova é pedida enquanto uma imagem abre no visualizador, por até 30 s (RDX-380, 02/01/2027). Ficam fora da fila a que a pessoa pediu (lupa) e a imagem inteira, usada na coluna de estudos dos Detalhes e em Imagens selecionadas. Na bancada, com 64 imagens e um servidor que atende 4 pedidos por vez, a tomografia abriu em 1,7 a 3,0 s, contra 20 s antes. Não medido na produção.
- OHIF para radiografias, lendo direto por DICOMweb.

## Como atualizar no computador do Luciano

```
git pull
docker compose up -d --build radix-api
docker compose up -d --build radix-frontend
docker compose up -d --force-recreate radix-orthanc-cors
```

A 1ª construção das telas compiladas demora alguns minutos. Depois de
cada `git pull` que mude telas, rode de novo a linha do `radix-frontend`.

## Testes

- `auditoria/ferramentas/nginx/testar_portaria.sh` — roda o arquivo real do
  Nginx com backend e Orthanc falsos: 3 cortes = 1 consulta; 403 nunca
  guardado; `..`/`%2e` não aproveitam a memória; outra pessoa não usa a
  resposta guardada; compressão ativa.
- `backend/tests/test_anonimizacao_regras.py::test_origem_de_quem_nao_veio_de_aparelho_e_perguntada_uma_vez_so`.

## Próximos passos possíveis (só depois de medir)

- Orthanc: `DicomWeb.SeriesMetadata` mais leve e mais *threads* de metadados,
  se a abertura da tomografia ainda demorar (exige testar se o motor 3D
  recebe todas as informações de posição).
- Cache das respostas da API de busca (lista de fichas) no backend.

## Estação: abrir tomografias mais rápido (05/12/2026, item 4 do plano da Estação)

**Problema encontrado:** o quadro 3D recebia o volume desde o início. A
cada corte que chegava pela rede, o 3D (renderização volumétrica, a parte
mais pesada) era desenhado de novo. A rede não era o gargalo: os cortes
chegavam em poucos segundos, mas o processamento seguia corte por corte.

**Medição** (tomografia sintética de teste, 128 cortes, Chrome sem placa de
vídeo, `auditoria/ferramentas/estacao/servidor_dicomweb_teste.py`):

| Situação | Antes | Depois |
|---|---|---|
| sem demora de rede | 95 s | 11 s |
| 150 ms de demora por corte (simulando o túnel) | 98 s | 12 s |

Num computador com placa de vídeo os números absolutos são menores, mas a
proporção vale: o 3D deixava de ser desenhado uma vez por corte.

**O que mudou** (`lib/estacao/cena.ts`):

1. Os três planos recebem o volume na hora, e os cortes aparecem enquanto
   chegam.
2. O 3D só recebe o volume quando ele termina de chegar (`ligar3d`).
   Enquanto isso, o quadro 3D mostra o aviso "O 3D aparece quando o volume
   terminar de carregar (x%)".
3. O que a pessoa já escolheu no 3D durante a carga (predefinição, recorte,
   trecho Início–Fim, 3D fino) é aplicado assim que o 3D fica pronto.
4. A rotação e o vídeo do 3D esperam o 3D ficar pronto.
5. Reabrir o mesmo exame sem recarregar a página: o volume já está na
   memória do navegador e o motor avisa na hora (`load` com aviso). Antes
   esse caso dependia de um evento que não chegava de novo.

## Recarregar a tomografia sem baixar de novo (RDX-109, 25/12/2026)

**Espera a decisão do Luciano.** Este documento já registrava, em 05/12/2026, que
reaproveitar os cortes guardados no disco do navegador dependia dele: a regra é guardar
só preferências (ASVS 14.3.3), e em computador compartilhado outra pessoa poderia achar
as imagens no disco.

**O que a medição mostrou:** os cortes **já ficavam** no disco do navegador (97 MB depois
de abrir o exame), só que sem serventia: a cada F5 tudo era baixado outra vez.

**Medição** (Orthanc e Nginx de verdade com o arquivo da portaria, telas compiladas,
Chrome sem placa de vídeo, 400 cortes de 512 × 512 com ruído artificial, internet imitada
de 8 Mbps e 60 ms):

| Etapa | 1ª abertura | F5, antes | F5, depois |
|---|---|---|---|
| Lista dos cortes chega | 8,5 a 9 s | 6,4 s | 3,3 s |
| Último corte chega | 102 s | 101 s | 12 s |
| 3D aparece | 104 s | 102 s | 14 s |
| Baixado em cortes | 98 MB | 98 MB | 0,1 MB |

Com 250 ms de demora, o F5 leva 22 s. O tempo é quase todo de internet: descomprimir e
desenhar cabe no que sobra. **A 1ª abertura não muda.** Não medido: a internet, o Orthanc
da produção e exame real.

**Como funciona:** cada corte sai com uma etiqueta (ETag), e o navegador pergunta sempre
antes de usar o que guardou (`private, no-cache`). A portaria decide primeiro: sem login
ou sem permissão, o corte guardado não abre no Rádix. O arquivo é o número do corte, que
muda quando a imagem é girada, recortada ou tarjada.

**O que continua possível:** quem tem acesso técnico ao computador pode achar as imagens
anonimizadas na pasta do navegador se a pessoa não clicar em "Sair". Isso já era assim.

**O que foi testado e deixado de fora:** pedir os cortes em JPEG-LS. O pedido de hoje traz
duas opções, e o Orthanc 1.12.2 atende a última, sem compressão. Pedindo só JPEG-LS, o corte
cai de 249 para 185 KB, mas um corte com sinal e 13 bits **derrubou o Orthanc**. Só com
ensaio na versão exata da produção.
