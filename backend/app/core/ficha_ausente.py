"""
A FICHA VOLTOU PARA A FILA ENQUANTO ALGO ERA GRAVADO NELA (RDX-019, 30/12/2026).

Quem abre uma imagem na Curadoria e sai sem salvar solta a ficha, e o servidor a apaga
(POST /curation/{id}/soltar). Um traco, um achado ou um anexo que estava a caminho passa
pela conferencia "a ficha existe" e so descobre que ela sumiu ao gravar: o banco recusa a
ligacao, e a pessoa via um erro 500, que a tela ficava repetindo. Aqui a recusa do banco
vira um 404 com o motivo, tanto ao ligar algo novo a ficha quanto ao alterar a propria ficha
(Salvar, pedir segunda opiniao - RDX-247). As rotas que ja tratam o erro do banco nao passam por aqui.

O texto so aparece para quem ja passou pela conferencia de permissao. Quem nao pode ver a
ficha continua recebendo "Ficha não encontrada.", igual a de uma ficha que nunca existiu.
"""

from fastapi import Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

from app.core.database import Base

FICHA_AUSENTE = "Esta ficha não existe mais. Isso acontece quando ela é fechada sem salvar e volta para a fila. Nada foi gravado agora: abra a imagem de novo."
_LIGACAO_VIOLADA = "23503"  # foreign_key_violation


def falta_a_ficha(erro: IntegrityError) -> bool:
    """O banco recusou uma linha NOVA porque a ficha dela nao existe? (apagar uma ficha em uso da o mesmo codigo)"""
    if getattr(erro.orig, "pgcode", None) != _LIGACAO_VIOLADA or not (erro.statement or "").lstrip().upper().startswith("INSERT"):
        return False
    dados = getattr(erro.orig, "diag", None)
    tabela = Base.metadata.tables.get(getattr(dados, "table_name", None) or "")
    regra = getattr(dados, "constraint_name", None) or ""
    return tabela is not None and any(
        fk.target_fullname == "curations.id" and regra in (fk.name, f"{tabela.name}_{coluna.name}_fkey")
        for coluna in tabela.columns for fk in coluna.foreign_keys
    )


def sumiu_a_ficha(erro: StaleDataError) -> bool:
    """O UPDATE da propria ficha nao achou a linha? (o SQLAlchemy so diz a tabela no texto do erro)"""
    return str(erro).startswith("UPDATE statement on table 'curations' ") and str(erro).endswith("0 were matched.")


def responder_ficha_ausente(_pedido: Request, erro: Exception) -> JSONResponse:
    if (isinstance(erro, IntegrityError) and falta_a_ficha(erro)) or (isinstance(erro, StaleDataError) and sumiu_a_ficha(erro)):
        return JSONResponse(status_code=404, content={"detail": FICHA_AUSENTE})
    raise erro
