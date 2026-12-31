import hashlib
from html import escape
import secrets
from datetime import datetime, timedelta, timezone

from typing import Annotated, Literal

import logging
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Request, Response
from fastapi.responses import JSONResponse
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from app.core.database import SessionLocal, get_db
from app.core.config import settings
from app.core.rate_limit import limitar_por_destinatario, limiter
import time

from app.core.sessao import COOKIE_DOMAIN, COOKIE_SECURE, NOME_COOKIE_TOKEN, definir_cookie_token
from app.core.security import (
    criar_desafio_mfa, criar_token_acesso, decodificar_token, gerar_hash_senha, senha_precisa_atualizar, verificar_senha,
)
from app.modules import mfa
from app.core.politica_senha import problema_na_senha
from app.core.limites import EMAIL_MAX, SENHA_MAX, Codigo, Email, Instituicao, Nome, Senha, TextoMedio
from app.core.email import (
    enviar_email,
    enviar_email_acesso_aprovado,
    enviar_email_cadastro_repetido,
    enviar_email_confirmacao_cadastro,
    enviar_email_redefinicao_senha,
    enviar_email_solicitacao_recebida,
)
from app.modules.users import User, UserRole, perfil_texto
from app.modules.conta_por_email import conta_com_email, email_para_gravar
from app.modules.access_requests import AccessRequest, IntencaoPerfil, StatusSolicitacaoAcesso
from app.modules.audit_logs import AuditLog
from app.modules.tentar_email import exigir_email_do_formulario, exigir_servidor_de_email, tentar_email
from app.modules.sessoes import SessaoUsuario
from app.modules.sessoes import (
    abrir_sessao, encerrar_sessao, encerrar_sessoes_do_usuario, identificador_publico, registrar_uso,
    sessao_aberta, sessoes_abertas,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Autenticação"])

RESET_TOKEN_VALIDADE_MINUTOS = 60

# Confirmacao de e-mail do cadastro (ver AccessRequest): validade do link e
# quantas senhas erradas sao toleradas antes de invalidar o link.
CONFIRMACAO_VALIDADE_HORAS = 24
CONFIRMACAO_MAX_TENTATIVAS = 5


def _resumo_token(token: str) -> str:
    """SHA-256 do codigo do link - e so isso que fica guardado no banco."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

# Nome e atributos do cookie httpOnly que carrega o JWT (migracao de
# localStorage para cookie - 2026-08). httponly=True: inacessivel via JS no
# navegador (mitiga roubo de token por XSS, o que localStorage nunca
# protegia). secure=True fora de development: exige HTTPS pra o navegador
# aceitar/enviar o cookie (em dev, sobre http://localhost, teria que ficar
# False). samesite="lax": cobre o caso de uso daqui (frontend e backend em
# portas diferentes do mesmo host/"site" registravel) sem abrir mao da
# protecao contra CSRF que "none" removeria.
# (definidos em app/core/sessao.py, que tambem renova a sessao em uso)


def _definir_cookie_token(response: Response, token: str) -> None:
    definir_cookie_token(response, token)


oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

class TokenResposta(BaseModel):
    access_token: str
    token_type: str
    perfil: str
    nome: str
    foto_perfil_url: str | None = None


class DesafioSegundoFator(BaseModel):
    """Senha certa, mas falta o segundo fator: "codigo" (digitar o codigo
    do aplicativo) ou "cadastro" (perfil exige e o aplicativo ainda nao foi
    cadastrado). Nenhuma sessao e aberta nesta etapa."""
    segundo_fator: Literal["codigo", "cadastro"]
    desafio: str

# Limite POR CONTA (alem do limite por endereco IP): senhas erradas para o
# mesmo usuario travam novas tentativas, mesmo vindas de enderecos diferentes
# (ataque distribuido - auditoria A-02). TRAVA PROGRESSIVA (18/11/2026): quanto
# mais erros, mais longa a trava. Nunca e permanente sozinha: um bloqueio
# definitivo deixaria qualquer pessoa travar a conta de um colega so digitando
# o e-mail dele (NIST SP 800-63B, OWASP). So falhas contam, entao a trava nao
# se prorroga sozinha. Do nivel mais alto para o mais baixo:
NIVEIS_TRAVA_CONTA = (
    (30, timedelta(hours=24)),
    (20, timedelta(hours=1)),
    (10, timedelta(minutes=15)),
)
LIMITE_FALHAS_POR_CONTA = 10
JANELA_FALHAS_CONTA = timedelta(minutes=15)


def _texto_duracao(duracao: timedelta) -> str:
    minutos = int(duracao.total_seconds() // 60)
    if minutos >= 60:
        horas = minutos // 60
        return f"{horas} hora" + ("s" if horas > 1 else "")
    return f"{minutos} minutos"


def _trava_da_conta(db: Session, usuario_id: int) -> timedelta | None:
    """Duracao da trava em vigor para a conta (None = pode tentar)."""
    agora = datetime.now(timezone.utc)
    for limite, janela in NIVEIS_TRAVA_CONTA:
        falhas = db.query(func.count(AuditLog.id)).filter(
            AuditLog.usuario_id == usuario_id,
            AuditLog.acao == "falha_login",
            AuditLog.criado_em >= agora - janela,
        ).scalar()
        if falhas >= limite:
            return janela
    return None


# Numero fixo que separa estas filas de outras que venham a usar o mesmo
# recurso do PostgreSQL (pg_advisory_xact_lock com duas chaves).
_FILA_LOGIN_POR_CONTA = 8301


def _vez_da_conta(db: Session, usuario_id: int) -> bool:
    """Reserva a vez da conta ate o fim da transacao (o commit que grava a
    falha, ou o fim do pedido). Devolve False se outra tentativa da MESMA conta
    estiver em andamento. A reserva e do PostgreSQL, entao vale mesmo com
    varios processos da API; contas diferentes nao interferem umas nas outras."""
    return bool(db.execute(
        text("SELECT pg_try_advisory_xact_lock(:fila, :conta)"),
        {"fila": _FILA_LOGIN_POR_CONTA, "conta": int(usuario_id)},
    ).scalar())


def _resposta_tentativa_em_andamento() -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "detail": "Outra tentativa de entrar nesta conta está em andamento. Aguarde alguns segundos e tente de novo.",
            "codigo": "tentativa_em_andamento",
        },
        headers={"Retry-After": "5"},
    )


def _resposta_conta_travada(duracao: timedelta) -> JSONResponse:
    """429 com o MOTIVO (codigo) e o tempo (minutos), para a tela explicar em
    qualquer idioma; o texto em portugues vai em "detail", como nas demais."""
    minutos = int(duracao.total_seconds() // 60)
    return JSONResponse(
        status_code=429,
        content={
            "detail": (
                f"Por segurança, esta conta foi travada por até {_texto_duracao(duracao)} depois de muitas "
                "tentativas com a senha errada. Se não foi você, troque a senha em \"Esqueci minha senha\"."
            ),
            "codigo": "conta_travada",
            "minutos": minutos,
        },
        headers={"Retry-After": str(int(duracao.total_seconds()))},
    )


def _avisar_trava(db: Session, usuario: User, duracao: timedelta) -> None:
    """A trava COMECOU agora: registra na auditoria e avisa por e-mail o dono
    da conta (e, no nivel de 24 horas, os administradores). Falha de e-mail
    nunca impede a resposta do login."""
    texto = _texto_duracao(duracao)
    db.add(AuditLog(
        usuario_id=usuario.id, acao="conta_travada_por_tentativas", entidade="user", entidade_id=usuario.id,
        resultado="negado", detalhes=f"Conta travada por {texto} depois de muitas senhas erradas.",
    ))
    db.commit()
    link = f"{settings.FRONTEND_URL}/esqueci-senha"
    destinos = [(usuario.email, "Tentativas de acesso à sua conta - Rádix Imago", f"""
    <p>Olá, {escape(usuario.nome)}.</p>
    <p>Houve várias tentativas de entrar na sua conta do Rádix Imago com a senha errada.
    Por segurança, a conta ficou <strong>travada por até {texto}</strong>.</p>
    <p>Se foi você, aguarde e tente de novo. <strong>Se não foi você</strong>, troque a sua senha:</p>
    <p><a href="{escape(link, quote=True)}">Trocar a senha</a></p>
    """)]
    if duracao >= timedelta(hours=24):
        admins = db.query(User).filter(
            User.perfil == UserRole.administrador, User.ativo.is_(True),
            User.excluido.is_(False), User.bloqueado.isnot(True), User.id != usuario.id,
        ).all()
        for admin in admins:
            destinos.append((admin.email, "Conta travada por 24 horas - Rádix Imago", f"""
            <p>Olá, {escape(admin.nome)}.</p>
            <p>A conta de <strong>{escape(usuario.nome)}</strong> ({escape(usuario.email)}) foi travada por
            24 horas depois de 30 tentativas com a senha errada. Confira a auditoria e, se parecer
            ataque, bloqueie a conta e fale com a pessoa.</p>
            """))
    for destinatario, assunto, corpo in destinos:
        try:
            enviar_email(destinatario, assunto, corpo)
        except Exception as erro:  # noqa: BLE001 - e-mail e melhor esforco aqui
            logger.exception("Falha ao enviar o aviso de conta travada.")
            db.add(AuditLog(
                usuario_id=usuario.id, acao="falha_envio_email", entidade="user", entidade_id=usuario.id,
                resultado="erro", detalhes=f"Aviso de conta travada: e-mail não enviado ({type(erro).__name__}).",
            ))
            db.commit()
# Resumo de senha descartavel, so para gastar o mesmo tempo quando o e-mail nao
# existe e nao revelar, pela demora, quais e-mails estao cadastrados (A-03).
_HASH_FALSO = gerar_hash_senha("senha-descartavel-nunca-valida")


@router.post("/login", response_model=TokenResposta | DesafioSegundoFator)
@limiter.limit("5/minute")
def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    # O formulario padrao de login (OAuth2) nao tem limite de tamanho: sem
    # esta conferencia, um "e-mail" de varios megabytes ia parar inteiro na
    # auditoria (falha_login guarda o e-mail digitado) - OWASP ASVS 1.3.3.
    if len(form_data.username) > EMAIL_MAX or len(form_data.password) > SENHA_MAX:
        raise HTTPException(status_code=422, detail="E-mail ou senha com tamanho inválido.")
    # Exclui usuarios excluidos (soft-delete) da busca - o e-mail pode ter
    # sido reaproveitado por uma conta nova, e essa e a que deve logar.
    usuario = conta_com_email(db, form_data.username)
    if not usuario:
        verificar_senha(form_data.password, _HASH_FALSO)  # igualar o tempo de resposta
        db.add(AuditLog(
            usuario_id=None, acao="falha_login", entidade="user", resultado="negado",
            detalhes=f"Tentativa de login com e-mail não cadastrado: {form_data.username}",
        ))
        db.commit()
        raise HTTPException(status_code=401, detail="Email ou senha incorretos")
    # UMA TENTATIVA POR VEZ PARA A MESMA CONTA (13/12/2026): sem isto, 30
    # pedidos enviados juntos liam a mesma contagem de falhas (ainda baixa),
    # todos passavam, e a trava de 10 erros virava 30 tentativas por rodada.
    # Quem chega enquanto outra tentativa da mesma conta esta em andamento e
    # recusado NA HORA (sem fila: uma fila seguraria conexoes do banco e uma
    # rajada as esgotaria para todos os usuarios). Pessoa de verdade nunca
    # manda dois logins ao mesmo tempo.
    if not _vez_da_conta(db, usuario.id):
        return _resposta_tentativa_em_andamento()
    trava = _trava_da_conta(db, usuario.id)
    if trava:
        # durante a trava nem a senha certa entra
        return _resposta_conta_travada(trava)
    if not verificar_senha(form_data.password, usuario.senha_hash):
        db.add(AuditLog(
            usuario_id=usuario.id, acao="falha_login", entidade="user", entidade_id=usuario.id,
            resultado="negado", detalhes="Senha incorreta.",
        ))
        db.commit()
        trava = _trava_da_conta(db, usuario.id)
        if trava:  # esta falha comecou uma trava: registra e avisa uma vez so
            _avisar_trava(db, usuario, trava)
        raise HTTPException(status_code=401, detail="Email ou senha incorretos")
    # daqui em diante a SENHA ESTA CERTA: dizer o motivo nao revela nada a
    # quem nao conhece a senha, e evita a confusao de "senha incorreta"
    if usuario.bloqueado:
        db.add(AuditLog(
            usuario_id=usuario.id, acao="falha_login", entidade="user", entidade_id=usuario.id,
            resultado="negado", detalhes="Usuario bloqueado.",
        ))
        db.commit()
        return JSONResponse(status_code=403, content={"detail": "Usuário bloqueado", "codigo": "conta_bloqueada"})
    if not usuario.ativo:
        db.add(AuditLog(
            usuario_id=usuario.id, acao="falha_login", entidade="user", entidade_id=usuario.id,
            resultado="negado", detalhes="Usuario inativo.",
        ))
        db.commit()
        return JSONResponse(status_code=403, content={"detail": "Usuário inativo", "codigo": "conta_inativa"})
    # senha guardada em padrao antigo (algoritmo/custo): regrava no padrao
    # atual agora que a senha correta foi digitada (ASVS 11.2.2)
    if senha_precisa_atualizar(usuario.senha_hash):
        usuario.senha_hash = gerar_hash_senha(form_data.password)
    # LOGIN EM DUAS ETAPAS (app/modules/mfa.py, ASVS 6.3.3): a senha certa
    # ainda NAO abre a sessao - devolve um "vale" de 5 min para trocar pelo
    # codigo do aplicativo (ou para cadastrar o aplicativo, se o perfil
    # exige e a pessoa ainda nao cadastrou).
    if mfa.precisa_segundo_fator(usuario):
        db.commit()
        etapa = "codigo" if usuario.totp_ativo else "cadastro"
        return {
            "segundo_fator": etapa,
            "desafio": criar_desafio_mfa(usuario.id, mfa.novo_identificador_desafio()),
        }
    return concluir_login(request, response, db, usuario)


def concluir_login(request: Request, response: Response, db: Session, usuario: User, detalhes: str | None = None) -> dict:
    """Abre a sessao (senha - e, se for o caso, segundo fator - ja conferidos)."""
    # Sessao revogavel (app/modules/sessoes.py): o login anterior DESTE
    # navegador (cookie recebido) e encerrado e uma sessao nova e aberta -
    # o token carrega o identificador dela ("jti"). OWASP ASVS 7.2.4.
    anterior = decodificar_token(request.cookies.get(NOME_COOKIE_TOKEN) or "")
    if anterior:
        encerrar_sessao(db, anterior.get("jti"), "novo_login")
    jti = abrir_sessao(db, usuario.id)
    token = criar_token_acesso({
        "sub": str(usuario.id), "perfil": usuario.perfil, "inicio": int(time.time()), "jti": jti,
    })
    db.add(AuditLog(
        usuario_id=usuario.id, acao="login", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=detalhes,
    ))
    db.commit()
    # Cookie httpOnly (migracao de localStorage) - a resposta JSON abaixo
    # continua identica, por compatibilidade (algum consumidor externo da
    # API pode depender do access_token no corpo; o frontend deste projeto
    # passou a ignorar esse campo e usar so o cookie).
    _definir_cookie_token(response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "perfil": usuario.perfil,
        "nome": usuario.nome,
        "foto_perfil_url": usuario.foto_perfil_url,
    }

def obter_token(request: Request, token_header: str | None = Depends(oauth2_scheme)) -> str | None:
    """Le o token do cookie httpOnly primeiro; cai pro header Authorization
    (Bearer) se o cookie nao existir - mantem clientes antigos/externos que
    ainda mandam o header funcionando durante a migracao."""
    return request.cookies.get(NOME_COOKIE_TOKEN) or token_header


def obter_usuario_atual(request: Request, token: str | None = Depends(obter_token), db: Session = Depends(get_db)):
    if not token:
        raise HTTPException(status_code=401, detail="Não autenticado")
    payload = decodificar_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Token inválido ou expirado")
    usuario = db.query(User).filter(User.id == int(payload["sub"])).first()
    if not usuario or usuario.bloqueado or not usuario.ativo or usuario.excluido:
        raise HTTPException(status_code=401, detail="Acesso negado")
    # a sessao do token precisa continuar ABERTA (saiu, entrou de novo ou
    # trocou a senha -> fechada). Tokens antigos, sem "jti", nao valem mais.
    if not sessao_aberta(db, payload.get("jti"), usuario.id):
        raise HTTPException(status_code=401, detail="Sessão encerrada. Entre novamente.")
    jti: str = payload["jti"]  # sessao_aberta ja conferiu que existe
    request.state.sessao_jti = jti
    # TERMOS (10/11/2026). Antes de usar o sistema, a pessoa precisa ter:
    # 1) aceito os Termos de Uso + anexo do perfil + Politica de Privacidade
    #    na versao atual (primeiro acesso e cada nova versao);
    # 2) marcado o termo de ciencia NESTA sessao (a cada login).
    # Sem isso, so as rotas dos proprios termos, /auth/me e /auth/logout respondem.
    from app.modules import termo_ciencia, termos_uso
    caminho = request.url.path.rstrip("/")
    livres = termo_ciencia.ROTAS_LIVRES | termos_uso.ROTAS_LIVRES
    if caminho not in livres:
        if not termos_uso.termos_aceitos(db, usuario):
            raise HTTPException(status_code=403, detail=termos_uso.CODIGO_PENDENTE)
        if not termo_ciencia.termo_aceito(db.get(SessaoUsuario, jti)):
            raise HTTPException(status_code=403, detail=termo_ciencia.CODIGO_PENDENTE)
    registrar_uso(db, jti)  # "ultimo uso" visto em Meus acessos (no maximo a cada 5 min)
    # usuario conferido no banco: a resposta pode renovar a sessao
    # (app/core/sessao.py - quem esta trabalhando nao e deslogado no meio)
    request.state.usuario_sessao = (usuario.id, perfil_texto(usuario))
    return usuario

# Registro central de quais perfis podem acessar cada area do sistema -
# consultar aqui para saber "quem pode fazer o que" (ex.: auditoria de LGPD).
PERFIS_ADMIN = (UserRole.administrador,)
PERFIS_IMAGENS = (UserRole.administrador, UserRole.suporte)
# Curadoria: LEITURA (ver fichas, fila, indicadores) inclui o suporte; ESCRITA
# (aprovar, descartar, editar, achados, vocabulario, macros, voz) NAO: o suporte
# mantem o ambiente e nao interfere na curadoria cientifica (decisao 02/11/2026).
PERFIS_CURADORIA = (UserRole.administrador, UserRole.suporte, UserRole.curador)
PERFIS_CURADORIA_ESCRITA = (UserRole.administrador, UserRole.curador)
# Etapa C (08/11/2026): o professor tambem preenche fichas, mas SO as que ele
# comecou como sugestao (conferir_acesso_ficha em curation/common.py) e nunca
# aprova/descarta - essas rotas continuam com PERFIS_CURADORIA_ESCRITA.
PERFIS_FICHA_LEITURA = (UserRole.administrador, UserRole.suporte, UserRole.curador, UserRole.professor)
PERFIS_FICHA_ESCRITA = (UserRole.administrador, UserRole.curador, UserRole.professor)
# Quem pode ENVIAR (POST /images/upload) e VER a fila de imagens recebidas -
# mais amplo que PERFIS_IMAGENS de proposito: professor e curador podem
# incluir imagens novas e conferir o que ja enviaram, mas continuam SEM
# poder ativar/desativar imagens de terceiros nem disparar a sincronizacao
# em lote com o Orthanc (isso exige PERFIS_IMAGENS, so administrador/
# suporte) - privilegio minimo: dar so o acesso necessario para a tarefa
# pedida, nao todo o modulo de imagens.
PERFIS_ENVIO_IMAGENS = (UserRole.administrador, UserRole.suporte, UserRole.curador, UserRole.professor)


def exigir_perfis(*perfis_permitidos: UserRole):
    """
    Fabrica um guardiao de permissao reutilizavel como dependencia do FastAPI.
    Uso: usuario: User = Depends(exigir_perfis(UserRole.administrador, UserRole.suporte))
    """
    def guardiao(usuario: User = Depends(obter_usuario_atual)) -> User:
        if usuario.perfil not in perfis_permitidos:
            nomes = ", ".join(p.value for p in perfis_permitidos)
            raise HTTPException(
                status_code=403,
                detail=f"Acesso negado: requer um destes perfis: {nomes}.",
            )
        return usuario
    return guardiao

@router.get("/me")
def meu_perfil(request: Request, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    from app.modules.termo_ciencia import termo_aceito
    from app.modules.termos_uso import termos_aceitos
    return {
        "id": usuario.id,
        "nome": usuario.nome,
        "email": usuario.email,
        "perfil": usuario.perfil,
        "plano": getattr(usuario, "plano", "pago"),
        "foto_perfil_url": usuario.foto_perfil_url,
        "termos_uso_pendentes": not termos_aceitos(db, usuario),
        "termo_ciencia_pendente": not termo_aceito(db.get(SessaoUsuario, getattr(request.state, "sessao_jti", None) or "")),
    }

@router.get("/sessao")
def situacao_da_sessao(token: str | None = Depends(obter_token)):
    """Quando a sessao vence (BUG-34 do relatorio de 06/12/2026: expirava
    sem aviso). So LE o token: nao passa por obter_usuario_atual, entao NAO
    renova a sessao - perguntar "quando vence?" nao conta como uso, e a regra
    de 60 min parado continua valendo. A tela avisa 5 min antes e o botao
    "Continuar conectado" chama /auth/me (esse sim renova).
    - expira_em: fim por inatividade (segundos desde 1970);
    - limite_em: fim absoluto (SESSAO_MAXIMA_HORAS depois do login);
    sem sessao valida: 401."""
    from app.core.security import decodificar_token

    dados = decodificar_token(token) if token else None
    if not dados:
        raise HTTPException(status_code=401, detail="Sessão encerrada.")
    inicio = dados.get("inicio")
    limite = int(inicio) + settings.SESSAO_MAXIMA_HORAS * 3600 if isinstance(inicio, (int, float)) else None
    return {"expira_em": int(dados["exp"]), "limite_em": limite, "agora": int(time.time())}


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    Logout: apaga o cookie httpOnly do token (fim da migracao de
    localStorage - antes disso era so simbolico). O JWT em si continua
    stateless (sem lista de revogacao) - se alguem tiver guardado o valor
    do token por fora do cookie, ele so perde validade quando expirar.
    """
    # fecha a sessao no servidor: uma copia do token deixa de valer na hora
    # (OWASP ASVS 7.4.1) - antes o logout so apagava o cookie
    encerrar_sessao(db, getattr(request.state, "sessao_jti", None), "logout")
    response.delete_cookie(key=NOME_COOKIE_TOKEN, path="/", samesite="lax", secure=COOKIE_SECURE, domain=COOKIE_DOMAIN)
    # pede ao navegador que descarte o que guardou em cache desta origem
    # (OWASP ASVS 14.3.1); as preferencias locais (tema) sao mantidas
    response.headers["Clear-Site-Data"] = '"cache"'
    db.add(AuditLog(
        usuario_id=usuario.id, acao="logout", entidade="user", entidade_id=usuario.id,
        resultado="sucesso",
    ))
    db.commit()
    return {"mensagem": "Logout registrado com sucesso."}

class TrocarSenha(BaseModel):
    senha_atual: Senha
    nova_senha: Senha

@router.post("/change-password")
def trocar_senha_propria(
    request: Request,
    dados: TrocarSenha,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Autotroca de senha: o proprio usuario logado troca a sua senha."""
    if not verificar_senha(dados.senha_atual, usuario.senha_hash):
        db.add(AuditLog(
            usuario_id=usuario.id, acao="falha_troca_senha", entidade="user", entidade_id=usuario.id,
            resultado="negado", detalhes="Senha atual incorreta.",
        ))
        db.commit()
        raise HTTPException(status_code=401, detail="Senha atual incorreta.")

    problema = problema_na_senha(dados.nova_senha, usuario.email, usuario.nome)
    if problema:
        raise HTTPException(status_code=422, detail=problema)

    usuario.senha_hash = gerar_hash_senha(dados.nova_senha)
    # senha nova: os OUTROS aparelhos precisam entrar de novo; este continua
    # (OWASP ASVS 7.4.3)
    fechadas = encerrar_sessoes_do_usuario(
        db, usuario.id, "troca_senha", exceto_jti=getattr(request.state, "sessao_jti", None)
    )
    db.add(AuditLog(
        usuario_id=usuario.id, acao="troca_senha", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Outras sessoes encerradas: {fechadas}.",
    ))
    db.commit()
    return {"mensagem": "Senha alterada com sucesso."}


class SolicitarRedefinicao(BaseModel):
    email: Email
    # Idioma da tela que fez o pedido (ver frontend/src/i18n/config.ts) -
    # so usado pra escolher o template do e-mail (PT/EN); nao tem efeito
    # nenhum sobre token/expiracao/seguranca. "pt" se omitido ou invalido,
    # sem 422 - o formulario de "esqueci a senha" nao deve falhar por causa
    # de um campo puramente cosmetico.
    idioma: str | None = Field(default=None, max_length=10)


def _redefinir_se_houver_conta(email: str, idioma: str) -> None:
    """Depois da resposta, com sessao propria do banco: nem o banco nem o servidor de e-mail podem
    mudar o tempo da resposta conforme a conta existe (RDX-252). A falha do e-mail fica na auditoria, e a do
    banco tambem: a pessoa ja leu "enviamos", entao alguem precisa poder ver que nao saiu (RDX-253)."""
    try:
        _gerar_e_enviar_redefinicao(email, idioma)
    except SQLAlchemyError as erro:
        # so o tipo: o texto do erro do banco pode trazer o endereco da pessoa
        logger.error("Redefinicao de senha nao concluida: falha do banco (%s).", type(erro).__name__)
        try:
            with SessionLocal() as db:
                db.add(AuditLog(usuario_id=None, acao="falha_envio_email", entidade="user", resultado="erro",
                                detalhes=f"Redefinição de senha: e-mail não enviado, falha do banco ({type(erro).__name__})."))
                db.commit()
        except SQLAlchemyError:
            logger.error("A falha da redefinicao de senha tambem nao pode ser gravada na auditoria.")


def _gerar_e_enviar_redefinicao(email: str, idioma: str) -> None:
    with SessionLocal() as db:
        usuario = conta_com_email(db, email)
        if not usuario or not usuario.ativo or usuario.bloqueado:
            return
        # o codigo vai no link do e-mail; no banco fica so o RESUMO (SHA-256),
        # como ja acontece na confirmacao de e-mail (OWASP ASVS 6.4.1): quem
        # ler o banco nao consegue usar o link
        codigo_reset = secrets.token_urlsafe(32)
        usuario.reset_token = _resumo_token(codigo_reset)
        usuario.reset_token_expira_em = datetime.now(timezone.utc) + timedelta(minutes=RESET_TOKEN_VALIDADE_MINUTOS)
        db.add(AuditLog(
            usuario_id=usuario.id, acao="solicitacao_redefinicao_senha", entidade="user",
            entidade_id=usuario.id, resultado="sucesso",
        ))
        db.commit()
        # codigo depois do "#": essa parte do endereco nao sai do navegador (nao
        # chega a servidores, logs ou proxies) - OWASP ASVS 14.2.1; ver
        # frontend/src/lib/codigoDoLink.ts
        link = f"{settings.FRONTEND_URL}/redefinir-senha#token={codigo_reset}"
        para, nome = usuario.email, usuario.nome
        tentar_email(db, lambda: enviar_email_redefinicao_senha(para, nome, link, idioma=idioma), "Redefinição de senha",
                     usuario.id, "user", usuario.id)


@router.post("/forgot-password")
@limiter.limit("3/minute")
def solicitar_redefinicao_senha(request: Request, dados: SolicitarRedefinicao, tarefas: BackgroundTasks):
    """
    Inicia a redefinicao de senha (usuario deslogado, sem senha atual).
    Sempre devolve a mesma mensagem generica, exista ou nao o e-mail -
    padrao de seguranca pra nao revelar quais e-mails estao cadastrados.
    """
    exigir_servidor_de_email()
    limitar_por_destinatario(dados.email, "senha")
    tarefas.add_task(_redefinir_se_houver_conta, dados.email, "en" if dados.idioma == "en" else "pt")
    return {"mensagem": "Se esse e-mail estiver cadastrado, enviamos instruções de redefinição."}


class RedefinirSenha(BaseModel):
    token: Codigo
    nova_senha: Senha


@router.post("/reset-password")
@limiter.limit("10/minute")
def redefinir_senha(
    request: Request,
    dados: RedefinirSenha,
    db: Session = Depends(get_db),
):
    """Conclui a redefinicao de senha a partir do token recebido por e-mail."""
    usuario = db.query(User).filter(User.reset_token == _resumo_token(dados.token)).first()
    if not usuario or not usuario.reset_token_expira_em:
        raise HTTPException(status_code=400, detail="Link de redefinição inválido ou já utilizado.")
    if usuario.reset_token_expira_em < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Link de redefinição expirado. Solicite um novo.")
    problema = problema_na_senha(dados.nova_senha, usuario.email, usuario.nome)
    if problema:
        raise HTTPException(status_code=422, detail=problema)

    usuario.senha_hash = gerar_hash_senha(dados.nova_senha)
    usuario.reset_token = None
    usuario.reset_token_expira_em = None
    # quem esqueceu a senha pode ter perdido o controle da conta: TODAS as
    # sessoes abertas sao fechadas (OWASP ASVS 7.4.3)
    encerrar_sessoes_do_usuario(db, usuario.id, "redefinicao_senha")
    db.add(AuditLog(
        usuario_id=usuario.id, acao="redefinicao_senha", entidade="user", entidade_id=usuario.id,
        resultado="sucesso",
    ))
    db.commit()
    return {"mensagem": "Senha redefinida com sucesso. Você já pode entrar."}


AVISO_EMAIL_DO_CADASTRO = (
    "Não foi possível enviar o e-mail de confirmação agora. Tente de novo em alguns minutos; se continuar, avise o administrador."
)


class SolicitarAcesso(BaseModel):
    nome: Nome
    email: Email
    senha: Senha
    instituicao: Instituicao | None = None
    # Sem valor padrao: a escolha e obrigatoria no formulario publico. O
    # admin decide o UserRole real concedido na aprovacao (pode honrar
    # essa escolha ou restringir a "estudante") - ver AprovarSolicitacao
    # em users_router.py.
    perfil_solicitado: IntencaoPerfil
    motivo: TextoMedio | None = None
    # 30/11/2026 (Instituicoes, I8): instituicao escolhida na lista; o pedido
    # vai para os administradores dela. Vazio = "sem instituicao" (Radix).
    instituicao_id: int | None = Field(None, ge=1)


@router.post("/request-access", status_code=201)
@limiter.limit("5/minute")
def solicitar_acesso(
    request: Request,
    dados: SolicitarAcesso,
    db: Session = Depends(get_db),
):
    """
    Formulario publico de "Cadastrar" na tela de login - ETAPA 1 de 2.
    Grava o pedido e manda um link de confirmacao para o e-mail informado.
    O pedido so aparece para o administrador depois da ETAPA 2
    (/auth/confirm-email). Sempre devolve a mesma mensagem generica, mesmo
    se o e-mail ja tiver conta ou pedido - nao revela isso a quem preenche.
    """
    problema = problema_na_senha(dados.senha, dados.email, dados.nome)
    if problema:
        raise HTTPException(status_code=422, detail=problema)
    nome_instituicao = dados.instituicao
    if dados.instituicao_id is not None:
        from app.modules.instituicoes import Instituicao, SituacaoInstituicao
        inst = db.get(Instituicao, dados.instituicao_id)
        if not inst or inst.situacao != SituacaoInstituicao.ativa:
            raise HTTPException(status_code=422, detail="Instituição não encontrada. Escolha uma da lista ou \"Sem instituição\".")
        nome_instituicao = inst.nome

    mensagem_generica = {
        "mensagem": (
            "Solicitação registrada. Enviamos um link de confirmação para o e-mail "
            "informado - confirme-o para que o pedido siga para análise."
        )
    }

    exigir_servidor_de_email()
    email = email_para_gravar(dados.email)
    limitar_por_destinatario(email, "cadastro")
    # Hash calculado ANTES das verificacoes: assim a resposta leva o mesmo
    # tempo exista ou nao conta com esse e-mail (nao da pista pelo relogio).
    senha_hash = gerar_hash_senha(dados.senha)

    # espera a confirmacao em andamento do mesmo pedido (RDX-290); por isso a conta e procurada depois
    pedido_pendente = (
        db.query(AccessRequest)
        .filter(func.lower(AccessRequest.email) == email, AccessRequest.status == StatusSolicitacaoAcesso.pendente)
        .order_by(AccessRequest.email_confirmado_em.is_(None), AccessRequest.id)  # o ja confirmado primeiro
        .with_for_update().first()
    )
    ja_tem_conta = conta_com_email(db, dados.email)
    if ja_tem_conta or (pedido_pendente and pedido_pendente.email_confirmado_em):
        # RDX-252: a dona do e-mail fica sabendo, e a resposta e a mesma do caminho de baixo, tambem se o e-mail falhar
        ja_no_radix = ja_tem_conta or pedido_pendente
        destino, nome = ja_no_radix.email, ja_no_radix.nome
        db.rollback()  # nada foi mudado: solta o pedido antes de falar com o servidor de e-mail
        exigir_email_do_formulario(
            db, lambda: enviar_email_cadastro_repetido(destino, nome, ja_tem_conta is not None),
            "Confirmação de cadastro", "access_request", None, AVISO_EMAIL_DO_CADASTRO)
        return mensagem_generica

    token = secrets.token_urlsafe(32)
    if pedido_pendente:
        # Pedido anterior ainda NAO confirmado (link perdido ou vencido):
        # os dados sao substituidos e um link novo e gerado (o antigo deixa
        # de valer). Isso e seguro porque a confirmacao exige a senha deste
        # ultimo formulario - quem nao a conhece nao consegue confirmar.
        pedido = pedido_pendente
        pedido.nome = dados.nome
        pedido.email = email  # o endereco que recebe o link e o mesmo que vira conta
        pedido.senha_hash = senha_hash
        pedido.instituicao = nome_instituicao
        pedido.instituicao_id = dados.instituicao_id
        pedido.perfil_solicitado = dados.perfil_solicitado
        pedido.motivo = dados.motivo
    else:
        pedido = AccessRequest(
            nome=dados.nome,
            email=email,
            senha_hash=senha_hash,
            instituicao=nome_instituicao,
            instituicao_id=dados.instituicao_id,
            perfil_solicitado=dados.perfil_solicitado,
            motivo=dados.motivo,
        )
        db.add(pedido)
    pedido.token_confirmacao_hash = _resumo_token(token)
    pedido.token_confirmacao_expira_em = datetime.now(timezone.utc) + timedelta(hours=CONFIRMACAO_VALIDADE_HORAS)
    pedido.tentativas_confirmacao = 0
    db.flush()
    db.add(AuditLog(
        usuario_id=None, acao="solicitacao_acesso_registrada", entidade="access_request",
        entidade_id=pedido.id, resultado="sucesso",
        detalhes="Pedido de acesso registrado; aguardando confirmação do e-mail.",
    ))
    db.commit()

    link = f"{settings.FRONTEND_URL}/confirmar-email#token={token}"
    # a falha fica na auditoria (o administrador ve em Integracoes), a pessoa recebe um aviso claro, e o
    # pedido continua gravado: ao tentar de novo, um link novo e enviado
    exigir_email_do_formulario(
        db, lambda: enviar_email_confirmacao_cadastro(email, dados.nome, link, CONFIRMACAO_VALIDADE_HORAS),
        "Confirmação de cadastro", "access_request", pedido.id, AVISO_EMAIL_DO_CADASTRO)
    return mensagem_generica


# perfis liberados assim que a pessoa confirma o e-mail (sem o administrador).
# 01/11/2026 (auditoria do administrador, A3 - decisao do Luciano): SO
# ESTUDANTE. Professor e curador enviam e classificam imagens e o
# pesquisador ve dados de pesquisa: todos esses dependem da
# aprovacao do administrador. Antes (28/10) professor e pesquisador tambem
# entravam sozinhos - qualquer pessoa com um e-mail podia virar professor.
PERFIS_APROVACAO_AUTOMATICA = {"estudante"}


class ConfirmarEmail(BaseModel):
    token: Codigo
    senha: Senha


@router.post("/confirm-email")
@limiter.limit("10/minute")
def confirmar_email(
    request: Request,
    dados: ConfirmarEmail,
    db: Session = Depends(get_db),
):
    """
    ETAPA 2 do cadastro: a pessoa abre o link recebido por e-mail e digita
    a senha que definiu no formulario. So entao o pedido vai para a fila do
    administrador. A confirmacao e um POST (e nao "abrir o link e pronto")
    de proposito: alguns servicos de e-mail abrem os links sozinhos para
    checar virus, e isso nao pode confirmar nada sem a pessoa.
    """
    try:
        return _confirmar_email(dados, db)
    except IntegrityError:
        # outra confirmacao do mesmo endereco, no mesmo instante, criou a conta primeiro: confere de novo, e a
        # pessoa recebe a resposta certa em vez de erro 500 (RDX-255)
        db.rollback()
        return _confirmar_email(dados, db)


def _confirmar_email(dados: ConfirmarEmail, db: Session) -> dict:
    erro_link = "Link de confirmação inválido ou já utilizado."
    if not dados.token or len(dados.token) > 200:
        raise HTTPException(status_code=400, detail=erro_link)

    pedido = (
        db.query(AccessRequest)
        .filter(
            AccessRequest.token_confirmacao_hash == _resumo_token(dados.token),
            AccessRequest.status == StatusSolicitacaoAcesso.pendente,
        )
        .with_for_update()  # dois cliques no mesmo link: o segundo espera, e ve que ja foi usado
        .first()
    )
    if not pedido or pedido.email_confirmado_em or not pedido.token_confirmacao_expira_em:
        raise HTTPException(status_code=400, detail=erro_link)
    if pedido.token_confirmacao_expira_em < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=400, detail="Link de confirmação expirado. Faça a solicitação novamente."
        )

    if not verificar_senha(dados.senha, pedido.senha_hash):
        pedido.tentativas_confirmacao = (pedido.tentativas_confirmacao or 0) + 1
        bloqueou = pedido.tentativas_confirmacao >= CONFIRMACAO_MAX_TENTATIVAS
        if bloqueou:
            pedido.token_confirmacao_hash = None
            pedido.token_confirmacao_expira_em = None
        db.add(AuditLog(
            usuario_id=None, acao="falha_confirmacao_email", entidade="access_request",
            entidade_id=pedido.id, resultado="negado",
            detalhes=(
                "Senha incorreta na confirmação de e-mail"
                + ("; link invalidado por excesso de tentativas." if bloqueou else ".")
            ),
        ))
        db.commit()
        if bloqueou:
            raise HTTPException(
                status_code=400,
                detail="Link bloqueado por excesso de tentativas. Faça a solicitação novamente.",
            )
        raise HTTPException(status_code=401, detail="Senha incorreta.")

    pedido.email_confirmado_em = datetime.now(timezone.utc)
    pedido.token_confirmacao_hash = None
    pedido.token_confirmacao_expira_em = None
    pedido.tentativas_confirmacao = 0

    # APROVACAO AUTOMATICA: so ESTUDANTE entra assim que confirma o e-mail
    # (01/11/2026, A3); os outros perfis vao para a fila do administrador.
    # O administrador pode bloquear ou mudar o perfil depois, e tudo fica na
    # auditoria (quem aprovou: "sistema" aqui, a pessoa na aprovacao manual).
    perfil = pedido.perfil_solicitado.value if hasattr(pedido.perfil_solicitado, "value") else str(pedido.perfil_solicitado)
    ja_existe = conta_com_email(db, pedido.email)
    if perfil in PERFIS_APROVACAO_AUTOMATICA and not ja_existe:
        novo = User(
            nome=pedido.nome,
            email=email_para_gravar(pedido.email),
            senha_hash=pedido.senha_hash,
            perfil=UserRole(perfil),
            instituicao=pedido.instituicao,
            instituicao_id=pedido.instituicao_id,
        )
        db.add(novo)
        db.flush()
        pedido.status = StatusSolicitacaoAcesso.aprovada
        pedido.revisado_em = datetime.now(timezone.utc)
        db.add(AuditLog(
            usuario_id=None, acao="aprovacao_automatica_solicitacao", entidade="user",
            entidade_id=novo.id, resultado="sucesso",
            detalhes=f"Solicitação #{pedido.id}: e-mail confirmado; conta criada automaticamente com perfil {perfil}.",
        ))
        db.commit()
        try:
            enviar_email_acesso_aprovado(novo.email, novo.nome)
        except Exception as erro:  # a conta ja existe; o aviso por e-mail e so cortesia
            logger.warning("Aviso de acesso liberado nao enviado (%s).", type(erro).__name__)
        return {
            "mensagem": "E-mail confirmado. Seu acesso já está liberado: entre com seu e-mail e senha.",
            "aprovado": True,
        }

    if ja_existe:
        # M2 (01/11/2026): o e-mail ja tem conta - o pedido nao vai para a
        # fila do administrador (seria uma conta duplicada ou uma troca de
        # perfil disfarcada). A pessoa ja provou que e dona do e-mail (link +
        # senha), entao pode saber que a conta existe.
        pedido.status = StatusSolicitacaoAcesso.rejeitada
        pedido.revisado_em = datetime.now(timezone.utc)
        pedido.motivo_rejeicao = "Este e-mail já tem conta no Rádix Imago."
        db.add(AuditLog(
            usuario_id=None, acao="solicitacao_duplicada_descartada", entidade="access_request",
            entidade_id=pedido.id, resultado="sucesso",
            detalhes="E-mail confirmado, mas já existe conta com este e-mail; pedido não foi para a fila.",
        ))
        db.commit()
        return {
            "mensagem": "Este e-mail já tem conta no Rádix Imago. Entre com ele ou use “Esqueci a senha”. "
                        "Para mudar de perfil, fale com o administrador.",
            "aprovado": False,
        }

    db.add(AuditLog(
        usuario_id=None, acao="confirmacao_email_solicitacao", entidade="access_request",
        entidade_id=pedido.id, resultado="sucesso",
        detalhes="E-mail confirmado; pedido encaminhado para análise do administrador.",
    ))
    db.commit()

    try:
        enviar_email_solicitacao_recebida(pedido.email, pedido.nome)
    except Exception as erro:
        logger.warning("Aviso de pedido recebido nao enviado (%s).", type(erro).__name__)
    return {
        "mensagem": "E-mail confirmado. Seu pedido foi enviado para análise do administrador.",
        "aprovado": False,
    }


# ---------------------------------------------------------------------------
# Meus acessos (OWASP ASVS 7.5.2): o usuario ve onde a conta dele esta aberta
# e encerra o que nao reconhece (ex.: esqueceu o login num computador da
# clinica). A tela recebe so um RESUMO do identificador da sessao, nunca o
# identificador em si.
# ---------------------------------------------------------------------------
@router.get("/sessoes")
def listar_minhas_sessoes(
    request: Request,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    atual = getattr(request.state, "sessao_jti", None)
    return [
        {
            "id": identificador_publico(s.id),
            "aparelho": s.aparelho,
            "ip": s.ip,
            "criada_em": s.criada_em.isoformat() if s.criada_em else None,
            "ultimo_uso": s.ultimo_uso.isoformat() if s.ultimo_uso else None,
            "atual": s.id == atual,
        }
        for s in sessoes_abertas(db, usuario.id)
    ]


@router.post("/sessoes/{identificador}/encerrar")
def encerrar_minha_sessao(
    identificador: Annotated[str, Path(max_length=64)],
    request: Request,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Encerra UMA sessao do proprio usuario (nunca de outra pessoa)."""
    alvo = next((s for s in sessoes_abertas(db, usuario.id) if identificador_publico(s.id) == identificador), None)
    if not alvo:
        raise HTTPException(status_code=404, detail="Sessão não encontrada.")
    if alvo.id == getattr(request.state, "sessao_jti", None):
        raise HTTPException(status_code=409, detail="Para encerrar este acesso, use Sair.")
    encerrar_sessao(db, alvo.id, "pelo_usuario")
    db.add(AuditLog(
        usuario_id=usuario.id, acao="encerramento_sessao_pelo_usuario", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Sessao {identificador} ({alvo.aparelho or 'aparelho desconhecido'}).",
    ))
    db.commit()
    return {"mensagem": "Acesso encerrado."}


@router.post("/sessoes/encerrar-outras")
def encerrar_minhas_outras_sessoes(
    request: Request,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Encerra todos os acessos do proprio usuario, menos o deste navegador."""
    fechadas = encerrar_sessoes_do_usuario(
        db, usuario.id, "pelo_usuario", exceto_jti=getattr(request.state, "sessao_jti", None)
    )
    db.add(AuditLog(
        usuario_id=usuario.id, acao="encerramento_outras_sessoes", entidade="user", entidade_id=usuario.id,
        resultado="sucesso", detalhes=f"Sessoes encerradas: {fechadas}.",
    ))
    db.commit()
    return {"encerradas": fechadas}
