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
