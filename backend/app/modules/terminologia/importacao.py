"""
Importacao de uma edicao do DeCS para o esquema "terminologia".

Tres operacoes, sempre nesta ordem (docs/TERMINOLOGIAS.md):

1. simular()  - le os XML e mostra as contagens. NAO usa o banco.
2. aplicar()  - grava a edicao numa UNICA transacao: ou entra tudo, ou nada.
                A edicao nasce "importando" (a busca nao a usa ainda).
3. ativar()   - depois de conferir as contagens, a edicao vira "ativa"; a
                ativa anterior (se houver) vira "arquivada" (nada e apagado).

Regras que valem nas tres:
- o ingles entra SO do arquivo ingles; dos outros arquivos so entram os
  termos do proprio idioma (leitor_decs.PREFIXOS_DO_IDIOMA);
- dentro do mesmo conceito e idioma, um texto aparece uma vez so (comparado
  ja normalizado: sem acento, minusculas). As repeticoes sao CONTADAS;
- a equivalencia entre idiomas e SEMPRE pelo codigo (descritor/conceito),
  nunca pela palavra;
- nada de conteudo do DeCS vai para a auditoria: so contagens.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path

from sqlalchemy import insert, select, text, update
from sqlalchemy.dialects.postgresql import insert as insert_pg
from sqlalchemy.orm import Session

from app.modules.terminologia.leitor_decs import (IDIOMAS, ConceitoLido, DescritorLido, Ocorrencias, TermoLido,
                                                  idioma_do_arquivo, ler_descritores, nome_reconhecido)
from app.modules.terminologia.modelo import (ArquivoImportado, Conceito, Descritor, DescritorArvore, DescritorTexto,
                                             Edicao, Fonte, Importacao, NotaEscopo, RelacaoConceito, Termo)

# Sem esta marca (valida so dentro da transacao do importador), os gatilhos
# do esquema recusam qualquer escrita - ver migracao a2c4e6f8b0d1.
MARCA_IMPORTADOR = "SET LOCAL radix.terminologia_importador = 'sim'"
ACAO_IMPORTACAO = "terminologia_importacao"
ACAO_ATIVACAO = "terminologia_edicao_ativada"
LOTE = 1000  # descritores por ida ao banco

Normalizador = Callable[[str], str]


@dataclass(frozen=True)
class MetadadosEdicao:
    sigla: str = "DeCS"
    nome: str = "Descritores em Ciências da Saúde"
    detentor: str = "BIREME/OPAS/OMS"
    versao: str = "2026"
    referencia_licenca: str | None = "BIR-DIR-317/26"
    data_licenca: date | None = date(2026, 11, 30)
    vencimento_licenca: date | None = None
    url_oficial: str | None = "https://decs.bvsalud.org"

    @property
    def aviso_copyright(self) -> str:
        return (f"{self.sigla} {self.versao} – {self.detentor}. Inclui o MeSH® da U.S. National Library of "
                "Medicine. Uso licenciado somente no Rádix Imago, para ensino e pesquisa.")


class ErroImportacao(RuntimeError):
    """Problema que impede a importacao (mensagem em portugues para o usuario)."""


# --------------------------------------------------------------------------
# arquivos
# --------------------------------------------------------------------------

def localizar_arquivos(pasta: str | Path) -> dict[str, Path]:
    """Acha um XML por idioma dentro da pasta (procura nas subpastas)."""
    achados: dict[str, Path] = {}
    for caminho in sorted(Path(pasta).rglob("*.xml")):
        if not nome_reconhecido(caminho):
            continue
        idioma = idioma_do_arquivo(caminho)
        if idioma in achados:
            raise ErroImportacao(f"Dois arquivos para o idioma {idioma}: {achados[idioma].name} e {caminho.name}")
        achados[idioma] = caminho
    if "en" not in achados:
        raise ErroImportacao("Falta o arquivo em ingles (_eng): ele e a base dos codigos e das arvores.")
    return dict(sorted(achados.items(), key=lambda item: IDIOMAS.index(item[0])))


def sha256_do_arquivo(caminho: Path) -> str:
    resumo = hashlib.sha256()
    with open(caminho, "rb") as arquivo:
        for bloco in iter(lambda: arquivo.read(1 << 20), b""):
            resumo.update(bloco)
    return resumo.hexdigest()


# --------------------------------------------------------------------------
# regras comuns a simulacao e a carga
# --------------------------------------------------------------------------

@dataclass
class ContagemIdioma:
    idioma: str
    arquivo: str
    registros: int = 0
    descritores_mesh: int = 0     # codigos D (iguais ao MeSH)
    descritores_decs: int = 0     # codigos DDCS (so do DeCS)
    descritores_outros: int = 0
    conceitos: int = 0
    termos: int = 0
    termos_repetidos: int = 0     # mesmo texto normalizado no mesmo conceito e idioma
    # termo sem TermUI com o mesmo texto de um termo ingles do descritor. FICA (e so
    # contado): no es-ES/fr sao palavras iguais nas duas linguas ("abdomen"); casos
    # de ingles de verdade (ex.: "Diterpenes, Totarane" no pt) sao poucos e vao
    # para a revisao da curadoria (F3)
    termos_sem_codigo_iguais_ao_ingles: int = 0
    termos_sem_texto_util: int = 0
    notas_escopo: int = 0
    anotacoes: int = 0
    preferidos_sem_termo_no_idioma: int = 0
    exemplos_sem_termo_no_idioma: list[str] = field(default_factory=list)
    maior_termo: int = 0
    ocorrencias: Ocorrencias = field(default_factory=Ocorrencias)

    def como_dict(self) -> dict:
        dados = {k: v for k, v in self.__dict__.items() if k != "ocorrencias"}
        o = self.ocorrencias
        dados["deixados_de_fora"] = {
            "ingles_repetido_de_outro_arquivo": o.ingles_repetido,
            "prefixo_inesperado": o.prefixo_inesperado,
            "exemplos_prefixo_inesperado": [list(par) for par in o.exemplos_prefixo_inesperado],
            "termo_vazio": o.termo_vazio,
            "conceito_sem_codigo": o.conceito_sem_codigo,
            "conceito_repetido_no_registro_juntado": o.conceito_repetido_no_registro,
            "descritor_sem_codigo": o.descritor_sem_codigo,
        }
        return dados


def termos_unicos(conceito: ConceitoLido, normalizar: Normalizador, contagem: ContagemIdioma,
                  ingles_do_descritor: frozenset[str] = frozenset()) -> list[tuple[TermoLido, str]]:
    vistos: set[str] = set()
    unicos: list[tuple[TermoLido, str]] = []
    # o termo preferido vem primeiro, para ser ele o guardado quando repetir
    for termo in sorted(conceito.termos, key=lambda t: (not t.preferido_registro, not t.preferido_conceito)):
        normal = normalizar(termo.texto)
        if not normal:
            contagem.termos_sem_texto_util += 1
            continue
        if contagem.idioma != "en" and termo.term_ui is None and normal in ingles_do_descritor:
            contagem.termos_sem_codigo_iguais_ao_ingles += 1
        if normal in vistos:
            contagem.termos_repetidos += 1
            continue
        vistos.add(normal)
        unicos.append((termo, normal))
    return unicos


def _contar_descritor(descritor: DescritorLido, contagem: ContagemIdioma, normalizar: Normalizador,
                      ingles: dict[str, frozenset[str]],
                      ) -> list[tuple[ConceitoLido, list[tuple[TermoLido, str]]]]:
    """Conta e escolhe os termos do descritor. No arquivo ingles, guarda em
    `ingles` os textos normalizados de cada descritor (usados nos outros idiomas)."""
    contagem.registros += 1
    if descritor.ui.startswith("DDCS"):
        contagem.descritores_decs += 1
    elif descritor.ui.startswith("D"):
        contagem.descritores_mesh += 1
    else:
        contagem.descritores_outros += 1
    if descritor.anotacao:
        contagem.anotacoes += 1
    resultado = []
    for conceito in descritor.conceitos:
        contagem.conceitos += 1
        unicos = termos_unicos(conceito, normalizar, contagem, ingles.get(descritor.ui, frozenset()))
        contagem.termos += len(unicos)
        contagem.maior_termo = max([contagem.maior_termo, *(len(t.texto) for t, _ in unicos)])
        if conceito.nota_escopo:
            contagem.notas_escopo += 1
        if conceito.preferido and not unicos:
            contagem.preferidos_sem_termo_no_idioma += 1
            if len(contagem.exemplos_sem_termo_no_idioma) < 10:
                contagem.exemplos_sem_termo_no_idioma.append(descritor.ui)
        resultado.append((conceito, unicos))
    if contagem.idioma == "en":
        ingles[descritor.ui] = frozenset(normal for _, unicos in resultado for _, normal in unicos)
    return resultado


# --------------------------------------------------------------------------
# 1. simulacao (sem banco)
# --------------------------------------------------------------------------

def simular(arquivos: dict[str, Path], normalizar: Normalizador) -> dict:
    """Le tudo e devolve o relatorio. Nao grava nada em lugar nenhum."""
    if "en" not in arquivos:
        raise ErroImportacao("Falta o arquivo em ingles (_eng).")
    por_idioma: dict[str, dict] = {}
    comparacao: dict[str, dict] = {}
    arvores_en: dict[str, tuple[str, ...]] = {}
    conceitos_en: set[tuple[str, str]] = set()
    ingles: dict[str, frozenset[str]] = {}
    conceitos_fora_do_ingles: set[tuple[str, str]] = set()  # uniao: o mesmo conceito em pt e es conta uma vez
    total_termos = 0
    for idioma, caminho in arquivos.items():
        contagem = ContagemIdioma(idioma=idioma, arquivo=caminho.name)
        uis: set[str] = set()
        arvores_diferentes = 0
        conceitos_novos = 0
        for descritor in ler_descritores(caminho, contagem.ocorrencias, idioma):
            uis.add(descritor.ui)
            for conceito, _ in _contar_descritor(descritor, contagem, normalizar, ingles):
                chave = (descritor.ui, conceito.ui)
                if idioma == "en":
                    conceitos_en.add(chave)
                elif chave not in conceitos_en:
                    conceitos_novos += 1
                    conceitos_fora_do_ingles.add(chave)
            if idioma == "en":
                arvores_en[descritor.ui] = descritor.arvores
            elif descritor.ui in arvores_en and descritor.arvores != arvores_en[descritor.ui]:
                arvores_diferentes += 1
        por_idioma[idioma] = contagem.como_dict()
        total_termos += contagem.termos
        if idioma != "en":
            faltam = sorted(set(arvores_en) - uis)
            sobram = sorted(uis - set(arvores_en))
            comparacao[idioma] = {
                "descritores_do_ingles_que_faltam": len(faltam),
                "exemplos_que_faltam": faltam[:10],
                "descritores_que_nao_estao_no_ingles": len(sobram),
                "exemplos_que_sobram": sobram[:10],
                "descritores_com_arvore_diferente_do_ingles": arvores_diferentes,
                "conceitos_que_nao_estao_no_ingles": conceitos_novos,
            }
    return {
        "modo": "simulacao (nada foi gravado)",
        "gerado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "arquivos": {idioma: caminho.name for idioma, caminho in arquivos.items()},
        "por_idioma": por_idioma,
        "comparacao_com_o_ingles": comparacao,
        "a_gravar": {
            "descritores": len(arvores_en) + sum(c["descritores_que_nao_estao_no_ingles"] for c in comparacao.values()),
            "conceitos": len(conceitos_en) + len(conceitos_fora_do_ingles),
            "termos": total_termos,
        },
    }


# --------------------------------------------------------------------------
# 2. carga (--aplicar)
# --------------------------------------------------------------------------

@dataclass
class _Mapas:
    descritor: dict[str, int] = field(default_factory=dict)              # ui -> id
    conceito: dict[tuple[str, str], int] = field(default_factory=dict)   # (descritor_ui, conceito_ui) -> id
    ingles: dict[str, frozenset[str]] = field(default_factory=dict)      # descritor_ui -> textos en


def _gravar_lote(db: Session, edicao_id: int, idioma: str, lote: list[DescritorLido], mapas: _Mapas,
                 normalizar: Normalizador, contagem: ContagemIdioma) -> None:
    preparados = [(d, _contar_descritor(d, contagem, normalizar, mapas.ingles)) for d in lote]

    novos = [d for d, _ in preparados if d.ui not in mapas.descritor]
    if novos:
        linhas = db.execute(
            insert(Descritor).returning(Descritor.id, Descritor.ui),
            [{"edicao_id": edicao_id, "ui": d.ui, "classe": d.classe,
              "data_criacao": d.data_criacao, "data_revisao": d.data_revisao} for d in novos],
        ).all()
        mapas.descritor.update({ui: id_ for id_, ui in linhas})
        arvores = [{"descritor_id": mapas.descritor[d.ui], "numero": n} for d in novos for n in d.arvores]
        if arvores:
            db.execute(insert(DescritorArvore), arvores)

    textos = [{"descritor_id": mapas.descritor[d.ui], "idioma": idioma, "nome": d.nome, "anotacao": d.anotacao}
              for d, _ in preparados if d.nome or d.anotacao]
    if textos:
        db.execute(insert(DescritorTexto), textos)

    conceitos_novos = []
    for d, conceitos in preparados:
        for conceito, _ in conceitos:
            chave = (d.ui, conceito.ui)
            if chave not in mapas.conceito:
                mapas.conceito[chave] = -1  # reservado; o id vem do RETURNING
                conceitos_novos.append({"descritor_id": mapas.descritor[d.ui], "ui": conceito.ui,
                                        "preferido": conceito.preferido, "_descritor_ui": d.ui})
    if conceitos_novos:
        por_id = {linha["descritor_id"]: linha["_descritor_ui"] for linha in conceitos_novos}
        linhas = db.execute(
            insert(Conceito).returning(Conceito.id, Conceito.descritor_id, Conceito.ui),
            [{k: v for k, v in linha.items() if not k.startswith("_")} for linha in conceitos_novos],
        ).all()
        for id_, descritor_id, ui in linhas:
            mapas.conceito[(por_id[descritor_id], ui)] = id_

    termos, notas, relacoes = [], [], []
    for d, conceitos in preparados:
        for conceito, unicos in conceitos:
            conceito_id = mapas.conceito[(d.ui, conceito.ui)]
            termos.extend({
                "edicao_id": edicao_id, "conceito_id": conceito_id, "idioma": idioma, "texto": t.texto,
                "texto_normalizado": normal, "term_ui": t.term_ui, "preferido_conceito": t.preferido_conceito,
                "preferido_registro": t.preferido_registro, "permutado": t.permutado, "origem": t.origem,
            } for t, normal in unicos)
            if conceito.nota_escopo:
                notas.append({"conceito_id": conceito_id, "idioma": idioma, "texto": conceito.nota_escopo})
            relacoes.extend({"descritor_id": mapas.descritor[d.ui], "tipo": tipo, "conceito_de_ui": de,
                             "conceito_para_ui": para} for tipo, de, para in conceito.relacoes)
    if termos:
        db.execute(insert(Termo), termos)
    if notas:
        db.execute(insert(NotaEscopo), notas)
    if relacoes:
        unicas = list({tuple(r.values()): r for r in relacoes}.values())
        db.execute(insert_pg(RelacaoConceito).on_conflict_do_nothing(), unicas)


def _registrar_auditoria_terminologia(db: Session, *, acao: str, resultado: str, entidade_id: int | None,
                                      detalhes: dict) -> None:
    # import local: a simulacao nao precisa do banco. "users" tambem, porque a
    # auditoria aponta para ele e o script roda sem o app (sem ele, o commit
    # final falhava - achado no teste de carga de 06/12/2026)
    from app.modules.audit_logs import AuditLog
    from app.modules.users import User  # noqa: F401

    db.add(AuditLog(acao=acao, entidade="terminologia_edicao", entidade_id=entidade_id, resultado=resultado,
                    detalhes=json.dumps(detalhes, ensure_ascii=False, default=str)))


def aplicar(db: Session, arquivos: dict[str, Path], metadados: MetadadosEdicao, normalizar: Normalizador,
            executada_por: str, ao_progredir: Callable[[str], None] | None = None) -> dict:
    """Grava a edicao inteira numa transacao. Recusa edicao ja importada."""
    avisar = ao_progredir or (lambda _mensagem: None)
    if "en" not in arquivos:
        raise ErroImportacao("Falta o arquivo em ingles (_eng).")
    try:
        db.execute(text(MARCA_IMPORTADOR))
        fonte = db.scalar(select(Fonte).where(Fonte.sigla == metadados.sigla))
        if fonte is None:
            fonte = Fonte(sigla=metadados.sigla, nome=metadados.nome, detentor=metadados.detentor,
                          aviso_copyright=metadados.aviso_copyright, url_oficial=metadados.url_oficial)
            db.add(fonte)
            db.flush()
        if db.scalar(select(Edicao.id).where(Edicao.fonte_id == fonte.id, Edicao.versao == metadados.versao)):
            raise ErroImportacao(
                f"A edicao {metadados.sigla} {metadados.versao} ja foi importada. Nada foi gravado. "
                "(Para trocar de edicao, importe a nova versao e ative-a.)")
        edicao = Edicao(fonte_id=fonte.id, versao=metadados.versao, referencia_licenca=metadados.referencia_licenca,
                        data_licenca=metadados.data_licenca, vencimento_licenca=metadados.vencimento_licenca,
                        situacao="importando")
        db.add(edicao)
        db.flush()
        importacao = Importacao(edicao_id=edicao.id, executada_por=executada_por, situacao="em_andamento")
        db.add(importacao)
        db.flush()

        mapas = _Mapas()
        contagens: dict[str, dict] = {}
        for idioma, caminho in arquivos.items():
            avisar(f"{idioma}: conferindo o arquivo {caminho.name}")
            resumo_sha = sha256_do_arquivo(caminho)
            contagem = ContagemIdioma(idioma=idioma, arquivo=caminho.name)
            lote: list[DescritorLido] = []
            for descritor in ler_descritores(caminho, contagem.ocorrencias, idioma):
                lote.append(descritor)
                if len(lote) >= LOTE:
                    _gravar_lote(db, edicao.id, idioma, lote, mapas, normalizar, contagem)
                    lote = []
            if lote:
                _gravar_lote(db, edicao.id, idioma, lote, mapas, normalizar, contagem)
            db.add(ArquivoImportado(importacao_id=importacao.id, idioma=idioma, nome_arquivo=caminho.name,
                                    sha256=resumo_sha, bytes=caminho.stat().st_size, registros=contagem.registros))
            contagens[idioma] = contagem.como_dict()
            avisar(f"{idioma}: {contagem.registros} registros, {contagem.termos} termos")

        resumo = {
            "edicao": f"{metadados.sigla} {metadados.versao}",
            "descritores": len(mapas.descritor),
            "conceitos": len(mapas.conceito),
            "termos": sum(c["termos"] for c in contagens.values()),
            "por_idioma": {i: {k: c[k] for k in ("registros", "conceitos", "termos", "termos_repetidos")}
                           for i, c in contagens.items()},
        }
        importacao.situacao = "concluida"
        importacao.concluida_em = datetime.now(timezone.utc)
        importacao.contagens = {"resumo": resumo, "detalhe": contagens}
        _registrar_auditoria_terminologia(db, acao=ACAO_IMPORTACAO, resultado="sucesso", entidade_id=edicao.id,
                                          detalhes=resumo)
        db.commit()
        return {"edicao_id": edicao.id, "importacao_id": importacao.id, **resumo}
    except Exception as erro:
        db.rollback()
        _registrar_auditoria_terminologia(
            db, acao=ACAO_IMPORTACAO, resultado="falha", entidade_id=None,
            detalhes={"edicao": f"{metadados.sigla} {metadados.versao}", "erro": type(erro).__name__,
                     "mensagem": str(erro)[:300]})
        db.commit()
        raise


# --------------------------------------------------------------------------
# 3. ativacao
# --------------------------------------------------------------------------

def ativar(db: Session, sigla: str, versao: str, executada_por: str) -> dict:
    """Torna a edicao a ativa. A ativa anterior vira 'arquivada' (nao e apagada)."""
    try:
        db.execute(text(MARCA_IMPORTADOR))
        edicao = db.scalar(select(Edicao).join(Fonte, Fonte.id == Edicao.fonte_id)
                           .where(Fonte.sigla == sigla, Edicao.versao == versao))
        if edicao is None:
            raise ErroImportacao(f"Edicao {sigla} {versao} nao encontrada.")
        if edicao.situacao == "ativa":
            raise ErroImportacao(f"A edicao {sigla} {versao} ja esta ativa.")
        concluida = db.scalar(select(Importacao.id).where(Importacao.edicao_id == edicao.id,
                                                          Importacao.situacao == "concluida"))
        quantos = db.scalar(select(Descritor.id).where(Descritor.edicao_id == edicao.id).limit(1))
        if not concluida or not quantos:
            raise ErroImportacao(f"A edicao {sigla} {versao} nao tem importacao concluida: nao pode ser ativada.")
        anteriores = db.scalars(select(Edicao.versao).where(Edicao.fonte_id == edicao.fonte_id,
                                                            Edicao.situacao == "ativa")).all()
        db.execute(update(Edicao).where(Edicao.fonte_id == edicao.fonte_id, Edicao.situacao == "ativa")
                   .values(situacao="arquivada"))
        edicao.situacao = "ativa"
        edicao.ativada_em = datetime.now(timezone.utc)
        detalhes = {"edicao": f"{sigla} {versao}", "arquivadas": list(anteriores), "por": executada_por}
        _registrar_auditoria_terminologia(db, acao=ACAO_ATIVACAO, resultado="sucesso", entidade_id=edicao.id,
                                          detalhes=detalhes)
        db.commit()
        return detalhes
    except Exception:
        db.rollback()
        raise


def edicao_ativa(db: Session, sigla: str = "DeCS") -> Edicao | None:
    return db.scalar(select(Edicao).join(Fonte, Fonte.id == Edicao.fonte_id)
                     .where(Fonte.sigla == sigla, Edicao.situacao == "ativa"))
