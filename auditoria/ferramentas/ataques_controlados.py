"""
ATAQUES CONTROLADOS AO RADIX IMAGO (13/12/2026).

Roda, de fora, os ataques citados nas listas de seguranca conferidas em
13/12/2026 (forca bruta com IP inventado, rajada de tentativas simultaneas,
rotas sem login, documentacao exposta, pedido vindo de outro site, injecao
de SQL e de script, enumeracao de e-mails) e diz, para cada um, se o Radix
RESISTIU ou FALHOU. Nao apaga nem altera dados: so faz pedidos de leitura e
tentativas de login com senha errada.

ONDE RODAR (Diretriz Mestra, 06/12/2026: producao nao e lugar de
experimento). O alvo padrao e a copia local (http://localhost:8000). Contra
o endereco publico, o roteiro recusa, a menos que se passe
--producao-autorizada - e mesmo assim:
- cada tentativa vira registro PERMANENTE na auditoria (5 anos);
- a conta usada no teste fica travada por ate 15 minutos;
- a Cloudflare pode bloquear o seu proprio endereco.

ANTES: crie uma conta de teste (perfil estudante) so para isto. NUNCA use a
sua conta de administrador - ela seria travada.

Uso (PowerShell, na pasta do projeto, com a API ligada):
    python auditoria\\ferramentas\\ataques_controlados.py --email conta.de.teste@exemplo.com

Manual: auditoria/docs/ROTEIRO_ataques_controlados.md
"""

from __future__ import annotations

import argparse
import concurrent.futures
import sys
import time
import uuid
from urllib.parse import urlparse

import httpx

SENHA_ERRADA = "senha-errada-de-teste-123"
RESISTIU, FALHOU, AVISO = "RESISTIU", "FALHOU", "ATENCAO"
resultados: list[tuple[str, str, str]] = []


def anotar(nome: str, situacao: str, detalhe: str) -> None:
    resultados.append((nome, situacao, detalhe))
    print(f"[{situacao:8}] {nome}: {detalhe}", flush=True)


def eh_local(url: str) -> bool:
    return (urlparse(url).hostname or "") in {"localhost", "127.0.0.1", "::1"}


def login(cliente: httpx.Client, api: str, email: str, senha: str, cabecalhos: dict | None = None) -> httpx.Response:
    return cliente.post(f"{api}/auth/login", data={"username": email, "password": senha}, headers=cabecalhos or {})


# --- 1. o que fica exposto sem login ---------------------------------------

def rotas_sem_login(cliente: httpx.Client, api: str) -> None:
    for rota in ("/auth/me", "/users/", "/admin/stats", "/admin/audit-logs", "/search", "/images/"):
        r = cliente.get(f"{api}{rota}")
        ok = r.status_code in (401, 403, 404)
        anotar(f"Rota {rota} sem login", RESISTIU if ok else FALHOU, f"resposta {r.status_code}")


def documentacao_e_saude(cliente: httpx.Client, api: str, producao: bool) -> None:
    for rota in ("/docs", "/redoc", "/openapi.json", "/health/database", "/health/orthanc"):
        r = cliente.get(f"{api}{rota}")
        if producao:
            anotar(f"{rota} na internet", RESISTIU if r.status_code == 404 else FALHOU, f"resposta {r.status_code}")
        else:
            anotar(f"{rota} (copia local: aberta de proposito)", AVISO, f"resposta {r.status_code}")


def cabecalhos(cliente: httpx.Client, app: str, api: str) -> None:
    for nome, url in (("telas", f"{app}/login"), ("API", f"{api}/health")):
        r = cliente.get(url)
        h = {k.lower(): v for k, v in r.headers.items()}
        faltam = [c for c in ("x-content-type-options", "x-frame-options", "content-security-policy") if c not in h]
        if url.startswith("https://") and "strict-transport-security" not in h:
            faltam.append("strict-transport-security (HSTS)")
        anotar(f"Cabecalhos de protecao ({nome})", FALHOU if faltam else RESISTIU,
               "faltam: " + ", ".join(faltam) if faltam else "todos presentes")


# --- 2. forca bruta --------------------------------------------------------

def forca_bruta_trocando_ip(api: str, email: str) -> None:
    """Cada tentativa diz vir de um IP diferente (X-Forwarded-For inventado)."""
    codigos = []
    with httpx.Client(timeout=30) as cliente:
        for i in range(8):
            r = login(cliente, api, email, SENHA_ERRADA, {"X-Forwarded-For": f"6.6.{i}.{i + 1}"})
            codigos.append(r.status_code)
    barrado = 429 in codigos
    anotar("Forca bruta inventando o proprio IP (8 tentativas)", RESISTIU if barrado else FALHOU,
           f"respostas {codigos} (esperado: 429 a partir da 6a)")


def rajada_simultanea(api: str, email: str, quantidade: int = 20) -> None:
    def tentar(_):
        with httpx.Client(timeout=60) as cliente:
            return login(cliente, api, email, SENHA_ERRADA, {"X-Forwarded-For": f"7.7.7.{uuid.uuid4().int % 250}"}).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=quantidade) as grupo:
        codigos = list(grupo.map(tentar, range(quantidade)))
    conferidas = codigos.count(401)
    erros = [c for c in codigos if c >= 500]
    ok = conferidas <= 10 and not erros and set(codigos) <= {401, 429}
    anotar(f"Rajada de {quantidade} senhas erradas ao mesmo tempo", RESISTIU if ok else FALHOU,
           f"{conferidas} conferidas (maximo 10), {codigos.count(429)} recusadas, {len(erros)} erros do servidor")


def enumeracao_de_emails(cliente: httpx.Client, api: str, email: str) -> None:
    inexistente = f"nao-existe-{uuid.uuid4().hex[:8]}@exemplo.com"
    a = login(cliente, api, inexistente, SENHA_ERRADA, {"X-Forwarded-For": "8.8.1.1"})
    b = login(cliente, api, email, SENHA_ERRADA, {"X-Forwarded-For": "8.8.1.2"})
    if 429 in (a.status_code, b.status_code):
        anotar("Descobrir quais e-mails existem", AVISO, "limite de tentativas ativo; rode de novo daqui a 15 minutos")
        return
    iguais = a.status_code == b.status_code and a.json().get("detail") == b.json().get("detail")
    anotar("Descobrir quais e-mails existem", RESISTIU if iguais else FALHOU,
           "mesma resposta para e-mail inexistente e senha errada" if iguais else f"{a.text} x {b.text}")


# --- 3. pedidos maliciosos -------------------------------------------------

def pedido_de_outro_site(cliente: httpx.Client, api: str, email: str) -> None:
    r = login(cliente, api, email, SENHA_ERRADA, {"Origin": "https://site-atacante.example"})
    anotar("Login enviado por outro site (CSRF)", RESISTIU if r.status_code == 403 else FALHOU, f"resposta {r.status_code}")


def injecoes(cliente: httpx.Client, api: str) -> None:
    cargas = ["' OR '1'='1' --", "admin'--", "<script>alert(1)</script>", "\"><img src=x onerror=alert(1)>", "../../../../etc/passwd"]
    erros = []
    for carga in cargas:
        r = login(cliente, api, carga, carga, {"X-Forwarded-For": f"9.9.9.{len(erros) + 1}"})
        if r.status_code >= 500 or "Traceback" in r.text or "psycopg" in r.text.lower() or "<script>" in r.text:
            erros.append((carga, r.status_code))
    anotar("Injecao de SQL e de script no login", FALHOU if erros else RESISTIU,
           f"respostas com erro/eco: {erros}" if erros else f"{len(cargas)} cargas recusadas sem erro nem eco")


def pausa(segundos: int) -> None:
    if segundos > 0:
        print(f"... pausa de {segundos} s (limite de 5 tentativas de login por minuto)", flush=True)
        time.sleep(segundos)


def main() -> int:
    p = argparse.ArgumentParser(description="Ataques controlados ao Radix Imago (so leitura e senhas erradas).")
    p.add_argument("--email", required=True, help="e-mail de uma conta de TESTE (nunca a do administrador)")
    p.add_argument("--api", default="http://localhost:8000")
    p.add_argument("--app", default="http://localhost:3000")
    p.add_argument("--pausa", type=int, default=61, help="segundos entre os ataques de login (padrao 61)")
    p.add_argument("--producao-autorizada", action="store_true",
                   help="permite atacar um endereco que nao e localhost (ver avisos no topo do arquivo)")
    a = p.parse_args()

    producao = not (eh_local(a.api) and eh_local(a.app))
    if producao and not a.producao_autorizada:
        print("Recusado: o alvo nao e a copia local. A Diretriz Mestra proibe experimentos na producao.\n"
              "Se o responsavel autorizou por escrito, rode de novo com --producao-autorizada.")
        return 2
    print(f"Alvo: API {a.api} | telas {a.app} | conta de teste {a.email}\n")

    # O limite de login e de 5 por minuto por endereco: entre os ataques que
    # tentam login ha uma pausa de 1 minuto, para cada um ser medido sozinho.
    with httpx.Client(timeout=30, follow_redirects=False) as cliente:
        rotas_sem_login(cliente, a.api)
        documentacao_e_saude(cliente, a.api, producao)
        cabecalhos(cliente, a.app, a.api)
        pedido_de_outro_site(cliente, a.api, a.email)
        enumeracao_de_emails(cliente, a.api, a.email)
        pausa(a.pausa)
        injecoes(cliente, a.api)
    pausa(a.pausa)
    forca_bruta_trocando_ip(a.api, a.email)
    # a rajada vem por ultimo: de um computador so, o limite por endereco ja
    # barra quase tudo; o que ela prova aqui e que o servidor nao quebra
    # (nenhum erro 500). A trava POR CONTA contra rajadas de muitos
    # enderecos e provada no teste automatico tests/test_tentativas_simultaneas.py.
    rajada_simultanea(a.api, a.email)

    falhas = [r for r in resultados if r[1] == FALHOU]
    print(f"\nResumo: {len(resultados)} verificacoes, {len(falhas)} falha(s).")
    print("A conta de teste pode ficar travada por ate 15 minutos (e o esperado).")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
