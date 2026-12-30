"""
O BANCO RESPONDE? Com prazo de verdade (RDX-169, 30/12/2026).

Banco travado aceita a conexao e nunca responde; uma consulta comum espera para sempre. Aqui a
conexao e propria (fora das que atendem as pessoas) e assincrona: quem espera e este codigo, com
relogio. No fim do prazo ela e fechada, e nada fica preso para a proxima conferencia.
"""

import select
import time

import psycopg2
from psycopg2 import extensions
from sqlalchemy.engine import make_url

from app.core.config import settings


def _esperar(conexao, fim: float) -> None:
    while (estado := conexao.poll()) != extensions.POLL_OK:
        falta = fim - time.monotonic()
        ler = [conexao] if estado == extensions.POLL_READ else []
        gravar = [conexao] if estado == extensions.POLL_WRITE else []
        if falta <= 0 or not any(select.select(ler, gravar, [], falta)):
            raise TimeoutError("o banco nao respondeu no prazo")


def conferir_banco(prazo_s: float = 5.0) -> None:
    """Erro se o banco nao abrir conexao e responder a uma consulta dentro do prazo."""
    fim = time.monotonic() + prazo_s
    endereco = make_url(settings.DATABASE_URL).set(drivername="postgresql").render_as_string(hide_password=False)
    conexao = psycopg2.connect(endereco, async_=1)
    try:
        _esperar(conexao, fim)
        with conexao.cursor() as cursor:
            cursor.execute("SELECT 1")
            _esperar(conexao, fim)
    finally:
        conexao.close()
