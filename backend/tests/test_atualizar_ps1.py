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
  fetch)
    n=$(cat "$ESTADO/falhas" 2>/dev/null || echo 0)
    if [ "$n" -gt 0 ]; then echo $((n - 1)) > "$ESTADO/falhas"; echo "fatal: Could not resolve host: github.com" >&2; exit 128; fi;;
esac
exec "$GIT_DE_VERDADE" "$@"
"""
DOCKER_FALSO = """#!/bin/sh
echo "docker $*" >> "$ESTADO/chamadas"
[ "$1" != exec ] || [ ! -e "$ESTADO/copia_falha" ]
"""
TUNEL_FALSO = """Add-Content "$env:ESTADO/chamadas" "tunel-ligar em $(git rev-parse --abbrev-ref HEAD)"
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
            (self.pasta / "backend" / "alembic" / "versions" / f"m{numero}.py").write_text("")
            self.git("checkout", "-q", "-b", f"producao{numero}")
            self.git("add", "-A")
            self.git("commit", "-q", "-m", f"versao {numero}")
            self.git("push", "-q", "origin", f"producao{numero}")
        self.git("checkout", "-q", "producao100")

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
    assert "Muda a estrutura do banco: sim (1)" in r.stdout
    assert "atualizar.ps1 -Versao producao100" in r.stdout  # ensina a voltar
    ordem = [c.split(" em ")[0].split(" -f ")[0] for c in ensaio.chamadas if c.startswith("tunel") or "exec" in c]
    assert [o.split(" sh ")[0] for o in ordem] == ["docker exec radix-backup", "tunel-ligar", "docker compose"]  # copia, site, banco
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
    assert "versao ANTERIOR" in r.stdout and ensaio.ramo == "producao99"
    assert any("pg_dump" in c for c in ensaio.chamadas) and not any("alembic upgrade" in c for c in ensaio.chamadas)
    assert "producao100 -> producao99" in ensaio.livro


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
