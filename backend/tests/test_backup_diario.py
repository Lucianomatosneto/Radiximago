"""
Backup diario (scripts/backup.sh) - o banco nao pode ficar sem copia calado.

Achado de 22/12/2026: em 6 das 14 rodadas guardadas havia a copia das imagens,
mas nao a do banco. O script tentava copiar o banco UMA vez; se o PostgreSQL
ainda estivesse ligando (o Docker religa todos os servicos juntos), desistia
ate o dia seguinte e ainda escrevia "Backup concluido".

O teste roda o script de verdade, com pg_isready/pg_dump/pg_restore de mentira
(so arquivos de texto), numa pasta temporaria. Nenhum banco e usado.
"""

import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "backup.sh"

pytestmark = pytest.mark.skipif(
    not SCRIPT.exists() or not shutil.which("sh"), reason="scripts/ nao disponivel neste ambiente"
)

# pg_dump de mentira: falha enquanto o arquivo "banco_no_ar" nao existir
PG_DUMP = """#!/bin/sh
echo tentativa >> "$ESTADO/tentativas"
[ -e "$ESTADO/banco_no_ar" ] || exit 1
for a in "$@"; do case "$a" in --file=*) echo "copia do banco" > "${a#--file=}";; esac; done
"""
PG_ISREADY = """#!/bin/sh
[ -e "$ESTADO/banco_no_ar" ] || [ -e "$ESTADO/aceita_mas_falha" ]
"""


class Ensaio:
    def __init__(self, tmp_path: Path, interpretador: tuple[str, ...] = ("sh",), **ajustes: str):
        self.interpretador = interpretador
        self.estado = tmp_path / "estado"
        self.backups = tmp_path / "backups"
        programas = tmp_path / "programas"
        for pasta in (self.estado, programas, tmp_path / "raiz" / "orthanc_data"):
            pasta.mkdir(parents=True)
        (tmp_path / "raiz" / "orthanc_data" / "corte.dcm").write_text("imagem sintetica")
        for nome, texto in {"pg_dump": PG_DUMP, "pg_isready": PG_ISREADY, "pg_restore": "#!/bin/sh\nexit 0\n"}.items():
            (programas / nome).write_text(texto)
            (programas / nome).chmod(0o755)
        self.saida = tmp_path / "saida.txt"
        self.env = {
            **os.environ,
            "PATH": f"{programas}:{os.environ['PATH']}",
            "ESTADO": str(self.estado),
            "BACKUP_PASTA": str(self.backups),
            "BACKUP_RAIZ_ORTHANC": str(tmp_path / "raiz"),
            "BACKUP_ESPERA_BANCO_S": "1",
            "BACKUP_NOVA_TENTATIVA_S": "1",
            "BACKUP_PASSO_S": "1",
            **ajustes,
        }

    def __enter__(self):
        self._arquivo = self.saida.open("w")
        self.processo = subprocess.Popen(
            [*self.interpretador, str(SCRIPT)], env=self.env, stdout=self._arquivo, stderr=subprocess.STDOUT, start_new_session=True
        )
        return self

    def __exit__(self, *_):
        os.killpg(self.processo.pid, signal.SIGKILL)
        self.processo.wait()
        self._arquivo.close()

    def ligar_banco(self) -> None:
        (self.estado / "banco_no_ar").touch()

    def copias(self, tipo: str, padrao: str) -> list[Path]:
        return sorted((self.backups / tipo).glob(padrao))

    def esperar(self, condicao, segundos: float = 15) -> bool:
        limite = time.monotonic() + segundos
        while time.monotonic() < limite:
            if condicao():
                return True
            time.sleep(0.1)
        return False

    def texto(self) -> str:
        return self.saida.read_text()


def test_banco_pronto_copia_na_primeira_tentativa(tmp_path):
    with Ensaio(tmp_path) as ensaio:
        ensaio.ligar_banco()
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        assert len(ensaio.copias("postgres", "*.dump")) == 1
        assert len(ensaio.copias("orthanc", "*.tar.gz")) == 1


def test_banco_que_demora_a_ligar_e_esperado(tmp_path):
    with Ensaio(tmp_path, BACKUP_ESPERA_BANCO_S="20") as ensaio:
        time.sleep(1.5)
        assert ensaio.copias("postgres", "*.dump") == []
        ensaio.ligar_banco()
        assert ensaio.esperar(lambda: ensaio.copias("postgres", "*.dump")), ensaio.texto()
        assert "ERRO" not in ensaio.texto()


def test_falha_do_banco_tenta_de_novo_sem_esperar_o_dia_seguinte(tmp_path):
    with Ensaio(tmp_path) as ensaio:
        (ensaio.estado / "aceita_mas_falha").touch()  # aceita conexao, mas a copia falha
        assert ensaio.esperar(lambda: "ERRO no backup do Postgres" in ensaio.texto()), ensaio.texto()
        # as imagens nao esperam o banco e a rodada NAO se diz concluida
        assert ensaio.esperar(lambda: ensaio.copias("orthanc", "*.tar.gz")), ensaio.texto()
        assert ensaio.esperar(lambda: "Backup INCOMPLETO" in ensaio.texto()), ensaio.texto()
        assert "Backup concluido" not in ensaio.texto()

        ensaio.ligar_banco()
        assert ensaio.esperar(lambda: ensaio.copias("postgres", "*.dump")), ensaio.texto()
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        # a nova tentativa e so do banco: nao refaz a copia das imagens (varios GB)
        assert len(ensaio.copias("orthanc", "*.tar.gz")) == 1
        assert list(ensaio.backups.rglob("*.parcial")) == []


def test_falhas_nao_apagam_as_copias_boas(tmp_path):
    with Ensaio(tmp_path, BACKUP_RETENCAO="2") as ensaio:
        antigas = ensaio.backups / "postgres"
        antigas.mkdir(parents=True, exist_ok=True)
        for dia in ("01", "02"):
            (antigas / f"radix-imago-202612{dia}-000000.dump").write_text("copia boa")
        tentativas = ensaio.estado / "tentativas"
        assert ensaio.esperar(lambda: tentativas.exists() and len(tentativas.read_text().split()) >= 2), ensaio.texto()
        assert len(ensaio.copias("postgres", "*.dump")) == 2


def test_copias_de_antes_de_publicar_tem_conta_propria(tmp_path):
    """RDX-165: elas dividiam as mesmas vagas das diarias, e uma empurrava a outra para fora."""
    ensaio = Ensaio(tmp_path, BACKUP_RETENCAO="2", BACKUP_RETENCAO_PUBLICACAO="3")
    pasta = ensaio.backups / "postgres"
    pasta.mkdir(parents=True)
    agora = time.time()
    diarias = [f"radix-imago-2026120{n}-000000.dump" for n in (1, 2, 3)]
    publicacoes = [f"radix-imago-2026121{n}-000000-antes-da-producao{200 + n}.dump" for n in range(5)]
    for i, nome in enumerate(diarias + publicacoes):  # todas as de publicacao sao mais novas que as diarias
        (pasta / nome).write_text("copia boa")
        os.utime(pasta / nome, (agora - 1000 + i,) * 2)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    ficaram = {p.name for p in ensaio.copias("postgres", "*.dump")}
    assert {n for n in ficaram if "antes-da" in n} == set(publicacoes[2:])
    novas = {n for n in ficaram if "antes-da" not in n}
    assert len(novas) == 2 and diarias[2] in novas  # a de hoje e a mais nova das antigas


COPIAS = ["postgres/radix-imago-20261201-000000-antes-da-producao200.dump", "postgres/radix-imago-20261201-000000.dump",
          "orthanc/orthanc-dados-20261201-000000.tar.gz", "orthanc/orthanc-dados-20261201-000000.tar.gz.incompleto"]


@pytest.mark.parametrize("nome", COPIAS)
@pytest.mark.parametrize("dias, fica", [(12.5, True), (13.5, False), (60, False)])
def test_copia_respeita_o_prazo_da_politica(tmp_path, nome, dias, fica):
    """A Politica de Privacidade promete que dado apagado some das copias em ate 14 dias. So pela
    quantidade, as diarias passavam disso com o computador desligado por dias (RDX-258)."""
    ensaio = Ensaio(tmp_path)
    copia = ensaio.backups / nome
    copia.parent.mkdir(parents=True)
    copia.write_text("copia boa")
    os.utime(copia, (time.time() - dias * 86400,) * 2)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    assert copia.exists() is fica


def antiga(ensaio: Ensaio, nome: str, texto: str = "copia boa", dias: float = 30) -> Path:
    copia = ensaio.backups / nome
    copia.parent.mkdir(parents=True, exist_ok=True)
    copia.write_text(texto)
    os.utime(copia, (time.time() - dias * 86400,) * 2)
    return copia


def test_sem_copia_nova_a_vencida_fica(tmp_path):
    ensaio = Ensaio(tmp_path)
    banco = antiga(ensaio, "postgres/radix-imago-20261201-000000.dump")
    with ensaio:  # o banco nunca responde
        assert ensaio.esperar(lambda: ensaio.texto().count("ERRO no backup do Postgres") >= 2), ensaio.texto()
    assert banco.exists()


def test_copia_nova_bem_menor_nao_apaga_as_vencidas(tmp_path):
    """O sistema pode ter perdido dados com o computador parado: a copia velha seria a unica com eles."""
    ensaio = Ensaio(tmp_path, BACKUP_INTERVALO_S="1")
    banco = antiga(ensaio, "postgres/radix-imago-20261201-000000.dump", "x" * 1000)
    ensaio.ligar_banco()
    with ensaio:  # na segunda rodada ja ha outra copia pequena, e a grande continua
        assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 2), ensaio.texto()
    assert banco.exists() and "menos da metade do tamanho" in ensaio.texto()


def test_banco_parado_por_muito_tempo_nao_impede_as_imagens(tmp_path):
    with Ensaio(tmp_path, BACKUP_INTERVALO_S="4") as ensaio:
        assert ensaio.esperar(lambda: len(ensaio.copias("orthanc", "*.tar.gz")) >= 2, 25), ensaio.texto()
        assert ensaio.copias("postgres", "*.dump") == []
        assert "Backup concluido" not in ensaio.texto()


@pytest.mark.parametrize("interpretador", [("sh",), ("busybox", "sh")], ids=["sh", "busybox"])
@pytest.mark.parametrize("quantas, retencao", [(14, "14"), (1, "1")])
def test_copias_com_data_futura_nao_expulsam_a_nova(tmp_path, interpretador, quantas, retencao):
    """Relogio que voltou para tras: a copia recem-feita parecia a mais velha e era apagada na hora."""
    if not shutil.which(interpretador[0]):
        pytest.skip("sem BusyBox neste ambiente")
    ensaio = Ensaio(tmp_path, interpretador, BACKUP_RETENCAO=retencao, BACKUP_INTERVALO_S="1")
    for n in range(quantas):
        antiga(ensaio, f"postgres/radix-imago-20270101-0000{n:02}.dump", dias=-5)
        antiga(ensaio, f"orthanc/orthanc-dados-20270101-0000{n:02}.tar.gz", dias=-5)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 2), ensaio.texto()
        assert ensaio.processo.poll() is None
    for tipo, padrao in (("postgres", "*.dump"), ("orthanc", "*.tar.gz")):
        nomes = [c.name for c in ensaio.copias(tipo, padrao)]
        assert any("20270101" not in n for n in nomes) and int(retencao) <= len(nomes) <= int(retencao) + 1  # +1: parou no meio


@pytest.mark.parametrize("interpretador", [("sh",), ("busybox", "sh")], ids=["sh", "busybox"])
def test_sem_saber_o_tamanho_nao_apaga_nem_para(tmp_path, interpretador):
    if not shutil.which(interpretador[0]):
        pytest.skip("sem BusyBox neste ambiente")
    ensaio = Ensaio(tmp_path, interpretador, BACKUP_INTERVALO_S="1")
    velha = antiga(ensaio, "postgres/radix-imago-20261201-000000.dump")
    programa(ensaio, "stat", "#!/bin/sh\nexit 1\n")
    if interpretador[0] == "busybox":  # o dele e embutido: vale a funcao
        preparo = tmp_path / "preparo.sh"
        preparo.write_text('stat() { return 1; }\n. "$1"\n')
        ensaio.interpretador = (*interpretador, str(preparo))
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 2), ensaio.texto()
    assert velha.exists()


def test_copia_guardada_a_mao_numa_subpasta_fica(tmp_path):
    ensaio = Ensaio(tmp_path)
    guardada = antiga(ensaio, "postgres/guardar/especial.dump")
    vencida = antiga(ensaio, "postgres/radix-imago-20261201-000000.dump")
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    assert guardada.exists() and not vencida.exists() and "Apagadas 1 copia(s) com mais de 13 dias" in ensaio.texto()


def programa(ensaio: Ensaio, nome: str, texto: str) -> None:
    arquivo = Path(ensaio.env["PATH"].split(":")[0]) / nome
    arquivo.write_text(texto)
    arquivo.chmod(0o755)


def test_copia_do_banco_que_nao_ganha_o_nome_final_nao_e_sucesso(tmp_path):
    ensaio = Ensaio(tmp_path)
    ensaio.ligar_banco()
    verdadeiro = shutil.which("mv")
    programa(ensaio, "mv", f'#!/bin/sh\ncase "$1" in *.dump.*parcial) exit 1;; esac\nexec {verdadeiro} "$@"\n')
    with ensaio:
        assert ensaio.esperar(lambda: "sem copia do banco" in ensaio.texto()), ensaio.texto()
        assert "Postgres OK" not in ensaio.texto()
        assert "Backup concluido" not in ensaio.texto()


def test_copia_cortada_das_imagens_nao_ocupa_o_lugar_das_boas(tmp_path):
    ensaio = Ensaio(tmp_path, BACKUP_RETENCAO="2", BACKUP_INTERVALO_S="1")
    ensaio.ligar_banco()
    programa(ensaio, "tar", '#!/bin/sh\necho cortado > "$2"\nexit 1\n')
    boas = ensaio.backups / "orthanc"
    boas.mkdir(parents=True)
    for dia in ("01", "02"):
        (boas / f"orthanc-dados-202612{dia}-000000.tar.gz").write_text("copia boa")
    with ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("ERRO no backup do Orthanc") >= 3), ensaio.texto()
        assert "Backup concluido" not in ensaio.texto()
        assert "Postgres OK" in ensaio.texto()
    assert [a.read_text() for a in ensaio.copias("orthanc", "*.tar.gz")] == ["copia boa"] * 2
    assert len(ensaio.copias("orthanc", "*.incompleto")) <= 2  # a ultima e, se parou no meio, a anterior


def test_ensaio_de_restauracao_roda_uma_vez_e_repete_so_se_reprovar(tmp_path):
    script = tmp_path / "ensaio.sh"
    script.write_text(
        'echo x >> "$ESTADO/ensaios"\nmkdir -p "$BACKUP_PASTA/ensaio"\n'
        'if [ "$(wc -l < "$ESTADO/ensaios")" -ge 2 ]; then a=true; else a=false; fi\n'
        'echo "{\\"aprovado\\": $a}" > "$BACKUP_PASTA/ensaio/ultimo.json"\n[ "$a" = true ]\n'
    )
    ensaio = Ensaio(tmp_path, BACKUP_INTERVALO_S="1", BACKUP_ENSAIO=str(script))
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 5, 25), ensaio.texto()
    texto = ensaio.texto()
    assert texto.count("restauracao REPROVADO") == 1 and texto.count("restauracao APROVADO") == 1
    assert len((ensaio.estado / "ensaios").read_text().split()) == 2  # aprovado: so daqui a uma semana


def test_sem_copia_do_banco_nao_ensaia(tmp_path):
    script = tmp_path / "ensaio.sh"
    script.write_text('touch "$ESTADO/ensaiou"\n')
    with Ensaio(tmp_path, BACKUP_INTERVALO_S="2", BACKUP_ENSAIO=str(script)) as ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") >= 2), ensaio.texto()
        assert not (ensaio.estado / "ensaiou").exists()


@pytest.mark.parametrize("interpretador", [("sh",), ("busybox", "sh")], ids=["sh", "busybox"])
def test_ensaio_travado_nao_segura_as_copias(tmp_path, interpretador):
    """O programa travado e filho do ensaio: o limite precisa alcancar os dois."""
    if not shutil.which(interpretador[0]):
        pytest.skip("sem BusyBox neste ambiente")
    script = tmp_path / "ensaio.sh"
    script.write_text('trap "echo limpou >> $ESTADO/limpou; exit 1" TERM\nsleep 60\n')
    ajustes = {"BACKUP_INTERVALO_S": "1", "BACKUP_ENSAIO": str(script), "BACKUP_ENSAIO_LIMITE_S": "2"}
    ensaio = Ensaio(tmp_path, interpretador, **ajustes)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 2, 12), ensaio.texto()
    assert "Passou do limite" in ensaio.texto() and "REPROVADO" in ensaio.texto()
    assert (ensaio.estado / "limpou").exists()  # o ensaio teve chance de apagar o temporario


@pytest.mark.parametrize("interpretador", [("sh",), ("busybox", "sh")], ids=["sh", "busybox"])
def test_sono_interrompido_nao_comeca_rodada_extra(tmp_path, interpretador):
    """RDX-021: o fim de um processo adotado (o PostgreSQL de um ensaio rodado a mao) acorda o
    sleep do container, e uma rodada inteira de copias comecava fora de hora."""
    if not shutil.which(interpretador[0]):
        pytest.skip("sem BusyBox neste ambiente")
    ensaio = Ensaio(tmp_path, interpretador, BACKUP_INTERVALO_S="6")
    ensaio.ligar_banco()
    # acorda sempre antes da hora, como o do ash quando recebe o aviso
    programa(ensaio, "sleep", f"#!/bin/sh\nexec {shutil.which('sleep')} 0.2\n")
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        for _ in range(8):  # o do BusyBox e embutido: aqui vai o aviso de verdade
            os.kill(ensaio.processo.pid, signal.SIGCHLD)
            time.sleep(0.4)
        assert ensaio.texto().count("Iniciando backup") == 1, ensaio.texto()
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") == 2, 12), ensaio.texto()  # na hora certa


def test_ensaio_morto_a_forca_nao_some(tmp_path):
    """RDX-021: morto sem poder avisar, o resultado antigo (aprovado) continuava na tela."""
    script = tmp_path / "ensaio.sh"
    script.write_text(
        'mkdir -p "$BACKUP_PASTA/ensaio"\n'
        'if [ "${1:-}" = "--interrompido" ]; then echo x >> "$ESTADO/interrompidos"; rm -f "$2"; exit 0; fi\n'
        'touch "$BACKUP_PASTA/ensaio/em-andamento.$$"\nkill -KILL $$\n'
    )
    ensaio = Ensaio(tmp_path, BACKUP_ENSAIO=str(script))
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: (ensaio.estado / "interrompidos").exists()), ensaio.texto()
    assert "REPROVADO" in ensaio.texto()


@pytest.mark.parametrize("marca, idade_h", [("em-andamento", 3), ("em-andamento.4194303", 0)], ids=["formato antigo", "processo que nao existe"])
def test_marca_de_ensaio_que_parou_com_o_computador_repete_o_ensaio(tmp_path, marca, idade_h):
    script = tmp_path / "ensaio.sh"
    script.write_text(
        'if [ "${1:-}" = "--interrompido" ]; then echo x >> "$ESTADO/interrompidos"; rm "$2"\n'
        'echo "{\\"aprovado\\": false}" > "$BACKUP_PASTA/ensaio/ultimo.json"; exit 0; fi\necho x >> "$ESTADO/ensaios"\n'
    )
    ensaio = Ensaio(tmp_path, BACKUP_ENSAIO=str(script))
    pasta = ensaio.backups / "ensaio"
    pasta.mkdir(parents=True)
    (pasta / "ultimo.json").write_text('{"aprovado": true}')  # recente: sem a marca, nao repetiria
    (pasta / marca).touch()
    os.utime(pasta / marca, (time.time() - idade_h * 3600,) * 2)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: (ensaio.estado / "ensaios").exists()), ensaio.texto()
    assert (ensaio.estado / "interrompidos").exists() and "foi interrompido" in ensaio.texto()


@pytest.mark.parametrize("interpretador", [("sh",), ("busybox", "sh")], ids=["sh", "busybox"])
def test_ensaio_rodando_a_mao_nao_e_dado_como_interrompido(tmp_path, interpretador):
    """RDX-168: com COMPLETO=1 ele passa de meia hora; a idade da marca nao diz que morreu."""
    if not shutil.which(interpretador[0]):
        pytest.skip("sem BusyBox neste ambiente")
    script = tmp_path / "ensaio.sh"
    script.write_text('if [ "$1" = a-mao ]; then sleep 60; fi\necho "$1" >> "$ESTADO/chamadas"\n')
    ensaio = Ensaio(tmp_path, interpretador, BACKUP_ENSAIO=str(script), BACKUP_INTERVALO_S="1")
    pasta = ensaio.backups / "ensaio"
    pasta.mkdir(parents=True)
    (pasta / "ultimo.json").write_text('{"aprovado": true}')
    ensaio.ligar_banco()
    a_mao = subprocess.Popen(["sh", str(script), "a-mao"], env=ensaio.env, start_new_session=True)
    marca = pasta / f"em-andamento.{a_mao.pid}"
    marca.touch()
    os.utime(marca, (time.time() - 3 * 3600,) * 2)
    try:
        with ensaio:
            assert ensaio.esperar(lambda: ensaio.texto().count("Backup concluido") >= 2), ensaio.texto()
            assert not (ensaio.estado / "chamadas").exists()
            # o numero do processo passou a ser de outro programa: ai, sim, ele morreu
            marca.rename(pasta / f"em-andamento.{os.getpid()}")
            assert ensaio.esperar(lambda: (ensaio.estado / "chamadas").exists()), ensaio.texto()
            assert "--interrompido" in (ensaio.estado / "chamadas").read_text()
    finally:
        os.killpg(a_mao.pid, signal.SIGKILL)
        a_mao.wait()


RELOGIO = '''#!/bin/sh
if [ "$1" = "+%s" ]; then echo $(($({data} +%s) + $(cat "$ESTADO/acerto" 2>/dev/null || echo 0))); else exec {data} "$@"; fi
'''


def com_relogio_falso(tmp_path: Path, interpretador: str, **ajustes: str) -> Ensaio:
    """O BusyBox usa o proprio date, e nao o da pasta de programas: sem a funcao, o relogio dele nao mudava (RDX-258)."""
    if not shutil.which(interpretador):
        pytest.skip("sem BusyBox neste ambiente")
    partes = ("sh",)
    if interpretador == "busybox":
        preparo = tmp_path / "preparo.sh"
        preparo.write_text(f'date() {{ "{tmp_path}/programas/date" "$@"; }}\n. "$1"\n')
        partes = ("busybox", "sh", str(preparo))
    ensaio = Ensaio(tmp_path, partes, **ajustes)
    programa(ensaio, "date", RELOGIO.format(data=shutil.which("date")))
    ensaio.ligar_banco()
    return ensaio


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
@pytest.mark.parametrize("acerto_s", [-3, -7200])
def test_atrasar_o_relogio_no_meio_da_espera_nao_atrasa_a_proxima_copia(tmp_path, interpretador, acerto_s):
    """RDX-168: a espera recomecava, e a proxima copia podia demorar ate 48 horas."""
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="5")
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        comeco = time.monotonic()
        time.sleep(1)
        (ensaio.estado / "acerto").write_text(str(acerto_s))
        os.kill(ensaio.processo.pid, signal.SIGCHLD)
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") == 2, 20), ensaio.texto()
        assert 3 < time.monotonic() - comeco < 6.5


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
def test_atrasar_o_relogio_durante_a_rodada_nao_atrasa_a_proxima_copia(tmp_path, interpretador):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="5")
    programa(ensaio, "pg_restore", '#!/bin/sh\nsleep 1\necho -7200 > "$ESTADO/acerto"\n')  # no meio da copia do banco
    with ensaio:
        assert ensaio.esperar(lambda: "Iniciando backup" in ensaio.texto()), ensaio.texto()
        comeco = time.monotonic()
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") == 2, 20), ensaio.texto()
        assert (ensaio.estado / "acerto").exists() and 3 < time.monotonic() - comeco < 7.5


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
def test_computador_suspenso_na_espera_atrasa_no_maximo_um_pedaco(tmp_path, interpretador):
    """RDX-258: ao acordar, o relogio ja passou da hora, mas o sleep em curso nao sabe disso. Aqui o
    relogio salta 1 dia no meio de um sono que duraria 60 s."""
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="60", BACKUP_SONO_MAXIMO_S="2")
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        time.sleep(0.5)
        (ensaio.estado / "acerto").write_text("86400")
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") == 2, 8), ensaio.texto()


# ---------------------------------------------------------------- hora marcada (RDX-280)
def hora_de(horas_atras: int) -> str:
    """a hora cheia de Brasilia que passou ha `horas_atras` horas (e mais alguns minutos)"""
    if ate_a_hora_cheia() < 40:  # no meio do teste a hora viraria, e a copia sairia de verdade
        time.sleep(ate_a_hora_cheia() + 1)
    return str(time.gmtime(time.time() - (horas_atras + 3) * 3600).tm_hour)


def ate_a_hora_cheia() -> int:
    return 3600 - int(time.time()) % 3600


def guardar(ensaio: Ensaio, horas: float, nomes=("postgres/radix-imago-20260101-030000.dump", "orthanc/orthanc-dados-20260101-030000.tar.gz")) -> None:
    for nome in nomes:
        arquivo = ensaio.backups / nome
        arquivo.parent.mkdir(parents=True, exist_ok=True)
        arquivo.write_text("copia do banco")
        quando = time.time() - horas * 3600
        os.utime(arquivo, (quando, quando))


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
def test_reiniciar_nao_repete_a_copia_do_dia(tmp_path, interpretador):
    """a rodada contava 24 h do reinicio: reiniciado as 15h18, copiava todo dia nessa hora, com o ditado lento"""
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_HORA=hora_de(2))
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    with ensaio:
        assert ensaio.esperar(lambda: "A copia do dia ja foi feita" in ensaio.texto()), ensaio.texto()
        time.sleep(1)
        assert "Iniciando backup" not in ensaio.texto()
    assert len(ensaio.copias("orthanc", "*.tar.gz")) == 1


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
@pytest.mark.parametrize(
    "preparo",
    [
        pytest.param(lambda e: guardar(e, 5), id="a ultima e de antes da hora"),
        pytest.param(lambda e: guardar(e, -500), id="copias com data futura"),
        pytest.param(lambda e: guardar(e, 0.1, ("postgres/radix-imago-x-antes-da-producao1.dump", "orthanc/orthanc-dados-x.tar.gz")), id="so a de antes de publicar"),
        pytest.param(lambda e: guardar(e, 0.1, ("postgres/radix-imago-x.dump",)), id="faltam as imagens"),
    ],
)
def test_ligado_depois_da_hora_sem_a_copia_do_dia_copia_ja(tmp_path, interpretador, preparo):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_HORA=hora_de(2))
    preparo(ensaio)
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
def test_a_copia_comeca_na_hora_marcada_e_uma_vez_so(tmp_path, interpretador):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_HORA=hora_de(-1), BACKUP_SONO_MAXIMO_S="1")
    guardar(ensaio, 1)
    with ensaio:
        assert ensaio.esperar(lambda: "A copia do dia ja foi feita" in ensaio.texto()), ensaio.texto()
        (ensaio.estado / "acerto").write_text(str(ate_a_hora_cheia() - 4))  # 4 s antes da hora
        time.sleep(1.5)
        assert "Iniciando backup" not in ensaio.texto()
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto(), 10), ensaio.texto()
        time.sleep(2)
        assert ensaio.texto().count("Iniciando backup") == 1
        # e no dia seguinte, de novo na hora
        (ensaio.estado / "acerto").write_text(str(ate_a_hora_cheia() + 86400))
        assert ensaio.esperar(lambda: ensaio.texto().count("Iniciando backup") == 2, 8), ensaio.texto()


@pytest.mark.parametrize("interpretador", ["sh", "busybox"])
def test_acordar_segundos_antes_da_hora_nao_copia_duas_vezes(tmp_path, interpretador):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_HORA=hora_de(-1), BACKUP_SONO_MAXIMO_S="1")
    (ensaio.estado / "acerto").write_text(str(ate_a_hora_cheia() - 30))
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        (ensaio.estado / "acerto").write_text(str(ate_a_hora_cheia() + 60))
        time.sleep(3)
        assert ensaio.texto().count("Iniciando backup") == 1


@pytest.mark.parametrize("hora,usada", [("08", "8"), ("0", "0"), ("00", "0"), ("24", "3"), ("tres", "3")])
def test_hora_escrita_de_varios_jeitos(tmp_path, hora, usada):
    ensaio = Ensaio(tmp_path, BACKUP_HORA=hora)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
        assert f"Copia diaria as {usada}h" in ensaio.texto()
        assert ("AVISO: BACKUP_HORA" in ensaio.texto()) == (hora in ("24", "tres"))


@pytest.mark.parametrize("banco,saida", [(True, 0), (False, 1)])
def test_copia_pedida_na_hora_faz_uma_e_termina(tmp_path, banco, saida):
    ensaio = Ensaio(tmp_path, BACKUP_ESPERA_BANCO_S="0")
    if banco:
        ensaio.ligar_banco()
    r = subprocess.run(["sh", str(SCRIPT), "--agora"], env=ensaio.env, capture_output=True, text=True, timeout=30)
    assert r.returncode == saida, r.stdout + r.stderr
    assert len(ensaio.copias("postgres", "*.dump")) == int(banco)
    assert len(ensaio.copias("orthanc", "*.tar.gz")) == 1


# ---------------------------------------------------------------- sobras das revisoes dos PRs 847 e 857 (RDX-276)
AMBOS = pytest.mark.parametrize("interpretador", ["sh", "busybox"])


@AMBOS
def test_vencida_que_nao_sai_nao_e_contada_como_apagada(tmp_path, interpretador):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="60")
    presa = antiga(ensaio, "postgres/radix-imago-20261201-000000.dump")
    antiga(ensaio, "postgres/radix-imago-20261202-000000.dump")
    programa(ensaio, "rm", '#!/bin/sh\ncase "$*" in *20261201*) exit 1 ;; esac\nexec /bin/rm "$@"\n')
    if interpretador == "busybox":  # o find dele chama o rm embutido
        programa(ensaio, "find", '#!/bin/sh\nexec /usr/bin/find "$@"\n')
        preparo = tmp_path / "preparo.sh"
        preparo.write_text(f'find() {{ "{tmp_path}/programas/find" "$@"; }}\n' + preparo.read_text())
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    assert presa.exists() and "Apagadas 1 copia(s)" in ensaio.texto()
    assert "AVISO: 1 copia(s) com mais de 13 dias nao puderam ser apagadas" in ensaio.texto()


@AMBOS
def test_copias_com_data_futura_saem_antes_das_de_verdade(tmp_path, interpretador):
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="60", BACKUP_RETENCAO="3", BACKUP_RETENCAO_PUBLICACAO="3")
    for n in range(4):
        antiga(ensaio, f"postgres/radix-imago-2027010{n}-000000.dump", dias=-5 - n)
        antiga(ensaio, f"postgres/radix-imago-2027010{n}-000000-antes-da-producao{n}.dump", dias=-5 - n)
        antiga(ensaio, f"orthanc/orthanc-dados-2027010{n}-000000.tar.gz", dias=-5 - n)
    antiga(ensaio, "postgres/radix-imago-20261229-000000.dump", dias=1)
    antiga(ensaio, "postgres/radix-imago-20261230-000000-antes-da-producao9.dump", dias=0)
    antiga(ensaio, "orthanc/orthanc-dados-20261229-000000.tar.gz", dias=1)
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    bancos = [c.name for c in ensaio.copias("postgres", "*.dump")]
    diarias = [n for n in bancos if "antes-da" not in n]
    assert "radix-imago-20261229-000000.dump" in diarias and len(diarias) == 3 and sum("202701" in n for n in diarias) == 1
    publicacoes = [n for n in bancos if "antes-da" in n]
    assert "radix-imago-20261230-000000-antes-da-producao9.dump" in publicacoes and len(publicacoes) == 3
    imagens = [c.name for c in ensaio.copias("orthanc", "*.tar.gz")]
    assert "orthanc-dados-20261229-000000.tar.gz" in imagens and len(imagens) == 3


@pytest.mark.parametrize("fuso, aviso", [("abc", True), ("-13", True), ("-3.5", True), ("-04", False), ("08", False), (" ", True), ("-3", False), ("2", False)])
def test_fuso_errado_nao_deixa_sem_copia(tmp_path, fuso, aviso):
    ensaio = Ensaio(tmp_path, BACKUP_FUSO_H=fuso)
    ensaio.ligar_banco()
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    assert ("AVISO: BACKUP_FUSO_H" in ensaio.texto()) == aviso


def test_copia_pedida_no_mesmo_segundo_da_diaria_nao_estraga_nenhuma(tmp_path):
    ensaio = Ensaio(tmp_path)
    ensaio.ligar_banco()
    programa(ensaio, "date", '#!/bin/sh\ncase "$1" in +%Y%m%d-*) echo 20261230-030000 ;; *) exec /bin/date "$@" ;; esac\n')
    programa(ensaio, "pg_restore", "#!/bin/sh\nsleep 1\n")
    pedidos = [subprocess.Popen(["sh", str(SCRIPT), "--agora"], env=ensaio.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for _ in range(2)]
    saidas = [p.communicate(timeout=30)[0] for p in pedidos]
    assert [p.returncode for p in pedidos] == [0, 0], saidas
    assert [c.name for c in (ensaio.backups / "postgres").iterdir()] == ["radix-imago-20261230-030000.dump"]


@AMBOS
def test_relogio_atrasado_nao_apaga_a_copia_boa_mais_nova(tmp_path, interpretador):
    """com o relogio 3 dias atrasado, a copia feita antes da ultima publicacao parece do futuro"""
    ensaio = com_relogio_falso(tmp_path, interpretador, BACKUP_INTERVALO_S="60")
    (ensaio.estado / "acerto").write_text(str(-3 * 86400))
    for n in range(10):
        antiga(ensaio, f"postgres/radix-imago-2026122{n}-000000-antes-da-producao{200 + n}.dump", dias=12 - n / 2)
    boa = antiga(ensaio, "postgres/radix-imago-20261230-000000-antes-da-producao220.dump", dias=0)
    with ensaio:
        assert ensaio.esperar(lambda: "Backup concluido" in ensaio.texto()), ensaio.texto()
    ficaram = ensaio.copias("postgres", "*-antes-da-*")
    assert boa in ficaram and len(ficaram) == 10
