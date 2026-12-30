"""
Desistir de um rascunho ja salvo (RDX-261, 30/12/2026).

O que a voz preenche fica guardado na hora, e nao havia como voltar atras sem descartar a
imagem. Aqui a propria pessoa apaga o rascunho, e a imagem volta para a fila. E sem volta:
na duvida, recusa (409) e diz por que.
"""

import time
from typing import Optional

from fastapi import Depends, HTTPException, Response, status
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.achados import Achado, ErroTecnico
from app.modules.auth import PERFIS_FICHA_ESCRITA, exigir_perfis
from app.modules.curations import Curation, CurationHistory
from app.modules.users import User
from app.modules.vocabulario import CurationTermo

from .common import STATUS_EDITAVEIS, _buscar_ficha, _perfil_de, _registrar_auditoria
from .ficha import _tem_trabalho_ligado
from .router import router

# o que o Salvar da ficha grava em tabelas proprias: sai junto com o rascunho
_CONTEUDO_DA_FICHA = (Achado, ErroTecnico, CurationTermo, CurationHistory)
_NOMES_DO_CONTEUDO = tuple(m.__tablename__ for m in _CONTEUDO_DA_FICHA)
_COPIA_RECUPERAVEL = "segmentacoes_apagadas"

_OCUPADA = "55P03"  # lock_not_available
_TENTATIVAS, _ESPERA_S = 20, 0.15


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
    if _tem_trabalho_ligado(db, ficha.id, (*_NOMES_DO_CONTEUDO, _COPIA_RECUPERAVEL)):
        return "Esta ficha tem pintura, anexo, anotação ou outro trabalho ligado a ela. Apague esse trabalho antes, ou use Descartar, com o motivo."
    if _tem_trabalho_ligado(db, ficha.id, _NOMES_DO_CONTEUDO):
        return "Uma estrutura apagada desta ficha ainda pode ser recuperada, por até 30 dias. Para não perdê-la de vez, use Descartar, com o motivo."
    return None


def _travar(db: Session, curation_id: int) -> Optional[Curation]:
    """
    Trava a ficha e o conteudo dela SEM esperar com uma trava na mao: o Salvar mexe
    primeiro no conteudo e depois na ficha, e esperar aqui travava os dois (erro 500).
    """
    for tentativa in range(_TENTATIVAS):
        try:
            ficha = (
                db.query(Curation).filter(Curation.id == curation_id)
                .populate_existing().with_for_update(nowait=True).first()
            )
            for modelo in _CONTEUDO_DA_FICHA:
                db.query(modelo.curation_id).filter(modelo.curation_id == curation_id).with_for_update(nowait=True).all()
            return ficha
        except OperationalError as erro:
            db.rollback()
            if getattr(erro.orig, "pgcode", None) != _OCUPADA:
                raise
            if tentativa < _TENTATIVAS - 1:
                time.sleep(_ESPERA_S)
    raise HTTPException(status_code=409, detail="Esta ficha está sendo gravada agora. Espere um instante e tente de novo.")


@router.post("/{curation_id}/desistir", status_code=status.HTTP_204_NO_CONTENT)
def desistir_do_rascunho(
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """
    Apaga o rascunho, a pedido de quem o fez. O que mudou na propria imagem (giro,
    tarja) continua.
    """
    _buscar_ficha(db, curation_id, usuario, escrita=True)  # 404 para quem nao pode ver a ficha
    ficha = _travar(db, curation_id)
    if ficha is None:
        raise HTTPException(status_code=404, detail="Esta ficha não existe mais.")
    motivo = motivo_para_nao_desistir(db, ficha, usuario)
    if motivo:
        raise HTTPException(status_code=409, detail=motivo)
    for modelo in _CONTEUDO_DA_FICHA:
        db.query(modelo).filter(modelo.curation_id == curation_id).delete(synchronize_session=False)
    _registrar_auditoria(
        db, usuario.id, "rascunho_desistido", curation_id, "sucesso",
        f"Rascunho {curation_id} apagado a pedido de quem o fez (usuario {usuario.id}); imagem {ficha.orthanc_reference_id} volta a fila.",
    )
    db.expunge(ficha)
    db.query(Curation).filter(Curation.id == curation_id).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
