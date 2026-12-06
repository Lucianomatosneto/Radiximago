"""
Carga PROVISORIA do vocabulario VTRI v0.1.0 no cadastro de Vocabulario
(29/11/2026 - pedido do Luciano). O Radix ainda nao esta no ar; a revisao
completa do VTRI vem depois da licenca DeCS. Por isso esta carga:

- usa SO as tabelas que ja existem (termos_vocabulario e sinonimos_termo) -
  nenhuma tela, model ou migracao foi alterado;
- NUNCA sobrescreve o que um curador escreveu: num termo que ja existe, so
  preenche codigo DeCS, definicao e fonte que estiverem VAZIOS e acrescenta
  os sinonimos que faltam;
- NUNCA apaga nada: o "desfazer" (--desativar) so marca ativo=false nos
  termos que a propria carga criou (lista guardada na auditoria);
- e IDEMPOTENTE: rodar duas vezes da o mesmo resultado (a 2a vez nao cria
  nem altera nada);
- grava na auditoria (audit_logs) uma linha "vocabulario_carga_vtri" com as
  contagens e a lista dos termos criados;
- so carrega termos com NOME EM PORTUGUES (idioma_rotulo = "pt"); ingles e
  espanhol entram como sinonimos deles. Os descritores so em ingles (sem
  traducao ainda) ficam de fora ate a revisao com a licenca DeCS.

Comparacao de textos: sempre com app.modules.vocabulario.normalizar()
(minusculas, sem acento, espacos simples) - "Lesão periapical" e
"lesao  periapical" sao o mesmo termo.

Uso (PowerShell, na pasta do Radix, com o Docker ligado):

  1) SIMULAR (nao altera nada - so mostra o relatorio):
       docker compose exec radix-api python scripts/carregar_vtri_provisorio.py
  2) APLICAR (grava):
       docker compose exec radix-api python scripts/carregar_vtri_provisorio.py --aplicar
  3) DESFAZER (desativa os termos criados pela carga; nao apaga):
       docker compose exec radix-api python scripts/carregar_vtri_provisorio.py --desativar

O arquivo e procurado em backend/docs/vtri/vtri_carga_provisoria_0.1.0.json
(dentro do container: /app/docs/vtri/...). Outro caminho: --arquivo CAMINHO.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy.orm import Session  # noqa: E402

from app.modules.audit_logs import AuditLog  # noqa: E402
from app.modules.vocabulario import CATEGORIAS_TERMO, SinonimoTermo, TermoVocabulario, normalizar  # noqa: E402

ACAO_AUDITORIA = "vocabulario_carga_vtri"
NOME_ARQUIVO = "vtri_carga_provisoria_0.1.0.json"
BACKEND = Path(__file__).resolve().parents[1]
CAMINHOS_PADRAO = (
    BACKEND / "docs" / "vtri" / NOME_ARQUIVO,          # dentro do container: /app/docs/vtri
    BACKEND.parent / "docs" / "vtri" / NOME_ARQUIVO,   # fora do Docker, na raiz do projeto
)

# Limites das colunas existentes (vocabulario.py) - nada e cortado em
# silencio: o que nao cabe e PULADO e aparece no relatorio.
MAX_TERMO = 150
MAX_CODIGO = 30
MAX_FONTE = 300


@dataclass
class Relatorio:
    criados: int = 0
    atualizados: int = 0
    sinonimos: int = 0
    pulados: int = 0
    sem_portugues: int = 0
    ja_existentes_sem_mudanca: int = 0
    ids_criados: list[int] = field(default_factory=list)
    termos_pulados: list[str] = field(default_factory=list)
    sinonimos_pulados: list[str] = field(default_factory=list)

    def contagens(self) -> dict:
        return {
            "criados": self.criados,
            "atualizados": self.atualizados,
            "sinonimos": self.sinonimos,
            "pulados": self.pulados,
            "sem_portugues": self.sem_portugues,
            "sem_mudanca": self.ja_existentes_sem_mudanca,
        }


def ler_arquivo(caminho: str | None) -> list[dict]:
    candidatos = [Path(caminho)] if caminho else list(CAMINHOS_PADRAO)
    for c in candidatos:
        if c.is_file():
            dados = json.loads(c.read_text(encoding="utf-8"))
            itens = dados.get("termos", dados.get("itens")) if isinstance(dados, dict) else dados
            if not isinstance(itens, list):
                sys.exit(f"ERRO: {c} nao tem uma lista de termos.")
            print(f"Arquivo: {c}")
            return itens
    sys.exit("ERRO: arquivo nao encontrado. Procurei em:\n  " + "\n  ".join(str(c) for c in candidatos))


def _texto(valor) -> str:
    return valor.strip() if isinstance(valor, str) else ""


def _texto_sinonimo(valor) -> str:
    """O arquivo do VTRI traz cada sinonimo como objeto
    {"texto": ..., "idioma": ..., "tipo": ..., "status": ...}; aceita
    tambem texto simples. So o texto entra no Radix (a tabela existente
    nao tem idioma/status - esses dados continuam no pacote do VTRI)."""
    if isinstance(valor, dict):
        return _texto(valor.get("texto"))
    return _texto(valor)


def _bool(valor, padrao: bool) -> bool:
    return valor if isinstance(valor, bool) else padrao


def carregar(db: Session, itens: list[dict], aplicar: bool, *, confirmar: bool = True,
             versao: str = "VTRI 0.1.0 (provisoria)") -> Relatorio:
    """Compara o arquivo com o banco e (so com aplicar=True) grava.
    Em simulacao NADA e gravado: tudo e desfeito no fim (rollback).

    confirmar=False (06/12/2026, fase F3 do DeCS): grava na transacao mas NAO
    confirma (commit) - quem chamou acrescenta o resto (ligacoes ao DeCS) e
    confirma tudo junto, ou desfaz tudo junto."""
    rel = Relatorio()

    termos = {t.termo_normalizado: t for t in db.query(TermoVocabulario).all()}
    # sinonimo normalizado -> id do termo dono
    dono_sinonimo = {s.sinonimo_normalizado: s.termo_id for s in db.query(SinonimoTermo).all()}
    nome_por_id = {t.id: t.termo for t in termos.values()}

    try:
        for item in itens:
            nome = _texto(item.get("termo"))
            chave = normalizar(nome)
            if not chave:
                rel.pulados += 1
                rel.termos_pulados.append(f"(sem nome) {json.dumps(item, ensure_ascii=False)[:80]}")
                continue
            # 29/11/2026 (Luciano): so entram termos com NOME EM PORTUGUES - o
            # curador so ve opcoes em portugues; ingles e espanhol entram como
            # SINONIMOS deles. Termo so com nome em ingles (descritor MeSH sem
            # traducao, aguardando a licenca DeCS) fica de fora por enquanto.
            idioma = _texto(item.get("idioma_rotulo")).lower()
            if idioma and idioma != "pt":
                rel.sem_portugues += 1
                continue
            if len(nome) > MAX_TERMO:
                rel.pulados += 1
                rel.termos_pulados.append(f"{nome[:60]}... (passa de {MAX_TERMO} letras)")
                continue
            codigo = _texto(item.get("codigo_decs"))
            if len(codigo) > MAX_CODIGO:
                codigo = ""  # o termo entra, sem o codigo; aparece no relatorio
                rel.termos_pulados.append(f"{nome}: codigo_decs grande demais, ignorado")
            definicao = _texto(item.get("definicao"))
            fonte = _texto(item.get("definicao_fonte"))[:MAX_FONTE] if definicao else ""

            termo = termos.get(chave)
            if termo is None and chave in dono_sinonimo:
                # o nome ja e SINONIMO de outro termo: criar duplicaria o conceito
                rel.pulados += 1
                rel.termos_pulados.append(f"{nome} (ja e sinonimo de '{nome_por_id.get(dono_sinonimo[chave], '?')}')")
                continue

            if termo is None:
                categoria = _texto(item.get("categoria_radix")) or "outro"
                if categoria not in CATEGORIAS_TERMO:
                    categoria = "outro"
                termo = TermoVocabulario(
                    termo=nome,
                    termo_normalizado=chave,
                    categoria=categoria,
                    codigo_decs=codigo or None,
                    definicao=definicao or None,
                    definicao_fonte=(fonte or None) if definicao else None,
                    ativo=_bool(item.get("ativo"), True),
                    na_busca=_bool(item.get("na_busca"), True),
                    nas_curadorias=_bool(item.get("nas_curadorias"), True),
                    criado_por_id=None,
                )
                db.add(termo)
                db.flush()  # gera o id
                termos[chave] = termo
                nome_por_id[termo.id] = termo.termo
                rel.criados += 1
                rel.ids_criados.append(termo.id)
            else:
                mudou = False
                # so preenche o que esta VAZIO - nunca troca texto de curador
                if codigo and not (termo.codigo_decs or "").strip():
                    termo.codigo_decs = codigo
                    mudou = True
                if definicao and not (termo.definicao or "").strip():
                    termo.definicao = definicao
                    if not (termo.definicao_fonte or "").strip():
                        termo.definicao_fonte = fonte or None
                    mudou = True
                if mudou:
                    rel.atualizados += 1
                else:
                    rel.ja_existentes_sem_mudanca += 1

            for bruto in item.get("sinonimos") or []:
                sinonimo = _texto_sinonimo(bruto)
                s_chave = normalizar(sinonimo)
                if not s_chave or s_chave == termo.termo_normalizado:
                    continue  # vazio ou igual ao proprio termo
                if len(sinonimo) > MAX_TERMO:
                    rel.sinonimos_pulados.append(f"{sinonimo[:60]}... (de '{termo.termo}': passa de {MAX_TERMO} letras)")
                    continue
                dono = dono_sinonimo.get(s_chave)
                if dono == termo.id:
                    continue  # ja cadastrado neste termo
                if dono is not None:
                    rel.sinonimos_pulados.append(
                        f"{sinonimo} (de '{termo.termo}': ja e sinonimo de '{nome_por_id.get(dono, '?')}')"
                    )
                    continue
                outro = termos.get(s_chave)
                if outro is not None:
                    rel.sinonimos_pulados.append(f"{sinonimo} (de '{termo.termo}': ja e um termo proprio)")
                    continue
                db.add(SinonimoTermo(termo_id=termo.id, sinonimo=sinonimo, sinonimo_normalizado=s_chave))
                dono_sinonimo[s_chave] = termo.id
                rel.sinonimos += 1

        if aplicar:
            db.add(AuditLog(
                usuario_id=None,
                acao=ACAO_AUDITORIA,
                entidade="vocabulario",
                resultado="sucesso",
                detalhes=json.dumps({
                    "modo": "aplicar",
                    "versao": versao,
                    **rel.contagens(),
                    "sinonimos_pulados": len(rel.sinonimos_pulados),
                    "ids_criados": rel.ids_criados,
                }, ensure_ascii=False),
            ))
            if confirmar:
                db.commit()
            else:
                db.flush()
        else:
            db.rollback()
    except Exception:
        db.rollback()
        raise
    return rel


def ids_criados_pela_carga(db: Session) -> set[int]:
    ids: set[int] = set()
    for (detalhes,) in db.query(AuditLog.detalhes).filter(AuditLog.acao == ACAO_AUDITORIA).all():
        try:
            dados = json.loads(detalhes or "{}")
        except ValueError:
            continue
        if dados.get("modo") == "aplicar":
            ids.update(int(i) for i in dados.get("ids_criados") or [])
    return ids


def desativar(db: Session) -> int:
    """Marca ativo=false nos termos criados pela carga (nunca apaga). Termo
    que um curador assumiu depois (criado_por_id preenchido) nao e tocado."""
    ids = ids_criados_pela_carga(db)
    if not ids:
        return 0
    termos = (
        db.query(TermoVocabulario)
        .filter(TermoVocabulario.id.in_(ids), TermoVocabulario.criado_por_id.is_(None), TermoVocabulario.ativo.is_(True))
        .all()
    )
    for t in termos:
        t.ativo = False
    db.add(AuditLog(
        usuario_id=None, acao=ACAO_AUDITORIA, entidade="vocabulario", resultado="sucesso",
        detalhes=json.dumps({"modo": "desativar", "desativados": len(termos)}, ensure_ascii=False),
    ))
    db.commit()
    return len(termos)


def imprimir(rel: Relatorio, aplicar: bool) -> None:
    print(f"Termos novos (criados): {rel.criados}")
    print(f"Termos que ja existiam e foram completados (codigo/definicao vazios): {rel.atualizados}")
    print(f"Termos que ja existiam, sem mudanca: {rel.ja_existentes_sem_mudanca}")
    print(f"Sinonimos acrescentados: {rel.sinonimos}")
    print(f"Termos deixados de fora por nao terem nome em portugues (aguardam DeCS): {rel.sem_portugues}")
    print(f"Termos pulados: {rel.pulados}")
    for linha in rel.termos_pulados:
        print(f"   - {linha}")
    print(f"Sinonimos pulados (ja usados por outro termo): {len(rel.sinonimos_pulados)}")
    for linha in rel.sinonimos_pulados:
        print(f"   - {linha}")
    if not aplicar:
        print("SIMULACAO: nada foi alterado. Para gravar, rode de novo com --aplicar.")
    else:
        print("Gravado. Registro na Auditoria: 'Carga do vocabulário VTRI'.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Carga provisoria do VTRI 0.1.0 no Vocabulario")
    parser.add_argument("--aplicar", action="store_true", help="grava (sem isto e so simulacao)")
    parser.add_argument("--desativar", action="store_true", help="desativa os termos criados pela carga")
    parser.add_argument("--arquivo", help="caminho do JSON (padrao: docs/vtri/" + NOME_ARQUIVO + ")")
    args = parser.parse_args()

    import app.main  # noqa: F401 - carrega TODAS as tabelas do sistema
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        print("=" * 60)
        if args.desativar:
            print("VTRI - DESATIVANDO os termos criados pela carga (nada e apagado)")
            print("=" * 60)
            print(f"Termos desativados: {desativar(db)}")
            return
        print(f"VTRI 0.1.0 - {'APLICANDO' if args.aplicar else 'SIMULACAO (nada sera alterado)'}")
        print("=" * 60)
        itens = ler_arquivo(args.arquivo)
        print(f"Termos no arquivo: {len(itens)} | sinonimos no arquivo: {sum(len(i.get('sinonimos') or []) for i in itens)}")
        imprimir(carregar(db, itens, aplicar=args.aplicar), args.aplicar)
    finally:
        db.close()


if __name__ == "__main__":
    main()
