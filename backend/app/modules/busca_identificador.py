"""
BUSCA PELO NUMERO OU PELO ID DA IMAGEM (relatorio de auditoria, pontos 20
e 22 - 29/11/2026). Nos modos de busca que ja existem (texto livre da
Pesquisa avancada, termo "texto:" e o parametro texto=), se o que foi
digitado for um IDENTIFICADOR, a busca procura a imagem por ele:

- NUMERO DA IMAGEM: o "No" que o sistema gera para cada imagem (id da
  orthanc_references - unico, sequencial e permanente; o mesmo "No" da tela
  Imagens recebidas). Aceita "123", "#123" e "no 123";
- ID: o identificador do arquivo no Orthanc (ex.: "1a2b3c4d-5e6f7a8b-...")
  ou um UID DICOM do estudo, da serie ou da imagem (numeros e pontos);
- "RADIX-...": o identificador do paciente ficticio que o OHIF mostra em
  "Patient" (anonimizacao do Radix) - achado no Orthanc pelos estudos.

Conhecer o identificador NAO da acesso: a condicao so ENTRA na busca, que
continua exigindo ficha aprovada e imagem ativa e todas as outras regras.
Qualquer outro texto segue para a busca por palavras de sempre.
"""

import logging
import re

from sqlalchemy import or_

from app.modules.curations import Curation
from app.modules.orthanc_references import OrthancReference

logger = logging.getLogger(__name__)

NUMERO = re.compile(r"^(?:#|n[ºo°]?\.?\s*)?(\d{1,10})$", re.IGNORECASE)
ID_ORTHANC = re.compile(r"^[0-9a-f]{8}(?:-[0-9a-f]{8}){4}$", re.IGNORECASE)
UID_DICOM = re.compile(r"^\d+(?:\.\d+){3,}$")
PACIENTE_RADIX = re.compile(r"^RADIX-[0-9A-F]{6,40}$", re.IGNORECASE)


def tipo_de_identificador(texto: str) -> str | None:
    """'numero', 'id', 'paciente' ou None (texto comum)."""
    t = (texto or "").strip()
    if not t or len(t) > 80:
        return None
    if NUMERO.match(t):
        return "numero"
    if ID_ORTHANC.match(t) or UID_DICOM.match(t):
        return "id"
    if PACIENTE_RADIX.match(t):
        return "paciente"
    return None


def _da_imagem(condicao_ref):
    """Fichas cuja imagem atende a condicao."""
    from sqlalchemy import select

    return Curation.orthanc_reference_id.in_(select(OrthancReference.id).where(condicao_ref))


def condicao_identificador(texto: str):
    """Condicao para .filter() se o texto for um identificador; senao None."""
    tipo = tipo_de_identificador(texto)
    t = (texto or "").strip()
    numero = NUMERO.match(t)
    if tipo == "numero" and numero:
        return _da_imagem(OrthancReference.id == int(numero.group(1)))
    if tipo == "id":
        return _da_imagem(or_(
            OrthancReference.orthanc_id == t.lower(),
            OrthancReference.study_instance_uid == t,
            OrthancReference.series_instance_uid == t,
            OrthancReference.sop_instance_uid == t,
        ))
    if tipo == "paciente":
        from app.modules import orthanc_client

        try:
            estudos = orthanc_client.estudos_do_paciente(t.upper())
        except Exception as erro:  # Orthanc fora do ar: busca sem resultado, sem erro 500
            logger.warning("Busca por identificador RADIX: Orthanc indisponivel (%s).", erro)
            estudos = []
        return _da_imagem(OrthancReference.study_instance_uid.in_(estudos or ["-"]))
    return None
