"""
Cabecalhos HTTP de protecao nas respostas da API e conferencia da origem
dos pedidos que alteram dados.

1) Cache-Control: no-store nas respostas JSON (dados de usuarios, fichas,
   anotacoes): o navegador e proxies nao guardam copia desses dados -
   depois de "Sair", nada fica no cache (OWASP ASVS 5.0 - 14.3.1 e 14.3.2).
   Imagens/miniaturas e arquivos estaticos (/uploads) nao sao afetados:
   elas definem o proprio cabecalho quando precisam, e o cache delas e o
   que deixa as telas rapidas.

2) Cabecalhos de protecao em TODAS as respostas (ASVS 3.2.1, 3.4.4-3.4.6):
   - X-Content-Type-Options: nosniff -> o navegador nao "adivinha" o tipo
     do arquivo (uma foto enviada nunca e tratada como pagina ou script);
   - Referrer-Policy: no-referrer -> enderecos internos nao vazam para
     outros sites;
   - X-Frame-Options / frame-ancestors -> a API nao pode ser embutida em
     moldura (iframe) de outro site;
   - Content-Security-Policy restrita nas respostas que nao sao paginas
     (JSON, imagens, arquivos enviados): mesmo aberta direto no navegador,
     nada nela e executado. Em /uploads ainda vai "sandbox".
   A documentacao interativa (/docs, pagina HTML com scripts) fica de fora
   da CSP restrita, senao deixaria de funcionar.

3) Origem dos pedidos que alteram dados (ASVS 3.5.1 e 3.5.2 - protecao
   contra CSRF, "falsificacao de pedido entre sites"): POST/PUT/PATCH/DELETE
   vindos de um navegador so sao aceitos se a origem for a tela do Radix.
   O navegador sempre informa a origem (cabecalho Origin, ou Sec-Fetch-Site)
   e o site atacante nao consegue falsifica-la. Pedidos sem navegador
   (scripts, testes, o proprio Next.js no servidor) nao trazem Origin e
   continuam passando - eles ja dependem do login normal.
"""

import re

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.config import settings

# Unica lista de origens confiaveis: usada pelo CORS (main.py) e pela
# conferencia de origem abaixo.
ORIGENS_PERMITIDAS: list[str] = sorted({"http://localhost:3000", settings.FRONTEND_URL.rstrip("/")})

_METODOS_QUE_ALTERAM = {"POST", "PUT", "PATCH", "DELETE"}
_ROTAS_DOCUMENTACAO = ("/docs", "/redoc", "/openapi.json")

CSP_API = "default-src 'none'; frame-ancestors 'none'"
CSP_ARQUIVOS_ENVIADOS = "default-src 'none'; frame-ancestors 'none'; sandbox"


_FORA_DO_NOME = re.compile(r"[^A-Za-z0-9._-]")


HSTS = "max-age=31536000"


def disposicao_de_arquivo(nome: str, baixar: bool = False) -> str:
    """Valor do cabecalho Content-Disposition (OWASP ASVS 5.4.1).

    O nome e SEMPRE montado pelo servidor (ex.: "radix-imago-12.png") - o
    nome que o usuario deu ao arquivo enviado nunca volta. Mesmo assim, so
    letras sem acento, numeros, ponto, hifen e sublinhado passam: aspas ou
    quebras de linha nao conseguem "quebrar" o cabecalho.
    - baixar=True  -> "attachment": o navegador salva o arquivo;
    - baixar=False -> "inline": o navegador mostra (miniaturas), e o nome
      vale se a pessoa escolher "salvar imagem como".
    """
    seguro = _FORA_DO_NOME.sub("_", nome)[:100] or "arquivo"
    return f'{"attachment" if baixar else "inline"}; filename="{seguro}"'


async def sem_cache_em_dados(request: Request, call_next):
    resposta = await call_next(request)
    tipo = resposta.headers.get("content-type", "")
    if tipo.startswith("application/json") and "cache-control" not in resposta.headers:
        resposta.headers["Cache-Control"] = "no-store"
    return resposta


def origem_recusada(request: Request) -> bool:
    """True quando um pedido que altera dados vem de OUTRO site."""
    if request.method not in _METODOS_QUE_ALTERAM:
        return False
    origem = request.headers.get("origin")
    if origem is not None:
        return origem.rstrip("/") not in ORIGENS_PERMITIDAS  # inclui "null" (sandbox/arquivo local)
    # navegadores antigos podem omitir Origin, mas enviam Sec-Fetch-Site
    return request.headers.get("sec-fetch-site") == "cross-site"


def cabecalhos_cors_de_erro(request: Request) -> dict[str, str]:
    """N2-08 (22/12/2026): CORS para respostas de ERRO criadas FORA do
    CORSMiddleware (ex.: o 500/502/503 que o registro de seguranca monta ao
    capturar uma excecao). Sem estes cabecalhos o navegador ve uma falha opaca
    de CORS no lugar do erro real, e o painel some calado. Reflete a origem so
    quando ela esta na lista permitida, igual ao CORSMiddleware."""
    origem = request.headers.get("origin")
    if origem is not None and origem.rstrip("/") in ORIGENS_PERMITIDAS:
        return {
            "Access-Control-Allow-Origin": origem,
            "Access-Control-Allow-Credentials": "true",
            "Vary": "Origin",
        }
    return {}


async def protecao_de_navegador(request: Request, call_next):
    if origem_recusada(request):
        request.state.origem_recusada = True  # o registro de seguranca grava "origem_recusada"
        resposta = JSONResponse(
            status_code=403,
            content={"detail": "Pedido recusado: origem não autorizada."},
        )
    else:
        resposta = await call_next(request)
    h = resposta.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "no-referrer")
    h.setdefault("X-Frame-Options", "DENY")
    if settings.ENVIRONMENT == "production":
        # HSTS (ASVS 3.4.1, 13/12/2026): o navegador passa a usar SO HTTPS com
        # este endereco por 1 ano. Antes so o Caddy mandava este cabecalho, e
        # no modo tunel (Cloudflare) nao ha Caddy - a avaliacao no endereco
        # publico mostrou que ele faltava.
        h.setdefault("Strict-Transport-Security", HSTS)
    caminho = request.url.path
    eh_pagina = h.get("content-type", "").startswith("text/html")
    if caminho.startswith("/uploads/"):
        h["Content-Security-Policy"] = CSP_ARQUIVOS_ENVIADOS
        if resposta.status_code == 200:
            h.setdefault("Content-Disposition", disposicao_de_arquivo(caminho.rsplit("/", 1)[-1]))
    elif not eh_pagina and not caminho.startswith(_ROTAS_DOCUMENTACAO):
        h.setdefault("Content-Security-Policy", CSP_API)
    return resposta
