"""Das 21h a meia-noite de Brasilia, o servidor (UTC) ja esta no dia seguinte (RDX-090)."""

import re
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.core import dia_no_brasil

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
    """`datetime.now()` sem fuso e `date.today()` dao o dia do servidor."""
    app = Path(dia_no_brasil.__file__).resolve().parents[1]
    achados = [f"{p.relative_to(app)}: {linha.strip()}" for p in app.rglob("*.py") for linha in p.read_text(encoding="utf-8-sig").splitlines()
               if re.search(r"datetime\.now\(\)|date\.today\(\)|datetime\.today\(\)|now\(timezone\.utc\)\)?\.(date|strftime)\(", linha.split("#")[0])]
    assert achados == []
