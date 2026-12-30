"""
Publicar uma versao (scripts/atualizar.ps1) - RDX-091 e RDX-013, 26/12/2026.

Em 23/12/2026, com a internet falhando em 3 de cada 10 consultas, o script dizia
"Nao encontrei nenhuma branch de producao": a causa era a rede, e a versao ja
tinha sido baixada. Ele tambem publicava sem mostrar o que ia entrar nem copiar
o banco antes.

Roda o script de verdade, no PowerShell, com um GitHub de mentira (repositorio
numa pasta temporaria) e um Docker de mentira. Nenhum site nem banco e usado.
Nao cobre o Windows PowerShell 5.1, que e o do computador do Luciano.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "atualizar.ps1"
PWSH = os.environ.get("PWSH") or shutil.which("pwsh")
GIT = shutil.which("git")

pytestmark = pytest.mark.skipif(not SCRIPT.exists() or not PWSH or not GIT, reason="sem scripts/, PowerShell ou git neste ambiente")

# falha as N primeiras vezes em que falar com o GitHub por "fetch"; "ls-remote" nunca responde
GIT_FALSO = """#!/bin/sh
echo "git $*" >> "$ESTADO/chamadas"
case "$1" in
  ls-remote) echo "fatal: Could not resolve host: github.com" >&2; exit 128;;
  grep) [ ! -e "$ESTADO/grep_falha" ] || { echo "fatal: bad object" >&2; exit 128; };;
  fetch)
    n=$(cat "$ESTADO/falhas" 2>/dev/null || echo 0)
    if [ "$n" -gt 0 ]; then echo $((n - 1)) > "$ESTADO/falhas"; echo "fatal: Could not resolve host: github.com" >&2; exit 128; fi;;
esac
exec "$GIT_DE_VERDADE" "$@"
"""
# "banco" guarda o ponto do banco; a copia vai para a pasta de copias, como no conteiner
DOCKER_FALSO = """#!/bin/sh
echo "docker $*" >> "$ESTADO/chamadas"
case "$*" in
  *psql*) [ ! -e "$ESTADO/banco_fora" ] && cat "$ESTADO/banco";;
  *pg_dump*)
    [ ! -e "$ESTADO/copia_falha" ] || exit 1
    [ ! -e "$ESTADO/copia_some" ] || exit 0
    cd backups/postgres && nome=$(echo "$*" | sed 's/.*--file=\\([^ ]*\\)\\.parcial .*/\\1/') && echo copia > "$nome";;
  *restart*) [ ! -e "$ESTADO/reinicio_falha" ];;
  *"alembic upgrade"*) [ ! -e "$ESTADO/alembic_falha" ];;
esac
"""
TUNEL_FALSO = """Add-Content "$env:ESTADO/chamadas" "tunel-ligar em $(git rev-parse --abbrev-ref HEAD)"
if (Test-Path "$env:ESTADO/desliga") { Stop-Process -Id $PID -Force }
if (Test-Path "$env:ESTADO/tunel_falha") { exit 1 }
docker compose ps
"""


class Ensaio:
    def __init__(self, tmp: Path):
        self.estado, self.pasta, programas, github = tmp / "estado", tmp / "radix", tmp / "programas", tmp / "github.git"
        self.estado.mkdir()
        programas.mkdir()
        for nome, texto in {"git": GIT_FALSO, "docker": DOCKER_FALSO}.items():
            (programas / nome).write_text(texto)
            (programas / nome).chmod(0o755)
        self.ambiente = {
            "PATH": f"{programas}:/usr/bin:/bin", "HOME": str(tmp), "ESTADO": str(self.estado), "GIT_DE_VERDADE": GIT,
            "POWERSHELL_TELEMETRY_OPTOUT": "1", "DOTNET_SYSTEM_GLOBALIZATION_INVARIANT": "1", "NO_COLOR": "1",
            "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@teste.example", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@teste.example",
        }
        self.git("init", "-q", "--bare", str(github), onde=tmp)
        self.git("clone", "-q", str(github), str(self.pasta), onde=tmp)
        (self.pasta / "scripts").mkdir()
        (self.pasta / "backups" / "postgres").mkdir(parents=True)
        (self.pasta / "backend" / "alembic" / "versions").mkdir(parents=True)
        shutil.copy(SCRIPT, self.pasta / "scripts")
        (self.pasta / "scripts" / "tunel-ligar.ps1").write_text(TUNEL_FALSO)
        for numero in (99, 100, 101):  # 101 vem depois de 99 pelo numero, e nao pela ordem das letras
            (self.pasta / "backend" / "alembic" / "versions" / f"m{numero}.py").write_text(f'revision = "m{numero}"\ndown_revision = "m{numero - 1}"\n')
            self.git("checkout", "-q", "-b", f"producao{numero}")
            self.git("add", "-A")
            self.git("commit", "-q", "-m", f"versao {numero}")
            self.git("push", "-q", "origin", f"producao{numero}")
        self.git("checkout", "-q", "producao100")
        (self.estado / "banco").write_text("m100\n")

    def git(self, *partes: str, onde: Path | None = None) -> str:
        r = subprocess.run([GIT, *partes], cwd=onde or self.pasta, env=self.ambiente, check=True, capture_output=True, text=True)
        return r.stdout.strip()

    def rodar(self, *partes: str, resposta: str = "S", sites: str = "localhost") -> subprocess.CompletedProcess:
        comando = f"& ./scripts/atualizar.ps1 -EsperaSegundos 0 -Sites {sites} {' '.join(partes)}; exit $LASTEXITCODE"
        return subprocess.run(
            [PWSH, "-NoProfile", "-Command", comando], cwd=self.pasta, env=self.ambiente, input=resposta + "\n", capture_output=True, text=True, timeout=120,
        )

    @property
    def ramo(self) -> str:
        return self.git("rev-parse", "--abbrev-ref", "HEAD")

    @property
    def chamadas(self) -> list[str]:
        arquivo = self.estado / "chamadas"
        return arquivo.read_text().splitlines() if arquivo.exists() else []

    @property
    def livro(self) -> str:
        arquivo = self.pasta / "backups" / "publicacoes.log"
        return arquivo.read_text() if arquivo.exists() else ""

    def nada_mudou(self) -> bool:
        return self.ramo == "producao100" and not self.livro and not any("compose" in c or "tunel" in c for c in self.chamadas)


@pytest.fixture
def ensaio(tmp_path):
    return Ensaio(tmp_path)


def test_rede_oscilando_publica_a_maior_versao_que_ja_veio(ensaio):
    (ensaio.estado / "falhas").write_text("2")
    r = ensaio.rodar()
    assert r.returncode == 0, r.stdout + r.stderr
    assert ensaio.ramo == "producao101"
    assert "Muda a estrutura do banco: sim" in r.stdout
    assert "atualizar.ps1 -Versao producao100" in r.stdout  # ensina a voltar
    ordem = [c.split(" em ")[0].split(" -f ")[0] for c in ensaio.chamadas if c.startswith("tunel") or "exec" in c]
    assert [o.split(" radix-backup ")[-1].split(" ")[0] for o in ordem] == ["psql", "sh", "tunel-ligar", "docker"]  # pergunta, copia, site, banco
    copia = next(c for c in ensaio.chamadas if "pg_dump" in c)
    assert "-antes-da-producao101.dump" in copia and "pg_restore --list" in copia
    assert "producao100 -> producao101 | copia: radix-imago-" in ensaio.livro and ensaio.livro.strip().endswith("publicada")


def test_sem_rede_para_antes_de_mudar_e_diz_que_e_a_internet(ensaio):
    (ensaio.estado / "falhas").write_text("99")
    r = ensaio.rodar()
    assert r.returncode == 1
    assert "internet" in r.stdout and "Nada foi mudado" in r.stdout and "nenhuma versao" not in r.stdout
    assert sum(c.startswith("git fetch") for c in ensaio.chamadas) == 4
    assert ensaio.nada_mudou()


def test_rede_cai_depois_da_lista_para_antes_da_copia_e_da_construcao(ensaio):
    r = ensaio.rodar(sites="localhost,nao-existe.invalid")
    assert r.returncode == 1
    assert "nao encontrei nao-existe.invalid" in r.stdout and "Nada foi mudado" in r.stdout
    assert ensaio.nada_mudou() and not any("pg_dump" in c for c in ensaio.chamadas)


@pytest.mark.parametrize("resposta", ["", "n", "nao", "sair"])
def test_sem_a_confirmacao_nada_muda(ensaio, resposta):
    r = ensaio.rodar(resposta=resposta)
    assert r.returncode == 0 and "Cancelado" in r.stdout
    assert "producao101" in r.stdout and ensaio.nada_mudou()


def test_sem_copia_do_banco_nao_publica(ensaio):
    (ensaio.estado / "copia_falha").touch()
    r = ensaio.rodar()
    assert r.returncode == 1 and "Nao consegui copiar o banco" in r.stdout and ensaio.nada_mudou()
    r = ensaio.rodar("-SemCopia")
    assert r.returncode == 0 and ensaio.ramo == "producao101" and "copia: SEM COPIA" in ensaio.livro


def test_voltar_para_a_versao_de_antes_nao_mexe_no_banco(ensaio):
    r = ensaio.rodar("-Versao", "producao99")
    assert r.returncode == 0, r.stdout + r.stderr
    assert "Muda a estrutura do banco: nao. O banco ja tem mudancas mais novas" in r.stdout and "Ha versao mais nova" in r.stdout
    assert ensaio.ramo == "producao99"
    assert any("pg_dump" in c for c in ensaio.chamadas) and not any("alembic upgrade" in c for c in ensaio.chamadas)
    assert "producao100 -> producao99" in ensaio.livro


def test_docker_ausente_ou_copia_que_nao_apareceu_nao_publica(ensaio, tmp_path):
    (ensaio.estado / "copia_some").touch()  # o comando diz que deu certo, mas nao ha arquivo
    r = ensaio.rodar()
    assert r.returncode == 1 and "Nao consegui copiar o banco" in r.stdout and ensaio.nada_mudou()
    so_git = tmp_path / "so_git"
    so_git.mkdir()
    (so_git / "git").symlink_to(tmp_path / "programas" / "git")
    for nome in ("sh", "cat"):
        (so_git / nome).symlink_to(shutil.which(nome))
    ensaio.ambiente["PATH"] = str(so_git)
    r = ensaio.rodar()
    assert r.returncode == 1 and "Nao encontrei o Docker" in r.stdout and ensaio.nada_mudou()


def test_banco_fora_para_antes_de_perguntar(ensaio):
    (ensaio.estado / "banco_fora").touch()
    r = ensaio.rodar()
    assert r.returncode == 1 and "Nao consegui falar com o banco" in r.stdout and ensaio.nada_mudou()


def test_depois_de_parar_no_meio_vale_o_ponto_do_banco_e_nao_o_numero(ensaio):
    # a 101 parou na reconstrucao: o git ja esta nela, e o banco ainda na 99
    (ensaio.estado / "banco").write_text("m99\n")
    (ensaio.estado / "tunel_falha").touch()
    assert ensaio.rodar().returncode == 1
    assert ensaio.ramo == "producao101"
    (ensaio.estado / "tunel_falha").unlink()
    r = ensaio.rodar("-Versao", "producao100")
    assert r.returncode == 0, r.stdout + r.stderr
    assert "a ultima tentativa, da producao101, nao terminou" in r.stdout and "Muda a estrutura do banco: sim" in r.stdout
    assert any("alembic upgrade" in c for c in ensaio.chamadas)


def test_repetir_a_mesma_versao_ainda_ensina_a_voltar(ensaio):
    (ensaio.estado / "alembic_falha").touch()
    r = ensaio.rodar()
    assert r.returncode == 1 and "FALHOU ao atualizar o banco" in ensaio.livro and "publicada" not in ensaio.livro
    (ensaio.estado / "alembic_falha").unlink()
    r = ensaio.rodar()
    assert r.returncode == 0 and "Muda a estrutura do banco: sim" in r.stdout and "-Versao producao100" in r.stdout


def test_versao_que_nao_existe(ensaio):
    r = ensaio.rodar("-Versao", "producao7")
    assert r.returncode == 1 and "nao existe" in r.stdout and ensaio.nada_mudou()


def test_reconstrucao_falhou_anota_e_ensina_a_voltar(ensaio):
    (ensaio.estado / "tunel_falha").touch()
    r = ensaio.rodar()
    assert r.returncode == 1 and "FALHOU ao reconstruir" in ensaio.livro
    assert "-Versao producao100" in r.stdout and not any("alembic upgrade" in c for c in ensaio.chamadas)


def test_codigo_editado_a_mao_continua_protegido(ensaio):
    (ensaio.pasta / "scripts" / "tunel-ligar.ps1").write_text("editado")
    r = ensaio.rodar()
    assert r.returncode == 1 and "nao salva" in r.stdout and ensaio.nada_mudou()


def test_versao_de_antes_sem_resposta_do_banco_nao_tenta_mudar_a_estrutura(ensaio):
    """RDX-165: sem saber o ponto do banco, a versao antiga rodava a migracao, que podia falhar no meio."""
    (ensaio.estado / "banco_fora").touch()
    (ensaio.estado / "copia_falha").touch()
    r = ensaio.rodar("-Versao", "producao99", "-SemCopia")
    assert r.returncode == 0, r.stdout + r.stderr
    assert "a estrutura dele fica como esta" in r.stdout and ensaio.ramo == "producao99"
    assert not any("alembic upgrade" in c for c in ensaio.chamadas)
    # a mais nova conhece todos os pontos: segue mudando a estrutura
    assert ensaio.rodar("-SemCopia").returncode == 0
    assert any("alembic upgrade" in c for c in ensaio.chamadas)


def test_versao_do_meio_sem_resposta_do_banco_para_antes_de_mudar(ensaio):
    """Da 99 para a 100, com a 101 publicada: podia entrar sem a mudanca do banco de que precisa."""
    ensaio.git("checkout", "-q", "producao99")
    (ensaio.estado / "banco_fora").touch()
    r = ensaio.rodar("-Versao", "producao100", "-SemCopia")
    assert r.returncode == 1 and "nao sei se a producao100 precisa mudar" in r.stdout
    assert ensaio.ramo == "producao99" and not ensaio.livro and not any("tunel" in c for c in ensaio.chamadas)


def test_computador_que_desliga_no_meio_fica_no_livro(ensaio):
    """RDX-165: sem a linha do comeco, a rodada seguinte achava que a versao nova era a de antes."""
    (ensaio.estado / "desliga").touch()
    assert ensaio.rodar().returncode != 0
    assert ensaio.ramo == "producao101" and ensaio.livro.strip().endswith("comecou")
    (ensaio.estado / "desliga").unlink()
    r = ensaio.rodar()
    assert r.returncode == 0, r.stdout + r.stderr
    assert "a ultima tentativa, da producao101, nao terminou" in r.stdout and "-Versao producao100" in r.stdout
    assert [linha.split(" | ")[-1] for linha in ensaio.livro.splitlines()] == ["comecou", "comecou", "publicada"]


def test_git_que_nao_consegue_procurar_nao_vira_nao_muda_o_banco(ensaio):
    """RDX-165: qualquer erro do git era lido como "o banco nao muda", e a publicacao seguia sem a migracao."""
    (ensaio.estado / "grep_falha").touch()
    r = ensaio.rodar()
    assert r.returncode == 1 and "Nao consegui conferir se a producao101 muda a estrutura" in r.stdout
    assert ensaio.nada_mudou()


def com_script_de_copia_novo(ensaio, versao: str = "producao101") -> None:
    de_antes = ensaio.ramo
    ensaio.git("checkout", "-q", versao)
    (ensaio.pasta / "scripts" / "backup.sh").write_text("novo")
    ensaio.git("add", "-A")
    ensaio.git("commit", "-q", "-m", "script de copia novo")
    ensaio.git("push", "-q", "origin", versao)
    ensaio.git("checkout", "-q", de_antes)


def reinicios(ensaio) -> list[int]:
    return [i for i, c in enumerate(ensaio.chamadas) if c == "docker restart radix-backup"]


def test_scripts_da_copia_mudaram_reinicia_o_servico_no_fim(ensaio):
    """RDX-258: o radix-backup seguia com o script antigo ate alguem reiniciar a mao."""
    com_script_de_copia_novo(ensaio)
    r = ensaio.rodar()
    assert r.returncode == 0, r.stdout + r.stderr
    [reinicio] = reinicios(ensaio)
    assert reinicio > next(i for i, c in enumerate(ensaio.chamadas) if "alembic upgrade" in c)  # a copia nao segura a migracao
    # de novo, sem mudanca: cada reinicio faz uma copia completa
    assert ensaio.rodar().returncode == 0 and len(reinicios(ensaio)) == 1


def test_scripts_da_copia_iguais_nao_reinicia(ensaio):
    assert ensaio.rodar().returncode == 0
    assert not reinicios(ensaio)


@pytest.mark.parametrize("falha", ["tunel_falha", "alembic_falha"])
def test_publicacao_que_falha_depois_da_troca_tambem_reinicia(ensaio, falha):
    com_script_de_copia_novo(ensaio)
    (ensaio.estado / falha).touch()
    assert ensaio.rodar().returncode == 1
    assert len(reinicios(ensaio)) == 1


def test_reinicio_que_falha_so_avisa(ensaio):
    com_script_de_copia_novo(ensaio)
    (ensaio.estado / "reinicio_falha").touch()
    r = ensaio.rodar()
    assert r.returncode == 0 and "Rode depois:  docker restart radix-backup" in r.stdout and ensaio.livro.strip().endswith("publicada")
