"""
Modelos de dados da classificacao odontologica estruturada (Fase 1).

Tabelas:
- achados         -> achado/condicao odontologica, 0..N por ficha de curadoria
- erros_tecnicos  -> erro tecnico da aquisicao da imagem, dimensao
                     independente do achado clinico (0..N por ficha)

Estas tabelas sao ADITIVAS: nao substituem nem alteram `Curation.dentes`,
`Curation.achado_principal`, `Curation.alteracoes_observadas`,
`Curation.marcacoes` nem `Curation.achados_detalhe`, que continuam
existindo e funcionando exatamente como antes. Ver especificacao tecnica
consolidada (investigacoes anteriores) para o raciocinio completo por tras
de cada decisao de modelagem documentada abaixo.

Os schemas Pydantic de entrada/saida da API (AchadoCreate/Update/Out,
ErroTecnicoCreate/Update/Out) ficam em app/modules/curation/schemas.py,
junto com os demais schemas de curadoria (Fase 2) - aqui so os
enums (vocabulario) e os modelos ORM (tabelas).
"""

import enum

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime
from typing import Any

from app.core.database import Base


# ---------------------------------------------------------------------
# Vocabularios controlados (mesmo padrao de curations.py: guardados como
# texto no banco, validados na camada de aplicacao via estes Enums).
# ---------------------------------------------------------------------
class TipoAchado(str, enum.Enum):
    """
    Tipo/classificacao de um Achado estruturado. Reaproveita os MESMOS 26
    valores de `AlteracaoObservada` (curations.py) - mesma nomenclatura,
    sem alterar aquele enum, que continua existindo e sendo usado pelo
    checklist atual da Curadoria. Acrescenta apenas OUTRO, que
    `AlteracaoObservada` nao tem (ela e um checklist complementar aberto,
    nao uma classificacao unica fechada com "catch-all" - ja o Achado
    estruturado precisa de um valor livre, como `AchadoPrincipal.OUTRO`
    ja tinha).
    """
    # Carie
    CARIE_ESMALTE = "carie_esmalte"
    CARIE_DENTINA = "carie_dentina"
    CARIE_PROXIMA_POLPA = "carie_proxima_polpa"
    CARIE_SECUNDARIA = "carie_secundaria"
    # Periodontal
    PERDA_OSSEA_HORIZONTAL = "perda_ossea_horizontal"
    PERDA_OSSEA_VERTICAL = "perda_ossea_vertical"
    CALCULO_DENTARIO = "calculo_dentario"
    ALARGAMENTO_LIGAMENTO_PERIODONTAL = "alargamento_ligamento_periodontal"
    # Periapical / endodontico
    LESAO_PERIAPICAL = "lesao_periapical"
    REABSORCAO_RADICULAR_EXTERNA = "reabsorcao_radicular_externa"
    REABSORCAO_RADICULAR_INTERNA = "reabsorcao_radicular_interna"
    TRATAMENTO_ENDODONTICO_PRESENTE = "tratamento_endodontico_presente"
    TRATAMENTO_ENDODONTICO_INADEQUADO = "tratamento_endodontico_inadequado"
    FRATURA_RADICULAR = "fratura_radicular"
    # Restaurador / protetico
    RESTAURACAO_PRESENTE = "restauracao_presente"
    RESTAURACAO_COM_INFILTRACAO = "restauracao_com_infiltracao"
    COROA_PROTETICA = "coroa_protetica"
    NUCLEO_PINO = "nucleo_pino"
    # Osseo / anatomico
    CISTO = "cisto"
    LESAO_RADIOPACA = "lesao_radiopaca"
    LESAO_RADIOLUCIDA_INESPECIFICA = "lesao_radiolucida_inespecifica"
    DENTE_INCLUSO = "dente_incluso"
    DENTE_SUPRANUMERARIO = "dente_supranumerario"
    AGENESIA_DENTARIA = "agenesia_dentaria"
    ALTERACAO_SEIO_MAXILAR = "alteracao_seio_maxilar"
    CORPO_ESTRANHO = "corpo_estranho"
    # Catch-all (nao existe em AlteracaoObservada - ver docstring da classe)
    OUTRO = "outro"


class RegiaoAnatomica(str, enum.Enum):
    """
    Regiao anatomica associada a um Achado. Estrutura nova - nao existia
    nenhum campo equivalente reutilizavel no schema atual (investigacoes
    anteriores confirmaram ausencia de qualquer conceito de regiao
    anatomica no codigo, so achado/dente/marcacao espacial).
    """
    COROA = "coroa"
    RAIZ = "raiz"
    REGIAO_PERIAPICAL = "regiao_periapical"
    PERIODONTO = "periodonto"
    OSSO_ALVEOLAR = "osso_alveolar"
    CANAL_MANDIBULAR = "canal_mandibular"
    SEIO_MAXILAR = "seio_maxilar"
    ATM = "atm"
    MAXILA = "maxila"
    MANDIBULA = "mandibula"
    PALATO = "palato"
    OUTRAS_ESTRUTURAS = "outras_estruturas"


# REGIAO ANATOMICA PADRAO DE CADA ACHADO (01/11/2026): quando o curador nao
# escolhe a regiao, ela vem do proprio achado - os periodontais vao para
# "periodonto", a lesao periapical para "regiao periapical" etc. Assim a busca
# por regiao encontra as fichas ja curadas. Achado sem regiao obvia (cisto,
# lesao radiolucida, dente incluso...) fica sem regiao ate o curador escolher.
REGIAO_PADRAO_POR_ACHADO: dict[str, str] = {
    "perda_ossea_horizontal": RegiaoAnatomica.PERIODONTO.value,
    "perda_ossea_vertical": RegiaoAnatomica.PERIODONTO.value,
    "calculo_dentario": RegiaoAnatomica.PERIODONTO.value,
    "alargamento_ligamento_periodontal": RegiaoAnatomica.PERIODONTO.value,
    "lesao_periapical": RegiaoAnatomica.REGIAO_PERIAPICAL.value,
    "carie_esmalte": RegiaoAnatomica.COROA.value,
    "carie_dentina": RegiaoAnatomica.COROA.value,
    "carie_proxima_polpa": RegiaoAnatomica.COROA.value,
    "carie_secundaria": RegiaoAnatomica.COROA.value,
    "restauracao_presente": RegiaoAnatomica.COROA.value,
    "restauracao_com_infiltracao": RegiaoAnatomica.COROA.value,
    "coroa_protetica": RegiaoAnatomica.COROA.value,
    "reabsorcao_radicular_externa": RegiaoAnatomica.RAIZ.value,
    "reabsorcao_radicular_interna": RegiaoAnatomica.RAIZ.value,
    "fratura_radicular": RegiaoAnatomica.RAIZ.value,
    "alteracao_seio_maxilar": RegiaoAnatomica.SEIO_MAXILAR.value,
}


# 01/11/2026 - regioes que cada TIPO DE EXAME mostra por inteiro. So os
# exames amplos: panoramica (as duas arcadas, seios, ATMs e canal
# mandibular) e tomografia (TCFC - o campo de visao varia, por isso so o
# que toda tomografia odontologica mostra; o curador acrescenta o resto).
# Periapical, interproximal e oclusal mostram poucos dentes: a regiao vem do
# curador ou dos achados, senao todo periapical "teria" coroa e raiz e o
# filtro deixaria de separar alguma coisa.
REGIOES_PADRAO_POR_EXAME: dict[str, list[str]] = {
    "panoramica": [
        RegiaoAnatomica.MAXILA.value,
        RegiaoAnatomica.MANDIBULA.value,
        RegiaoAnatomica.OSSO_ALVEOLAR.value,
        RegiaoAnatomica.CANAL_MANDIBULAR.value,
        RegiaoAnatomica.SEIO_MAXILAR.value,
        RegiaoAnatomica.ATM.value,
    ],
    "tomografia": [
        RegiaoAnatomica.MAXILA.value,
        RegiaoAnatomica.MANDIBULA.value,
        RegiaoAnatomica.OSSO_ALVEOLAR.value,
    ],
}


def regiao_do_achado(tipo: str, escolhida: str | None) -> str | None:
    """A regiao escolhida pelo curador; sem escolha, a padrao do achado (ou nenhuma)."""
    return escolhida or REGIAO_PADRAO_POR_ACHADO.get(tipo)


# ORIGEM DA REGIAO (30/11/2026, VTRI - decisao do Luciano): a ficha guarda se
# a regiao foi AFIRMADA pelo curador ou SUGERIDA pelo sistema a partir do
# achado (REGIAO_PADRAO_POR_ACHADO). A busca continua achando as duas; a
# pesquisa pode contar so as confirmadas (busca com regiao_confirmada=true).
# Proveniencia do dado: separa a afirmacao do especialista da inferencia.
ORIGEM_CURADOR = "curador"
ORIGEM_SUGERIDA = "sugerida"


def regiao_e_origem(tipo: str, escolhida: str | None) -> tuple[str | None, str | None]:
    """(regiao, origem): a do curador ('curador'); sem escolha, a padrao do
    achado ('sugerida'); sem padrao, (None, None)."""
    if escolhida:
        return escolhida, ORIGEM_CURADOR
    padrao = REGIAO_PADRAO_POR_ACHADO.get(tipo)
    return (padrao, ORIGEM_SUGERIDA) if padrao else (None, None)


class TipoErroTecnico(str, enum.Enum):
    """
    Tipo de erro tecnico da AQUISICAO da imagem - dimensao independente
    do achado clinico odontologico (nao reaproveita `TipoAchado` nem o
    antigo valor `AchadoPrincipal.ERRO_TECNICO`, que misturava os dois
    conceitos - ver especificacao consolidada, secao sobre Erro Tecnico).
    """
    # Lista atual (erros tecnicos aparentes em radiografias e tomografias
    # odontologicas). O frontend mostra so os que valem para o tipo de
    # exame da ficha (intraoral / panoramica / TCFC) - ver
    # frontend/src/lib/errosTecnicos.ts.
    # Gerais (intraorais e panoramica)
    MAGNIFICACAO = "magnificacao"
    DISTORCAO = "distorcao"
    ALONGAMENTO = "alongamento"
    ENCURTAMENTO = "encurtamento"
    SOBREPOSICAO_ESTRUTURAS = "sobreposicao_estruturas"
    CORTE_ESTRUTURAS = "corte_estruturas"
    CORTE_CONE = "corte_cone"
    SUBEXPOSICAO = "subexposicao"
    SUPEREXPOSICAO = "superexposicao"
    RUIDO_EXCESSIVO = "ruido_excessivo"
    MOVIMENTO = "movimento"
    FALTA_NITIDEZ = "falta_nitidez"
    ARTEFATO_METALICO = "artefato_metalico"
    ARTEFATO_RECEPTOR = "artefato_receptor"
    # Panoramica
    IMAGEM_FANTASMA = "imagem_fantasma"
    LINGUA_AFASTADA_PALATO = "lingua_afastada_palato"
    LABIOS_ABERTOS = "labios_abertos"
    POSICIONAMENTO_AP_INCORRETO = "posicionamento_ap_incorreto"
    ROTACAO_CABECA = "rotacao_cabeca"
    INCLINACAO_CABECA = "inclinacao_cabeca"
    QUEIXO_INADEQUADO = "queixo_inadequado"
    SOBREPOSICAO_COLUNA = "sobreposicao_coluna"
    # Tomografia (TCFC / CBCT)
    TC_ARTEFATO_MOVIMENTO = "tc_artefato_movimento"
    TC_ARTEFATO_METALICO = "tc_artefato_metalico"
    TC_BEAM_HARDENING = "tc_beam_hardening"
    TC_TRUNCAMENTO = "tc_truncamento"
    TC_RUIDO = "tc_ruido"
    TC_VOLUME_PARCIAL = "tc_volume_parcial"
    TC_ARTEFATO_ANEL = "tc_artefato_anel"
    TC_PERDA_RESOLUCAO = "tc_perda_resolucao"
    # Legado (lista anterior - mantidos para fichas antigas continuarem validas)
    CORTE_APICE = "corte_apice"
    CORTE_COROA = "corte_coroa"
    ANGULACAO_INADEQUADA = "angulacao_inadequada"
    EXPOSICAO_INADEQUADA = "exposicao_inadequada"
    POSICIONAMENTO_INADEQUADO = "posicionamento_inadequado"
    ARTEFATO = "artefato"
    PROCESSAMENTO_INADEQUADO = "processamento_inadequado"


# 01/11/2026 (QA item 4) - quais erros tecnicos valem para cada TIPO DE
# EXAME. A MESMA regra da tela (frontend/src/lib/errosTecnicos.ts:
# errosParaTipo - um teste confere as duas). Antes a API aceitava, por
# exemplo, "magnificacao" (intraoral) numa tomografia.
_PANORAMICA = {
    "imagem_fantasma", "lingua_afastada_palato", "labios_abertos", "posicionamento_ap_incorreto",
    "rotacao_cabeca", "inclinacao_cabeca", "queixo_inadequado", "sobreposicao_coluna",
}
_LEGADO = {
    "corte_apice", "corte_coroa", "angulacao_inadequada", "exposicao_inadequada",
    "posicionamento_inadequado", "artefato", "processamento_inadequado",
}
_TOMOGRAFIA = {e.value for e in TipoErroTecnico if e.value.startswith("tc_")}
_GERAIS = {e.value for e in TipoErroTecnico} - _PANORAMICA - _LEGADO - _TOMOGRAFIA
ERROS_POR_EXAME: dict[str, set[str]] = {
    "periapical": _GERAIS | _LEGADO,
    "interproximal": _GERAIS | _LEGADO,
    "oclusal": _GERAIS | _LEGADO,
    "panoramica": (_GERAIS - {"corte_cone"}) | _PANORAMICA | _LEGADO,
    "tomografia": set(_TOMOGRAFIA),
}


def erro_vale_para_exame(tipo_erro: str, tipo_radiografia: str | None) -> bool:
    """Sem tipo de exame (ou tipo desconhecido): qualquer erro vale."""
    permitidos = ERROS_POR_EXAME.get(tipo_radiografia or "")
    return permitidos is None or tipo_erro in permitidos


# ---------------------------------------------------------------------
# Tabela: achado odontologico estruturado
# ---------------------------------------------------------------------
class Achado(Base):
    __tablename__ = "achados"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id"), nullable=False, index=True)
    curation = relationship("Curation", back_populates="achados")

    tipo: Mapped[str] = mapped_column(String(60), nullable=False)  # TipoAchado
    # 08/11/2026: achado que e um termo do vocabulario (tipo "outro" + nome
    # do termo na descricao) guarda qual termo e
    termo_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="SET NULL"), nullable=True, index=True)
    regiao_anatomica: Mapped[str | None] = mapped_column(String(30), nullable=True)  # RegiaoAnatomica
    # 30/11/2026: "curador" (o curador escolheu) ou "sugerida" (deduzida do
    # achado pelo sistema); None quando nao ha regiao. Ver regiao_e_origem.
    regiao_origem: Mapped[str | None] = mapped_column(String(10), nullable=True)

    # Numeros FDI (11-48) relacionados ESPECIFICAMENTE a este achado - nao
    # confundir com `Curation.dentes` (nivel da ficha: "quais dentes a
    # imagem contem/representa no total"). Mesmo tipo e mesma semantica de
    # `Curation.dentes`: o numero representa a regiao odontologica,
    # presente fisicamente ou nao (ex.: dente 46 ausente mas a regiao
    # correspondente e identificavel na imagem - registra-se 46 do mesmo
    # jeito, sem nenhum valor artificial). 0..N dentes por achado - um
    # achado pode nao ter dente (ex.: alteracao de seio maxilar) ou ter
    # varios (ex.: perda ossea relacionada a 45, 46 e 47 como UM achado
    # so, nao tres achados separados).
    dentes: Mapped[list[int] | None] = mapped_column(ARRAY(Integer), nullable=True)

    # O curador identificou uma regiao/lesao na imagem mas NAO conseguiu
    # determinar a qual numero FDI ela corresponde - situacao DIFERENTE de
    # "dente ausente fisicamente mas regiao identificavel" (que usa
    # `dentes` normalmente, com o FDI real, sem nenhum tratamento
    # especial). Campo booleano proprio, fora do array `dentes`, de
    # proposito: a instrucao foi explicita em nao usar `0` nem nenhum
    # codigo artificial dentro do array de dentes para representar
    # incerteza/ausencia.
    dente_nao_identificado: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )

    # Texto livre - usado na pratica sempre que tipo == "outro", mas
    # tambem pode complementar qualquer outro tipo (mesmo padrao tolerante
    # ja usado em achados_detalhe/achado_descricao hoje).
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Mesmo formato de `Curation.marcacoes` (lista de formas oval/
    # retangulo/seta, coordenadas relativas 0.0-1.0), MENOS os campos
    # achado/achado_descricao por forma - aqui ficariam redundantes, ja
    # que o achado e o proprio registro desta tabela, nao mais um atributo
    # por forma dentro de uma lista de marcacoes soltas na ficha.
    marcacoes: Mapped[Any] = mapped_column(JSONB, nullable=False, server_default="[]")

    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), onupdate=func.now())


# ---------------------------------------------------------------------
# Tabela: erro tecnico da aquisicao (dimensao independente do achado)
# ---------------------------------------------------------------------
class ErroTecnico(Base):
    __tablename__ = "erros_tecnicos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id"), nullable=False, index=True)
    curation = relationship("Curation", back_populates="erros_tecnicos")

    tipo: Mapped[str] = mapped_column(String(60), nullable=False)  # TipoErroTecnico
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)

    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())


def erros_por_ficha(db, curation_ids) -> dict[int, list[str]]:
    """Erros tecnicos de varias fichas numa consulta so ({curation_id: [tipos]}).

    Usado nas telas de estudo (Pesquisa, Minhas imagens, Compartilhadas): o
    erro tecnico SO aparece para o estudante quando o curador registrou
    algum - lista vazia = a linha "Erro técnico" nem aparece.
    """
    ids = list({i for i in curation_ids if i is not None})
    if not ids:
        return {}
    resultado: dict[int, list[str]] = {}
    linhas = (
        db.query(ErroTecnico.curation_id, ErroTecnico.tipo)
        .filter(ErroTecnico.curation_id.in_(ids))
        .order_by(ErroTecnico.id)
        .all()
    )
    for curation_id, tipo in linhas:
        resultado.setdefault(curation_id, []).append(tipo)
    return resultado
