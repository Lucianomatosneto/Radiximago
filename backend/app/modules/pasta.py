"""
PASTA DO USUARIO (01/12/2026; pedido do Luciano: "estas devem ficar salvas na
pasta daquele estudo do usuario que fez").

Na Estacao de trabalho QUALQUER perfil pode gerar, a partir de uma
tomografia que pode ver:
- REFORMATACOES: series por angulacao (cortes paralelos ao plano girado, de
  um ponto a outro, a cada X mm) - tomografia reformatada, abre como volume;
- AQUISICOES EM ROTACAO do 3D: varias fotos do 3D girando para a esquerda,
  direita, cima e baixo, quantas a pessoa escolher, no passo escolhido.

Tudo vai para a PASTA da pessoa: um estudo DICOM PRIVADO por (pessoa,
tomografia de origem) - mesmo paciente (ja anonimizado), outro
StudyInstanceUID. Decisao do Luciano (01/12/2026): so quem gerou ve a pasta
(a portaria das imagens so libera o dono); para mostrar a outra pessoa, usa
o "Enviar". Curador e administrador continuam podendo PUBLICAR uma serie
por angulacao no proprio estudo (reconstrucao/router.py).

Cada linha desta tabela = um item da pasta: quem fez, de qual tomografia,
quando, os parametros, as instancias no Orthanc (para a sincronizacao nao
as importar como imagens novas e para apagar) e o tamanho (limite por
pessoa).
"""

from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

TIPOS_ITEM = ("reformatacao", "rotacao3d")


class PastaItem(Base):
    __tablename__ = "pasta_itens"
    __table_args__ = (CheckConstraint("tipo in ('reformatacao','rotacao3d','panoramica')", name="ck_pasta_itens_tipo"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False, index=True
    )
    estudo_origem_uid: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    estudo_uid: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    numero_serie: Mapped[int] = mapped_column(Integer, nullable=False)
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    nome: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    parametros: Mapped[Any] = mapped_column(JSONB, nullable=False)
    total_imagens: Mapped[int] = mapped_column(Integer, nullable=False)
    bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    instancias_orthanc: Mapped[Any] = mapped_column(JSONB, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
