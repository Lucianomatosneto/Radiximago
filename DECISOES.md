# DECISÕES — WORKSTATION-2 (escolhas feitas sem perguntar, a mais segura/reversível)

- Base para REVERTER: commit df1f23aa (origin/redesign-ui no início do pacote).

## N1-01 (pintura some ao reabrir)
- O /soltar apagava a ficha 'aberta e não salva', e a pintura pessoal (CASCADE em
  curation_id) ia junto; ao reabrir surgia ficha nova.
- Escolha mais segura e ADITIVA: NÃO apagar a ficha quando há pintura pessoal (a
  ficha representa trabalho do usuário; ele reabre a MESMA). Não mexi na FK/CASCADE
  (seria alteração de schema não-aditiva). Ligação por série fica como robustez
  futura — não é necessária para o aceite, que passa com esta guarda.

## N2-05 — propagar sem estrutura ativa (22/12/2026)
Antes: o botão "Propagar" (em TC) ficava desabilitado quando não havia
estrutura ativa e `propagarVizinhos` saía em silêncio — clique sem retorno.
Decisão (reversível): deixar o botão clicável (desabilitado só enquanto
propaga) e o clique sem estrutura mostra o aviso novo `propagar.faltaEstrutura`
("Selecione a estrutura que você quer propagar…"). Nenhuma mudança de dados;
só UX. Teste: pintor-segmentacao.test.tsx "N2-05".
