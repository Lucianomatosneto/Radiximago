"""
HOMOLOGACAO (RDX-014): a copia para ensaio nunca divide nada com a producao.

1. A montagem (docker-compose.homologacao.yml), lida pelo proprio Docker Compose.
2. O script (scripts/homologacao.ps1), rodado de verdade no PowerShell, com um
   GitHub de mentira e um Docker de mentira que so anota o que foi pedido.
3. As contas e o exame inventado (scripts/semear_homologacao.py).

As duas instalacoes ligadas juntas, com Docker de verdade, sao provadas em
.github/workflows/homologacao.yml. O Windows PowerShell 5.1 nao e coberto.
"""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from app.core.database import SessionLocal
from app.modules import mfa
from app.modules.orthanc_references import OrthancReference
from app.modules.termos_uso import AceiteTermosUso
from app.modules.users import User
from scripts import semear_homologacao as semente
from scripts.semear_usuarios_teste import DOMINIO, AmbienteNaoPermitido

RAIZ = Path(__file__).resolve().parents[2]
COMPOSE = RAIZ / "docker-compose.homologacao.yml"
SCRIPT = RAIZ / "scripts" / "homologacao.ps1"
PWSH = os.environ.get("PWSH") or shutil.which("pwsh")
GIT = shutil.which("git")
DOCKER = shutil.which("docker")


# ------------------------------------------------------------------ 1. a montagem
def _montagem(tmp: Path, *arquivos: str) -> dict:
    pasta = tmp / "montagem"
    if not pasta.exists():
        pasta.mkdir()
        for nome in ("docker-compose.yml", "docker-compose.tunel.yml", "docker-compose.homologacao.yml"):
            shutil.copy(RAIZ / nome, pasta)
        (pasta / ".env").write_text("POSTGRES_USER=u\nPOSTGRES_PASSWORD=s\nPOSTGRES_DB=b\nORTHANC_PASSWORD=o\nCLOUDFLARE_TUNNEL_TOKEN=t\n")
    partes = [p for a in arquivos for p in ("-f", a)]
    r = subprocess.run([DOCKER, "compose", *partes, "--profile", "*", "config", "--format", "json"], cwd=pasta, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


@pytest.fixture
def montagens(tmp_path):
    if not COMPOSE.exists() or not DOCKER or subprocess.run([DOCKER, "compose", "version"], capture_output=True).returncode != 0:
        pytest.skip("sem Docker Compose neste ambiente")
    return _montagem(tmp_path, "docker-compose.yml", "docker-compose.tunel.yml"), _montagem(tmp_path, "docker-compose.homologacao.yml")


def _portas(m: dict) -> set[str]:
    return {str(p["published"]) for s in m["services"].values() for p in s.get("ports", [])}


def test_nao_divide_porta_nome_volume_nem_rede_com_a_producao(montagens):
    producao, copia = montagens
    assert _portas(producao) and _portas(copia) and not _portas(producao) & _portas(copia)
    nomes = [{s["container_name"] for s in m["services"].values()} for m in montagens]
    assert not nomes[0] & nomes[1] and all(n.startswith("homologacao-") for n in nomes[1])
    for parte in ("volumes", "networks"):
        guardados = [{v["name"] for v in m[parte].values()} for m in montagens]
        assert not guardados[0] & guardados[1] and all(n.startswith("radix-homologacao_") for n in guardados[1])
        assert not any(v.get("external") for v in copia[parte].values())


def test_so_abre_neste_computador_e_nao_liga_sozinha(montagens):
    for nome, s in montagens[1]["services"].items():
        assert all(p.get("host_ip") == "127.0.0.1" for p in s.get("ports", [])), nome
        assert s["restart"] == "no", nome


def test_so_le_as_pastas_do_projeto_e_nunca_os_dados_da_producao(montagens):
    pastas = [(nome, v) for nome, s in montagens[1]["services"].items() for v in s.get("volumes", []) if v["type"] == "bind"]
    assert pastas
    for nome, v in pastas:
        assert v.get("read_only") is True, (nome, v)
        assert not any(p in v["source"] for p in ("backups", "uploads", "anexos", "dados_licenciados", "Terminologias")), (nome, v)


def test_sem_tunel_copia_nem_voz_e_com_os_mesmos_programas_da_producao(montagens):
    producao, copia = montagens
    assert set(producao["services"]) - set(copia["services"]) == {"radix-cloudflared", "radix-backup", "radix-whisper"}
    assert set(copia["services"]) <= set(producao["services"])
    for nome, s in copia["services"].items():
        assert s.get("image") == producao["services"][nome].get("image"), nome


# ------------------------------------------------------------------ 2. o script
GIT_FALSO = """#!/bin/sh
echo "git $*" >> "$ESTADO/chamadas"
exec "$GIT_DE_VERDADE" "$@"
"""
DOCKER_FALSO = """#!/bin/sh
echo "docker $*" >> "$ESTADO/chamadas"
echo "versao $RADIX_VERSAO" >> "$ESTADO/versao"
case "$*" in
  *" up "*) [ ! -e "$ESTADO/up_falha" ];;
  *" ps --quiet"*) echo abc;;
esac
"""


class Ensaio:
    def __init__(self, tmp: Path):
        self.estado, self.producao, self.copia = tmp / "estado", tmp / "radix", tmp / "radix-homologacao"
        programas, github = tmp / "programas", tmp / "github.git"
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
        self.git("clone", "-q", str(github), str(self.producao), onde=tmp)
        (self.producao / "scripts").mkdir()
        shutil.copy(SCRIPT, self.producao / "scripts")
        (self.producao / ".gitignore").write_text(".env\n")
        self._versao("producao1")
        (self.producao / "docker-compose.homologacao.yml").write_text("services: {}\n")
        self._versao("producao2")
        self._versao("redesign-ui")
        self.git("checkout", "-q", "producao2")
        (self.producao / ".env").write_text("POSTGRES_PASSWORD=senha-da-producao\nCLOUDFLARE_TUNNEL_TOKEN=chave-da-producao\n")

    def _versao(self, ramo: str) -> None:
        self.git("checkout", "-q", "-b", ramo)
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", ramo)
        self.git("push", "-q", "origin", ramo)

    def git(self, *partes: str, onde: Path | None = None) -> str:
        return subprocess.run([GIT, *partes], cwd=onde or self.producao, env=self.ambiente, check=True, capture_output=True, text=True).stdout.strip()

    def rodar(self, *partes: str, resposta: str = "", de: Path | None = None) -> subprocess.CompletedProcess:
        comando = f"& ./scripts/homologacao.ps1 {' '.join(partes)}; exit $LASTEXITCODE"
        return subprocess.run([PWSH, "-NoProfile", "-Command", comando], cwd=de or self.producao, env=self.ambiente,
                              input=resposta + "\n", capture_output=True, text=True, timeout=120)

    def docker(self) -> list[str]:
        arquivo = self.estado / "chamadas"
        return [c for c in (arquivo.read_text().splitlines() if arquivo.exists() else []) if c.startswith("docker")]

    def producao_intacta(self) -> bool:
        return (self.git("rev-parse", "--abbrev-ref", "HEAD") == "producao2" and not self.git("status", "--porcelain")
                and "senha-da-producao" in (self.producao / ".env").read_text())


@pytest.fixture
def ensaio(tmp_path):
    if not SCRIPT.exists() or not PWSH or not GIT:
        pytest.skip("sem scripts/, PowerShell ou git neste ambiente")
    return Ensaio(tmp_path)


def test_ligar_usa_outra_pasta_senhas_novas_e_sempre_o_projeto_da_homologacao(ensaio):
    r = ensaio.rodar("ligar")
    assert r.returncode == 0, r.stdout + r.stderr
    assert ensaio.producao_intacta()
    assert ensaio.git("rev-parse", "HEAD", onde=ensaio.copia) == ensaio.git("rev-parse", "origin/redesign-ui")
    bruto = (ensaio.copia / ".env").read_bytes()
    assert bruto.startswith(b"# Senhas") and b"\r" not in bruto  # sem BOM
    env = dict(linha.split("=", 1) for linha in bruto.decode().splitlines() if "=" in linha)
    assert "da-producao" not in bruto.decode() and "CLOUDFLARE_TUNNEL_TOKEN" not in env
    assert env["ENVIRONMENT"] == "test" and "homologacao" in env["POSTGRES_DB"] and env["POSTGRES_PASSWORD"] in env["DATABASE_URL"]
    segredos = [env[c] for c in ("POSTGRES_PASSWORD", "JWT_SECRET_KEY", "ORTHANC_PASSWORD", "ANONIMIZACAO_CHAVE_UID", "DADOS_PACIENTE_CHAVE", "WHISPER_CHAVE")]
    assert len(set(segredos)) == 6 and min(map(len, segredos)) >= 48
    certo = f"docker compose --project-name radix-homologacao --project-directory {ensaio.copia} --env-file {ensaio.copia}/.env -f {ensaio.copia}/docker-compose.homologacao.yml "
    assert ensaio.docker() and all(c.startswith(certo) for c in ensaio.docker())
    assert [c.removeprefix(certo).split(" ")[0] for c in ensaio.docker()] == ["up", "exec", "exec", "exec"]
    assert "versao homologacao/redesign-ui@" in (ensaio.estado / "versao").read_text()
    # de novo, com outra versao: as senhas continuam as do banco que ja existe
    r = ensaio.rodar("ligar", "-Versao", "producao2")
    assert r.returncode == 0, r.stdout + r.stderr
    assert (ensaio.copia / ".env").read_bytes() == bruto
    assert ensaio.git("log", "-1", "--format=%s", onde=ensaio.copia) == "producao2"


@pytest.mark.parametrize("acao", ["ligar", "desligar", "apagar", "acesso"])
def test_nunca_age_numa_pasta_que_nao_criou(ensaio, acao):
    r = ensaio.rodar(acao, "-Pasta", str(ensaio.producao), resposta="APAGAR")
    assert r.returncode == 1 and "nao foi criada por este script" in r.stdout
    assert not ensaio.docker() and ensaio.producao_intacta()


def test_versao_que_nao_serve_para_antes_do_docker(ensaio):
    r = ensaio.rodar("ligar", "-Versao", "producao1")
    assert r.returncode == 1 and "antes da homologacao existir" in r.stdout
    r = ensaio.rodar("ligar", "-Versao", "producao99")
    assert r.returncode == 1 and "nao existe no GitHub" in r.stdout
    assert not ensaio.docker() and ensaio.producao_intacta()


def test_apagar_pede_a_palavra_e_so_alcanca_a_homologacao(ensaio):
    assert "ainda nao foi criada" in ensaio.rodar("apagar", resposta="APAGAR").stdout
    ensaio.rodar("ligar")
    antes = len(ensaio.docker())
    for resposta in ("", "s", "apagar"):
        assert "Cancelado" in ensaio.rodar("apagar", resposta=resposta).stdout
    assert len(ensaio.docker()) == antes
    # tambem de dentro da propria copia
    r = ensaio.rodar("apagar", resposta="APAGAR", de=ensaio.copia)
    assert r.returncode == 0, r.stdout + r.stderr
    novo, = ensaio.docker()[antes:]
    assert "--project-name radix-homologacao " in novo and novo.endswith("down --volumes --rmi local")
    assert ensaio.producao_intacta()


def test_docker_com_erro_nao_vira_sucesso(ensaio):
    (ensaio.estado / "up_falha").touch()
    r = ensaio.rodar("ligar")
    assert r.returncode == 1 and "nao ligou" in r.stdout and "Homologacao ligada" not in r.stdout


# ------------------------------------------------------------------ 3. as contas e o exame
@pytest.mark.parametrize("banco, ambiente", [
    ("postgresql://u:s@h/radix_imago", "test"), ("postgresql://homologacao:homologacao@h/radix_imago", "test"),
    ("postgresql://u:s@h/radix_homologacao", "production"), ("postgresql://u:s@h/radix_homologacao", "development"),
])
def test_a_semente_recusa_qualquer_outro_banco(banco, ambiente):
    with pytest.raises(AmbienteNaoPermitido):
        semente.conferir_homologacao(banco, ambiente)


def test_a_semente_aceita_o_da_homologacao_e_o_comando_recusa_este_banco(capsys):
    semente.conferir_homologacao("postgresql+psycopg2://u:s@h:5432/radix_homologacao?sslmode=disable", "test")
    assert semente.main(["acesso"]) == 2 and "Recusado" in capsys.readouterr().err
    assert semente.main(["apagar"]) == 2


def test_contas_exame_e_codigo(monkeypatch):
    enviados = []
    monkeypatch.setattr(semente, "receber_dicom", lambda _db, dono, conteudo: enviados.append((dono.email, conteudo[128:132])))
    with SessionLocal() as db:
        try:
            criadas = semente.contas(db)
            assert set(criadas) == {"ADMIN", "CURADOR", "ESTUDANTE"}
            codigos = semente.codigos(db)
            assert set(codigos) == {"ADMIN", "CURADOR"}
            assert mfa.conferir_codigo(criadas["CURADOR"]["usuario"], codigos["CURADOR"])
            db.rollback()
            vazio = db.query(OrthancReference).first() is None
            entraram = semente.enviar_exame(db, criadas["CURADOR"]["usuario"])
            assert entraram == len(enviados) and (entraram > 10) == vazio  # com imagem no banco, nao manda de novo
            assert set(enviados) <= {(f"curador@{DOMINIO}", b"DICM")}
        finally:
            db.rollback()
            for conta in db.query(User).filter(User.email.like(f"%@{DOMINIO}")).all():  # o teste das contas do Playwright confere que nao ha nenhuma
                db.query(AceiteTermosUso).filter(AceiteTermosUso.usuario_id == conta.id).delete()
                db.delete(conta)
            db.commit()
