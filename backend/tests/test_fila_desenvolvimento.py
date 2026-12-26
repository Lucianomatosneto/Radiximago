"""
Fila persistente de desenvolvimento (desenvolvimento/fila.py).

Confere as regras (nivel 3 so com autorizacao, uma tarefa por vez, limite de
tentativas, revisao por outra pessoa) e o armazenamento, com um repositorio Git
temporario no lugar do GitHub. Nao usa rede nem banco.
"""

import importlib.util
import json
import re
import shlex
import subprocess
from datetime import timedelta
from pathlib import Path

import pytest

ARQUIVO = Path(__file__).resolve().parents[2] / "desenvolvimento" / "fila.py"
if not ARQUIVO.exists():
    pytest.skip("desenvolvimento/ nao disponivel neste ambiente", allow_module_level=True)

_spec = importlib.util.spec_from_file_location("fila_desenvolvimento", ARQUIVO)
fila = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fila)

SHA = "a" * 40
CRITERIOS = dict.fromkeys(fila.CRITERIOS_REVISAO, "conferido no codigo")


def criar(todas, prioridade="P1", estado="planejada", **extra):
    t = fila.nova_tarefa(todas, "titulo", prioridade, "teste", ["funciona"], **extra)
    t["estado"] = estado
    todas[t["id"]] = t
    return t


def revisao(veredito="aprovado", sha=SHA):
    return fila.nova_revisao(1, sha, "dev", "revisor", veredito, CRITERIOS, [])


def pr(**extra):
    return {"state": "open", "draft": False, "mergeable": True, "base": {"ref": "redesign-ui"}, "head": {"sha": SHA}, **extra}


VERDES = dict.fromkeys(fila.VERIFICACOES, "success")


# --- regras ---


def test_proxima_segue_prioridade_e_dependencia():
    todas = {}
    criar(todas, "P2")
    base = criar(todas, "P1", estado="backlog")
    criar(todas, "P0", depende=[base["id"]])
    assert fila.proxima(todas)["id"] == "RDX-001"
    base["estado"] = "concluida"
    assert fila.proxima(todas)["id"] == "RDX-003"


def test_nivel_3_exige_autorizacao():
    todas = {}
    t = criar(todas, nivel=3)
    assert fila.proxima(todas) is None
    with pytest.raises(fila.Recusado, match="autorizacao"):
        fila.pegar(t, todas, "s1")
    t["autorizacao"] = "Luciano, 22/12: autorizo"
    fila.pegar(t, todas, "s1")
    assert t["estado"] == "em_desenvolvimento"


def test_uma_tarefa_por_vez_e_retomada_de_sessao_que_sumiu():
    todas = {}
    primeira, segunda = criar(todas), criar(todas)
    fila.pegar(primeira, todas, "s1")
    with pytest.raises(fila.Recusado, match="uma por vez"):
        fila.pegar(segunda, todas, "s2")
    primeira["reservada_em"] = (fila.agora() - timedelta(hours=fila.HORAS_RESERVA + 1)).isoformat()
    fila.pegar(primeira, todas, "s2")
    assert primeira["responsavel"] == "s2" and primeira["tentativas"] == 2


def test_limite_de_tentativas():
    todas = {}
    t = criar(todas)
    t["tentativas"] = fila.MAXIMO_TENTATIVAS
    with pytest.raises(fila.Recusado, match="tentativas"):
        fila.pegar(t, todas, "s1")


def test_nao_pula_etapas_nem_entra_em_desenvolvimento_sem_reserva():
    todas = {}
    t = criar(todas)
    for destino in ("concluida", "em_revisao", "em_desenvolvimento"):
        with pytest.raises(fila.Recusado):
            fila.mover(t, todas, destino, "s1", "x", [])


def test_concluir_exige_evidencia_e_revisao_aprovada():
    todas = {}
    t = criar(todas, estado="em_revisao")
    with pytest.raises(fila.Recusado, match="evidencia"):
        fila.mover(t, todas, "concluida", "s1", "x", [])
    with pytest.raises(fila.Recusado, match="revisao"):
        fila.mover(t, todas, "concluida", "s1", "x", [revisao("reprovado")], evidencia="7 verdes", pr=1)
    fila.mover(t, todas, "concluida", "s1", "x", [revisao()], evidencia="7 verdes", pr=1)
    assert t["estado"] == "concluida"


@pytest.mark.parametrize("revisoes", [["aprovado", "reprovado"], []])
def test_concluir_olha_a_ultima_revisao(revisoes):
    todas = {}
    t = criar(todas, estado="em_revisao")
    with pytest.raises(fila.Recusado, match="ultima revisao"):
        fila.mover(t, todas, "concluida", "s1", "x", [revisao(v) for v in revisoes], evidencia="ok", pr=1)


def test_concluir_sem_pr_exige_motivo():
    todas = {}
    t = criar(todas, estado="em_revisao")
    with pytest.raises(fila.Recusado, match="--sem-pr"):
        fila.mover(t, todas, "concluida", "s1", "x", [], evidencia="ok")
    fila.mover(t, todas, "concluida", "s1", "x", [], evidencia="ok", sem_pr="configuracao no site")
    assert "configuracao no site" in t["historico"][-1]["o_que"]


@pytest.mark.parametrize(
    ("origem", "destino"),
    [("aguardando_autorizacao", "em_revisao"), ("aguardando_autorizacao", "concluida"), ("em_testes", "em_desenvolvimento")],
)
def test_mover_nao_contorna_a_autorizacao_do_nivel_3(origem, destino):
    todas = {}
    t = criar(todas, estado=origem, nivel=3)
    with pytest.raises(fila.Recusado, match="autorizacao"):
        fila.mover(t, todas, destino, "s1", "x", [], evidencia="ok", sem_pr="x")
    t["autorizacao"] = "Luciano, 22/12: autorizo"
    fila.mover(t, todas, destino, "s1", "x", [], evidencia="ok", sem_pr="x")
    assert t["estado"] == destino


def test_mover_respeita_uma_por_vez_e_quem_reservou():
    todas = {}
    primeira, segunda = criar(todas, estado="em_testes"), criar(todas)
    fila.pegar(segunda, todas, "s2")
    with pytest.raises(fila.Recusado, match="uma por vez"):
        fila.mover(primeira, todas, "em_desenvolvimento", "s1", "x", [])
    with pytest.raises(fila.Recusado, match="reservada por 's2'"):
        fila.mover(segunda, todas, "em_testes", "s1", "x", [])


def test_tarefa_reavaliada_pode_ser_pega_de_novo():
    todas = {}
    t = criar(todas, estado="bloqueada")
    t["tentativas"] = fila.MAXIMO_TENTATIVAS
    fila.mover(t, todas, "planejada", "s1", "dividida em duas", [])
    fila.pegar(t, todas, "s1")
    assert t["tentativas"] == 1


def test_comandos_do_guia_funcionam():
    guia = (ARQUIVO.parent / "README.md").read_text(encoding="utf-8")
    comandos = re.findall(r"`((?:mover|pegar|revisar|pode-integrar) [^`]+)`", guia)
    assert len(comandos) >= 5
    for comando in comandos:
        fila.montar_argumentos().parse_args(shlex.split(comando))


def test_toda_tarefa_tem_criterio_e_dependencia_real():
    with pytest.raises(fila.Recusado, match="criterio"):
        fila.nova_tarefa({}, "t", "P1", "c", [])
    with pytest.raises(fila.Recusado, match="inexistente"):
        fila.nova_tarefa({}, "t", "P1", "c", ["ok"], depende=["RDX-999"])


# --- revisao e integracao ---


def test_ninguem_revisa_o_proprio_codigo():
    with pytest.raises(fila.Recusado, match="propria"):
        fila.nova_revisao(1, SHA, "Coordenadora", "coordenadora ", "aprovado", CRITERIOS, [])


def test_revisao_incompleta_e_recusada():
    with pytest.raises(fila.Recusado, match="seguranca"):
        fila.nova_revisao(1, SHA, "dev", "rev", "aprovado", {**CRITERIOS, "seguranca": " "}, [])


@pytest.mark.parametrize("numero", ["7", True, 0, None])
def test_numero_do_pr_precisa_ser_numero(numero):
    """"7" e 7 dariam o mesmo arquivo: a revisao nova apagaria as anteriores."""
    with pytest.raises(fila.Recusado, match="numero"):
        fila.nova_revisao(numero, SHA, "dev", "rev", "aprovado", CRITERIOS, [])


def test_pode_integrar_so_com_tudo_certo():
    assert fila.impedimentos(pr(), VERDES, [revisao()]) == []


@pytest.mark.parametrize(
    ("mudanca", "verificacoes", "revisoes", "esperado"),
    [
        ({}, {**VERDES, "playwright": "failure"}, [revisao()], "playwright"),
        ({}, {k: v for k, v in VERDES.items() if k != "seguranca"}, [revisao()], "seguranca"),
        ({}, VERDES, [], "falta revisao"),
        ({}, VERDES, [revisao(sha="b" * 40)], "falta revisao"),  # codigo mudou depois da revisao
        ({}, VERDES, [revisao(), revisao("reprovado")], "reprovou"),
        ({"base": {"ref": "producao190"}}, VERDES, [revisao()], "producao190"),
        ({"mergeable": None}, VERDES, [revisao()], "conflito"),
        ({"draft": True}, VERDES, [revisao()], "rascunho"),
    ],
)
def test_impedimentos(mudanca, verificacoes, revisoes, esperado):
    assert any(esperado in p for p in fila.impedimentos(pr(**mudanca), verificacoes, revisoes))


# --- armazenamento ---


def git(pasta, *args):
    subprocess.run(["git", "-C", str(pasta), "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
                   check=True, capture_output=True)


@pytest.fixture
def repos(tmp_path):
    """Um 'GitHub' de mentira e duas sessoes, cada uma com a sua copia."""
    origem = tmp_path / "origem.git"
    subprocess.run(["git", "init", "-q", "--bare", str(origem)], check=True)
    semente = tmp_path / "semente"
    subprocess.run(["git", "init", "-q", str(semente)], check=True)
    git(semente, "checkout", "-q", "-b", fila.RAMO)
    (semente / "tarefas").mkdir()
    (semente / "tarefas" / "LEIA-ME.md").write_text("fila")
    git(semente, "add", ".")
    git(semente, "commit", "-q", "-m", "inicio")
    git(semente, "push", "-q", str(origem), fila.RAMO)
    copias = []
    for nome in ("s1", "s2"):
        copia = tmp_path / nome
        subprocess.run(["git", "clone", "-q", "-b", fila.RAMO, str(origem), str(copia)], check=True, capture_output=True)
        git(copia, "config", "user.name", nome)
        git(copia, "config", "user.email", f"{nome}@example.com")
        copias.append(copia)
    return copias


def rodar(repo, monkeypatch, *args):
    monkeypatch.setenv("RADIX_REPO", str(repo))
    return fila.principal(list(args))


def test_tarefa_sobrevive_e_aparece_em_outra_sessao(repos, monkeypatch, capsys):
    s1, s2 = repos
    nova = ("nova", "--titulo", "Backup", "--prioridade", "P0", "--categoria", "infra", "--criterio", "restaura", "--quem", "s1")
    assert rodar(s1, monkeypatch, *nova) == 0
    assert rodar(s1, monkeypatch, "mover", "RDX-001", "planejada", "--nota", "ok", "--quem", "s1") == 0
    assert rodar(s2, monkeypatch, "pegar", "RDX-001", "--quem", "s2") == 0
    assert rodar(s1, monkeypatch, "pegar", "RDX-001", "--quem", "s1") == 2  # ja reservada
    capsys.readouterr()
    rodar(s1, monkeypatch, "mostrar", "RDX-001")
    assert json.loads(capsys.readouterr().out)["responsavel"] == "s2"


def test_gravacao_simultanea_nao_perde_nada(repos):
    """A s2 grava no meio da operacao da s1: a s1 tem de reler e refazer."""
    s1, s2 = (fila.Fila(r) for r in repos)
    chamadas = []

    def da_s2(tarefas, _):
        criar(tarefas)

    def da_s1(tarefas, _):
        chamadas.append(len(tarefas))
        if len(chamadas) == 1:
            s2.alterar(da_s2, "s2")
        criar(tarefas)

    s1.alterar(da_s1, "s1")
    assert chamadas == [0, 1]
    assert sorted(s2.ler()[0]) == ["RDX-001", "RDX-002"]


def test_a_bancada_em_partes_continua_sendo_uma_verificacao_so():
    """RDX-160: as partes rodam ao mesmo tempo, e a verificacao que libera o PR depende de todas."""
    texto = (ARQUIVO.parents[1] / ".github" / "workflows" / "testes-visualizador.yml").read_text(encoding="utf-8")
    partes, final = texto.split("\n  bancada-ohif:\n")
    assert "name: Bancada do visualizador (OHIF de verdade)\n" in final and "Bancada do visualizador (OHIF de verdade)" in fila.VERIFICACOES
    assert "needs: partes\n" in final and "if: always()\n" in final  # sem o always, parte reprovada deixaria a verificacao pulada
    assert "${{ needs.partes.result }}" in final and 'test "$RESULTADO" = "success"' in final
    # nenhum pedaco da Estacao fica de fora, e nada e tolerado
    pedacos = re.findall(r"--shard=(\d+)/(\d+)", partes)
    assert pedacos and [int(n) for n, _ in pedacos] == list(range(1, len(pedacos) + 1)) and {int(t) for _, t in pedacos} == {len(pedacos)}
    assert "npm run ohif" in partes and "continue-on-error" not in texto
