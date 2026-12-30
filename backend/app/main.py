import asyncio
import concurrent.futures
import ipaddress
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError
from app.core.limites import responder_dados_invalidos
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.ficha_ausente import responder_ficha_ausente
from app.core.rate_limit import limite_geral, limiter, resposta_limite_excedido
from app.modules import orthanc_client

logger = logging.getLogger(__name__)
from app.modules.auth import router as auth_router
from app.modules.termo_ciencia import router as termo_ciencia_router
from app.modules.termos_uso import router as termos_uso_router
from app.modules.mfa_router import router as mfa_router
from app.modules.search_router import router as search_router
from app.modules.planos_router import router as planos_router
from app.modules.prancha_router import router as prancha_router
from app.modules.admin_router import router as admin_router
from app.modules.users_router import router as users_router
from app.modules.images_router import router as images_router
from app.modules.curation import router as curation_router
from app.modules.saved_images_router import router as saved_images_router
from app.modules.anotacoes_router import router as anotacoes_router
from app.modules.compartilhamentos_router import router as compartilhamentos_router
from app.modules.vocabulario_router import router as vocabulario_router
from app.modules.vocabulario_ligacao_router import router as vocabulario_ligacao_router
from app.modules.anatomia_router import router as anatomia_router
from app.modules.descritores_router import router as descritores_router
from app.modules.voz_router import router as voz_router
from app.modules.macros_router import router_frases, router_macros
from app.modules.visualizador_router import router as visualizador_router
from app.modules.integracoes_router import router as integracoes_router
from app.modules.segmentacoes_router import router as segmentacoes_router
from app.modules.segmentacoes_escudo_router import router as segmentacoes_escudo_router
from app.modules.segmentacoes_pessoais_router import router as segmentacoes_pessoais_router
from app.modules.sugestoes import router as sugestoes_router
from app.modules.envios_router import router as envios_router
from app.modules.dados_paciente_router import router as dados_paciente_router
from app.modules.grupos_router import router as grupos_router
from app.modules.grupos_aula_router import router as grupos_aula_router
from app.modules.aparelhos_router import router as aparelhos_router
from app.modules.anexos_curadoria import router_curadoria as anexos_curadoria_router, router_pesquisa as anexos_pesquisa_router
from app.modules.reconstrucao.router import router as reconstrucao_router
from app.modules.pasta_router import router as pasta_router
from app.modules.convites_router import router as convites_router
from app.modules.momentos_router import router as momentos_router
from app.modules.aulas_router import router as aulas_router
from app.modules.calibracao import escala_conferida, gerada_na_escala_atual, mm_por_pixel_da_serie
from app.modules.calibracao import router as calibracao_router
from app.modules.medidas_guardadas import router as medidas_guardadas_router
from app.modules.reconstrucao import fonte as fonte_tomografia
from app.modules.desafio import router as desafio_router
from app.modules.instituicoes_router import router as instituicoes_router

from app.core.cabecalhos import ORIGENS_PERMITIDAS, protecao_de_navegador, sem_cache_em_dados
from app.core.sessao import renovar_sessao
from app.modules.anonimizacao_automatica import vigiar_chegadas
from app.modules.retencao import limpeza_diaria
from app.core.registro_json import configurar_registros
from app.core.registro_seguranca import registrar_eventos_de_seguranca

configurar_registros()  # saida em JSON (app/core/registro_json.py - ASVS 16.2.4)

@asynccontextmanager
async def ciclo_de_vida(app: FastAPI):
    """Tarefas que rodam junto com o servidor enquanto ele estiver ligado."""
    tarefas = [
        asyncio.create_task(vigiar_chegadas()),  # ver app/modules/anonimizacao_automatica.py
        asyncio.create_task(limpeza_diaria()),   # prazos de guarda - app/modules/retencao.py
    ]
    try:
        yield
    finally:
        for tarefa in tarefas:
            tarefa.cancel()


# Na internet (ENVIRONMENT=production) a documentacao interativa da API
# (/docs, /redoc e /openapi.json) fica DESLIGADA: ela lista todos os
# enderecos do sistema para qualquer visitante (OWASP ASVS 13.4.5). Em
# desenvolvimento continua em http://localhost:8000/docs.
_DOCUMENTACAO_LIGADA = settings.ENVIRONMENT != "production"

app = FastAPI(
    lifespan=ciclo_de_vida,
    title="Radix Imago API",
    description="Plataforma para curadoria e pesquisa de imagens radiograficas odontologicas",
    version="1.0.0",
    docs_url="/docs" if _DOCUMENTACAO_LIGADA else None,
    redoc_url="/redoc" if _DOCUMENTACAO_LIGADA else None,
    openapi_url="/openapi.json" if _DOCUMENTACAO_LIGADA else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGENS_PERMITIDAS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Limites de frequencia (ver app/core/rate_limit.py): um limite geral em
# todas as rotas + limites proprios decorados nas rotas sensiveis/pesadas
# (login, redefinicao de senha, e-mail, ZIP). Resposta 429 em portugues.
app.state.limiter = limiter
# o Starlette tipa o tratador com Exception generica; o nosso recebe a subclasse
app.add_exception_handler(RateLimitExceeded, resposta_limite_excedido)  # type: ignore[arg-type]
app.add_exception_handler(RequestValidationError, responder_dados_invalidos)  # type: ignore[arg-type]
# a ficha foi solta no instante em que algo era gravado nela: 404 com o motivo, e nao 500 (RDX-019)
app.add_exception_handler(IntegrityError, responder_ficha_ausente)
app.add_exception_handler(StaleDataError, responder_ficha_ausente)

# sessao renovada enquanto o usuario esta usando (ver app/core/sessao.py)
app.middleware("http")(renovar_sessao)
# dados em JSON nunca ficam no cache do navegador (ver app/core/cabecalhos.py)
app.middleware("http")(sem_cache_em_dados)
# limite geral por conta em todas as rotas (ver app/core/rate_limit.py);
# fica DENTRO da protecao de navegador, entao o 429 tambem sai com os
# cabecalhos de protecao, e dentro do registro de seguranca (limite_excedido)
app.middleware("http")(limite_geral)
# registrado por ULTIMO = roda PRIMEIRO: confere a origem dos pedidos que
# alteram dados e poe os cabecalhos de protecao em todas as respostas,
# inclusive nas de erro (ver app/core/cabecalhos.py)
app.middleware("http")(protecao_de_navegador)
# registrado por ULTIMO de todos = roda PRIMEIRO: guarda ip/rota do pedido para
# a auditoria e registra acesso negado, excesso, origem recusada, dado
# recusado e erro inesperado (ver app/core/registro_seguranca.py)
app.middleware("http")(registrar_eventos_de_seguranca)

# Arquivos enviados pelos usuarios (hoje so fotos de perfil - ver
# POST /users/me/avatar). Sem autenticacao: sao imagens publicas por
# natureza (avatar), servidas diretamente por caminho/nome unico.
_DIRETORIO_UPLOADS = os.path.join(os.path.dirname(__file__), "..", "uploads")
os.makedirs(os.path.join(_DIRETORIO_UPLOADS, "avatars"), exist_ok=True)
app.mount("/uploads", StaticFiles(directory=_DIRETORIO_UPLOADS), name="uploads")

app.include_router(auth_router)
app.include_router(termo_ciencia_router)
app.include_router(termos_uso_router)
app.include_router(mfa_router)
app.include_router(search_router)
app.include_router(planos_router)
app.include_router(prancha_router)
app.include_router(admin_router)
app.include_router(users_router)
app.include_router(images_router)
app.include_router(curation_router)
app.include_router(saved_images_router)
app.include_router(anotacoes_router)
app.include_router(compartilhamentos_router)
app.include_router(vocabulario_router)
app.include_router(vocabulario_ligacao_router)
app.include_router(anatomia_router)
app.include_router(descritores_router)  # 29/11/2026: ficha de cada achado no '?'
app.include_router(voz_router)
app.include_router(router_macros)
app.include_router(router_frases)
app.include_router(visualizador_router)
app.include_router(integracoes_router)
app.include_router(segmentacoes_router)
app.include_router(segmentacoes_pessoais_router)
app.include_router(segmentacoes_escudo_router)
app.include_router(sugestoes_router)
app.include_router(envios_router)
app.include_router(dados_paciente_router)  # 29/11/2026: dados do paciente (ponto 14)
app.include_router(grupos_router)
app.include_router(grupos_aula_router)
app.include_router(aparelhos_router)
app.include_router(anexos_curadoria_router)
app.include_router(anexos_pesquisa_router)
app.include_router(reconstrucao_router)
app.include_router(pasta_router)  # 01/12/2026: pasta do usuario (Estacao)
app.include_router(desafio_router)
app.include_router(instituicoes_router)
app.include_router(convites_router)  # 05/12/2026: convite com prazo para quem nao tem cadastro
app.include_router(momentos_router)  # 05/12/2026: melhores momentos da Estacao
app.include_router(aulas_router)  # 05/12/2026: aula guiada e exercicio da tomografia
app.include_router(calibracao_router)  # 06/12/2026: calibracao das medidas pelo curador (BUG-02/16)
app.include_router(medidas_guardadas_router)  # 23/12/2026: medidas da Estacao, por pessoa e serie (RDX-036)
# o servidor usa a calibracao do curador nas contas da tomografia
fonte_tomografia.buscar_calibracao = mm_por_pixel_da_serie
fonte_tomografia.escala_conferida = escala_conferida
fonte_tomografia.gerada_na_escala_atual = gerada_na_escala_atual

@app.get("/health")
async def health():
    return {"status": "ok", "service": "radix-api"}

def _pedido_interno(request: Request) -> bool:
    """Saude detalhada (banco, migracoes, Orthanc) e so para uso interno
    (ASVS 13.4.5). Antes so o Caddy escondia estas rotas; no modo tunel
    (Cloudflare) nao ha Caddy e qualquer visitante via o estado do banco
    (avaliacao no endereco publico, 13/12/2026). Fora de producao, liberado.
    Em producao: pedidos vindos deste computador ou da rede interna do
    Docker (o IP do visitante vem da Cloudflare - SEGURANCA.md 3.1.1), ou de
    administrador/suporte logado (paineis). Os demais recebem 404."""
    if settings.ENVIRONMENT != "production":
        return True
    try:
        ip = ipaddress.ip_address(request.client.host if request.client else "")
    except ValueError:
        return False
    return ip.is_loopback or ip.is_private


def _administracao_logada(request: Request) -> bool:
    """Administrador ou suporte logado: os paineis Administrativo e Integracoes
    mostram a saude do banco e do Orthanc (o navegador manda o cookie)."""
    from app.modules.auth import obter_usuario_atual
    from app.core.sessao import NOME_COOKIE_TOKEN
    from app.modules.users import UserRole

    token = request.cookies.get(NOME_COOKIE_TOKEN)
    if not token:
        return False
    db = SessionLocal()
    try:
        usuario = obter_usuario_atual(request, token, db)
        return usuario.perfil in (UserRole.administrador, UserRole.suporte)
    except HTTPException:
        return False
    finally:
        db.close()


def _so_interno(request: Request) -> None:
    if not (_pedido_interno(request) or _administracao_logada(request)):
        raise HTTPException(status_code=404, detail="Not Found")


# RDX-169: banco travado aceita a conexao e nunca responde. Sem limite, o vigia via "nao respondeu",
# como se o site inteiro tivesse caido. Conferencias em fios proprios, no maximo 2: as que ficarem
# presas nao ocupam os fios que atendem as pessoas.
SAUDE_GERAL_LIMITE_S = 8  # menos que os 20 s que o vigia espera
_conferencias_de_saude = concurrent.futures.ThreadPoolExecutor(max_workers=2, thread_name_prefix="saude")


def _conferir_banco_e_imagens() -> None:
    with SessionLocal() as db:
        db.execute(text("SELECT 1"))
    orthanc_client.conferir_no_ar()


@app.get("/health/geral")
@limiter.limit("20/minute")
def health_geral(request: Request, response: Response):
    """RDX-076: para o vigia de fora (auditoria/scripts/vigiar_site.py). Diz so se o sistema esta
    inteiro (200) ou nao (503). QUAL parte parou fica no registro do servidor e nos paineis:
    ao visitante nao se conta (ASVS 13.4.5)."""
    try:
        conferencia = _conferencias_de_saude.submit(_conferir_banco_e_imagens)
        try:
            conferencia.result(timeout=SAUDE_GERAL_LIMITE_S)
        finally:
            conferencia.cancel()  # a que ainda esperava a vez nao precisa mais rodar
    except Exception:
        logger.exception("Saude geral: o banco ou o servidor de imagens nao respondeu.")
        response.status_code = 503
        return {"status": "erro"}
    return {"status": "ok"}


@app.get("/health/database")
async def health_database(request: Request):
    _so_interno(request)
    try:
        db = SessionLocal()
        try:
            db.execute(text("SELECT 1"))
            from app.core.migracoes import estado_das_migracoes
            migracao_pendente = estado_das_migracoes(db)["pendente"]
        finally:
            db.close()
        return {"status": "ok", "database": "conectado", "migracao_pendente": migracao_pendente}
    except Exception:
        logger.exception("Falha na checagem de saude do banco de dados.")
        return {"status": "erro", "database": "indisponivel"}

@app.get("/health/orthanc")
async def health_orthanc(request: Request):
    _so_interno(request)
    try:
        orthanc_client.listar_instancias()
        return {"status": "ok", "orthanc": "conectado"}
    except Exception:
        logger.exception("Falha na checagem de saude do Orthanc.")
        return {"status": "erro", "orthanc": "indisponivel"}