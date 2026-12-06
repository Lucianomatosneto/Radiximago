"""
Importa uma edicao do DeCS (BIREME/OPAS/OMS) para o esquema "terminologia".
Fase F1 do plano de 06/12/2026 (claude/vtri/PLANO_integracao_DeCS2026_Radix).

IMPORTANTE - licenca BIR-DIR-317/26: os XML do DeCS NAO podem ir para o
GitHub (repositorio publico). Eles ficam fora da pasta do projeto, em
C:\\Radix_Imago\\Terminologias, que o docker-compose monta SOMENTE LEITURA
em /terminologias dentro do radix-api (variavel RADIX_TERMINOLOGIAS do .env).

Uso (PowerShell, na pasta do Radix, com o Docker ligado):

  1) SIMULAR (padrao; nao grava nada, nem usa o banco):
       docker compose exec radix-api python scripts/importar_terminologia.py
       (opcional: --relatorio /app/... para salvar o relatorio em JSON)

  2) GRAVAR (fase F2 - so depois do print da simulacao e do BACKUP):
       docker compose exec radix-api python scripts/importar_terminologia.py --aplicar --backup-feito

  3) ATIVAR a edicao gravada (depois de conferir as contagens):
       docker compose exec radix-api python scripts/importar_terminologia.py --ativar

Desfazer: a edicao gravada so e usada depois de ativada. Para voltar atras,
ver "Rollback" em docs/TERMINOLOGIAS.md.
"""

from __future__ import annotations

import argparse
import getpass
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.modules.terminologia.importacao import (ErroImportacao, MetadadosEdicao, aplicar,  # noqa: E402
                                                 ativar, localizar_arquivos, simular)
from app.modules.vocabulario import normalizar  # noqa: E402

PASTA_PADRAO = "/terminologias/DeCS_2026/extraido"


def _data(texto: str | None) -> date | None:
    return date.fromisoformat(texto) if texto else None


def _argumentos(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Importa o DeCS para o esquema terminologia (padrao: simulacao).")
    p.add_argument("--pasta", default=PASTA_PADRAO, help=f"pasta com os XML (padrao: {PASTA_PADRAO})")
    modo = p.add_mutually_exclusive_group()
    modo.add_argument("--aplicar", action="store_true", help="grava a edicao (exige --backup-feito)")
    modo.add_argument("--ativar", action="store_true", help="torna ativa a edicao ja gravada")
    p.add_argument("--backup-feito", action="store_true", help="confirma que o pg_dump foi feito antes de gravar")
    p.add_argument("--sigla", default="DeCS", help=argparse.SUPPRESS)  # so para os testes automaticos
    p.add_argument("--versao", default="2026")
    p.add_argument("--licenca", default="BIR-DIR-317/26")
    p.add_argument("--data-licenca", default="2026-11-30", help="AAAA-MM-DD")
    p.add_argument("--vencimento-licenca", default=None, help="AAAA-MM-DD (3 anos apos a assinatura)")
    p.add_argument("--responsavel", default=None, help="quem esta rodando (vai para a auditoria)")
    p.add_argument("--relatorio", default=None, help="salva o relatorio da simulacao neste arquivo JSON")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _argumentos(argv)
    responsavel = args.responsavel or getpass.getuser()
    metadados = MetadadosEdicao(sigla=args.sigla, versao=args.versao, referencia_licenca=args.licenca,
                                data_licenca=_data(args.data_licenca),
                                vencimento_licenca=_data(args.vencimento_licenca))
    try:
        if args.ativar:
            from app.core.database import SessionLocal

            with SessionLocal() as db:
                resultado = ativar(db, metadados.sigla, metadados.versao, responsavel)
            print(f"Edicao ativada: {json.dumps(resultado, ensure_ascii=False)}")
            return 0

        arquivos = localizar_arquivos(args.pasta)
        print("Arquivos encontrados:")
        for idioma, caminho in arquivos.items():
            print(f"  {idioma:6} {caminho.name}  ({caminho.stat().st_size / 1e6:.0f} MB)")

        if not args.aplicar:
            print("\nSIMULACAO: lendo os arquivos (alguns minutos). Nada sera gravado.")
            relatorio = simular(arquivos, normalizar)
            texto = json.dumps(relatorio, ensure_ascii=False, indent=1)
            print(texto)
            if args.relatorio:
                Path(args.relatorio).write_text(texto, encoding="utf-8")
                print(f"\nRelatorio salvo em {args.relatorio}")
            print("\nNada foi gravado. Para gravar (fase F2): --aplicar --backup-feito")
            return 0

        if not args.backup_feito:
            print("RECUSADO: faca o backup do banco (pg_dump) antes e rode de novo com --backup-feito.")
            return 2
        from app.core.database import SessionLocal

        print("\nGRAVANDO numa unica transacao (se der erro, nada fica gravado)...")
        with SessionLocal() as db:
            resultado = aplicar(db, arquivos, metadados, normalizar, responsavel, ao_progredir=print)
        print(json.dumps(resultado, ensure_ascii=False, indent=1))
        print("\nGravado como 'importando'. Confira as contagens e depois rode com --ativar.")
        return 0
    except ErroImportacao as erro:
        print(f"ERRO: {erro}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
