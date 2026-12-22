# PENDÊNCIAS — WORKSTATION-2 (bloqueios: senha, serviço externo, autorização)

(nenhuma até agora)

## Precisam de validação VISUAL num navegador (não dá para provar o aceite aqui)
Estes tocam a renderização do Cornerstone3D; o aceite é visual (proporção, quadro
preto, câmera). Deixo a análise pronta para uma sessão com navegador.

- **N1-02** imagem esticada após Panorâmica→2×2. Análise: `cena.redimensionar()`
  (cena.ts:344) chama `motor.resize(true, true)` — o 2º `true` PRESERVA a câmera;
  vindo da Panorâmica (layout 'um', outra proporção) a câmera fica incompatível
  com o quadrante 2×2. Proposta: na TROCA DE LAYOUT (EstacaoTrabalho.tsx:724),
  re-ajustar (resize + resetCamera por viewport), e garantir que roda depois do
  grid assentar (duplo requestAnimationFrame). Risco: mexer em câmera do
  Cornerstone sem ver render.
- **N2-01** quadros pretos ao reabrir a tomografia (contexto WebGL perdido).
- **N2-02** desfazer seta pela metade trava medidas ("grouped memos" — interno do
  Cornerstone).
- **N2-03** barra superior da Pintura (Régua/Ângulo/+/−) não age na imagem visível.

- **N1-03** rótulo "Coronal" sobre imagem axial durante carregamento lento. O
  conserto limpo (remontar a imagem com `key` por plano+corte, ou estado de
  carregamento com onLoad) esbarra no harness de teste (o `key` fez o RTL ver
  "múltiplas imagens"; o onLoad não dispara no jsdom e o overlay interceptava
  cliques das medidas). Precisa ajustar o harness OU validar no navegador.
  Proposta: estado `imgCarregando` + onLoad + overlay `pointer-events-none`,
  disparando onLoad nos testes.

- **N1-04** marca "não calibrado" em todo mm/mm²/mm³ e no STL, em todas as telas.
  A maioria dos rótulos é desenhada pelo Cornerstone (visor nativo, números
  sobre a imagem) e pelo three.js (3D), ou vem do backend (volume_mm3 em
  Estrutura3d.tsx, já rotulado "Volume aproximado"). Precisa decidir e fiar o
  ESTADO de calibração (série calibrada? -> Calibracao.calibrado_em) até cada
  ponto de exibição, senão corre-se o risco de marcar como "não calibrado" uma
  medida já calibrada (marca de segurança errada é pior que ausente).
  Plano: (1) propagar `calibrado: boolean` da série para Estrutura3d, visor
  nativo e export STL; (2) sufixo i18n `naoCalibrado` ("· não calibrado") nos
  rótulos quando !calibrado; (3) nos metadados do STL, campo/descrição
  "medidas não calibradas" quando !calibrado; (4) validar no navegador com
  exame sintético. Testável por componente (Estrutura3d) uma vez fiado o estado.

- **N2-10** confirmar intenção: "Apagar todas" já não toca nas pinturas (são
  máscaras no servidor, não anotações). Hoje ele limpa medidas + crosshairs
  (crosshairs é intencional conforme teste). Feito: tooltip esclarecendo.
  Se a intenção for NÃO limpar crosshairs (só medidas), é mudança de
  comportamento + ajuste do teste estacao-cena — precisa do aval do Luciano.

- **N2-11 (parte visual)** o "X" da apresentação da aula fica coberto pela ficha
  de dentes. O painel é `createPortal` para o body com `z-[60]`; se a ficha da
  página de curadoria tiver z maior, cobre o X. Precisa checar no navegador o z
  da ficha e ajustar. A parte do Esc já foi feita (fecha a apresentação).

- **N2-06** numeração invertida Estação×Pintura — DIAGNOSTICADO (22/12).
  Provado por teste que o BACKEND (plano.png: Pintura, lesões, Momentos, Aula)
  numera o axial por z crescente (índice 0 = corte mais baixo), independente da
  ordem do Orthanc. A Estação usa o índice nativo do Cornerstone (cena.ts ~1621,
  `corte = getSliceIndex()+1`). Falta SÓ confirmar no navegador, com o exame
  sintético (marcas em z opostos), se o Cornerstone está invertido; se estiver,
  o conserto é 1 linha no axial (ou ordenar os imageIds por z). Procedimento e
  plano em claude/diretriz-mestra/N2-06_numeracao_cortes_diagnostico_2026-12-22.md.
- **N2-09** volume com filtro HU leva 9–16 s (meta: ≤2 s após o 1º cálculo).
  Gargalo: `fonte.carregar_volume(g, box)` (segmentacoes_router.py:300) redecodifica
  o DICOM a cada chamada. Plano: cache da SÉRIE decodificada em `reconstrucao.fonte`
  (chave = UID da série; a série original é imutável, então não precisa invalidar),
  LRU de 1–2 séries para limitar memória (~200 MB cada em int16), e fatiar a box a
  partir dela. É mudança de desempenho Nível 2 (memória), precisa medir no stack
  real com Orthanc. Teste do cache-hit: mockar o carregador e conferir 1 decode
  entre 2 chamadas.

- **N2-13** Reconstrução 2 (curva errada) é a padrão. Aceite: abrir a melhor e
  deixar escolher a padrão. Precisa decisão de domínio (qual reconstrução é a
  "melhor") + validação visual — não dá para escolher às cegas.

- **N2-04** propagação com Dice ≥ 0,90 por corte. Meta de qualidade de algoritmo;
  precisa do exame sintético para medir. Fora do que dá para validar aqui.

- **N2-12** tarja preta sobre dentes. Toca a anonimização (regra 7 do pacote: não
  alterar). Cobrir só o texto detectado + ajuste do curador com registro. Visual +
  sensível → requer navegador e cuidado especial. Não mexido.

### Habilitador comum (teste de aceite #1 do pacote)
Vários itens acima (N2-04/06/09/13) dependem do **exame sintético** (esferas e
cilindros de tamanho/densidade conhecidos, arcada com 4 "dentes", e um exame com
escala errada) carregado no Orthanc local e renderizado no navegador. Construir
esse exame é o próximo grande passo que destrava a validação desses itens.
