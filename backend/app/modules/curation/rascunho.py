"""
O que faz de uma ficha so um rascunho da propria pessoa (RDX-261).

Sem rotas, de proposito: consultas.py usa este arquivo, e importar dali um arquivo com
rotas muda a ordem delas ("/curation/triagem" passou a cair em "/curation/{id}").
"""

from typing import Optional

from sqlalchemy import exists, or_
from sqlalchemy.orm import Session

from app.modules.achados import Achado, ErroTecnico
from app.modules.curations import Curation, CurationHistory
from app.modules.users import User
from app.modules.vocabulario import CurationTermo

from .common import STATUS_EDITAVEIS, _perfil_de

# o que o Salvar da ficha grava em tabelas proprias: sai junto com o rascunho
CONTEUDO_DA_FICHA = (Achado, ErroTecnico, CurationTermo, CurationHistory)
_NOMES_DO_CONTEUDO = tuple(m.__tablename__ for m in CONTEUDO_DA_FICHA)
_COPIA_RECUPERAVEL = "segmentacoes_apagadas"


def tem_trabalho_ligado(db: Session, curation_id: int, da_ficha: tuple[str, ...] = (CurationHistory.__tablename__,)) -> bool:
    """
    A ficha tem algo alem do historico: pintura (pessoal ou oficial), anexo,
    anotacao... Olha TODAS as tabelas que apontam para a ficha, para que uma
    tabela criada no futuro ja nasca protegida. `da_ficha`: as que fazem parte dela.
    """
    ligacoes = [
        coluna
        for tabela in Curation.metadata.tables.values()
        if tabela.name not in da_ficha
        for coluna in tabela.columns
        if any(fk.target_fullname == "curations.id" for fk in coluna.foreign_keys)
    ]
    return bool(db.query(or_(*(exists().where(c == curation_id) for c in ligacoes))).scalar())


def motivo_para_nao_desistir(db: Session, ficha: Curation, usuario: User) -> Optional[str]:
    """None = o rascunho e inteiro da propria pessoa, e pode ser apagado."""
    do_professor = _perfil_de(usuario) == "professor"
    dono = ficha.sugerida_por_id if do_professor else ficha.curador_id
    if dono != usuario.id or ficha.status not in STATUS_EDITAVEIS:
        return "Só quem está fazendo o rascunho pode desistir dele, e só antes de aprovar, descartar ou pedir segunda opinião."
    if not do_professor and ficha.sugerida_por_id is not None:
        return "Esta ficha começou com um professor. Para não apagar o trabalho dele, use Descartar, com o motivo."
    historico = db.query(CurationHistory).filter(CurationHistory.curation_id == ficha.id).all()
    estados = {h.status_anterior for h in historico} | {h.status_novo for h in historico}
    if estados - {None, *STATUS_EDITAVEIS}:
        return "Esta ficha já passou por uma decisão, como a aprovação. Ela não é só um rascunho e não pode ser apagada."
    # quem so abriu a imagem, sem salvar, nao deixou trabalho nela
    de_outra_pessoa = any(h.usuario_id != usuario.id and h.acao != "criacao" for h in historico)
    # a tela Vocabulario liga termos a fichas de outras pessoas, e isso nao passa pelo historico
    termos = db.query(CurationTermo.vinculado_por_id).filter(CurationTermo.curation_id == ficha.id)
    if de_outra_pessoa or any(quem != usuario.id for (quem,) in termos):
        return "Outra pessoa também trabalhou nesta ficha. Para não apagar o trabalho dela, use Descartar, com o motivo."
    if tem_trabalho_ligado(db, ficha.id, (*_NOMES_DO_CONTEUDO, _COPIA_RECUPERAVEL)):
        return "Esta ficha tem pintura, anexo, anotação ou outro trabalho ligado a ela. Apague esse trabalho antes, ou use Descartar, com o motivo."
    if tem_trabalho_ligado(db, ficha.id, _NOMES_DO_CONTEUDO):
        return "Uma estrutura apagada desta ficha ainda pode ser recuperada, por até 30 dias. Para não perdê-la de vez, use Descartar, com o motivo."
    return None
