# Critérios de contagem dos indicadores (Relatórios e Painel administrativo)

Atualizado em 29/11/2026 (relatório de auditoria, ponto 25). Fonte única: `backend/app/modules/admin_router.py` (`GET /admin/stats`).

| Indicador | O que conta | Fica de fora |
|---|---|---|
| Total de imagens | Imagens **ativas do acervo** (destino "fila"); tomografia conta 1 vez por exame | Imagens desativadas e envios **"só para mim" / "em análise"** dos estudantes (ambos informados à parte: `desativadas` e `fora_do_acervo`) |
| Imagens por situação | Cada imagem ativa na situação da sua ficha; sem ficha = "na fila" | — |
| Aguardando curadoria | Sem ficha + pendente + em análise, só no acervo | Envios pessoais e em análise |
| Usuários ativos / bloqueados / alunos ativos | Contas reais | Contas **excluídas** e de **demonstração** (`@radiximago.example.com`) |
| Fichas por status | Todas as fichas de imagens ativas, por situação | Fichas de imagens desativadas |
| Acervo curado por tipo de radiografia | Fichas **aprovadas** de imagens ativas | Fichas só abertas, em análise, descartadas, em 2ª opinião |
| Acervo curado por achado | Fichas **aprovadas**; uma ficha com vários achados conta em cada um; % sobre o total de aprovadas | idem |
| Acervo curado por qualidade técnica | Fichas **aprovadas** | idem |
| Curadorias concluídas por curador | Fichas **aprovadas** de imagens ativas, por curador | Fichas não aprovadas; usuários de demonstração (`@radiximago.example.com`) |
| Cada curador por situação (só administrador) | Todas as fichas de cada curador, por situação | — |

## Por que mudou (29/11/2026)
Desde 23/11/2026, **abrir uma imagem na Curadoria já cria a ficha**. Os gráficos "por curador", "por tipo", "por achado" e "por qualidade" contavam toda ficha, então imagens apenas abertas ou descartadas apareciam como curadorias realizadas. Exemplo do relatório: havia 1 curadoria real, mas o painel mostrava 6 e 27. Nenhum dado foi apagado ou alterado; mudou só a regra de contagem.

## Segunda rodada (29/11/2026, noite)
- O total de imagens e o "aguardando curadoria" contavam também as fotos e DICOM que os estudantes guardam **só para si** ou mandam **para análise** — imagens que não são do acervo e não estão na fila da curadoria.
- Os números de usuários contavam as contas de demonstração e as excluídas.
- Ambos corrigidos na consulta (origem do dado). Nada foi apagado.
