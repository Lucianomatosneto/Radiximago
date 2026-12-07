# Auditoria automática — 2026-12-07

Commit analisado: `347069d`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 1450 | 1450 | 0 | 0 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 2054 | 2054 | 0 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 0 vulnerabilidade(s) em 0 pacote(s)
- npm audit: {'info': 0, 'low': 0, 'moderate': 6, 'high': 0, 'critical': 0, 'total': 6}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 4 ocorrência(s)
- Mypy: Found 26 errors in 5 files (checked 124 source files)
- ESLint: 0 erro(s), 11 aviso(s)

## Desempenho

- k6: p95 = 5.1 ms; falhas = 0.00%
- Lighthouse (login): Performance 63, Accessibility 100, Best Practices 100, SEO 100

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
