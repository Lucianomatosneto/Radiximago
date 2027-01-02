"""
PINTURA PESSOAL DE ESTRUTURAS — rotas (20/12/2026, revisão da D16).

Camada PESSOAL: qualquer perfil que pode ABRIR a imagem pinta estruturas para
uso próprio (privadas por dono). Diferente da curadoria (só curador/admin, camada
oficial que todos veem). Reaproveita os schemas e a sanitização da curadoria.

- GET    /segmentacoes-pessoais/ficha/{id}  -> as MINHAS pinturas desta imagem
- POST   /segmentacoes-pessoais/ficha/{id}  -> cria uma pintura minha
- POST   /segmentacoes-pessoais/ficha/{id}/lote -> a mesma estrutura em varios cortes, de uma vez
- POST   /segmentacoes-pessoais/ficha/{id}/lote/desfazer -> volta os cortes de um lote ao que eram
- PATCH  /segmentacoes-pessoais/{id}        -> altera uma pintura MINHA
- DELETE /segmentacoes-pessoais/{id}        -> apaga uma pintura MINHA
- DELETE /segmentacoes-pessoais/ficha/{id}/estrutura?nome= -> a estrutura em todos os cortes
- PUT    /segmentacoes-pessoais/ficha/{id}/estrutura-nome -> troca o nome em todos os cortes
- GET    /segmentacoes-pessoais/ficha/{id}/apagadas -> as que da para recuperar
- POST   /segmentacoes-pessoais/ficha/{id}/apagadas/{lote}/recuperar -> traz de volta

Segurança/LGPD: só o DONO vê/edita/apaga (outro recebe 404, sem revelar que
existe). A imagem precisa estar visível para quem pinta (_pode_ver). Cada ação
é auditada. A imagem original nunca é alterada (máscara = papel vegetal).
"""

from datetime import datetime
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.curations import Curation
from app.modules.curation.common import _registrar_auditoria
from app.modules.planos import PLANO_PAGO, exigir_plano_minimo
from app.modules.segmentacoes import (
    MAX_CORTES_PINTADOS_POR_FICHA,
    MAX_SEGMENTACOES_POR_FICHA,
    MascaraInvalida,
    SegmentacaoCuradoria,
    mascara_para_exibir,
    pixels_pintados,
    sanitizar_mascara,
    somar_mascaras,
)
from app.modules.segmentacoes_apagadas import NaoCabe, apagar_estrutura, listar_apagadas, recuperar_estrutura
from app.modules.segmentacoes_dentes import DenteRapido, dente_da_estrutura, desfez, faixa_de, guardar_dente, listar_dentes
from app.modules.segmentacoes_escudo import EscudoDaEstrutura, area_da_ficha, copiar_escudo, escudo_da_estrutura, esperar_a_vez
from app.modules.pintura_e_giro import conferir_imagem, esperar_o_giro, imagem_da_pintura, segurar_imagem
from app.modules.segmentacoes_pessoais import (
    MAX_CORTES_PESSOAIS_POR_FICHA,
    MAX_CORTES_POR_LOTE,
    MAX_SEGMENTACOES_PESSOAIS_POR_FICHA,
    SegmentacaoPessoal,
    minhas_neste_exame,
)
from app.modules.segmentacoes_router import (
    Cor,
    Nome,
    NomeDaEstrutura,
    SegmentacaoAlteracao,
    SegmentacaoEntrada,
    _exigir_pintor,
    _ficha,
    _pode_ver,
    _validar_cor,
    _validar_dente,
    conferir_escudo,
    conferir_escudo_na_mudanca,
    conferir_versao,
    trocar_nome,
)
from app.modules.segmentacoes_versoes import guardar_versao, listar_versoes
from app.modules.users import User

router = APIRouter(prefix="/segmentacoes-pessoais", tags=["Pintura pessoal de estruturas"])


def _sanitizar(texto: str) -> tuple[bytes, int, int]:
    try:
        return sanitizar_mascara(texto)
    except MascaraInvalida as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro


def _saida(s: SegmentacaoPessoal, ficha_id: int | None = None) -> dict:
    return {
        "id": s.id,
        "curation_id": ficha_id or s.curation_id,
        "nome": s.nome,
        "dente": s.dente,
        "cor": s.cor,
        "largura": s.largura,
        "altura": s.altura,
        "mascara": mascara_para_exibir(s.mascara),
        "pixels": pixels_pintados(s.mascara),  # 0 = criada e nunca pintada, ou toda apagada
        "plano": s.plano,
        "corte": s.corte,
        "limiar_min": s.limiar_min,
        "limiar_max": s.limiar_max,
        "pessoal": True,
        "atualizado_em": s.atualizado_em.isoformat() if s.atualizado_em else None,
    }


@router.get("/ficha/{curation_id}")
def listar(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    itens = (
        db.query(SegmentacaoPessoal)
        .filter(minhas_neste_exame(ficha, usuario.id))
        .order_by(SegmentacaoPessoal.id)
        .all()
    )
    return {"curation_id": ficha.id, "itens": [_saida(s, ficha.id) for s in itens]}


@router.post("/ficha/{curation_id}", status_code=201)
def criar(
    curation_id: int,
    dados: SegmentacaoEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    # 21/12/2026: o paint (mesmo pessoal) faz parte do plano Pago (equipe isenta).
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    na_tc = dados.plano is not None
    if not na_tc:
        segurar_imagem(db, ficha.orthanc_reference_id)
    total = (
        db.query(SegmentacaoPessoal)
        .filter(
            minhas_neste_exame(ficha, usuario.id),
            SegmentacaoPessoal.plano.isnot(None) if na_tc else SegmentacaoPessoal.plano.is_(None),
        )
        .count()
    )
    limite = MAX_CORTES_PESSOAIS_POR_FICHA if na_tc else MAX_SEGMENTACOES_PESSOAIS_POR_FICHA
    if total >= limite:
        raise HTTPException(
            status_code=422,
            detail=f"Limite de {limite} cortes pintados por tomografia." if na_tc else f"Limite de {limite} estruturas por imagem.",
        )
    png, largura, altura = _sanitizar(dados.mascara)
    if na_tc:
        conferir_escudo(escudo_da_estrutura(db, area_da_ficha(ficha, usuario.id), dados.nome), dados.plano, dados.corte, None, png)
    nova = SegmentacaoPessoal(
        usuario_id=usuario.id, curation_id=ficha.id, orthanc_reference_id=ficha.orthanc_reference_id,
        series_instance_uid=ficha.orthanc_reference.series_instance_uid,
        nome=dados.nome.strip(), dente=dados.dente, cor=dados.cor,
        mascara=png, largura=largura, altura=altura, plano=dados.plano, corte=dados.corte,
        limiar_min=dados.limiar_min, limiar_max=dados.limiar_max,
    )
    db.add(nova)
    db.flush()
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_criada", ficha.id, "sucesso",
        f"Pintura pessoal '{nova.nome}' (id {nova.id}) criada; {pixels_pintados(png)} pixels em {largura}x{altura}"
        + (f" no corte {nova.corte} do plano {nova.plano}." if na_tc else "."),
    )
    # a resposta antes do commit: depois dele, a versao ja podia ser a de um traco de outra aba (RDX-373)
    db.flush()
    saida = _saida(nova)
    db.commit()
    return saida


# ---------------------------------------------------------------- varios cortes de uma vez
# RDX-042 (24/12/2026): a semente em 3D pinta uma centena de cortes. Um pedido por
# corte deixaria a estrutura pela metade se a rede caisse. Aqui ou entra tudo, ou nada.
MascaraDoLote = Annotated[str, Field(min_length=1, max_length=400_000)]
MAX_CARACTERES_DO_LOTE = 20_000_000


# separa esta fila das outras do PostgreSQL (a do login e 8301)
_FILA_DO_LOTE = 8302


def _esperar_a_vez(db: Session, usuario_id: int) -> None:
    """Um lote por pessoa de cada vez, ate o commit. Sem isto, o pedido repetido
    enquanto o primeiro ainda grava criaria cada corte duas vezes."""
    db.execute(text("SELECT pg_advisory_xact_lock(:fila, :pessoa)"), {"fila": _FILA_DO_LOTE, "pessoa": usuario_id})


def _limitar_total(mascaras: list[str]) -> None:
    if sum(map(len, mascaras)) > MAX_CARACTERES_DO_LOTE:
        raise ValueError("Pintura grande demais para gravar de uma vez.")


class CorteDoLote(BaseModel):
    plano: Literal["axial", "sagital", "coronal"]
    corte: int = Field(ge=0, le=100000)
    mascara: MascaraDoLote


class LoteEntrada(BaseModel):
    nome: Nome
    dente: Optional[int] = None
    cor: Cor
    cortes: Annotated[list[CorteDoLote], Field(min_length=1, max_length=MAX_CORTES_POR_LOTE)]
    # RDX-207: os pontos de que a conta partiu, para reabrir o exame com eles
    dente_rapido: Optional[DenteRapido] = None
    # a pintura que a estrutura ja tem sai, e vai para as apagadas; sem isto, soma
    trocar: bool = False

    _cor = field_validator("cor")(_validar_cor)
    _dente = field_validator("dente")(_validar_dente)

    @model_validator(mode="after")
    def _conferir(self):
        if len({(c.plano, c.corte) for c in self.cortes}) != len(self.cortes):
            raise ValueError("Corte repetido.")
        _limitar_total([c.mascara for c in self.cortes])
        return self


def _faixa_da_estrutura(db: Session, ficha: Curation, usuario_id: int, nome: str) -> tuple[float | None, float | None]:
    cortes = db.query(SegmentacaoPessoal).filter(
        minhas_neste_exame(ficha, usuario_id), SegmentacaoPessoal.plano.isnot(None),
        func.lower(func.trim(SegmentacaoPessoal.nome)) == nome.lower()).order_by(SegmentacaoPessoal.id).all()
    if cortes:
        return faixa_de(cortes)
    antes = dente_da_estrutura(db, area_da_ficha(ficha, usuario_id), nome)
    return (antes.limiar_min, antes.limiar_max) if antes else (None, None)


def _ja_entrou(db: Session, ficha: Curation, usuario_id: int, dados: LoteEntrada) -> bool:
    """O pedido de trocar repetido, porque a resposta se perdeu: a estrutura ja e exatamente esta."""
    atuais = {
        (s.plano, s.corte): s.mascara
        for s in db.query(SegmentacaoPessoal).filter(
            minhas_neste_exame(ficha, usuario_id), SegmentacaoPessoal.plano.isnot(None),
            func.lower(func.trim(SegmentacaoPessoal.nome)) == dados.nome.strip().lower())
    }
    return atuais == {(c.plano, c.corte): _sanitizar(c.mascara)[0] for c in dados.cortes}


@router.post("/ficha/{curation_id}/lote", status_code=201)
def pintar_varios_cortes(
    curation_id: int,
    dados: LoteEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """SOMA a pintura a cada corte: nada do que ja estava pintado sai. Por isso
    repetir o pedido, quando a resposta se perdeu no caminho, nao estraga nada.
    Devolve so os cortes que mudaram, com o que havia neles, para desfazer.
    Com `trocar`, a pintura anterior sai no mesmo commit, e da para recuperar por 30 dias."""
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    nome = dados.nome.strip()
    _esperar_a_vez(db, usuario.id)
    trocados = None
    # o filtro de densidade e da estrutura, e entra no volume: refazer o dente nao pode tira-lo em silencio
    faixa = _faixa_da_estrutura(db, ficha, usuario.id, nome) if dados.dente_rapido is not None else (None, None)
    if dados.trocar and not _ja_entrou(db, ficha, usuario.id, dados):
        trocados = apagar_estrutura(db, ficha, usuario.id, nome, so_a_pintura=True)
    minhas = (
        db.query(SegmentacaoPessoal)
        .filter(minhas_neste_exame(ficha, usuario.id), SegmentacaoPessoal.plano.isnot(None))
        .order_by(SegmentacaoPessoal.id)
        .with_for_update()
        .populate_existing()
        .all()
    )
    # ha nomes repetidos em exames antigos: vale a primeira, como na tela
    existentes: dict[tuple[str | None, int | None], SegmentacaoPessoal] = {}
    for s in minhas:
        if s.nome.strip().lower() == nome.lower():
            existentes.setdefault((s.plano, s.corte), s)
    novas = sum((c.plano, c.corte) not in existentes for c in dados.cortes)
    if len(minhas) + novas > MAX_CORTES_PESSOAIS_POR_FICHA:
        raise HTTPException(
            status_code=422,
            detail=f"Não coube: esta pintura precisa de {novas} cortes novos, e só há lugar para "
            f"{max(0, MAX_CORTES_PESSOAIS_POR_FICHA - len(minhas))}. O limite é de {MAX_CORTES_PESSOAIS_POR_FICHA} cortes pintados por tomografia.",
        )
    escudo = escudo_da_estrutura(db, area_da_ficha(ficha, usuario.id), nome)
    mudaram: list[tuple[SegmentacaoPessoal, str | None]] = []
    for c in dados.cortes:
        png, largura, altura = _sanitizar(c.mascara)
        s = existentes.get((c.plano, c.corte))
        conferir_escudo(escudo, c.plano, c.corte, s.mascara if s else None, png)
        if s is None:
            s = SegmentacaoPessoal(
                usuario_id=usuario.id, curation_id=ficha.id, orthanc_reference_id=ficha.orthanc_reference_id,
                series_instance_uid=ficha.orthanc_reference.series_instance_uid,
                nome=nome, dente=dados.dente, cor=dados.cor,
                mascara=png, largura=largura, altura=altura, plano=c.plano, corte=c.corte,
                limiar_min=faixa[0], limiar_max=faixa[1],
            )
            db.add(s)
            mudaram.append((s, None))
            continue
        try:
            soma = somar_mascaras(s.mascara, png)
        except MascaraInvalida as erro:
            raise HTTPException(status_code=422, detail=f"Corte {c.corte + 1}: {erro}") from erro
        if soma == s.mascara:
            continue
        mudaram.append((s, mascara_para_exibir(s.mascara)))
        guardar_versao(db, s, soma)
        s.mascara = soma
    if dados.dente_rapido is not None:
        db.flush()  # o corte novo ja conta como desta estrutura
        area = area_da_ficha(ficha, usuario.id)
        guardar_dente(db, area, nome, dados.dente_rapido, mudaram, {s.nome.strip().lower() for s in minhas} | {nome.lower()})
    if mudaram:
        _registrar_auditoria(
            db, usuario.id, "segmentacao_pessoal_em_lote", ficha.id, "sucesso",
            f"Pintura pessoal '{nome}': {len(mudaram)} cortes gravados de uma vez "
            f"({sum(antes is None for _, antes in mudaram)} novos)."
            + (f" A pintura anterior, de {trocados} cortes, foi para as apagadas." if trocados else ""),
        )
    db.flush()
    # antes do commit: depois dele, a versao ja podia ser a de um traco de outra aba, e o "Desfazer" o apagaria (RDX-373)
    itens = [{"id": s.id, "versao": s.atualizado_em.isoformat(), "anterior": antes} for s, antes in mudaram]
    db.commit()
    return {"itens": itens}


@router.get("/ficha/{curation_id}/dentes-rapidos")
def dentes_rapidos(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """RDX-207: os pontos de cada dente rapido desta pessoa neste exame, e como tirar a pintura dele."""
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    minhas = (
        db.query(SegmentacaoPessoal)
        .filter(minhas_neste_exame(ficha, usuario.id), SegmentacaoPessoal.plano.isnot(None))
        .order_by(SegmentacaoPessoal.id)
        .all()
    )
    return {"itens": listar_dentes(db, area_da_ficha(ficha, usuario.id), minhas)}


class CorteADesfazer(BaseModel):
    id: int
    versao: datetime
    # como o corte estava antes do lote; None = ele nasceu no lote
    anterior: Optional[MascaraDoLote] = None


class DesfazerLote(BaseModel):
    itens: Annotated[list[CorteADesfazer], Field(min_length=1, max_length=MAX_CORTES_POR_LOTE)]

    @model_validator(mode="after")
    def _conferir(self):
        _limitar_total([i.anterior or "" for i in self.itens])
        return self


@router.post("/ficha/{curation_id}/lote/desfazer")
def desfazer_lote(
    curation_id: int,
    dados: DesfazerLote,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Se um dos cortes mudou depois do lote, nada e desfeito: apagaria o traco novo."""
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    _esperar_a_vez(db, usuario.id)
    pedidos = {i.id: i for i in dados.itens}
    linhas = (
        db.query(SegmentacaoPessoal)
        .filter(minhas_neste_exame(ficha, usuario.id), SegmentacaoPessoal.id.in_(pedidos))
        .order_by(SegmentacaoPessoal.id)  # a mesma ordem das outras gravacoes: senao, uma espera pela outra
        .with_for_update()
        .populate_existing()
        .all()
    )
    if len(linhas) != len(pedidos) or any(s.atualizado_em != pedidos[s.id].versao for s in linhas):
        raise HTTPException(status_code=409, detail="A pintura mudou depois. Nada foi desfeito.")
    voltaram: list[tuple[SegmentacaoPessoal, bytes | None]] = []
    linhas_escudo: dict[str, EscudoDaEstrutura | None] = {}
    for s in linhas:
        anterior = pedidos[s.id].anterior
        if anterior is None:
            voltaram.append((s, None))
            db.delete(s)
            continue
        png, largura, altura = _sanitizar(anterior)
        if s.nome not in linhas_escudo:
            linhas_escudo[s.nome] = escudo_da_estrutura(db, area_da_ficha(ficha, usuario.id), s.nome)
        conferir_escudo(linhas_escudo[s.nome], s.plano, s.corte, s.mascara, png)
        guardar_versao(db, s, png)
        s.mascara, s.largura, s.altura = png, largura, altura
        voltaram.append((s, png))
    desfez(db, area_da_ficha(ficha, usuario.id), voltaram)
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_lote_desfeito", ficha.id, "sucesso",
        f"Pintura pessoal: {len(linhas)} cortes voltaram ao que eram antes de um lote.",
    )
    db.commit()
    return {"desfeitos": len(linhas)}


@router.delete("/ficha/{curation_id}/estrutura")
def apagar_estrutura_inteira(
    curation_id: int,
    nome: str = Query(min_length=1, max_length=60),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """RDX-156: a estrutura em todos os cortes da tomografia, de uma vez. Fica guardada por 30 dias."""
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    _esperar_a_vez(db, usuario.id)
    cortes = apagar_estrutura(db, ficha, usuario.id, nome)
    if cortes is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não existe mais neste exame.")
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_estrutura_apagada", ficha.id, "sucesso",
        f"Pintura pessoal '{nome.strip()}' apagada em todos os cortes ({cortes} pintados); da para recuperar por 30 dias.",
    )
    db.commit()
    return {"nome": nome.strip(), "cortes": cortes}


@router.put("/ficha/{curation_id}/estrutura-nome")
def nome_da_estrutura(
    curation_id: int, pedido: NomeDaEstrutura, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db),
):
    """RDX-086: troca o nome da estrutura em todos os cortes da tomografia, ou em nenhum."""
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    _esperar_a_vez(db, usuario.id)
    return trocar_nome(db, usuario, ficha, pedido, pessoal=True)


@router.get("/ficha/{curation_id}/apagadas")
def apagadas(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    return {"itens": listar_apagadas(db, ficha, usuario.id)}


@router.post("/ficha/{curation_id}/apagadas/{lote}/recuperar")
def recuperar_apagada(curation_id: int, lote: str = Path(max_length=32), usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    _esperar_a_vez(db, usuario.id)
    try:
        feito = recuperar_estrutura(db, ficha, usuario.id, lote, MAX_CORTES_PESSOAIS_POR_FICHA)
    except NaoCabe as erro:
        raise HTTPException(status_code=422, detail=f"Não coube: o limite é de {MAX_CORTES_PESSOAIS_POR_FICHA} cortes pintados por tomografia.") from erro
    except MascaraInvalida as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    if feito is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não está mais guardada.")
    nome, cortes = feito
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_estrutura_recuperada", ficha.id, "sucesso", f"Pintura pessoal '{nome}' recuperada em {cortes} cortes.",
    )
    db.commit()
    return {"nome": nome, "cortes": cortes}


def _minha(db: Session, segmentacao_id: int, usuario: User, travar: bool = False) -> SegmentacaoPessoal:
    # travar: ver _segmentacao, na area da ficha
    busca = db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.id == segmentacao_id, SegmentacaoPessoal.usuario_id == usuario.id)
    s = (busca.with_for_update() if travar else busca).first()
    if not s:
        # 404 (nao revela que existe de outra pessoa)
        raise HTTPException(status_code=404, detail="Pintura não encontrada.")
    return s


@router.patch("/{segmentacao_id}")
def alterar(
    segmentacao_id: int,
    dados: SegmentacaoAlteracao,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    imagem = imagem_da_pintura(db, SegmentacaoPessoal, segmentacao_id) if dados.mascara is not None else None
    s = _minha(db, segmentacao_id, usuario, travar=True)
    conferir_versao(db, s, dados.versao_esperada)
    if dados.mascara is not None:
        conferir_imagem(db, SegmentacaoPessoal, segmentacao_id, imagem)
    mudou = []
    nome_antes = s.nome
    if dados.nome is not None and dados.nome.strip() != s.nome:
        s.nome = dados.nome.strip()
        mudou.append("nome")
    if dados.sem_dente and s.dente is not None:
        s.dente = None
        mudou.append("dente")
    elif dados.dente is not None and dados.dente != s.dente:
        s.dente = dados.dente
        mudou.append("dente")
    if dados.cor is not None and dados.cor != s.cor:
        s.cor = dados.cor
        mudou.append("cor")
    png, largura, altura = _sanitizar(dados.mascara) if dados.mascara is not None else (None, 0, 0)
    conferir_escudo_na_mudanca(db, s, nome_antes, png)
    if png is not None:
        guardar_versao(db, s, png)
        s.mascara, s.largura, s.altura = png, largura, altura
        mudou.append(f"pintura ({pixels_pintados(png)} pixels)")
    if dados.sem_limiar:
        if s.limiar_min is not None or s.limiar_max is not None:
            s.limiar_min, s.limiar_max = None, None
            mudou.append("limiar removido")
    else:
        if dados.limiar_min is not None and dados.limiar_min != s.limiar_min:
            s.limiar_min = dados.limiar_min
            mudou.append("limiar_min")
        if dados.limiar_max is not None and dados.limiar_max != s.limiar_max:
            s.limiar_max = dados.limiar_max
            mudou.append("limiar_max")
    if mudou:
        _registrar_auditoria(
            db, usuario.id, "segmentacao_pessoal_alterada", s.curation_id, "sucesso",
            f"Pintura pessoal '{s.nome}' (id {s.id}) alterada: {', '.join(mudou)}.",
        )
        db.flush()
    saida = _saida(s)  # antes do commit, como em criar (RDX-373)
    db.commit()
    return saida


@router.get("/{segmentacao_id}/versoes")
def versoes(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """RDX-035: como esta pintura estava antes. So o dono ve."""
    return {"itens": listar_versoes(db, _minha(db, segmentacao_id, usuario))}


@router.delete("/{segmentacao_id}")
def apagar(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    s = _minha(db, segmentacao_id, usuario, travar=True)
    curation_id, nome, ident = s.curation_id, s.nome, s.id
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_apagada", curation_id, "sucesso",
        f"Pintura pessoal '{nome}' (id {ident}) apagada.",
    )
    db.delete(s)
    db.commit()
    return {"ok": True}


def _escudo_ao_publicar(db: Session, ficha, usuario: User, nome: str, minhas: list[SegmentacaoPessoal]) -> None:
    """Se a ficha ja tem linha para esta estrutura, ela vale. Se a estrutura e nova na ficha, a
    linha de quem publica vai junto. Se ja existe la sem linha, continua sem."""
    da_ficha = area_da_ficha(ficha, None)
    esperar_a_vez(db, da_ficha)
    escudo = escudo_da_estrutura(db, da_ficha, nome)
    for s in minhas:
        conferir_escudo(escudo, s.plano, s.corte, None, s.mascara)
    meu = escudo_da_estrutura(db, area_da_ficha(ficha, usuario.id), nome)
    ja_existe = db.query(SegmentacaoCuradoria.id).filter(
        SegmentacaoCuradoria.curation_id == ficha.id, func.lower(func.trim(SegmentacaoCuradoria.nome)) == nome.strip().lower())
    if escudo is None and meu is not None and ja_existe.first() is None:
        copiar_escudo(db, meu, da_ficha)


class PedidoPublicar(BaseModel):
    nome: str = Field(..., min_length=1, max_length=60)


@router.post("/ficha/{curation_id}/publicar", status_code=201)
def publicar(
    curation_id: int,
    pedido: PedidoPublicar,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    PUBLICAR NO ACERVO (20/12/2026, revisão da D16): o CURADOR promove a PRÓPRIA
    pintura pessoal para a camada OFICIAL (de ensino, que todos veem). Copia (não
    move): a cópia pessoal do autor é mantida. Só curador/admin (_exigir_pintor,
    403 para os demais). Respeita os limites da camada oficial. Auditado.
    """
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)  # só curador/admin
    alvo = pedido.nome.strip().lower()
    busca = (
        db.query(SegmentacaoPessoal)
        .filter(
            minhas_neste_exame(ficha, usuario.id),
            func.lower(func.trim(SegmentacaoPessoal.nome)) == alvo,
        )
        .order_by(SegmentacaoPessoal.id)
    )
    minhas = busca.all()
    if minhas and minhas[0].plano is None:  # radiografia: a copia sai da pintura ja girada, ou antes do giro (RDX-074)
        esperar_o_giro(db, ficha.orthanc_reference_id)
        minhas = busca.populate_existing().all()
    if not minhas:
        raise HTTPException(status_code=404, detail="Você não tem essa pintura pessoal nesta imagem.")
    # respeita os limites da camada OFICIAL (radiografia x tomografia)
    na_tc = minhas[0].plano is not None
    ja_oficiais = (
        db.query(SegmentacaoCuradoria)
        .filter(
            SegmentacaoCuradoria.curation_id == ficha.id,
            SegmentacaoCuradoria.plano.isnot(None) if na_tc else SegmentacaoCuradoria.plano.is_(None),
        )
        .count()
    )
    limite = MAX_CORTES_PINTADOS_POR_FICHA if na_tc else MAX_SEGMENTACOES_POR_FICHA
    if ja_oficiais + len(minhas) > limite:
        raise HTTPException(
            status_code=422,
            detail=f"Publicar excede o limite de {limite} cortes pintados por tomografia." if na_tc else f"Publicar excede o limite de {limite} estruturas por imagem.",
        )
    nome_oficial = minhas[0].nome
    if na_tc:
        _escudo_ao_publicar(db, ficha, usuario, nome_oficial, minhas)
    for s in minhas:
        db.add(SegmentacaoCuradoria(
            curation_id=ficha.id, nome=s.nome, dente=s.dente, cor=s.cor,
            mascara=s.mascara, largura=s.largura, altura=s.altura, criado_por_id=usuario.id,
            plano=s.plano, corte=s.corte,
        ))
    db.flush()  # antes da auditoria (RDX-141)
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_publicada", ficha.id, "sucesso",
        f"Pintura pessoal '{nome_oficial}' publicada no acervo oficial ({len(minhas)} "
        + ("cortes de tomografia)." if na_tc else "estrutura(s))."),
    )
    db.commit()
    return {"curation_id": ficha.id, "nome": nome_oficial, "publicadas": len(minhas)}
