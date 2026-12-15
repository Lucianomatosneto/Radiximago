"""
Modelos de dados da Curadoria do Radix Imago (Fase 4).

Tabelas:
- curations          -> ficha de curadoria de cada imagem
- curation_history   -> historico de alteracoes (regra obrigatoria do Bloco 4)
- curation_reviews   -> segunda opiniao (solicitar -> responder -> decisao)

Os valores controlados (status, dificuldade, etc.) sao guardados como texto no
banco e validados na camada de aplicacao, o que permite acrescentar novos
valores no futuro sem alterar o banco. As listas oficiais ficam nos Enums.
"""

import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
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

# Import so pra registrar Achado/ErroTecnico no mapper do SQLAlchemy antes
# de as relationships abaixo serem resolvidas (mesmo motivo de
# orthanc_references.py ser importado por quem usa `relationship("Curation", ...)`
# de la pra ca) - achados.py NAO importa nada deste arquivo, entao nao ha
# import circular.
from app.modules import achados as _achados  # noqa: F401


# ---------------------------------------------------------------------
# Listas fixas (vocabularios controlados) - fonte oficial dos valores
# ---------------------------------------------------------------------
class Modalidade(str, enum.Enum):
    RX = "RX"
    # foto de radiografia (negatoscopio/celular) convertida em DICOM de
    # captura secundaria: sem escala real, nenhuma medida em mm (10/11/2026)
    OT = "OT"


class TipoRadiografia(str, enum.Enum):
    PANORAMICA = "panoramica"
    INTERPROXIMAL = "interproximal"
    PERIAPICAL = "periapical"
    OCLUSAL = "oclusal"
    # Tomografia computadorizada de feixe conico (TCFC / CBCT) - incluida
    # para a curadoria filtrar os erros tecnicos proprios da tomografia.
    TOMOGRAFIA = "tomografia"
    # Ressonancia magnetica (08/12/2026): categoria do Banco de imagens. Ainda
    # sem imagens no acervo; existe para a busca aceitar o filtro e o cartao de
    # RM nao dar erro. A coluna e texto (String), entao nao exige migracao.
    RESSONANCIA = "ressonancia"


class Genero(str, enum.Enum):
    MASCULINO = "masculino"
    FEMININO = "feminino"


class AchadoPrincipal(str, enum.Enum):
    NORMAL = "normal"
    CARIE = "carie"
    LESAO_PERIAPICAL = "lesao_periapical"
    PERDA_OSSEA = "perda_ossea"
    DENTE_INCLUSO = "dente_incluso"
    TRATAMENTO_ENDODONTICO = "tratamento_endodontico"
    ERRO_TECNICO = "erro_tecnico"
    OUTRO = "outro"


class AlteracaoObservada(str, enum.Enum):
    """
    Checklist de alteracoes radiograficas comumente observadas em
    radiografias interproximais, periapicais, oclusais e panoramicas -
    o curador apenas marca as que se aplicam, em vez de descrever em
    texto livre. Complementa (nao substitui) `achado_principal`, que
    continua sendo a classificacao unica/principal da ficha.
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


class QualidadeTecnica(str, enum.Enum):
    OTIMA = "otima"
    BOA = "boa"
    REGULAR = "regular"
    INSATISFATORIA = "insatisfatoria"


class Dificuldade(str, enum.Enum):
    BASICO = "basico"
    INTERMEDIARIO = "intermediario"
    AVANCADO = "avancado"


class StatusCuradoria(str, enum.Enum):
    PENDENTE = "pendente"
    EM_ANALISE = "em_analise"
    APROVADA = "aprovada"
    DESCARTADA = "descartada"
    SEGUNDA_OPINIAO = "segunda_opiniao"
    BAIXA_QUALIDADE = "baixa_qualidade"
    # Arquivada (18/11/2026, Bloco 6): imagem aprovada que SAI DE CIRCULACAO
    # (some da pesquisa, do visualizador dos estudantes, das pranchas e dos
    # grupos) sem ser apagada nem descartada. Volta com "desarquivar".
    ARQUIVADA = "arquivada"


class StatusRevisao(str, enum.Enum):
    SOLICITADA = "solicitada"
    RESPONDIDA = "respondida"
    FINALIZADA = "finalizada"


class DecisaoRevisao(str, enum.Enum):
    APROVAR = "aprovar"
    DESCARTAR = "descartar"
    MANTER = "manter"


class DecisaoFinalRevisao(str, enum.Enum):
    APROVAR = "aprovar"
    DESCARTAR = "descartar"


class ClassificacaoRevisao(str, enum.Enum):
    """
    Avaliacao geral do revisor (segunda opiniao), na mesma logica de escala
    do RADPEER (American College of Radiology) - o programa de revisao por
    pares mais usado em radiologia: 1 = concorda; 2 = discordancia menor
    (detalhe, sem mudar a interpretacao); 3 = discordancia importante
    (muda a interpretacao/classificacao do caso).
    """
    CONCORDO = "concordo"
    DISCORDANCIA_MENOR = "discordancia_menor"
    DISCORDANCIA_IMPORTANTE = "discordancia_importante"


class AvaliacaoItem(str, enum.Enum):
    """Avaliacao do revisor sobre UM item da ficha (tipo, dentes, achado...)."""
    CONCORDO = "concordo"
    AJUSTAR = "ajustar"      # concorda em parte - sugere complemento/ajuste
    DISCORDO = "discordo"


class SituacaoAnotacao(str, enum.Enum):
    """O que o curador (quem pediu a segunda opiniao) fez com a anotacao."""
    PENDENTE = "pendente"
    INCORPORADA = "incorporada"   # acrescentada a ficha de curadoria
    DISPENSADA = "dispensada"     # lida e nao aplicada


# Dentes permanentes validos (notacao FDI), quadrantes 1 a 4.
DENTES_PERMANENTES = (
    list(range(11, 19))    # 11-18 superior direita
    + list(range(21, 29))  # 21-28 superior esquerda
    + list(range(31, 39))  # 31-38 inferior esquerda
    + list(range(41, 49))  # 41-48 inferior direita
)

# Dentes deciduos (notacao FDI), quadrantes 5 a 8 (23/11/2026, pedido do
# Luciano: denticao mista e decidua em todos os tipos de exame).
DENTES_DECIDUOS = (
    list(range(51, 56))    # 51-55 superior direita
    + list(range(61, 66))  # 61-65 superior esquerda
    + list(range(71, 76))  # 71-75 inferior esquerda
    + list(range(81, 86))  # 81-85 inferior direita
)

# Todos os dentes aceitos na ficha, nos achados e na busca.
DENTES_FDI = DENTES_PERMANENTES + DENTES_DECIDUOS


class Denticao(str, enum.Enum):
    """Fase da denticao que a imagem mostra."""
    DECIDUA = "decidua"
    MISTA = "mista"
    PERMANENTE = "permanente"


class SituacaoDente(str, enum.Enum):
    """Odontograma de situacao: como cada dente esta na imagem."""
    AUSENTE = "ausente"
    INCLUSO = "incluso"              # incluso / impactado
    CARIE = "carie"
    RESTAURADO = "restaurado"
    ENDODONTIA = "endodontia"        # tratamento endodontico
    IMPLANTE = "implante"
    PROTESE = "protese"
    SUPRANUMERARIO = "supranumerario"


class EstruturaExtradental(str, enum.Enum):
    """Estruturas e achados fora dos dentes (so na panoramica)."""
    SEIO_MAXILAR = "seio_maxilar"
    ATM_CONDILO = "atm_condilo"
    CANAL_MANDIBULAR = "canal_mandibular"
    PERDA_OSSEA_GENERALIZADA = "perda_ossea_generalizada"
    ATEROMA_CAROTIDEO = "ateroma_carotideo"
    SIALOLITO = "sialolito"
    TONSILOLITO = "tonsilolito"
    PROCESSO_ESTILOIDE_ALONGADO = "processo_estiloide_alongado"
    LESAO_OSSEA_RADIOLUCIDA = "lesao_ossea_radiolucida"
    LESAO_OSSEA_RADIOPACA = "lesao_ossea_radiopaca"


# ---------------------------------------------------------------------
# Tabela principal: ficha de curadoria
# ---------------------------------------------------------------------
class Curation(Base):
    __tablename__ = "curations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)

    # Imagem curada (referencia registrada na Fase 3)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id"), nullable=False, index=True
    )
    orthanc_reference = relationship("OrthancReference", back_populates="curations")

    # Classificacao (valores controlados guardados como texto)
    modalidade: Mapped[str] = mapped_column(String(20), nullable=False, default="RX")
    tipo_radiografia: Mapped[str | None] = mapped_column(String(30), nullable=True)
    dentes: Mapped[list[int] | None] = mapped_column(ARRAY(Integer), nullable=True)  # numeros FDI 11-48 e deciduos 51-85
    # 23/11/2026: denticao (Denticao), odontograma de situacao
    # ({"16": ["restaurado", "endodontia"]}, chaves = dente FDI) e
    # estruturas fora dos dentes (EstruturaExtradental, so panoramica)
    denticao: Mapped[str | None] = mapped_column(String(15), nullable=True, index=True)
    situacao_dentes: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    estruturas_extradentais: Mapped[list[str] | None] = mapped_column(ARRAY(String(40)), nullable=True)
    idade_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    idade_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    genero: Mapped[str | None] = mapped_column(String(15), nullable=True)
    achado_principal: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # Marcacoes desenhadas pelo curador sobre a miniatura estatica (nao o
    # OHIF, que roda em outra origem e nao tem como ser lido de volta) pra
    # indicar onde estao as lesoes. Lista de objetos, cada um com posicao
    # relativa (0.0 a 1.0 da largura/altura da imagem):
    # oval/retangulo: {id, tipo, x, y, largura, altura}
    # seta:           {id, tipo, x1, y1, x2, y2}
    marcacoes: Mapped[Any] = mapped_column(JSONB, nullable=False, server_default="[]")
    # MEDIDAS NA TOMOGRAFIA (24/11/2026, pedido do Luciano): regua (mm) e
    # angulo (graus) feitos pelo curador num corte - dado da ficha para a
    # pesquisa e para quem estuda. Lista de
    # {id, tipo: "regua"|"angulo", plano, corte, pontos: [{x, y}, ...]}
    # (pontos em fracao da imagem do corte; o VALOR e calculado na tela pela
    # geometria do exame, para nunca ficar diferente dos pontos).
    medidas: Mapped[Any] = mapped_column(JSONB, nullable=False, server_default="[]")
    achados_detalhe: Mapped[str | None] = mapped_column(Text, nullable=True)
    alteracoes_observadas: Mapped[list[str] | None] = mapped_column(ARRAY(String(60)), nullable=True)  # checklist (AlteracaoObservada)
    # 01/11/2026 - REGIOES ANATOMICAS QUE A IMAGEM MOSTRA (RegiaoAnatomica),
    # independentes dos achados. Panoramica e tomografia cobrem varias
    # regioes: a Curadoria ja sugere as do tipo de exame
    # (achados.REGIOES_PADRAO_POR_EXAME) e o curador ajusta. None = ficha
    # antiga, nunca revisada: a busca usa o padrao do tipo de exame.
    regioes_imagem: Mapped[list[str] | None] = mapped_column(ARRAY(String(30)), nullable=True)
    qualidade_tecnica: Mapped[str | None] = mapped_column(String(20), nullable=True)
    dificuldade: Mapped[str | None] = mapped_column(String(20), nullable=True)
    descricao_didatica: Mapped[str | None] = mapped_column(Text, nullable=True)
    observacoes_internas: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 08/11/2026: informacoes adicionais (texto livre do curador). NAO entra
    # na Pesquisa avancada; so aparece para quem abre a imagem, junto com os
    # anexos (anexos_curadoria.py)
    informacoes_adicionais: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Fluxo
    status: Mapped[str] = mapped_column(String(25), nullable=False, default="pendente", index=True)
    anonimizacao_validada: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # 13/12/2026 (P7, duas situacoes de curadoria): como a imagem foi curada.
    #   'completa'  = curadoria cheia (marcacoes, achados, descricao didatica...).
    #   'metadados' = so conferencia de anonimizacao + metadados (idade, genero,
    #                 tipo, dentes/regiao), SEM patologia curada; a imagem entra
    #                 so na busca por regiao/anatomia. A busca diferencia por este
    #                 campo (alem de a ficha 'metadados' nao ter achados).
    modo_curadoria: Mapped[str] = mapped_column(String(12), nullable=False, server_default="completa", index=True)

    # Autoria e datas
    curador_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    # Etapa C (08/11/2026): ficha comecada pelo PROFESSOR como sugestao para o
    # curador. Enquanto `sugestao_enviada_em` estiver vazio e um rascunho so
    # dele; ao enviar, entra na fila do curador ja preenchida. So o curador
    # aprova (publica no banco geral).
    sugerida_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    sugestao_enviada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), onupdate=func.now())
    # 08/12/2026 (item 5): marca o primeiro SALVAR da ficha. Enquanto for NULL a
    # ficha e so uma reserva aberta (o curador abriu, mas nao salvou); sair sem
    # salvar a "solta" (apaga) e a imagem volta a fila. Salvar fixa a data e a
    # ficha passa a ser um rascunho que o curador pode reabrir.
    salvo_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Classificacao odontologica estruturada (Fase 1) - ADITIVA, em
    # paralelo aos campos de classificacao acima (achado_principal,
    # alteracoes_observadas, achados_detalhe, marcacoes), que continuam
    # existindo e funcionando exatamente como antes. Ver achados.py.
    achados = relationship("Achado", back_populates="curation")
    erros_tecnicos = relationship("ErroTecnico", back_populates="curation")

    __table_args__ = (
        CheckConstraint("modo_curadoria in ('completa','metadados')", name="ck_curation_modo"),
    )


# ---------------------------------------------------------------------
# Historico de alteracoes da curadoria
# ---------------------------------------------------------------------
class CurationHistory(Base):
    __tablename__ = "curation_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curation_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("curations.id"), nullable=False, index=True
    )
    usuario_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    acao: Mapped[str] = mapped_column(String(50), nullable=False)  # criacao, aprovacao, descarte...
    status_anterior: Mapped[str | None] = mapped_column(String(25), nullable=True)
    status_novo: Mapped[str | None] = mapped_column(String(25), nullable=True)
    justificativa: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------------------------------------------------------------------
# Segunda opiniao
# ---------------------------------------------------------------------
class CurationReview(Base):
    __tablename__ = "curation_reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curation_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("curations.id"), nullable=False, index=True
    )
    solicitante_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)
    motivo: Mapped[str] = mapped_column(Text, nullable=False)  # justificativa obrigatoria (Bloco 4)
    primeiro_parecer: Mapped[str | None] = mapped_column(Text, nullable=True)
    revisor_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    parecer_revisor: Mapped[str | None] = mapped_column(Text, nullable=True)
    concordancia: Mapped[str | None] = mapped_column(String(15), nullable=True)  # concorda / discorda
    decisao_final: Mapped[str | None] = mapped_column(String(25), nullable=True)
    observacoes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="solicitada")
    # avaliacao geral do revisor (ClassificacaoRevisao - escala tipo RADPEER)
    classificacao: Mapped[str | None] = mapped_column(String(30), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    respondido_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        # No maximo uma review "em aberto" (solicitada ou respondida, ainda
        # nao aplicada) por ficha - impede a condicao de corrida onde duas
        # solicitacoes concorrentes passam pela checagem da aplicacao antes
        # de qualquer uma commitar.
        Index(
            "uq_curation_reviews_aberta",
            "curation_id",
            unique=True,
            postgresql_where=text("status IN ('solicitada', 'respondida')"),
        ),
    )


class CurationReviewNote(Base):
    """
    ANOTACAO DO REVISOR SOBRE UM ITEM DA FICHA (segunda opiniao).

    Em vez de um "concordo/discordo" so para a ficha inteira, o revisor
    comenta item por item (tipo de radiografia, dentes, um achado, a
    descricao didatica...) - como nos sistemas de revisao por pares em
    radiologia. Quando a segunda opiniao volta, o curador ve cada anotacao
    no item correspondente e decide: ACRESCENTAR a curadoria (incorporada)
    ou DISPENSAR. Nada e apagado: a anotacao e a decisao do curador ficam
    guardadas (rastreabilidade para a pesquisa).
    """
    __tablename__ = "curation_review_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    review_id: Mapped[int] = mapped_column(Integer, ForeignKey("curation_reviews.id"), nullable=False, index=True)
    # qual item da ficha (ver curation/segunda_opiniao.py, ITENS_REVISAVEIS)
    item: Mapped[str] = mapped_column(String(40), nullable=False)
    avaliacao: Mapped[str] = mapped_column(String(15), nullable=False)          # AvaliacaoItem
    nota: Mapped[str | None] = mapped_column(Text, nullable=True)                      # comentario do revisor
    valor_sugerido: Mapped[Any | None] = mapped_column(JSONB, nullable=True)           # ex.: "panoramica", [11, 12]
    situacao: Mapped[str] = mapped_column(String(15), nullable=False, default="pendente")  # SituacaoAnotacao
    resolvido_por: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    resolvido_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        # uma anotacao por item em cada segunda opiniao
        Index("uq_curation_review_notes_item", "review_id", "item", unique=True),
    )


def so_fichas_ativas(consulta):
    """
    Deixa na contagem so as fichas de imagens ATIVAS (pedido do Luciano,
    23/11/2026): ficha de imagem desativada (ex.: acervo antigo retirado com
    manter_somente_acervo.py) nao entra em nenhum numero dos paineis.
    Desativar ou reativar uma imagem muda os numeros na hora.
    """
    from app.modules.orthanc_references import OrthancReference  # aqui dentro: evita import circular

    return consulta.join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id).filter(
        OrthancReference.ativo.is_(True)
    )
