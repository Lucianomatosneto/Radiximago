# Resultado — Sonar: 3 bugs S9383 (07/12/2026)

Feito pelo chat Auditoria contínua, a pedido do Luciano (07/12, 07h27: "pode fazer todas as atualizações e resolver os bugs citados"), com o Claude Code parado pelo limite de uso. **Atenção:** por isso esta correção não teve revisão independente — o mesmo agente fez e revisou. A garantia vem dos testes e do CI.

Regra do Sonar `typescript:S9383`: promessa chamada sem `await`, sem `.catch` e sem `void`.

| # | Arquivo | O que era | Decisão |
|---|---|---|---|
| 1 | `frontend/src/lib/estacao/dados.ts:80` | `utilsMetadata.addDicomWebInstance()` devolve promessa (tipo `Promise<never>` no `@cornerstonejs/metadata` 5.25) e não era esperada. Risco real: o corte podia ir ao motor antes de os metadados estarem registrados, e uma falha no registro sumia em silêncio. | **Defeito corrigido:** `carregarSerie` passa a esperar cada registro (`await` num laço) e deixa a falha chegar a quem chamou (a Estação já mostra "erro ao carregar"). Teste antes: `vitest/estacao-dados-registro.test.ts` (2 testes; falhavam antes, passam depois). |
| 2 | `frontend/src/components/estacao/MiniaturasGeradas.tsx:28` | Função assíncrona disparada sem `void`. | Não é defeito de comportamento: o `try/catch` por miniatura já trata toda falha. Marcada com `void` e comentário. |
| 3 | `frontend/src/components/estacao/EstacaoTrabalho.tsx:432` | Idem, na montagem da cena. | Não é defeito de comportamento: o `try/catch` cobre a função inteira e mostra o erro (`setErro`). Marcada com `void` e comentário. |

Conferido localmente: os 5 arquivos de teste da Estação (102 testes) passam; `tsc` sem erros. CI no PR.
Nenhum item foi marcado como "falso positivo" no Sonar.
