"""
ACRESCENTAR A TINTA QUE FALTA (RDX-366, 02/01/2027).

Conferido:
- entra so o pedaco aceito, no axial, tambem num corte sem pintura; a outra area nao muda;
- nunca entra em outra estrutura (pintada em qualquer plano) nem passa da linha escudo, mesmo que o pedido mande;
- a previa (`ocupados`) diz o mesmo que a gravacao;
- desfazer devolve como estava; traco novo nao e apagado; repetir o pedido nao muda nada;
- quem pode, limite, auditoria e versoes anteriores.
Dados inventados (grid de 10 x 8 x 12, Orthanc simulado).
"""

import numpy as np
import pytest

from app.modules import segmentacao3d as s3
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.segmentacoes_versoes import SegmentacaoVersao
from app.modules.users import UserRole
from tests.test_segmentacao3d import _auth_plano, tomografia_simulada  # noqa: F401 (fixture)
from tests.test_segmentacoes_retirada import _data_url, _gravar, _pedido, _volume, cena  # noqa: F401 (fixture)

# o dente pintado, e o pedaco aceito: uma camada torta, que passa um corte acima da tinta
DENTE = np.zeros((10, 8, 12), dtype=bool)
DENTE[3:6, 3:5, 4:7] = True
INICIO = (3, 2, 3)  # x, y, z
PEDACO = np.zeros((4, 4, 5), dtype=bool)
PEDACO[:, 0, 1:] = True
PEDACO[3, :, :3] = True
CORTES = [("axial", 3), ("axial", 4), ("axial", 5)]


def _no_exame(pedaco=PEDACO, inicio=INICIO):
    vol = np.zeros((10, 8, 12), dtype=bool)
    (x, y, z), (nz, ny, nx) = inicio, pedaco.shape
    vol[z:z + nz, y:y + ny, x:x + nx] = pedaco
    return vol


def _por(client, h, ficha_id, pedaco=PEDACO, inicio=INICIO, **extra):
    return client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-acrescentar", json=_pedido(pedaco, inicio, **extra), headers=h)


def _desfazer(client, h, ficha_id, itens, **extra):
    return client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": itens, **extra}, headers=h)


@pytest.mark.parametrize("vezes", [1, 3])
@pytest.mark.parametrize("pessoal", [False, True])
def test_entra_so_o_pedaco_e_desfazer_devolve(client, cena, pessoal, vezes):  # noqa: F811
    ficha_id, h = cena
    area = {"pessoal": "true"} if pessoal else {}
    _gravar(client, h, ficha_id, DENTE, CORTES, pessoal=pessoal, vezes=vezes)
    _gravar(client, h, ficha_id, DENTE, CORTES, pessoal=not pessoal)
    r = _por(client, h, ficha_id, pessoal=pessoal)
    assert r.status_code == 200, r.text
    assert (_volume(client, h, ficha_id, **area) == DENTE | _no_exame()).all()
    assert (_volume(client, h, ficha_id, **({} if pessoal else {"pessoal": "true"})) == DENTE).all()
    itens = r.json()["itens"]
    assert len(itens) == 4  # os tres pintados e o que nasceu

    assert _por(client, h, ficha_id, pessoal=pessoal).json() == {"itens": [], "pixels": 0}  # repetido

    assert _desfazer(client, h, ficha_id, itens, pessoal=pessoal).json() == {"desfeitos": 4}
    assert (_volume(client, h, ficha_id, **area) == DENTE).all()


def test_o_corte_novo_e_da_mesma_estrutura(client, db, cena):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id, corte=5).update({"limiar_min": 300})
    db.commit()
    _por(client, h, ficha_id)
    novo = db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id, corte=6).one()
    assert (novo.nome, novo.dente, novo.cor, novo.plano, novo.largura, novo.altura, novo.limiar_min) == ("Dente 36", 36, "#56b4e9", "axial", 12, 8, 300)
    assert novo.criado_por_id is not None


@pytest.mark.parametrize("plano,corte", [("axial", 4), ("sagital", 5), ("coronal", 2)])
def test_nao_entra_em_outra_estrutura(client, cena, plano, corte):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    vizinho = np.zeros_like(DENTE)
    vizinho[:, 0:3, 5:] = True
    _gravar(client, h, ficha_id, vizinho, [(plano, corte)], nome="Dente 37")
    ocupado = _volume(client, h, ficha_id, "Dente 37")
    assert (ocupado & _no_exame()).any()  # ha disputa
    _por(client, h, ficha_id)
    assert (_volume(client, h, ficha_id) == DENTE | (_no_exame() & ~ocupado)).all()
    assert (_volume(client, h, ficha_id, "Dente 37") == ocupado).all()


@pytest.mark.parametrize("ligada", [True, False])
def test_nao_passa_da_linha_escudo_ligada(client, cena, ligada):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    linha = {"nome": "Dente 36", "pontos": [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], "corte_inicial": 0, "corte_final": 5, "ligada": ligada}
    assert client.put(f"/segmentacoes/ficha/{ficha_id}/escudo", json=linha, headers=h).status_code == 200
    assert _por(client, h, ficha_id).status_code == 200
    dentro = np.zeros_like(DENTE)
    dentro[:6, :, :6] = True
    assert (_volume(client, h, ficha_id) == DENTE | (_no_exame() & (dentro | (not ligada)))).all()


def test_a_previa_diz_o_mesmo_que_a_gravacao(client, cena, monkeypatch):  # noqa: F811
    from app.modules import segmentacoes_router as rota

    monkeypatch.setattr(rota, "_tons_da_caixa", lambda g, p: {})
    monkeypatch.setattr(rota, "MARGEM_DOS_TONS", 2)
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    vizinho = np.zeros_like(DENTE)
    vizinho[:, 0:3, 6:] = True
    _gravar(client, h, ficha_id, vizinho, [("coronal", 2)], nome="Dente 37")
    _gravar(client, h, ficha_id, np.ones_like(DENTE), [("axial", 4)], nome="Dente 37", pessoal=True)  # a outra area nao conta
    linha = {"nome": "Dente 36", "pontos": [[0, 0], [1, 0], [1, 1], [0, 1]], "corte_inicial": 0, "corte_final": 5, "ligada": True}
    client.put(f"/segmentacoes/ficha/{ficha_id}/escudo", json=linha, headers=h)
    url, pedido = f"/segmentacoes/ficha/{ficha_id}/estrutura3d", {"nome": "Dente 36", "interpolar": "false", "tons_da_caixa": "true"}
    assert "ocupados" not in client.get(url, params=pedido, headers=h).json()
    j = client.get(url, params=pedido | {"ocupados": "true"}, headers=h).json()
    x, y, z = (round(o / e) for o, e in zip(j["origem_mm"], j["espacamento_mm"]))
    nx, ny, nz = j["dimensoes"]
    livre = ~s3.desempacotar(j["ocupados"], j["dimensoes"])
    assert 0 < livre.sum() < livre.size
    _por(client, h, ficha_id)
    assert (_volume(client, h, ficha_id)[z:z + nz, y:y + ny, x:x + nx] == (DENTE | (_no_exame()))[z:z + nz, y:y + ny, x:x + nx] & (livre | DENTE[z:z + nz, y:y + ny, x:x + nx])).all()


def test_a_resposta_diz_a_versao_que_cada_corte_tinha(client, cena):  # noqa: F811
    """Com ela a tela sabe se alguem pintou entre duas mudancas, e nao junta as duas num desfazer."""
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    versoes = {i["corte"]: i["atualizado_em"] for i in client.get(f"/segmentacoes/ficha/{ficha_id}", headers=h).json()["itens"]}
    primeira = _por(client, h, ficha_id).json()["itens"]
    assert [i["versao_antes"] for i in primeira] == [versoes[3], versoes[4], versoes[5], None]
    # outra aba pinta no corte 4; o 3 fica como estava
    client.patch(f"/segmentacoes/{primeira[1]['id']}", json={"mascara": _data_url(np.ones((8, 12), dtype=bool))}, headers=h)
    tirou = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, INICIO), headers=h).json()["itens"]
    assert [a["versao_antes"] == b["versao"] for a, b in zip(tirou, primeira, strict=True)] == [True, False, True, True]


@pytest.mark.parametrize("pessoal", [False, True])
def test_espera_a_vez_da_mesma_fila_da_pintura_antes_de_ler(client, cena, monkeypatch, pessoal):  # noqa: F811
    from app.modules import segmentacoes_acrescimo_router as rota

    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES, pessoal=pessoal)
    ordem = []
    vez, linhas = rota.esperar_a_vez, rota._linhas_da_area
    monkeypatch.setattr(rota, "esperar_a_vez", lambda *a: (ordem.append("vez"), vez(*a))[1])
    monkeypatch.setattr(rota, "_linhas_da_area", lambda *a: (ordem.append("le"), linhas(*a))[1])
    assert _por(client, h, ficha_id, pessoal=pessoal).status_code == 200
    assert ordem == ["vez", "le"]


def test_mascara_menor_que_a_tomografia_nao_invade_por_fracao_de_ponto(client, cena):  # noqa: F811
    """Mascara de 8 colunas numa tomografia de 12: cada ponto vale por um ou dois voxels. O ponto 5 vale pelas colunas 7 e 8."""
    ficha_id, h = cena
    m = np.zeros((8, 8), dtype=bool)
    m[2:6, 3] = True
    r = client.post(f"/segmentacoes/ficha/{ficha_id}", json={"nome": "Dente 36", "cor": "#56b4e9", "mascara": _data_url(m), "plano": "axial", "corte": 4}, headers=h)
    assert r.status_code == 201, r.text
    vizinho = np.zeros_like(DENTE)
    vizinho[4, :, 7] = True
    _gravar(client, h, ficha_id, vizinho, [("axial", 4)], nome="Dente 37")
    assert _por(client, h, ficha_id, pedaco=np.ones((1, 4, 6), dtype=bool), inicio=(6, 2, 4)).json()["pixels"] == 4 * 3
    ficou = _volume(client, h, ficha_id)
    assert not (ficou & vizinho).any()
    assert ficou[4, 2:6][:, [6, 9, 10, 11]].all()


def test_linha_escudo_no_tamanho_da_mascara(client, db, cena):  # noqa: F811
    from app.modules.segmentacao3d import ler_mascara_png
    from app.modules.segmentacoes_escudo import EscudoDaEstrutura, tubo_no_corte

    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES, vezes=3)
    linha = {"nome": "Dente 36", "pontos": [[0, 0], [0.56, 0], [0.56, 1], [0, 1]], "corte_inicial": 0, "corte_final": 9, "ligada": True}  # corta um voxel no meio
    assert client.put(f"/segmentacoes/ficha/{ficha_id}/escudo", json=linha, headers=h).status_code == 200
    assert _por(client, h, ficha_id).json()["pixels"] > 0
    escudo = db.query(EscudoDaEstrutura).filter_by(ficha_id=ficha_id).one()
    s = db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id, corte=6).one()
    assert not (ler_mascara_png(s.mascara) & ~tubo_no_corte(escudo, "axial", 6, s.largura, s.altura)).any()


def test_folga_da_caixa_em_mm(client, cena, monkeypatch):  # noqa: F811
    from app.modules import segmentacoes_router as rota

    monkeypatch.setattr(rota, "_tons_da_caixa", lambda g, p: {})
    monkeypatch.setattr(rota, "MARGEM_DOS_TONS", 1)
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, [("axial", 4)])
    pedido = {"nome": "Dente 36", "interpolar": "false", "tons_da_caixa": "true"}
    menor = min(client.get(f"/segmentacoes/ficha/{ficha_id}/estrutura3d", params=pedido, headers=h).json()["espacamento_mm"])
    monkeypatch.setattr(rota, "FOLGA_PARA_COMPLETAR_MM", 2 * menor)
    largura = [client.get(f"/segmentacoes/ficha/{ficha_id}/estrutura3d", params=pedido | mais, headers=h).json()["dimensoes"][0] for mais in ({}, {"ocupados": "true"})]
    assert largura == [3 + 2, 3 + 4]


def test_desfazer_nao_passa_por_cima_de_um_traco_novo(client, cena):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    itens = _por(client, h, ficha_id).json()["itens"]
    client.patch(f"/segmentacoes/{itens[-1]['id']}", json={"mascara": _data_url(np.eye(8, 12, dtype=bool))}, headers=h)
    antes = _volume(client, h, ficha_id)
    assert _desfazer(client, h, ficha_id, itens).status_code == 409
    assert (_volume(client, h, ficha_id) == antes).all()


def test_fica_registrado_e_cada_corte_guarda_como_estava(client, db, cena):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    _por(client, h, ficha_id)
    registro = db.query(AuditLog).filter(AuditLog.acao == "segmentacao_tinta_completada").order_by(AuditLog.id.desc()).first()
    assert registro.usuario_id is not None
    assert f"4 corte(s), 1 novo(s) ({(_no_exame() & ~DENTE).sum()} pixels)" in registro.detalhes
    cortes = [s.id for s in db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id)]
    assert [v.pixels for v in db.query(SegmentacaoVersao).filter(SegmentacaoVersao.curadoria_id.in_(cortes))] == [6, 6, 6]


def test_quem_nao_pinta_nao_acrescenta(client, db, criar_usuario, criar_ficha, cena):  # noqa: F811
    _, h = cena
    aprovada = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia").id
    fechada = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia").id
    _gravar(client, h, aprovada, DENTE, CORTES)
    sem_plano = _auth_plano(client, db, criar_usuario, UserRole.estudante, "free")
    com_plano = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    for quem, ficha_id, pessoal, codigo in ((com_plano, aprovada, False, 403), (sem_plano, aprovada, True, 403), ({}, aprovada, False, 401), (com_plano, fechada, True, 404)):
        client.cookies.clear()
        assert _por(client, quem, ficha_id, pessoal=pessoal).status_code == codigo
    client.cookies.clear()
    assert (_volume(client, h, aprovada) == DENTE).all()


@pytest.mark.parametrize("inicio,nome,codigo", [((10, 2, 2), "Dente 36", 422), (INICIO, "Dente 11", 404)])
def test_pedido_torto_nao_muda_nada(client, cena, inicio, nome, codigo):  # noqa: F811
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    assert _por(client, h, ficha_id, inicio=inicio, nome=nome).status_code == codigo
    assert (_volume(client, h, ficha_id) == DENTE).all()


def test_nao_cabe_nada_entra(client, cena, monkeypatch):  # noqa: F811
    from app.modules import segmentacoes_acrescimo_router as rota

    monkeypatch.setattr(rota, "MAX_CORTES_PINTADOS_POR_FICHA", 3)
    ficha_id, h = cena
    _gravar(client, h, ficha_id, DENTE, CORTES)
    r = _por(client, h, ficha_id)
    assert r.status_code == 422 and "limite" in r.json()["detail"]
    assert (_volume(client, h, ficha_id) == DENTE).all()
