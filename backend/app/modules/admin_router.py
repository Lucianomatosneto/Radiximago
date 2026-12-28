"""
Roteador Administrativo - Fase 6 (backend).

Endpoints (somente administrador):
- GET /admin/stats       -> indicadores para o dashboard
- GET /admin/audit-logs  -> consulta da auditoria (com filtros)
- GET /admin/settings    -> configuracoes NAO sensiveis do backend

Fornece a "materia-prima" numerica para os paineis do frontend.
"""

from typing import Optional
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import and_, text, func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.modules.auth import exigir_perfis, PERFIS_ADMIN, PERFIS_CURADORIA
from app.modules.users import User, UserRole
from app.modules.orthanc_references import DestinoImagem, OrthancReference, filtro_exame_unico, no_acervo
from app.modules.audit_logs import AuditLog
from app.modules.curations import Curation, CurationReview, StatusCuradoria, StatusRevisao, so_fichas_ativas

from app.core.migracoes import estado_das_migracoes  # noqa: E402

router = APIRouter(prefix="/admin", tags=["Administracao"])


def _fichas_do_acervo(consulta):
    """
    30/11/2026 (relatorio, ponto 25 - 2a parte): fichas que entram nos
    indicadores = fichas de imagens ATIVAS do ACERVO (destino "fila"). O
    professor pode deixar ficha-sugestao numa imagem que guardou so para si
    (destino "pessoal"); essas fichas nao sao do acervo e inflavam "Fichas
    por status" e o total de fichas.
    """
    return so_fichas_ativas(consulta).filter(OrthancReference.destino == DestinoImagem.FILA.value)


def _contar_por_achado(db) -> dict:
    """Fichas APROVADAS por achado (alteracoes observadas). Soma pode passar
    do total de fichas. 29/11/2026 (ponto 25): so o acervo curado - antes
    contava tambem fichas so abertas/em analise (rascunhos)."""
    achado = func.unnest(Curation.alteracoes_observadas).label("achado")
    linhas = (
        _fichas_do_acervo(db.query(achado, func.count(Curation.id)))
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .group_by("achado").all()
    )
    contagem = {valor: total for valor, total in linhas if valor}
    sem = (
        _fichas_do_acervo(db.query(func.count(Curation.id)))
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter((Curation.alteracoes_observadas.is_(None)) | (func.cardinality(Curation.alteracoes_observadas) == 0))
        .scalar()
    )
    if sem:
        contagem["sem_alteracoes"] = sem
    return contagem


def _falhas_email(db) -> dict:
    desde = datetime.now(timezone.utc) - timedelta(days=7)
    consulta = db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.criado_em >= desde)
    ultima = consulta.order_by(AuditLog.id.desc()).first()
    return {
        "falhas_email_7d": consulta.count(),
        "ultima_falha_email": {
            "quando": ultima.criado_em.isoformat() if ultima.criado_em else None,
            "detalhes": ultima.detalhes,
        } if ultima else None,
    }


def _contar_por(db, coluna):
    """Conta fichas de curadoria agrupadas por uma coluna. Retorna dict {valor: total}."""
    linhas = (
        _fichas_do_acervo(db.query(coluna, func.count(Curation.id)))
        .group_by(coluna)
        .all()
    )
    return {(valor if valor is not None else "nao_informado"): total for valor, total in linhas}


# 29/11/2026 (relatorio de auditoria, ponto 25): CRITERIO DE CONTAGEM de
# "Curadorias por curador". Antes contava TODA ficha com curador, em qualquer
# situacao - e, desde 23/11/2026, abrir uma imagem ja cria a ficha: cada
# imagem so aberta, descartada ou ainda em analise virava "curadoria" (ex.:
# 1 curadoria real e o painel mostrando 6 e 27). Agora conta so a curadoria
# CONCLUIDA (ficha APROVADA), de imagem ativa, feita por usuario REAL - os de
# demonstracao (e-mail @radiximago.example.com, ver
# scripts/limpar_dados_demo.py) ficam fora dos indicadores. O detalhe por
# situacao (aberta, em analise, descartada...) continua para o administrador.
DOMINIO_DEMO = "@radiximago.example.com"


def _curadorias_concluidas_por_curador(db) -> dict[str, int]:
    linhas = (
        _fichas_do_acervo(db.query(Curation.curador_id, func.count(Curation.id)))
        .join(User, User.id == Curation.curador_id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(~func.lower(User.email).endswith(DOMINIO_DEMO))
        .group_by(Curation.curador_id)
        .all()
    )
    return {str(curador_id): total for curador_id, total in linhas}


def _contar_aprovadas_por(db, coluna):
    """Como _contar_por, so com fichas APROVADAS (o acervo curado) - 29/11/2026
    (ponto 25): tipo de exame e qualidade tecnica descrevem o acervo; antes
    somavam tambem fichas so abertas ou em analise."""
    linhas = (
        _fichas_do_acervo(db.query(coluna, func.count(Curation.id)))
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .group_by(coluna)
        .all()
    )
    return {(valor if valor is not None else "nao_informado"): total for valor, total in linhas}


def _ranking_sem_nomes(por_curador: dict[str, int], meu_id: int | None = None) -> tuple[dict[str, int], str | None]:
    """Troca o numero de cadastro de cada curador pela POSICAO no ranking
    ("curador_1" = quem mais curou). Empate: a ordem entre os empatados nao
    revela nada (so a contagem aparece). "nao_informado" continua igual.
    Devolve tambem a posicao de quem esta logado (22/11/2026: o curador ve o
    proprio nome na linha dele), ou None se ele nao tem fichas."""
    identificados = sorted(
        ((chave, total) for chave, total in por_curador.items() if chave != "nao_informado"),
        key=lambda item: (-item[1], int(item[0])),
    )
    ranking: dict[str, int] = {}
    minha_chave = None
    for posicao, (chave, total) in enumerate(identificados, start=1):
        ranking[f"curador_{posicao}"] = total
        if meu_id is not None and chave == str(meu_id):
            minha_chave = f"curador_{posicao}"
    if "nao_informado" in por_curador:
        ranking["nao_informado"] = por_curador["nao_informado"]
    return ranking, minha_chave


def _detalhe_por_curador(db) -> dict[str, dict[str, int]]:
    """Fichas de CADA curador por situacao (so para o administrador -
    pedido do video, 22/11/2026)."""
    detalhe: dict[str, dict[str, int]] = {}
    linhas = (
        _fichas_do_acervo(db.query(Curation.curador_id, Curation.status, func.count(Curation.id)))
        .join(User, User.id == Curation.curador_id)
        .filter(~func.lower(User.email).endswith(DOMINIO_DEMO))
        .group_by(Curation.curador_id, Curation.status)
        .all()
    )
    for curador_id, status, total in linhas:
        detalhe.setdefault(str(curador_id), {})[status] = total
    return detalhe


# Situacoes de uma imagem ATIVA, sem sobreposicao: cada imagem cai em
# exatamente UMA delas, entao a soma de todas = total de imagens ativas.
SITUACOES_IMAGEM = ("sem_ficha", "pendente", "em_analise", "segunda_opiniao", "aprovada", "descartada", "baixa_qualidade",
                    "arquivada")

# Pedido de segunda opiniao EM ABERTO: solicitado, ou ja respondido pelo
# revisor mas ainda sem a decisao final de quem pediu.
PEDIDO_EM_ABERTO = (StatusRevisao.SOLICITADA.value, StatusRevisao.RESPONDIDA.value)


def contar_pedidos_segunda_opiniao(db: Session) -> dict:
    """PEDIDOS de segunda opiniao em aberto, das imagens ativas do acervo
    (decisao D12 do responsavel, 07/12/2026; reconferencia de 06/12, N-10).

    NAO e a mesma conta de por_situacao["segunda_opiniao"], que conta as
    IMAGENS nessa situacao. Desde 22/11/2026 uma ficha APROVADA pode receber
    pedido de segunda opiniao e continua aprovada (e na Pesquisa) enquanto a
    revisao acontece: o pedido existe e a situacao da imagem nao muda. O
    painel mostrava "Aguardando segunda opiniao: 0" com 3 pedidos em aberto.

    - abertos: todos os pedidos em aberto;
    - em_aprovadas: quantos deles sao de imagens que continuam aprovadas.
    No maximo um pedido em aberto por ficha (regra da tabela), entao cada
    pedido corresponde a uma imagem. Nao entra na soma das situacoes.
    """
    linhas = (
        _fichas_do_acervo(
            db.query(Curation.status, func.count(CurationReview.id))
            .select_from(CurationReview)
            .join(Curation, Curation.id == CurationReview.curation_id)
        )
        .filter(CurationReview.status.in_(PEDIDO_EM_ABERTO))
        .group_by(Curation.status)
        .all()
    )
    por_status = {status: total for status, total in linhas}
    return {
        "abertos": sum(por_status.values()),
        "em_aprovadas": por_status.get(StatusCuradoria.APROVADA.value, 0),
    }


def contar_imagens_por_situacao(db: Session) -> dict:
    """CONTAGEM UNICA de imagens, usada por todos os paineis (Inicio, Painel
    administrativo, Relatorios) para que os numeros sempre batam:

    - conta IMAGENS ativas (orthanc_references.ativo), nao fichas;
    - imagem sem ficha = "sem_ficha" (esta na fila da Curadoria);
    - "aguardando_curadoria" = sem_ficha + pendente + em_analise;
    - total = soma de todas as situacoes (conferido aqui mesmo);
    - imagens desativadas ficam fora do total e sao informadas a parte.
    Cada imagem tem no maximo uma ficha (regra garantida ao criar a ficha).
    """
    linhas = (
        db.query(Curation.status, func.count(OrthancReference.id))
        .select_from(OrthancReference)
        .outerjoin(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(OrthancReference.ativo.is_(True))
        # 29/11/2026 (relatorio, ponto 25): so o ACERVO (destino "fila"). As
        # imagens "so para mim" e "em analise" dos estudantes nao sao do
        # acervo e inflavam o total e o "aguardando curadoria"; vao a parte.
        .filter(OrthancReference.destino == DestinoImagem.FILA.value)
        # tomografia (18/11/2026): um exame conta UMA vez, nao um por corte
        .filter(filtro_exame_unico(no_acervo))
        .group_by(Curation.status)
        .all()
    )
    por_situacao = {s: 0 for s in SITUACOES_IMAGEM}
    for status, total in linhas:
        chave = status if status is not None else "sem_ficha"
        por_situacao[chave] = por_situacao.get(chave, 0) + total
    total = sum(por_situacao.values())
    desativadas = (db.query(func.count(OrthancReference.id))
                   .filter(OrthancReference.ativo.is_(False),
                           filtro_exame_unico(lambda c: c.ativo.is_(False))).scalar() or 0)
    fora_do_acervo = (db.query(func.count(OrthancReference.id))
                      .filter(OrthancReference.ativo.is_(True),
                              OrthancReference.destino != DestinoImagem.FILA.value,
                              filtro_exame_unico(lambda c: and_(
                                  c.ativo.is_(True), c.destino != DestinoImagem.FILA.value))).scalar() or 0)
    return {
        "total": total,
        "aguardando_curadoria": por_situacao["sem_ficha"] + por_situacao["pendente"] + por_situacao["em_analise"],
        "por_situacao": por_situacao,
        "desativadas": desativadas,
        # envios pessoais e em analise (estudantes), ativos, fora do acervo
        "fora_do_acervo": fora_do_acervo,
        # pedidos de segunda opiniao em aberto (D12): informacao A PARTE, nao
        # entra no total - imagem aprovada com pedido continua "aprovada"
        "segunda_opiniao_pedidos": contar_pedidos_segunda_opiniao(db),
    }


@router.get("/stats")
def obter_indicadores(
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """
    Indicadores gerais para o dashboard administrativo e para a tela de
    Relatórios. Sao contagens agregadas (sem PII individual), por isso
    tambem liberado pra curador - nao so admin/suporte. Os NOMES dos
    curadores (ranking e atividade recente) so vao para o administrador.
    """
    imagens = contar_imagens_por_situacao(db)
    total_imagens = imagens["total"]
    total_fichas = _fichas_do_acervo(db.query(func.count(Curation.id))).scalar()
    # 29/11/2026 (ponto 25): contas excluidas e de DEMONSTRACAO fora dos
    # numeros de usuarios (eram contadas como pessoas reais)
    def _contas_reais():
        return (db.query(func.count(User.id))
                .filter(User.excluido.is_(False), ~func.lower(User.email).endswith(DOMINIO_DEMO)))
    usuarios_ativos = _contas_reais().filter(User.ativo == True, User.bloqueado == False).scalar()
    usuarios_bloqueados = _contas_reais().filter(User.bloqueado == True).scalar()
    alunos_ativos = (
        _contas_reais()
        .filter(User.perfil == UserRole.estudante, User.ativo == True, User.bloqueado == False)
        .scalar()
    )
    # mesmos numeros da contagem unica (imagens ativas) - antes vinham de
    # consultas separadas sobre fichas e nao batiam com o total
    aguardando_laudo = imagens["aguardando_curadoria"]
    divergencias_abertas = imagens["por_situacao"]["segunda_opiniao"]

    # Atividade recente: ultimas fichas movimentadas. Sem dado de paciente
    # (removido na ingestao, conforme LGPD) - mostra o que de fato existe:
    # tipo de exame, curador responsavel, status e data da ultima mudanca.
    atividade_recente = (
        _fichas_do_acervo(db.query(Curation, User.nome))
        .outerjoin(User, Curation.curador_id == User.id)
        .order_by(func.coalesce(Curation.atualizado_em, Curation.criado_em).desc())
        .limit(8)
        .all()
    )

    por_curador = _curadorias_concluidas_por_curador(db)
    # 18/11/2026 (decisao do Luciano): so o ADMINISTRADOR ve quem e quem.
    # Curador e suporte recebem so a POSICAO ("curador_1" = quem mais curou)
    # e o numero de curadorias - sem nome, numero de cadastro ou instituicao.
    eh_admin = usuario.perfil == UserRole.administrador
    nomes_curadores: dict[str, str] = {}
    minha_chave: str | None = None
    por_curador_detalhe: dict[str, dict[str, int]] = {}
    if eh_admin:
        nomes_curadores = {
            str(uid): nome
            for uid, nome in db.query(User.id, User.nome).filter(
                User.id.in_([int(k) for k in por_curador if k != "nao_informado"])
            )
        }
        por_curador_detalhe = _detalhe_por_curador(db)
    else:
        # 22/11/2026 (pedido do video): os colegas continuam so pela posicao,
        # mas a linha de quem esta logado vem com o PROPRIO nome
        por_curador, minha_chave = _ranking_sem_nomes(por_curador, usuario.id)
        if minha_chave:
            nomes_curadores = {minha_chave: usuario.nome}
    return {
        # total de imagens ATIVAS = soma exata de imagens.por_situacao
        "total_imagens_orthanc": total_imagens,
        "imagens": imagens,
        "total_fichas_curadoria": total_fichas,
        "usuarios_ativos": usuarios_ativos,
        "usuarios_bloqueados": usuarios_bloqueados,
        "alunos_ativos": alunos_ativos,
        "aguardando_laudo": aguardando_laudo,
        "divergencias_abertas": divergencias_abertas,
        "atividade_recente": [
            {
                "id": ficha.id,
                "tipo_radiografia": ficha.tipo_radiografia,
                "curador_nome": curador_nome if eh_admin else None,
                "status": ficha.status,
                "data": (ficha.atualizado_em or ficha.criado_em),
            }
            for ficha, curador_nome in atividade_recente
        ],
        "por_status": _contar_por(db, Curation.status),
        "por_tipo_radiografia": _contar_aprovadas_por(db, Curation.tipo_radiografia),
        # 01/11/2026: por ACHADO a partir das alteracoes observadas (o que o
        # curador marca hoje) - o antigo "achado principal" ficou vazio desde a
        # ficha com varios achados. Uma ficha com 3 achados conta nos 3; ficha
        # sem nenhum conta em "sem_alteracoes".
        "por_achado": _contar_por_achado(db),
        # "Dificuldade" saiu do relatorio: nao existe campo na Curadoria para
        # preenche-la (decisao de 01/11/2026 - docs/REGRAS_DE_NEGOCIO.md).
        "por_qualidade_tecnica": _contar_aprovadas_por(db, Curation.qualidade_tecnica),
        "por_curador": por_curador,
        # 01/11/2026 (A2): saude do sistema para o Painel administrativo
        "erros_24h": db.query(func.count(AuditLog.id)).filter(
            AuditLog.acao == "erro_inesperado",
            AuditLog.criado_em >= datetime.now(timezone.utc) - timedelta(hours=24),
        ).scalar() or 0,
        "migracao_pendente": estado_das_migracoes(db)["pendente"],
        # M4: falhas de envio de e-mail nos ultimos 7 dias (e a mais recente)
        **_falhas_email(db),
        # nomes de quem aparece em "Fichas por curador" - SO para o
        # administrador (18/11/2026); para os demais, vazio
        "nomes_curadores": nomes_curadores,
        # posicao de quem esta logado em por_curador (so para quem nao e
        # administrador; None se nao tem fichas)
        "minha_chave": minha_chave,
        # cada curador por situacao - SO para o administrador
        "por_curador_detalhe": por_curador_detalhe,
    }


@router.get("/audit-logs")
def consultar_auditoria(
    usuario_id: Optional[int] = Query(None, description="Filtrar por id de usuario"),
    acao: Optional[str] = Query(None, max_length=60, description="Filtrar por acao (ex.: aprovacao)"),
    resultado: Optional[str] = Query(None, max_length=20, description="sucesso, negado ou erro"),
    data_de: Optional[datetime] = Query(None, description="A partir desta data/hora (ISO)"),
    data_ate: Optional[datetime] = Query(None, description="Ate esta data/hora (ISO)"),
    agrupar: bool = Query(False, description="Juntar registros IGUAIS no mesmo segundo (mostra quantas vezes)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    """
    Consulta os registros de auditoria com filtros opcionais.
    Base para a tela de auditoria (Bloco 4, Tela 12).
    `agrupar` (01/11/2026, M3): uma pagina que dispara 7 "acesso negado" no
    mesmo segundo vira UMA linha com "7 vezes" - so na leitura; os registros
    continuam todos gravados.
    """
    if agrupar:
        return _auditoria_agrupada(db, usuario_id, acao, resultado, data_de, data_ate, skip, limit)
    consulta = db.query(AuditLog)

    if usuario_id is not None:
        consulta = consulta.filter(AuditLog.usuario_id == usuario_id)
    if acao is not None:
        consulta = consulta.filter(AuditLog.acao == acao)
    if resultado is not None:
        consulta = consulta.filter(AuditLog.resultado == resultado)
    if data_de is not None:
        consulta = consulta.filter(AuditLog.criado_em >= data_de)
    if data_ate is not None:
        consulta = consulta.filter(AuditLog.criado_em <= data_ate)

    consulta = consulta.order_by(AuditLog.id.desc())
    total = consulta.count()
    registros = consulta.offset(skip).limit(limit).all()

    itens = [
        {
            "id": r.id,
            "usuario_id": r.usuario_id,
            "acao": r.acao,
            "entidade": r.entidade,
            "entidade_id": r.entidade_id,
            "resultado": r.resultado,
            "detalhes": r.detalhes,
            "criado_em": r.criado_em.isoformat() if r.criado_em else None,
            "ip": r.ip,
            "rota": r.rota,
        }
        for r in registros
    ]

    return {
        "total": total,
        "skip": skip,
        "limit": limit,
        "quantidade_retornada": len(itens),
        "itens": itens,
    }


def _auditoria_agrupada(db, usuario_id, acao, resultado, data_de, data_ate, skip, limit) -> dict:
    segundo = func.date_trunc("second", AuditLog.criado_em).label("segundo")
    campos = (AuditLog.usuario_id, AuditLog.acao, AuditLog.entidade, AuditLog.entidade_id,
              AuditLog.resultado, AuditLog.detalhes, AuditLog.rota)
    consulta = db.query(
        func.max(AuditLog.id).label("id"), *campos, segundo,
        func.count(AuditLog.id).label("vezes"), func.max(AuditLog.ip).label("ip"),
        func.max(AuditLog.criado_em).label("criado_em"),
    )
    if usuario_id is not None:
        consulta = consulta.filter(AuditLog.usuario_id == usuario_id)
    if acao is not None:
        consulta = consulta.filter(AuditLog.acao == acao)
    if resultado is not None:
        consulta = consulta.filter(AuditLog.resultado == resultado)
    if data_de is not None:
        consulta = consulta.filter(AuditLog.criado_em >= data_de)
    if data_ate is not None:
        consulta = consulta.filter(AuditLog.criado_em <= data_ate)
    consulta = consulta.group_by(*campos, segundo)
    total = consulta.count()
    linhas = consulta.order_by(func.max(AuditLog.id).desc()).offset(skip).limit(limit).all()
    itens = [
        {
            "id": l.id, "usuario_id": l.usuario_id, "acao": l.acao, "entidade": l.entidade,
            "entidade_id": l.entidade_id, "resultado": l.resultado, "detalhes": l.detalhes,
            "criado_em": l.criado_em.isoformat() if l.criado_em else None,
            "ip": l.ip, "rota": l.rota, "vezes": l.vezes,
        }
        for l in linhas
    ]
    return {"total": total, "skip": skip, "limit": limit, "quantidade_retornada": len(itens), "itens": itens}


@router.get("/audit-logs/acoes")
def acoes_registradas(
    db: Session = Depends(get_db),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
):
    """Todas as acoes que existem no registro, com quantas vezes cada uma
    aparece - o filtro da tela fica sempre completo (M3, 01/11/2026)."""
    linhas = db.query(AuditLog.acao, func.count(AuditLog.id)).group_by(AuditLog.acao).all()
    return {"acoes": {acao: total for acao, total in linhas}}


JANELA_ORDEM_CONCORRENTE = 20  # quantos registros antes/depois procurar o elo


@router.get("/audit-logs/integridade/ultima")
def ultima_verificacao_integridade(
    db: Session = Depends(get_db),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
):
    """Resultado da ULTIMA verificacao (sem refazer a conta nem gravar nada):
    usado pelo aviso da Auditoria e do Painel administrativo (01/11/2026)."""
    ultima = (
        db.query(AuditLog)
        .filter(AuditLog.acao == "verificacao_integridade_auditoria")
        .order_by(AuditLog.id.desc())
        .first()
    )
    if not ultima:
        return {"verificado_em": None}
    numeros = dict(par.split("=", 1) for par in (ultima.detalhes or "").split() if "=" in par)
    return {
        "verificado_em": ultima.criado_em.isoformat() if ultima.criado_em else None,
        "integro": ultima.resultado == "sucesso",
        "registros_conferidos": int(numeros.get("conferidos", 0)),
        "quantidade_com_problema": int(numeros.get("problemas", 0)),
        "quantidade_ordem_concorrente": int(numeros.get("ordem_concorrente", 0)),
        "primeiro_problema_id": int(numeros["primeiro"]) if numeros.get("primeiro", "").isdigit() else None,
    }


@router.get("/audit-logs/integridade")
def verificar_integridade_auditoria(
    a_partir_de_id: Optional[int] = Query(None, ge=1, description="Conferir so a partir deste registro (padrao: todos)"),
    db: Session = Depends(get_db),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
):
    """
    Confere o lacre encadeado de TODOS os registros de auditoria (OWASP ASVS
    16.4.2). Cada registro tem um resumo SHA-256 do proprio conteudo somado
    ao lacre do registro anterior: se alguem alterar ou apagar um registro
    antigo direto no banco, a corrente quebra dali em diante.
    Resposta: integro (sim/nao), quantos foram conferidos e o primeiro
    registro com problema.
    """
    linhas = db.execute(text("""
        SELECT id, lacre,
               radix_lacre_auditoria(lag(lacre) OVER (ORDER BY id), a) AS esperado
        FROM audit_logs a WHERE id >= :inicio ORDER BY id
    """), {"inicio": a_partir_de_id or 0}).all()
    # o registro mais antigo que ainda existe serve de ancora (os anteriores
    # podem ter sido apagados legitimamente ao vencer o prazo de guarda)
    fora_da_ordem = [l.id for i, l in enumerate(linhas) if i > 0 and l.lacre and l.lacre != l.esperado]
    sem_lacre = [l.id for l in linhas if not l.lacre]
    # 01/11/2026 (auditoria do administrador, A1): antes da migracao
    # f5d1b3a7c9e2, dois registros gravados AO MESMO TEMPO podiam entrar na
    # corrente fora da ordem dos numeros. Nesses casos o elo continua
    # conferivel: o lacre bate com o de um vizinho proximo. Conteudo alterado
    # ou registro apagado NAO bate com nenhum vizinho - continua problema.
    ordem_concorrente: list[int] = []
    problemas: list[int] = []
    for rid in fora_da_ordem:
        confere = db.execute(text("""
            SELECT EXISTS (
              SELECT 1 FROM audit_logs c
              WHERE c.id BETWEEN :id - :janela AND :id + :janela AND c.id <> :id
                AND radix_lacre_auditoria(c.lacre, a) = a.lacre
            ) FROM audit_logs a WHERE a.id = :id
        """), {"id": rid, "janela": JANELA_ORDEM_CONCORRENTE}).scalar()
        (ordem_concorrente if confere else problemas).append(rid)
    problemas += sem_lacre
    integro = not problemas
    db.add(AuditLog(
        usuario_id=usuario.id, acao="verificacao_integridade_auditoria", entidade="audit_log",
        # problema achado pela verificacao e ALERTA, nao erro do servidor
        # (reteste do administrador, 01/11/2026)
        resultado="sucesso" if integro else "alerta",
        detalhes=(f"conferidos={len(linhas)} problemas={len(problemas)} "
                  f"ordem_concorrente={len(ordem_concorrente)}"
                  + (f" primeiro={problemas[0]}" if problemas else "")),
    ))
    db.commit()
    return {
        "integro": integro,
        "registros_conferidos": len(linhas),
        "primeiro_problema_id": problemas[0] if problemas else None,
        "quantidade_com_problema": len(problemas),
        # elos gravados fora de ordem por pedidos simultaneos (antes da
        # correcao): conferidos com o vizinho, conteudo intacto
        "quantidade_ordem_concorrente": len(ordem_concorrente),
        "ids_ordem_concorrente": ordem_concorrente[:50],
        "verificado_em": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/sessoes/encerrar-todas")
def encerrar_sessoes_de_todos(
    request: Request,
    db: Session = Depends(get_db),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
):
    """
    Encerra os acessos de TODOS os usuarios, menos o do proprio
    administrador neste navegador (OWASP ASVS 7.4.5) - ex.: incidente de
    seguranca. Todos precisam entrar de novo.
    """
    from app.modules.sessoes import SessaoUsuario
    from datetime import datetime, timezone

    consulta = db.query(SessaoUsuario).filter(SessaoUsuario.encerrada_em.is_(None))
    atual = getattr(request.state, "sessao_jti", None)
    if atual:
        consulta = consulta.filter(SessaoUsuario.id != atual)
    fechadas = consulta.update(
        {SessaoUsuario.encerrada_em: datetime.now(timezone.utc), SessaoUsuario.motivo_encerramento: "administrador_todas"},
        synchronize_session=False,
    )
    db.add(AuditLog(
        usuario_id=usuario.id, acao="encerramento_sessoes_de_todos", entidade="sessao",
        resultado="sucesso", detalhes=f"Sessoes encerradas: {fechadas}.",
    ))
    db.commit()
    return {"encerradas": fechadas}


@router.get("/settings")
def obter_configuracoes(
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
):
    """
    Configuracoes NAO sensiveis do backend, para a tela de Configuracoes.

    NUNCA inclui aqui: DATABASE_URL, JWT_SECRET_KEY, ORTHANC_USERNAME ou
    ORTHANC_PASSWORD - essas continuam apenas no ambiente do servidor.
    """
    return {
        "orthanc_url": settings.ORTHANC_URL,
        "dicomweb_url": settings.DICOMWEB_URL,
        "ohif_base_url": settings.OHIF_BASE_URL,
        "max_upload_size_mb": settings.MAX_UPLOAD_SIZE_MB,
        "environment": settings.ENVIRONMENT,
        "jwt_algorithm": settings.JWT_ALGORITHM,
        "jwt_expire_minutes": settings.JWT_EXPIRE_MINUTES,
    }