"""
Fase F6 do DeCS (07/12/2026): MEDE a busca multilingue nas imagens reais.
SOMENTE LEITURA (a transacao e aberta como READ ONLY): nada e gravado e nao
precisa de backup. Ver app/modules/terminologia/avaliacao.py (metodo).

Uso (PowerShell, na pasta do Radix, com o Docker ligado):
    docker compose exec radix-api python scripts/medir_busca_multilingue.py

Opcional: --json /app/docs/vtri/medicao_F6.json grava o resultado completo
(so codigos, contagens e medidas; sem textos do DeCS).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def _pct(x: float) -> str:
    return f"{x * 100:5.1f}%"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Medicao da busca multilingue (somente leitura)")
    parser.add_argument("--json", help="arquivo para gravar o resultado completo")
    args = parser.parse_args(argv)

    import app.main  # noqa: F401 - registra todos os modelos
    from app.core.database import SessionLocal
    from app.modules.terminologia.avaliacao import IDIOMAS, medir

    db = SessionLocal()
    try:
        db.connection().exec_driver_sql("SET TRANSACTION READ ONLY")
        r = medir(db)
    finally:
        db.rollback()
        db.close()
    if "erro" in r:
        print(r["erro"])
        return 1

    print(f"Medicao F6 - {r['edicao']} (somente leitura)")
    print(f"Ligacoes nao rejeitadas: {r['ligacoes_nao_rejeitadas']} | medidas (com imagem): {r['ligacoes_medidas']}"
          f" | sem imagem: {r['ligacoes_sem_imagem_relevante']}")
    print()
    print("Idioma   | consultas | precisao | revocacao |   F1   || sem DeCS: revocacao")
    for i in IDIOMAS:
        c, s = r["com_ponte_decs"][i], r["sem_ponte_decs"][i]
        print(f"{i:8} | {c['consultas']:9} | {_pct(c['precisao_micro'])}   | {_pct(c['revocacao_micro'])}    |"
              f" {_pct(c['f1_micro'])} ||           {_pct(s['revocacao_micro'])}")
    a = r["autocompletar_ms"]
    print()
    print(f"Autocompletar: p50 {a['p50']} ms, p95 {a['p95']} ms (meta < {a['meta_p95']:.0f} ms):"
          f" {'DENTRO' if a['dentro_da_meta'] else 'FORA'} da meta")
    if args.json:
        Path(args.json).write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Resultado completo: {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
