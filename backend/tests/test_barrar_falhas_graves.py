"""
A verificacao "seguranca" do GitHub reprova falha grave
(auditoria/scripts/barrar_falhas_graves.py, 22/12/2026).
"""

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
ARQUIVO = RAIZ / "auditoria" / "scripts" / "barrar_falhas_graves.py"
if not ARQUIVO.exists():
    pytest.skip("auditoria/ nao disponivel neste ambiente", allow_module_level=True)

_spec = importlib.util.spec_from_file_location("barrar_falhas_graves", ARQUIVO)
barrar = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(barrar)

LIMPO = {
    "gitleaks.json": [],
    "pip-audit.json": {"dependencies": [{"name": "fastapi", "vulns": []}]},
    "npm-audit.json": {"vulnerabilities": {}},
    "semgrep.json": {"results": [], "errors": [], "paths": {"scanned": ["a.py"]}},
}


def npm(gravidade):
    aviso = {"severity": gravidade, "url": "https://github.com/advisories/GHSA-1"}
    return {"vulnerabilities": {"lib": {"severity": gravidade, "via": [aviso]}, "usa-lib": {"severity": gravidade, "via": ["lib"]}}}


def semgrep(gravidade):
    achado = {"check_id": "regra", "path": "a.py", "extra": {"severity": gravidade}}
    return {**LIMPO["semgrep.json"], "results": [achado]}


@pytest.fixture
def relatorios(tmp_path):
    for nome, dados in LIMPO.items():
        (tmp_path / nome).write_text(json.dumps(dados))
    for ferramenta in ("gitleaks", "semgrep"):
        (tmp_path / f"canario-{ferramenta}.txt").write_text("ok\n")
    return tmp_path


def test_sem_achados_passa(relatorios):
    assert barrar.principal([str(relatorios)]) == 0


@pytest.mark.parametrize(
    ("nome", "dados", "esperado"),
    [
        ("gitleaks.json", [{"Fingerprint": "abc:arq:regra:1"}], "gitleaks:abc:arq:regra:1"),
        ("pip-audit.json", {"dependencies": [{"name": "x", "vulns": [{"id": "CVE-1"}]}]}, "pip:x:CVE-1"),
        ("npm-audit.json", npm("high"), "npm:lib:GHSA-1"),
        ("npm-audit.json", npm("critical"), "npm:lib:GHSA-1"),
        ("semgrep.json", semgrep("ERROR"), "semgrep:regra:a.py"),
        ("pip-audit.json", {"dependencies": [{"name": "x", "skip_reason": "nao achei"}]}, "pip:x:nao-auditada"),
        ("semgrep.json", {**LIMPO["semgrep.json"], "paths": {"scanned": []}}, "semgrep:nenhum-arquivo-analisado"),
        (
            "semgrep.json",
            {**LIMPO["semgrep.json"], "errors": [{"level": "error", "type": "SemgrepError"}]},
            "semgrep:erro-interno:SemgrepError",
        ),
    ],
)
def test_falha_grave_reprova_e_excecao_valida_libera(relatorios, nome, dados, esperado):
    (relatorios / nome).write_text(json.dumps(dados))
    assert barrar.avaliar(relatorios, set())[0] == [esperado]
    assert barrar.principal([str(relatorios)]) == 1

    excecoes = relatorios / "excecoes.json"
    excecoes.write_text(json.dumps([{"id": esperado, "motivo": "sem correcao publicada", "ate": "2999-01-01"}]))
    assert barrar.principal([str(relatorios), str(excecoes)]) == 0


@pytest.mark.parametrize(("nome", "dados"), [("npm-audit.json", npm("moderate")), ("semgrep.json", semgrep("WARNING"))])
def test_achado_que_nao_e_grave_nao_reprova(relatorios, nome, dados):
    (relatorios / nome).write_text(json.dumps(dados))
    assert barrar.principal([str(relatorios)]) == 0


def test_excecao_vencida_ou_sem_motivo_nao_vale(tmp_path):
    arquivo = tmp_path / "e.json"
    arquivo.write_text(json.dumps([
        {"id": "vencida", "motivo": "x", "ate": "2026-12-21"},
        {"id": "sem-motivo", "motivo": " ", "ate": "2999-01-01"},
        {"id": "vale-hoje", "motivo": "x", "ate": "2026-12-22"},
    ]))
    validas, avisos = barrar.ler_excecoes(arquivo, date(2026, 12, 22))
    assert validas == {"vale-hoje"} and len(avisos) == 2


@pytest.mark.parametrize("estrago", ["falta", "invalido", "canario"])
def test_ferramenta_que_nao_rodou_reprova(relatorios, estrago):
    if estrago == "falta":
        (relatorios / "semgrep.json").unlink()
    elif estrago == "invalido":
        (relatorios / "npm-audit.json").write_text('{"error": {"code": "ENOAUDIT"}}')
    else:
        (relatorios / "canario-gitleaks.txt").write_text("FALHOU")
    assert barrar.principal([str(relatorios)]) == 1


def test_verificacao_do_github_usa_a_barreira():
    texto = (RAIZ / ".github" / "workflows" / "seguranca.yml").read_text(encoding="utf-8")
    assert "barrar_falhas_graves.py relatorios" in texto
    assert "continue-on-error" not in texto
