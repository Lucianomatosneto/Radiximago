"""
LIMPEZA DAS PANORAMICAS REPETIDAS DA TOMOGRAFIA (06/12/2026)

Por que existe: o diagnostico da tomografia (scripts/diagnostico_tomografia.py)
mostrou um exame com a panoramica + cortes transversais gerados 6 vezes
(series 9001 a 9012, cerca de 3.000 imagens a mais no Orthanc). Cada vez que
alguem clica em "Gerar" na panoramica, o Radix grava um conjunto novo.

O que faz, para cada exame de tomografia:
- MANTEM a reconstrucao mais recente (e qualquer uma que o curador escolheu
  para abrir primeiro, que tenha o canal mandibular marcado ou que esteja em Momentos, Minha pasta ou Aula);
- apaga as outras: as 2 series no Orthanc (panoramica + cortes) e o registro
  da reconstrucao no banco. A tomografia original NAO e tocada.
- grava na auditoria os parametros de cada reconstrucao apagada (curva,
  espessura, intervalo, largura), para poder gera-la de novo se precisar.

SEGURANCA: sem --apagar, so MOSTRA o que seria apagado (nada muda).

Como rodar (PowerShell, na pasta do Radix):
  1) ver a lista:
     Get-Content backend\\scripts\\limpar_panoramicas_repetidas.py | docker compose exec -T radix-api python -
  2) apagar de verdade (so depois de conferir a lista):
     Get-Content backend\\scripts\\limpar_panoramicas_repetidas.py | docker compose exec -T radix-api python - --apagar
"""
from __future__ import annotations

import logging
import sys

import httpx

import app.main  # noqa: F401 - carrega TODAS as tabelas do banco
from app.core.config import settings
from app.core.database import SessionLocal
from app.modules.audit_logs import AuditLog
from app.modules.aulas import RoteiroAula
from app.modules.momentos import MelhorMomento
from app.modules.pasta import PastaItem
from app.modules.reconstrucao.modelo import ReconstrucaoTomografia

logging.getLogger("httpx").setLevel(logging.WARNING)  # sem as linhas "HTTP Request" na tela

APAGAR = "--apagar" in sys.argv[1:]
cliente = httpx.Client(auth=(settings.ORTHANC_USERNAME, settings.ORTHANC_PASSWORD), timeout=60.0)
BASE = settings.ORTHANC_URL


def ids_internos(uid: str) -> list[str]:
    """UID DICOM da serie -> ID(s) interno(s) do Orthanc (vazio = nao existe mais)"""
    r = cliente.post(f"{BASE}/tools/lookup", content=uid)
    r.raise_for_status()
    return [x["ID"] for x in r.json() if x.get("Type") == "Series"]


def em_uso(db, uids: set[str]) -> str | None:
    """devolve onde a serie e usada (Momentos, Minha pasta, Aula) ou None"""
    for modelo, nome in ((MelhorMomento, "Momentos"), (PastaItem, "Minha pasta"), (RoteiroAula, "Aula")):
        if db.query(modelo).filter(modelo.serie_uid.in_(uids)).first():
            return nome
    return None


def main() -> None:
    db = SessionLocal()
    try:
        todas = db.query(ReconstrucaoTomografia).order_by(
            ReconstrucaoTomografia.orthanc_reference_id, ReconstrucaoTomografia.criado_em.desc(), ReconstrucaoTomografia.id.desc()
        ).all()
        por_exame: dict[int, list[ReconstrucaoTomografia]] = {}
        for r in todas:
            por_exame.setdefault(r.orthanc_reference_id, []).append(r)

        print("MODO: " + ("APAGAR DE VERDADE" if APAGAR else "SO MOSTRAR (nada sera alterado)"))
        total_series = total_imagens = 0
        for ref_id, recs in por_exame.items():
            print(f"\n=== Exame (registro {ref_id}): {len(recs)} reconstrucao(oes)")
            for i, r in enumerate(recs):
                uids = {r.serie_panoramica_uid, r.serie_cortes_uid}
                internos = [x for u in uids for x in ids_internos(u)]
                chaves = uids | set(internos)
                quando = r.criado_em.strftime("%d/%m/%Y %H:%M") if r.criado_em else "?"
                rotulo = f"  #{r.id} de {quando} - {r.total_cortes} cortes"
                motivo = None
                if i == 0:
                    motivo = "a mais recente"
                elif r.padrao:
                    motivo = "escolhida pelo curador para abrir primeiro"
                elif r.canal:
                    motivo = "tem o canal mandibular marcado"
                else:
                    motivo = em_uso(db, chaves)
                    if motivo:
                        motivo = f"usada em {motivo}"
                if motivo:
                    print(f"{rotulo}: MANTER ({motivo})")
                    continue
                print(f"{rotulo}: APAGAR ({len(internos)} serie(s) no Orthanc)")
                total_series += len(internos)
                total_imagens += r.total_cortes + 1
                if not APAGAR:
                    continue
                for sid in internos:
                    resp = cliente.delete(f"{BASE}/series/{sid}")
                    resp.raise_for_status()
                db.add(AuditLog(
                    usuario_id=None, acao="reconstrucao_panoramica_removida", entidade="orthanc_reference",
                    entidade_id=ref_id, resultado="sucesso",
                    detalhes=(f"Limpeza de panoramicas repetidas (script, 06/12/2026): reconstrucao #{r.id} de {quando} "
                              f"removida ({r.total_cortes} cortes; series {r.serie_panoramica_uid} e {r.serie_cortes_uid}). "
                              f"Parametros para gerar de novo: {r.parametros}"),
                ))
                db.delete(r)
                db.commit()
                print("    -> apagada")

        print(f"\nResumo: {total_series} serie(s) e cerca de {total_imagens} imagens " +
              ("apagadas." if APAGAR else "seriam apagadas. Para apagar, rode de novo com --apagar."))
    finally:
        db.close()


main()
