# PROGRESSO — WORKSTATION-2

Ramo: `workstation-2`. Base (para REVERTER): **df1f23aa** (= origin/redesign-ui no início).
Marca local: `antes-workstation-2` (não subiu ao remoto por restrição de tags; use o commit acima).
Regras: um commit por item (código do item, ex. N1-01), teste primeiro, chave `workstation_v2`
desligada (só Etapa 2), banco só aditivo, **nada em produção**, exame sintético.

## Etapa 1 — correções obrigatórias
### Graves
- [x] N1-01 pintura some ao reabrir — ficha com pintura pessoal não é mais apagada pelo soltar (teste-primeiro; 302 testes de curadoria ok)
- [~] N1-02 imagem esticada ~4× após Panorâmica→2×2 — em PENDENCIAS (validação visual no navegador)
- [~] N1-03 rótulo "Coronal" sobre axial no carregamento lento — em PENDENCIAS (conserto limpo conflita com harness)
- [ ] N1-04 marca "não calibrado" em todo mm/mm²/mm³ e no STL, em todas as telas
### Funcionamento (N2-01..13) e Acabamento — ver WORKSTATION-2.md
- [x] N2-05 propagar sem estrutura ativa agora avisa (botão clicável + aviso faltaEstrutura; teste no pintor-segmentacao)
- [~] N2-01 molduras pretas / N2-02 desfazer seta / N2-03 ferramentas da barra — em PENDENCIAS (render Cornerstone, validação visual)

## Etapa 2 — nova organização de tela (atrás da chave workstation_v2)
## Etapa 3 — recursos (R-01..R-17)

## Log
- 2026-12-22: isolamento criado (ramo + marca). Início do N1-01.
- 2026-12-22: N1-01 FEITO (guarda no /soltar). Próximo: N1-02.
- 2026-12-22: N2-05 FEITO (aviso ao propagar sem estrutura; i18n 4 línguas + teste). Próximo: N1-04.
- 2026-12-22: N2-10 esclarecido (tooltip; sem mudar comportamento — pinturas já ficam seguras). Próximo: N2-06.
- 2026-12-22 (sessão 2): N2-11 Esc fecha a apresentação da aula (teste aula-exercicio). Parte do X coberto -> PENDENCIAS (z da ficha, navegador).
- 2026-12-22 (sessão 2): N2-08 feito (front: 3 tentativas + erro com botão; back: CORS nos erros 500/502/503). Próximo: N2-13.
- 2026-12-22 (sessão 2): EXAME SINTÉTICO criado (teste de aceite nº 1). Gerador reutilizável (esfera e cilindro de volume conhecido, variante "escala errada"), exportação DICOM para o Orthanc, e testes de metrologia (esfera ≤2%, DICOM round-trip). Habilita a validação de N2-04/06/09/13 e render no navegador.
- 2026-12-22 (sessão 2): N2-06 diagnosticado com o exame sintético. Convenção do backend (z crescente) PROVADA por teste (test_numeracao_cortes). Marcas assimétricas no exame + procedimento de navegador + ponto exato do conserto (cena.ts ~1621). Falta só a confirmação visual.
