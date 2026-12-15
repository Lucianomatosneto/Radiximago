"""
Helpers e constantes compartilhados entre os submodulos de curadoria -
usados por mais de um sub-fluxo (consultas, ficha, aprovacao/descarte,
segunda opiniao).
"""

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException

from app.modules.users import perfil_texto
from app.modules.audit_logs import AuditLog
from app.modules.curations import Curation, CurationHistory, StatusCuradoria
from app.modules.orthanc_references import cortes_da_serie, texto_do_exame

# 15/12/2026 (pedido do Luciano): abrir um exame NAO reserva mais. So o Salvar
# reserva a ficha para o curador, e a reserva vale por UMA SEMANA. Se ele nao
# finalizar em 7 dias, a ficha volta para a fila geral (qualquer curador pega).
# "Reserva ativa" = ja foi salva (salvo_em preenchido) nos ultimos 7 dias.
JANELA_RESERVA = timedelta(days=7)


def limite_reserva() -> datetime:
    """Fichas salvas antes deste instante perderam a reserva (voltam a fila)."""
    return datetime.now(timezone.utc) - JANELA_RESERVA


def reserva_ativa_em(salvo_em) -> bool:
    """True se o instante de salvamento esta dentro da janela de uma semana."""
    if salvo_em is None:
        return False
    if salvo_em.tzinfo is None:  # coluna pode voltar "ingenua" no SQLite dos testes
        salvo_em = salvo_em.replace(tzinfo=timezone.utc)
    return salvo_em >= limite_reserva()


def reserva_ativa(ficha) -> bool:
    """True se a ficha tem um curador dono e foi salva ha menos de uma semana.
    Exige curador_id: sugestao de professor enviada mas nao assumida (sem dono)
    nunca esta reservada, mesmo com salvo_em preenchido."""
    return ficha is not None and ficha.curador_id is not None and reserva_ativa_em(ficha.salvo_em)

STATUS_FINAIS = [
    StatusCuradoria.APROVADA.value,
    StatusCuradoria.DESCARTADA.value,
    StatusCuradoria.ARQUIVADA.value,
]

# Só se edita uma ficha enquanto ela ainda nao passou por uma decisao
# (aprovacao/descarte) nem esta em segunda opiniao.
STATUS_EDITAVEIS = [
    StatusCuradoria.PENDENTE.value,
    StatusCuradoria.EM_ANALISE.value,
]


def _valor(campo) -> Optional[str]:
    """Converte um Enum opcional no texto guardado no banco (ou None)."""
    return campo.value if campo is not None else None


def _registrar_historico(db, curation_id, usuario_id, acao, status_ant, status_novo, justificativa):
    """Grava um registro no historico de curadoria (rastreabilidade)."""
    db.add(CurationHistory(
        curation_id=curation_id,
        usuario_id=usuario_id,
        acao=acao,
        status_anterior=status_ant,
        status_novo=status_novo,
        justificativa=justificativa,
    ))


def _registrar_auditoria(db, usuario_id, acao, entidade_id, resultado, detalhes, entidade="curation"):
    """
    Grava um registro na auditoria (Bloco 4). `entidade` default "curation"
    preserva todo chamador existente (aprovacao, descarte, edicao de
    ficha etc.) - achados/erros_tecnicos (Fase 2) passam entidade="achado"
    ou "erro_tecnico" explicitamente, reaproveitando o mesmo mecanismo em
    vez de um sistema de auditoria paralelo.
    """
    db.add(AuditLog(
        usuario_id=usuario_id,
        acao=acao,
        entidade=entidade,
        entidade_id=entidade_id,
        resultado=resultado,
        detalhes=detalhes,
    ))


def _perfil_de(usuario) -> str:
    return perfil_texto(usuario)


def e_rascunho_do_professor(ficha: Curation) -> bool:
    """Ficha comecada por um professor e ainda nao enviada ao curador."""
    return bool(ficha.sugerida_por_id) and ficha.sugestao_enviada_em is None


def conferir_acesso_ficha(ficha: Curation, usuario, escrita: bool) -> None:
    """
    Etapa C (08/11/2026) - quem mexe em qual ficha:
    - PROFESSOR: so nas fichas que ELE comecou (sugestao); edita enquanto
      nao enviou ao curador; nunca aprova nem descarta (rotas so do curador);
    - CURADOR: nao ve o rascunho de um professor antes de ele enviar;
    - administrador e suporte: como sempre (suporte so le).
    """
    perfil = _perfil_de(usuario)
    if perfil == "professor":
        if ficha.sugerida_por_id != usuario.id:
            raise HTTPException(status_code=404, detail=f"Ficha de curadoria {ficha.id} nao encontrada.")
        if escrita and (ficha.sugestao_enviada_em is not None or ficha.status not in STATUS_EDITAVEIS):
            raise HTTPException(status_code=409, detail="Esta sugestao ja foi enviada ao curador e nao pode mais ser editada.")
        return
    if e_rascunho_do_professor(ficha) and perfil not in ("administrador", "suporte"):
        raise HTTPException(status_code=404, detail=f"Ficha de curadoria {ficha.id} nao encontrada.")


def _buscar_ficha(db, curation_id, usuario=None, escrita: bool = False) -> Curation:
    """Busca a ficha ou levanta 404. Com `usuario`, confere quem pode ver/editar."""
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    if not ficha:
        raise HTTPException(
            status_code=404,
            detail=f"Ficha de curadoria {curation_id} nao encontrada.",
        )
    if usuario is not None:
        conferir_acesso_ficha(ficha, usuario, escrita)
    return ficha


def _exigir_fora_de_segunda_opiniao(ficha: Curation, curation_id: int) -> None:
    """
    Bloqueia aprovar/descartar diretamente enquanto a ficha esta em
    segunda_opiniao - o unico caminho para sair desse status e
    /apply-review-decision. Compartilhado por aprovar_curadoria e
    descartar_curadoria.
    """
    if ficha.status == StatusCuradoria.SEGUNDA_OPINIAO.value:
        raise HTTPException(
            status_code=409,
            detail=(
                f"A ficha {curation_id} esta em segunda opiniao. Use "
                f"POST /curation/{curation_id}/apply-review-decision para aplicar a decisao final."
            ),
        )


def _campos_minimos_faltando(ficha) -> list:
    """Campos minimos para LIBERAR uma imagem (Bloco 6, secao 10; decisao de
    02/11/2026: quem cura e o curador e a regra vale no servidor, nao so na
    tela). Devolve os nomes (em portugues) do que falta.

    15/12/2026 (pedido do Luciano): a exigencia depende do MODO de curadoria.
    - 'completa': curadoria cheia - exige achado, qualidade e descricao
      didatica (como sempre), alem de tipo e localizacao.
    - 'metadados': caminho leve "so anonimizacao + regiao". NAO exige achado,
      qualidade nem descricao; em troca, exige idade (faixa etaria) e genero,
      que facilitam a busca. A imagem entra na pesquisa por tipo/regiao/dente.
      A anonimizacao validada continua obrigatoria para os dois modos (e
      conferida a parte, em _executar_aprovacao - governanca de LGPD)."""
    faltando = []
    if not ficha.tipo_radiografia:
        faltando.append("tipo de radiografia")
    # localizacao: dente OU regiao anatomica. 22/11/2026: "Regioes da imagem"
    # saiu da tela; panoramica e tomografia passam pelas regioes padrao do
    # exame. Oclusal: a arcada (maxila/mandibula) entra como regiao.
    if not (ficha.dentes or ficha.regioes_imagem):
        faltando.append("dente ou região anatômica")

    if getattr(ficha, "modo_curadoria", "completa") == "metadados":
        # caminho leve: idade + genero ajudam a busca e substituem a patologia
        if not (ficha.idade_min or ficha.idade_max):
            faltando.append("faixa etária")
        if not (ficha.genero or "").strip():
            faltando.append("gênero")
        return faltando

    # modo 'completa': exige a curadoria cheia
    if not (ficha.achado_principal or ficha.alteracoes_observadas or getattr(ficha, "achados", None)):
        faltando.append("achado radiográfico")
    if not ficha.qualidade_tecnica:
        faltando.append("qualidade técnica")
    if not (ficha.descricao_didatica or "").strip():
        faltando.append("descrição didática")
    return faltando


def _executar_aprovacao(db, ficha, usuario, anonimizacao_validada, observacoes, acao="aprovacao", origem=""):
    """
    Aplica a aprovacao a uma ficha. Regra LGPD: so libera com anonimizacao validada.
    Compartilhado por /approve e /apply-review-decision.
    """
    if not anonimizacao_validada:
        _registrar_auditoria(
            db, usuario.id, acao, ficha.id, "negado",
            f"Tentativa de aprovar sem anonimizacao validada.{origem}",
        )
        db.commit()
        raise HTTPException(
            status_code=422,
            detail="Aprovacao bloqueada: a anonimizacao precisa estar validada para liberar a imagem.",
        )

    faltando = _campos_minimos_faltando(ficha)
    if faltando:
        _registrar_auditoria(
            db, usuario.id, acao, ficha.id, "negado",
            f"Tentativa de aprovar com campos minimos faltando: {', '.join(faltando)}.{origem}",
        )
        db.commit()
        raise HTTPException(
            status_code=422,
            detail="Aprovacao bloqueada: preencha antes de liberar a imagem: " + ", ".join(faltando) + ".",
        )

    status_anterior = ficha.status
    ficha.status = StatusCuradoria.APROVADA.value
    ficha.anonimizacao_validada = True

    _registrar_historico(
        db, ficha.id, usuario.id, acao,
        status_anterior, StatusCuradoria.APROVADA.value,
        (observacoes or "Ficha aprovada.") + origem,
    )
    ref = getattr(ficha, "orthanc_reference", None)
    # exame em volume (18/11/2026): registra o pior caso entre todos os cortes
    cortes = cortes_da_serie(db, ref) if ref is not None and getattr(ref, "em_volume", False) else ([ref] if ref else [])
    situacao, n_tarjas = texto_do_exame(cortes) if cortes else (None, None)
    situacao_texto = situacao or "nao_verificado (imagem anterior a verificacao)"
    regioes = f", {n_tarjas} tarjas" if n_tarjas else ""
    if len(cortes) > 1:
        regioes += f", exame em volume com {len(cortes)} cortes"
    _registrar_auditoria(
        db, usuario.id, acao, ficha.id, "sucesso",
        f"Ficha aprovada por usuario {usuario.id}. Texto na imagem: {situacao_texto}{regioes}; "
        f"anonimizacao conferida pelo curador.{origem}",
    )


def _executar_descarte(db, ficha, usuario, motivo, acao="descarte", origem=""):
    """
    Aplica o descarte a uma ficha. Exige justificativa.
    Compartilhado por /discard e /apply-review-decision.
    """
    motivo_limpo = (motivo or "").strip()
    if not motivo_limpo:
        raise HTTPException(status_code=422, detail="O descarte exige uma justificativa (motivo).")

    status_anterior = ficha.status
    ficha.status = StatusCuradoria.DESCARTADA.value

    _registrar_historico(
        db, ficha.id, usuario.id, acao,
        status_anterior, StatusCuradoria.DESCARTADA.value, motivo_limpo + origem,
    )
    _registrar_auditoria(
        db, usuario.id, acao, ficha.id, "sucesso",
        f"Ficha descartada por usuario {usuario.id}. Motivo: {motivo_limpo}{origem}",
    )
    return motivo_limpo


def _executar_arquivamento(db, ficha, usuario, motivo):
    """
    Arquiva uma ficha APROVADA (Bloco 6, 18/11/2026): a imagem sai de
    circulacao (toda liberacao do sistema exige ficha "aprovada"), mas nada
    e apagado - ficha, achados, marcacoes e historico continuam guardados.
    Exige motivo, como o descarte.
    """
    motivo_limpo = (motivo or "").strip()
    if not motivo_limpo:
        raise HTTPException(status_code=422, detail="O arquivamento exige uma justificativa (motivo).")
    if ficha.status != StatusCuradoria.APROVADA.value:
        raise HTTPException(status_code=409, detail="So uma ficha aprovada pode ser arquivada.")
    ficha.status = StatusCuradoria.ARQUIVADA.value
    _registrar_historico(db, ficha.id, usuario.id, "arquivamento",
                         StatusCuradoria.APROVADA.value, ficha.status, motivo_limpo)
    _registrar_auditoria(db, usuario.id, "arquivamento", ficha.id, "sucesso",
                         f"Ficha arquivada por usuario {usuario.id}. Motivo: {motivo_limpo}")
    return motivo_limpo


def _executar_desarquivamento(db, ficha, usuario, motivo=None):
    """
    Devolve uma ficha arquivada para "aprovada" (volta a circular). A
    anonimizacao ja foi validada na aprovacao original; a ficha nao muda.
    """
    if ficha.status != StatusCuradoria.ARQUIVADA.value:
        raise HTTPException(status_code=409, detail="So uma ficha arquivada pode ser desarquivada.")
    if not ficha.anonimizacao_validada:
        raise HTTPException(status_code=409, detail="Ficha sem anonimizacao validada nao pode voltar a circular.")
    motivo_limpo = (motivo or "").strip() or "Desarquivada."
    ficha.status = StatusCuradoria.APROVADA.value
    _registrar_historico(db, ficha.id, usuario.id, "desarquivamento",
                         StatusCuradoria.ARQUIVADA.value, ficha.status, motivo_limpo)
    _registrar_auditoria(db, usuario.id, "desarquivamento", ficha.id, "sucesso",
                         f"Ficha desarquivada por usuario {usuario.id}. {motivo_limpo}")

