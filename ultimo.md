# Auditoria automática — 2026-12-15

Commit analisado: `8bef20b`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 1516 | 1516 | 0 | 0 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 2239 | 2238 | 1 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 0 vulnerabilidade(s) em 0 pacote(s)
- npm audit: {'info': 0, 'low': 0, 'moderate': 6, 'high': 0, 'critical': 0, 'total': 6}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 5 ocorrência(s)
- Mypy: Found 28 errors in 6 files (checked 124 source files)
- ESLint: 0 erro(s), 10 aviso(s)

## Desempenho

- k6: p95 = 7.7 ms; falhas = 0.00%
- Lighthouse (login): Performance 62, Accessibility 100, Best Practices 100, SEO 100

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
