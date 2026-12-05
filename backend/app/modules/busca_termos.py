"""
BUSCA POR TERMOS da Pesquisa avancada (pedido de 26/10/2026).

A busca avancada passou a usar os MESMOS termos que o curador marca na
Curadoria. Cada termo escolhido na caixa "Buscar por termos" chega aqui
como um "token" (tipo:valor) e vira uma condicao da consulta; varios
termos se somam com E (a imagem precisa ter todos):

  grupo:carie        -> qualquer tipo de carie marcado pelo curador
                        (esmalte, dentina, proxima a polpa, secundaria) ou o
                        campo antigo "achado principal" / marcacao antiga;
  achado:carie_dentina -> um achado especifico (marcacoes/achados da ficha);
  regiao:coroa       -> achado marcado numa regiao anatomica;
  vocab:12           -> termo do vocabulario controlado: fichas ligadas a ele
                        pelo curador OU que o citam nos textos (com sinonimos);
  texto:reabsorcao   -> palavras nos textos livres (sem acento, plural,
                        pequenos erros, sinonimos) - busca_texto.py.
  dentes:incisivos   -> GRUPO DE DENTES (27/10/2026): basta o curador
                        marcar o numero do dente (ex.: 11) que a imagem
                        entra no grupo dele (incisivos, caninos, pre-molares,
                        molares...) - na ficha ou em qualquer achado;
  dente:36           -> um dente especifico (numero FDI).

Os GRUPOS sao os mesmos cartoes do Banco de imagens: um clique em "Carie"
traz todas as imagens com qualquer carie marcada na curadoria.
"""

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, any_, exists, literal, or_, text
from sqlalchemy.orm import Session

from app.modules.achados import ORIGEM_CURADOR, REGIAO_PADRAO_POR_ACHADO, REGIOES_PADRAO_POR_EXAME, Achado, ErroTecnico, RegiaoAnatomica, TipoAchado
from app.modules.busca_texto import condicao_busca_texto, condicao_termo
from app.modules.curations import Curation, EstruturaExtradental, SituacaoDente
from app.modules.busca_identificador import condicao_identificador
from app.modules.vocabulario import TermoVocabulario
from app.modules.vocabulario_ponte import ligacao_do_termo

MAX_TERMOS_BUSCA = 12
MAX_CARACTERES_TOKEN = 160

# grupo -> (achados estruturados que contam, valor antigo de "achado principal"/marcacao)
GRUPOS_ACHADO: dict[str, tuple[list[str], str | None]] = {
    "normal": ([], "normal"),
    "carie": (["carie_esmalte", "carie_dentina", "carie_proxima_polpa", "carie_secundaria"], "carie"),
    "lesao_periapical": (["lesao_periapical"], "lesao_periapical"),
    "perda_ossea": (["perda_ossea_horizontal", "perda_ossea_vertical"], "perda_ossea"),
    "dente_incluso": (["dente_incluso"], "dente_incluso"),
    "tratamento_endodontico": (["tratamento_endodontico_presente", "tratamento_endodontico_inadequado"], "tratamento_endodontico"),
    "periodontal": (
        ["perda_ossea_horizontal", "perda_ossea_vertical", "calculo_dentario", "alargamento_ligamento_periodontal"],
        None,
    ),
    "restaurador": (["restauracao_presente", "restauracao_com_infiltracao", "coroa_protetica", "nucleo_pino"], None),
    "reabsorcao": (["reabsorcao_radicular_externa", "reabsorcao_radicular_interna"], None),
    "lesoes_osseas": (["cisto", "lesao_radiopaca", "lesao_radiolucida_inespecifica"], None),
    "anomalias": (["dente_incluso", "dente_supranumerario", "agenesia_dentaria"], None),
    # erro tecnico e uma dimensao a parte (ErroTecnico), tratada abaixo
    "erro_tecnico": ([], "erro_tecnico"),
}

# Numeracao FDI (dois digitos): o primeiro e o quadrante (1-4 permanentes,
# 5-8 deciduos) e o segundo, a posicao a partir da linha media.
PERMANENTES = [q * 10 + p for q in (1, 2, 3, 4) for p in range(1, 9)]
DECIDUOS = [q * 10 + p for q in (5, 6, 7, 8) for p in range(1, 6)]
DENTES_VALIDOS = set(PERMANENTES + DECIDUOS)


def _posicoes(quadrantes, posicoes):
    return [q * 10 + p for q in quadrantes for p in posicoes]


GRUPOS_DENTES: dict[str, list[int]] = {
    "incisivos": _posicoes((1, 2, 3, 4), (1, 2)) + _posicoes((5, 6, 7, 8), (1, 2)),
    "incisivos_centrais": _posicoes((1, 2, 3, 4), (1,)) + _posicoes((5, 6, 7, 8), (1,)),
    "incisivos_laterais": _posicoes((1, 2, 3, 4), (2,)) + _posicoes((5, 6, 7, 8), (2,)),
    "caninos": _posicoes((1, 2, 3, 4), (3,)) + _posicoes((5, 6, 7, 8), (3,)),
    "pre_molares": _posicoes((1, 2, 3, 4), (4, 5)),
    "molares": _posicoes((1, 2, 3, 4), (6, 7, 8)) + _posicoes((5, 6, 7, 8), (4, 5)),
    "primeiros_molares": _posicoes((1, 2, 3, 4), (6,)),
    "segundos_molares": _posicoes((1, 2, 3, 4), (7,)),
    "terceiros_molares": _posicoes((1, 2, 3, 4), (8,)),
    "anteriores": _posicoes((1, 2, 3, 4), (1, 2, 3)) + _posicoes((5, 6, 7, 8), (1, 2, 3)),
    "posteriores": _posicoes((1, 2, 3, 4), (4, 5, 6, 7, 8)) + _posicoes((5, 6, 7, 8), (4, 5)),
    "superiores": _posicoes((1, 2), range(1, 9)) + _posicoes((5, 6), range(1, 6)),
    "inferiores": _posicoes((3, 4), range(1, 9)) + _posicoes((7, 8), range(1, 6)),
    "deciduos": DECIDUOS,
    "permanentes": PERMANENTES,
}

TIPOS_ACHADO = {t.value for t in TipoAchado}
REGIOES = {r.value for r in RegiaoAnatomica}
SITUACOES = {s.value for s in SituacaoDente}
ESTRUTURAS = {e.value for e in EstruturaExtradental}


def condicao_grupo(grupo: str):
    if grupo not in GRUPOS_ACHADO:
        raise HTTPException(status_code=422, detail=f"Grupo de achados desconhecido: {grupo}")
    tipos, legado = GRUPOS_ACHADO[grupo]
    partes: list[ColumnElement[bool]] = []
    if tipos:
        partes.append(exists().where(and_(Achado.curation_id == Curation.id, Achado.tipo.in_(tipos))))
        partes.append(Curation.alteracoes_observadas.overlap(tipos))
    if legado:
        partes.append(Curation.achado_principal == legado)
        # marcacao antiga com o achado no proprio desenho
        partes.append(Curation.marcacoes.contains([{"achado": legado}]))
    if grupo == "erro_tecnico":
        partes.append(exists().where(ErroTecnico.curation_id == Curation.id))
    return or_(*partes)


def condicao_achado(tipo: str):
    if tipo not in TIPOS_ACHADO:
        raise HTTPException(status_code=422, detail=f"Achado desconhecido: {tipo}")
    return or_(
        Curation.alteracoes_observadas.overlap([tipo]),
        exists().where(and_(Achado.curation_id == Curation.id, Achado.tipo == tipo)),
    )


def condicao_regiao(regiao: str):
    if regiao not in REGIOES:
        raise HTTPException(status_code=422, detail=f"Região anatômica desconhecida: {regiao}")
    # 1) achado com a regiao marcada; 2) achado SEM regiao cujo tipo tem essa
    # regiao como padrao (fichas curadas antes do mapeamento); 3) fichas antigas
    # so com a lista "alteracoes observadas" (REGIAO_PADRAO_POR_ACHADO)
    tipos = [t for t, r in REGIAO_PADRAO_POR_ACHADO.items() if r == regiao]
    partes: list[ColumnElement[bool]] = [
        exists().where(and_(Achado.curation_id == Curation.id, Achado.regiao_anatomica == regiao))]
    if tipos:
        partes.append(exists().where(and_(Achado.curation_id == Curation.id, Achado.regiao_anatomica.is_(None),
                                          Achado.tipo.in_(tipos))))
        partes.append(Curation.alteracoes_observadas.overlap(tipos))
    # 4) a IMAGEM mostra a regiao (01/11/2026): marcada pelo curador em
    # "Regioes da imagem" ou, em ficha que nunca teve esse campo (None), o
    # padrao do tipo de exame (panoramica/tomografia cobrem varias regioes)
    partes.append(literal(regiao) == any_(Curation.regioes_imagem))
    exames = [e for e, regioes in REGIOES_PADRAO_POR_EXAME.items() if regiao in regioes]
    if exames:
        partes.append(and_(Curation.regioes_imagem.is_(None), Curation.tipo_radiografia.in_(exames)))
    return or_(*partes)


def condicao_regiao_confirmada(regiao: str):
    """30/11/2026 (VTRI, origem da regiao): so o que o CURADOR afirmou -
    achado com a regiao escolhida por ele, ou a regiao marcada por ele em
    "Regioes da imagem". Fica de fora o que o sistema deduziu (regiao padrao
    do achado, das fichas antigas ou do tipo de exame)."""
    if regiao not in REGIOES:
        raise HTTPException(status_code=422, detail=f"Região anatômica desconhecida: {regiao}")
    return or_(
        exists().where(and_(Achado.curation_id == Curation.id, Achado.regiao_anatomica == regiao,
                            Achado.regiao_origem == ORIGEM_CURADOR)),
        literal(regiao) == any_(Curation.regioes_imagem),
    )


def condicao_dentes(numeros: list[int]):
    """A ficha (dentes da imagem) OU algum achado marcado nesses dentes."""
    return or_(
        Curation.dentes.overlap(numeros),
        exists().where(and_(Achado.curation_id == Curation.id, Achado.dentes.overlap(numeros))),
    )


def condicao_grupo_dentes(grupo: str):
    if grupo not in GRUPOS_DENTES:
        raise HTTPException(status_code=422, detail=f"Grupo de dentes desconhecido: {grupo}")
    return condicao_dentes(GRUPOS_DENTES[grupo])


def condicao_dente(valor: str):
    if not valor.isdigit() or int(valor) not in DENTES_VALIDOS:
        raise HTTPException(status_code=422, detail="Número de dente inválido (FDI).")
    return condicao_dentes([int(valor)])


def condicao_vocabulario(db: Session, termo_id: int):
    termo = db.query(TermoVocabulario).filter(TermoVocabulario.id == termo_id).first()
    if not termo:
        raise HTTPException(status_code=422, detail="Termo do vocabulário não encontrado.")
    if not termo.ativo:
        # 01/11/2026 (QA item 8): termo desativado nao e mais pesquisavel
        raise HTTPException(status_code=422, detail=f"O termo '{termo.termo}' está inativo no vocabulário.")
    if termo.na_busca is False:
        # 08/11/2026: o curador escolheu nao oferecer este termo na Pesquisa avancada
        raise HTTPException(status_code=422, detail=f"O termo '{termo.termo}' não está disponível na Pesquisa avançada.")
    partes = [condicao_termo(termo_id)]
    texto = condicao_busca_texto(db, termo.termo)
    if texto is not None:
        partes.append(texto)
    # 29/11/2026 (VTRI): o termo ligado ao que o curador marca - mesmo nome
    # de um achado/regiao da ficha ou a tabela de ligacoes (sinonimo, mais
    # amplo, mais especifico, anatomia) - traz as fichas marcadas com isso,
    # tambem quando a pessoa chegou ao termo por um sinonimo em ingles/espanhol
    partes.extend(condicoes_da_ligacao(ligacao_do_termo(termo.termo_normalizado)))
    return or_(*partes) if len(partes) > 1 else partes[0]


def condicao_situacao(situacao: str):
    """Algum dente do odontograma ({"16": ["implante"]}) tem a situacao."""
    return text(
        "jsonb_path_exists(curations.situacao_dentes, '$.*[*] ? (@ == $s)', "
        "jsonb_build_object('s', CAST(:situacao AS text)))"
    ).bindparams(situacao=situacao)


def condicoes_da_ligacao(ligacao: dict | None) -> list:
    """Condicoes da busca para o que o termo encontra na ficha. Valores fora
    das listas fechadas (tabela editada errado) sao ignorados."""
    if not ligacao:
        return []
    partes = []
    partes += [condicao_achado(a) for a in ligacao["achados"] if a in TIPOS_ACHADO]
    partes += [condicao_regiao(r) for r in ligacao["regioes"] if r in REGIOES]
    partes += [condicao_grupo(g) for g in ligacao["grupos"] if g in GRUPOS_ACHADO]
    partes += [condicao_situacao(s) for s in ligacao["situacoes"] if s in SITUACOES]
    partes += [literal(e) == any_(Curation.estruturas_extradentais) for e in ligacao["estruturas"] if e in ESTRUTURAS]
    return partes


def avisos_dos_termos(db: Session, termos: list[str] | None) -> list[dict]:
    """Para a tela (29/11/2026): termo "mais especifico" (ex.: Granuloma
    Periapical) traz as imagens do achado mais geral que o curador marca -
    a tela avisa isso. Devolve [{"termo", "mostrando": ["achado:lesao_periapical", ...]}]."""
    avisos = []
    for tk in termos or []:
        tipo, _, valor = tk.partition(":")
        if tipo != "vocab" or not valor.isdigit():
            continue
        termo = db.query(TermoVocabulario).filter(TermoVocabulario.id == int(valor)).first()
        if not termo:
            continue
        ligacao = ligacao_do_termo(termo.termo_normalizado)
        if not ligacao or ligacao["relacao"] != "mais_especifico":
            continue
        mostrando = [f"achado:{a}" for a in ligacao["achados"]] + [f"regiao:{r}" for r in ligacao["regioes"]]
        mostrando += [f"grupo:{g}" for g in ligacao["grupos"]] + [f"estrutura:{e}" for e in ligacao["estruturas"]]
        avisos.append({"termo": termo.termo, "token": tk, "mostrando": mostrando})
    return avisos


def condicao_token(db: Session, token: str):
    """Um termo escolhido na busca ("tipo:valor") -> condicao para .filter()."""
    tipo, sep, valor = (token or "").partition(":")
    valor = valor.strip()
    if not sep or not valor:
        raise HTTPException(status_code=422, detail=f"Termo de busca inválido: {token[:40]}")
    if tipo == "grupo":
        return condicao_grupo(valor)
    if tipo == "achado":
        return condicao_achado(valor)
    if tipo == "regiao":
        return condicao_regiao(valor)
    if tipo == "vocab":
        if not valor.isdigit():
            raise HTTPException(status_code=422, detail="Termo do vocabulário inválido.")
        return condicao_vocabulario(db, int(valor))
    if tipo == "dentes":
        return condicao_grupo_dentes(valor)
    if tipo == "dente":
        return condicao_dente(valor)
    if tipo == "texto":
        # 29/11/2026 (pontos 20 e 22): numero/ID da imagem ou "RADIX-..."
        por_identificador = condicao_identificador(valor)
        return por_identificador if por_identificador is not None else condicao_busca_texto(db, valor)
    raise HTTPException(status_code=422, detail=f"Tipo de termo desconhecido: {tipo[:20]}")
