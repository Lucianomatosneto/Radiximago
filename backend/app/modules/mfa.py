"""
Login em duas etapas (MFA - "autenticacao de multiplos fatores"), OWASP
ASVS 6.3.3 - decisao do responsavel em 19/10/2026 (grupo 6 do Nivel 2):

- OBRIGATORIO para quem tem poder no sistema: administrador, suporte e
  curadoria (PERFIS_MFA_OBRIGATORIO);
- OPCIONAL para os demais (professor, estudante, pesquisador), que podem ligar em
  "Meus acessos".

Como funciona (TOTP, RFC 6238 - o padrao do Google/Microsoft Authenticator):
1. no cadastro, o servidor sorteia um SEGREDO e mostra um QR code; o
   aplicativo do celular guarda o segredo;
2. a cada 30 s, celular e servidor calculam o mesmo codigo de 6 numeros a
   partir do segredo e do relogio - nada trafega entre eles;
3. no login, depois da senha certa, a pessoa digita o codigo do momento.

Protecoes:
- segredo guardado CIFRADO no banco (Fernet = AES-128 + HMAC-SHA256), com
  chave derivada da JWT_SECRET_KEY (HKDF, contexto proprio). Quem copiar so
  o banco nao consegue gerar codigos. Trocar a JWT_SECRET_KEY obriga todos
  a cadastrar o aplicativo de novo (documentado em docs/CRIPTOGRAFIA.md);
- cada codigo vale UMA vez (totp_ultimo_passo) e so no intervalo de 30 s
  do momento (MFA_TOTP_JANELA=0; com 1, vale tambem o anterior) - ASVS 6.5.5;
- 8 codigos de RECUPERACAO de uso unico, com 24 caracteres (~119 bits),
  guardados so como resumo Argon2id com sal (o mesmo das senhas) - ASVS
  6.5.2, para quando o celular nao estiver a mao;
- o "vale" entre a senha e o codigo (desafio) dura 5 min, aceita no maximo
  5 tentativas e so pode ser usado uma vez.
"""

from __future__ import annotations

import base64
import secrets
import threading
import time

import pyotp
import segno
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import settings
from app.core.security import pwd_context
from app.modules.users import User, UserRole

# 30/11/2026: + administrador da instituicao (Instituicoes, decisao I6)
PERFIS_MFA_OBRIGATORIO = (UserRole.administrador, UserRole.suporte, UserRole.curador, UserRole.administrador_instituicao)
NOME_NO_APLICATIVO = "Radix Imago"
QUANTIDADE_CODIGOS_RECUPERACAO = 8
TENTATIVAS_POR_DESAFIO = 5
# letras e numeros sem os que se confundem (0/O, 1/I/L): 31 simbolos
_ALFABETO_RECUPERACAO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
# 24 simbolos de 31 = 24 x log2(31) = ~118,9 bits (ASVS 6.5.2 pede >= 112),
# mostrados em 6 grupos de 4: ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2
TAMANHO_CODIGO_RECUPERACAO = 24
_GRUPO = 4


# --- quem precisa ------------------------------------------------------------

def _perfil(usuario: User) -> UserRole:
    return usuario.perfil if isinstance(usuario.perfil, UserRole) else UserRole(usuario.perfil)


def mfa_obrigatorio(usuario: User) -> bool:
    return _perfil(usuario) in PERFIS_MFA_OBRIGATORIO


def precisa_segundo_fator(usuario: User) -> bool:
    return mfa_obrigatorio(usuario) or bool(usuario.totp_ativo)


# --- segredo cifrado -----------------------------------------------------------

def _cofre() -> Fernet:
    chave = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"radix-imago/totp/v1").derive(
        settings.JWT_SECRET_KEY.encode("utf-8")
    )
    return Fernet(base64.urlsafe_b64encode(chave))


def cifrar(segredo: str) -> str:
    return _cofre().encrypt(segredo.encode("ascii")).decode("ascii")


def decifrar(cifrado: str | None) -> str | None:
    if not cifrado:
        return None
    try:
        return _cofre().decrypt(cifrado.encode("ascii")).decode("ascii")
    except InvalidToken:
        return None  # chave do servidor trocada: o cadastro precisa ser refeito


def iniciar_cadastro(usuario: User) -> dict:
    """Sorteia um segredo novo (ainda NAO ativo) e devolve o que a tela mostra."""
    segredo = pyotp.random_base32()  # 160 bits (RFC 4226 recomenda 160)
    usuario.totp_segredo_cifrado = cifrar(segredo)
    usuario.totp_ultimo_passo = None
    endereco = pyotp.TOTP(segredo).provisioning_uri(name=usuario.email, issuer_name=NOME_NO_APLICATIVO)
    qr = segno.make(endereco, error="m")
    return {
        "segredo": segredo,  # para digitar a mao, se a camera nao ler o QR
        "endereco": endereco,
        "qr_code": qr.svg_data_uri(scale=5, border=2, dark="#000", light="#fff"),
    }


# --- conferencia dos codigos -------------------------------------------------

def conferir_codigo(usuario: User, codigo: str) -> bool:
    """Codigo de 6 numeros do aplicativo: aceito uma vez so, com 30 s de tolerancia."""
    segredo = decifrar(usuario.totp_segredo_cifrado)
    codigo = (codigo or "").strip().replace(" ", "")
    if not segredo or not (len(codigo) == 6 and codigo.isdigit()):
        return False
    totp = pyotp.TOTP(segredo)
    passo_atual = int(time.time()) // totp.interval
    # so o intervalo do momento (e, com MFA_TOTP_JANELA=1, o anterior);
    # nunca o seguinte - ASVS 6.5.5
    for passo in range(passo_atual - settings.MFA_TOTP_JANELA, passo_atual + 1):
        if secrets.compare_digest(totp.at(passo * totp.interval), codigo):
            if usuario.totp_ultimo_passo is not None and passo <= usuario.totp_ultimo_passo:
                return False  # codigo ja usado (ou anterior a um ja usado)
            usuario.totp_ultimo_passo = passo
            return True
    return False


def _normalizar(codigo: str) -> str:
    return (codigo or "").strip().upper().replace("-", "").replace(" ", "")


def parece_codigo_de_recuperacao(codigo: str) -> bool:
    """Tem o formato de um codigo de recuperacao (24 simbolos do alfabeto)?
    So entao vale a pena conferir os resumos Argon2id (cada um e lento de
    proposito): um erro no codigo de 6 numeros nao custa 8 calculos pesados."""
    normalizado = _normalizar(codigo)
    return len(normalizado) == TAMANHO_CODIGO_RECUPERACAO and all(c in _ALFABETO_RECUPERACAO for c in normalizado)


def gerar_codigos_recuperacao(usuario: User) -> list[str]:
    """8 codigos novos (6 grupos de 4, ~119 bits cada); os antigos deixam de valer.
    No banco fica so o resumo Argon2id, com sal proprio para cada codigo."""
    codigos = [
        "".join(secrets.choice(_ALFABETO_RECUPERACAO) for _ in range(TAMANHO_CODIGO_RECUPERACAO))
        for _ in range(QUANTIDADE_CODIGOS_RECUPERACAO)
    ]
    usuario.codigos_recuperacao = [pwd_context.hash(c) for c in codigos]
    usuario.codigos_recuperacao_trocar = False
    return ["-".join(c[i:i + _GRUPO] for i in range(0, len(c), _GRUPO)) for c in codigos]


def usar_codigo_recuperacao(usuario: User, codigo: str) -> bool:
    if not parece_codigo_de_recuperacao(codigo):
        return False
    normalizado = _normalizar(codigo)
    guardados = list(usuario.codigos_recuperacao or [])
    for i, item in enumerate(guardados):
        # so resumos Argon2id valem; resumos antigos (SHA-256) foram invalidados
        if isinstance(item, str) and item.startswith("$argon2") and pwd_context.verify(normalizado, item):
            del guardados[i]
            usuario.codigos_recuperacao = guardados  # lista nova: o banco grava a mudanca
            return True
    return False


def conferir_segundo_fator(usuario: User, codigo: str) -> tuple[bool, bool]:
    """(aceito, foi_codigo_de_recuperacao)."""
    if conferir_codigo(usuario, codigo):
        return True, False
    if usar_codigo_recuperacao(usuario, codigo):
        return True, True
    return False, False


def ativar(usuario: User) -> list[str]:
    usuario.totp_ativo = True
    return gerar_codigos_recuperacao(usuario)


def desligar(usuario: User) -> None:
    usuario.totp_ativo = False
    usuario.totp_segredo_cifrado = None
    usuario.totp_ultimo_passo = None
    usuario.codigos_recuperacao = None
    usuario.codigos_recuperacao_trocar = False


# --- desafios (o "vale" entre a senha e o codigo) -----------------------------
# Guardados na memoria do processo: duram 5 min. Se o servidor reiniciar no
# meio, a pessoa so precisa digitar a senha de novo.

_trava = threading.Lock()
_desafios: dict[str, dict] = {}  # jti -> {"expira": t, "tentativas": n, "usado": bool}


def novo_identificador_desafio() -> str:
    identificador = secrets.token_urlsafe(16)
    agora = time.time()
    with _trava:
        for jti in [j for j, d in _desafios.items() if d["expira"] < agora]:
            del _desafios[jti]
        _desafios[identificador] = {"expira": agora + 300, "tentativas": 0, "usado": False}
    return identificador


def desafio_disponivel(identificador: str) -> bool:
    with _trava:
        dados = _desafios.get(identificador)
        if not dados:
            return False
        return not dados["usado"] and dados["tentativas"] < TENTATIVAS_POR_DESAFIO


def reservar_tentativa(identificador: str) -> bool:
    """Conta a tentativa ANTES de conferir o codigo, numa operacao so
    (13/12/2026). Antes a conta era feita depois, e 30 pedidos enviados juntos
    passavam todos pela conferencia \"ainda ha tentativas?\" - o limite de 5
    virava 30. Devolve False se o desafio expirou, ja foi usado ou esgotou."""
    with _trava:
        dados = _desafios.get(identificador)
        if not dados or dados["usado"] or dados["expira"] < time.time():
            return False
        if dados["tentativas"] >= TENTATIVAS_POR_DESAFIO:
            return False
        dados["tentativas"] += 1
        return True


def tentativas_restantes(identificador: str) -> int:
    """Quantas tentativas ainda restam neste desafio (a errada ja foi contada
    em reservar_tentativa)."""
    with _trava:
        dados = _desafios.get(identificador)
        if not dados:
            return 0
        return max(0, TENTATIVAS_POR_DESAFIO - dados["tentativas"])


def consumir_desafio(identificador: str) -> None:
    with _trava:
        if identificador in _desafios:
            _desafios[identificador]["usado"] = True
