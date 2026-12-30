"""Criacao e edicao da ficha de curadoria (antes de aprovar/descartar)."""

from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Response, status
from sqlalchemy import exists, or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import exigir_perfis, PERFIS_FICHA_ESCRITA
from app.modules.users import User
from app.modules.orthanc_references import DestinoImagem, OrthancReference
from app.modules.curations import Curation, CurationHistory, StatusCuradoria, TipoRadiografia
from app.modules.vocabulario import CurationTermo, TermoVocabulario
from app.modules.achados import Achado, ErroTecnico, regiao_e_origem
from app.modules.curations import AlteracaoObservada
from app.modules.segmentacoes_pessoais import religar_ao_exame

from .common import STATUS_EDITAVEIS, _buscar_ficha, _perfil_de, e_rascunho_do_professor, _registrar_auditoria, _registrar_historico, _valor, reserva_ativa
from .router import router
from .schemas import CurationCreate, CurationUpdate
from .situacao_dentaria import (
    exigir_deciduos_coerentes, exigir_dentes_validos, exigir_estruturas_no_tipo, normalizar_situacao,
)
from .tipo_automatico import sugerir_tipo_da_imagem


def _regioes_unicas(regioes) -> list[str] | None:
    """Regioes que a imagem mostra, sem repetir e na ordem recebida."""
    if regioes is None:
        return None
    return list(dict.fromkeys(v for r in regioes if (v := _valor(r)) is not None))


# ---------------------------------------------------------------------
# POST /curation/{orthanc_reference_id}  -> cria a ficha
# ---------------------------------------------------------------------
@router.post("/{orthanc_reference_id}")
def criar_curadoria(
    orthanc_reference_id: int,
    dados: CurationCreate,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """Cria a ficha de curadoria de uma imagem (status inicial: em_analise).

    Etapa C (08/11/2026):
    - PROFESSOR comeca a ficha so de imagens que ELE enviou (fila ou "so para
      mim"); ela fica como rascunho dele (sugerida_por_id) ate ele enviar ao
      curador. Abrir de novo devolve o mesmo rascunho.
    - CURADOR que abre uma sugestao ja enviada por um professor assume a
      ficha (vira o curador dela) e encontra tudo preenchido.
    """
    professor = _perfil_de(usuario) == "professor"

    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem:
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada em orthanc_references.",
        )
    if not imagem.ativo:
        raise HTTPException(
            status_code=409,
            detail=f"Imagem {orthanc_reference_id} esta desativada e nao pode receber uma nova ficha.",
        )
    if professor:
        if imagem.enviado_por_id != usuario.id or imagem.destino == DestinoImagem.ANALISE.value:
            raise HTTPException(status_code=404, detail=f"Imagem {orthanc_reference_id} nao encontrada.")
    elif imagem.destino != DestinoImagem.FILA.value:
        # etapa B (08/11/2026): so imagens da fila de curadoria recebem ficha
        raise HTTPException(
            status_code=409,
            detail="Esta imagem nao esta na fila de curadoria (e pessoal ou esta em analise).",
        )

    ja_existe = (
        db.query(Curation)
        .filter(Curation.orthanc_reference_id == orthanc_reference_id)
        .first()
    )
    if ja_existe and professor and ja_existe.sugerida_por_id == usuario.id and e_rascunho_do_professor(ja_existe):
        return _resposta_criacao(ja_existe, "Rascunho de sugestao aberto.")
    if (ja_existe and not professor and ja_existe.sugerida_por_id and ja_existe.sugestao_enviada_em is not None
            and ja_existe.curador_id is None and ja_existe.status in STATUS_EDITAVEIS):
        ja_existe.curador_id = usuario.id
        _registrar_historico(
            db, ja_existe.id, usuario.id, "sugestao_assumida",
            ja_existe.status, ja_existe.status, "Curador abriu a sugestao enviada pelo professor.",
        )
        db.commit()
        return _resposta_criacao(ja_existe, "Sugestao do professor aberta.")
    # RDX-184: o rascunho que o professor ainda nao enviou e so dele; o curador
    # nao assume (a fila ja nao o mostra). Administrador continua como antes.
    if ja_existe and e_rascunho_do_professor(ja_existe) and _perfil_de(usuario) == "curador":
        raise HTTPException(
            status_code=409,
            detail="O professor que enviou esta imagem ainda esta preenchendo a ficha. Ela aparece na fila quando ele enviar.",
        )
    # 23/11/2026: o proprio curador reabre a ficha que deixou em andamento
    # (a fila mostra essas fichas para continuar)
    if ja_existe and not professor and ja_existe.curador_id == usuario.id and ja_existe.status in STATUS_EDITAVEIS:
        return _resposta_criacao(ja_existe, "Ficha em andamento reaberta.")
    # 15/12/2026 (pedido do Luciano): a RESERVA agora e so do Salvar e vale por
    # uma semana. Reserva de OUTRO curador ainda ATIVA (salva ha menos de 7
    # dias): so o ADMINISTRADOR assume; os demais recebem 409.
    if (ja_existe and ja_existe.curador_id is not None and ja_existe.curador_id != usuario.id
            and ja_existe.status in STATUS_EDITAVEIS and reserva_ativa(ja_existe)):
        if _perfil_de(usuario) == "administrador":
            anterior = db.query(User).filter(User.id == ja_existe.curador_id).first()
            nome_anterior = anterior.nome if anterior else f"usuario {ja_existe.curador_id}"
            id_anterior = ja_existe.curador_id
            ja_existe.curador_id = usuario.id
            _registrar_historico(
                db, ja_existe.id, usuario.id, "ficha_assumida", ja_existe.status, ja_existe.status,
                f"Administrador assumiu a ficha reservada por {nome_anterior}.",
            )
            _registrar_auditoria(
                db, usuario.id, "ficha_assumida", ja_existe.id, "sucesso",
                f"Ficha {ja_existe.id} assumida pelo administrador {usuario.id}; curador anterior {id_anterior}.",
            )
            db.commit()
            return _resposta_criacao(ja_existe, "Ficha reservada assumida pelo administrador.")
        raise HTTPException(
            status_code=409,
            detail="Este exame esta reservado por outro curador (ate uma semana apos o ultimo salvamento). Peca a ele ou ao administrador.",
        )
    # 15/12/2026: SEM reserva ativa (aberta e nunca salva, ou reserva de 7 dias
    # ja expirada) - a imagem esta na fila geral; quem abre continua a curadoria
    # e vira o curador atual. So o Salvar reserva de fato.
    if ja_existe and not professor and ja_existe.status in STATUS_EDITAVEIS:
        if ja_existe.curador_id != usuario.id:
            id_anterior = ja_existe.curador_id
            ja_existe.curador_id = usuario.id
            _registrar_auditoria(
                db, usuario.id, "ficha_retomada_da_fila", ja_existe.id, "sucesso",
                f"Ficha {ja_existe.id} retomada da fila pelo curador {usuario.id} (sem reserva ativa; curador anterior {id_anterior}).",
            )
            db.commit()
        return _resposta_criacao(ja_existe, "Ficha aberta para continuar a curadoria.")
    if ja_existe:
        raise HTTPException(
            status_code=409,
            detail=f"A imagem {orthanc_reference_id} ja possui ficha (id {ja_existe.id}).",
        )

    exigir_dentes_validos(dados.dentes)

    for rotulo, valor in (("idade_min", dados.idade_min), ("idade_max", dados.idade_max)):
        if valor is not None and not (0 <= valor <= 120):
            raise HTTPException(status_code=422, detail=f"{rotulo} deve estar entre 0 e 120.")
    if (
        dados.idade_min is not None
        and dados.idade_max is not None
        and dados.idade_min > dados.idade_max
    ):
        raise HTTPException(status_code=422, detail="idade_min nao pode ser maior que idade_max.")

    if dados.tipo_radiografia is not None:
        tipo, motivo_tipo = dados.tipo_radiografia, "informado por quem abriu a ficha"
    elif imagem.tipo_preliminar_origem in ("envio", "triagem") and imagem.tipo_preliminar in {t.value for t in TipoRadiografia}:
        # 23/11/2026: quem enviou informou o tipo, ou um curador fez a triagem
        tipo, motivo_tipo = TipoRadiografia(imagem.tipo_preliminar), (
            "informado por quem enviou a imagem" if imagem.tipo_preliminar_origem == "envio" else "triagem da modalidade"
        )
    else:
        tipo, motivo_tipo = sugerir_tipo_da_imagem(imagem.orthanc_id)

    from app.modules.dados_paciente import sugestao_para_ficha
    sugestao = sugestao_para_ficha(db, orthanc_reference_id)
    ficha = Curation(
        orthanc_reference_id=orthanc_reference_id,
        # foto convertida em DICOM (Fase 1): modalidade OT, sem escala real
        modalidade="OT" if imagem.formato_entrada == "foto" else "RX",
        tipo_radiografia=tipo.value,
        dentes=dados.dentes,
        # ponto 14 (29/11/2026): sem valor na ficha, usa a faixa etaria e o
        # sexo informados no envio do estudante (ja sem identificacao)
        idade_min=dados.idade_min if dados.idade_min is not None else sugestao.get("idade_min"),
        idade_max=dados.idade_max if dados.idade_max is not None else sugestao.get("idade_max"),
        genero=_valor(dados.genero) or sugestao.get("genero"),
        achado_principal=_valor(dados.achado_principal),
        achados_detalhe=dados.achados_detalhe,
        alteracoes_observadas=[a.value for a in dados.alteracoes_observadas] if dados.alteracoes_observadas else None,
        regioes_imagem=_regioes_unicas(dados.regioes_imagem),
        qualidade_tecnica=_valor(dados.qualidade_tecnica),
        dificuldade=_valor(dados.dificuldade),
        descricao_didatica=dados.descricao_didatica,
        observacoes_internas=dados.observacoes_internas,
        status=StatusCuradoria.EM_ANALISE.value,
        anonimizacao_validada=False,
        # o rascunho do professor ainda nao tem curador (quem assumir vira o curador)
        curador_id=None if professor else usuario.id,
        sugerida_por_id=usuario.id if professor else None,
    )
    db.add(ficha)
    db.flush()

    _registrar_historico(
        db, ficha.id, usuario.id, "criacao",
        None, StatusCuradoria.EM_ANALISE.value,
        f"Ficha de curadoria criada. Tipo de radiografia: {tipo.value} ({motivo_tipo}).",
    )
    religar_ao_exame(db, ficha, imagem)
    db.commit()
    db.refresh(ficha)

    return _resposta_criacao(ficha, "Ficha de curadoria criada com sucesso.")


def _resposta_criacao(ficha: Curation, mensagem: str) -> dict:
    return {
        "mensagem": mensagem,
        "curation_id": ficha.id,
        "orthanc_reference_id": ficha.orthanc_reference_id,
        "status": ficha.status,
        "tipo_radiografia": ficha.tipo_radiografia,
        "dentes": ficha.dentes,
        "sugerida_por_id": ficha.sugerida_por_id,
    }


# ---------------------------------------------------------------------
# PATCH /curation/{curation_id}  -> edita os campos de classificacao
# ---------------------------------------------------------------------
ALTERACOES_LEGADAS = {a.value for a in AlteracaoObservada}


def _sincronizar_achados(db: Session, ficha: Curation, achados: list, usuario_id: int) -> None:
    """
    Secao unica "Achados": substitui os achados estruturados da ficha pela
    lista recebida (o frontend sempre manda o estado completo) e DERIVA os
    campos legados, para a Pesquisa avancada continuar funcionando igual:
    - alteracoes_observadas = tipos dos achados (sem repetir);
    - dentes da ficha = dentes que ja estavam + os dentes dos achados.
    Validacao identica a das rotas /curation/{id}/achados (dentes FDI,
    "outro" exige descricao).
    """
    from .achados import _normalizar_dentes, _validar_outros  # evita import circular

    # 08/11/2026: achados que sao termos do vocabulario (lista unica de
    # achados + termos). O termo precisa existir; o nome dele vira a
    # descricao do "outro" e a ficha fica LIGADA ao termo (e isso que faz a
    # imagem aparecer na Pesquisa avancada por esse termo).
    ids_termos = {item.termo_id for item in achados if item.termo_id}
    termos = {t.id: t for t in db.query(TermoVocabulario).filter(TermoVocabulario.id.in_(ids_termos))} if ids_termos else {}
    faltando = sorted(ids_termos - set(termos))
    if faltando:
        raise HTTPException(status_code=422, detail=f"Termos do vocabulário inexistentes: {faltando}")

    novos = []
    for item in achados:
        dentes = _normalizar_dentes(item.dentes, item.dente_nao_identificado)
        termo = termos.get(item.termo_id) if item.termo_id else None
        tipo = "outro" if termo else item.tipo.value
        descricao = item.descricao or (termo.termo if termo else None)
        _validar_outros(tipo, descricao)
        # 30/11/2026: regiao mandada = escolhida pelo curador; sem regiao, a
        # sugerida pelo sistema (a tela manda vazio quando so ha sugestao)
        regiao, origem = regiao_e_origem(tipo, item.regiao_anatomica.value if item.regiao_anatomica else None)
        novos.append(Achado(
            curation_id=ficha.id,
            termo_id=termo.id if termo else None,
            tipo=tipo,
            regiao_anatomica=regiao,
            regiao_origem=origem,
            dentes=dentes,
            dente_nao_identificado=item.dente_nao_identificado,
            descricao=descricao,
            marcacoes=[m.model_dump(mode="json") for m in (item.marcacoes or [])],
        ))

    # grava antes o que a lista "termos" ja ligou nesta mesma edicao: sem
    # isso o mesmo termo era inserido duas vezes e o banco recusava (500)
    db.flush()
    ligados = {t for (t,) in db.query(CurationTermo.termo_id).filter(CurationTermo.curation_id == ficha.id)}
    for termo_id in ids_termos - ligados:
        db.add(CurationTermo(curation_id=ficha.id, termo_id=termo_id, vinculado_por_id=usuario_id))
    # termo que so estava ligado por uma marcacao que saiu: desliga tambem
    # (senao a imagem continuaria aparecendo na busca por esse termo)
    antes = {t for (t,) in db.query(Achado.termo_id).filter(Achado.curation_id == ficha.id, Achado.termo_id.isnot(None))}
    saiu = antes - ids_termos
    if saiu:
        db.query(CurationTermo).filter(
            CurationTermo.curation_id == ficha.id, CurationTermo.termo_id.in_(saiu)
        ).delete(synchronize_session=False)

    db.query(Achado).filter(Achado.curation_id == ficha.id).delete(synchronize_session=False)
    for a in novos:
        db.add(a)

    tipos = list(dict.fromkeys(a.tipo for a in novos if a.tipo in ALTERACOES_LEGADAS))
    ficha.alteracoes_observadas = tipos
    dentes_achados = {d for a in novos for d in (a.dentes or [])}
    ficha.dentes = sorted(set(ficha.dentes or []) | dentes_achados)
    if novos and ficha.achado_principal == "normal":
        ficha.achado_principal = None
    _registrar_historico(
        db, ficha.id, usuario_id, "achados_atualizados",
        ficha.status, ficha.status, f"{len(novos)} achado(s) registrado(s) na secao Achados.",
    )


@router.patch("/{curation_id}")
def editar_curadoria(
    curation_id: int,
    dados: CurationUpdate,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """
    Atualiza parcialmente os campos de classificacao de uma ficha (so os
    campos enviados). Nao altera `status` - isso continua exclusivo de
    approve/discard/request-review/apply-review-decision. So permite editar
    fichas ainda 'pendente' ou 'em_analise'.
    """
    ficha = _buscar_ficha(db, curation_id, usuario, escrita=True)

    if ficha.status not in STATUS_EDITAVEIS:
        raise HTTPException(
            status_code=409,
            detail=(
                f"A ficha {curation_id} esta '{ficha.status}' (ja finalizada ou em "
                f"revisao) e nao pode mais ser editada."
            ),
        )

    # 15/12/2026 (pedido do Luciano): nao deixa salvar por cima da reserva ATIVA
    # de outro curador (quem salvou primeiro fica com a ficha por uma semana). O
    # administrador pode editar mesmo assim.
    if (ficha.curador_id is not None and ficha.curador_id != usuario.id
            and reserva_ativa(ficha) and _perfil_de(usuario) != "administrador"):
        raise HTTPException(
            status_code=409,
            detail="Este exame esta reservado por outro curador. Peca a ele ou ao administrador.",
        )

    exigir_dentes_validos(dados.dentes)
    situacao_nova = normalizar_situacao(dados.situacao_dentes) if dados.situacao_dentes is not None else ficha.situacao_dentes
    exigir_deciduos_coerentes(
        (dados.denticao.value if dados.denticao else None) if "denticao" in dados.model_fields_set else ficha.denticao,
        dados.dentes if dados.dentes is not None else ficha.dentes,
        situacao_nova,
    )
    if dados.estruturas_extradentais is not None:
        exigir_estruturas_no_tipo(
            dados.estruturas_extradentais,
            dados.tipo_radiografia.value if dados.tipo_radiografia is not None else ficha.tipo_radiografia,
        )

    # nestes campos, null enviado de proposito esvazia; campo ausente continua sem mudar nada (RDX-269)
    enviados = dados.model_fields_set
    idade_min_final = dados.idade_min if "idade_min" in enviados else ficha.idade_min
    idade_max_final = dados.idade_max if "idade_max" in enviados else ficha.idade_max
    for rotulo, valor in (("idade_min", idade_min_final), ("idade_max", idade_max_final)):
        if valor is not None and not (0 <= valor <= 120):
            raise HTTPException(status_code=422, detail=f"{rotulo} deve estar entre 0 e 120.")
    if (
        idade_min_final is not None
        and idade_max_final is not None
        and idade_min_final > idade_max_final
    ):
        raise HTTPException(status_code=422, detail="idade_min nao pode ser maior que idade_max.")

    if dados.modalidade is not None:
        ficha.modalidade = dados.modalidade.value
    # P7 (13/12/2026): modo de curadoria (completa / metadados)
    if dados.modo_curadoria is not None and dados.modo_curadoria != ficha.modo_curadoria:
        _registrar_historico(
            db, ficha.id, usuario.id, "modo_curadoria",
            ficha.status, ficha.status,
            f"Modo de curadoria alterado para '{dados.modo_curadoria}'.",
        )
        ficha.modo_curadoria = dados.modo_curadoria
    if dados.tipo_radiografia is not None:
        ficha.tipo_radiografia = dados.tipo_radiografia.value
    if dados.dentes is not None:
        ficha.dentes = dados.dentes
    if "denticao" in enviados:
        ficha.denticao = dados.denticao.value if dados.denticao else None
    if dados.situacao_dentes is not None:
        ficha.situacao_dentes = situacao_nova
    if dados.estruturas_extradentais is not None:
        ficha.estruturas_extradentais = list(dict.fromkeys(e.value for e in dados.estruturas_extradentais)) or None
    ficha.idade_min, ficha.idade_max = idade_min_final, idade_max_final
    if "genero" in enviados:
        ficha.genero = dados.genero.value if dados.genero else None
    if dados.achado_principal is not None:
        ficha.achado_principal = dados.achado_principal.value
    if dados.marcacoes is not None:
        ficha.marcacoes = [m.model_dump(mode="json") for m in dados.marcacoes]
    if dados.medidas is not None:
        ficha.medidas = [m.model_dump(mode="json") for m in dados.medidas]
    if dados.achados_detalhe is not None:
        ficha.achados_detalhe = dados.achados_detalhe
    if dados.alteracoes_observadas is not None:
        ficha.alteracoes_observadas = [a.value for a in dados.alteracoes_observadas]
    if dados.regioes_imagem is not None:
        ficha.regioes_imagem = _regioes_unicas(dados.regioes_imagem)
    if "qualidade_tecnica" in enviados:
        ficha.qualidade_tecnica = dados.qualidade_tecnica.value if dados.qualidade_tecnica else None
    if dados.dificuldade is not None:
        ficha.dificuldade = dados.dificuldade.value
    if dados.descricao_didatica is not None:
        ficha.descricao_didatica = dados.descricao_didatica
    if dados.observacoes_internas is not None:
        ficha.observacoes_internas = dados.observacoes_internas
    if dados.informacoes_adicionais is not None:
        ficha.informacoes_adicionais = dados.informacoes_adicionais.strip() or None
    if dados.anonimizacao_validada is not None:
        ficha.anonimizacao_validada = dados.anonimizacao_validada
    if dados.origem is not None and ficha.orthanc_reference is not None:
        ficha.orthanc_reference.origem = dados.origem.value
    if dados.termos is not None:
        ids_validos = {
            t for (t,) in db.query(TermoVocabulario.id).filter(TermoVocabulario.id.in_(set(dados.termos))).all()
        }
        invalidos = sorted(set(dados.termos) - ids_validos)
        if invalidos:
            raise HTTPException(status_code=422, detail=f"Termos do vocabulário inexistentes: {invalidos}")
        atuais = {
            c.termo_id: c for c in db.query(CurationTermo).filter(CurationTermo.curation_id == ficha.id).all()
        }
        for termo_id, ligacao in atuais.items():
            if termo_id not in ids_validos:
                db.delete(ligacao)
        for termo_id in ids_validos - set(atuais):
            db.add(CurationTermo(curation_id=ficha.id, termo_id=termo_id, vinculado_por_id=usuario.id))
    if dados.achados is not None:
        _sincronizar_achados(db, ficha, dados.achados, usuario.id)
    if dados.sem_alteracoes is not None:
        tem_achados = (
            len(dados.achados) > 0
            if dados.achados is not None
            else db.query(Achado.id).filter(Achado.curation_id == ficha.id).first() is not None
        )
        if dados.sem_alteracoes:
            if tem_achados:
                raise HTTPException(
                    status_code=422,
                    detail="Uma imagem com achados registrados não pode ser marcada como 'sem alterações'.",
                )
            ficha.achado_principal = "normal"
        elif ficha.achado_principal == "normal":
            ficha.achado_principal = None
    if dados.erros_tecnicos is not None:
        from .erros_tecnicos import exigir_erro_compativel  # evita import circular
        for e in dados.erros_tecnicos:
            exigir_erro_compativel(e.value, ficha.tipo_radiografia)
        # lista completa (substitui): um registro por tipo, sem repetir
        db.query(ErroTecnico).filter(ErroTecnico.curation_id == ficha.id).delete(synchronize_session=False)
        for tipo in dict.fromkeys(e.value for e in dados.erros_tecnicos):
            db.add(ErroTecnico(curation_id=ficha.id, tipo=tipo))
        _registrar_historico(
            db, ficha.id, usuario.id, "erros_tecnicos_atualizados",
            ficha.status, ficha.status, f"{len(dados.erros_tecnicos)} erro(s) tecnico(s) registrado(s).",
        )
    if dados.origem_voz:
        _registrar_auditoria(
            db, usuario.id, "preenchimento_por_voz", ficha.id, "sucesso",
            f"Ficha {ficha.id} editada com apoio da curadoria por voz.",
        )

    # 15/12/2026: o Salvar reserva a ficha para este curador e RENOVA a janela de
    # uma semana a cada salvamento (so o Salvar reserva; abrir nao prende mais).
    # O admin editando a ficha de outro nao rouba o dono (isso so acontece ao
    # "assumir" na abertura). O rascunho do professor (sugestao ainda nao
    # enviada) NAO e reservado: ele mantem curador_id None ate um curador
    # assumir a sugestao - senao o handoff professor->curador quebraria.
    if not e_rascunho_do_professor(ficha):
        if _perfil_de(usuario) != "administrador" or ficha.curador_id is None:
            ficha.curador_id = usuario.id
    ficha.salvo_em = datetime.now(timezone.utc)
    _registrar_historico(
        db, ficha.id, usuario.id, "edicao",
        ficha.status, ficha.status, "Campos de classificacao da ficha editados.",
    )
    _registrar_auditoria(
        db, usuario.id, "edicao_curadoria", ficha.id, "sucesso",
        f"Ficha {ficha.id} editada por usuario {usuario.id}.",
    )
    db.commit()
    db.refresh(ficha)

    return {
        "mensagem": "Ficha atualizada com sucesso.",
        "id": ficha.id,
        "orthanc_reference_id": ficha.orthanc_reference_id,
        "modalidade": ficha.modalidade,
        "tipo_radiografia": ficha.tipo_radiografia,
        "dentes": ficha.dentes,
        "idade_min": ficha.idade_min,
        "idade_max": ficha.idade_max,
        "genero": ficha.genero,
        "achado_principal": ficha.achado_principal,
        "achados_detalhe": ficha.achados_detalhe,
        "alteracoes_observadas": ficha.alteracoes_observadas,
        "regioes_imagem": ficha.regioes_imagem,
        "denticao": ficha.denticao,
        "situacao_dentes": ficha.situacao_dentes,
        "estruturas_extradentais": ficha.estruturas_extradentais,
        "qualidade_tecnica": ficha.qualidade_tecnica,
        "dificuldade": ficha.dificuldade,
        "descricao_didatica": ficha.descricao_didatica,
        "observacoes_internas": ficha.observacoes_internas,
        "informacoes_adicionais": ficha.informacoes_adicionais,
        "status": ficha.status,
        "anonimizacao_validada": ficha.anonimizacao_validada,
        "modo_curadoria": ficha.modo_curadoria,
        "origem": ficha.orthanc_reference.origem if ficha.orthanc_reference else None,
        "atualizado_em": ficha.atualizado_em.isoformat() if ficha.atualizado_em else None,
        "salvo_em": ficha.salvo_em.isoformat() if ficha.salvo_em else None,
    }


def _tem_trabalho_ligado(db: Session, curation_id: int, da_ficha: tuple[str, ...] = (CurationHistory.__tablename__,)) -> bool:
    """
    A ficha tem algo alem do historico: pintura (pessoal ou oficial), anexo,
    anotacao... Olha TODAS as tabelas que apontam para a ficha, para que uma
    tabela criada no futuro ja nasca protegida. `da_ficha`: as que fazem parte dela.
    """
    ligacoes = [
        coluna
        for tabela in Curation.metadata.tables.values()
        if tabela.name not in da_ficha
        for coluna in tabela.columns
        if any(fk.target_fullname == "curations.id" for fk in coluna.foreign_keys)
    ]
    return bool(db.query(or_(*(exists().where(c == curation_id) for c in ligacoes))).scalar())


@router.post("/{curation_id}/soltar", status_code=status.HTTP_204_NO_CONTENT)
def soltar_ficha_nao_salva(
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """
    Item 5 (08/12/2026): o curador abriu a imagem mas NAO salvou e esta saindo.
    Solta a reserva - apaga a ficha "aberta e nao salva" para a imagem voltar a
    fila. So apaga se: e do proprio curador, ainda esta editavel e NUNCA foi
    salva (salvo_em NULL). Se ja foi salva (rascunho), NAO apaga - fica para o
    curador reabrir (requisito 5.2). Tambem fica se ja houver trabalho ligado a
    ela (N1-01, 22/12/2026). Idempotente: devolve 204 de qualquer jeito.
    """
    # trava a ficha: uma pintura que chega neste instante espera, em vez de ser
    # gravada entre a conferencia e o apagamento e sumir junto
    ficha = db.query(Curation).filter(Curation.id == curation_id).with_for_update().first()
    if (
        ficha is not None
        and ficha.curador_id == usuario.id
        and ficha.status in STATUS_EDITAVEIS
        and ficha.salvo_em is None
        and not _tem_trabalho_ligado(db, curation_id)
    ):
        # so tem o historico de criacao: apaga isso e a ficha
        db.query(CurationHistory).filter(CurationHistory.curation_id == ficha.id).delete(synchronize_session=False)
        _registrar_auditoria(
            db, usuario.id, "ficha_nao_salva_solta", ficha.id, "sucesso",
            f"Ficha {ficha.id} (aberta e nao salva) solta pelo curador {usuario.id}; imagem volta a fila.",
        )
        db.delete(ficha)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# o que o Salvar da ficha grava em tabelas proprias: sai junto com o rascunho
_CONTEUDO_DA_FICHA = (Achado, ErroTecnico, CurationTermo, CurationHistory)


def _motivo_para_nao_apagar(db: Session, ficha: Curation, usuario: User) -> str | None:
    """RDX-261: desistir apaga so o rascunho que e inteiro da propria pessoa."""
    do_professor = _perfil_de(usuario) == "professor"
    dono = ficha.sugerida_por_id if do_professor else ficha.curador_id
    if dono != usuario.id or ficha.status not in STATUS_EDITAVEIS:
        return "Só quem está fazendo o rascunho pode desistir dele, e só antes de aprovar, descartar ou pedir segunda opinião."
    if not do_professor and ficha.sugerida_por_id is not None:
        return "Esta ficha começou com um professor. Para não apagar o trabalho dele, use Descartar, com o motivo."
    historico = db.query(CurationHistory).filter(CurationHistory.curation_id == ficha.id).all()
    estados = {h.status_anterior for h in historico} | {h.status_novo for h in historico}
    if estados - {None, *STATUS_EDITAVEIS}:
        return "Esta ficha já passou por uma decisão, como a aprovação. Ela não é só um rascunho e não pode ser apagada."
    if any(h.usuario_id != usuario.id for h in historico):
        return "Outra pessoa também trabalhou nesta ficha. Para não apagar o trabalho dela, use Descartar, com o motivo."
    if _tem_trabalho_ligado(db, ficha.id, tuple(m.__tablename__ for m in _CONTEUDO_DA_FICHA)):
        return "Esta ficha tem pintura, anexo, anotação ou outro trabalho ligado a ela. Apague esse trabalho antes, ou use Descartar, com o motivo."
    return None


@router.post("/{curation_id}/desistir", status_code=status.HTTP_204_NO_CONTENT)
def desistir_do_rascunho(
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """
    RDX-261 (30/12/2026): apaga o rascunho JA salvo, a pedido da propria pessoa, e
    a imagem volta para a fila. Recusa (409, com o motivo) se houver trabalho de
    outra pessoa, uma decisao anterior ou algo ligado a ficha. O que mudou na
    propria imagem (giro, tarja) continua.
    """
    _buscar_ficha(db, curation_id, usuario, escrita=True)  # 404 para quem nao pode ver a ficha
    # trava como em soltar: o que chega neste instante espera, em vez de sumir junto
    ficha = db.query(Curation).filter(Curation.id == curation_id).populate_existing().with_for_update().first()
    if ficha is None:
        raise HTTPException(status_code=404, detail="Esta ficha não existe mais.")
    motivo = _motivo_para_nao_apagar(db, ficha, usuario)
    if motivo:
        raise HTTPException(status_code=409, detail=motivo)
    for modelo in _CONTEUDO_DA_FICHA:
        db.query(modelo).filter(modelo.curation_id == ficha.id).delete(synchronize_session=False)
    _registrar_auditoria(
        db, usuario.id, "rascunho_desistido", ficha.id, "sucesso",
        f"Rascunho {ficha.id} apagado a pedido de quem o fez (usuario {usuario.id}); imagem {ficha.orthanc_reference_id} volta a fila.",
    )
    db.expire(ficha)
    db.query(Curation).filter(Curation.id == curation_id).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
