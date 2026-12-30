"""
DADOS DO PACIENTE NO ENVIO DO ESTUDANTE (29/11/2026 - relatorio de auditoria,
ponto 14; decisoes do Luciano registradas em
claude/lgpd/PROPOSTA_dados_paciente_envio_estudante_2026-11-29.md).

Ao mandar uma foto/DICOM para analise, o estudante PODE informar os dados do
paciente e anexar o termo de autorizacao assinado. Regras (LGPD art. 6o, III;
art. 11, I; art. 16; art. 46):

- SEPARADOS DA IMAGEM: nada disto entra no DICOM nem no Orthanc; a imagem
  continua anonimizada na chegada, como sempre.
- CIFRADOS: identificacao (nome, nascimento, prontuario, queixa) e o termo
  ficam cifrados (Fernet = AES-128 + HMAC-SHA256) com chave propria
  (DADOS_PACIENTE_CHAVE).
- QUEM LE: so quem enviou e o analista escolhido (Professor, Curador ou
  Pesquisador), enquanto a imagem esta em analise ou devolvida. O
  administrador NAO le. Toda leitura vai para a auditoria (quem/quando - o
  conteudo NUNCA vai para a auditoria nem para os logs).
- ANONIMIZACAO AUTOMATICA: ao ir para a fila da curadoria (ou ser retirada
  pelo dono) a identificacao e APAGADA na hora. Ficam so a faixa etaria (5
  anos) e o sexo, que viram sugestao na ficha da curadoria.
- TERMO: fica so registrado para auditoria - cifrado e com o resumo SHA-256
  na auditoria; nao acompanha a imagem e nao ha tela para le-lo depois da
  anonimizacao (so o controlador, com a chave, fora do sistema).
- PRAZO: identificacao sem movimento ha DIAS_GUARDAR_IDENTIFICACAO dias
  (devolvida ou parada em analise) e apagada pela limpeza diaria.
"""

from __future__ import annotations

import base64
import json
import warnings
from datetime import date, datetime, timedelta, timezone

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import HTTPException
from sqlalchemy import DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import settings
from app.core.dia_no_brasil import agora_no_brasil
from app.core.database import Base

DIAS_GUARDAR_IDENTIFICACAO = 30
TERMO_MAX_BYTES = 10 * 1024 * 1024
LARGURA_FAIXA_ETARIA = 5
# tipos aceitos para o termo, reconhecidos pelos primeiros bytes (nao pelo
# nome nem pelo tipo que o navegador diz - OWASP ASVS 12.2.1)
_ASSINATURAS_TERMO = (
    (b"%PDF-", "application/pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
)


class DadosPacienteEnvio(Base):
    __tablename__ = "dados_paciente_envio"
    __table_args__ = (UniqueConstraint("orthanc_reference_id", name="uq_dados_paciente_envio_imagem"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # SET NULL: se a imagem um dia sumir, o registro do termo continua (auditoria)
    orthanc_reference_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True, index=True)
    enviado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    atualizado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    # identificacao cifrada (JSON); vira NULL na anonimizacao
    identificacao_cifrada: Mapped[str | None] = mapped_column(Text, nullable=True)
    # termo de autorizacao: cifrado + resumo; guardado para auditoria
    termo_cifrado: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    termo_tipo: Mapped[str | None] = mapped_column(String(30), nullable=True)
    termo_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # o que fica depois da anonimizacao (nao identifica ninguem)
    idade_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    idade_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    genero: Mapped[str | None] = mapped_column(String(15), nullable=True)
    anonimizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    motivo_anonimizacao: Mapped[str | None] = mapped_column(String(20), nullable=True)


def agora() -> datetime:
    return datetime.now(timezone.utc)


# --- cofre ---------------------------------------------------------------------

def _chave_derivada(segredo: str, info: bytes) -> bytes:
    bruto = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=info).derive(segredo.encode("utf-8"))
    return base64.urlsafe_b64encode(bruto)


def cofre() -> Fernet:
    """Fernet da chave propria. Producao sem chave: funcao desligada (503)."""
    if settings.DADOS_PACIENTE_CHAVE:
        return Fernet(_chave_derivada(settings.DADOS_PACIENTE_CHAVE, b"radix-imago/dados-paciente/v1"))
    if settings.ENVIRONMENT == "production":
        raise HTTPException(status_code=503, detail=(
            "Dados do paciente desligados: falta configurar DADOS_PACIENTE_CHAVE no servidor."))
    warnings.warn("DADOS_PACIENTE_CHAVE vazia: usando chave derivada da JWT_SECRET_KEY (so desenvolvimento).",
                  stacklevel=2)
    return Fernet(_chave_derivada(settings.JWT_SECRET_KEY, b"radix-imago/dados-paciente/dev"))


def cifrar_identificacao(dados: dict) -> str:
    return cofre().encrypt(json.dumps(dados, ensure_ascii=False).encode("utf-8")).decode("ascii")


def decifrar_identificacao(texto: str) -> dict:
    try:
        return json.loads(cofre().decrypt(texto.encode("ascii")).decode("utf-8"))
    except InvalidToken as causa:
        raise HTTPException(status_code=500, detail="Nao foi possivel ler os dados do paciente.") from causa


def tipo_do_termo(conteudo: bytes) -> str:
    if not conteudo:
        raise HTTPException(status_code=422, detail="Anexe o termo de autorizacao do paciente.")
    if len(conteudo) > TERMO_MAX_BYTES:
        raise HTTPException(status_code=413, detail="O termo pode ter no maximo 10 MB.")
    for inicio, tipo in _ASSINATURAS_TERMO:
        if conteudo.startswith(inicio):
            return tipo
    raise HTTPException(status_code=422, detail="O termo deve ser PDF, JPG ou PNG.")


# --- regras --------------------------------------------------------------------

def faixa_etaria(nascimento: date, referencia: date | None = None) -> tuple[int, int]:
    """Idade em anos completos -> faixa de 5 anos (ex.: 32 -> 30-34)."""
    hoje = referencia or agora_no_brasil().date()
    idade = hoje.year - nascimento.year - ((hoje.month, hoje.day) < (nascimento.month, nascimento.day))
    idade = max(0, min(idade, 120))
    inicio = (idade // LARGURA_FAIXA_ETARIA) * LARGURA_FAIXA_ETARIA
    return inicio, min(inicio + LARGURA_FAIXA_ETARIA - 1, 120)


def registro_da_imagem(db: Session, ref_id: int) -> DadosPacienteEnvio | None:
    return db.query(DadosPacienteEnvio).filter(DadosPacienteEnvio.orthanc_reference_id == ref_id).first()


def anonimizar(db: Session, registro: DadosPacienteEnvio, motivo: str, usuario_id: int | None) -> bool:
    """Apaga a identificacao (fica faixa etaria, sexo e o termo cifrado).
    Devolve True se havia algo para apagar. Registra na auditoria."""
    from app.modules.audit_logs import AuditLog

    if registro.identificacao_cifrada is None:
        return False
    registro.identificacao_cifrada = None
    registro.anonimizado_em = agora()
    registro.motivo_anonimizacao = motivo
    db.add(AuditLog(usuario_id=usuario_id, acao="dados_paciente_anonimizados", entidade="orthanc_reference",
                    entidade_id=registro.orthanc_reference_id, resultado="sucesso",
                    detalhes=(f"motivo={motivo}; termo guardado para auditoria "
                              f"(sha256={registro.termo_sha256 or '-'})")))
    return True


def anonimizar_da_imagem(db: Session, ref_id: int, motivo: str, usuario_id: int | None) -> bool:
    registro = registro_da_imagem(db, ref_id)
    return anonimizar(db, registro, motivo, usuario_id) if registro else False


def anonimizar_das_imagens(db: Session, refs: list, motivo: str, usuario_id: int | None) -> int:
    """O mesmo, para os cortes de um exame (RDX-190). Devolve quantos registros foram apagados."""
    registros = (db.query(DadosPacienteEnvio)
                 .filter(DadosPacienteEnvio.orthanc_reference_id.in_([r.id for r in refs]),
                         DadosPacienteEnvio.identificacao_cifrada.isnot(None)).all())
    return sum(anonimizar(db, registro, motivo, usuario_id) for registro in registros)


def anonimizar_vencidos(db: Session) -> int:
    """Identificacao sem movimento ha mais de DIAS_GUARDAR_IDENTIFICACAO dias."""
    limite = agora() - timedelta(days=DIAS_GUARDAR_IDENTIFICACAO)
    vencidos = (db.query(DadosPacienteEnvio)
                .filter(DadosPacienteEnvio.identificacao_cifrada.isnot(None),
                        DadosPacienteEnvio.atualizado_em < limite).all())
    for registro in vencidos:
        anonimizar(db, registro, "prazo_30_dias", None)
    return len(vencidos)


def sugestao_para_ficha(db: Session, ref_id: int) -> dict:
    """Faixa etaria e sexo (ja sem identificacao) para pre-preencher a ficha."""
    registro = registro_da_imagem(db, ref_id)
    if not registro:
        return {}
    return {"idade_min": registro.idade_min, "idade_max": registro.idade_max, "genero": registro.genero}
