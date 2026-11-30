# Auditoria automática — 2026-11-30

Commit analisado: `addc759`

## Testes

| Suíte | Executados | Aprovados | Reprovados | Ignorados |
|---|---|---|---|---|
| Backend (suíte do projeto) | 1119 | 1119 | 0 | 0 |
| Auditoria da API | 13 | 13 | 0 | 0 |
| Frontend (Vitest) | 1588 | 1588 | 0 | 0 |

## Segurança

- Gitleaks (segredos no histórico): 0 achado(s)
- pip-audit: 0 vulnerabilidade(s) em 0 pacote(s)
- npm audit: {'info': 0, 'low': 0, 'moderate': 0, 'high': 0, 'critical': 0, 'total': 0}
- Semgrep: 0 achado(s)

## Qualidade

- Ruff: 6 ocorrência(s)
- Mypy: Found 99 errors in 40 files (checked 105 source files)
- ESLint: 0 erro(s), 7 aviso(s)

## Desempenho

- k6: p95 = 6.4 ms; falhas = 0.00%
- Lighthouse (login): Performance 62, Accessibility 100, Best Practices 100, SEO 100

> Resultados automáticos. Problemas só são considerados resolvidos após reteste na Auditoria.
