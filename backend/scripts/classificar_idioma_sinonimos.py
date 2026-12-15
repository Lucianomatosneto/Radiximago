"""
Preenche o IDIOMA dos sinonimos antigos do vocabulario (07/12/2026).

Pedido do Luciano: no site em portugues aparecem so os sinonimos em
portugues; em ingles, so os em ingles; e assim por diante. A carga do VTRI
(29/11/2026) guardou sinonimos em pt, en e es na mesma lista, sem dizer o
idioma; a migracao d8f0b2c4e6a8 criou a coluna `idioma` (vazia = portugues).

Como o idioma e descoberto (nesta ordem, so para sinonimos SEM idioma):
1. o arquivo do VTRI, se existir (cada sinonimo vem com o idioma);
2. o nome do proprio termo em en/es/fr (vocabulario_rotulo);
3. os nomes e os termos de entrada do descritor do DeCS ligado ao termo;
4. o texto igual a um termo de QUALQUER descritor do DeCS (num idioma so).
(3 e 4: so leitura; nenhum texto do DeCS e copiado - so o idioma e anotado.)
Se o texto existe igual em portugues e em outro idioma, fica portugues.
O que nao for descoberto continua vazio (= portugues) e aparece no relatorio.

- NUNCA troca um idioma ja preenchido (por exemplo, escolhido na tela);
- NUNCA apaga nem muda o texto de um sinonimo;
- e IDEMPOTENTE: rodar de novo nao muda nada;
- grava na auditoria uma linha "vocabulario_sinonimos_idioma" com as contagens.

Uso (PowerShell, na pasta do Radix, com o Docker ligado):
  1) SIMULAR (nao grava nada - so mostra o relatorio):
       docker compose exec radix-api python scripts/classificar_idioma_sinonimos.py
  2) APLICAR (grava):
       docker compose exec radix-api python scripts/classificar_idioma_sinonimos.py --aplicar
  Outro arquivo do VTRI: --arquivo CAMINHO
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.modules.audit_logs import AuditLog  # noqa: E402
from app.modules.terminologia.importacao import edicao_ativa  # noqa: E402
from app.modules.terminologia.modelo import Conceito, Descritor, DescritorTexto, Termo  # noqa: E402
# 07/12/2026: carregar o modelo de usuarios - a auditoria aponta para "users"
# e, sem ele, o SQLAlchemy nao consegue gravar fora da API (erro NoReferencedTableError)
from app.modules.users import User  # noqa: E402, F401
from app.modules.vocabulario import SinonimoTermo, normalizar  # noqa: E402
from app.modules.vocabulario_ligacao import VocabularioMapeamento, VocabularioRotulo  # noqa: E402

SIGLA = "DeCS"  # os testes trocam por uma fonte inventada
ACAO_AUDITORIA = "vocabulario_sinonimos_idioma"
IDIOMAS = ("pt", "en", "es", "fr")
NOME_VTRI = "vtri_carga_provisoria_0.1.0.json"
BACKEND = Path(__file__).resolve().parents[1]
CAMINHOS_VTRI = (BACKEND / "docs" / "vtri" / NOME_VTRI, BACKEND.parent / "docs" / "vtri" / NOME_VTRI)


def _idioma(valor: str | None) -> str | None:
    """'es-ES' -> 'es'; o que nao for um dos 4 idiomas do site -> None."""
    if not valor:
        return None
    base = valor.strip().lower()[:2]
    return base if base in IDIOMAS else None


@dataclass
class Relatorio:
    sem_idioma: int = 0
    por_idioma: Counter = field(default_factory=Counter)
    por_origem: Counter = field(default_factory=Counter)
    ambiguos: int = 0
    nao_descobertos: list[str] = field(default_factory=list)

    @property
    def classificados(self) -> int:
        return sum(self.por_idioma.values())


def idiomas_do_vtri(caminho: str | None) -> dict[str, set[str]]:
    """texto normalizado -> idiomas em que o VTRI diz que ele aparece."""
    candidatos = [Path(caminho)] if caminho else list(CAMINHOS_VTRI)
    for c in candidatos:
        if not c.is_file():
            continue
        dados = json.loads(c.read_text(encoding="utf-8"))
        itens = dados.get("termos", dados.get("itens")) if isinstance(dados, dict) else dados
        mapa: dict[str, set[str]] = defaultdict(set)
        for item in itens or []:
            for bruto in item.get("sinonimos") or []:
                if isinstance(bruto, dict):
                    idioma = _idioma(bruto.get("idioma"))
                    chave = normalizar(bruto.get("texto") or "")
                    if idioma and chave:
                        mapa[chave].add(idioma)
        print(f"Arquivo do VTRI: {c} ({len(mapa)} sinonimos com idioma)")
        return mapa
    if caminho:
        sys.exit(f"ERRO: arquivo nao encontrado: {caminho}")
    print("Arquivo do VTRI: nao encontrado (segue so com os nomes por idioma e o DeCS)")
    return {}


def idiomas_do_termo(db: Session, termo_ids: set[int]) -> dict[int, dict[str, set[str]]]:
    """termo -> {texto normalizado -> idiomas}, pelos rotulos do Radix e pelo
    descritor do DeCS ligado (nomes + termos de entrada)."""
    mapa: dict[int, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
    for r in db.scalars(select(VocabularioRotulo).where(VocabularioRotulo.termo_id.in_(termo_ids))):
        if _idioma(r.idioma):
            mapa[r.termo_id][normalizar(r.rotulo)].add(_idioma(r.idioma))
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return mapa
    ligacoes = db.execute(select(VocabularioMapeamento.termo_id, VocabularioMapeamento.descritor_ui).where(
        VocabularioMapeamento.edicao_id == edicao.id, VocabularioMapeamento.situacao != "rejeitado",
        VocabularioMapeamento.termo_id.in_(termo_ids))).all()
    termos_do_ui: dict[str, set[int]] = defaultdict(set)
    for termo_id, ui in ligacoes:
        termos_do_ui[ui].add(termo_id)
    if not termos_do_ui:
        return mapa
    uis = list(termos_do_ui)
    for ui, idioma, nome in db.execute(
            select(Descritor.ui, DescritorTexto.idioma, DescritorTexto.nome)
            .join(DescritorTexto, DescritorTexto.descritor_id == Descritor.id)
            .where(Descritor.edicao_id == edicao.id, Descritor.ui.in_(uis))).all():
        if nome and _idioma(idioma):
            for termo_id in termos_do_ui[ui]:
                mapa[termo_id][normalizar(nome)].add(_idioma(idioma))
    for ui, idioma, texto in db.execute(
            select(Descritor.ui, Termo.idioma, Termo.texto)
            .join(Conceito, Conceito.descritor_id == Descritor.id)
            .join(Termo, Termo.conceito_id == Conceito.id)
            .where(Descritor.edicao_id == edicao.id, Descritor.ui.in_(uis))).all():
        if _idioma(idioma):
            for termo_id in termos_do_ui[ui]:
                mapa[termo_id][normalizar(texto)].add(_idioma(idioma))
    return mapa


def idiomas_no_decs(db: Session, chaves: set[str]) -> dict[str, set[str]]:
    """texto normalizado -> idiomas em que ele aparece em algum termo do DeCS
    (a edicao ativa guarda o texto normalizado do mesmo jeito: normalizar())."""
    edicao = edicao_ativa(db, SIGLA)
    mapa: dict[str, set[str]] = defaultdict(set)
    if edicao is None or not chaves:
        return mapa
    lista = sorted(chaves)
    for i in range(0, len(lista), 500):
        for idioma, texto in db.execute(select(Termo.idioma, Termo.texto_normalizado).where(
                Termo.edicao_id == edicao.id, Termo.texto_normalizado.in_(lista[i:i + 500]))).all():
            if _idioma(idioma):
                mapa[texto].add(_idioma(idioma))
    return mapa


def _escolher(idiomas: set[str]) -> str | None:
    """Um idioma so -> ele. Igual em portugues e em outro -> portugues.
    Varios sem portugues (ex.: o mesmo texto em en e es) -> nao decide."""
    if len(idiomas) == 1:
        return next(iter(idiomas))
    if "pt" in idiomas:
        return "pt"
    return None


def classificar(db: Session, aplicar: bool, arquivo: str | None = None, usuario_id: int | None = None) -> Relatorio:
    rel = Relatorio()
    pendentes = list(db.scalars(select(SinonimoTermo).where(SinonimoTermo.idioma.is_(None))
                                .order_by(SinonimoTermo.id)))
    rel.sem_idioma = len(pendentes)
    if not pendentes:
        return rel
    vtri = idiomas_do_vtri(arquivo)
    do_termo = idiomas_do_termo(db, {s.termo_id for s in pendentes})
    no_decs = idiomas_no_decs(db, {s.sinonimo_normalizado or normalizar(s.sinonimo) for s in pendentes})
    try:
        for s in pendentes:
            chave = s.sinonimo_normalizado or normalizar(s.sinonimo)
            escolhido, origem = None, None
            if chave in vtri:
                escolhido, origem = _escolher(vtri[chave]), "vtri"
            if escolhido is None and chave in do_termo.get(s.termo_id, {}):
                escolhido, origem = _escolher(do_termo[s.termo_id][chave]), "nomes_e_decs"
            if escolhido is None and chave in no_decs:
                escolhido, origem = _escolher(no_decs[chave]), "decs_geral"
            if escolhido is None:
                if origem is not None:
                    rel.ambiguos += 1
                rel.nao_descobertos.append(s.sinonimo)
                continue
            s.idioma = escolhido
            rel.por_idioma[escolhido] += 1
            rel.por_origem[origem] += 1
        if aplicar:
            db.add(AuditLog(
                usuario_id=usuario_id, acao=ACAO_AUDITORIA, entidade="sinonimos_termo", entidade_id=None,
                resultado="sucesso",
                detalhes=json.dumps({"sem_idioma": rel.sem_idioma, "classificados": dict(rel.por_idioma),
                                     "origem": dict(rel.por_origem), "nao_descobertos": len(rel.nao_descobertos),
                                     "ambiguos": rel.ambiguos}, ensure_ascii=False)[:500],
            ))
            db.commit()
        else:
            db.rollback()
    except Exception:
        db.rollback()
        raise
    return rel


def imprimir(rel: Relatorio, aplicar: bool) -> None:
    print()
    print("=== Idioma dos sinonimos ===")
    print(f"Modo: {'APLICAR (gravado)' if aplicar else 'SIMULACAO (nada foi gravado)'}")
    print(f"Sinonimos sem idioma: {rel.sem_idioma}")
    print(f"Idioma descoberto:    {rel.classificados}  "
          + "  ".join(f"{i}={rel.por_idioma.get(i, 0)}" for i in IDIOMAS))
    print(f"  pelo arquivo VTRI:  {rel.por_origem.get('vtri', 0)}")
    print(f"  pelos nomes / DeCS: {rel.por_origem.get('nomes_e_decs', 0)}")
    print(f"  por outro descritor do DeCS: {rel.por_origem.get('decs_geral', 0)}")
    print(f"Nao descobertos:      {len(rel.nao_descobertos)} (continuam como portugues)"
          + (f", dos quais {rel.ambiguos} existem em mais de um idioma" if rel.ambiguos else ""))
    for texto in rel.nao_descobertos[:15]:
        print(f"   - {texto}")
    if len(rel.nao_descobertos) > 15:
        print(f"   ... e mais {len(rel.nao_descobertos) - 15}")
    if not aplicar and rel.classificados:
        print("\nPara gravar, rode de novo com --aplicar")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--aplicar", action="store_true", help="grava (sem isto, so simula)")
    parser.add_argument("--arquivo", help="caminho do JSON do VTRI (opcional)")
    args = parser.parse_args()

    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        imprimir(classificar(db, args.aplicar, args.arquivo), args.aplicar)
    finally:
        db.close()


if __name__ == "__main__":
    main()
