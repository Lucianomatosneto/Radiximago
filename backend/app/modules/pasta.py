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

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

# PRAZO DE GUARDA (LGPD - 04/12/2026, sugestao aceita pelo Luciano): cada item
# fica 1 ano na pasta, contado de quando foi gerado; depois a limpeza diaria
# (app/modules/retencao.py) apaga as imagens do Orthanc e o registro. A tela
# mostra a data em que cada item sera apagado. Quem quiser guardar baixa o ZIP.
# Conta excluida: a pasta e apagada junto (users_router.excluir_usuario).
DIAS_GUARDAR_PASTA = 365

TIPOS_ITEM = ("reformatacao", "rotacao3d", "panoramica")


class PastaItem(Base):
    __tablename__ = "pasta_itens"
    __table_args__ = (CheckConstraint("tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme','subtracao','extracao')", name="ck_pasta_itens_tipo"),)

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


class PastaNome(Base):
    """Nome que a pessoa deu a "Pasta do exame" de um estudo (11/12/2026, pedido
    do Luciano: "nela sera possivel colocar o nome"). Um por (pessoa, estudo).
    So um rotulo pessoal: nao guarda dado do paciente (o estudo ja e anonimo)."""

    __tablename__ = "pasta_nomes"
    __table_args__ = (UniqueConstraint("usuario_id", "estudo_uid", name="uq_pasta_nomes_usuario_estudo"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    estudo_uid: Mapped[str] = mapped_column(String(64), nullable=False)
    nome: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


def expira_em(item: "PastaItem") -> datetime | None:
    """quando o item sai da pasta (prazo de guarda)"""
    return item.criado_em + timedelta(days=DIAS_GUARDAR_PASTA) if item.criado_em else None


def apagar_itens(db, itens: list["PastaItem"]) -> tuple[int, int]:
    """Apaga os itens: as imagens no Orthanc e o registro (quem chama faz o
    commit). Imagem que ja nao estava no Orthanc nao impede apagar o resto.
    Devolve (imagens apagadas, imagens que ja nao estavam)."""
    from app.modules import orthanc_client

    apagadas = falhas = 0
    for item in itens:
        for ident in item.instancias_orthanc or []:
            try:
                orthanc_client.excluir_instancia(ident)
                apagadas += 1
            except Exception:  # noqa: BLE001 - ja apagada no Orthanc: segue
                falhas += 1
        db.delete(item)
    return apagadas, falhas


def apagar_pasta_vencida(db, agora: datetime | None = None) -> int:
    """itens com mais de DIAS_GUARDAR_PASTA (limpeza diaria); devolve quantos"""
    agora = agora or datetime.now(timezone.utc)
    vencidos = db.query(PastaItem).filter(PastaItem.criado_em < agora - timedelta(days=DIAS_GUARDAR_PASTA)).all()
    apagar_itens(db, vencidos)
    return len(vencidos)


def apagar_pasta_da_pessoa(db, usuario_id: int) -> tuple[int, int]:
    """conta excluida: a pasta inteira sai; devolve (itens, imagens)"""
    itens = db.query(PastaItem).filter(PastaItem.usuario_id == usuario_id).all()
    apagadas, falhas = apagar_itens(db, itens)
    return len(itens), apagadas + falhas
