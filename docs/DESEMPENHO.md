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
- Miniaturas e prévias com `ETag`/cache no navegador.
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
