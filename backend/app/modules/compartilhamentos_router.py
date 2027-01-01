"""
Roteador de compartilhamento de imagens anotadas ("Compartilhadas comigo").

Endpoints (sempre em cima do usuario logado):
- POST   /shares/{curation_id}                  -> compartilha a imagem com o dono de um e-mail
- GET    /shares/enviadas?curation_id=          -> com quem EU compartilhei (para desfazer)
- DELETE /shares/enviadas/{id}                  -> desfaz um compartilhamento meu
- GET    /shares/recebidas                      -> "Compartilhadas comigo"
- GET    /shares/recebidas/novas                -> quantas chegaram e ainda nao vi
- POST   /shares/recebidas/vistas               -> marca todas como vistas
- DELETE /shares/recebidas/{id}                 -> tiro uma imagem do meu espaco
- GET    /shares/recebidas/{id}/anotacoes       -> o recado de quem compartilhou (so leitura)
- POST   /shares/recebidas/{id}/anotacoes/ocultar   -> "apaga" anotacoes (ou o recado) do remetente SO da minha visao
- POST   /shares/recebidas/{id}/anotacoes/reexibir  -> volta a mostrar todas
- POST   /shares/recebidas/{id}/responder       -> responde a quem enviou (sem digitar e-mail)

Seguranca / LGPD:
- RESPOSTA NEUTRA: o POST responde sempre a mesma mensagem, exista ou nao
  um usuario com aquele e-mail - assim o formulario nao serve para
  descobrir quem tem conta no sistema (enumeracao de usuarios);
- o e-mail digitado nao e gravado; so o id do usuario encontrado;
- limite de 20 compartilhamentos por minuto (dificulta abuso/varredura);
- cada compartilhamento e cada desfazer ficam na auditoria (so ids);
- so imagens aprovadas e ativas; remetente desativado/excluido some da
  lista de quem recebeu;
- quem recebe NUNCA apaga dados de quem enviou: "apagar" uma anotacao
  recebida so a esconde da visao de quem recebeu (anotacoes_ocultas).
- PRIVACIDADE DAS ANOTACOES (27/10/2026): "Minhas anotações" sao SO de quem
  as escreveu. Compartilhar uma imagem NAO leva essas anotacoes; quem recebe
  ve apenas o que foi escrito na caixa do proprio compartilhamento (o
  recado). A lista de anotacoes do remetente volta sempre vazia.
"""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.core.config import settings
from app.modules.achados import erros_por_ficha
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.modules.anotacoes import AnotacaoImagem
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.compartilhamentos import CompartilhamentoImagem
from app.modules.curations import Curation, StatusCuradoria
from app.modules.orthanc_references import OrthancReference, contar_cortes
from app.modules.users import User
from app.modules.segmentacoes import contar_por_ficha
from app.modules.curation.schemas import Marcacao

router = APIRouter(prefix="/shares", tags=["Compartilhamentos"])

MENSAGEM_NEUTRA = "Se o e-mail pertencer a um usuário do sistema, a imagem foi compartilhada com ele."
AVISO_CADASTRO = (
    "Se a pessoa ainda não tem cadastro no Rádix Imago, envie a ela o link abaixo para se cadastrar; "
    "depois que o cadastro for aprovado, compartilhe a imagem de novo."
)


def _resposta_neutra() -> dict:
    """Mesma resposta em todos os casos (exista ou nao o usuario), com o
    convite para cadastro - quem compartilha repassa o link a pessoa."""
    return {
        "mensagem": MENSAGEM_NEUTRA,
        "aviso_cadastro": AVISO_CADASTRO,
        "link_cadastro": f"{settings.FRONTEND_URL}/solicitar-acesso",
    }


def email_valido(email: str) -> bool:
    """Formato minimo de e-mail: "algo@algo.algo", sem espacos e com um so "@".

    Antes era a regex ^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$, que fica lenta com
    textos longos cheios de pontos (SonarCloud S8786, 12/11/2026). Esta
    funcao le o texto uma vez so e da o mesmo resultado (teste de
    equivalencia em tests/test_sonar_lote1.py). O texto chega sem espacos
    nas pontas (.strip()), entao a diferenca da regex com um "\\n" final nao
    aparece.
    """
    if not email or email.count("@") != 1 or any(c.isspace() for c in email):
        return False
    local, dominio = email.split("@")
    # depois do "@": um ponto com pelo menos um caractere antes e depois
    return bool(local) and "." in dominio[1:-1]


class CompartilharEntrada(BaseModel):
    # Um dos dois: o e-mail digitado, ou o id da pessoa escolhida na busca por
    # nome (a mesma da prancha, /prancha/pessoas - pedido de 22/11/2026)
    email: Optional[str] = Field(default=None, min_length=3, max_length=150)
    usuario_id: Optional[int] = Field(default=None, ge=1)
    mensagem: Optional[str] = Field(default=None, max_length=500)
    # 22/11/2026: a pessoa pode responder? (quem compartilha decide)
    permite_resposta: bool = False

    @model_validator(mode="after")
    def _um_destinatario(self):
        if (self.email is None) == (self.usuario_id is None):
            raise ValueError("Informe o e-mail ou escolha a pessoa (um dos dois).")
        return self


def _ficha_compartilhavel(db: Session, curation_id: int) -> Curation:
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


def _auditar(db: Session, usuario_id: int, acao: str, curation_id: int, detalhes: str) -> None:
    db.add(AuditLog(
        usuario_id=usuario_id,
        acao=acao,
        entidade="curation",
        entidade_id=curation_id,
        resultado="sucesso",
        detalhes=detalhes,
    ))


@router.post("/{curation_id}")
@limiter.limit("20/minute")
def compartilhar(
    request: Request,
    curation_id: int,
    dados: CompartilharEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    consulta = db.query(User).filter(User.ativo.is_(True), User.bloqueado.is_(False), User.excluido.is_(False))
    if dados.usuario_id is not None:
        if dados.usuario_id == usuario.id:
            raise HTTPException(status_code=400, detail="Você não pode compartilhar uma imagem com você mesmo.")
        consulta = consulta.filter(User.id == dados.usuario_id)
    else:
        email = (dados.email or "").strip().lower()
        if not email_valido(email):
            raise HTTPException(status_code=422, detail="Digite um e-mail válido.")
        if email == (usuario.email or "").strip().lower():
            raise HTTPException(status_code=400, detail="Você não pode compartilhar uma imagem com você mesmo.")
        consulta = consulta.filter(func.lower(User.email) == email)

    _ficha_compartilhavel(db, curation_id)
    mensagem = (dados.mensagem or "").strip() or None

    destinatario = consulta.first()

    if destinatario is None:
        # Mesma resposta de quando da certo (ver RESPOSTA NEUTRA no topo).
        _auditar(db, usuario.id, "compartilhamento_imagem", curation_id, "destinatario nao encontrado")
        db.commit()
        return _resposta_neutra()

    _gravar_compartilhamento(db, usuario.id, destinatario.id, curation_id, mensagem, dados.permite_resposta)
    _auditar(db, usuario.id, "compartilhamento_imagem", curation_id, f"destinatario_id={destinatario.id}")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    return _resposta_neutra()


def _gravar_compartilhamento(db: Session, remetente_id: int, destinatario_id: int, curation_id: int, mensagem: Optional[str],
                             permite_resposta: bool = False, marcacoes_locais: list | None = None) -> None:
    """marcacoes_locais (ponto 17): so a RESPOSTA leva; um compartilhamento
    comum (sem elas) apaga as que houvesse no registro."""
    existente = (
        db.query(CompartilhamentoImagem)
        .filter(
            CompartilhamentoImagem.remetente_id == remetente_id,
            CompartilhamentoImagem.destinatario_id == destinatario_id,
            CompartilhamentoImagem.curation_id == curation_id,
        )
        .first()
    )
    if existente:
        # compartilhar de novo atualiza o recado e volta a aparecer como novo
        existente.mensagem = mensagem or existente.mensagem
        if mensagem:
            existente.mensagem_oculta = False  # recado novo volta a aparecer
        existente.visto_em = None
        existente.permite_resposta = permite_resposta
        existente.marcacoes_locais = marcacoes_locais or None
    else:
        db.add(CompartilhamentoImagem(
            remetente_id=remetente_id,
            destinatario_id=destinatario_id,
            curation_id=curation_id,
            mensagem=mensagem,
            permite_resposta=permite_resposta,
            marcacoes_locais=marcacoes_locais or None,
        ))


MARCACOES_LOCAIS_MAX = 20


class ResponderEntrada(BaseModel):
    mensagem: str = Field(min_length=1, max_length=500)
    # 29/11/2026 (ponto 17): marcacoes LOCAIS de quem responde (mesmo formato
    # das marcacoes da ficha; validadas pelo mesmo esquema)
    marcacoes_locais: list[Marcacao] = Field(default_factory=list, max_length=MARCACOES_LOCAIS_MAX)


@router.post("/recebidas/{compartilhamento_id}/responder")
@limiter.limit("20/minute")
def responder(
    request: Request,
    compartilhamento_id: int,
    dados: ResponderEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Responder a quem enviou, SEM digitar e-mail: a mesma imagem volta
    para o remetente, com a resposta como recado. Ele recebe em
    "Compartilhadas comigo" como nova."""
    comp, ficha, _, remetente = _compartilhamento_recebido(db, usuario, compartilhamento_id)
    mensagem = dados.mensagem.strip()
    if not mensagem:
        raise HTTPException(status_code=422, detail="Escreva a resposta.")
    if remetente.bloqueado:
        raise HTTPException(status_code=404, detail="Compartilhamento não encontrado.")
    if not comp.permite_resposta:
        raise HTTPException(status_code=403, detail="Quem enviou esta imagem não permitiu respostas.")
    # a resposta tambem permite resposta: a conversa segue
    locais = [m.model_dump(exclude_none=True) for m in dados.marcacoes_locais]
    _gravar_compartilhamento(db, usuario.id, remetente.id, ficha.id, mensagem, permite_resposta=True,
                             marcacoes_locais=locais)
    _auditar(db, usuario.id, "resposta_compartilhamento", ficha.id,
             f"destinatario_id={remetente.id}; marcacoes_locais={len(locais)}")
    try:
        db.commit()
    except IntegrityError as causa:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tente de novo.") from causa
    return {"mensagem": f"Resposta enviada para {remetente.nome}."}


@router.get("/enviadas")
def listar_enviadas(
    curation_id: Optional[int] = None,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    consulta = (
        db.query(CompartilhamentoImagem, User)
        .join(User, CompartilhamentoImagem.destinatario_id == User.id)
        .filter(CompartilhamentoImagem.remetente_id == usuario.id)
    )
    if curation_id is not None:
        consulta = consulta.filter(CompartilhamentoImagem.curation_id == curation_id)
    itens = [
        {
            "id": comp.id,
            "curation_id": comp.curation_id,
            "destinatario_nome": dest.nome,
            "destinatario_email": dest.email,
            "compartilhado_em": comp.criado_em.isoformat() if comp.criado_em else None,
        }
        for comp, dest in consulta.order_by(CompartilhamentoImagem.criado_em.desc()).all()
    ]
    return {"quantidade": len(itens), "itens": itens}


@router.delete("/enviadas/{compartilhamento_id}")
def desfazer_compartilhamento(
    compartilhamento_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    comp = (
        db.query(CompartilhamentoImagem)
        .filter(CompartilhamentoImagem.id == compartilhamento_id, CompartilhamentoImagem.remetente_id == usuario.id)
        .first()
    )
    if not comp:
        raise HTTPException(status_code=404, detail="Compartilhamento não encontrado.")
    _auditar(db, usuario.id, "compartilhamento_desfeito", comp.curation_id, f"destinatario_id={comp.destinatario_id}")
    db.delete(comp)
    db.commit()
    return {"mensagem": "Compartilhamento desfeito."}


def _recebidas_query(db: Session, usuario: User):
    remetente = aliased(User)
    return (
        db.query(CompartilhamentoImagem, Curation, OrthancReference, remetente)
        .join(Curation, CompartilhamentoImagem.curation_id == Curation.id)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .join(remetente, CompartilhamentoImagem.remetente_id == remetente.id)
        .filter(CompartilhamentoImagem.destinatario_id == usuario.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .filter(remetente.ativo.is_(True), remetente.excluido.is_(False))
    )


@router.get("/recebidas")
def listar_recebidas(
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    resultados = _recebidas_query(db, usuario).order_by(CompartilhamentoImagem.criado_em.desc()).all()
    erros = erros_por_ficha(db, [r[1].id for r in resultados])
    segmentacoes = contar_por_ficha(db, [r[1].id for r in resultados])
    # contagem real de cortes: o visor decide volume por ela, nao pelo rotulo
    cortes = contar_cortes(db, [r[2] for r in resultados])
    itens = []
    for comp, ficha, ref, remetente in resultados:
        viewer_url = (
            f"{settings.OHIF_BASE_URL}/viewer?StudyInstanceUIDs={ref.study_instance_uid}"
            if ref.study_instance_uid
            else None
        )
        itens.append({
            "id": comp.id,
            "curation_id": ficha.id,
            # 21/12/2026: necessário para o modo Pintura da Estação (sem ele o botão some)
            "orthanc_reference_id": ref.id,
            "remetente_nome": remetente.nome,
            # recado "apagado" por quem recebeu nao aparece mais para ele
            "mensagem": None if comp.mensagem_oculta else comp.mensagem,
            "permite_resposta": bool(comp.permite_resposta),
            "compartilhado_em": comp.criado_em.isoformat() if comp.criado_em else None,
            "novo": comp.visto_em is None,
            # so o recado do compartilhamento conta (as "Minhas anotações" de
            # quem enviou sao privadas e nao vao junto)
            "quantidade_anotacoes": 1 if (comp.mensagem and not comp.mensagem_oculta) else 0,
            "tipo_radiografia": ficha.tipo_radiografia,
            "dentes": ficha.dentes,
            "achado_principal": ficha.achado_principal,
            "achados_detalhe": ficha.achados_detalhe,
            "alteracoes_observadas": ficha.alteracoes_observadas,
            "marcacoes": ficha.marcacoes,
            # ponto 17: anotacoes locais de quem respondeu (so nesta conversa)
            "marcacoes_locais": comp.marcacoes_locais or [],
            "total_segmentacoes": segmentacoes.get(ficha.id, 0),
            "qualidade_tecnica": ficha.qualidade_tecnica,
            "descricao_didatica": ficha.descricao_didatica,
            "erros_tecnicos": erros.get(ficha.id, []),
            "study_instance_uid": ref.study_instance_uid,
            "viewer_url": viewer_url,
            "em_volume": ref.em_volume,
            "cortes": cortes[ref.id],
        })
    return {"quantidade": len(itens), "itens": itens}


@router.get("/recebidas/novas")
def contar_novas(
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    quantidade = _recebidas_query(db, usuario).filter(CompartilhamentoImagem.visto_em.is_(None)).count()
    return {"quantidade": quantidade}


@router.post("/recebidas/vistas")
def marcar_vistas(
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    (
        db.query(CompartilhamentoImagem)
        .filter(CompartilhamentoImagem.destinatario_id == usuario.id, CompartilhamentoImagem.visto_em.is_(None))
        .update({"visto_em": datetime.now(timezone.utc)}, synchronize_session=False)
    )
    db.commit()
    return {"mensagem": "ok"}


@router.delete("/recebidas/{compartilhamento_id}")
def remover_recebida(
    compartilhamento_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    comp = (
        db.query(CompartilhamentoImagem)
        .filter(CompartilhamentoImagem.id == compartilhamento_id, CompartilhamentoImagem.destinatario_id == usuario.id)
        .first()
    )
    if not comp:
        raise HTTPException(status_code=404, detail="Compartilhamento não encontrado.")
    db.delete(comp)
    db.commit()
    return {"mensagem": "Imagem removida de Compartilhadas comigo."}


def _compartilhamento_recebido(db: Session, usuario: User, compartilhamento_id: int):
    resultado = (
        _recebidas_query(db, usuario).filter(CompartilhamentoImagem.id == compartilhamento_id).first()
    )
    if not resultado:
        raise HTTPException(status_code=404, detail="Compartilhamento não encontrado.")
    return resultado


def _anotacoes_remetente(db: Session, comp: CompartilhamentoImagem) -> list[AnotacaoImagem]:
    """Anotacoes de quem enviou que quem recebeu pode ver: NENHUMA.
    "Minhas anotações" sao privadas (27/10/2026); so o recado escrito na
    caixa do compartilhamento chega a quem recebe."""
    return []


@router.get("/recebidas/{compartilhamento_id}/anotacoes")
def anotacoes_do_remetente(
    compartilhamento_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    comp, _, _, remetente = _compartilhamento_recebido(db, usuario, compartilhamento_id)
    ocultas = set(comp.anotacoes_ocultas or [])
    todas = _anotacoes_remetente(db, comp)
    visiveis = [a for a in todas if a.id not in ocultas]
    return {
        "remetente_nome": remetente.nome,
        # o recado (se nao foi "apagado") e quantas coisas o usuario apagou
        # da propria visao: anotacoes que ainda existem + o recado
        "mensagem": None if comp.mensagem_oculta else comp.mensagem,
        "ocultas": len(todas) - len(visiveis) + (1 if comp.mensagem_oculta and comp.mensagem else 0),
        "itens": [
            {
                "id": a.id,
                "texto": a.texto,
                "cor": a.cor,
                "pos_x": a.pos_x,
                "pos_y": a.pos_y,
                "criado_em": a.criado_em.isoformat() if a.criado_em else None,
                "atualizado_em": a.atualizado_em.isoformat() if a.atualizado_em else None,
            }
            for a in visiveis
        ],
    }


class OcultarAnotacoesPayload(BaseModel):
    # ids das anotacoes a esconder; vazio/ausente = TODAS as atuais
    ids: Optional[list[int]] = Field(default=None, max_length=500)
    # True = esconde SO o recado (as anotacoes ficam como estao)
    mensagem: bool = False


@router.post("/recebidas/{compartilhamento_id}/anotacoes/ocultar")
def ocultar_anotacoes(
    compartilhamento_id: int,
    payload: OcultarAnotacoesPayload,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """'Apagar' anotacoes recebidas: some SO da visao de quem recebeu.
    A anotacao continua existindo para quem a escreveu."""
    comp, _, _, _ = _compartilhamento_recebido(db, usuario, compartilhamento_id)
    if payload.mensagem:
        comp.mensagem_oculta = True
        db.commit()
        return {"ocultas": len(comp.anotacoes_ocultas or []) + 1}
    do_remetente = {a.id for a in _anotacoes_remetente(db, comp)}
    alvo = do_remetente if not payload.ids else set(payload.ids)
    # so ids que sao mesmo do remetente nesta imagem (ignora o resto)
    alvo &= do_remetente
    comp.anotacoes_ocultas = sorted(set(comp.anotacoes_ocultas or []) | alvo)
    db.commit()
    return {"ocultas": len(set(comp.anotacoes_ocultas) & do_remetente)}


@router.post("/recebidas/{compartilhamento_id}/anotacoes/reexibir")
def reexibir_anotacoes(
    compartilhamento_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    comp, _, _, _ = _compartilhamento_recebido(db, usuario, compartilhamento_id)
    comp.anotacoes_ocultas = []
    comp.mensagem_oculta = False
    db.commit()
    return {"ocultas": 0}
