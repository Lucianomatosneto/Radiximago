"""
INSTITUICOES - rotas (30/11/2026, etapa 1 da especificacao de 18/11/2026).

Publicas (sem login):
- POST /instituicoes/cadastro              -> "Cadastre sua instituicao" (etapa 1: envia o link)
- POST /instituicoes/confirmar-email       -> etapa 2: link + a mesma senha; vai para a fila
- GET  /instituicoes/lista?q=              -> instituicoes ATIVAS (nome e sigla) para o "Pedir acesso"
Administrador do Radix:
- GET  /instituicoes/pedidos               -> fila "Instituicoes aguardando"
- POST /instituicoes/pedidos/{id}/aprovar  -> ajusta nome/sigla; cria a instituicao e o 1o administrador
- POST /instituicoes/pedidos/{id}/recusar  -> com motivo
- GET  /instituicoes                       -> todas, com pessoas por perfil
- GET  /instituicoes/{id}                  -> detalhe: pessoas e administradores
- PATCH /instituicoes/{id}                 -> nome, sigla, suspender/reativar
- GET  /instituicoes/{id}/atividades       -> auditoria SO das pessoas dessa instituicao
- GET  /instituicoes/nomes-antigos         -> textos livres antigos ainda sem instituicao (I9)
- POST /instituicoes/{id}/vincular-nomes   -> junta textos antigos a uma instituicao (I9)
- GET  /instituicoes/indicacoes            -> 2o administrador indicado, aguardando (I5)
- POST /instituicoes/indicacoes/{id}/aprovar | /recusar
Administrador da instituicao:
- GET  /instituicoes/minha                 -> a propria instituicao e as contagens
- GET  /instituicoes/minha/atividades      -> auditoria das pessoas DA instituicao dele
- POST /instituicoes/minha/indicar-administrador -> indica um 2o administrador (vale apos o Radix aprovar)
"""
import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.email import enviar_email, enviar_email_cadastro_repetido
from app.core.limites import Codigo, Email, Gravavel, Nome, Senha, TextoMedio
from app.core.politica_senha import problema_na_senha
from app.core.rate_limit import limitar_por_destinatario, limiter
from app.core.security import gerar_hash_senha, verificar_senha
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_ADMIN, exigir_perfis
from app.modules.conta_por_email import conta_com_email, email_para_gravar
from app.modules.instituicoes import (
    IndicacaoAdministrador,
    Instituicao,
    PERFIS_GERIDOS_PELA_INSTITUICAO,
    PedidoInstituicao,
    SituacaoInstituicao,
    SituacaoPedidoInstituicao,
    TipoInstituicao,
    instituicao_ativa_do_gestor,
)
from app.modules.tentar_email import exigir_email_do_formulario, exigir_servidor_de_email, tentar_email
from app.modules.users import User, UserRole, perfil_texto

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/instituicoes", tags=["Instituições"])

# Versao do Termo de Adesao aceita no cadastro. RASCUNHO ate o juridico
# aprovar o texto definitivo (especificacao, secao 6).
TERMO_ADESAO_VERSAO = "rascunho-2026-11"
CONFIRMACAO_VALIDADE_HORAS = 24
CONFIRMACAO_MAX_TENTATIVAS = 5
UFS = {"AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
       "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"}


def _resumo(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _auditar(db: Session, usuario_id: Optional[int], acao: str, entidade_id: Optional[int], detalhes: str,
             resultado: str = "sucesso") -> None:
    db.add(AuditLog(usuario_id=usuario_id, acao=acao, entidade="instituicao", entidade_id=entidade_id,
                    resultado=resultado, detalhes=detalhes))


def _limpar(texto: Optional[str]) -> Optional[str]:
    if texto is None:
        return None
    t = " ".join(texto.split())
    return t or None


# ------------------------------------------------------------------ publicas
AVISO_EMAIL_DO_CADASTRO = "Não foi possível enviar o e-mail de confirmação agora. Tente de novo em alguns minutos."


class CadastroInstituicao(BaseModel):
    nome: Gravavel = Field(min_length=3, max_length=200)
    sigla: Optional[Gravavel] = Field(None, max_length=30)
    cidade: Optional[Gravavel] = Field(None, max_length=100)
    uf: Optional[Gravavel] = Field(None, max_length=2)
    pais: Gravavel = Field("Brasil", min_length=2, max_length=60)
    tipo: TipoInstituicao
    admin_nome: Nome
    admin_email: Email
    admin_cargo: Optional[Gravavel] = Field(None, max_length=150)
    admin_senha: Senha
    declara_representar: bool
    aceita_termo_adesao: bool


@router.post("/cadastro", status_code=201)
@limiter.limit("3/minute")
def cadastrar_instituicao(request: Request, dados: CadastroInstituicao, db: Session = Depends(get_db)):
    """Etapa 1: grava o pedido e manda o link de confirmacao ao e-mail do 1o
    administrador. Resposta SEMPRE generica (nao revela se o e-mail ou a
    instituicao ja existem)."""
    if not dados.declara_representar or not dados.aceita_termo_adesao:
        raise HTTPException(status_code=422, detail="É preciso declarar que representa a instituição e aceitar o Termo de Adesão.")
    uf = (dados.uf or "").strip().upper() or None
    if uf and uf not in UFS:
        raise HTTPException(status_code=422, detail="UF inválida.")
    problema = problema_na_senha(dados.admin_senha, dados.admin_email, dados.admin_nome)
    if problema:
        raise HTTPException(status_code=422, detail=problema)
    generica = {"mensagem": "Cadastro registrado. Enviamos um link de confirmação para o e-mail do administrador; "
                            "confirme-o para que o pedido siga para análise do Rádix Imago."}
    exigir_servidor_de_email()
    email = email_para_gravar(dados.admin_email)
    limitar_por_destinatario(email, "cadastro")
    senha_hash = gerar_hash_senha(dados.admin_senha)  # antes das conferencias: mesmo tempo de resposta
    # espera a confirmacao em andamento do mesmo pedido (RDX-290); por isso a conta e procurada depois
    pendente = (db.query(PedidoInstituicao)
                .filter(func.lower(PedidoInstituicao.admin_email) == email,
                        PedidoInstituicao.situacao.in_([SituacaoPedidoInstituicao.aguardando_email, SituacaoPedidoInstituicao.pendente]))
                .with_for_update().first())
    # o endereco como foi digitado: a grafia exata acha a conta antiga que o banco poe em minusculas de outro jeito (RDX-255)
    ja_tem_conta = conta_com_email(db, dados.admin_email.strip())
    if ja_tem_conta or (pendente and pendente.situacao == SituacaoPedidoInstituicao.pendente):
        # RDX-252: mesma resposta e mesmo caminho de quem nao tem conta
        nome = ja_tem_conta.nome if ja_tem_conta else pendente.admin_nome
        destino = ja_tem_conta.email if ja_tem_conta else pendente.admin_email
        db.rollback()  # nada foi mudado: solta o pedido antes de falar com o servidor de e-mail
        exigir_email_do_formulario(
            db, lambda: enviar_email_cadastro_repetido(destino, nome, ja_tem_conta is not None),
            "Cadastro de instituição", "pedido_instituicao", None, AVISO_EMAIL_DO_CADASTRO)
        return generica
    token = secrets.token_urlsafe(32)
    pedido = pendente or PedidoInstituicao(admin_email=email)
    pedido.nome = _limpar(dados.nome) or dados.nome
    pedido.sigla = _limpar(dados.sigla)
    pedido.cidade = _limpar(dados.cidade)
    pedido.uf = uf
    pedido.pais = _limpar(dados.pais) or "Brasil"
    pedido.tipo = dados.tipo
    pedido.admin_nome = dados.admin_nome
    pedido.admin_cargo = _limpar(dados.admin_cargo)
    pedido.admin_senha_hash = senha_hash
    pedido.declarou_representar = True
    pedido.termo_adesao_versao = TERMO_ADESAO_VERSAO
    pedido.situacao = SituacaoPedidoInstituicao.aguardando_email
    pedido.token_confirmacao_hash = _resumo(token)
    pedido.token_confirmacao_expira_em = datetime.now(timezone.utc) + timedelta(hours=CONFIRMACAO_VALIDADE_HORAS)
    pedido.tentativas_confirmacao = 0
    if not pendente:
        db.add(pedido)
    db.flush()
    _auditar(db, None, "cadastro_instituicao_registrado", pedido.id,
             f"Pedido de cadastro de instituição #{pedido.id} registrado; aguardando confirmação do e-mail.")
    db.commit()
    link = f"{settings.FRONTEND_URL}/instituicao/confirmar#token={token}"
    corpo = f"""
        <p>Olá, {escape(dados.admin_nome)}.</p>
        <p>Recebemos o cadastro da instituição <strong>{escape(pedido.nome)}</strong> no Rádix Imago, com você como
        primeiro administrador.</p>
        <p>Para continuar, confirme o e-mail e digite a <strong>mesma senha</strong> que você definiu no formulário:</p>
        <p><a href="{escape(link, quote=True)}">Confirmar o cadastro</a></p>
        <p>O link vale por {CONFIRMACAO_VALIDADE_HORAS} horas. Depois da confirmação, o cadastro é analisado pelo
        administrador do Rádix Imago. Se não foi você, ignore este e-mail.</p>"""
    exigir_email_do_formulario(
        db, lambda: enviar_email(email, "Confirme o cadastro da instituição - Rádix Imago", corpo),
        "Cadastro de instituição", "pedido_instituicao", pedido.id, AVISO_EMAIL_DO_CADASTRO)
    return generica


class ConfirmarCadastro(BaseModel):
    token: Codigo
    senha: Senha


@router.post("/confirmar-email")
@limiter.limit("10/minute")
def confirmar_cadastro(request: Request, dados: ConfirmarCadastro, db: Session = Depends(get_db)):
    erro_link = "Link de confirmação inválido ou já utilizado."
    pedido = (db.query(PedidoInstituicao)
              .filter(PedidoInstituicao.token_confirmacao_hash == _resumo(dados.token),
                      PedidoInstituicao.situacao == SituacaoPedidoInstituicao.aguardando_email)
              .with_for_update().first())  # uma confirmacao de cada vez, como em auth.confirmar_email
    if not pedido or not pedido.token_confirmacao_expira_em:
        raise HTTPException(status_code=400, detail=erro_link)
    if pedido.token_confirmacao_expira_em < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Link de confirmação expirado. Faça o cadastro novamente.")
    if not verificar_senha(dados.senha, pedido.admin_senha_hash):
        pedido.tentativas_confirmacao = (pedido.tentativas_confirmacao or 0) + 1
        bloqueou = pedido.tentativas_confirmacao >= CONFIRMACAO_MAX_TENTATIVAS
        if bloqueou:
            pedido.token_confirmacao_hash = None
            pedido.token_confirmacao_expira_em = None
        _auditar(db, None, "falha_confirmacao_cadastro_instituicao", pedido.id, "Senha incorreta na confirmação.", "negado")
        db.commit()
        if bloqueou:
            raise HTTPException(status_code=400, detail="Link bloqueado por excesso de tentativas. Faça o cadastro novamente.")
        raise HTTPException(status_code=401, detail="Senha incorreta.")
    pedido.email_confirmado_em = datetime.now(timezone.utc)
    pedido.token_confirmacao_hash = None
    pedido.token_confirmacao_expira_em = None
    pedido.situacao = SituacaoPedidoInstituicao.pendente
    _auditar(db, None, "confirmacao_cadastro_instituicao", pedido.id, "E-mail confirmado; cadastro enviado para análise do administrador do Rádix.")
    db.commit()
    return {"mensagem": "E-mail confirmado. O cadastro da instituição foi enviado para análise do Rádix Imago; "
                        "você será avisado por e-mail."}


@router.get("/lista")
@limiter.limit("30/minute")
def listar_publicas(request: Request, q: str = Query("", max_length=60), db: Session = Depends(get_db)):
    """So instituicoes ATIVAS, so nome e sigla (dado publico). Ate 50."""
    consulta = db.query(Instituicao).filter(Instituicao.situacao == SituacaoInstituicao.ativa)
    termo = q.strip()
    if termo:
        padrao = f"%{termo.lower()}%"
        consulta = consulta.filter(or_(func.lower(Instituicao.nome).like(padrao), func.lower(Instituicao.sigla).like(padrao)))
    return [{"id": i.id, "nome": i.nome, "sigla": i.sigla} for i in consulta.order_by(Instituicao.nome).limit(50)]


# ------------------------------------------------------------------ administrador do Radix
def _pedido_saida(p: PedidoInstituicao) -> dict:
    return {
        "id": p.id, "nome": p.nome, "sigla": p.sigla, "cidade": p.cidade, "uf": p.uf, "pais": p.pais,
        "tipo": p.tipo.value if hasattr(p.tipo, "value") else p.tipo,
        "admin_nome": p.admin_nome, "admin_email": p.admin_email, "admin_cargo": p.admin_cargo,
        "termo_adesao_versao": p.termo_adesao_versao,
        "situacao": p.situacao.value if hasattr(p.situacao, "value") else p.situacao,
        "motivo_recusa": p.motivo_recusa,
        "criado_em": p.criado_em.isoformat() if p.criado_em else None,
        "email_confirmado_em": p.email_confirmado_em.isoformat() if p.email_confirmado_em else None,
    }


@router.get("/pedidos")
def listar_pedidos(
    situacao: Literal["pendente", "aprovado", "recusado"] = "pendente",
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    linhas = (db.query(PedidoInstituicao).filter(PedidoInstituicao.situacao == situacao)
              .order_by(PedidoInstituicao.criado_em.desc()).all())
    return [_pedido_saida(p) for p in linhas]


class AprovarInstituicao(BaseModel):
    nome: Optional[Gravavel] = Field(None, min_length=3, max_length=200)
    sigla: Optional[Gravavel] = Field(None, max_length=30)


def _avisar(db: Session, usuario_id: int, pedido_id: int, email: str, assunto: str, corpo: str) -> bool:
    """O aviso e cortesia: a decisao ja esta gravada. Devolve se saiu, para a tela dizer."""
    return tentar_email(db, lambda: enviar_email(email, assunto, corpo), "Aviso da decisão sobre a instituição",
                        usuario_id, "pedido_instituicao", pedido_id)


@router.post("/pedidos/{pedido_id}/aprovar")
def aprovar_pedido(
    pedido_id: int,
    dados: AprovarInstituicao,
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    pedido = db.get(PedidoInstituicao, pedido_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado.")
    if pedido.situacao != SituacaoPedidoInstituicao.pendente:
        raise HTTPException(status_code=409, detail="Este pedido não está aguardando análise.")
    nome = _limpar(dados.nome) or pedido.nome
    sigla = _limpar(dados.sigla) if dados.sigla is not None else pedido.sigla
    if db.query(Instituicao).filter(func.lower(Instituicao.nome) == nome.lower()).first():
        raise HTTPException(status_code=409, detail="Já existe uma instituição com este nome. Ajuste o nome ou recuse o pedido.")
    if conta_com_email(db, pedido.admin_email):
        raise HTTPException(status_code=409, detail="O e-mail do administrador indicado já tem conta. Recuse o pedido ou trate o caso à parte.")
    agora = datetime.now(timezone.utc)
    inst = Instituicao(nome=nome, sigla=sigla, cidade=pedido.cidade, uf=pedido.uf, pais=pedido.pais, tipo=pedido.tipo,
                       situacao=SituacaoInstituicao.ativa, aprovada_por_id=usuario.id, aprovada_em=agora)
    db.add(inst)
    db.flush()
    admin = User(nome=pedido.admin_nome, email=pedido.admin_email, senha_hash=pedido.admin_senha_hash,
                 perfil=UserRole.administrador_instituicao, instituicao=inst.nome, instituicao_id=inst.id)
    db.add(admin)
    db.flush()
    pedido.situacao = SituacaoPedidoInstituicao.aprovado
    pedido.revisado_por_id = usuario.id
    pedido.revisado_em = agora
    pedido.instituicao_id = inst.id
    ajustes = []
    if nome != pedido.nome:
        ajustes.append(f"nome ajustado de '{pedido.nome}' para '{nome}'")
    if sigla != pedido.sigla:
        ajustes.append(f"sigla '{sigla or '-'}'")
    _auditar(db, usuario.id, "aprovacao_instituicao", inst.id,
             f"Pedido #{pedido.id} aprovado; instituição #{inst.id} ativa; 1º administrador da instituição: conta #{admin.id}"
             + (f" ({'; '.join(ajustes)})" if ajustes else "") + ".")
    db.commit()
    ids = {"instituicao_id": inst.id, "administrador_id": admin.id}
    aviso_enviado = _avisar(db, usuario.id, pedido.id, admin.email, "Instituição aprovada - Rádix Imago", f"""
        <p>Olá, {escape(admin.nome)}.</p>
        <p>A instituição <strong>{escape(inst.nome)}</strong> foi aprovada no Rádix Imago e você é o administrador dela.</p>
        <p>Entre com o e-mail e a senha que definiu no cadastro. No primeiro acesso, você cadastra o login em 2 etapas.</p>
        <p><a href="{escape(settings.FRONTEND_URL, quote=True)}/login">Acessar o Rádix Imago</a></p>""")
    return {**ids, "aviso_enviado": aviso_enviado}


class RecusarInstituicao(BaseModel):
    motivo: TextoMedio


@router.post("/pedidos/{pedido_id}/recusar")
def recusar_pedido(
    pedido_id: int,
    dados: RecusarInstituicao,
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    motivo = (dados.motivo or "").strip()
    if not motivo:
        raise HTTPException(status_code=422, detail="Informe o motivo da recusa.")
    pedido = db.get(PedidoInstituicao, pedido_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado.")
    if pedido.situacao != SituacaoPedidoInstituicao.pendente:
        raise HTTPException(status_code=409, detail="Este pedido não está aguardando análise.")
    pedido.situacao = SituacaoPedidoInstituicao.recusado
    pedido.motivo_recusa = motivo
    pedido.revisado_por_id = usuario.id
    pedido.revisado_em = datetime.now(timezone.utc)
    _auditar(db, usuario.id, "recusa_instituicao", None, f"Pedido de instituição #{pedido.id} recusado: {motivo}")
    db.commit()
    aviso_enviado = _avisar(db, usuario.id, pedido.id, pedido.admin_email, "Cadastro de instituição não aprovado - Rádix Imago",
            f"<p>Olá, {escape(pedido.admin_nome)}.</p><p>O cadastro da instituição <strong>{escape(pedido.nome)}</strong> "
            f"não foi aprovado. Motivo: {escape(motivo)}</p>")
    return {"mensagem": "Pedido recusado.", "aviso_enviado": aviso_enviado}


def _contagem_por_perfil(db: Session, instituicao_id: int) -> dict[str, int]:
    linhas = (db.query(User.perfil, func.count(User.id))
              .filter(User.instituicao_id == instituicao_id, User.excluido.is_(False))
              .group_by(User.perfil).all())
    return {(p.value if isinstance(p, UserRole) else str(p)): n for p, n in linhas}


def _inst_saida(db: Session, i: Instituicao) -> dict:
    return {
        "id": i.id, "nome": i.nome, "sigla": i.sigla, "cidade": i.cidade, "uf": i.uf, "pais": i.pais,
        "tipo": i.tipo.value if hasattr(i.tipo, "value") else i.tipo,
        "situacao": i.situacao.value if hasattr(i.situacao, "value") else i.situacao,
        "aprovada_em": i.aprovada_em.isoformat() if i.aprovada_em else None,
        "parceira": bool(i.parceira),
        "pessoas_por_perfil": _contagem_por_perfil(db, i.id),
    }


@router.get("")
def listar_instituicoes(usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    return [_inst_saida(db, i) for i in db.query(Instituicao).order_by(Instituicao.nome).all()]


class DefinirParceira(BaseModel):
    parceira: bool


@router.patch("/{instituicao_id}/parceira")
def definir_parceira(
    instituicao_id: int,
    dados: DefinirParceira,
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    """21/12/2026: o administrador do Rádix marca/desmarca uma instituição como
    PARCEIRA. Membros de instituição parceira pagam metade no plano Workstation.
    O reconhecimento do membro é por vínculo (users.instituicao_id)."""
    inst = db.get(Instituicao, instituicao_id)
    if inst is None:
        raise HTTPException(status_code=404, detail="Instituição não encontrada.")
    antes = bool(inst.parceira)
    inst.parceira = bool(dados.parceira)
    _auditar(
        db, usuario.id, "instituicao_parceira_alterada", inst.id,
        f"Instituição '{inst.nome}' parceira: {antes} -> {inst.parceira}.",
    )
    db.commit()
    db.refresh(inst)
    return _inst_saida(db, inst)


@router.get("/nomes-antigos")
def nomes_antigos(usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    """I9: textos livres de instituicao das contas que ainda nao tem
    instituicao cadastrada, com quantas pessoas usam cada um."""
    linhas = (db.query(User.instituicao, func.count(User.id))
              .filter(User.instituicao_id.is_(None), User.instituicao.isnot(None), User.excluido.is_(False))
              .group_by(User.instituicao).order_by(func.count(User.id).desc()).all())
    return [{"texto": t, "pessoas": n} for t, n in linhas if (t or "").strip()]


class VincularNomes(BaseModel):
    textos: list[str] = Field(min_length=1, max_length=50)


@router.post("/{instituicao_id}/vincular-nomes")
def vincular_nomes(
    instituicao_id: int,
    dados: VincularNomes,
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    inst = db.get(Instituicao, instituicao_id)
    if not inst:
        raise HTTPException(status_code=404, detail="Instituição não encontrada.")
    textos = [t for t in dados.textos if t and len(t) <= 200]
    alvo = db.query(User).filter(User.instituicao_id.is_(None), User.instituicao.in_(textos), User.excluido.is_(False))
    # contas com poder geral nunca mudam de escopo por aqui
    alvo = alvo.filter(User.perfil.notin_([UserRole.administrador, UserRole.suporte]))
    n = 0
    for u in alvo.all():
        u.instituicao_id = inst.id
        n += 1
    _auditar(db, usuario.id, "vinculo_nomes_instituicao", inst.id,
             f"{n} contas ligadas à instituição #{inst.id} pelos textos antigos: {', '.join(textos)[:400]}.")
    db.commit()
    return {"vinculadas": n}


@router.get("/indicacoes")
def listar_indicacoes(usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    linhas = (db.query(IndicacaoAdministrador, Instituicao, User)
              .join(Instituicao, Instituicao.id == IndicacaoAdministrador.instituicao_id)
              .join(User, User.id == IndicacaoAdministrador.indicado_id)
              .filter(IndicacaoAdministrador.situacao == "pendente").all())
    return [{"id": ind.id, "instituicao": inst.nome, "instituicao_id": inst.id, "indicado_id": u.id, "indicado_nome": u.nome,
             "indicado_email": u.email, "perfil_atual": perfil_texto(u),
             "criada_em": ind.criada_em.isoformat() if ind.criada_em else None} for ind, inst, u in linhas]


def _revisar_indicacao(db: Session, usuario: User, indicacao_id: int, aprovar: bool) -> dict:
    ind = db.get(IndicacaoAdministrador, indicacao_id)
    if not ind or ind.situacao != "pendente":
        raise HTTPException(status_code=404, detail="Indicação não encontrada ou já revisada.")
    indicado = db.get(User, ind.indicado_id)
    ind.situacao = "aprovada" if aprovar else "recusada"
    ind.revisada_por_id = usuario.id
    ind.revisada_em = datetime.now(timezone.utc)
    if aprovar:
        if not indicado or indicado.excluido or indicado.instituicao_id != ind.instituicao_id:
            raise HTTPException(status_code=409, detail="A pessoa indicada não pertence mais à instituição.")
        anterior = perfil_texto(indicado)
        indicado.perfil = UserRole.administrador_instituicao
        from app.modules.sessoes import encerrar_sessoes_do_usuario
        encerrar_sessoes_do_usuario(db, indicado.id, "perfil_alterado")  # entra de novo com o perfil novo (e as 2 etapas)
        _auditar(db, usuario.id, "aprovacao_administrador_instituicao", ind.instituicao_id,
                 f"Indicação #{ind.id} aprovada: conta #{indicado.id} passou de {anterior} a administrador da instituição.")
    else:
        _auditar(db, usuario.id, "recusa_administrador_instituicao", ind.instituicao_id, f"Indicação #{ind.id} recusada.")
    db.commit()
    return {"situacao": ind.situacao}


@router.post("/indicacoes/{indicacao_id}/aprovar")
def aprovar_indicacao(indicacao_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    return _revisar_indicacao(db, usuario, indicacao_id, True)


@router.post("/indicacoes/{indicacao_id}/recusar")
def recusar_indicacao(indicacao_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    return _revisar_indicacao(db, usuario, indicacao_id, False)


# ------------------------------------------------------------------ administrador da instituicao
def _atividades(db: Session, instituicao_id: int, limite: int) -> list[dict]:
    ids = [i for (i,) in db.query(User.id).filter(User.instituicao_id == instituicao_id)]
    if not ids:
        return []
    linhas = (db.query(AuditLog).filter(AuditLog.usuario_id.in_(ids))
              .order_by(AuditLog.id.desc()).limit(limite).all())
    return [{"id": r.id, "usuario_id": r.usuario_id, "acao": r.acao, "resultado": r.resultado,
             "criado_em": r.criado_em.isoformat() if r.criado_em else None} for r in linhas]


@router.get("/minha")
def minha_instituicao(
    usuario: User = Depends(exigir_perfis(UserRole.administrador_instituicao)),
    db: Session = Depends(get_db),
):
    inst = instituicao_ativa_do_gestor(db, usuario)
    return _inst_saida(db, inst)


@router.get("/minha/atividades")
def minhas_atividades(
    limite: int = Query(100, ge=1, le=500),
    usuario: User = Depends(exigir_perfis(UserRole.administrador_instituicao)),
    db: Session = Depends(get_db),
):
    """So acao, resultado e data (sem os detalhes livres, que podem citar
    pessoas de fora), das pessoas DA instituicao dele."""
    inst = instituicao_ativa_do_gestor(db, usuario)
    return _atividades(db, inst.id, limite)


class Indicar(BaseModel):
    usuario_id: int = Field(ge=1)


@router.post("/minha/indicar-administrador", status_code=201)
def indicar_administrador(
    dados: Indicar,
    usuario: User = Depends(exigir_perfis(UserRole.administrador_instituicao)),
    db: Session = Depends(get_db),
):
    inst = instituicao_ativa_do_gestor(db, usuario)
    indicado = db.get(User, dados.usuario_id)
    if (not indicado or indicado.excluido or indicado.instituicao_id != inst.id
            or indicado.perfil not in PERFIS_GERIDOS_PELA_INSTITUICAO):
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    ja = (db.query(IndicacaoAdministrador)
          .filter(IndicacaoAdministrador.indicado_id == indicado.id, IndicacaoAdministrador.situacao == "pendente").first())
    if ja:
        raise HTTPException(status_code=409, detail="Esta pessoa já foi indicada e aguarda o administrador do Rádix.")
    ind = IndicacaoAdministrador(instituicao_id=inst.id, indicado_id=indicado.id, indicado_por_id=usuario.id)
    db.add(ind)
    db.flush()
    _auditar(db, usuario.id, "indicacao_administrador_instituicao", inst.id,
             f"Conta #{indicado.id} indicada como 2º administrador da instituição (indicação #{ind.id}); aguarda o Rádix.")
    db.commit()
    return {"indicacao_id": ind.id, "situacao": "pendente"}


# ------------------------------------------------------------------ detalhe (administrador do Radix)
# (depois das rotas fixas acima: "/{instituicao_id}" casaria com "minha")
@router.get("/{instituicao_id}")
def detalhe_instituicao(instituicao_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)), db: Session = Depends(get_db)):
    inst = db.get(Instituicao, instituicao_id)
    if not inst:
        raise HTTPException(status_code=404, detail="Instituição não encontrada.")
    pessoas = (db.query(User).filter(User.instituicao_id == inst.id, User.excluido.is_(False)).order_by(User.nome).all())
    saida = _inst_saida(db, inst)
    saida["pessoas"] = [{"id": u.id, "nome": u.nome, "email": u.email,
                         "perfil": perfil_texto(u),
                         "ativo": bool(u.ativo), "bloqueado": bool(u.bloqueado)} for u in pessoas]
    return saida


class AtualizarInstituicao(BaseModel):
    nome: Optional[str] = Field(None, min_length=3, max_length=200)
    sigla: Optional[str] = Field(None, max_length=30)
    situacao: Optional[SituacaoInstituicao] = None


@router.patch("/{instituicao_id}")
def atualizar_instituicao(
    instituicao_id: int,
    dados: AtualizarInstituicao,
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    inst = db.get(Instituicao, instituicao_id)
    if not inst:
        raise HTTPException(status_code=404, detail="Instituição não encontrada.")
    mudancas = []
    if dados.nome is not None and _limpar(dados.nome) != inst.nome:
        novo = _limpar(dados.nome) or inst.nome
        if db.query(Instituicao).filter(func.lower(Instituicao.nome) == novo.lower(), Instituicao.id != inst.id).first():
            raise HTTPException(status_code=409, detail="Já existe uma instituição com este nome.")
        mudancas.append(f"nome '{inst.nome}' -> '{novo}'")
        inst.nome = novo
    if dados.sigla is not None and _limpar(dados.sigla) != inst.sigla:
        mudancas.append(f"sigla -> '{_limpar(dados.sigla) or '-'}'")
        inst.sigla = _limpar(dados.sigla)
    acao = "edicao_instituicao"
    if dados.situacao is not None and dados.situacao != inst.situacao:
        acao = "suspensao_instituicao" if dados.situacao == SituacaoInstituicao.suspensa else "reativacao_instituicao"
        mudancas.append(f"situação -> {dados.situacao.value}")
        inst.situacao = dados.situacao
    if mudancas:
        _auditar(db, usuario.id, acao, inst.id, f"Instituição #{inst.id}: {'; '.join(mudancas)}.")
        db.commit()
    return _inst_saida(db, inst)


@router.get("/{instituicao_id}/atividades")
def atividades_instituicao(
    instituicao_id: int,
    limite: int = Query(200, ge=1, le=1000),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    if not db.get(Instituicao, instituicao_id):
        raise HTTPException(status_code=404, detail="Instituição não encontrada.")
    return _atividades(db, instituicao_id, limite)
