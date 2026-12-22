#!/usr/bin/env python3
"""
Reprova a verificacao "seguranca" quando ha falha grave (22/12/2026).

Antes, as ferramentas rodavam e o resultado so aparecia no resumo: o PR ficava
verde mesmo com achado grave. O que reprova:
  - Gitleaks: qualquer segredo encontrado;
  - pip-audit: qualquer vulnerabilidade (o relatorio nao traz a gravidade) ou
    biblioteca que ele nao conseguiu conferir;
  - npm audit: vulnerabilidade alta ou critica;
  - Semgrep: achado de gravidade ERROR, erro interno ou nenhum arquivo analisado;
  - relatorio que falta ou teste da propria ferramenta que falhou: sem
    evidencia de execucao, a verificacao nao vale.

Excecoes: auditoria/config/excecoes_seguranca.json, com motivo e prazo. Depois
do prazo, a excecao deixa de valer sozinha.

Uso: python auditoria/scripts/barrar_falhas_graves.py relatorios [excecoes.json]
"""

import json
import sys
from datetime import date
from pathlib import Path


def ler_excecoes(arquivo: Path, hoje: date) -> tuple[set[str], list[str]]:
    validas, avisos = set(), []
    for e in json.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else []:
        if not e.get("motivo", "").strip():
            avisos.append(f"excecao sem motivo, ignorada: {e['id']}")
        elif date.fromisoformat(e["ate"]) < hoje:
            avisos.append(f"excecao vencida em {e['ate']}, ignorada: {e['id']}")
        else:
            validas.add(e["id"])
    return validas, avisos


def _npm(dados: dict) -> list[str]:
    achados = []
    for nome, v in dados["vulnerabilities"].items():
        if v["severity"] not in ("high", "critical"):
            continue
        # "via" traz o aviso (dict) ou so o nome de outro pacote da lista (texto)
        avisos = [a for a in v["via"] if isinstance(a, dict) and a["severity"] in ("high", "critical")]
        achados += [f"npm:{nome}:{a['url'].rsplit('/', 1)[-1]}" for a in avisos]
    return achados


def _pip(dados: dict) -> list[str]:
    achados = []
    for p in dados["dependencies"]:
        if "skip_reason" in p:
            achados.append(f"pip:{p['name']}:nao-auditada")
        achados += [f"pip:{p['name']}:{v['id']}" for v in p.get("vulns", [])]
    return achados


def _semgrep(dados: dict) -> list[str]:
    # sem conseguir carregar as regras, o Semgrep grava um relatorio valido e vazio
    achados = [f"semgrep:erro-interno:{e.get('type', '')}" for e in dados["errors"] if e.get("level") == "error"]
    if not dados["paths"]["scanned"]:
        achados.append("semgrep:nenhum-arquivo-analisado")
    return achados + [f"semgrep:{r['check_id']}:{r['path']}" for r in dados["results"]
                      if r["extra"]["severity"] in ("ERROR", "CRITICAL", "HIGH")]


# cada leitor devolve identificadores estaveis, usados tambem nas excecoes
LEITORES = {
    "gitleaks.json": lambda d: [f"gitleaks:{a['Fingerprint']}" for a in d],
    "pip-audit.json": _pip,
    "npm-audit.json": _npm,
    "semgrep.json": _semgrep,
}


def avaliar(pasta: Path, excecoes: set[str]) -> tuple[list[str], list[str]]:
    """Devolve (o que reprova, o que foi aceito por excecao)."""
    reprova, aceitos = [], []
    for nome, leitor in LEITORES.items():
        try:
            achados = leitor(json.loads((pasta / nome).read_text(encoding="utf-8")))
        except (OSError, ValueError, KeyError, TypeError) as erro:
            reprova.append(f"{nome}: sem relatorio valido ({type(erro).__name__})")
            continue
        for a in dict.fromkeys(achados):
            (aceitos if a in excecoes else reprova).append(a)
    for ferramenta in ("gitleaks", "semgrep"):
        teste = pasta / f"canario-{ferramenta}.txt"
        if not teste.exists() or teste.read_text().strip() != "ok":
            reprova.append(f"{ferramenta}: o teste da propria ferramenta nao passou")
    return reprova, aceitos


def principal(argumentos: list[str]) -> int:
    pasta = Path(argumentos[0])
    padrao = Path(__file__).resolve().parents[1] / "config" / "excecoes_seguranca.json"
    excecoes, avisos = ler_excecoes(Path(argumentos[1]) if len(argumentos) > 1 else padrao, date.today())
    reprova, aceitos = avaliar(pasta, excecoes)
    print("### Falhas graves de seguranca")
    for titulo, itens in (("Reprova", reprova), ("Aceito por excecao", aceitos), ("Aviso", avisos)):
        for i in itens:
            print(f"- {titulo}: {i}")
    if not reprova:
        print("- Nenhuma falha grave sem excecao.")
    return 1 if reprova else 0


if __name__ == "__main__":
    sys.exit(principal(sys.argv[1:]))
