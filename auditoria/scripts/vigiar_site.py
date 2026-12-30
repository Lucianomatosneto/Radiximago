"""VIGIA DO SITE (RDX-010, 23/12/2026).

Abre, de fora, a tela de entrada e a resposta de saude do servidor. Se o Radix
estiver fora do ar em varias tentativas seguidas, abre UM aviso (issue) no
GitHub, que manda e-mail ao responsavel. Quando volta, fecha o aviso e escreve
nele. Assim chega um e-mail na queda, outro na volta, e um no meio so se outra
parte tambem cair, e nao um a cada conferencia.

So le tres enderecos publicos, sem login. Nao mexe na producao.

  python auditoria/scripts/vigiar_site.py --so-conferir   # so diz como esta
  python auditoria/scripts/vigiar_site.py                 # abre ou fecha o aviso
"""
import argparse
import http.client
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable

SITIOS = {
    "tela de entrada": "https://app.radiximago.com.br/login",
    "servidor": "https://api.radiximago.com.br/health",
}
# RDX-076: a pagina abre e o servidor responde mesmo com o banco ou as imagens parados. O servidor
# diz so "inteiro" (200) ou "nao" (503), sem contar qual. Versao publicada antes disto responde
# 404: ai este endereco nao entra na conta.
GERAL = "banco e imagens"
SITIOS[GERAL] = "https://api.radiximago.com.br/health/geral"
TENTATIVAS = 4
ESPERA_S = 75  # ~4 minutos no total: uma atualizacao ou um tropeco da internet nao vira aviso
TITULO = "Radix fora do ar"
ROBO = "github-actions[bot]"
RESPONSAVEL = "Lucianomatosneto"

NO_AR, FORA, SEM_CERTEZA = "no ar", "fora do ar", "sem certeza"
SEM_A_ROTA = (FORA, "respondeu erro 404")


def conferir(url: str, abrir: Callable = urllib.request.urlopen) -> tuple[str, str]:
    """(estado, motivo) de um endereco, em uma tentativa."""
    pedido = urllib.request.Request(url, headers={"User-Agent": "radix-vigia (github actions)"})
    try:
        with abrir(pedido, timeout=20) as resposta:
            return NO_AR, f"respondeu {resposta.status}"
    except urllib.error.HTTPError as erro:
        # a Cloudflare pode pedir "prove que nao e um robo": isso nao e queda
        if erro.headers and erro.headers.get("cf-mitigated"):
            return SEM_CERTEZA, "a proteção da Cloudflare barrou a conferência"
        if erro.code == 429:
            return SEM_CERTEZA, "o site pediu para esperar (muitos pedidos)"
        # 5xx: servidor caiu ou o tunel esta desligado (530); 4xx: pagina que deveria existir nao existe
        return FORA, f"respondeu erro {erro.code}"
    except (OSError, ValueError, http.client.HTTPException) as erro:  # sem conexao, tempo esgotado, certificado
        return FORA, f"não respondeu ({type(erro).__name__})"


def situacao(sitios: dict[str, str], abrir: Callable = urllib.request.urlopen, esperar: Callable = time.sleep) -> dict[str, tuple[str, str]]:
    """Confere cada endereco; quem nao estiver no ar ganha novas tentativas."""
    resultado: dict[str, tuple[str, str]] = {}
    for tentativa in range(TENTATIVAS):
        if tentativa:
            esperar(ESPERA_S)
        for nome, url in sitios.items():
            if resultado.get(nome, (FORA, ""))[0] != NO_AR:
                resultado[nome] = conferir(url, abrir)
        if resultado.get(GERAL) == SEM_A_ROTA:
            del resultado[GERAL]
            sitios = {nome: url for nome, url in sitios.items() if nome != GERAL}
        if all(estado == NO_AR for estado, _ in resultado.values()):
            break
    return resultado


def gh(caminho: str, metodo: str = "GET", dados: dict | None = None):
    comando = ["gh", "api", "-X", metodo, f"repos/{os.environ['GITHUB_REPOSITORY']}/{caminho}"]
    entrada = None
    if dados is not None:
        comando += ["--input", "-"]
        entrada = json.dumps(dados)
    feito = subprocess.run(comando, input=entrada, capture_output=True, text=True, check=False)
    if feito.returncode:
        sys.exit(f"o GitHub recusou {metodo} {caminho}: {feito.stderr.strip()}")
    return json.loads(feito.stdout) if feito.stdout.strip() else None


def aviso_aberto(api: Callable = gh) -> int | None:
    """Numero do aviso aberto PELO VIGIA (o repositorio e publico: titulo igual de outra pessoa nao conta)."""
    for item in api("issues?state=open&creator=github-actions%5Bbot%5D&per_page=100"):
        if item["title"] == TITULO and item["user"]["login"] == ROBO and "pull_request" not in item:
            return item["number"]
    return None


def ja_avisados(aviso: int, nomes: list[str], api: Callable = gh) -> set[str]:
    """Partes que o aviso, ou um comentario do proprio vigia nele, ja disse que estao fora do ar."""
    textos = [api(f"issues/{aviso}").get("body") or ""]
    pagina = 1  # todas: o aviso e publico, e comentarios de terceiros podem empurrar o do vigia para a 2a pagina
    while comentarios := api(f"issues/{aviso}/comments?per_page=100&page={pagina}"):
        textos += [c.get("body") or "" for c in comentarios if c["user"]["login"] == ROBO]
        pagina += 1
    return {nome for nome in nomes if any(f"- {nome}: {FORA}" in texto for texto in textos)}


def agir(resultado: dict[str, tuple[str, str]], api: Callable = gh) -> str:
    estados = {estado for estado, _ in resultado.values()}
    linhas = "\n".join(f"- {nome}: {estado} ({motivo})" for nome, (estado, motivo) in resultado.items())
    aberto = aviso_aberto(api)
    if FORA in estados:
        if aberto:
            fora = [nome for nome, (estado, _) in resultado.items() if estado == FORA]
            novas = set(fora) - ja_avisados(aberto, fora, api)
            if not novas:
                return f"continua fora do ar; aviso {aberto} ja esta aberto"
            # RDX-169: o aviso comecou por uma parte e outra caiu depois. O comentario manda e-mail, e
            # passa a contar como ja avisado: uma vez so por parte
            piora = "O problema aumentou: outra parte do Radix também parou."
            api(f"issues/{aberto}/comments", "POST", {"body": f"{piora}\n\n{linhas}"})
            return f"piorou ({', '.join(sorted(novas))}); comentario no aviso {aberto}"
        corpo = (
            f"O vigia tentou {TENTATIVAS} vezes, por alguns minutos, e o Radix não respondeu como devia.\n\n{linhas}\n\n"
            "Siga o roteiro \"Radix fora do ar\" nos documentos do Projeto ou diga \"o Radix caiu\" "
            "na conversa coordenadora.\n\n"
            "Este aviso fecha sozinho quando o Radix voltar."
        )
        novo = api("issues", "POST", {"title": TITULO, "body": corpo, "assignees": [RESPONSAVEL]})
        return f"fora do ar; aviso {novo['number']} aberto"
    if estados == {NO_AR} and aberto:
        # fecha primeiro: se o comentario falhar, nao fica aberto calando a proxima queda
        api(f"issues/{aberto}", "PATCH", {"state": "closed", "state_reason": "completed"})
        api(f"issues/{aberto}/comments", "POST", {"body": f"O Radix voltou.\n\n{linhas}"})
        return f"voltou; aviso {aberto} fechado"
    return "no ar" if estados == {NO_AR} else "sem certeza; nada foi mudado"


def main() -> None:
    opcoes = argparse.ArgumentParser(description="Vigia do site do Radix")
    opcoes.add_argument("--so-conferir", action="store_true", help="mostra a situacao e nao abre nem fecha aviso")
    so_conferir = opcoes.parse_args().so_conferir
    resultado = situacao(SITIOS)
    for nome, (estado, motivo) in resultado.items():
        print(f"{nome}: {estado} ({motivo})")
    if not so_conferir:
        print(agir(resultado))


if __name__ == "__main__":
    main()
