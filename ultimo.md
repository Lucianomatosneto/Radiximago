# Auditoria automática — 2026-12-07

Commit analisado: `bd46f75`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 1419 | 1419 | 0 | 0 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 1792 | 1792 | 0 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 0 vulnerabilidade(s) em 0 pacote(s)
- npm audit: {'info': 0, 'low': 0, 'moderate': 6, 'high': 0, 'critical': 0, 'total': 6}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 3 ocorrência(s)
- Mypy: Found 9 errors in 3 files (checked 122 source files)
- ESLint: 0 erro(s), 11 aviso(s)

## Desempenho

- k6: p95 = 5.9 ms; falhas = 0.00%
- Lighthouse (login): Performance 96, Accessibility 100, Best Practices 100, SEO 100

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
