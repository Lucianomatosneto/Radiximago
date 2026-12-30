"""RDX-251: as telas rodam no mesmo Node em que são testadas. Antes, a instalação usava o 20 e os testes, o 22."""

import re
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]


def test_a_instalacao_e_os_testes_usam_o_mesmo_node():
    trabalhos = [*RAIZ.glob(".github/workflows/*.yml"), *RAIZ.glob(".github/actions/*/action.yml")]
    if not trabalhos:
        pytest.skip("o repositório inteiro não está neste container")
    nos_testes = {v for p in trabalhos for v in re.findall(r'node-version: "?(\d+)', p.read_text(encoding="utf-8"))}
    nas_imagens = {
        v for nome in ("Dockerfile", "Dockerfile.prod") for v in re.findall(r"^FROM node:(\d+)", (RAIZ / "frontend" / nome).read_text(encoding="utf-8"), re.M)
    }
    assert len(nos_testes) == 1 and nas_imagens == nos_testes
