"""
DeCS 2026 - fase F1: carga no esquema "terminologia" (06/12/2026).
Roda no banco de TESTE (scripts/rodar_testes.py), com dados inventados e uma
fonte com sigla aleatoria (nunca toca no DeCS de verdade).

Cobre os requisitos do plano:
- tudo numa transacao: com erro, nada fica gravado (rollback);
- idempotencia: a mesma edicao nao entra duas vezes;
- a ligacao entre idiomas e pelo CODIGO (o termo pt cai no mesmo conceito do en);
- a edicao so e usada depois de ativada; ativar outra arquiva a anterior;
- seguranca: fora do importador o esquema e SOMENTE LEITURA (gatilho);
- auditoria: carga e ativacao gravam linha com contagens (sem conteudo do DeCS);
- nenhuma rota da API expoe a terminologia (licenca: proteger contra copia).
"""

import json
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError

from app.main import app
from app.modules.audit_logs import AuditLog
from app.modules.terminologia.importacao import (ACAO_ATIVACAO, ACAO_IMPORTACAO, MARCA_IMPORTADOR, ErroImportacao,
                                                 MetadadosEdicao, aplicar, ativar, localizar_arquivos)
from app.modules.terminologia.modelo import (ArquivoImportado, Conceito, Descritor, DescritorArvore,
                                             DescritorTexto, Edicao, Fonte, NotaEscopo, RelacaoConceito, Termo)
from app.modules.vocabulario import normalizar

PASTA = Path(__file__).parent / "dados" / "terminologia"


@pytest.fixture()
def sigla(db):
    """Fonte inventada, unica por teste; no fim apaga tudo o que foi criado."""
    valor = f"T{uuid.uuid4().hex[:12]}"
    ultimo_log = db.query(AuditLog.id).order_by(AuditLog.id.desc()).limit(1).scalar() or 0
    yield valor
    db.rollback()
    db.execute(text(MARCA_IMPORTADOR))
    fonte_id = db.scalar(select(Fonte.id).where(Fonte.sigla == valor))
    if fonte_id:
        db.query(Edicao).filter(Edicao.fonte_id == fonte_id).delete(synchronize_session=False)
        db.query(Fonte).filter(Fonte.id == fonte_id).delete(synchronize_session=False)
    # auditoria protegida contra apagamento: so a limpeza dos testes desliga o gatilho
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.query(AuditLog).filter(AuditLog.acao.in_([ACAO_IMPORTACAO, ACAO_ATIVACAO]),
                              AuditLog.id > ultimo_log).delete(synchronize_session=False)
    db.commit()


def _carregar(db, sigla, versao="2026", normalizador=normalizar):
    return aplicar(db, localizar_arquivos(PASTA), MetadadosEdicao(sigla=sigla, versao=versao), normalizador,
                   "teste-automatico")


def _edicao(db, sigla, versao="2026"):
    db.expire_all()
    return db.scalar(select(Edicao).join(Fonte).where(Fonte.sigla == sigla, Edicao.versao == versao))


def _contar(db, modelo, edicao_id):
    if modelo is Descritor:
        return db.scalar(select(func.count()).select_from(Descritor).where(Descritor.edicao_id == edicao_id))
    if modelo is Conceito:
        return db.scalar(select(func.count()).select_from(Conceito).join(Descritor)
                         .where(Descritor.edicao_id == edicao_id))
    return db.scalar(select(func.count()).select_from(Termo).where(Termo.edicao_id == edicao_id))


def test_carga_grava_a_edicao_como_importando(db, sigla):
    r = _carregar(db, sigla)
    edicao = _edicao(db, sigla)
    assert edicao.situacao == "importando" and edicao.referencia_licenca == "BIR-DIR-317/26"
    assert (r["descritores"], r["conceitos"], r["termos"]) == (4, 6, 21)
    assert (_contar(db, Descritor, edicao.id), _contar(db, Conceito, edicao.id), _contar(db, Termo, edicao.id)) == (4, 6, 21)
    arquivos = db.scalars(select(ArquivoImportado.idioma)).all()
    assert {"en", "pt", "es-ES"} <= set(arquivos)
    assert all(len(a.sha256) == 64 for a in db.scalars(select(ArquivoImportado)))


def test_portugues_e_ingles_ficam_no_mesmo_conceito_pelo_codigo(db, sigla):
    _carregar(db, sigla)
    edicao = _edicao(db, sigla)
    def conceito_de(texto, idioma):
        return db.scalar(select(Conceito.ui).join(Termo, Termo.conceito_id == Conceito.id)
                         .where(Termo.edicao_id == edicao.id, Termo.idioma == idioma, Termo.texto == texto))
    assert conceito_de("Lesão Dentária Fictícia", "pt") == conceito_de("Fictional Tooth Lesion", "en") == "M900001"
    origem_latino = db.scalar(select(Termo.origem).where(Termo.edicao_id == edicao.id, Termo.idioma == "pt",
                                                         Termo.texto == "Lesio fictitia latina"))
    assert origem_latino == "bireme"  # termo sem codigo, diferente do ingles: e do arquivo pt
    # o ingles com codigo T... NAO foi repetido como se fosse portugues
    assert db.scalar(select(func.count()).select_from(Termo).where(
        Termo.edicao_id == edicao.id, Termo.idioma == "pt", Termo.texto == "Fictional Tooth Lesion")) == 0
    descritor = db.scalar(select(Descritor).where(Descritor.edicao_id == edicao.id, Descritor.ui == "D900002"))
    assert sorted(db.scalars(select(DescritorArvore.numero).where(DescritorArvore.descritor_id == descritor.id))) == [
        "Z01.200", "Z02.100"]
    nome_pt = db.scalar(select(DescritorTexto.nome).join(Descritor).where(
        Descritor.edicao_id == edicao.id, Descritor.ui == "D900001", DescritorTexto.idioma == "pt"))
    assert nome_pt == "Lesão Dentária Fictícia"
    assert db.scalar(select(func.count()).select_from(NotaEscopo).join(Conceito).join(Descritor).where(
        Descritor.edicao_id == edicao.id)) == 3  # en, pt e es-ES do M900001
    assert db.scalar(select(func.count()).select_from(RelacaoConceito).join(Descritor).where(
        Descritor.edicao_id == edicao.id)) == 1  # a mesma relacao nos 3 arquivos entra uma vez


def test_mesma_edicao_nao_entra_duas_vezes(db, sigla):
    _carregar(db, sigla)
    with pytest.raises(ErroImportacao, match="ja foi importada"):
        _carregar(db, sigla)
    edicao = _edicao(db, sigla)
    assert _contar(db, Termo, edicao.id) == 21


def test_erro_no_meio_desfaz_tudo(db, sigla):
    chamadas = {"n": 0}

    def quebra_no_meio(texto):
        chamadas["n"] += 1
        if chamadas["n"] > 9:
            raise RuntimeError("falha simulada")
        return normalizar(texto)

    with pytest.raises(RuntimeError):
        _carregar(db, sigla, normalizador=quebra_no_meio)
    assert _edicao(db, sigla) is None  # nada ficou gravado
    falha = db.scalars(select(AuditLog).where(AuditLog.acao == ACAO_IMPORTACAO, AuditLog.resultado == "falha")
                       .order_by(AuditLog.id.desc())).first()
    assert falha is not None and sigla in json.loads(falha.detalhes)["edicao"]


def test_ativar_e_trocar_de_edicao_arquiva_a_anterior(db, sigla):
    _carregar(db, sigla, "2026")
    ativar(db, sigla, "2026", "teste")
    assert _edicao(db, sigla, "2026").situacao == "ativa"
    with pytest.raises(ErroImportacao, match="ja esta ativa"):
        ativar(db, sigla, "2026", "teste")
    _carregar(db, sigla, "2027")
    assert _edicao(db, sigla, "2027").situacao == "importando"  # a busca segue na 2026
    ativar(db, sigla, "2027", "teste")
    assert _edicao(db, sigla, "2026").situacao == "arquivada"
    assert _edicao(db, sigla, "2027").situacao == "ativa"
    log = db.scalars(select(AuditLog).where(AuditLog.acao == ACAO_ATIVACAO).order_by(AuditLog.id.desc())).first()
    assert json.loads(log.detalhes)["arquivadas"] == ["2026"]


def test_nao_ativa_edicao_que_nao_existe(db, sigla):
    with pytest.raises(ErroImportacao, match="nao encontrada"):
        ativar(db, sigla, "1999", "teste")


@pytest.mark.parametrize("comando", [
    "INSERT INTO terminologia.fonte (sigla, nome, detentor, aviso_copyright) VALUES ('X', 'x', 'x', 'x')",
    "UPDATE terminologia.termo SET texto = 'alterado'",
    "DELETE FROM terminologia.descritor",
    "TRUNCATE terminologia.nota_escopo",
])
def test_fora_do_importador_o_esquema_e_somente_leitura(db, sigla, comando):
    with pytest.raises(DBAPIError, match="somente leitura"):
        db.execute(text(comando))
    db.rollback()


def test_auditoria_da_carga_tem_contagens_e_nao_tem_termos(db, sigla):
    _carregar(db, sigla)
    log = db.scalars(select(AuditLog).where(AuditLog.acao == ACAO_IMPORTACAO, AuditLog.resultado == "sucesso")
                     .order_by(AuditLog.id.desc())).first()
    assert json.loads(log.detalhes)["termos"] == 21
    assert "Fictional" not in log.detalhes and "Fictícia" not in log.detalhes


def test_nenhuma_rota_da_api_expoe_a_terminologia():
    caminhos = [getattr(rota, "path", "") for rota in app.routes]
    assert not [c for c in caminhos if "terminolog" in c.lower() or "decs" in c.lower()]


def test_script_de_linha_de_comando_grava_e_ativa(db, sigla):
    """Roda o script de verdade, fora do app (como o administrador roda no
    PowerShell). Pegou um erro real: sem importar "users", a auditoria nao
    gravava e a carga inteira era desfeita no fim."""
    backend = Path(__file__).resolve().parents[1]
    base = [sys.executable, "scripts/importar_terminologia.py", "--pasta", str(PASTA), "--sigla", sigla]
    simulacao = subprocess.run(base, cwd=backend, capture_output=True, text=True, timeout=120)
    assert simulacao.returncode == 0 and "Nada foi gravado" in simulacao.stdout
    assert _edicao(db, sigla) is None
    sem_backup = subprocess.run([*base, "--aplicar"], cwd=backend, capture_output=True, text=True, timeout=120)
    assert sem_backup.returncode == 2 and "RECUSADO" in sem_backup.stdout
    gravar = subprocess.run([*base, "--aplicar", "--backup-feito"], cwd=backend, capture_output=True, text=True,
                            timeout=120)
    assert gravar.returncode == 0, gravar.stdout + gravar.stderr
    assert _edicao(db, sigla).situacao == "importando"
    ativacao = subprocess.run([*base, "--ativar"], cwd=backend, capture_output=True, text=True, timeout=120)
    assert ativacao.returncode == 0, ativacao.stdout + ativacao.stderr
    assert _edicao(db, sigla).situacao == "ativa"
