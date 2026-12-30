"""IMAGENS DO DOCKER (RDX-016): quais o Radix usa, e quantas falhas conhecidas cada uma tem.

  listar             uma linha por imagem: nome curto, tabulação, imagem ou pasta (se é montada aqui)
  resumir PASTA      tabela em markdown, a partir dos relatórios do Grype (PASTA/<nome curto>.json)

A lista sai dos três arquivos docker-compose da instalação: uma imagem nova neles entra sozinha.
O repositório é público: o resumo só tem números. O nome de cada falha fica na aba Security do
GitHub, que só quem pode gravar no repositório vê.
"""

import json
import re
import sys
from pathlib import Path

import yaml

RAIZ = Path(__file__).resolve().parents[2]
# os que fazem parte da instalação; o de testes e o da homologação usam as mesmas imagens
ARQUIVOS = ("docker-compose.yml", "docker-compose.prod.yml", "docker-compose.tunel.yml")


class Compose(yaml.SafeLoader):
    """docker-compose tem marcas próprias (!reset, !override), que o yaml não conhece."""


Compose.add_multi_constructor(
    "!",
    lambda leitor, _marca, no: leitor.construct_mapping(no, deep=True)
    if isinstance(no, yaml.MappingNode)
    else leitor.construct_sequence(no, deep=True)
    if isinstance(no, yaml.SequenceNode)
    else None,
)


def imagens(raiz: Path = RAIZ) -> dict[str, str]:
    """nome curto -> imagem pronta, ou `montar:pasta:Dockerfile` das que o Radix monta."""
    achadas: dict[str, str] = {}
    for arquivo in ARQUIVOS:
        conteudo = yaml.load((raiz / arquivo).read_text(encoding="utf-8"), Loader=Compose) or {}
        for servico in (conteudo.get("services") or {}).values():
            montar = (servico or {}).get("build")
            if montar:
                pasta = montar if isinstance(montar, str) else montar["context"]
                docker = "Dockerfile" if isinstance(montar, str) else montar.get("dockerfile", "Dockerfile")
                origem = f"montar:{pasta.removeprefix('./')}:{docker}"
                nome = f"radix-{Path(pasta).name}"
            elif (servico or {}).get("image"):
                origem = servico["image"]
                nome = re.sub(r"[^a-z0-9.]+", "-", origem.split("@")[0].lower()).strip("-")
            else:
                continue
            if achadas.setdefault(nome, origem) != origem:
                raise SystemExit(f"{nome}: duas imagens diferentes com o mesmo nome")
    return achadas


def contar(relatorio: dict) -> dict[str, int]:
    """falhas críticas e altas, sem repetir a mesma falha em vários pacotes, e quantas já têm correção."""
    # a mesma falha pode vir com gravidades diferentes, conforme a fonte: vale a maior
    ordem = ("Unknown", "Negligible", "Low", "Medium", "High", "Critical")
    falhas: dict[str, tuple[str, bool]] = {}
    for achado in relatorio["matches"]:
        falha = achado["vulnerability"]
        antes = falhas.get(falha["id"], ("Unknown", False))
        falhas[falha["id"]] = (max(antes[0], falha["severity"], key=ordem.index), antes[1] or falha.get("fix", {}).get("state") == "fixed")
    numeros = {}
    for gravidade in ("Critical", "High"):
        desta = [com_correcao for nivel, com_correcao in falhas.values() if nivel == gravidade]
        numeros[gravidade] = len(desta)
        numeros[f"{gravidade}_com_correcao"] = sum(desta)
    numeros["total"] = len(falhas)
    return numeros


def resumir(pasta: Path, esperadas: dict[str, str]) -> tuple[str, list[str]]:
    """a tabela e os problemas. Sem falha nenhuma em todas as imagens, é a ferramenta que não funcionou."""
    linhas = ["### Falhas conhecidas nas imagens do Docker", "", "| Imagem | Críticas (com correção) | Altas (com correção) | Todas |", "|---|---|---|---|"]
    problemas, soma = [], 0
    for nome in esperadas:
        try:
            n = contar(json.loads((pasta / f"{nome}.json").read_text(encoding="utf-8")))
        except (OSError, ValueError, KeyError):
            problemas.append(f"{nome}: sem relatório")
            linhas.append(f"| {nome} | não verificada | não verificada | |")
            continue
        soma += n["total"]
        linhas.append(f"| {nome} | {n['Critical']} ({n['Critical_com_correcao']}) | {n['High']} ({n['High_com_correcao']}) | {n['total']} |")
    if not problemas and soma == 0:
        problemas.append("nenhuma falha em nenhuma imagem: conferir se a ferramenta funcionou")
    linhas += ["", "A mesma falha pode contar duas vezes, se tiver dois códigos. O nome de cada uma está em Security, Code scanning (só para quem pode gravar no repositório)."]
    return "\n".join(linhas + [f"\n**Problema:** {p}" for p in problemas]), problemas


if __name__ == "__main__":
    if sys.argv[1:2] == ["listar"]:
        for nome, origem in imagens().items():
            print(f"{nome}\t{origem}")
    elif len(sys.argv) == 3 and sys.argv[1] == "resumir":
        texto, problemas = resumir(Path(sys.argv[2]), imagens())
        print(texto)
        sys.exit(1 if problemas else 0)
    else:
        sys.exit(__doc__)
