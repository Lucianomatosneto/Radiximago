"""RDX-016: a verificação semanal cobre todas as imagens e não mostra detalhe de falha em público."""

import json
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
if not (RAIZ / "auditoria/scripts/imagens_docker.py").exists():
    pytest.skip("a pasta auditoria não está neste container", allow_module_level=True)
sys.path.insert(0, str(RAIZ / "auditoria" / "scripts"))

from imagens_docker import contar, imagens, resumir


def achado(codigo, gravidade, correcao="fixed"):
    return {"vulnerability": {"id": codigo, "severity": gravidade, "fix": {"state": correcao}}}


def test_a_lista_tem_as_prontas_e_as_montadas_aqui():
    lista = imagens()
    assert {"radix-backend", "radix-frontend", "radix-whisper"} <= set(lista)
    assert lista["radix-frontend"] == "montar:frontend:Dockerfile.prod"
    prontas = " ".join(lista.values())
    for parte in ("postgres:", "orthancteam/orthanc@sha256", "nginx:", "ohif/app:", "cloudflare/cloudflared:", "caddy:"):
        assert parte in prontas


def test_a_mesma_falha_em_dois_pacotes_conta_uma_vez():
    n = contar({"matches": [achado("CVE-1", "Critical", "not-fixed"), achado("CVE-1", "Critical"), achado("CVE-2", "High", "not-fixed"), achado("CVE-3", "Low")]})
    assert n == {"Critical": 1, "Critical_com_correcao": 1, "High": 1, "High_com_correcao": 0, "total": 3}


@pytest.mark.parametrize("ordem", [("Critical", "Low"), ("Low", "Critical")])
def test_gravidades_diferentes_vale_a_maior(ordem):
    n = contar({"matches": [achado("CVE-1", g) for g in ordem]})
    assert n["Critical"] == 1 and n["total"] == 1


def test_o_resumo_nao_traz_o_nome_da_falha(tmp_path):
    (tmp_path / "a.json").write_text(json.dumps({"matches": [achado("CVE-2026-1", "High")]}))
    texto, problemas = resumir(tmp_path, {"a": "a:1"})
    assert problemas == [] and "| a | 0 (0) | 1 (1) | 1 |" in texto
    assert "CVE" not in texto


def test_imagem_sem_relatorio_reprova(tmp_path):
    (tmp_path / "a.json").write_text(json.dumps({"matches": [achado("CVE-1", "High")]}))
    (tmp_path / "c.json").write_text("cortado")
    texto, problemas = resumir(tmp_path, {"a": "a:1", "b": "b:1", "c": "c:1"})
    assert problemas == ["b: sem relatório", "c: sem relatório"]
    assert "| b | não verificada" in texto


def test_zero_em_todas_e_ferramenta_parada(tmp_path):
    (tmp_path / "a.json").write_text('{"matches": []}')
    assert len(resumir(tmp_path, {"a": "a:1"})[1]) == 1
