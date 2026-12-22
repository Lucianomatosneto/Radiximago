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

## N2-10 — "Apagar todas" (22/12/2026)
Investigado: "Apagar todas" chama apagarMedidas(), que remove anotações do
Cornerstone (régua/ângulo/área/densidade/seta + crosshairs). As PINTURAS e
estruturas NÃO são anotações — são máscaras no servidor —, então já não são
afetadas. O teste estacao-cena existente mostra que limpar as crosshairs é
intencional. Escopar a remoção às ferramentas de medida quebraria esse teste e
mudaria comportamento proposital; por isso NÃO mudei o comportamento.
Decisão (segura, reversível): adicionar tooltip "apagarTodasDica" ao botão
deixando claro que apaga só as medidas e que pinturas/estruturas ficam. Se o
pedido do N2-10 for mudança de comportamento (ex.: não limpar crosshairs),
confirmar com o Luciano — registrado também em PENDENCIAS.

## N2-08 — geometria falha sem CORS / painel some calado (22/12/2026)
Frontend: a chamada GET /search/{id}/tomografia/geometria usa fetchOuNulo, que
devolve null quando o fetch falha (rede/CORS). Antes o painel sumia calado.
Agora: tenta 3 vezes (espera 400/800 ms), e se ainda falhar mostra um aviso com
botão "Tentar de novo" (recarrega). Uma resposta do servidor que não é 2xx segue
como antes (não é tomografia → nada aparece).
Backend: o 500/502/503 é montado no registrar_eventos_de_seguranca, por FORA do
CORSMiddleware (mais interno), então saía sem CORS → o navegador via falha opaca.
Novo helper cabecalhos_cors_de_erro reflete a origem permitida nesses erros.
Testes: tomografia-leitura "N2-08" (front) e test_erros_500_explicados
"...leva_cabecalho_cors" (back).

## Exame sintético (teste de aceite nº 1) — 22/12/2026
Criado backend/tests/exame_sintetico.py (gerador) + test_exame_sintetico.py
(metrologia) + scripts/gerar_exame_sintetico.py (gera os .dcm para o Orthanc).
Objetos de volume conhecido: esfera (raio 8 mm, 1500 HU, ~2144,7 mm³) e cilindro
(raio 8 mm, altura 20 mm, 1000 HU, ~4021,2 mm³); voxel cúbico 0,5 mm; variante
SEM PixelSpacing para exercitar o "não calibrado". Erro da esfera 0,47% (meta
≤2%). Reaproveita FatiaPintada/GradeVolume/montar_volume do app, então mede pelo
MESMO caminho. É o habilitador dos itens que faltam (precisam do exame no Orthanc
+ navegador): N2-04 (Dice), N2-06 (numeração), N2-09 (tempo), N2-13 (reconstrução).
