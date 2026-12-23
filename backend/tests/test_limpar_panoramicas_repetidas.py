"""
Script de limpeza das panoramicas repetidas (06/12/2026): sem --apagar nada
muda; com --apagar, mantem a mais recente e a que tem canal marcado, apaga as
outras (Orthanc + banco) e registra os parametros na auditoria.
"""
import runpy
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import ClassVar

import httpx

from app.modules.audit_logs import AuditLog
from app.modules.reconstrucao.modelo import ReconstrucaoTomografia

SCRIPT = str(Path(__file__).resolve().parents[1] / "scripts" / "limpar_panoramicas_repetidas.py")


class _Resposta:
    def __init__(self, dados=None):
        self._dados = dados

    def raise_for_status(self):
        return None

    def json(self):
        return self._dados


class _OrthancFalso:
    apagadas: ClassVar[list[str]] = []

    def __init__(self, *a, **k):
        pass

    def post(self, url, content=""):
        return _Resposta([{"Type": "Series", "ID": f"interno-{content}"}] if content.startswith("9.9.teste") else [])

    def delete(self, url):
        _OrthancFalso.apagadas.append(url.rsplit("/", 1)[-1])
        return _Resposta()


def _rec(db, ref_id, n, horas_atras, canal=None):
    r = ReconstrucaoTomografia(
        orthanc_reference_id=ref_id, parametros={"espessura_mm": 10, "n": n},
        serie_panoramica_uid=f"9.9.teste.{ref_id}.{n}.p", serie_cortes_uid=f"9.9.teste.{ref_id}.{n}.c",
        total_cortes=100, tamanho_pixel_mm=0.5, instancias_orthanc=[], canal=canal,
        criado_em=datetime.now(UTC) - timedelta(hours=horas_atras),
    )
    db.add(r)
    db.commit()
    return r.id


def _rodar(monkeypatch, *args):
    monkeypatch.setattr(httpx, "Client", _OrthancFalso)
    monkeypatch.setattr(sys, "argv", ["x", *args])
    runpy.run_path(SCRIPT, run_name="__main__")


def test_sem_apagar_nada_muda_e_com_apagar_mantem_recente_e_canal(db, criar_referencia, monkeypatch, capsys):
    ref = criar_referencia()
    recente = _rec(db, ref.id, 1, 1)
    velha = _rec(db, ref.id, 2, 5)
    com_canal = _rec(db, ref.id, 3, 9, canal={"tracados": [[[1, 2]]]})
    try:
        _OrthancFalso.apagadas = []
        _rodar(monkeypatch)
        assert "SO MOSTRAR" in capsys.readouterr().out
        assert _OrthancFalso.apagadas == []
        assert db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id).count() == 3

        _rodar(monkeypatch, "--apagar")
        db.expire_all()
        restantes = {r.id for r in db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id)}
        assert restantes == {recente, com_canal}
        assert sorted(_OrthancFalso.apagadas) == sorted([f"interno-9.9.teste.{ref.id}.2.p", f"interno-9.9.teste.{ref.id}.2.c"])
        log = db.query(AuditLog).filter(AuditLog.acao == "reconstrucao_panoramica_removida", AuditLog.entidade_id == ref.id).one()
        assert f"#{velha}" in log.detalhes and "'n': 2" in log.detalhes
    finally:
        db.rollback()
        db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id).delete()
        # a auditoria nao pode ser apagada (ASVS 16.4.2) - o registro fica
        db.commit()


def test_a_escolhida_pelo_curador_nao_e_apagada(db, criar_referencia, monkeypatch, capsys):
    """RDX-033: antiga, sem canal e sem uso, mas e a que abre primeiro."""
    ref = criar_referencia()
    recente, escolhida = _rec(db, ref.id, 1, 1), _rec(db, ref.id, 2, 5)
    _rec(db, ref.id, 3, 9)
    try:
        db.query(ReconstrucaoTomografia).filter_by(id=escolhida).update({"padrao": True})
        db.commit()
        _rodar(monkeypatch, "--apagar")
        db.expire_all()
        assert {r.id for r in db.query(ReconstrucaoTomografia).filter_by(orthanc_reference_id=ref.id)} == {recente, escolhida}
        assert "escolhida pelo curador" in capsys.readouterr().out
    finally:
        db.query(ReconstrucaoTomografia).filter_by(orthanc_reference_id=ref.id).delete()
        db.commit()
