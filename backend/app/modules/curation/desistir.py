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
from app.modules.auth import PERFIS_FICHA_ESCRITA, exigir_perfis
from app.modules.curations import Curation
from app.modules.users import User

from .common import _buscar_ficha, _registrar_auditoria
from .rascunho import CONTEUDO_DA_FICHA, motivo_para_nao_desistir
from .router import router

_OCUPADA = "55P03"  # lock_not_available
_TENTATIVAS, _ESPERA_S = 20, 0.15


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
            for modelo in CONTEUDO_DA_FICHA:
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
    for modelo in CONTEUDO_DA_FICHA:
        db.query(modelo).filter(modelo.curation_id == curation_id).delete(synchronize_session=False)
    _registrar_auditoria(
        db, usuario.id, "rascunho_desistido", curation_id, "sucesso",
        f"Rascunho {curation_id} apagado a pedido de quem o fez (usuario {usuario.id}); imagem {ficha.orthanc_reference_id} volta a fila.",
    )
    db.expunge(ficha)
    db.query(Curation).filter(Curation.id == curation_id).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
