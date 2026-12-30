"""Vigia do site (auditoria/scripts/vigiar_site.py, RDX-010): queda simulada gera UM aviso; a volta fecha."""
import http.client
import importlib.util
import io
import urllib.error
from email.message import Message
from pathlib import Path

import pytest

CAMINHO = Path(__file__).resolve().parents[2] / "auditoria" / "scripts" / "vigiar_site.py"
if not CAMINHO.exists():
    pytest.skip("auditoria/ nao disponivel neste ambiente", allow_module_level=True)

spec = importlib.util.spec_from_file_location("vigiar_site", CAMINHO)
vigia = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vigia)

SITIOS = {"tela de entrada": "https://app.exemplo.test/login", "servidor": "https://api.exemplo.test/health"}


class Resposta(io.BytesIO):
    status = 200


def erro_http(codigo, **cabecalhos):
    mensagem = Message()
    for nome, valor in cabecalhos.items():
        mensagem[nome.replace("_", "-")] = valor
    return urllib.error.HTTPError("https://exemplo.test", codigo, "erro", mensagem, None)


def site(*respostas_por_rodada):
    """Cada rodada: uma excecao (cai) ou None (responde). A ultima se repete."""
    chamadas = {}

    def abrir(pedido, timeout):
        assert timeout
        n = chamadas.get(pedido.full_url, 0)
        chamadas[pedido.full_url] = n + 1
        r = respostas_por_rodada[min(n, len(respostas_por_rodada) - 1)]
        if r is not None:
            raise r
        return Resposta()

    abrir.chamadas = chamadas
    return abrir


class GitHubFalso:
    def __init__(self, issues=()):
        self.issues, self.feito, self.comentarios = list(issues), [], {}

    def __call__(self, caminho, metodo="GET", dados=None):
        if metodo == "GET" and caminho.startswith("issues?"):
            return [i for i in self.issues if i["state"] == "open"]
        if metodo == "GET":
            numero, *resto = caminho.split("?")[0].removeprefix("issues/").split("/")
            aviso = next(i for i in self.issues if i["number"] == int(numero))
            pagina = int(caminho.split("page=")[-1]) if resto else 0
            return self.comentarios.setdefault(int(numero), [])[100 * (pagina - 1):100 * pagina] if resto else aviso
        self.feito.append((metodo, caminho, dados))
        if caminho == "issues":
            novo = {"number": 900 + len(self.issues), "state": "open", "user": {"login": vigia.ROBO}, **dados}
            self.issues.append(novo)
            return novo
        if caminho.endswith("/comments"):
            self.comentarios.setdefault(int(caminho.split("/")[1]), []).append({"user": {"login": vigia.ROBO}, **dados})
        if metodo == "PATCH":
            next(i for i in self.issues if caminho == f"issues/{i['number']}").update(dados)
        return {}


def conferir_e_agir(abrir, github):
    return vigia.agir(vigia.situacao(SITIOS, abrir, lambda s: None), github)


@pytest.mark.parametrize("queda", [erro_http(530), erro_http(502), erro_http(404), urllib.error.URLError("x"), TimeoutError(), http.client.BadStatusLine("x")])
def test_queda_simulada_gera_um_aviso_e_a_volta_fecha(queda):
    github = GitHubFalso()
    assert "aberto" in conferir_e_agir(site(queda), github)
    [(metodo, caminho, dados)] = github.feito
    assert (metodo, caminho, dados["title"], dados["assignees"]) == ("POST", "issues", vigia.TITULO, [vigia.RESPONSAVEL])

    # continua fora: nenhum aviso novo, nenhum e-mail a mais
    conferir_e_agir(site(queda), github)
    assert len(github.feito) == 1

    assert "voltou" in conferir_e_agir(site(None), github)
    assert [f[0] for f in github.feito] == ["POST", "PATCH", "POST"]
    assert github.issues[0]["state"] == "closed"

    # nova queda depois da volta: aviso novo
    conferir_e_agir(site(queda), github)
    assert [i["state"] for i in github.issues] == ["closed", "open"]


def test_no_ar_nao_faz_nada_e_confere_uma_vez_so():
    github, abrir = GitHubFalso(), site(None)
    assert conferir_e_agir(abrir, github) == "no ar"
    assert github.feito == [] and set(abrir.chamadas.values()) == {1}


def test_tropeco_curto_nao_vira_aviso():
    github = GitHubFalso()
    assert conferir_e_agir(site(erro_http(502), TimeoutError(), None), github) == "no ar"
    assert github.feito == []


def test_so_um_dos_enderecos_fora_ja_avisa():
    def abrir(pedido, timeout):
        if "api." in pedido.full_url:
            raise erro_http(530)
        return Resposta()

    github = GitHubFalso()
    conferir_e_agir(abrir, github)
    assert "servidor: fora do ar (respondeu erro 530)" in github.feito[0][2]["body"]
    assert "tela de entrada: no ar" in github.feito[0][2]["body"]


@pytest.mark.parametrize("barreira", [erro_http(403, cf_mitigated="challenge"), erro_http(429)])
def test_barreira_da_cloudflare_nao_abre_nem_fecha_aviso(barreira):
    barrada = site(barreira)
    github = GitHubFalso()
    assert "sem certeza" in conferir_e_agir(barrada, github)
    conferir_e_agir(site(erro_http(530)), github)
    conferir_e_agir(site(barreira), github)
    assert github.issues[0]["state"] == "open" and len(github.feito) == 1


def test_titulo_igual_escrito_por_outra_pessoa_nao_conta():
    github = GitHubFalso([{"number": 5, "title": vigia.TITULO, "state": "open", "user": {"login": "visitante"}}])
    conferir_e_agir(site(erro_http(530)), github)
    assert len(github.issues) == 2
    conferir_e_agir(site(None), github)
    assert github.issues[0]["state"] == "open"


def test_github_recusou_mostra_o_motivo_e_reprova(monkeypatch):
    monkeypatch.setenv("GITHUB_REPOSITORY", "pessoa/projeto")
    recusa = vigia.subprocess.CompletedProcess([], 1, "", "HTTP 403: sem permissao")
    monkeypatch.setattr(vigia.subprocess, "run", lambda *a, **k: recusa)
    with pytest.raises(SystemExit, match="POST issues: HTTP 403: sem permissao"):
        vigia.gh("issues", "POST", {"title": "x"})


def test_aviso_publico_nao_conta_onde_a_producao_roda():
    github = GitHubFalso()
    conferir_e_agir(site(erro_http(530)), github)
    assert not any(p in github.feito[0][2]["body"].lower() for p in ("notebook", "docker", "http"))


# --- banco ou imagens parados, com as telas no ar (RDX-076) -------------------

def site_por_endereco(**respostas):
    def abrir(pedido, timeout):
        r = respostas["geral" if pedido.full_url.endswith("/health/geral") else "resto"]
        if r is not None:
            raise r
        return Resposta()
    return abrir


def test_banco_parado_com_a_tela_no_ar_gera_aviso_e_a_volta_fecha():
    github = GitHubFalso()
    vigiar = lambda geral: vigia.agir(vigia.situacao(vigia.SITIOS, site_por_endereco(geral=geral, resto=None), lambda s: None), github)  # noqa: E731
    vigiar(erro_http(503))
    corpo = github.feito[0][2]["body"]
    assert "banco e imagens: fora do ar" in corpo and "servidor: no ar" in corpo
    assert "fechado" in vigiar(None)


@pytest.mark.parametrize("resto", [None, erro_http(530)])
def test_versao_publicada_sem_a_saude_geral_nao_gera_aviso_nem_segura_o_que_esta_aberto(resto):
    resultado = vigia.situacao(vigia.SITIOS, site_por_endereco(geral=erro_http(404), resto=resto), lambda s: None)
    assert set(resultado) == {"tela de entrada", "servidor"}
    assert {estado for estado, _ in resultado.values()} == {vigia.NO_AR if resto is None else vigia.FORA}


# --- a situacao piora com o aviso ja aberto (RDX-169) ------------------------

def _vigiar(github, **respostas):
    return vigia.agir(vigia.situacao(vigia.SITIOS, site_por_endereco(**respostas), lambda s: None), github)


def test_queda_total_depois_do_banco_gera_um_comentario_so():
    github = GitHubFalso()
    _vigiar(github, geral=erro_http(503), resto=None)
    assert "piorou" in _vigiar(github, geral=erro_http(530), resto=erro_http(530))
    metodo, caminho, dados = github.feito[-1]
    assert (metodo, caminho) == ("POST", f"issues/{github.issues[0]['number']}/comments")
    assert "outra parte" in dados["body"] and "tela de entrada: fora do ar" in dados["body"]
    # continua igual, melhora um pouco e volta a piorar: nenhum e-mail a mais
    for geral, resto in ((530, 530), (503, None), (530, 530)):
        _vigiar(github, geral=erro_http(geral), resto=erro_http(resto) if resto else None)
    assert len(github.feito) == 2 and len(github.issues) == 1


def test_queda_total_desde_o_comeco_nao_ganha_comentario():
    github = GitHubFalso()
    for _ in range(2):
        _vigiar(github, geral=erro_http(530), resto=erro_http(530))
    assert len(github.feito) == 1


def test_comentario_de_outra_pessoa_nao_cala_a_piora():
    github = GitHubFalso()
    _vigiar(github, geral=erro_http(503), resto=None)
    github.comentarios[github.issues[0]["number"]] = [
        {"user": {"login": "visitante"}, "body": "- tela de entrada: fora do ar\n- servidor: fora do ar"}]
    assert "piorou" in _vigiar(github, geral=erro_http(530), resto=erro_http(530))


def test_muitos_comentarios_de_terceiros_nao_fazem_o_vigia_repetir_o_email():
    github = GitHubFalso()
    _vigiar(github, geral=erro_http(503), resto=None)
    github.comentarios[github.issues[0]["number"]] = [{"user": {"login": "visitante"}, "body": "x"} for _ in range(250)]
    respostas = [_vigiar(github, geral=erro_http(530), resto=erro_http(530)) for _ in range(3)]
    assert ["piorou" in r for r in respostas] == [True, False, False]
