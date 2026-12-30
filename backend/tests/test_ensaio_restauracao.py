"""
Ensaio de restauracao do backup (scripts/testar-restauracao.sh).

Restaura DE VERDADE uma copia do banco de teste num PostgreSQL temporario e
confere que o ensaio aprova a copia boa, reprova a ruim e nao mexe no servidor
de onde a copia veio.
"""

import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest
from sqlalchemy.engine import make_url

from app.core.config import settings

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "testar-restauracao.sh"
PROGRAMAS = next(
    (str(p.parent) for p in sorted(Path("/usr/lib/postgresql").glob("*/bin/initdb"), reverse=True)),
    os.path.dirname(shutil.which("initdb") or ""),
)

pytestmark = pytest.mark.skipif(
    not SCRIPT.exists() or not PROGRAMAS, reason="precisa de scripts/ e dos programas do servidor PostgreSQL"
)


ORIGEM = "radix_origem_ensaio_teste"


@pytest.fixture
def ambiente(tmp_path):
    """
    O "sistema" do ensaio: banco proprio, so com a estrutura do banco de teste e
    poucas linhas. O banco da suite nao serve de origem: a limpeza dos testes
    desliga as chaves estrangeiras e deixa linhas orfas, que nao restauram.
    """
    url = make_url(settings.DATABASE_URL)
    env = {
        **os.environ,
        "PATH": f"{PROGRAMAS}:{os.environ['PATH']}",
        "BACKUP_PASTA": str(tmp_path),
        "PGHOST": url.host or "localhost",
        "PGPORT": str(url.port or 5432),
        "PGUSER": url.username or "",
        "PGPASSWORD": url.password or "",
        "PGDATABASE": ORIGEM,
    }
    estrutura = subprocess.run(["pg_dump", "--schema-only", url.database], env=env, check=True, capture_output=True, text=True).stdout
    # pg_dump mais novo que o servidor escreve um ajuste que ele nao conhece
    estrutura = estrutura.replace("SET transaction_timeout = 0;", "")
    sql(env, f"DROP DATABASE IF EXISTS {ORIGEM}", banco="postgres")
    sql(env, f"CREATE DATABASE {ORIGEM}", banco="postgres")
    try:
        sql(env, estrutura)
        sql(env, """
            INSERT INTO alembic_version VALUES ('versao_da_copia');
            INSERT INTO users (nome, email, senha_hash, perfil) VALUES ('Teste', 'ensaio@teste.example', 'x', 'estudante');
            INSERT INTO audit_logs (acao, resultado) VALUES ('ensaio', 'sucesso');
        """)
        (tmp_path / "postgres").mkdir()
        (tmp_path / "orthanc").mkdir()
        imagens = tmp_path / "orthanc" / "orthanc-dados-20261222-000000.tar.gz"
        subprocess.run(["tar", "-czf", imagens, "-C", SCRIPT.parent, SCRIPT.name], check=True)
        yield env
    finally:
        sql(env, f"DROP DATABASE {ORIGEM}", banco="postgres")


def sql(env, comandos: str, banco: str = ORIGEM) -> str:
    r = subprocess.run(["psql", "-d", banco, "-qAt", "-v", "ON_ERROR_STOP=1"], env=env, input=comandos, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout


def copiar(ambiente, *opcoes) -> Path:
    destino = Path(ambiente["BACKUP_PASTA"]) / "postgres" / "radix-imago-20261222-000000.dump"
    subprocess.run(["pg_dump", "--format=custom", f"--file={destino}", *opcoes], env=ambiente, check=True)
    return destino


def ensaiar(ambiente):
    r = subprocess.run(["sh", str(SCRIPT)], env=ambiente, capture_output=True, text=True, timeout=180)
    resultado = json.loads((Path(ambiente["BACKUP_PASTA"]) / "ensaio" / "ultimo.json").read_text())
    return r, resultado


def bancos(env) -> list[str]:
    return sorted(sql(env, "select datname from pg_database").split())


def test_copia_boa_e_aprovada_sem_tocar_no_servidor_do_sistema(ambiente):
    copia = copiar(ambiente)
    antes = bancos(ambiente)
    sobras = set(Path("/tmp").glob("radix-ensaio.*"))
    r, resultado = ensaiar(ambiente)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "ENSAIO APROVADO" in r.stdout
    assert resultado["aprovado"] is True and resultado["arquivo"] == copia.name
    assert bancos(ambiente) == antes
    assert set(Path("/tmp").glob("radix-ensaio.*")) == sobras  # apagou o servidor temporario


@pytest.mark.parametrize("defeito", ["cortada", "sem_dados", "orfa", "nenhuma"])
def test_copia_ruim_e_reprovada(ambiente, defeito):
    if defeito == "cortada":
        copia = copiar(ambiente)
        copia.write_bytes(copia.read_bytes()[: copia.stat().st_size * 6 // 10])
    elif defeito == "sem_dados":
        copiar(ambiente, "--schema-only")
    elif defeito == "orfa":  # linha que aponta para um usuario que nao existe
        sql(ambiente, "SET session_replication_role = replica; INSERT INTO audit_logs (acao, resultado, usuario_id) VALUES ('x', 'sucesso', 999)")
        copiar(ambiente)
    r, resultado = ensaiar(ambiente)
    assert r.returncode == 1, r.stdout + r.stderr
    assert "[ERRO]" in r.stdout and "APROVADO" not in r.stdout
    assert resultado["aprovado"] is False and resultado["problemas"] >= 1


def test_tabela_que_voltou_quase_vazia_reprova(ambiente):
    """Restaurar sem erro nao basta: a copia tinha 1 registro e o sistema tem 40."""
    copiar(ambiente)
    sql(ambiente, "INSERT INTO audit_logs (acao, resultado) SELECT 'x', 'sucesso' FROM generate_series(1, 39)")
    r, resultado = ensaiar(ambiente)
    assert r.returncode == 1 and "menos da metade" in r.stdout
    assert resultado["aprovado"] is False


def test_sistema_ja_atualizado_so_avisa(ambiente):
    """Logo depois de publicar, o sistema esta uma migracao a frente da copia."""
    copiar(ambiente)
    sql(ambiente, "update alembic_version set version_num = 'mais_nova'")
    r, resultado = ensaiar(ambiente)
    assert "[AVISO]" in r.stdout
    assert r.returncode == 0 and resultado["aprovado"] is True


def test_tabela_vazia_na_copia_reprova_mesmo_com_poucas_linhas_no_sistema(ambiente):
    """RDX-021: abaixo de 20 linhas no sistema, a copia vazia passava."""
    copiar(ambiente)
    sql(ambiente, "SET session_replication_role = replica; INSERT INTO compartilhamentos_imagem (curation_id, remetente_id, destinatario_id) VALUES (1, 1, 1)")
    r, resultado = ensaiar(ambiente)
    assert r.returncode == 1 and "compartilhamentos_imagem voltou VAZIA" in r.stdout
    assert resultado["aprovado"] is False


def marcas(pasta: Path) -> list[Path]:
    return sorted(pasta.glob("em-andamento*"))


@pytest.fixture
def sem_sobra_em_tmp():
    """Um ensaio morto a forca deixa a pasta temporaria (sai sozinha depois de 1 dia). O teste limpa a dele."""
    antes = set(Path("/tmp").glob("radix-ensaio.*"))
    yield
    for sobra in set(Path("/tmp").glob("radix-ensaio.*")) - antes:
        subprocess.run(["pkill", "-9", "-f", str(sobra)], check=False)
        shutil.rmtree(sobra, ignore_errors=True)
    assert set(Path("/tmp").glob("radix-ensaio.*")) <= antes


def test_ensaio_morto_a_forca_fica_registrado(ambiente, sem_sobra_em_tmp):
    """Com kill -9 (ou o computador desligado) ele nao grava nada: a marca que sobra conta."""
    copia = copiar(ambiente)
    pasta = Path(ambiente["BACKUP_PASTA"]) / "ensaio"
    pasta.mkdir()
    (pasta / "ultimo.json").write_text('{"data": "2026-12-01T00:00:00Z", "aprovado": true, "problemas": 0, "arquivo": "antigo.dump"}')
    processo = subprocess.Popen(["sh", str(SCRIPT)], env=ambiente, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        limite = time.monotonic() + 30
        while not marcas(pasta):
            assert time.monotonic() < limite
            time.sleep(0.02)
    finally:
        os.killpg(processo.pid, signal.SIGKILL)
        processo.wait()
    [marca] = marcas(pasta)
    assert marca.name == f"em-andamento.{processo.pid}"
    assert json.loads((pasta / "ultimo.json").read_text())["aprovado"] is True  # ainda o de antes
    r = subprocess.run(["sh", str(SCRIPT), "--interrompido", str(marca)], env=ambiente, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert json.loads((pasta / "ultimo.json").read_text())["aprovado"] is False
    assert (pasta / "historico.txt").read_text().strip().endswith("interrompido")
    assert not marcas(pasta)
    # o seguinte vale normalmente, e nao deixa a marca
    r, resultado = ensaiar(ambiente)
    assert resultado["aprovado"] is True and resultado["arquivo"] == copia.name, r.stdout
    assert not marcas(pasta)


def test_dois_ensaios_ao_mesmo_tempo_nao_mexem_na_marca_um_do_outro(ambiente):
    """RDX-168: o da semana e um rodado a mao dividiam a mesma marca."""
    copiar(ambiente)
    pasta = Path(ambiente["BACKUP_PASTA"]) / "ensaio"
    pasta.mkdir()
    (pasta / "em-andamento.1").touch()  # o outro, ainda rodando
    r, resultado = ensaiar(ambiente)
    assert resultado["aprovado"] is True, r.stdout
    assert [m.name for m in marcas(pasta)] == ["em-andamento.1"]


def test_banco_do_sistema_ilegivel_na_contagem_avisa(ambiente):
    """RDX-168: sem ter com que comparar, o ensaio aprovava calado."""
    copiar(ambiente)
    r, resultado = ensaiar({**ambiente, "PGDATABASE": "banco_que_nao_existe_teste"})
    assert r.returncode == 0 and resultado["aprovado"] is True  # a copia restaura; so a comparacao faltou
    assert resultado["sem_comparar"] == 5
    assert r.stdout.count("no banco do sistema: so sei que ela voltou com") == 5
    assert "ATENCAO: 5 tabela(s) nao foram comparadas" in r.stdout
    historico = Path(ambiente["BACKUP_PASTA"]) / "ensaio" / "historico.txt"
    assert historico.read_text().strip().endswith("tabelas-sem-comparar=5")
    r, resultado = ensaiar(ambiente)
    assert resultado["sem_comparar"] == 0
    assert "ATENCAO" not in r.stdout and "sem-comparar" not in historico.read_text().splitlines()[-1]


def test_dois_ensaios_de_verdade_ao_mesmo_tempo(ambiente):
    """RDX-258: o da semana e um rodado a mao, os dois restaurando."""
    copia = copiar(ambiente)
    juntos = [subprocess.Popen(["sh", str(SCRIPT)], env=ambiente, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for _ in range(2)]
    saidas = [p.communicate(timeout=180)[0] for p in juntos]
    assert [p.returncode for p in juntos] == [0, 0], "\n".join(saidas)
    pasta = Path(ambiente["BACKUP_PASTA"]) / "ensaio"
    assert json.loads((pasta / "ultimo.json").read_text())["arquivo"] == copia.name
    assert (pasta / "historico.txt").read_text().count("aprovado=true") == 2
    assert not marcas(pasta) and not list(pasta.glob("*.parcial*"))
