"""
Roteador de Pesquisa - Fase 5.

Endpoint:
- GET /search  -> lista as imagens APROVADAS (curadas e liberadas), com filtros.

Regra de ouro (Bloco 4): so retorna imagens com status 'aprovada'.
Acesso: qualquer usuario logado (a pesquisa so expoe o que ja foi liberado).
"""

import io
import logging
import zipfile
from typing import Annotated, List, Literal, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, any_, exists, func, literal, or_, text
from sqlalchemy.orm import Session

from app.core.database import devolver_conexao, get_db
from app.core.cabecalhos import disposicao_de_arquivo
from app.core.config import settings
from app.core.email import enviar_email_imagem_pesquisa, enviar_email_imagens_pesquisa_lote
from app.core.rate_limit import (
    LIMITE_DOWNLOAD_ZIP,
    LIMITE_EMAIL_IMAGEM,
    LIMITE_EMAIL_LOTE,
    MAX_CORTES_ZIP_PNG,
    MAX_IMAGENS_EMAIL_LOTE,
    VagaDeTrabalhoPesado,
    limiter,
)
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA_ESCRITA, exigir_perfis, obter_usuario_atual
from app.modules.planos import registrar_download, verificar_cota_download
from app.modules.tentar_email import exigir_email
from app.modules.users import User, perfil_texto
from app.modules.orthanc_references import OrthancReference, OrigemImagem, contar_cortes
from app.modules import orthanc_client
from app.modules.marcacoes_imagem import desenhar_marcacoes_na_imagem
from app.modules.segmentacoes import contar_por_ficha
from app.modules.curations import (
    Curation,
    TipoRadiografia,
    Genero,
    AchadoPrincipal,
    QualidadeTecnica,
    Dificuldade,
    StatusCuradoria,
    DENTES_FDI,
    Denticao,
    SituacaoDente,
    EstruturaExtradental,
)
from app.modules.achados import ORIGEM_CURADOR, Achado, ErroTecnico, TipoAchado, RegiaoAnatomica, TipoErroTecnico, erros_por_ficha

from app.modules.busca_texto import condicao_busca_texto, condicao_termo
from app.modules.terminologia.busca import explicacao_da_busca
from app.modules.busca_identificador import condicao_identificador
from app.modules.busca_termos import GRUPOS_ACHADO, MAX_CARACTERES_TOKEN, MAX_TERMOS_BUSCA, avisos_dos_termos, condicao_grupo, condicao_regiao, condicao_regiao_confirmada, condicao_token

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/search", tags=["Pesquisa"])

# Faixas de dentes (FDI) por arcada e por lado, para os filtros derivados.
# Desde 23/11/2026 inclui os deciduos (quadrantes 5-8: 5 e 6 em cima,
# 5 e 8 a direita).
DENTES_SUPERIORES = list(range(11, 29)) + list(range(51, 66))   # 11-28 e 51-65
DENTES_INFERIORES = list(range(31, 49)) + list(range(71, 86))   # 31-48 e 71-85
DENTES_DIREITA = list(range(11, 19)) + list(range(41, 49)) + list(range(51, 56)) + list(range(81, 86))   # quadrantes 1, 4, 5 e 8
DENTES_ESQUERDA = list(range(21, 29)) + list(range(31, 39)) + list(range(61, 66)) + list(range(71, 76))  # quadrantes 2, 3, 6 e 7

# Quadrante (FDI) - mesmo principio de arcada/lado acima: SO existe como
# faixa calculada em tempo de consulta, nunca como coluna persistida (Fase
# 4, secao 6/62 - "quadrante e somente conceito de interface"). Reaproveita
# a mesma logica ja usada no frontend (frontend/src/lib/dentesFdi.ts,
# dentesDoQuadrante) so que do lado do banco, pra permitir "Quadrante 4,
# nenhum dente especifico marcado" como filtro por si so (secao 9/10).
DENTES_POR_QUADRANTE = {
    1: list(range(11, 19)) + list(range(51, 56)),
    2: list(range(21, 29)) + list(range(61, 66)),
    3: list(range(31, 39)) + list(range(71, 76)),
    4: list(range(41, 49)) + list(range(81, 86)),
}


def _chamar_orthanc(descricao_acao: str, funcao, *args, **kwargs):
    """
    Chama uma funcao do orthanc_client protegida por try/except.

    Sem isso, se o Orthanc estiver fora do ar (ou a imagem tiver sido
    removida de la depois de aprovada), o FastAPI deixa a excecao subir sem
    tratamento - o que gera um erro 500 "cru", que o navegador do usuario
    mostra como erro de CORS (confuso, esconde o problema real) em vez de
    uma mensagem clara. Com este helper, todo o modulo devolve sempre um
    erro 502 (Bad Gateway - "o servidor de fora falhou") com uma mensagem
    legivel, e registra o detalhe tecnico no log do backend pra investigar
    depois.
    """
    try:
        return funcao(*args, **kwargs)
    except (httpx.HTTPStatusError, httpx.HTTPError) as causa:
        logger.exception("Falha ao comunicar com o Orthanc (%s).", descricao_acao)
        raise HTTPException(
            status_code=502,
            detail=f"Não foi possível {descricao_acao} agora - tente novamente em instantes.",
        ) from causa


def _contar_por(db: Session, coluna) -> dict:
    """Conta, entre as imagens disponiveis pra pesquisa (aprovadas + ativas),
    quantas ha para cada valor da coluna informada."""
    linhas = (
        db.query(coluna, func.count(Curation.id))
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .group_by(coluna)
        .all()
    )
    return {(valor if valor is not None else "nao_informado"): total for valor, total in linhas}


@router.get("/counts")
def contagens_disponiveis(
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Contagens de imagens disponiveis pra pesquisa (aprovadas + ativas) - o
    total geral e a quebra por tipo de radiografia/achado/qualidade, usados
    no Banco de Imagens pra mostrar "X imagens" em cada categoria sem
    precisar de uma chamada por card.
    """
    total = (
        db.query(func.count(Curation.id))
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .scalar()
    )
    return {
        "total": total,
        "por_tipo_radiografia": _contar_por(db, Curation.tipo_radiografia),
        "por_achado_principal": _contar_por(db, Curation.achado_principal),
        "por_qualidade_tecnica": _contar_por(db, Curation.qualidade_tecnica),
        "por_origem": _contar_por(db, OrthancReference.origem),
        # cartoes do Banco de imagens: cada grupo conta TODOS os achados do
        # grupo marcados na curadoria (ex.: qualquer tipo de carie)
        "por_grupo": {grupo: _contar_grupo(db, grupo) for grupo in GRUPOS_ACHADO},
    }


def _contar_grupo(db: Session, grupo: str) -> int:
    return (
        db.query(func.count(Curation.id))
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .filter(condicao_grupo(grupo))
        .scalar()
    )


class EnvioLotePedido(BaseModel):
    # teto de anexos por e-mail (ASVS 2.3.2 - docs/REGRAS_DE_NEGOCIO.md)
    curation_ids: List[int] = Field(max_length=MAX_IMAGENS_EMAIL_LOTE)


@router.post("/send-email-lote")
@limiter.limit(LIMITE_EMAIL_LOTE)
def enviar_por_email_lote(
    request: Request,
    pedido: EnvioLotePedido,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Envia varias imagens selecionadas (ex.: em "Minhas imagens") num unico
    e-mail pro proprio usuario logado - cada uma anexada como PNG.

    Imagens que sao na verdade uma serie com varios cortes (ex.: tomografia)
    NAO podem ser enviadas por e-mail (so pelos downloads em ZIP, na tela do
    visualizador) - a mesma regra ja aplicada no envio de uma unica imagem.
    """
    if not pedido.curation_ids:
        raise HTTPException(status_code=400, detail="Selecione ao menos uma imagem.")

    itens = []
    # a mesma imagem marcada duas vezes vai uma vez so
    for curation_id in dict.fromkeys(pedido.curation_ids):
        ficha = _buscar_ficha_aprovada(db, curation_id)
        _, instancias = _instancias_do_estudo_da_ficha(ficha)
        if len(instancias) > 1:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"A imagem #{ficha.id} faz parte de uma série com vários cortes "
                    "e não pode ser enviada por e-mail - use o download em ZIP."
                ),
            )
        conteudo = _chamar_orthanc(
            "gerar a imagem para envio por e-mail",
            orthanc_client.obter_preview_instancia,
            ficha.orthanc_reference.orthanc_id,
        )
        descricao = ficha.descricao_didatica or f"Imagem #{ficha.id} ({ficha.tipo_radiografia or 'radiografia'})"
        itens.append((descricao, conteudo, f"radix-imago-{ficha.id}.png"))

    exigir_email(db, lambda: enviar_email_imagens_pesquisa_lote(usuario.email, usuario.nome, itens),
                 f"{len(itens)} imagens para o próprio e-mail", usuario.id)
    return {"mensagem": f"{len(itens)} imagens enviadas para {usuario.email}."}


@router.get("")
def pesquisar_imagens(
    tipo_radiografia: Optional[TipoRadiografia] = Query(None),
    dente: Optional[int] = Query(None, description="Numero FDI (11-48) - filtro de um unico dente, mantido por compatibilidade"),
    dentes: Optional[List[int]] = Query(None, description="Varios numeros FDI - combinar com modo_dentes"),
    modo_dentes: Literal["qualquer_um", "todos"] = Query(
        "qualquer_um", description="Como combinar 'dentes': qualquer_um (OR) ou todos (AND)"
    ),
    quadrante: Optional[int] = Query(None, ge=1, le=4, description="1-4 - equivale a filtrar pelos dentes daquele quadrante"),
    arcada: Optional[str] = Query(None, max_length=20, description="'superior' ou 'inferior'"),
    lado: Optional[str] = Query(None, max_length=20, description="'direito' ou 'esquerdo'"),
    achado_principal: Optional[AchadoPrincipal] = Query(None),
    achado: Optional[TipoAchado] = Query(
        None, description="Achado/condicao - busca hibrida (legado + estruturado), ou so estruturado se combinado com dentes/regiao_anatomica"
    ),
    regiao_anatomica: Optional[RegiaoAnatomica] = Query(None, description="So existe no sistema estruturado (Achado)"),
    regiao_confirmada: bool = Query(
        False, description="30/11/2026: com regiao_anatomica, so regioes AFIRMADAS pelo curador (sem as sugeridas pelo sistema)"
    ),
    erro_tecnico: Optional[TipoErroTecnico] = Query(None),
    genero: Optional[Genero] = Query(None),
    qualidade_tecnica: Optional[QualidadeTecnica] = Query(None),
    dificuldade: Optional[Dificuldade] = Query(None),
    idade_min: Optional[int] = Query(None, ge=0, le=120),
    idade_max: Optional[int] = Query(None, ge=0, le=120),
    origem: Optional[OrigemImagem] = Query(
        None, description="'aparelho' (recebida direto de um aparelho cadastrado) ou 'externa' (envio manual)"
    ),
    curadoria: Optional[Literal["completa", "metadados"]] = Query(
        None,
        description="Nivel de curadoria (15/12/2026): 'completa' (com achados curados) ou "
        "'metadados' (so anonimizacao + metadados/regiao). Vazio = ambas.",
    ),
    texto: Optional[str] = Query(
        None, max_length=150,
        description="Busca por palavras nos textos livres (achados detalhados, descricao, 'Outro' das marcacoes) - ver busca_texto.py",
    ),
    termo_id: Optional[int] = Query(None, description="Termo do vocabulario controlado (ver /vocabulario)"),
    termos: Optional[List[Annotated[str, Field(max_length=MAX_CARACTERES_TOKEN)]]] = Query(
        None,
        max_length=MAX_TERMOS_BUSCA,
        description=(
            "Busca por termos (todos precisam bater): 'grupo:carie', 'achado:carie_dentina', "
            "'regiao:coroa', 'vocab:12', 'texto:reabsorcao' - ver busca_termos.py"
        ),
    ),
    erros_tecnicos: Optional[List[TipoErroTecnico]] = Query(
        None, max_length=40, description="Erros tecnicos marcados na curadoria - basta ter QUALQUER UM deles"
    ),
    denticao: Optional[Denticao] = Query(None, description="Denticao: decidua, mista ou permanente"),
    situacao_dente: Optional[SituacaoDente] = Query(
        None, description="Odontograma de situacao: algum dente com esta situacao (ex.: implante)"
    ),
    estrutura: Optional[EstruturaExtradental] = Query(
        None, description="Estrutura/achado fora dos dentes (panoramica), ex.: ateroma_carotideo"
    ),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Pesquisa imagens aprovadas com filtros opcionais.

    Todos os filtros sao combinados com E (todos precisam bater). Dentro de
    'dentes', o modo (qualquer_um/todos) decide OR/AND entre os numeros.

    Achado/regiao/erro tecnico (Fase 4): 'achado' sozinho consulta o
    legado (alteracoes_observadas) OU o estruturado (Achado.tipo) - os
    dois vocabularios sao identicos, entao a uniao nao precisa de
    normalizacao. Ja 'achado' combinado com 'dentes' e/ou
    'regiao_anatomica' exige que o MESMO registro de Achado satisfaca as
    duas condicoes ao mesmo tempo (EXISTS correlacionado) - o legado nao
    tem como representar essa correlacao (alteracoes_observadas nao
    associa dente nem regiao), entao nesse caso so o estruturado e
    consultado. 'regiao_anatomica'/'erro_tecnico' sozinhos tambem so
    existem no estruturado. Ver relatorio da Fase 4 para o raciocinio
    completo por tras dessa regra.
    """
    # Combinacao incoerente (OWASP ASVS 2.2.3): faixa de idade invertida
    # daria sempre "nenhum resultado" sem explicar o porque.
    if idade_min is not None and idade_max is not None and idade_min > idade_max:
        raise HTTPException(status_code=422, detail="A idade mínima não pode ser maior que a idade máxima.")

    # REGRA DE OURO: apenas fichas aprovadas.
    consulta = (
        db.query(Curation, OrthancReference)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
    )

    # Filtros diretos (so aplicam se o usuario informou).
    if tipo_radiografia is not None:
        consulta = consulta.filter(Curation.tipo_radiografia == tipo_radiografia.value)
    if achado_principal is not None:
        consulta = consulta.filter(Curation.achado_principal == achado_principal.value)
    if genero is not None:
        consulta = consulta.filter(Curation.genero == genero.value)
    if qualidade_tecnica is not None:
        consulta = consulta.filter(Curation.qualidade_tecnica == qualidade_tecnica.value)
    if dificuldade is not None:
        consulta = consulta.filter(Curation.dificuldade == dificuldade.value)
    if origem is not None:
        consulta = consulta.filter(OrthancReference.origem == origem.value)
    # 15/12/2026: nivel de curadoria (completa x so metadados/regiao)
    if curadoria is not None:
        consulta = consulta.filter(Curation.modo_curadoria == curadoria)
    # 23/11/2026: denticao, odontograma de situacao e estruturas fora dos dentes
    if denticao is not None:
        consulta = consulta.filter(Curation.denticao == denticao.value)
    if situacao_dente is not None:
        # algum dente do odontograma ({"16": ["implante"]}) tem a situacao
        consulta = consulta.filter(
            text(
                "jsonb_path_exists(curations.situacao_dentes, '$.*[*] ? (@ == $s)', "
                "jsonb_build_object('s', CAST(:situacao_dente AS text)))"
            ).bindparams(situacao_dente=situacao_dente.value)
        )
    if estrutura is not None:
        consulta = consulta.filter(literal(estrutura.value) == any_(Curation.estruturas_extradentais))

    # Busca por palavras (texto livre, com sinonimos) e termo do vocabulario.
    if texto:
        # 29/11/2026 (pontos 20 e 22): numero/ID da imagem ou "RADIX-..."
        condicao = condicao_identificador(texto)
        if condicao is None:
            condicao = condicao_busca_texto(db, texto)
        if condicao is not None:
            consulta = consulta.filter(condicao)
    if termo_id is not None:
        consulta = consulta.filter(condicao_termo(termo_id))
    # Busca por termos (os mesmos que o curador marca): cada termo e um filtro a mais
    for token in termos or []:
        condicao = condicao_token(db, token)
        if condicao is not None:
            consulta = consulta.filter(condicao)
    if erros_tecnicos:
        consulta = consulta.filter(
            exists().where(
                and_(ErroTecnico.curation_id == Curation.id, ErroTecnico.tipo.in_([e.value for e in erros_tecnicos]))
            )
        )

    # Filtro por dente especifico (o array de dentes contem aquele numero) -
    # mantido exatamente como antes, nenhuma mudanca de comportamento.
    if dente is not None:
        consulta = consulta.filter(literal(dente) == any_(Curation.dentes))

    # Filtros derivados do dente: arcada e lado - inalterados.
    if arcada == "superior":
        consulta = consulta.filter(Curation.dentes.overlap(DENTES_SUPERIORES))
    elif arcada == "inferior":
        consulta = consulta.filter(Curation.dentes.overlap(DENTES_INFERIORES))
    if lado == "direito":
        consulta = consulta.filter(Curation.dentes.overlap(DENTES_DIREITA))
    elif lado == "esquerdo":
        consulta = consulta.filter(Curation.dentes.overlap(DENTES_ESQUERDA))

    # Multiplos dentes (Fase 4) - QUALQUER UM (overlap/&&) ou TODOS
    # (contains/@>). Validacao de FDI manual (os mesmos 32 numeros
    # permitidos em toda a aplicacao) porque Query(List[int]) nao valida
    # o CONTEUDO da lista sozinho.
    dentes_normalizados: Optional[List[int]] = None
    if dentes:
        invalidos = [d for d in dentes if d not in DENTES_FDI]
        if invalidos:
            raise HTTPException(
                status_code=422,
                detail=f"Dentes invalidos (use 11-48 ou deciduos 51-85, notacao FDI): {invalidos}",
            )
        dentes_normalizados = sorted(set(dentes))
        if modo_dentes == "todos":
            consulta = consulta.filter(Curation.dentes.contains(dentes_normalizados))
        else:
            consulta = consulta.filter(Curation.dentes.overlap(dentes_normalizados))

    # Quadrante SEM dentes especificos marcados (secao 9/10): filtro
    # independente por si so - "a ficha tem pelo menos um dente deste
    # quadrante". NAO participa da correlacao com Achado (isso e so pra
    # selecao INDIVIDUAL de dentes, via 'dentes' acima) - e por isso que
    # quadrante e 'dentes' sao parametros separados, nao um so.
    if quadrante is not None:
        consulta = consulta.filter(Curation.dentes.overlap(DENTES_POR_QUADRANTE[quadrante]))

    # Filtros de idade (sobreposicao de faixas) - inalterados.
    if idade_min is not None:
        consulta = consulta.filter(
            (Curation.idade_max.is_(None)) | (Curation.idade_max >= idade_min)
        )
    if idade_max is not None:
        consulta = consulta.filter(
            (Curation.idade_min.is_(None)) | (Curation.idade_min <= idade_max)
        )

    # ------------------------------------------------------------------
    # Achado / regiao anatomica (Fase 4) - estrategia hibrida aprovada na
    # Fase 3.1. 'dentes_normalizados' (selecao INDIVIDUAL de dentes, nao
    # o quadrante sozinho) e reaproveitado aqui como a condicao de
    # correlacao dente<->achado quando presente.
    # ------------------------------------------------------------------
    exige_estrutura = achado is not None and (dentes_normalizados or regiao_anatomica is not None)

    if achado is not None and not exige_estrutura:
        # Achado sozinho (sem dente/regiao) - hibrido: legado OU
        # estruturado. O vocabulario e identico (TipoAchado reaproveita
        # AlteracaoObservada + 'outro'), entao a uniao nao precisa de
        # normalizacao/mapeamento. 'outro' nunca bate no legado (aquele
        # enum nao tem esse valor), entao degrada corretamente pra
        # "so estruturado" sem nenhum tratamento especial.
        consulta = consulta.filter(
            or_(
                Curation.alteracoes_observadas.overlap([achado.value]),
                exists().where(and_(Achado.curation_id == Curation.id, Achado.tipo == achado.value)),
            )
        )
    elif achado is None and regiao_anatomica is not None and not dentes_normalizados:
        # 01/11/2026 - REGIAO SOZINHA: a mesma regra da busca por termos
        # ("regiao:..."): achado marcado nessa regiao, regiao padrao do tipo
        # de achado, ou a IMAGEM mostra a regiao (campo "Regioes da imagem"
        # da Curadoria, ou padrao do exame - panoramica/tomografia).
        consulta = consulta.filter(
            condicao_regiao_confirmada(regiao_anatomica.value) if regiao_confirmada else condicao_regiao(regiao_anatomica.value)
        )
    elif achado is not None or regiao_anatomica is not None:
        # Achado + dente e/ou regiao, OU regiao sozinha: so o sistema
        # estruturado consegue representar essa correlacao (o legado nao
        # associa dente nem regiao a um achado) - EXISTS correlacionado
        # exigindo que o MESMO registro de Achado satisfaca tudo ao mesmo
        # tempo (nao "a ficha tem o dente" E, separadamente, "a ficha tem
        # o achado em outro lugar" - isso daria falso positivo, ver
        # exemplo critico da Fase 4).
        condicoes_achado = [Achado.curation_id == Curation.id]
        if achado is not None:
            condicoes_achado.append(Achado.tipo == achado.value)
        if regiao_anatomica is not None:
            condicoes_achado.append(Achado.regiao_anatomica == regiao_anatomica.value)
            if regiao_confirmada:
                condicoes_achado.append(Achado.regiao_origem == ORIGEM_CURADOR)
        if dentes_normalizados:
            if modo_dentes == "todos":
                condicoes_achado.append(Achado.dentes.contains(dentes_normalizados))
            else:
                condicoes_achado.append(Achado.dentes.overlap(dentes_normalizados))
        consulta = consulta.filter(exists().where(and_(*condicoes_achado)))

    if erro_tecnico is not None:
        consulta = consulta.filter(
            exists().where(
                and_(ErroTecnico.curation_id == Curation.id, ErroTecnico.tipo == erro_tecnico.value)
            )
        )

    consulta = consulta.order_by(Curation.id)
    total = consulta.count()
    resultados = consulta.offset(skip).limit(limit).all()

    erros = erros_por_ficha(db, [r[0].id for r in resultados])
    marcacoes_dos_achados = _marcacoes_dos_achados(db, [r[0].id for r in resultados])
    from app.modules.anexos_curadoria import contar_por_ficha as contar_anexos
    anexos = contar_anexos(db, [r[0].id for r in resultados])
    segmentacoes = contar_por_ficha(db, [r[0].id for r in resultados])
    # Numero REAL de cortes de cada exame (1 para radiografia 2D; >1 so quando
    # ha mesmo varios cortes). O frontend usa isso para decidir o visor (nativo
    # 2D x Estacao) pela contagem real, nao pelo rotulo tipo_radiografia - uma
    # tomografia de UM corte so deixa de ser tratada como volume (17/12/2026).
    cortes = contar_cortes(db, [ref for _, ref in resultados])
    itens = []
    for ficha, ref in resultados:
        if ref.study_instance_uid:
            viewer_url = f"{settings.OHIF_BASE_URL}/viewer?StudyInstanceUIDs={ref.study_instance_uid}"
        else:
            viewer_url = None
        exibicao = _juntar_marcacoes(ficha.marcacoes, marcacoes_dos_achados.get(ficha.id, []))
        itens.append({
            "curation_id": ficha.id,
            "orthanc_reference_id": ref.id,
            "orthanc_id": ref.orthanc_id,
            "modalidade": ficha.modalidade,
            "tipo_radiografia": ficha.tipo_radiografia,
            "dentes": ficha.dentes,
            "achado_principal": ficha.achado_principal,
            "achados_detalhe": ficha.achados_detalhe,
            "alteracoes_observadas": ficha.alteracoes_observadas,
            "marcacoes": ficha.marcacoes,
            "medidas": ficha.medidas or [],
            # todas as marcacoes do curador, SEM repeticao: as da ficha + as
            # desenhadas so nos achados. Na curadoria atual cada marcacao de
            # achado e uma COPIA da marcacao da ficha (mesmo "id") - antes
            # eram contadas duas vezes. A grade mostra o numero e, ao clicar
            # nele, desenha estas formas sobre a miniatura.
            "marcacoes_exibicao": exibicao,
            "total_marcacoes": len(exibicao),
            # estruturas pintadas pelo curador (as mascaras vem de /segmentacoes)
            "total_segmentacoes": segmentacoes.get(ficha.id, 0),
            "qualidade_tecnica": ficha.qualidade_tecnica,
            "dificuldade": ficha.dificuldade,
            # 15/12/2026: nivel de curadoria (selo "so metadados" ao estudante)
            "modo_curadoria": ficha.modo_curadoria,
            "descricao_didatica": ficha.descricao_didatica,
            "erros_tecnicos": erros.get(ficha.id, []),
            # informacoes adicionais e anexos (08/11/2026): so o aviso de que
            # existem; o conteudo vem de /search/{id}/anexos ao abrir a imagem
            "tem_informacoes_adicionais": bool(ficha.informacoes_adicionais),
            "total_anexos": anexos.get(ficha.id, 0),
            "origem": ref.origem,
            # RDX-312: o visor do Radix abre pelo numero do estudo; antes a tela o tirava do link do OHIF
            "study_instance_uid": ref.study_instance_uid,
            "viewer_url": viewer_url,
            # volume real (tomografia/ressonancia com varios cortes): o visor
            # decide pela contagem, nao pelo rotulo (17/12/2026)
            "em_volume": ref.em_volume,
            "cortes": cortes[ref.id],
        })

    return {
        "total": total,
        "skip": skip,
        "limit": limit,
        "quantidade_retornada": len(itens),
        "itens": itens,
        # 29/11/2026: termo "mais especifico" (ex.: Granuloma Periapical) -> a
        # tela avisa que mostra o achado mais geral que o curador marca
        "avisos_termos": avisos_dos_termos(db, termos),
        # 06/12/2026 (DeCS, F4): por que a busca por palavras trouxe termos do
        # vocabulario - ex.: "caries dental" (es) -> D003731 -> "Cárie"
        "explicacao_busca": explicacao_da_busca(db, texto, termos),
    }


def _marcacoes_dos_achados(db: Session, curation_ids: list[int]) -> dict[int, list[dict]]:
    """Marcacoes desenhadas nos achados de cada ficha (uma consulta so)."""
    if not curation_ids:
        return {}
    por_ficha: dict[int, list[dict]] = {}
    for curation_id, marcacoes in db.query(Achado.curation_id, Achado.marcacoes).filter(Achado.curation_id.in_(curation_ids)):
        por_ficha.setdefault(curation_id, []).extend(marcacoes or [])
    return por_ficha


def _juntar_marcacoes(da_ficha: list[dict] | None, dos_achados: list[dict]) -> list[dict]:
    """Ficha + achados, cada marcacao uma vez so (pelo "id")."""
    juntas: list[dict] = []
    vistos: set = set()
    for m in [*(da_ficha or []), *dos_achados]:
        chave = m.get("id") if isinstance(m, dict) else None
        if chave is not None and chave in vistos:
            continue
        vistos.add(chave)
        juntas.append(m)
    return juntas


# Versoes reduzidas para as grades de escolha (Pesquisa): (maior lado em
# pixels, qualidade JPEG). A imagem ali so serve para ESCOLHER; ver em
# detalhe e na tela do visualizador (resolucao completa).
# - miniatura: o cartao (~300 px na tela); 40% menor que a versao anterior
#   (400 px), a pedido do responsavel, para a grade carregar mais rapido;
# - ampliada: quando a pessoa usa a lupa (o cartao dobra de tamanho).
TAMANHOS_REDUZIDOS: dict[str, tuple[int, int]] = {
    "miniatura": (240, 70),
    "ampliada": (400, 82),
}
MINIATURA_PX = TAMANHOS_REDUZIDOS["miniatura"][0]


def reduzir_para_miniatura(conteudo_png: bytes, tamanho: tuple[int, int] = TAMANHOS_REDUZIDOS["miniatura"]) -> tuple[bytes, str]:
    """Reduz a imagem (mantendo a proporcao) e devolve (JPEG leve, tipo).
    Imagem que ja e pequena volta como esta (reduzir nao ganharia nada)."""
    from PIL import Image

    lado, qualidade = tamanho
    with Image.open(io.BytesIO(conteudo_png)) as aberta:
        imagem: Image.Image = aberta
        if max(imagem.size) <= lado:
            return conteudo_png, "image/png"
        imagem.thumbnail((lado, lado))
        if imagem.mode not in ("L", "RGB"):
            imagem = imagem.convert("RGB")
        saida = io.BytesIO()
        imagem.save(saida, format="JPEG", quality=qualidade, optimize=True)
    return saida.getvalue(), "image/jpeg"


def _buscar_ficha_aprovada(db: Session, curation_id: int) -> Curation:
    """
    Busca uma ficha, mas so devolve se ela estiver aprovada e com a imagem
    ativa - a mesma regra de ouro do /search. 404 tanto se nao existir
    quanto se nao estiver aprovada (nao revela o motivo).
    """
    ficha = (
        db.query(Curation)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.id == curation_id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .first()
    )
    if not ficha:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    return ficha


def _instancias_do_estudo_da_ficha(ficha: Curation) -> tuple[str, list[str]]:
    """
    Devolve (orthanc_study_id, lista_de_instancias) do estudo ao qual a
    ficha pertence - usado pra descobrir se a imagem faz parte de uma serie
    com varios cortes (ex.: tomografia) e pra montar os downloads em lote.
    """
    detalhes_instancia = _chamar_orthanc(
        "consultar as informações da série no Orthanc",
        orthanc_client.obter_detalhes_instancia,
        ficha.orthanc_reference.orthanc_id,
    )
    detalhes_serie = _chamar_orthanc(
        "consultar as informações da série no Orthanc",
        orthanc_client.obter_detalhes_serie,
        detalhes_instancia["ParentSeries"],
    )
    orthanc_study_id = detalhes_serie["ParentStudy"]
    instancias = _chamar_orthanc(
        "listar os cortes da série no Orthanc",
        orthanc_client.listar_instancias_do_estudo,
        orthanc_study_id,
    )
    return orthanc_study_id, instancias


@router.get("/{curation_id}/serie-info")
def obter_info_serie(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Informa se a imagem faz parte de uma serie com varios cortes (ex.:
    tomografia) - usado pelo frontend pra decidir se mostra os botoes de
    download em ZIP (serie) ou o download unico (imagem simples), e se
    mostra ou nao a opcao de enviar por e-mail (so faz sentido pra imagem
    simples, um anexo unico).
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    _, instancias = _instancias_do_estudo_da_ficha(ficha)
    # orthanc_reference_id: deixa a Estação resolver sozinha a imagem a partir do
    # curation_id (modo Pintura), sem depender de cada tela repassar o campo.
    return {"eh_serie": len(instancias) > 1, "total_cortes": len(instancias), "orthanc_reference_id": ficha.orthanc_reference_id}


@router.get("/{curation_id}/ficha-resumo")
def obter_ficha_resumo(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),  # noqa: ARG001 - so exige login
    db: Session = Depends(get_db),
):
    """
    Resumo da ficha para IMPRIMIR na Estacao (item 12.3, 08/12/2026): a
    descricao da curadoria + as marcacoes do curador. As MEDICOES nao vem aqui
    - elas sao o estado ao vivo da Estacao (o que a pessoa mediu agora) e a
    propria Estacao as junta na impressao. Mesma porta das outras leituras da
    serie: ficha aprovada e login (_buscar_ficha_aprovada).
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    exibicao = _juntar_marcacoes(ficha.marcacoes, _marcacoes_dos_achados(db, [ficha.id]).get(ficha.id, []))
    return {
        "tipo_radiografia": ficha.tipo_radiografia,
        "dentes": ficha.dentes,
        "achado_principal": ficha.achado_principal,
        "achados_detalhe": ficha.achados_detalhe,
        "alteracoes_observadas": ficha.alteracoes_observadas,
        "descricao_didatica": ficha.descricao_didatica,
        "marcacoes": exibicao,
    }


@router.get("/{curation_id}/series")
def obter_series_do_estudo(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Lista as series ("pastas" de imagens) do estudo dessa ficha, cada uma
    com o SeriesInstanceUID real (do Orthanc, nao a coluna do banco) -
    usado pelo frontend pra montar a navegacao entre series dentro do
    mesmo estudo no visualizador em sequencia.
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    detalhes_instancia = _chamar_orthanc(
        "listar as séries do estudo", orthanc_client.obter_detalhes_instancia, ficha.orthanc_reference.orthanc_id,
    )
    serie_da_imagem = detalhes_instancia["ParentSeries"]
    detalhes_serie = _chamar_orthanc("listar as séries do estudo", orthanc_client.obter_detalhes_serie, serie_da_imagem)
    series = _chamar_orthanc(
        "listar as séries do estudo",
        orthanc_client.listar_series_do_estudo,
        detalhes_serie["ParentStudy"],
        serie_da_imagem,
    )
    return {"series": series}


@router.get("/{curation_id}/download/imagens.zip")
@limiter.shared_limit(LIMITE_DOWNLOAD_ZIP, scope="download_zip")
def baixar_zip_imagens(
    request: Request,
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    ZIP com todos os cortes da serie ja renderizados em PNG (mesmo
    janelamento automatico do /preview) - abre em qualquer visualizador de
    imagem comum, sem precisar de software DICOM.
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    # Cota do plano Free (nao afeta plano pago/institucional). 20/12/2026.
    verificar_cota_download(db, usuario, ficha)
    _, instancias = _instancias_do_estudo_da_ficha(ficha)
    if len(instancias) > MAX_CORTES_ZIP_PNG:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Esta série tem {len(instancias)} cortes; o ZIP de imagens aceita até {MAX_CORTES_ZIP_PNG}. "
                "Use o download em DICOM."
            ),
        )

    buffer = io.BytesIO()
    # funcao pesada: no maximo MAX_ZIPS_SIMULTANEOS montagens ao mesmo tempo (ASVS 15.2.2)
    with VagaDeTrabalhoPesado(), zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zip_arquivo:
        for indice, instancia_id in enumerate(instancias, start=1):
            conteudo = _chamar_orthanc(
                "gerar uma das imagens do ZIP",
                orthanc_client.obter_preview_instancia,
                instancia_id,
            )
            zip_arquivo.writestr(f"corte_{indice:03d}.png", conteudo)

    registrar_download(db, usuario, ficha)
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": disposicao_de_arquivo(f"radix-imago-{curation_id}-imagens.zip", baixar=True)},
    )


@router.get("/{curation_id}/download/dicom.zip")
@limiter.shared_limit(LIMITE_DOWNLOAD_ZIP, scope="download_zip")
def baixar_zip_dicom(
    request: Request,
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    ZIP com os arquivos DICOM originais anonimizados de todos os cortes da
    serie - mantem os metadados DICOM completos, mas exige um software
    especializado (nao um visualizador de imagem comum) pra abrir.
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    # Cota do plano Free (nao afeta plano pago/institucional). 20/12/2026.
    verificar_cota_download(db, usuario, ficha)
    orthanc_study_id, _ = _instancias_do_estudo_da_ficha(ficha)
    with VagaDeTrabalhoPesado():
        conteudo = _chamar_orthanc(
            "gerar o ZIP com os arquivos DICOM",
            orthanc_client.obter_arquivo_zip_estudo,
            orthanc_study_id,
        )

    registrar_download(db, usuario, ficha)
    return Response(
        content=conteudo,
        media_type="application/zip",
        headers={"Content-Disposition": disposicao_de_arquivo(f"radix-imago-{curation_id}-dicom.zip", baixar=True)},
    )


@router.get("/{curation_id}/identificadores")
def obter_identificadores(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),  # noqa: ARG001 - so exige login
    db: Session = Depends(get_db),
):
    """
    Numero e ID da imagem para mostrar (com botao de copiar) no painel de
    informacoes (relatorio de auditoria, ponto 20 - 29/11/2026):
    - numero: o "No" que o sistema gera para cada imagem (unico e permanente);
    - id: o identificador do arquivo no Orthanc.
    Mesma regra da miniatura: so ficha aprovada com imagem ativa (404 senao).
    Os dois servem para achar a imagem de novo em qualquer busca.
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    return {"numero": ficha.orthanc_reference.id, "id": ficha.orthanc_reference.orthanc_id}


@router.get("/{curation_id}/preview")
def obter_preview(
    request: Request,
    curation_id: int,
    com_marcacao: bool = Query(
        False,
        description=(
            "Se true, desenha as marcacoes do curador (se houver) por cima "
            "da imagem antes de devolver - usado quando o botao 'Baixar' e "
            "clicado com 'Mostrar marcação' ligado na tela. Sem esse "
            "parametro (ou com false), devolve a imagem crua, igual sempre "
            "foi - miniaturas e o visualizador continuam pedindo assim, sem "
            "mudanca nenhuma."
        ),
    ),
    tamanho: Literal["original", "miniatura", "ampliada"] = Query(
        "original",
        description=(
            "'miniatura': versao bem reduzida (ate 240 px, JPEG) para as grades de "
            "escolha (Pesquisa); 'ampliada': ate 400 px, para a lupa da grade; "
            "'original': resolucao completa (visualizador, download)."
        ),
    ),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Renderizacao PNG da imagem (janelamento automatico do Orthanc) - usada
    pra miniatura na lista de resultados, no visualizador em sequencia, e
    como o proprio arquivo do botao "Baixar" (o link do download aponta
    pra essa mesma rota).
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    tomografia = (ficha.tipo_radiografia or "") == "tomografia"
    # Memoria do navegador (so neste navegador; imagem anonimizada e aprovada):
    # a "etiqueta" muda quando o ARQUIVO muda (giro na Curadoria troca o
    # orthanc_id) ou quando as marcacoes desenhadas mudam. O navegador
    # pergunta "ainda e esta?" e, se for, recebe 304 (sem imagem nenhuma,
    # sem consultar o Orthanc) - rapido como antes, e nunca mostra a
    # imagem em posicao antiga.
    etiqueta = etiqueta_da_imagem(
        ficha.orthanc_reference.orthanc_id + ("|tc-axial-1" if tomografia else ""),
        tamanho,
        ficha.marcacoes if com_marcacao and not tomografia else None,
    )
    cabecalhos_cache = {"ETag": etiqueta, "Cache-Control": "private, no-cache"}
    if request.headers.get("if-none-match") == etiqueta:
        return Response(status_code=304, headers=cabecalhos_cache)
    # 05/12/2026: na TOMOGRAFIA a imagem pronta do Orthanc (um corte de 16
    # bits, sem a escala certa) saia toda preta. Agora vai o corte AXIAL do
    # meio com o contraste calculado pelo proprio Radix (o mesmo das telas da
    # tomografia). As marcacoes da tomografia sao de cortes especificos: nao
    # sao desenhadas aqui. Se der errado, volta para a imagem do Orthanc.
    conteudo = _preview_tomografia(ficha.orthanc_reference.orthanc_id) if tomografia else None
    if conteudo is None:
        conteudo = _chamar_orthanc(
            "carregar a miniatura/imagem",
            orthanc_client.obter_preview_instancia,
            ficha.orthanc_reference.orthanc_id,
        )
        if com_marcacao and not tomografia:
            conteudo = desenhar_marcacoes_na_imagem(conteudo, ficha.marcacoes)
    if tamanho != "original":
        reduzida, tipo = reduzir_para_miniatura(conteudo, TAMANHOS_REDUZIDOS[tamanho])
        extensao = "jpg" if tipo == "image/jpeg" else "png"
        return Response(
            content=reduzida,
            media_type=tipo,
            headers={
                "Content-Disposition": disposicao_de_arquivo(f"radix-imago-{ficha.id}-{tamanho}.{extensao}"),
                **cabecalhos_cache,
            },
        )
    return Response(
        content=conteudo,
        media_type="image/png",
        headers={"Content-Disposition": disposicao_de_arquivo(f"radix-imago-{ficha.id}.png"), **cabecalhos_cache},
    )


def _preview_tomografia(orthanc_id: str) -> bytes | None:
    """PNG do corte axial do meio da tomografia (contraste do Radix), ou None."""
    from PIL import Image

    from app.modules.reconstrucao import fonte

    try:
        g = fonte.geometria(orthanc_id)
        img = fonte.imagem_do_plano(g, "axial", len(g.ids) // 2)
        saida = io.BytesIO()
        Image.fromarray(img).save(saida, format="PNG")
        return saida.getvalue()
    except Exception:  # noqa: BLE001 - qualquer falha: usa a imagem do Orthanc
        logger.warning("miniatura da tomografia: corte axial indisponivel, usando a imagem do Orthanc", exc_info=True)
        return None


def etiqueta_da_imagem(orthanc_id: str, tamanho: str, marcacoes: list | None) -> str:
    """ETag (HTTP) da renderizacao: arquivo + tamanho + marcacoes desenhadas."""
    import hashlib
    import json

    base = f"{orthanc_id}|{tamanho}|{json.dumps(marcacoes, sort_keys=True) if marcacoes is not None else '-'}"
    return '"' + hashlib.sha256(base.encode("utf-8")).hexdigest()[:32] + '"'


@router.post("/{curation_id}/send-email")
@limiter.limit(LIMITE_EMAIL_IMAGEM)
def enviar_por_email(
    request: Request,
    curation_id: int,
    com_marcacao: bool = Query(
        False,
        description="Se true, envia a imagem com as marcacoes do curador desenhadas por cima (mesma regra do /preview).",
    ),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Envia a imagem (PNG) por e-mail pro proprio usuario logado - sempre pro
    e-mail cadastrado na conta, sem destinatario livre.
    """
    ficha = _buscar_ficha_aprovada(db, curation_id)
    conteudo = _chamar_orthanc(
        "gerar a imagem para envio por e-mail",
        orthanc_client.obter_preview_instancia,
        ficha.orthanc_reference.orthanc_id,
    )
    if com_marcacao:
        conteudo = desenhar_marcacoes_na_imagem(conteudo, ficha.marcacoes)
    descricao = ficha.descricao_didatica or f"Imagem #{ficha.id} ({ficha.tipo_radiografia or 'radiografia'})"
    exigir_email(db, lambda: enviar_email_imagem_pesquisa(
        usuario.email, usuario.nome, descricao, conteudo, f"radix-imago-{ficha.id}.png",
    ), "Imagem para o próprio e-mail", usuario.id, ficha.id)
    return {"mensagem": f"Imagem enviada para {usuario.email}."}


# ---------------------------------------------------------------------
# TOMOGRAFIA CURADA PARA QUEM ESTUDA (pedido do Luciano, 24/11/2026:
# "Lesões marcadas"): a geometria e a imagem de cada CORTE (axial, sagital
# ou coronal) da tomografia APROVADA, para a tela mostrar o corte onde o
# curador marcou a lesao (marcacao com plano + corte, que o /search ja
# devolve). Mesma regra de ouro do preview: ficha aprovada e imagem ativa,
# qualquer usuario logado. As mesmas contas da curadoria
# (reconstrucao/fonte.py); so a portaria muda.
# ---------------------------------------------------------------------
def _geometria_da_ficha_aprovada(db: Session, curation_id: int):
    from app.modules.reconstrucao import fonte

    ficha = _buscar_ficha_aprovada(db, curation_id)
    orthanc_id = ficha.orthanc_reference.orthanc_id
    devolver_conexao(db)  # BUG-15: a imagem pode demorar; o banco nao espera
    try:
        return fonte.geometria(orthanc_id)
    except ValueError as erro:  # nao e tomografia
        raise HTTPException(status_code=422, detail=str(erro)) from erro


@router.get("/{curation_id}/tomografia/geometria")
def obter_geometria_tomografia(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Tamanho da tomografia aprovada (cortes, linhas, colunas) e o
    espacamento em mm [entre cortes, entre linhas, entre colunas]."""
    g = _geometria_da_ficha_aprovada(db, curation_id)
    dz, dy, dx = g.espacamento
    return {"cortes": len(g.ids), "linhas": g.linhas, "colunas": g.colunas, "espacamento_mm": [dz, dy, dx],
            "calibrado": g.calibrado}


@router.get("/{curation_id}/tomografia/plano.png")
def obter_corte_tomografia(
    curation_id: int,
    plano: Literal["axial", "sagital", "coronal"] = Query(...),
    indice: int = Query(..., ge=0, le=100000),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Um corte da tomografia aprovada, em PNG (pixels quadrados em mm; no
    sagital e no coronal o alto da cabeca fica em cima)."""
    from PIL import Image

    from app.modules.reconstrucao import fonte

    g = _geometria_da_ficha_aprovada(db, curation_id)
    try:
        img = fonte.imagem_do_plano(g, plano, indice)
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    saida = io.BytesIO()
    Image.fromarray(img).save(saida, format="PNG")
    return Response(
        content=saida.getvalue(),
        media_type="image/png",
        headers={
            "Content-Disposition": disposicao_de_arquivo(f"radix-imago-tomografia-{curation_id}-{plano}-{indice}.png"),
            "Cache-Control": "private, max-age=300",
        },
    )


# ---------------------------------------------------------------------
# PANORAMICA E CANAL PARA QUEM ESTUDA (pedido do Luciano, 24/11/2026,
# recurso 5): as reconstrucoes que o curador gerou nesta tomografia
# APROVADA - panoramica reconstruida e cortes transversais - e, quando o
# curador marcou, as versoes com o canal mandibular desenhado. A lista nao
# diz quem gerou. As imagens ficam no Orthanc, na ordem gravada em
# ReconstrucaoTomografia.instancias_orthanc:
#   [panoramica, corte 1..N, (com canal:) panoramica com canal, corte 1..N com canal]
# ---------------------------------------------------------------------
@router.get("/{curation_id}/tomografia/reconstrucoes")
def listar_reconstrucoes_tomografia(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    from app.modules.reconstrucao.modelo import ReconstrucaoTomografia
    from app.modules.reconstrucao.padrao import primeira_a_abrir

    from app.modules.calibracao import escala_da_gerada, uid_da_origem

    ficha = _buscar_ficha_aprovada(db, curation_id)
    linhas = (
        db.query(ReconstrucaoTomografia)
        .filter(ReconstrucaoTomografia.orthanc_reference_id == ficha.orthanc_reference_id)
        .order_by(ReconstrucaoTomografia.id.desc())
        .all()
    )
    origem = uid_da_origem(ficha.orthanc_reference) if linhas else None
    calibrados = {r.id: escala_da_gerada(db, origem, r) for r in linhas}
    primeira = primeira_a_abrir(linhas)
    pode_escolher = perfil_texto(usuario) in PERFIS_CURADORIA_ESCRITA
    return [
        {
            "id": r.id,
            # RDX-033: a escolhida pelo curador e a que a tela abre (padrao.py)
            "padrao": r.padrao,
            "abre_primeiro": r.id == primeira,
            "pode_escolher": pode_escolher,
            "calibrado": calibrados[r.id],
            "criado_em": r.criado_em.isoformat() if r.criado_em else None,
            "total_cortes": r.total_cortes,
            "tamanho_pixel_mm": r.tamanho_pixel_mm,
            "intervalo_mm": float((r.parametros or {}).get("intervalo_mm", 1.0)),
            "largura_mm": float((r.parametros or {}).get("largura_mm", 0.0)),
            "tem_canal": bool(r.canal) and len(r.instancias_orthanc or []) >= 2 * (1 + r.total_cortes),
        }
        for r in linhas
    ]


@router.put("/{curation_id}/tomografia/reconstrucoes/{rec_id}/padrao")
def escolher_reconstrucao_padrao(
    curation_id: int,
    rec_id: int,
    padrao: bool = Query(True, description="false desfaz a escolha"),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """O curador diz qual reconstrucao abre primeiro (N2-13 / RDX-033)."""
    from app.modules.reconstrucao.modelo import ReconstrucaoTomografia
    from app.modules.reconstrucao.padrao import definir_padrao

    ficha = _buscar_ficha_aprovada(db, curation_id)
    rec = db.query(ReconstrucaoTomografia).filter(
        ReconstrucaoTomografia.id == rec_id, ReconstrucaoTomografia.orthanc_reference_id == ficha.orthanc_reference_id
    ).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Reconstrução não encontrada.")
    if definir_padrao(db, ficha.orthanc_reference_id, rec_id, padrao):
        db.add(AuditLog(
            usuario_id=usuario.id, acao="reconstrucao_padrao", entidade="orthanc_reference", entidade_id=ficha.orthanc_reference_id,
            resultado="sucesso", detalhes=f"Reconstrucao {rec_id} {'escolhida como padrao' if padrao else 'deixou de ser a padrao'}.",
        ))
        db.commit()
    return {"id": rec_id, "padrao": padrao}


@router.get("/{curation_id}/tomografia/reconstrucoes/{rec_id}/imagem.png")
def obter_imagem_reconstrucao_tomografia(
    curation_id: int,
    rec_id: int,
    tipo: Literal["panoramica", "corte"] = Query(...),
    n: int = Query(1, ge=0, le=100000, description="Numero do corte transversal (1 a total)"),
    canal: bool = Query(False, description="Versao com o canal mandibular desenhado"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    import numpy as np
    from PIL import Image

    from app.modules.reconstrucao import canal as desenho_canal
    from app.modules.reconstrucao import fonte
    from app.modules.reconstrucao.modelo import ReconstrucaoTomografia

    ficha = _buscar_ficha_aprovada(db, curation_id)
    rec = (
        db.query(ReconstrucaoTomografia)
        .filter(ReconstrucaoTomografia.id == rec_id, ReconstrucaoTomografia.orthanc_reference_id == ficha.orthanc_reference_id)
        .first()
    )
    if not rec:
        raise HTTPException(status_code=404, detail="Reconstrução não encontrada.")
    total = int(rec.total_cortes)
    if tipo == "corte" and not 1 <= n <= total:
        raise HTTPException(status_code=422, detail=f"Corte transversal fora da reconstrução (1 a {total}).")
    instancias = list(rec.instancias_orthanc or [])
    base = 0
    if canal:
        if not rec.canal or len(instancias) < 2 * (1 + total):
            raise HTTPException(status_code=404, detail="O canal mandibular não foi marcado nesta reconstrução.")
        base = 1 + total
    indice = base + (0 if tipo == "panoramica" else n)
    try:
        ds = fonte.ler_corte(instancias[indice])
    except Exception as erro:  # noqa: BLE001 - instancia apagada do Orthanc
        raise HTTPException(status_code=409, detail="As imagens desta reconstrução não estão mais disponíveis.") from erro
    pixels = ds.pixel_array
    if pixels.ndim == 3:  # com canal: ja colorida (RGB)
        img = np.asarray(pixels, dtype=np.uint8)
    else:
        img = desenho_canal.em_rgb(pixels.astype(np.float32))[:, :, 0]
    saida = io.BytesIO()
    Image.fromarray(img).save(saida, format="PNG")
    nome = f"radix-imago-tomografia-{curation_id}-{tipo}{'' if tipo == 'panoramica' else f'-{n}'}{'-canal' if canal else ''}.png"
    return Response(
        content=saida.getvalue(),
        media_type="image/png",
        headers={"Content-Disposition": disposicao_de_arquivo(nome), "Cache-Control": "private, max-age=300"},
    )
