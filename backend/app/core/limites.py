"""
Limites de tamanho dos dados recebidos pela API (OWASP ASVS 2.2.1 - ver
docs/SEGURANCA.md, secao 2).

Um so lugar define quanto cabe em cada tipo de campo, para todas as rotas
usarem a mesma regra (DRY). Sem limite, alguem poderia enviar um texto de
centenas de megabytes e travar o servidor ou o banco; e nomes maiores que a
coluna do banco davam erro 500 em vez de uma mensagem clara (422).

Os valores cabem com folga no uso real: a descricao didatica mais longa
gerada por macro tem ate 4000 caracteres (macros_router.py), e a ficha
aceita o dobro para o curador completar.
"""

import re
from typing import Annotated, Optional

from fastapi import Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import AfterValidator, EmailStr, Field

# --- textos ------------------------------------------------------------
NOME_MAX = 150          # = coluna users.nome / access_requests.nome
INSTITUICAO_MAX = 200   # = coluna users.instituicao
EMAIL_MAX = 150         # = coluna users.email
TEXTO_CURTO_MAX = 500
TEXTO_MEDIO_MAX = 2000
TEXTO_LONGO_MAX = 8000
SENHA_MAX = 256         # a politica de senha (politica_senha.py) e mais estrita; isto so barra abuso
CODIGO_MAX = 200        # codigos de link (redefinicao, confirmacao de e-mail)


def sem_caractere_invalido(valor: Optional[str]) -> Optional[str]:
    """O banco recusa o caractere nulo, e o que nao vira UTF-8: sem isto, a pessoa via erro 500 (RDX-252)."""
    if valor is not None and ("\x00" in valor or any("\ud800" <= c <= "\udfff" for c in valor)):
        raise ValueError("O texto tem um caractere que não pode ser gravado.")
    return valor


async def responder_dados_invalidos(pedido: Request, erro: RequestValidationError) -> JSONResponse:
    """O 422 de sempre. Ele repete o texto recebido; se nem a resposta consegue escreve-lo, vai so a mensagem."""
    try:
        return await request_validation_exception_handler(pedido, erro)
    except UnicodeEncodeError:
        return JSONResponse(status_code=422, content={"detail": "O texto tem um caractere que não pode ser gravado."})


_Gravavel = AfterValidator(sem_caractere_invalido)
Nome = Annotated[str, Field(min_length=1, max_length=NOME_MAX), _Gravavel]


# B1 da auditoria do administrador (01/11/2026): a lista de usuarios tinha
# "UFSC", "ufsc" e "Ufsc" como se fossem instituicoes diferentes. Regra
# simples e previsivel: tira espacos sobrando e, quando o texto e uma SIGLA
# (uma palavra so, ate 10 letras/numeros), escreve em maiusculas. Nomes por
# extenso ("Universidade Federal de Santa Catarina") ficam como digitados.
_SIGLA = re.compile(r"[0-9A-Za-zÀ-ÿ]{2,10}")


def normalizar_instituicao(valor: Optional[str]) -> Optional[str]:
    if valor is None:
        return None
    limpo = " ".join(valor.split())
    if not limpo:
        return None
    if _SIGLA.fullmatch(limpo) and any(c.isalpha() for c in limpo):
        return limpo.upper()
    return limpo


Instituicao = Annotated[
    str, Field(max_length=INSTITUICAO_MAX), _Gravavel, AfterValidator(normalizar_instituicao)
]
# para RESPOSTAS: mostra igual mesmo os cadastros antigos (sem mudar o banco)
InstituicaoLida = Annotated[Optional[str], AfterValidator(normalizar_instituicao)]
Email = Annotated[EmailStr, Field(max_length=EMAIL_MAX)]
TextoCurto = Annotated[str, Field(max_length=TEXTO_CURTO_MAX), _Gravavel]
TextoMedio = Annotated[str, Field(max_length=TEXTO_MEDIO_MAX), _Gravavel]
TextoLongo = Annotated[str, Field(max_length=TEXTO_LONGO_MAX), _Gravavel]
Senha = Annotated[str, Field(max_length=SENHA_MAX), _Gravavel]
Codigo = Annotated[str, Field(min_length=1, max_length=CODIGO_MAX), _Gravavel]

# para campos com limite proprio: Gravavel + Field(max_length=...)
Gravavel = Annotated[str, _Gravavel]

# --- listas (quantos itens cabem numa ficha) --------------------------
MAX_DENTES = 52          # 32 permanentes + 20 deciduos
MAX_MARCACOES = 200
MAX_ACHADOS = 100
MAX_TERMOS = 200
MAX_ERROS_TECNICOS = 50
MAX_ALTERACOES = 50
