# Auditoria automática — 2026-12-21

Commit analisado: `9f33e23`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 1605 | 1605 | 0 | 0 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 2313 | 2313 | 0 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 0 vulnerabilidade(s) em 0 pacote(s)
- npm audit: {'info': 0, 'low': 0, 'moderate': 1, 'high': 0, 'critical': 0, 'total': 1}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 5 ocorrência(s)
- Mypy: Found 30 errors in 8 files (checked 128 source files)
- ESLint: 0 erro(s), 10 aviso(s)

## Desempenho

- k6: p95 = 7.0 ms; falhas = 0.00%
- Lighthouse (login): Performance 97, Accessibility 100, Best Practices 96, SEO 100

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
