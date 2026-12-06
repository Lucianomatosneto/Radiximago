"""
Fase F3 do DeCS (06/12/2026): carga do VTRI JA CONFERIDA com o DeCS 2026 e
ligacao dos termos do Radix aos descritores. Ver app/modules/vocabulario_ligacao.py
e docs/TERMINOLOGIAS.md.

Precisa da edicao DeCS ATIVA (scripts/importar_terminologia.py --ativar).
Le o mesmo arquivo da carga provisoria (docs/vtri/vtri_carga_provisoria_0.1.0.json,
fora do Git).

Uso (PowerShell, na pasta do Radix, com o Docker ligado):

  1) SIMULAR (padrao; nada e gravado):
       docker compose exec radix-api python scripts/ligar_vocabulario_decs.py
  2) GRAVAR (depois do print da simulacao e do BACKUP):
       docker compose exec radix-api python scripts/ligar_vocabulario_decs.py --aplicar --backup-feito
  Relatorio completo para a revisao (tem textos do DeCS): salve em
  backend/docs/vtri/, pasta que o Git IGNORA para *.json (licenca):
       --relatorio /app/docs/vtri/ligacao_F3_relatorio.json

Desfazer: os termos criados pela carga podem ser desativados com
scripts/carregar_vtri_provisorio.py --desativar (nada e apagado); as
ligacoes e rotulos ficam "a_conferir" e sao apagados junto se o termo for
excluido. Ou restaurar o backup.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Carga do VTRI conferida com o DeCS + ligacoes (padrao: simulacao)")
    parser.add_argument("--aplicar", action="store_true", help="grava (exige --backup-feito)")
    parser.add_argument("--backup-feito", action="store_true")
    parser.add_argument("--arquivo", help="JSON do VTRI (padrao: docs/vtri/vtri_carga_provisoria_0.1.0.json)")
    parser.add_argument("--relatorio", help="salva o relatorio completo (com textos do DeCS) neste arquivo")
    parser.add_argument("--sigla", default="DeCS", help=argparse.SUPPRESS)  # so para os testes
    args = parser.parse_args(argv)
    if args.aplicar and not args.backup_feito:
        print("RECUSADO: faca o backup do banco (pg_dump) antes e rode de novo com --backup-feito.")
        return 2

    import app.main  # noqa: F401 - carrega TODAS as tabelas (a auditoria aponta para users)
    from app.core.database import SessionLocal
    from app.modules.vocabulario_ligacao import ligar, relatorio
    from scripts.carregar_vtri_provisorio import ler_arquivo

    itens = ler_arquivo(args.arquivo)
    print(f"{'GRAVANDO numa unica transacao' if args.aplicar else 'SIMULACAO (nada sera gravado)'}: "
          f"{len(itens)} itens do VTRI")
    with SessionLocal() as db:
        try:
            plano, resultado = ligar(db, itens, aplicar=args.aplicar, sigla=args.sigla)
        except RuntimeError as erro:
            print(f"ERRO: {erro}")
            return 1
    completo = relatorio(plano, resultado)
    resumo = {k: v for k, v in completo.items() if k != "para_revisao"}
    resumo["para_revisao"] = {k: len(v) for k, v in completo["para_revisao"].items()}
    print(json.dumps(resumo, ensure_ascii=False, indent=1))
    if args.relatorio:
        Path(args.relatorio).write_text(json.dumps(completo, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Relatorio completo salvo em {args.relatorio}")
    print("Gravado. As ligacoes e os rotulos estao 'a conferir'." if args.aplicar
          else "Nada foi gravado. Para gravar: --aplicar --backup-feito")
    return 0


if __name__ == "__main__":
    sys.exit(main())
