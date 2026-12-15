"""
Roteador do vocabulario controlado (ver app/modules/vocabulario.py).

Leitura (qualquer usuario logado - usado pela Pesquisa avancada e pela
curadoria por voz):
- GET    /vocabulario                         -> termos ativos + sinonimos (cada um com
                                                 o idioma; com_nomes=true acrescenta o nome
                                                 do termo em en/es/fr - so perfis de ficha)

Gestao (administrador, suporte e curador):
- GET    /vocabulario/termos-livres           -> textos livres ("Outro") mais repetidos
- POST   /vocabulario/termos                  -> promove um texto a termo oficial
- PATCH  /vocabulario/termos/{id}             -> edita (nome, categoria, DeCS, ativo,
                                                 na_busca, nas_curadorias, definicao + fonte)
- GET    /vocabulario/definicao?texto=...     -> definicao de um achado (qualquer usuario
                                                 logado; o "?" das marcacoes - 22/11/2026)
- POST   /vocabulario/termos/{id}/sinonimos   -> acrescenta sinonimo
- DELETE /vocabulario/sinonimos/{id}          -> remove sinonimo
- GET    /vocabulario/termos/{id}/candidatas  -> fichas cujo texto bate com o termo (para conferir)
- POST   /vocabulario/termos/{id}/vincular    -> liga as fichas conferidas ao termo
- DELETE /vocabulario/termos/{id}/fichas/{curation_id} -> desfaz uma ligacao

Toda alteracao fica na auditoria.
"""

from collections import Counter, defaultdict
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA, PERFIS_CURADORIA_ESCRITA, PERFIS_FICHA_LEITURA, exigir_perfis, obter_usuario_atual
from app.modules.busca_texto import condicao_busca_texto
from app.modules.curations import Curation, StatusCuradoria
from app.modules.users import User
from app.modules.vocabulario import (
    CATEGORIAS_TERMO,
    CurationTermo,
    SinonimoTermo,
    TermoVocabulario,
    normalizar,
)

router = APIRouter(prefix="/vocabulario", tags=["Vocabulário controlado"])

Categoria = Literal["achado", "alteracao", "outro"]

DEFINICAO_MAX = 2000
FONTE_MAX = 300
SEM_DEFINICAO = "Ainda não há definição cadastrada para este achado."


def _conferir_fonte(definicao: str | None, fonte: str | None) -> None:
    """Definicao (nao vazia) exige fonte - direito autoral e ensino."""
    if definicao is not None and definicao.strip() and not (fonte or "").strip():
        raise ValueError("Indique a fonte da definição (ex.: DeCS/BIREME ou texto do curador).")


class TermoEntrada(BaseModel):
    termo: str = Field(min_length=2, max_length=150)
    categoria: Categoria = "achado"
    codigo_decs: Optional[str] = Field(default=None, max_length=30)
    sinonimos: List[str] = Field(default_factory=list, max_length=30)
    # 08/11/2026 ("Outros" da curadoria): aparece nas opcoes da Pesquisa
    # avancada? fica como opcao nas proximas curadorias?
    na_busca: bool = True
    nas_curadorias: bool = True
    # 22/11/2026 (B14): definicao do termo, sempre com a fonte
    definicao: Optional[str] = Field(default=None, max_length=DEFINICAO_MAX)
    definicao_fonte: Optional[str] = Field(default=None, max_length=FONTE_MAX)

    @model_validator(mode="after")
    def _fonte_obrigatoria(self):
        _conferir_fonte(self.definicao, self.definicao_fonte)
        return self


class TermoEdicao(BaseModel):
    termo: Optional[str] = Field(default=None, min_length=2, max_length=150)
    categoria: Optional[Categoria] = None
    codigo_decs: Optional[str] = Field(default=None, max_length=30)
    ativo: Optional[bool] = None
    na_busca: Optional[bool] = None
    nas_curadorias: Optional[bool] = None
    # definicao "" apaga a definicao e a fonte
    definicao: Optional[str] = Field(default=None, max_length=DEFINICAO_MAX)
    definicao_fonte: Optional[str] = Field(default=None, max_length=FONTE_MAX)

    @model_validator(mode="after")
    def _fonte_obrigatoria(self):
        _conferir_fonte(self.definicao, self.definicao_fonte)
        return self


Idioma = Literal["pt", "en", "es", "fr"]


class SinonimoEntrada(BaseModel):
    sinonimo: str = Field(min_length=2, max_length=150)
    # 07/12/2026: em que idioma e o sinonimo (a tela manda o idioma do site)
    idioma: Idioma = "pt"


class VinculoEntrada(BaseModel):
    curation_ids: List[int] = Field(min_length=1, max_length=500)


def _auditar(db: Session, usuario_id: int, acao: str, entidade_id: int | None, detalhes: str) -> None:
    db.add(AuditLog(
        usuario_id=usuario_id, acao=acao, entidade="termo_vocabulario",
        entidade_id=entidade_id, resultado="sucesso", detalhes=detalhes[:500],
    ))


def _ja_existe(db: Session, normalizado: str, ignorar_termo_id: int | None = None) -> bool:
    """O texto ja e nome de um termo ou sinonimo de algum?"""
    q_termo = db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado == normalizado)
    if ignorar_termo_id is not None:
        q_termo = q_termo.filter(TermoVocabulario.id != ignorar_termo_id)
    if q_termo.first():
        return True
    return db.query(SinonimoTermo).filter(SinonimoTermo.sinonimo_normalizado == normalizado).first() is not None


def _nomes_por_idioma(db: Session, termo_ids: list[int] | None = None) -> dict[int, dict[str, str]]:
    """Nome do termo em en/es/fr (camada de curadoria do Radix, vocabulario_rotulo).
    O portugues e sempre o proprio termo."""
    from app.modules.vocabulario_ligacao import VocabularioRotulo

    consulta = db.query(VocabularioRotulo).filter(VocabularioRotulo.idioma != "pt")
    if termo_ids is not None:
        consulta = consulta.filter(VocabularioRotulo.termo_id.in_(termo_ids))
    nomes: dict[int, dict[str, str]] = defaultdict(dict)
    for r in consulta.all():
        nomes[r.termo_id][r.idioma] = r.rotulo
    return nomes


def _serializar(termo: TermoVocabulario, quantidade: int = 0, aprovadas: int | None = None,
                na_busca: int | None = None, nomes: dict[str, str] | None = None) -> dict:
    dados = {
        "id": termo.id,
        "termo": termo.termo,
        "categoria": termo.categoria,
        "codigo_decs": termo.codigo_decs,
        "definicao": termo.definicao,
        "definicao_fonte": termo.definicao_fonte,
        "ativo": termo.ativo,
        "na_busca": termo.na_busca is not False,
        "nas_curadorias": termo.nas_curadorias is not False,
        "sinonimos": [{"id": s.id, "sinonimo": s.sinonimo, "idioma": s.idioma_efetivo} for s in termo.sinonimos],
        # fichas LIGADAS ao termo (qualquer situacao: rascunho, em analise, aprovada...)
        "quantidade_fichas": quantidade,
    }
    if nomes is not None:
        dados["nomes"] = nomes
    if aprovadas is not None:
        # das ligadas, quantas ja estao APROVADAS e com a imagem ativa (as unicas que a busca mostra)
        dados["quantidade_aprovadas"] = aprovadas
    if na_busca is not None:
        # o que a busca "vocab:<id>" devolve de fato: fichas aprovadas ligadas ao termo OU
        # cujo texto cita o termo/sinonimo - a MESMA regra de busca_termos.condicao_vocabulario
        dados["quantidade_na_busca"] = na_busca
    return dados


def _contagem_fichas(db: Session) -> dict[int, int]:
    """Fichas ligadas ao termo (qualquer situacao). 30/11/2026 (ponto 25):
    so de imagens ATIVAS - as de imagens desativadas nao aparecem em nenhuma
    tela e inflavam o numero."""
    from app.modules.curations import so_fichas_ativas

    linhas = (
        so_fichas_ativas(db.query(CurationTermo.termo_id, func.count(CurationTermo.curation_id))
                         .join(Curation, Curation.id == CurationTermo.curation_id))
        .group_by(CurationTermo.termo_id)
        .all()
    )
    return {termo_id: n for termo_id, n in linhas}


def _contagem_aprovadas(db: Session) -> dict[int, int]:
    """Fichas ligadas que a busca pode mostrar (aprovadas, imagem ativa)."""
    from app.modules.orthanc_references import OrthancReference

    linhas = (
        db.query(CurationTermo.termo_id, func.count(CurationTermo.curation_id))
        .join(Curation, Curation.id == CurationTermo.curation_id)
        .join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value, OrthancReference.ativo.is_(True))
        .group_by(CurationTermo.termo_id)
        .all()
    )
    return {termo_id: n for termo_id, n in linhas}


def _contagem_na_busca(db: Session, termo_id: int) -> int:
    """Quantas imagens a busca por este termo devolve - mesma regra da Pesquisa avancada."""
    from app.modules.busca_termos import condicao_vocabulario
    from app.modules.orthanc_references import OrthancReference

    return (
        db.query(func.count(Curation.id))
        .join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value, OrthancReference.ativo.is_(True))
        .filter(condicao_vocabulario(db, termo_id))
        .scalar()
        or 0
    )


def _buscar_termo(db: Session, termo_id: int) -> TermoVocabulario:
    termo = db.query(TermoVocabulario).filter(TermoVocabulario.id == termo_id).first()
    if not termo:
        raise HTTPException(status_code=404, detail="Termo não encontrado.")
    return termo


@router.get("")
def listar_vocabulario(
    incluir_inativos: bool = False,
    com_contagem_busca: bool = False,
    sem_contagem_na_busca: bool = False,
    com_nomes: bool = False,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """`com_contagem_busca=true` (tela Vocabulario): acrescenta, por termo, quantas
    ligadas ja estao aprovadas e quantas imagens a busca devolve de fato - para a
    tela explicar quando "1 ficha ligada" nao aparece na busca (ficha nao aprovada).
    `sem_contagem_na_busca=true` (BUG-20 do relatorio de 06/12/2026): deixa de fora
    "quantas a busca devolve", que custa varias consultas POR TERMO (a tela levava
    ~19 s com o vocabulario inteiro); a tela pede esse numero so dos termos que
    estao a vista, em GET /vocabulario/contagem-busca.
    `com_nomes=true` (07/12/2026): o nome do termo em en/es/fr, para a tela
    mostrar so o idioma do site. So perfis que preenchem/conferem fichas (os
    nomes vieram, em parte, do DeCS - licenca BIR-DIR-317/26: so com login e
    para a equipe); para os outros perfis o parametro e ignorado."""
    consulta = db.query(TermoVocabulario)
    if not incluir_inativos:
        consulta = consulta.filter(TermoVocabulario.ativo.is_(True))
    contagem = _contagem_fichas(db)
    termos = consulta.order_by(TermoVocabulario.termo).all()
    nomes = _nomes_por_idioma(db) if com_nomes and usuario.perfil in PERFIS_FICHA_LEITURA else None

    def nomes_de(t: TermoVocabulario) -> dict[str, str] | None:
        return None if nomes is None else nomes.get(t.id, {})

    if not com_contagem_busca:
        return {"categorias": list(CATEGORIAS_TERMO),
                "termos": [_serializar(t, contagem.get(t.id, 0), nomes=nomes_de(t)) for t in termos]}
    aprovadas = _contagem_aprovadas(db)

    def na_busca(t: TermoVocabulario) -> int | None:
        if not t.ativo or t.na_busca is False:
            return 0
        return None if sem_contagem_na_busca else _contagem_na_busca(db, t.id)

    return {"categorias": list(CATEGORIAS_TERMO), "termos": [
        _serializar(t, contagem.get(t.id, 0), aprovadas.get(t.id, 0), na_busca(t), nomes_de(t)) for t in termos
    ]}


MAX_IDS_CONTAGEM = 100


@router.get("/contagem-busca")
def contagem_na_busca(
    ids: str = Query(min_length=1, max_length=1200, pattern=r"^[0-9]+(,[0-9]+)*$"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Quantas imagens a busca devolve para cada termo pedido (ate 100 por vez) -
    a tela Vocabulario pede so os termos que estao a vista (BUG-20, 06/12/2026).
    Termo inativo, fora da busca ou inexistente: 0."""
    pedidos = list(dict.fromkeys(int(v) for v in ids.split(",")))[:MAX_IDS_CONTAGEM]
    termos = {t.id: t for t in db.query(TermoVocabulario).filter(TermoVocabulario.id.in_(pedidos)).all()}
    contagens = {}
    for termo_id in pedidos:
        t = termos.get(termo_id)
        contagens[str(termo_id)] = _contagem_na_busca(db, termo_id) if t and t.ativo and t.na_busca is not False else 0
    return {"contagens": contagens}


@router.get("/sugestoes-multilingue")
def sugestoes_multilingue(
    q: str = Query(min_length=3, max_length=100),
    idioma: str | None = Query(default=None, max_length=5, pattern=r"^(pt|en|es|es-ES|fr)$"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Autocompletar em 5 idiomas pelo DeCS (06/12/2026, fase F4): termos do
    Radix cujo descritor tem um termo que COMECA com o que foi digitado.
    No maximo 10; so com login (licenca BIREME: nada de listas do DeCS)."""
    from app.modules.terminologia.busca import sugestoes

    return {"sugestoes": sugestoes(db, q, idioma)}


@router.get("/definicao")
def definicao_do_achado(
    texto: str = Query(min_length=1, max_length=150),
    idioma: str = Query(default="pt", max_length=2, pattern=r"^(pt|en|es|fr)$"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Definicao de um achado para o "?" das marcacoes (pedido do video,
    22/11/2026). Acha o termo ATIVO pelo nome ou por um sinonimo (sem
    acento, maiusculas etc.). Sem termo, inativo ou sem definicao: a mesma
    resposta 404.

    `idioma` (07/12/2026): a definicao da EQUIPE nesse idioma; senao a antiga,
    se for desse idioma. `idioma_definicao` diz em que idioma veio o texto -
    a definicao oficial do DeCS no idioma vem de /vocabulario/descritor-do-achado;
    a antiga em outro idioma (ex.: MeSH em ingles) so quando nao ha nada melhor."""
    normalizado = normalizar(texto)
    termo = (
        db.query(TermoVocabulario)
        .filter(TermoVocabulario.termo_normalizado == normalizado, TermoVocabulario.ativo.is_(True))
        .first()
    )
    if termo is None:
        termo = (
            db.query(TermoVocabulario)
            .join(SinonimoTermo, SinonimoTermo.termo_id == TermoVocabulario.id)
            .filter(SinonimoTermo.sinonimo_normalizado == normalizado, TermoVocabulario.ativo.is_(True))
            .first()
        )
    if termo is None:
        raise HTTPException(status_code=404, detail=SEM_DEFINICAO)
    from app.modules.vocabulario import DefinicaoTermo
    from app.modules.vocabulario_ligacao_router import idioma_da_definicao_antiga

    da_equipe = db.query(DefinicaoTermo).filter(DefinicaoTermo.termo_id == termo.id,
                                                 DefinicaoTermo.idioma == idioma).first()
    if da_equipe is not None:
        return {"termo": termo.termo, "definicao": da_equipe.texto, "fonte": da_equipe.fonte,
                "idioma_definicao": idioma, "origem": "equipe"}
    if not termo.definicao:
        raise HTTPException(status_code=404, detail=SEM_DEFINICAO)
    return {"termo": termo.termo, "definicao": termo.definicao, "fonte": termo.definicao_fonte,
            "idioma_definicao": idioma_da_definicao_antiga(termo), "origem": "antiga"}


@router.get("/termos-livres")
def termos_livres(
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """
    Textos livres curtos - o "Outro" das marcacoes e os itens de "Achados
    detalhados" (onde a curadoria, inclusive por voz, guarda o texto do
    "Outro") - agrupados por texto normalizado e ordenados pelos mais
    repetidos. Os que ja sao termo ou sinonimo ficam de fora; frases longas
    (mais de 6 palavras) tambem, pois sao descricao e nao nome de achado.
    """
    conhecidos = {t for (t,) in db.query(TermoVocabulario.termo_normalizado).all()}
    conhecidos |= {s for (s,) in db.query(SinonimoTermo.sinonimo_normalizado).all()}

    contagem: Counter[str] = Counter()
    exemplos: dict[str, str] = {}
    fichas: dict[str, set[int]] = defaultdict(set)

    def registrar(texto: str | None, curation_id: int) -> None:
        if not texto:
            return
        # um texto livre pode listar varias coisas separadas por virgula/ponto e virgula
        for pedaco in texto.replace(";", ",").split(","):
            n = normalizar(pedaco)
            if len(n) < 3 or n in conhecidos or len(n.split()) > 6:
                continue
            if curation_id not in fichas[n]:
                fichas[n].add(curation_id)
                contagem[n] += 1
            exemplos.setdefault(n, pedaco.strip())

    linhas = (
        db.query(Curation.id, Curation.achado_principal, Curation.achados_detalhe, Curation.marcacoes)
        .filter(Curation.status != StatusCuradoria.DESCARTADA.value)
        .all()
    )
    for curation_id, _achado_principal, achados_detalhe, marcacoes in linhas:
        registrar(achados_detalhe, curation_id)
        for m in marcacoes or []:
            if isinstance(m, dict) and m.get("achado") == "outro":
                registrar(m.get("achado_descricao"), curation_id)

    itens = [
        {"texto": exemplos[n], "normalizado": n, "quantidade_fichas": q}
        for n, q in contagem.most_common(100)
    ]
    return {"quantidade": len(itens), "itens": itens}


@router.post("/termos")
def criar_termo(
    dados: TermoEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    normalizado = normalizar(dados.termo)
    if len(normalizado) < 2:
        raise HTTPException(status_code=422, detail="Termo inválido.")
    if _ja_existe(db, normalizado):
        raise HTTPException(status_code=409, detail="Esse texto já é um termo ou sinônimo do vocabulário.")

    termo = TermoVocabulario(
        termo=dados.termo.strip(),
        termo_normalizado=normalizado,
        categoria=dados.categoria,
        codigo_decs=(dados.codigo_decs or "").strip() or None,
        na_busca=dados.na_busca,
        nas_curadorias=dados.nas_curadorias,
        definicao=(dados.definicao or "").strip() or None,
        definicao_fonte=((dados.definicao_fonte or "").strip() or None) if (dados.definicao or "").strip() else None,
        criado_por_id=usuario.id,
    )
    db.add(termo)
    db.flush()
    vistos = {normalizado}
    for s in dados.sinonimos:
        ns = normalizar(s)
        if len(ns) < 2 or ns in vistos or _ja_existe(db, ns):
            continue
        vistos.add(ns)
        termo.sinonimos.append(SinonimoTermo(sinonimo=s.strip(), sinonimo_normalizado=ns))
    _auditar(db, usuario.id, "vocabulario_termo_criado", termo.id, f"termo='{termo.termo}' categoria={termo.categoria} "
            f"na_busca={'sim' if termo.na_busca else 'nao'} nas_curadorias={'sim' if termo.nas_curadorias else 'nao'}")
    db.commit()
    db.refresh(termo)
    return _serializar(termo)


@router.patch("/termos/{termo_id}")
def editar_termo(
    termo_id: int,
    dados: TermoEdicao,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    termo = _buscar_termo(db, termo_id)
    if dados.termo is not None:
        normalizado = normalizar(dados.termo)
        if normalizado != termo.termo_normalizado:
            if _ja_existe(db, normalizado, ignorar_termo_id=termo.id):
                raise HTTPException(status_code=409, detail="Esse texto já é um termo ou sinônimo do vocabulário.")
            termo.termo_normalizado = normalizado
        termo.termo = dados.termo.strip()
    if dados.categoria is not None:
        termo.categoria = dados.categoria
    if dados.codigo_decs is not None:
        termo.codigo_decs = dados.codigo_decs.strip() or None
    if dados.ativo is not None:
        termo.ativo = dados.ativo
    if dados.na_busca is not None:
        termo.na_busca = dados.na_busca
    if dados.nas_curadorias is not None:
        termo.nas_curadorias = dados.nas_curadorias
    if dados.definicao is not None:
        texto = dados.definicao.strip()
        termo.definicao = texto or None
        termo.definicao_fonte = ((dados.definicao_fonte or "").strip() or None) if texto else None
    elif dados.definicao_fonte is not None and termo.definicao:
        fonte = dados.definicao_fonte.strip()
        if not fonte:
            raise HTTPException(status_code=422, detail="Indique a fonte da definição (ex.: DeCS/BIREME ou texto do curador).")
        termo.definicao_fonte = fonte
    _auditar(db, usuario.id, "vocabulario_termo_editado", termo.id,
             f"termo='{termo.termo}' ativo={termo.ativo} na_busca={termo.na_busca} nas_curadorias={termo.nas_curadorias} "
             f"definicao={'sim' if termo.definicao else 'nao'}")
    db.commit()
    db.refresh(termo)
    return _serializar(termo, _contagem_fichas(db).get(termo.id, 0))


@router.post("/termos/{termo_id}/sinonimos")
def adicionar_sinonimo(
    termo_id: int,
    dados: SinonimoEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    termo = _buscar_termo(db, termo_id)
    normalizado = normalizar(dados.sinonimo)
    if len(normalizado) < 2:
        raise HTTPException(status_code=422, detail="Sinônimo inválido.")
    if _ja_existe(db, normalizado):
        raise HTTPException(status_code=409, detail="Esse texto já é um termo ou sinônimo do vocabulário.")
    termo.sinonimos.append(SinonimoTermo(sinonimo=dados.sinonimo.strip(), sinonimo_normalizado=normalizado,
                                         idioma=dados.idioma))
    _auditar(db, usuario.id, "vocabulario_sinonimo_criado", termo.id,
             f"sinonimo='{dados.sinonimo.strip()}' idioma={dados.idioma}")
    db.commit()
    db.refresh(termo)
    return _serializar(termo, _contagem_fichas(db).get(termo.id, 0), nomes=_nomes_por_idioma(db, [termo.id]).get(termo.id, {}))


@router.delete("/sinonimos/{sinonimo_id}")
def remover_sinonimo(
    sinonimo_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    sinonimo = db.query(SinonimoTermo).filter(SinonimoTermo.id == sinonimo_id).first()
    if not sinonimo:
        raise HTTPException(status_code=404, detail="Sinônimo não encontrado.")
    _auditar(db, usuario.id, "vocabulario_sinonimo_removido", sinonimo.termo_id, f"sinonimo='{sinonimo.sinonimo}'")
    db.delete(sinonimo)
    db.commit()
    return {"mensagem": "Sinônimo removido."}


@router.get("/termos/{termo_id}/candidatas")
def fichas_candidatas(
    termo_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """Fichas cujo texto livre bate com o termo (ou sinonimos) e ainda nao ligadas a ele."""
    termo = _buscar_termo(db, termo_id)
    condicao = condicao_busca_texto(db, termo.termo)
    if condicao is None:
        return {"quantidade": 0, "itens": []}
    ja_ligadas = {c for (c,) in db.query(CurationTermo.curation_id).filter(CurationTermo.termo_id == termo.id).all()}
    fichas = (
        db.query(Curation)
        .filter(condicao)
        .filter(Curation.status != StatusCuradoria.DESCARTADA.value)
        .order_by(Curation.id.desc())
        .limit(300)
        .all()
    )
    itens = []
    for f in fichas:
        if f.id in ja_ligadas:
            continue
        trechos = [f.achados_detalhe or ""] + [
            m.get("achado_descricao") or "" for m in (f.marcacoes or []) if isinstance(m, dict)
        ] + [f.descricao_didatica or ""]
        trecho = next((t for t in trechos if t.strip()), "")
        itens.append({
            "curation_id": f.id,
            "status": f.status,
            "tipo_radiografia": f.tipo_radiografia,
            "achado_principal": f.achado_principal,
            "trecho": trecho[:200],
        })
    return {"quantidade": len(itens), "itens": itens}


@router.post("/termos/{termo_id}/vincular")
def vincular_fichas(
    termo_id: int,
    dados: VinculoEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    termo = _buscar_termo(db, termo_id)
    existentes = {c for (c,) in db.query(Curation.id).filter(Curation.id.in_(dados.curation_ids)).all()}
    ja_ligadas = {
        c for (c,) in db.query(CurationTermo.curation_id)
        .filter(CurationTermo.termo_id == termo.id, CurationTermo.curation_id.in_(existentes)).all()
    }
    novas = sorted(existentes - ja_ligadas)
    for curation_id in novas:
        db.add(CurationTermo(curation_id=curation_id, termo_id=termo.id, vinculado_por_id=usuario.id))
    _auditar(db, usuario.id, "vocabulario_fichas_vinculadas", termo.id, f"fichas={novas}")
    db.commit()
    return {"mensagem": f"{len(novas)} ficha(s) ligada(s) ao termo.", "vinculadas": novas}


@router.delete("/termos/{termo_id}/fichas/{curation_id}")
def desvincular_ficha(
    termo_id: int,
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    ligacao = (
        db.query(CurationTermo)
        .filter(CurationTermo.termo_id == termo_id, CurationTermo.curation_id == curation_id)
        .first()
    )
    if not ligacao:
        raise HTTPException(status_code=404, detail="Ligação não encontrada.")
    _auditar(db, usuario.id, "vocabulario_ficha_desvinculada", termo_id, f"ficha={curation_id}")
    db.delete(ligacao)
    db.commit()
    return {"mensagem": "Ligação removida."}
