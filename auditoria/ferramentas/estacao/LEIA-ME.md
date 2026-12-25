# Bancada da Estação

Abre a Estação de Trabalho **de verdade**, num navegador de verdade, com um exame artificial. Criada em 22/12/2026 (RDX-023).

## Para que serve

Os testes das telas rodam sem placa de vídeo e imitam o motor de imagens. Imagem esticada, quadro preto ou corte trocado não aparecem neles. Aqui a imagem é desenhada e o teste mede o que foi desenhado.

O exame é o `backend/tests/exame_sintetico.py`: uma esfera, um cilindro e duas marcas de tamanho e densidade conhecidos. Nenhum dado de paciente.

## Como rodar

```bash
cd frontend && npm ci                                   # só na primeira vez
cd ../auditoria/ferramentas/frontend-testes && npm ci   # só na primeira vez
npm run estacao
```

O comando compila as telas, liga a bancada, roda os testes e guarda a foto dos 3 planos e do 3D em `auditoria/relatorios/estacao/`.

| Variável | Para quê |
|---|---|
| `PYTHON` | Python com `pydicom`, `numpy` e `Pillow`, se não for o `python3` |
| `PLAYWRIGHT_CHROME_DO_SISTEMA` | usar um Chrome já instalado |
| `BANCADA_SEM_COMPILAR=1` | repetir os testes sem compilar, se as telas não mudaram |

Para olhar a Estação sem os testes: `bash auditoria/ferramentas/estacao/servir.sh` e abrir o endereço escrito no começo desse arquivo.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `servir.sh` | compila as telas e liga tudo |
| `servidor_bancada.py` | entrega as imagens e faz o papel da API, só neste computador |
| `../frontend-testes/playwright.estacao.config.ts` | configuração do navegador automático |
| `../frontend-testes/estacao-real/apoio.ts` | abre a Estação e mede os objetos desenhados |
| `../frontend-testes/estacao-real/*.spec.ts` | os testes |
| `servidor_dicomweb_teste.py` | servidor de imagens mais antigo, para abrir a Estação à mão em modo de desenvolvimento |

## Limites

- As imagens não vêm do Orthanc, e a API é de ensaio. Login, permissões e gravação não são testados aqui.
- O desenho é por software: serve para conferir a imagem, não a velocidade.
- O exame sem tamanho de pixel (`1.2.826.0.1.3680043.10.1338.2`) abre com 1 mm por pixel provisório: as medidas saem em px, e o que ainda aparece em mm leva a marca "não calibrado" (RDX-057).
