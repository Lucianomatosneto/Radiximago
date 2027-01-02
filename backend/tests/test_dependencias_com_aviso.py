"""Bibliotecas que ja tiveram aviso de seguranca: a versao nao pode voltar para tras.

RDX-371 (02/01/2027): a Pillow abre as imagens que as pessoas enviam. A 13.1.0 corrige a CVE-2026-137940 e outras
falhas da 13.0.0, algumas graves (https://pillow.readthedocs.io/en/stable/releasenotes/13.1.0.html). O pip-audit so
aponta o que ja esta na lista publica de avisos; no dia da 13.1.0, a lista trazia so a CVE-2026-137940.
"""

from importlib.metadata import version
from pathlib import Path

import pytest
from packaging.version import Version

REQUIREMENTS = Path(__file__).resolve().parents[1] / "requirements.txt"
MINIMAS = {"pillow": "13.1.0"}


def _pedidas() -> dict[str, str]:
    linhas = (linha.split("#")[0].strip() for linha in REQUIREMENTS.read_text(encoding="utf-8").splitlines())
    return {nome.split("[")[0].lower(): numero for nome, _, numero in (linha.partition("==") for linha in linhas if linha)}


@pytest.mark.parametrize("nome,minima", MINIMAS.items())
def test_versao_com_aviso_de_seguranca_nao_volta(nome, minima):
    assert Version(_pedidas()[nome]) >= Version(minima), f"{nome} pedida no requirements.txt tem falha conhecida"
    assert Version(version(nome)) >= Version(minima), f"{nome} instalada tem falha conhecida"
