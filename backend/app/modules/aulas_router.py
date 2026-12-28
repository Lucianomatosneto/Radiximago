"""
Rotas da AULA GUIADA DA TOMOGRAFIA (05/12/2026). Regras em app/modules/aulas.py.

DONO (professor, pesquisador, curador, administrador):
- POST   /aulas                         cria um roteiro (passos de cena e de pergunta)
- PUT    /aulas/{id}                    troca titulo e passos
- DELETE /aulas/{id}                    apaga
- PUT    /aulas/{id}/grupos             com quais grupos SEUS compartilhar

DONO E PARTICIPANTES DOS GRUPOS (que tambem possam abrir o exame):
- GET    /aulas?serie=...               os roteiros da serie (meus + compartilhados comigo)
- GET    /aulas/{id}                    um roteiro (para quem nao e dono, SEM as respostas)
- POST   /aulas/{id}/passos/{n}/responder   corrige um clique na hora (NADA e guardado)
"""
from __future__ import annotations

import math
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rate_limit import limiter
from app.modules.audit_logs import AuditLog
from app.modules.auth import exigir_perfis, obter_usuario_atual
from app.modules.aulas import (
    DESCRICAO_MAX, LIMITE_ROTEIROS, PASSOS_MAX, RESPOSTA_MAX, TEXTO_MAX, TITULO_MAX, RoteiroAula, RoteiroAulaGrupo,
)
from app.modules.grupos import GrupoEnvio, GrupoEnvioMembro
from app.modules.grupos_router import PERFIS_GRUPOS
from app.modules.pasta_router import _exame_da_serie
from app.modules.users import User

router = APIRouter(prefix="/aulas", tags=["Aula guiada da tomografia"])

NAO_ENCONTRADO = "Aula não encontrada."
COORDENADA_MAX = 100000.0  # mm: qualquer exame cabe com folga
# raio da marca (mm): ate 150 para caber ESTRUTURAS grandes (maxila, seio),
# nao so lesoes pequenas. Antes era 30 e barrava o salvar de marcas grandes.
RAIO_MAX_MM = 150.0
CENTRO_FOLGA_MM = 3.0  # Fase B: meia-espessura do metodo "centro" no eixo dos cortes
FAIXA_FOLGA_MM = 1.0   # Fase B: folga nas pontas da faixa inicio-fim


def _ponto(valor: list[float]) -> list[float]:
    if len(valor) != 3 or not all(isinstance(v, (int, float)) and math.isfinite(v) and abs(v) < COORDENADA_MAX for v in valor):
        raise ValueError("Ponto inválido (três números em mm).")
    return [round(float(v), 2) for v in valor]


# ------- vetores (mm, espaco do volume) para o acerto da Fase B -------
def _sub(a: list[float], b: list[float]) -> list[float]:
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def _dot(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: list[float], b: list[float]) -> list[float]:
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _unit(a: list[float]) -> list[float]:
    n = math.sqrt(_dot(a, a))
    return [a[0] / n, a[1] / n, a[2] / n] if n > 1e-9 else [0.0, 0.0, 0.0]


def _acertou(ponto: list[float], p: dict) -> bool:
    """Acerto do clique na marcacao da lesao. Sem `normal` (pergunta antiga):
    esfera 3D |clique - alvo| <= raio. Com `normal` (Fase B): a forma no plano
    (circulo/oval/seta) X a faixa de cortes ao longo da normal (eixo da rolagem).
    'centro' = so o corte do meio com uma folga; 'inicio_fim' = toda a faixa."""
    alvo = p["alvo"]
    # Caixa 3D (6 limites, 08/12/2026): um BLOCO alinhado aos eixos do volume,
    # definido por dois cantos (caixa_min/caixa_max) em mm. Acerto = clique
    # dentro dos seis limites (com folga). Nao usa plano nem forma.
    cmin, cmax = p.get("caixa_min"), p.get("caixa_max")
    if p.get("metodo") == "caixa" and cmin and cmax:
        return all(
            min(cmin[i], cmax[i]) - CENTRO_FOLGA_MM <= ponto[i] <= max(cmin[i], cmax[i]) + CENTRO_FOLGA_MM
            for i in range(3)
        )
    raio = float(p.get("raio_mm", 5.0))
    normal = p.get("normal")
    if not normal:
        return math.dist(ponto, alvo) <= raio
    n = _unit(normal)
    d = _sub(ponto, alvo)
    ao_longo = _dot(d, n)                                 # no eixo dos cortes
    no_plano = _sub(d, [ao_longo * c for c in n])         # componente no plano
    forma = p.get("forma")
    if forma in ("oval", "retangulo"):
        cima = _unit(p.get("cima") or [0.0, 1.0, 0.0])
        direita = _unit(_cross(n, cima))
        ra = float(p.get("raio_mm", 5.0)) or 1.0
        rb = float(p.get("raio_b_mm", ra)) or 1.0
        u, v = _dot(no_plano, direita), _dot(no_plano, cima)
        if forma == "oval":
            dentro = (u / ra) ** 2 + (v / rb) ** 2 <= 1.0
        else:  # retangulo: dentro das metades no plano (gira junto com `cima`)
            dentro = abs(u) <= ra and abs(v) <= rb
    else:  # circulo e seta: raio em volta do ponto, no plano
        dentro = math.dist(no_plano, [0.0, 0.0, 0.0]) <= raio
    if not dentro:
        return False
    if p.get("metodo") == "inicio_fim" and p.get("corte_inicio") and p.get("corte_fim"):
        ai = _dot(_sub(p["corte_inicio"], alvo), n)
        af = _dot(_sub(p["corte_fim"], alvo), n)
        return min(ai, af) - FAIXA_FOLGA_MM <= ao_longo <= max(ai, af) + FAIXA_FOLGA_MM
    return abs(ao_longo) <= CENTRO_FOLGA_MM


class Passo(BaseModel):
    tipo: Literal["cena", "pergunta"] = "cena"
    titulo: str = Field("", max_length=TITULO_MAX)
    texto: str = Field("", max_length=TEXTO_MAX)
    layout: Literal["quatro", "principal", "tres", "um"] = "quatro"
    quadro: Literal["axial", "sagital", "coronal", "tresD"] = "axial"  # quadro ativo
    # RDX-200: o plano do corpo que o quadro mostrava, em serie gravada em coronal ou sagital.
    # None = serie axial, ou passo de antes, em que o nome do quadro era o do plano
    mostra: Optional[Literal["axial", "sagital", "coronal"]] = None
    janela: Literal["osso", "partesMoles", "dentes", "implante", "original"] = "osso"
    espessura_mm: float = Field(0.0, ge=0, le=20)
    modo: Literal["mip", "media", "minip"] = "media"
    centro: list[float] = Field(..., min_length=3, max_length=3)
    # so nas perguntas: a resposta certa (fica no servidor)
    resposta: str = Field("", max_length=RESPOSTA_MAX)
    alvo: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)
    raio_mm: float = Field(5.0, ge=1, le=RAIO_MAX_MM)
    # Fase A (08/12/2026): tentativas que o aluno tem na questao. E uma regra (o
    # aluno ve este numero), nao a resposta. A contagem e feita na tela; nada e
    # guardado (LGPD).
    tentativas: int = Field(3, ge=1, le=10)
    # Fase B (08/12/2026): marcacao 3D da lesao. forma + plano (normal/cima) +
    # metodo (centro ou faixa de cortes inicio-fim). Sem `normal` = pergunta
    # antiga (acerto por esfera 3D). Nada disto vai para o aluno antes do fim.
    forma: Literal["circulo", "oval", "seta", "retangulo"] = "circulo"
    metodo: Literal["centro", "inicio_fim", "caixa"] = "centro"
    plano_lesao: Optional[Literal["axial", "sagital", "coronal"]] = None
    raio_b_mm: float = Field(5.0, ge=1, le=RAIO_MAX_MM)  # 2o raio do oval/retangulo
    normal: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)      # eixo dos cortes
    cima: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)        # orientacao (gira a forma)
    seta_cauda: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)  # so desenho da seta
    corte_inicio: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)
    corte_fim: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)
    # Caixa 3D (6 limites, 08/12/2026): dois cantos do bloco, em mm do volume.
    caixa_min: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)
    caixa_max: Optional[list[float]] = Field(default=None, min_length=3, max_length=3)
    # Descritor (DeCS) e estrutura (Atlas) ligados a marca. Sao o enunciado da
    # pergunta (o aluno ve); a geometria e que fica escondida ate o fim.
    descritor: str = Field("", max_length=160)
    estrutura: str = Field("", max_length=160)

    @field_validator("centro")
    @classmethod
    def _centro(cls, v: list[float]) -> list[float]:
        return _ponto(v)

    @field_validator("alvo")
    @classmethod
    def _alvo(cls, v: Optional[list[float]]) -> Optional[list[float]]:
        return None if v is None else _ponto(v)

    @field_validator("normal", "cima", "seta_cauda", "corte_inicio", "corte_fim", "caixa_min", "caixa_max")
    @classmethod
    def _ponto_opcional(cls, v: Optional[list[float]]) -> Optional[list[float]]:
        return None if v is None else _ponto(v)

    @field_validator("titulo", "texto", "resposta", "descritor", "estrutura")
    @classmethod
    def _limpar(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def _pergunta_completa(self) -> "Passo":
        if self.tipo == "pergunta":
            if self.alvo is None or not self.resposta:
                raise ValueError("A pergunta precisa da estrutura (resposta) e do ponto certo.")
            if self.metodo == "inicio_fim" and (self.corte_inicio is None or self.corte_fim is None):
                raise ValueError("No método início-fim, marque o primeiro e o último corte.")
            if self.metodo == "caixa" and (self.caixa_min is None or self.caixa_max is None):
                raise ValueError("No método caixa 3D, marque os seis limites (os dois cantos do bloco).")
        if self.tipo == "cena":
            self.alvo, self.resposta, self.descritor, self.estrutura = None, "", "", ""
            self.normal = self.cima = self.seta_cauda = self.corte_inicio = self.corte_fim = None
            self.caixa_min = self.caixa_max = None
        return self


class RoteiroDados(BaseModel):
    serie_uid: str = Field(..., min_length=3, max_length=64)
    titulo: str = Field(..., min_length=1, max_length=TITULO_MAX)
    descricao: str = Field("", max_length=DESCRICAO_MAX)
    passos: list[Passo] = Field(..., min_length=1, max_length=PASSOS_MAX)

    @field_validator("titulo")
    @classmethod
    def _titulo(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Dê um título à aula.")
        return v

    @field_validator("descricao")
    @classmethod
    def _descricao(cls, v: str) -> str:
        return v.strip()


class RoteiroEdicao(BaseModel):
    titulo: str = Field(..., min_length=1, max_length=TITULO_MAX)
    descricao: str = Field("", max_length=DESCRICAO_MAX)
    passos: list[Passo] = Field(..., min_length=1, max_length=PASSOS_MAX)

    @field_validator("titulo")
    @classmethod
    def _titulo(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Dê um título à aula.")
        return v

    @field_validator("descricao")
    @classmethod
    def _descricao(cls, v: str) -> str:
        return v.strip()


class GruposDados(BaseModel):
    grupos: list[int] = Field(default_factory=list, max_length=50)


class Resposta(BaseModel):
    ponto: list[float] = Field(..., min_length=3, max_length=3)

    @field_validator("ponto")
    @classmethod
    def _p(cls, v: list[float]) -> list[float]:
        return _ponto(v)


# ---------------------------------------------------------------- apoio
def _auditar(db: Session, usuario: User, acao: str, roteiro_id: int, detalhes: str) -> None:
    """auditoria SEM os textos da aula (so o que aconteceu e numeros)"""
    db.add(AuditLog(usuario_id=usuario.id, acao=acao, entidade="roteiro_aula", entidade_id=roteiro_id,
                    resultado="sucesso", detalhes=detalhes[:1000]))


def _grupos_do_roteiro(db: Session, roteiro_id: int) -> list[int]:
    return sorted(g for (g,) in db.query(RoteiroAulaGrupo.grupo_id).filter(RoteiroAulaGrupo.roteiro_id == roteiro_id).all())


def _participa(db: Session, roteiro: RoteiroAula, usuario: User) -> bool:
    """participa de algum grupo (ainda do dono) com que o roteiro foi compartilhado"""
    return db.query(RoteiroAulaGrupo).join(GrupoEnvio, GrupoEnvio.id == RoteiroAulaGrupo.grupo_id).join(
        GrupoEnvioMembro, GrupoEnvioMembro.grupo_id == RoteiroAulaGrupo.grupo_id,
    ).filter(
        RoteiroAulaGrupo.roteiro_id == roteiro.id,
        GrupoEnvio.dono_id == roteiro.dono_id,
        GrupoEnvioMembro.usuario_id == usuario.id,
    ).first() is not None


def _roteiro_visivel(db: Session, roteiro_id: int, usuario: User) -> tuple[RoteiroAula, bool]:
    """(roteiro, e_dono). Quem nao e dono precisa participar de um grupo E poder abrir o exame."""
    r = db.get(RoteiroAula, roteiro_id)
    if not r:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    if r.dono_id == usuario.id:
        return r, True
    if not _participa(db, r, usuario):
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    _exame_da_serie(db, r.serie_uid, usuario)  # 404 se a pessoa nao pode abrir o exame
    return r, False


def _do_dono(db: Session, roteiro_id: int, usuario: User) -> RoteiroAula:
    r = db.get(RoteiroAula, roteiro_id)
    if not r or r.dono_id != usuario.id:
        raise HTTPException(status_code=404, detail=NAO_ENCONTRADO)
    return r


def _passo_publico(p: dict) -> dict:
    """para quem responde: tudo, menos a resposta certa"""
    # descritor e estrutura NAO saem daqui: sao o enunciado (o aluno precisa
    # saber o que procurar). So a geometria da resposta e escondida.
    saida = {k: v for k, v in p.items() if k not in (
        "alvo", "resposta", "raio_mm", "raio_b_mm", "forma", "metodo", "plano_lesao",
        "normal", "cima", "seta_cauda", "corte_inicio", "corte_fim", "caixa_min", "caixa_max")}
    if p.get("tipo") == "pergunta":
        saida["pergunta"] = True
    return saida


def _saida(db: Session, r: RoteiroAula, e_dono: bool) -> dict:
    return {
        "id": r.id,
        "titulo": r.titulo,
        "descricao": r.descricao or "",
        "serie_uid": r.serie_uid,
        "e_dono": e_dono,
        "passos": list(r.passos) if e_dono else [_passo_publico(p) for p in r.passos],
        "grupos": _grupos_do_roteiro(db, r.id) if e_dono else [],
        "criado_em": r.criado_em.isoformat() if r.criado_em else None,
        "atualizado_em": r.atualizado_em.isoformat() if r.atualizado_em else None,
    }


def _resumo(passos: list[Passo]) -> str:
    perguntas = sum(1 for p in passos if p.tipo == "pergunta")
    return f"{len(passos)} passos ({perguntas} perguntas)"


# ---------------------------------------------------------------- dono
@router.post("", status_code=201)
@limiter.limit("30/minute")
def criar_aula(
    request: Request,
    dados: RoteiroDados,
    usuario: User = Depends(exigir_perfis(*PERFIS_GRUPOS)),
    db: Session = Depends(get_db),
):
    exame = _exame_da_serie(db, dados.serie_uid, usuario)
    if db.query(RoteiroAula).filter(RoteiroAula.dono_id == usuario.id).count() >= LIMITE_ROTEIROS:
        raise HTTPException(status_code=409, detail=f"Limite de {LIMITE_ROTEIROS} aulas atingido: apague alguma.")
    r = RoteiroAula(dono_id=usuario.id, orthanc_reference_id=exame.id, serie_uid=dados.serie_uid,
                    titulo=dados.titulo, descricao=dados.descricao, passos=[p.model_dump() for p in dados.passos])
    db.add(r)
    db.flush()
    _auditar(db, usuario, "aula_criada", r.id, f"Aula guiada criada: {_resumo(dados.passos)}.")
    db.commit()
    return _saida(db, r, True)


@router.put("/{roteiro_id}")
@limiter.limit("60/minute")
def editar_aula(
    request: Request,
    roteiro_id: int,
    dados: RoteiroEdicao,
    usuario: User = Depends(exigir_perfis(*PERFIS_GRUPOS)),
    db: Session = Depends(get_db),
):
    r = _do_dono(db, roteiro_id, usuario)
    r.titulo = dados.titulo
    r.descricao = dados.descricao
    r.passos = [p.model_dump() for p in dados.passos]
    _auditar(db, usuario, "aula_editada", r.id, f"Aula guiada editada: {_resumo(dados.passos)}.")
    db.commit()
    db.refresh(r)
    return _saida(db, r, True)


@router.delete("/{roteiro_id}", status_code=204)
def apagar_aula(
    roteiro_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_GRUPOS)),
    db: Session = Depends(get_db),
):
    r = _do_dono(db, roteiro_id, usuario)
    db.query(RoteiroAulaGrupo).filter(RoteiroAulaGrupo.roteiro_id == r.id).delete(synchronize_session=False)
    _auditar(db, usuario, "aula_apagada", r.id, "Aula guiada apagada.")
    db.delete(r)
    db.commit()


@router.put("/{roteiro_id}/grupos")
def compartilhar_aula(
    roteiro_id: int,
    dados: GruposDados,
    usuario: User = Depends(exigir_perfis(*PERFIS_GRUPOS)),
    db: Session = Depends(get_db),
):
    r = _do_dono(db, roteiro_id, usuario)
    pedidos = sorted(set(dados.grupos))
    meus = {g for (g,) in db.query(GrupoEnvio.id).filter(GrupoEnvio.dono_id == usuario.id, GrupoEnvio.id.in_(pedidos)).all()} if pedidos else set()
    if set(pedidos) - meus:
        raise HTTPException(status_code=404, detail="Grupo não encontrado (só os seus grupos).")
    db.query(RoteiroAulaGrupo).filter(RoteiroAulaGrupo.roteiro_id == r.id).delete(synchronize_session=False)
    for g in pedidos:
        db.add(RoteiroAulaGrupo(roteiro_id=r.id, grupo_id=g))
    _auditar(db, usuario, "aula_compartilhada", r.id, f"Aula guiada compartilhada com {len(pedidos)} grupo(s).")
    db.commit()
    return {"grupos": pedidos}


# ---------------------------------------------------------------- dono e participantes
@router.get("")
def listar_aulas(
    serie: str = Query(..., min_length=3, max_length=64),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    minhas = (db.query(RoteiroAula).filter(RoteiroAula.dono_id == usuario.id, RoteiroAula.serie_uid == serie)
              .order_by(RoteiroAula.atualizado_em.desc()).all())
    compartilhadas = (
        db.query(RoteiroAula)
        .join(RoteiroAulaGrupo, RoteiroAulaGrupo.roteiro_id == RoteiroAula.id)
        .join(GrupoEnvio, GrupoEnvio.id == RoteiroAulaGrupo.grupo_id)
        .join(GrupoEnvioMembro, GrupoEnvioMembro.grupo_id == RoteiroAulaGrupo.grupo_id)
        .filter(RoteiroAula.serie_uid == serie, RoteiroAula.dono_id != usuario.id,
                GrupoEnvio.dono_id == RoteiroAula.dono_id, GrupoEnvioMembro.usuario_id == usuario.id)
        .distinct().order_by(RoteiroAula.id).all()
    )
    if compartilhadas:
        try:
            _exame_da_serie(db, serie, usuario)  # so mostra se a pessoa pode abrir o exame
        except HTTPException:
            compartilhadas = []
    return {
        "minhas": [_saida(db, r, True) for r in minhas],
        "compartilhadas": [_saida(db, r, False) for r in compartilhadas],
    }


def _turmas_do_roteiro(db: Session, roteiro_id: int) -> list[dict]:
    """as turmas (grupos) com que a aula foi compartilhada, com o nome de cada."""
    linhas = (
        db.query(GrupoEnvio.id, GrupoEnvio.nome)
        .join(RoteiroAulaGrupo, RoteiroAulaGrupo.grupo_id == GrupoEnvio.id)
        .filter(RoteiroAulaGrupo.roteiro_id == roteiro_id)
        .order_by(GrupoEnvio.nome).all()
    )
    return [{"id": gid, "nome": nome} for (gid, nome) in linhas]


# IMPORTANTE: esta rota ("/minhas") vem ANTES de "/{roteiro_id}" para o
# FastAPI nao tentar ler "minhas" como um numero de aula.
@router.get("/minhas")
def minhas_aulas(usuario: User = Depends(exigir_perfis(*PERFIS_GRUPOS)), db: Session = Depends(get_db)):
    """Pagina "Minhas aulas" (item 8.3): TODAS as aulas do usuario (qualquer
    exame), com data (criado_em), turmas (grupos) e descricao - para listar e
    gerenciar fora da Estacao. Nao traz os passos (so o resumo)."""
    roteiros = (
        db.query(RoteiroAula).filter(RoteiroAula.dono_id == usuario.id)
        .order_by(RoteiroAula.criado_em.desc()).all()
    )
    return {
        "aulas": [
            {
                "id": r.id,
                "titulo": r.titulo,
                "descricao": r.descricao or "",
                "serie_uid": r.serie_uid,
                "criado_em": r.criado_em.isoformat() if r.criado_em else None,
                "atualizado_em": r.atualizado_em.isoformat() if r.atualizado_em else None,
                "turmas": _turmas_do_roteiro(db, r.id),
                "total_passos": len(r.passos or []),
                "total_perguntas": sum(1 for p in (r.passos or []) if isinstance(p, dict) and p.get("tipo") == "pergunta"),
            }
            for r in roteiros
        ]
    }


@router.get("/{roteiro_id}")
def ver_aula(roteiro_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    r, e_dono = _roteiro_visivel(db, roteiro_id, usuario)
    return _saida(db, r, e_dono)


@router.post("/{roteiro_id}/passos/{numero}/responder")
@limiter.limit("60/minute")
def responder_pergunta(
    request: Request,
    roteiro_id: int,
    numero: int,
    dados: Resposta,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Corrige NA HORA: distancia do clique ao ponto certo <= raio. Decisao do
    Luciano (05/12/2026): nada desta resposta e guardado nem auditado."""
    r, _ = _roteiro_visivel(db, roteiro_id, usuario)
    if numero < 1 or numero > len(r.passos) or r.passos[numero - 1].get("tipo") != "pergunta":
        raise HTTPException(status_code=404, detail="Pergunta não encontrada.")
    p = r.passos[numero - 1]
    # Fase A/B (08/12/2026): a correcao NAO revela a resposta - so se acertou. A
    # marcacao certa (geometria) so aparece quando o aluno finaliza (/gabarito).
    return {"acerto": _acertou(dados.ponto, p)}


@router.get("/{roteiro_id}/gabarito")
def gabarito(roteiro_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """As respostas certas, para a tela REVELAR so quando o aluno finaliza a
    atividade (Fase A, 08/12/2026). Mesma visibilidade das demais rotas (dono ou
    participante do grupo); nada e guardado. Esconder a resposta e pedagogico,
    nao segredo forte - a correcao ja dependia da confianca no cliente."""
    r, _ = _roteiro_visivel(db, roteiro_id, usuario)
    perguntas = [
        {"numero": i + 1, "resposta": p.get("resposta", ""), "alvo": p.get("alvo"),
         "raio_mm": p.get("raio_mm", 5.0), "raio_b_mm": p.get("raio_b_mm", p.get("raio_mm", 5.0)),
         "forma": p.get("forma", "circulo"), "metodo": p.get("metodo", "centro"),
         "plano_lesao": p.get("plano_lesao"), "normal": p.get("normal"), "cima": p.get("cima"),
         "seta_cauda": p.get("seta_cauda"), "corte_inicio": p.get("corte_inicio"),
         "corte_fim": p.get("corte_fim"), "caixa_min": p.get("caixa_min"), "caixa_max": p.get("caixa_max"),
         "descritor": p.get("descritor", ""), "estrutura": p.get("estrutura", "")}
        for i, p in enumerate(r.passos)
        if p.get("tipo") == "pergunta"
    ]
    return {"perguntas": perguntas}
