"""Das 21h a meia-noite de Brasilia, o servidor (UTC) ja esta no dia seguinte (RDX-090)."""

import re
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.core import dia_no_brasil
from tests.test_envios_imagens import orthanc_falso  # noqa: F401 (fixture)

# 29/12, 22h30 em Brasilia = 30/12, 01h30 em UTC
VINTE_E_DUAS_E_TRINTA = datetime(2026, 12, 30, 1, 30, tzinfo=timezone.utc)


@pytest.fixture()
def as_22h30(monkeypatch):
    class Relogio(datetime):
        @classmethod
        def now(cls, tz=None):
            return VINTE_E_DUAS_E_TRINTA.astimezone(tz) if tz else VINTE_E_DUAS_E_TRINTA.replace(tzinfo=None)

    monkeypatch.setattr(dia_no_brasil, "datetime", Relogio)


def test_o_dia_e_o_do_brasil(as_22h30):
    agora = dia_no_brasil.agora_no_brasil()
    assert (agora.date(), agora.hour) == (date(2026, 12, 29), 22)


def test_sem_a_lista_de_fusos_vale_tres_horas_a_menos(monkeypatch):
    def faltou(_nome):
        raise dia_no_brasil.ZoneInfoNotFoundError("sem tzdata")

    monkeypatch.setattr(dia_no_brasil, "ZoneInfo", faltou)
    assert VINTE_E_DUAS_E_TRINTA.astimezone(dia_no_brasil._fuso()).hour == 22


def test_idade_e_nascimento_usam_o_dia_do_brasil(as_22h30):
    from app.modules.dados_paciente import faixa_etaria
    # faz 30 anos em 30/12: as 22h30 do dia 29 ainda tem 29
    assert faixa_etaria(date(1996, 12, 30)) == (25, 29)


@pytest.mark.parametrize("nascimento, codigo, faixa", [
    ("2026-12-29", 200, [0, 4]), ("2026-12-30", 422, None), ("1996-12-30", 200, [25, 29]), ("1996-12-29", 200, [30, 34]),
])
def test_envio_do_estudante_confere_o_nascimento_no_dia_do_brasil(as_22h30, client, criar_usuario, orthanc_falso, monkeypatch, nascimento, codigo, faixa):
    from app.modules import dados_paciente as dp
    from tests.test_dados_paciente_envio import _cab, _cenario, _informar

    monkeypatch.setattr(dp, "agora", lambda: VINTE_E_DUAS_E_TRINTA)
    aluno, *_outros, ref_id = _cenario(client, criar_usuario)
    r = _informar(client, _cab(client, aluno), ref_id, nascimento=nascimento)
    assert r.status_code == codigo, r.text
    if faixa:
        assert r.json()["faixa_etaria"] == faixa


def test_anotacao_da_segunda_opiniao_leva_o_dia_do_brasil(as_22h30, client, criar_usuario, criar_ficha, db):
    from app.modules.curations import Curation
    from tests.conftest import cabecalho_auth
    from tests.test_segunda_opiniao_itens import _preparar, _responder

    _sol, _rev, t_sol, t_rev, ficha, review_id = _preparar(client, criar_usuario, criar_ficha)
    assert _responder(client, t_rev, review_id).status_code == 200
    h = cabecalho_auth(t_sol)
    notas = {a["item"]: a["id"] for a in client.get(f"/curation/reviews/{review_id}/detalhe", headers=h).json()["anotacoes"]}
    assert client.post(f"/curation/reviews/{review_id}/anotacoes/{notas['achado_principal']}/incorporar", headers=h).status_code == 200
    db.expire_all()
    assert "[Segunda opinião, 29/12/2026 - " in db.get(Curation, ficha.id).observacoes_internas


def test_o_mes_das_estatisticas_vira_a_meia_noite_de_brasilia(client, criar_usuario, criar_ficha, db, monkeypatch):
    from app.modules.curations import CurationHistory
    from app.modules.users import UserRole
    from tests.conftest import cabecalho_auth, obter_token

    class Relogio(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2027, 1, 1, 1, 30, tzinfo=timezone.utc).astimezone(tz)  # 22h30 de 31/12 em Brasilia

    curador = criar_usuario(perfil=UserRole.curador)
    cab = cabecalho_auth(obter_token(client, curador.email))
    for quando in (datetime(2026, 12, 15, tzinfo=timezone.utc), datetime(2026, 12, 1, 1, 0, tzinfo=timezone.utc)):  # a 2a: 22h de 30/11
        db.add(CurationHistory(curation_id=criar_ficha().id, usuario_id=curador.id, acao="aprovacao", status_novo="aprovada", criado_em=quando))
    db.commit()
    monkeypatch.setattr(dia_no_brasil, "datetime", Relogio)
    assert client.get("/curation/minhas-estatisticas", headers=cab).json()["aprovadas_no_mes"] == 1


def test_foto_enviada_e_serie_gerada_levam_o_dia_do_brasil(as_22h30):
    import io

    import numpy as np
    import pydicom
    from PIL import Image
    from pydicom.dataset import Dataset
    from pydicom.uid import generate_uid

    from app.modules import foto_para_dicom
    from app.modules.reconstrucao import dicom_derivado

    png = io.BytesIO()
    Image.new("L", (64, 64), 90).save(png, "PNG")
    assert pydicom.dcmread(io.BytesIO(foto_para_dicom.converter(png.getvalue()))).ContentDate == "20261229"

    origem = Dataset()
    origem.StudyInstanceUID, origem.SeriesInstanceUID = generate_uid(), generate_uid()
    serie = pydicom.dcmread(io.BytesIO(dicom_derivado.gerar_instancia(
        origem, np.ones((8, 8), "float32"), 0.3, generate_uid(), 900, "Teste", 1, "Teste")))
    assert (serie.SeriesDate, serie.ContentDate, serie.SeriesTime) == ("20261229", "20261229", "223000")


@pytest.mark.parametrize("modulo", ["prancha", "prancha_cortes"])
def test_a_folha_impressa_leva_o_dia_do_brasil(as_22h30, monkeypatch, modulo):
    import importlib

    from PIL import Image, ImageDraw

    escritos = []
    original = ImageDraw.ImageDraw.text
    monkeypatch.setattr(ImageDraw.ImageDraw, "text", lambda self, xy, texto, *a, **k: (escritos.append(str(texto)), original(self, xy, texto, *a, **k))[1])
    m = importlib.import_module(f"app.modules.{modulo}")
    if modulo == "prancha":
        m.montar_paginas([])
    else:
        m.montar_grade([SimpleNamespace(imagem=Image.new("L", (8, 8)), legenda="1", pixel_mm=None, calibrado=None)], "Teste", 1, 1)
    folha = " ".join(escritos)
    assert "29/12/2026" in folha and "30/12/2026" not in folha


def test_nenhum_modulo_usa_o_dia_do_relogio_do_servidor():
    """`datetime.now()` sem fuso, `date.today()` e o dia tirado de um instante em UTC. Le o codigo, e nao os comentarios."""
    import ast

    achados = []
    app = Path(dia_no_brasil.__file__).resolve().parents[1]
    for arquivo in app.rglob("*.py"):
        for no in ast.walk(ast.parse(arquivo.read_text(encoding="utf-8-sig"))):
            if not isinstance(no, ast.Call):
                continue
            chamada = ast.unparse(no)
            if re.fullmatch(r"(datetime\.)?(datetime\.now\(\)|datetime\.utcnow\(\)|date\.today\(\)|datetime\.today\(\))", chamada) or re.search(
                r"(\bagora\(\)|now\((tz=)?(timezone\.utc|UTC)\))\.(date|strftime)\(", chamada):
                achados.append(f"{arquivo.relative_to(app)}:{no.lineno}: {chamada[:80]}")
    assert achados == []
