"""
ACRESCENTAR UM PEDACO A PINTURA DA TOMOGRAFIA (RDX-366, 02/01/2027).

  POST /segmentacoes/ficha/{id}/estrutura-acrescentar -> poe os voxels pedidos nos cortes axiais

O Radix propoe, na janela 3D, a tinta que falta na borda do dente (frontend/src/lib/completarTinta.ts). Aqui nada e decidido:
o servidor so poe o que a pessoa aceitou, e confere de novo as outras estruturas e a linha escudo, que podem ter mudado
desde a previa. Entra em todos os cortes, ou em nenhum.

Cada corte guarda como estava, em "Versoes anteriores", e a auditoria diz quem aceitou e quanto entrou. Para voltar atras,
vale o pedido de segmentacoes_retirada_router (.../estrutura-tirar/desfazer): o corte que nasceu aqui volta a ficar vazio.
Quem pode: as mesmas pessoas que pintam em cada area (ver _abrir). A tomografia nao muda.
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.curation.common import _registrar_auditoria
from app.modules.segmentacao3d import ler_mascara_png
from app.modules.segmentacoes import MAX_CORTES_PINTADOS_POR_FICHA, SegmentacaoCuradoria, mascara_de_pontos, mascara_para_exibir
from app.modules.segmentacoes_escudo import escudo_da_estrutura, esperar_a_vez, tubo_no_corte
from app.modules.segmentacoes_escudo_router import _abrir
from app.modules.segmentacoes_ocupacao import ocupados_na_caixa
from app.modules.segmentacoes_pessoais import MAX_CORTES_PESSOAIS_POR_FICHA, SegmentacaoPessoal
from app.modules.segmentacoes_retirada_router import PacoteDeVoxels, no_tamanho_da_mascara, secao_do_pedaco
from app.modules.segmentacoes_router import _grade_da_tomografia, _limiar_efetivo, _linhas_da_area
from app.modules.segmentacoes_versoes import guardar_versao
from app.modules.users import User

router = APIRouter(prefix="/segmentacoes/ficha/{curation_id}/estrutura-acrescentar", tags=["Segmentacao (pintura de estruturas)"])


@router.post("")
def acrescentar(curation_id: int, pedido: PacoteDeVoxels, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Devolve os cortes que mudaram, com o que havia neles, para desfazer. Repetir o pedido, porque a
    resposta se perdeu, nao acrescenta mais nada."""
    ficha, area = _abrir(db, usuario, curation_id, pedido.pessoal, mudar=True)
    pedaco = pedido.voxels()
    _g, grade, _origem = _grade_da_tomografia(db, ficha)  # antes da vez: pode demorar
    pedido.conferir_lugar(grade)
    esperar_a_vez(db, area)
    modelo = SegmentacaoPessoal if pedido.pessoal else SegmentacaoCuradoria
    todas = _linhas_da_area(db, ficha, usuario, pedido.pessoal).with_for_update().populate_existing().all()
    alvo = pedido.nome.strip().lower()
    minhas = [s for s in todas if s.nome.strip().lower() == alvo]
    axiais: dict[int, SegmentacaoPessoal | SegmentacaoCuradoria] = {}
    for s in minhas:
        if s.plano == "axial":
            axiais.setdefault(s.corte, s)  # ha nomes repetidos em exames antigos: vale a primeira, como na tela
    if not axiais:
        raise HTTPException(status_code=404, detail="Esta estrutura não tem mais pintura no axial.")
    escudo = escudo_da_estrutura(db, area, pedido.nome)
    outras = [s for s in todas if s.nome.strip().lower() != alvo]
    ocupado = ocupados_na_caixa(outras, escudo, grade, (*pedido.inicio, *pedido.dimensoes))
    pedaco = pedaco & ~ocupado

    mudaram: list[tuple] = []
    pixels = novos = 0
    modelo_do_corte = minhas[-1]
    faixa = _limiar_efetivo(minhas)
    for k in range(pedido.dimensoes[2]):
        corte = pedido.inicio[2] + k
        secao = secao_do_pedaco(pedaco, pedido.inicio, grade, "axial", corte)
        if secao is None:
            continue
        s = axiais.get(corte)
        perto = s or axiais[min(axiais, key=lambda c: abs(c - corte))]  # o corte novo tem o tamanho do vizinho
        entra = no_tamanho_da_mascara(secao, (perto.altura, perto.largura))
        proibido = secao_do_pedaco(ocupado, pedido.inicio, grade, "axial", corte)
        if proibido is not None:  # o ponto da mascara que vale por varios voxels nao entra se um deles e de outra estrutura
            entra &= ~no_tamanho_da_mascara(proibido, entra.shape, inteiro=False)
        if escudo is not None and escudo.ligada:  # de novo, no tamanho da mascara: em exame maior que ela, a borda e outra
            entra &= tubo_no_corte(escudo, "axial", corte, perto.largura, perto.altura)
        if s is not None:
            mascara = ler_mascara_png(s.mascara)
            entra &= ~mascara
        if not entra.any():
            continue
        pixels += int(entra.sum())
        if s is not None:
            mudaram.append((s, mascara_para_exibir(s.mascara), s.atualizado_em.isoformat()))
            png = mascara_de_pontos(mascara | entra)
            guardar_versao(db, s, png, sempre=True)
            s.mascara = png
            continue
        novos += 1
        do_exame = {"usuario_id": usuario.id, "orthanc_reference_id": perto.orthanc_reference_id, "series_instance_uid": perto.series_instance_uid} if pedido.pessoal else {"criado_por_id": usuario.id}
        s = modelo(
            **do_exame, curation_id=ficha.id, nome=modelo_do_corte.nome, dente=next((x.dente for x in minhas if x.dente), None), cor=modelo_do_corte.cor,
            mascara=mascara_de_pontos(entra), largura=perto.largura, altura=perto.altura, plano="axial", corte=corte, limiar_min=faixa[0], limiar_max=faixa[1],
        )
        db.add(s)
        mudaram.append((s, mascara_para_exibir(mascara_de_pontos(entra & False)), None))
    limite = MAX_CORTES_PESSOAIS_POR_FICHA if pedido.pessoal else MAX_CORTES_PINTADOS_POR_FICHA
    if novos and len(todas) + novos > limite:
        raise HTTPException(status_code=422, detail=f"Não coube: o limite é de {limite} cortes pintados por tomografia.")
    if mudaram:
        db.flush()  # antes da auditoria (RDX-141)
        _registrar_auditoria(
            db, usuario.id, f"segmentacao_{'pessoal_' if pedido.pessoal else ''}tinta_completada", ficha.id, "sucesso",
            f"Estrutura '{modelo_do_corte.nome}': a pessoa aceitou a tinta proposta na borda, em {len(mudaram)} corte(s), {novos} novo(s) ({pixels} pixels).",
        )
    # antes do commit: depois dele, a versao ja podia ser a de um traco que esperava a vez (RDX-373)
    itens = [{"id": s.id, "versao": s.atualizado_em.isoformat(), "versao_antes": era, "anterior": antes} for s, antes, era in mudaram]
    db.commit()
    return {"itens": itens, "pixels": pixels}
