# Auditoria automática — 2026-12-28

Commit analisado: `a9fe509`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 2054 | 2051 | 0 | 3 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 3112 | 3112 | 0 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 1 vulnerabilidade(s) em 1 pacote(s): pillow 13.0.0 (1)
- npm audit: {'info': 0, 'low': 0, 'moderate': 1, 'high': 0, 'critical': 0, 'total': 1}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 8 ocorrência(s)
- Mypy: Found 37 errors in 12 files (checked 136 source files)
- ESLint: 1 erro(s), 22 aviso(s)

## Desempenho

- k6: p95 = 6.1 ms; falhas = 0.00%
- Lighthouse (login): Performance 95, Accessibility 100, Best Practices 96, SEO 90

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
