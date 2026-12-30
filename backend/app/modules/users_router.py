import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import Literal, Optional
from app.core.database import get_db
from app.core.security import gerar_hash_senha
from app.core.politica_senha import problema_na_senha
from app.core.limites import Email, Instituicao, InstituicaoLida, Nome, Senha, TextoCurto, TextoMedio
from app.core.email import enviar_email_acesso_aprovado, enviar_email_acesso_rejeitado
from app.modules.tentar_email import tentar_email
from app.modules.users import User, UserRole, perfil_texto
from app.modules.conta_por_email import conta_com_email, email_para_gravar
from app.modules.auth import exigir_perfis, obter_usuario_atual, PERFIS_ADMIN
from app.modules.access_requests import AccessRequest, StatusSolicitacaoAcesso
from app.modules.audit_logs import AuditLog
from app.modules.instituicoes import (
    PERFIS_GERIDOS_PELA_INSTITUICAO,
    PERFIS_GESTAO_PESSOAS,
    conferir_alvo_no_escopo,
    eh_admin_instituicao,
    filtrar_usuarios_do_escopo,
    instituicao_ativa_do_gestor,
)


def _quem(gestor: User) -> str:
    """Complemento da auditoria: deixa claro quando quem agiu foi o
    administrador DA INSTITUICAO (30/11/2026)."""
    return f" [administrador da instituição #{gestor.instituicao_id}]" if eh_admin_instituicao(gestor) else ""

router = APIRouter(prefix="/users", tags=["Usuários"])

# Foto de perfil (autoatendimento) - guardada fora do diretorio da app, no
# bind mount ./backend do docker-compose (persiste no host, sobrevive a
# rebuilds do container). Servida como estatico em /uploads (ver main.py).
DIRETORIO_AVATARS = os.path.join(os.path.dirname(__file__), "..", "..", "uploads", "avatars")
TIPOS_IMAGEM_PERMITIDOS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
TAMANHO_MAXIMO_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB


def _detectar_extensao_por_assinatura(conteudo: bytes) -> Optional[str]:
    """
    Confirma o tipo real do arquivo pelos primeiros bytes (assinatura
    binaria), em vez de confiar so no Content-Type enviado pelo navegador
    (facilmente falsificavel). Retorna a extensao correspondente, ou None
    se a assinatura nao bater com nenhum formato permitido.
    """
    if conteudo.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if conteudo.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if conteudo[:4] == b"RIFF" and conteudo[8:12] == b"WEBP":
        return ".webp"
    return None


def _remover_arquivo_avatar(foto_url: Optional[str]) -> None:
    """Apaga o arquivo antigo do disco ao trocar/remover a foto. Silencioso
    em caso de falha - nao deve quebrar o fluxo principal por causa disso."""
    if not foto_url or not foto_url.startswith("/uploads/avatars/"):
        return
    caminho = os.path.join(DIRETORIO_AVATARS, os.path.basename(foto_url))
    try:
        if os.path.isfile(caminho):
            os.remove(caminho)
    except OSError:
        pass

class UsuarioCriar(BaseModel):
    nome: Nome
    email: Email
    senha: Senha
    perfil: UserRole = UserRole.estudante
    instituicao: Optional[Instituicao] = None

class UsuarioResposta(BaseModel):
    id: int
    nome: str
    email: str
    perfil: str
    instituicao: InstituicaoLida
    ativo: bool
    bloqueado: bool
    foto_perfil_url: Optional[str] = None
    criado_em: Optional[datetime] = None
    instituicao_id: Optional[int] = None

    class Config:
        from_attributes = True

class UsuarioAprovadoResposta(UsuarioResposta):
    # falso: a conta foi criada, mas o e-mail que avisa a pessoa nao saiu (RDX-244)
    aviso_enviado: bool = True


class UsuarioAtualizar(BaseModel):
    nome: Optional[Nome] = None
    instituicao: Optional[Instituicao] = None


class UsuarioExcluidoResposta(BaseModel):
    id: int
    nome: str
    email: str
    perfil: str
    instituicao: InstituicaoLida
    excluido_em: Optional[datetime] = None
    excluido_por: Optional[str] = None


class SolicitacaoAcessoResposta(BaseModel):
    id: int
    nome: str
    email: str
    instituicao: InstituicaoLida
    perfil_solicitado: str
    motivo: Optional[str] = None
    status: str
    motivo_rejeicao: Optional[str] = None
    criado_em: Optional[datetime] = None
    email_confirmado_em: Optional[datetime] = None
    # M2 (01/11/2026): o e-mail ja tem conta ativa? (perfil dela) - a tela
    # avisa e nao deixa aprovar (seria conta duplicada ou troca de perfil)
    conta_existente_perfil: Optional[str] = None
    instituicao_id: Optional[int] = None

    class Config:
        from_attributes = True


class RejeitarSolicitacao(BaseModel):
    motivo: TextoMedio


class AprovarSolicitacao(BaseModel):
    # Obrigatorio: o admin decide o perfil de fato concedido - pode honrar
    # a intencao declarada pelo solicitante (curador/estudante) ou
    # restringir a "estudante", independente do que foi pedido.
    perfil_concedido: UserRole


def _gravar_avatar(nome_arquivo: str, conteudo: bytes) -> None:
    os.makedirs(DIRETORIO_AVATARS, exist_ok=True)
    with open(os.path.join(DIRETORIO_AVATARS, nome_arquivo), "wb") as destino:
        destino.write(conteudo)


# Autoatendimento: o proprio usuario logado troca/remove a sua foto de
# perfil (nao e uma acao de admin - qualquer perfil autenticado pode usar
# essas duas rotas pra si mesmo).
@router.post("/me/avatar", response_model=UsuarioResposta)
async def enviar_foto_perfil(
    arquivo: UploadFile = File(...),
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(obter_usuario_atual),
):
    if arquivo.content_type not in TIPOS_IMAGEM_PERMITIDOS:
        raise HTTPException(
            status_code=422,
            detail="Formato de imagem não suportado. Envie um arquivo JPEG, PNG ou WEBP.",
        )

    conteudo = await arquivo.read()
    if not conteudo:
        raise HTTPException(status_code=422, detail="Arquivo vazio.")
    if len(conteudo) > TAMANHO_MAXIMO_AVATAR_BYTES:
        raise HTTPException(status_code=422, detail="A imagem deve ter no máximo 5 MB.")

    # A extensao final vem da assinatura binaria real do arquivo, nao do
    # Content-Type (que so serve de filtro rapido acima) - evita que um
    # arquivo malicioso disfarcado de imagem seja salvo com extensao de
    # imagem so por causa do header.
    extensao = _detectar_extensao_por_assinatura(conteudo)
    if not extensao:
        raise HTTPException(
            status_code=422,
            detail="O arquivo enviado não é uma imagem JPEG, PNG ou WEBP válida.",
        )

    foto_antiga = usuario_atual.foto_perfil_url
    novo_nome_arquivo = f"{usuario_atual.id}-{uuid.uuid4().hex}{extensao}"
    # gravar no disco fora da linha principal (SonarCloud S7493): numa rota
    # "async", um open()/write() comum para o servidor inteiro ate terminar
    await run_in_threadpool(_gravar_avatar, novo_nome_arquivo, conteudo)

    usuario_atual.foto_perfil_url = f"/uploads/avatars/{novo_nome_arquivo}"
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="atualizacao_foto_perfil", entidade="user",
        entidade_id=usuario_atual.id, resultado="sucesso",
    ))
    db.commit()
    db.refresh(usuario_atual)

    _remover_arquivo_avatar(foto_antiga)
    return usuario_atual


@router.delete("/me/avatar", response_model=UsuarioResposta)
def remover_foto_perfil(
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(obter_usuario_atual),
):
    if not usuario_atual.foto_perfil_url:
        raise HTTPException(status_code=404, detail="Você não tem uma foto de perfil definida.")

    foto_antiga = usuario_atual.foto_perfil_url
    usuario_atual.foto_perfil_url = None
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="remocao_foto_perfil", entidade="user",
        entidade_id=usuario_atual.id, resultado="sucesso",
    ))
    db.commit()
    db.refresh(usuario_atual)

    _remover_arquivo_avatar(foto_antiga)
    return usuario_atual


def _pedido_no_escopo(db: Session, gestor: User, request_id: int) -> AccessRequest:
    """Administrador da instituicao so ve pedidos DA instituicao dele; os
    demais respondem 404 (nao revela que existem)."""
    pedido = db.query(AccessRequest).filter(AccessRequest.id == request_id).first()
    if pedido and eh_admin_instituicao(gestor) and pedido.instituicao_id != instituicao_ativa_do_gestor(db, gestor).id:
        pedido = None
    if not pedido:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")
    return pedido


def _conferir_perfil_concedido(gestor: User, perfil: UserRole) -> None:
    """Administrador da instituicao concede so estudante, professor, curador
    e pesquisador (I3/I4). Ninguem concede "administrador da instituicao" por
    aqui: so pela aprovacao do cadastro da instituicao ou por indicacao."""
    if perfil == UserRole.administrador_instituicao:
        raise HTTPException(status_code=422, detail="O administrador da instituição é definido pelo cadastro da instituição ou por indicação aprovada.")
    if eh_admin_instituicao(gestor) and perfil not in PERFIS_GERIDOS_PELA_INSTITUICAO:
        raise HTTPException(status_code=403, detail="O administrador da instituição concede só os perfis estudante, professor, curador e pesquisador.")


# IMPORTANTE: estas rotas com prefixo fixo "/access-requests" precisam vir
# ANTES de "/{user_id}" no arquivo - senao o FastAPI tenta casar
# "access-requests" como se fosse um user_id (int) e cai em 422 antes de
# alcancar essas rotas.
@router.get("/access-requests", response_model=list[SolicitacaoAcessoResposta])
def listar_solicitacoes_acesso(
    status_filtro: Optional[str] = Query("pendente", max_length=30),
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS)),
):
    """Lista as solicitacoes de acesso (por padrao, so as pendentes).
    Administrador da instituicao: so os pedidos que escolheram a instituicao
    dele (30/11/2026, decisao I8)."""
    query = db.query(AccessRequest)
    if eh_admin_instituicao(usuario_atual):
        query = query.filter(AccessRequest.instituicao_id == instituicao_ativa_do_gestor(db, usuario_atual).id)
    if status_filtro:
        query = query.filter(AccessRequest.status == status_filtro)
    if status_filtro == "pendente":
        # So pedidos com e-mail ja confirmado chegam para analise - os que
        # ainda aguardam confirmacao nao sao "pedidos de verdade" ainda.
        query = query.filter(AccessRequest.email_confirmado_em.isnot(None))
    pedidos = query.order_by(AccessRequest.criado_em.desc()).all()
    emails = {p.email.lower() for p in pedidos}
    contas = {
        (u.email or "").lower(): (perfil_texto(u))
        for u in db.query(User).filter(func.lower(User.email).in_(emails), User.excluido.is_(False))
    } if emails else {}
    saida = []
    for p in pedidos:
        item = SolicitacaoAcessoResposta.model_validate(p)
        item.conta_existente_perfil = contas.get(p.email.lower())
        saida.append(item)
    return saida


@router.post("/access-requests/{request_id}/approve", response_model=UsuarioAprovadoResposta)
def aprovar_solicitacao_acesso(
    request_id: int,
    dados: AprovarSolicitacao,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS)),
):
    """Aprova a solicitacao: cria o User de verdade, reaproveitando a senha
    que o solicitante ja definiu no formulario (nao gera senha nova). O
    perfil concedido e o que o admin escolher em `dados.perfil_concedido`
    - pode ser diferente da intencao original (`pedido.perfil_solicitado`),
    por exemplo restringindo a "estudante"."""
    pedido = _pedido_no_escopo(db, usuario_atual, request_id)
    if pedido.status != StatusSolicitacaoAcesso.pendente:
        raise HTTPException(status_code=409, detail="Essa solicitação já foi revisada.")
    _conferir_perfil_concedido(usuario_atual, dados.perfil_concedido)
    if not pedido.email_confirmado_em:
        raise HTTPException(
            status_code=409, detail="O solicitante ainda não confirmou o e-mail."
        )

    existente = conta_com_email(db, pedido.email)
    if existente:
        raise HTTPException(
            status_code=409,
            detail="Já existe uma conta com este e-mail. Rejeite a solicitação se for duplicada.",
        )

    novo = User(
        nome=pedido.nome,
        email=email_para_gravar(pedido.email),
        senha_hash=pedido.senha_hash,
        perfil=dados.perfil_concedido,
        instituicao=pedido.instituicao,
        instituicao_id=pedido.instituicao_id,
    )
    db.add(novo)
    db.flush()

    pedido.status = StatusSolicitacaoAcesso.aprovada
    pedido.revisado_por_id = usuario_atual.id
    pedido.revisado_em = datetime.now(timezone.utc)

    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="aprovacao_solicitacao_acesso", entidade="user",
        entidade_id=novo.id, resultado="sucesso",
        detalhes=(
            f"Solicitação #{pedido.id} de {pedido.email} aprovada (intenção declarada: "
            f"'{pedido.perfil_solicitado}'), conta criada com perfil {perfil_texto(novo)}."
            + _quem(usuario_atual)
        ),
    ))
    db.commit()
    db.refresh(novo)

    resposta = UsuarioAprovadoResposta.model_validate(novo)
    # o endereco e o nome sao lidos antes: se o envio falhar, a sessao grava a falha
    resposta.aviso_enviado = tentar_email(
        db, lambda: enviar_email_acesso_aprovado(resposta.email, resposta.nome), "Aviso de acesso aprovado",
        usuario_atual.id, "user", novo.id)
    return resposta


@router.post("/access-requests/{request_id}/reject")
def rejeitar_solicitacao_acesso(
    request_id: int,
    dados: RejeitarSolicitacao,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS)),
):
    if not dados.motivo or not dados.motivo.strip():
        raise HTTPException(status_code=422, detail="Informe o motivo da rejeição.")

    pedido = _pedido_no_escopo(db, usuario_atual, request_id)
    if pedido.status != StatusSolicitacaoAcesso.pendente:
        raise HTTPException(status_code=409, detail="Essa solicitação já foi revisada.")

    pedido.status = StatusSolicitacaoAcesso.rejeitada
    pedido.motivo_rejeicao = dados.motivo
    pedido.revisado_por_id = usuario_atual.id
    pedido.revisado_em = datetime.now(timezone.utc)

    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="rejeicao_solicitacao_acesso", entidade="user",
        resultado="sucesso",
        detalhes=f"Solicitação #{pedido.id} de {pedido.email} rejeitada: {dados.motivo}" + _quem(usuario_atual),
    ))
    db.commit()

    aviso_enviado = tentar_email(
        db, lambda: enviar_email_acesso_rejeitado(pedido.email, pedido.nome, dados.motivo), "Aviso de solicitação rejeitada",
        usuario_atual.id, "access_request", pedido.id)
    return {"mensagem": "Solicitação rejeitada.", "aviso_enviado": aviso_enviado}


@router.get("/", response_model=list[UsuarioResposta])
def listar_usuarios(
    instituicao_id: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS))
):
    """Lista os usuarios ativos (exclui os removidos via soft-delete -
    ver GET /users/deleted pra ve-los). Administrador da instituicao: so as
    pessoas DA instituicao dele (30/11/2026); administrador do Radix pode
    filtrar por instituicao."""
    consulta = filtrar_usuarios_do_escopo(db, db.query(User).filter(User.excluido.is_(False)), usuario_atual)
    if instituicao_id is not None and not eh_admin_instituicao(usuario_atual):
        consulta = consulta.filter(User.instituicao_id == instituicao_id)
    return consulta.all()


@router.get("/deleted", response_model=list[UsuarioExcluidoResposta])
def listar_usuarios_excluidos(
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_ADMIN))
):
    """
    Lista os usuarios excluidos (soft-delete) - mantidos no banco pra
    preservar historico/auditoria (curations, audit_logs etc continuam
    apontando pra eles), so saem da listagem padrao.
    """
    excluidos = (
        db.query(User)
        .filter(User.excluido.is_(True))
        .order_by(User.excluido_em.desc())
        .all()
    )
    return [
        UsuarioExcluidoResposta(
            id=u.id,
            nome=u.nome,
            email=u.email,
            perfil=perfil_texto(u),
            instituicao=u.instituicao,
            excluido_em=u.excluido_em,
            excluido_por=u.excluido_por.nome if u.excluido_por else None,
        )
        for u in excluidos
    ]


@router.get("/{user_id}", response_model=UsuarioResposta)
def obter_usuario(
    user_id: int,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS))
):
    return conferir_alvo_no_escopo(db, usuario_atual, db.query(User).filter(User.id == user_id).first())

@router.post("/", response_model=UsuarioResposta)
def criar_usuario(
    dados: UsuarioCriar,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_ADMIN))
):
    if dados.perfil == UserRole.administrador_instituicao:
        # so pelo fluxo da instituicao (aprovacao do cadastro ou indicacao
        # aprovada), sempre ligado a uma instituicao (30/11/2026)
        raise HTTPException(status_code=422, detail="O administrador da instituição é criado pela aprovação do cadastro da instituição ou por indicação aprovada.")
    problema = problema_na_senha(dados.senha, dados.email, dados.nome)
    if problema:
        raise HTTPException(status_code=422, detail=problema)
    existente = conta_com_email(db, dados.email)
    if existente:
        raise HTTPException(status_code=400, detail="Email já cadastrado")
    novo = User(
        nome=dados.nome,
        email=email_para_gravar(dados.email),
        senha_hash=gerar_hash_senha(dados.senha),
        perfil=dados.perfil,
        instituicao=dados.instituicao
    )
    db.add(novo)
    db.flush()
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="criacao_usuario", entidade="user", entidade_id=novo.id,
        resultado="sucesso", detalhes=f"Usuario {novo.email} criado com perfil {perfil_texto(novo)}.",
    ))
    db.commit()
    db.refresh(novo)
    return novo

@router.post("/{user_id}/encerrar-sessoes")
def encerrar_sessoes_de_usuario(
    user_id: int,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS)),
):
    """
    O administrador encerra TODOS os acessos abertos de um usuario (OWASP
    ASVS 7.4.5) - ex.: suspeita de senha vazada. A pessoa continua com a
    conta ativa e so precisa entrar de novo (para impedir o acesso, use
    Bloquear).
    """
    from app.modules.sessoes import encerrar_sessoes_do_usuario

    usuario = conferir_alvo_no_escopo(db, usuario_atual, db.query(User).filter(User.id == user_id).first())
    fechadas = encerrar_sessoes_do_usuario(db, usuario.id, "pelo_administrador")
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="encerramento_sessoes_pelo_admin", entidade="user",
        entidade_id=usuario.id, resultado="sucesso", detalhes=f"Sessoes encerradas: {fechadas}." + _quem(usuario_atual),
    ))
    db.commit()
    return {"encerradas": fechadas}


# Meios de conferir a identidade (docs/SEGURANCA.md 3.4.1, ASVS 6.4.4). Lista
# FECHADA: nao ha campo de texto livre (nao entra documento nem dado pessoal).
MEIOS_CONFERENCIA = ("email_cadastrado", "presencial", "videochamada", "responsavel_academico")


class RedefinirSegundoFatorIn(BaseModel):
    meios: list[Literal["email_cadastrado", "presencial", "videochamada", "responsavel_academico"]] = Field(max_length=8)
    procedimento_seguido: bool = False


@router.post("/{user_id}/redefinir-segundo-fator")
def redefinir_segundo_fator(
    user_id: int,
    dados: RedefinirSegundoFatorIn,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS)),
):
    """
    A pessoa perdeu o celular E os codigos de recuperacao: o administrador
    apaga o cadastro do aplicativo dela (OWASP ASVS 6.4.x - recuperacao com
    intervencao de outra pessoa). Todos os acessos dela sao encerrados; no
    proximo login, se o perfil exige, ela cadastra o aplicativo de novo.
    Antes de usar, confirme a identidade da pessoa por outro meio (ex.:
    pessoalmente ou pelo e-mail institucional).
    """
    from app.modules import mfa
    from app.modules.sessoes import encerrar_sessoes_do_usuario

    if user_id == usuario_atual.id:
        raise HTTPException(status_code=409, detail="Use o roteiro do servidor para redefinir o seu próprio segundo fator.")
    usuario = conferir_alvo_no_escopo(db, usuario_atual, db.query(User).filter(User.id == user_id).first())
    # ASVS 6.4.4: so redefine com DOIS meios diferentes de conferencia
    # (ordem fixa da lista, sem repeticao) e a confirmacao do procedimento.
    meios = [m for m in MEIOS_CONFERENCIA if m in dados.meios]
    if len(meios) < 2:
        raise HTTPException(status_code=422, detail="Informe dois meios diferentes de conferência da identidade.")
    if not dados.procedimento_seguido:
        raise HTTPException(status_code=422, detail="Confirme que o procedimento de conferência da identidade foi seguido.")
    mfa.desligar(usuario)
    fechadas = encerrar_sessoes_do_usuario(db, usuario.id, "segundo_fator_redefinido")
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="segundo_fator_redefinido_pelo_admin", entidade="user",
        entidade_id=usuario.id, resultado="sucesso",
        detalhes=f"Conferencia de identidade: {', '.join(meios)}. Procedimento 3.4.1 confirmado. Sessoes encerradas: {fechadas}." + _quem(usuario_atual),
    ))
    db.commit()
    return {"mensagem": "Segundo fator redefinido. A pessoa cadastra o aplicativo de novo no próximo login."}


def _exigir_outro_administrador(db: Session, alvo: User, acao: str) -> None:
    """Nunca deixar o sistema sem administrador ativo (M1, 01/11/2026)."""
    if alvo.perfil != UserRole.administrador:
        return
    outros = (
        db.query(User)
        .filter(User.perfil == UserRole.administrador, User.id != alvo.id)
        .filter(User.ativo.is_(True), User.bloqueado.is_(False), User.excluido.is_(False))
        .count()
    )
    if outros == 0:
        raise HTTPException(
            status_code=409,
            detail=f"Não é possível {acao} o último administrador ativo. Cadastre outro administrador antes.",
        )


@router.patch("/{user_id}/block")
def bloquear_usuario(
    user_id: int,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_GESTAO_PESSOAS))
):
    usuario = conferir_alvo_no_escopo(db, usuario_atual, db.query(User).filter(User.id == user_id).first())
    if not usuario.bloqueado:
        # 01/11/2026 (auditoria do administrador, M1)
        if usuario.id == usuario_atual.id:
            raise HTTPException(status_code=422, detail="Você não pode bloquear a própria conta.")
        _exigir_outro_administrador(db, usuario, "bloquear")
    usuario.bloqueado = not usuario.bloqueado
    estado = "bloqueado" if usuario.bloqueado else "desbloqueado"
    # 01/11/2026 (reteste do M1): reativacao tem acao propria na auditoria
    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="bloqueio_usuario" if usuario.bloqueado else "desbloqueio_usuario",
        entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Usuario {usuario.email} foi {estado}." + _quem(usuario_atual),
    ))
    db.commit()
    return {"mensagem": f"Usuário {estado} com sucesso"}


@router.delete("/{user_id}")
def excluir_usuario(
    user_id: int,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_ADMIN))
):
    """
    Exclusao suave: o registro continua no banco (preserva historico -
    curations, audit_logs etc seguem apontando pra ele), so sai da
    listagem padrao e nao pode mais logar. O e-mail fica livre pra um
    novo cadastro (ver constraint parcial na migration e3a2b7c1f9d4).
    """
    usuario = db.query(User).filter(User.id == user_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if usuario.excluido:
        raise HTTPException(status_code=409, detail="Usuário já está excluído.")
    if usuario.id == usuario_atual.id:
        raise HTTPException(status_code=422, detail="Você não pode excluir a própria conta.")
    _exigir_outro_administrador(db, usuario, "excluir")

    usuario.excluido = True
    usuario.excluido_em = datetime.now(timezone.utc)
    usuario.excluido_por_id = usuario_atual.id
    usuario.bloqueado = True  # defesa extra: garante que nao loga mesmo se algo ignorar `excluido`
    # LGPD (04/12/2026): a pasta pessoal da Estacao (imagens que so a pessoa
    # via) sai junto com a conta - imagens no Orthanc e registros
    from app.modules.pasta import apagar_pasta_da_pessoa
    itens_pasta, imagens_pasta = apagar_pasta_da_pessoa(db, usuario.id)
    # 05/12/2026: os melhores momentos tambem (mesma regra da pasta)
    from app.modules.momentos import apagar_momentos_da_pessoa
    momentos = apagar_momentos_da_pessoa(db, usuario.id)
    # 05/12/2026: as aulas guiadas da tomografia que a pessoa criou
    from app.modules.aulas import apagar_roteiros_da_pessoa
    aulas = apagar_roteiros_da_pessoa(db, usuario.id)

    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="exclusao_usuario", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Usuário {usuario.email} excluído."
        + (f" Pasta pessoal apagada: {itens_pasta} itens, {imagens_pasta} imagens." if itens_pasta else "")
        + (f" Melhores momentos apagados: {momentos}." if momentos else "")
        + (f" Aulas guiadas apagadas: {aulas}." if aulas else ""),
    ))
    db.commit()
    return {"mensagem": "Usuário excluído com sucesso."}


@router.patch("/{user_id}", response_model=UsuarioResposta)
def atualizar_usuario(
    user_id: int,
    dados: UsuarioAtualizar,
    db: Session = Depends(get_db),
    usuario_atual: User = Depends(exigir_perfis(*PERFIS_ADMIN))
):
    """
    Atualiza nome e/ou instituicao de um usuario existente.
    NAO permite trocar o perfil por aqui - troca de perfil e sensivel demais
    para um PATCH simples e fica de fora deliberadamente (ver AUDITORIA_BACKEND.md).
    """
    usuario = db.query(User).filter(User.id == user_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    if dados.nome is not None:
        usuario.nome = dados.nome
    if dados.instituicao is not None:
        usuario.instituicao = dados.instituicao

    db.add(AuditLog(
        usuario_id=usuario_atual.id, acao="edicao_usuario", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Dados do usuario {usuario.email} atualizados (nome/instituicao).",
    ))
    db.commit()
    db.refresh(usuario)
    return usuario

class DefinirPlano(BaseModel):
    plano: TextoCurto  # "free" | "pago" (validado no endpoint)


@router.patch("/{user_id}/plano")
def definir_plano(
    user_id: int,
    dados: DefinirPlano,
    autor: User = Depends(exigir_perfis(UserRole.administrador)),
    db: Session = Depends(get_db),
):
    """20/12/2026 (Fluxo de Acesso v6): o administrador define o PLANO de um
    usuario (free | pago). Util para gestao manual e para testar as cotas
    enquanto o pagamento automatico (PR 2) nao esta no ar. 'plano_desde' ancora
    o calculo mensal da cota do Free, e so e definido ao ENTRAR no Free."""
    from app.modules.planos import PLANOS_VALIDOS
    if dados.plano not in PLANOS_VALIDOS:
        raise HTTPException(
            status_code=422,
            detail="Plano invalido. Use 'free', 'pago' ou 'workstation'.",
        )
    alvo = db.get(User, user_id)
    if alvo is None or alvo.excluido:
        raise HTTPException(status_code=404, detail="Usuario nao encontrado.")
    anterior = alvo.plano
    alvo.plano = dados.plano
    if dados.plano == "free" and alvo.plano_desde is None:
        alvo.plano_desde = datetime.now(timezone.utc)
    db.add(AuditLog(
        usuario_id=autor.id, acao="plano_alterado", entidade="user", entidade_id=alvo.id,
        resultado="sucesso", detalhes=f"Plano de {alvo.email}: {anterior} -> {dados.plano}.",
    ))
    db.commit()
    db.refresh(alvo)
    return {"id": alvo.id, "plano": alvo.plano, "plano_desde": alvo.plano_desde}
