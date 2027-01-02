"""
TIRAR UM PEDACO DA PINTURA (RDX-364, 02/01/2027).

Conferido:
- o pedaco sai do axial, do sagital e do coronal, e so ele; outra estrutura e outra area nao mudam;
- mascara menor e maior que a tomografia;
- desfazer devolve tudo; se alguem pintou depois, nada volta;
- quem pode, pedidos tortos, repeticao do pedido, auditoria e versoes anteriores;
- `tons_da_caixa`: a densidade de cada voxel da caixa, no lugar certo.
Dados inventados (grid de 10 x 8 x 12, Orthanc simulado).
"""

import base64
import io

import numpy as np
import pytest
from PIL import Image
from sqlalchemy.orm import Session

from app.modules import segmentacao3d as s3
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes import SegmentacaoCuradoria, mascara_de_pontos, pixels_pintados
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.segmentacoes_retirada_router import no_tamanho_da_mascara, secao_do_pedaco
from app.modules.segmentacoes_versoes import SegmentacaoVersao
from app.modules.users import UserRole
from tests.test_segmentacao3d import GRADE, _auth_plano, tomografia_simulada  # noqa: F401 (fixture)
from tests.test_segmentacoes import _auth

CHEIO = np.ones((10, 8, 12), dtype=bool)


def _data_url(m: np.ndarray) -> str:
    saida = io.BytesIO()
    Image.fromarray(np.dstack([np.full(m.shape, 255, np.uint8)] * 3 + [m.astype(np.uint8) * 255])).save(saida, format="PNG")
    return "data:image/png;base64," + base64.b64encode(saida.getvalue()).decode()


def _gravar(client, h, ficha_id, vol, cortes, nome="Dente 36", pessoal=False, vezes=1):
    """pinta as secoes de `vol`; `vezes`: a mascara com mais pontos que a tomografia"""
    for plano, corte in cortes:
        m = s3.reslice(vol, plano, corte).repeat(vezes, 0).repeat(vezes, 1)
        rota = "segmentacoes-pessoais" if pessoal else "segmentacoes"
        r = client.post(f"/{rota}/ficha/{ficha_id}", json={"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _data_url(m), "plano": plano, "corte": corte}, headers=h)
        assert r.status_code == 201, r.text


def _pedido(pedaco, inicio, nome="Dente 36", **extra):
    nz, ny, nx = pedaco.shape
    bits = np.packbits(pedaco.reshape(-1), bitorder="little").tobytes()
    return {"nome": nome, "dimensoes": [nx, ny, nz], "inicio": list(inicio), "dados": base64.b64encode(bits).decode(), **extra}


def _volume(client, h, ficha_id, nome="Dente 36", **extra):
    j = client.get(f"/segmentacoes/ficha/{ficha_id}/estrutura3d", params={"nome": nome, "interpolar": "false", **extra}, headers=h).json()
    vol = np.zeros((10, 8, 12), dtype=bool)
    x, y, z = (round(o / e) for o, e in zip(j["origem_mm"], j["espacamento_mm"]))
    nx, ny, nz = j["dimensoes"]
    vol[z:z + nz, y:y + ny, x:x + nx] = s3.desempacotar(j["dados"], j["dimensoes"])
    return vol


@pytest.fixture
def cena(client, criar_usuario, criar_ficha, tomografia_simulada):  # noqa: F811
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    return ficha.id, _auth(client, criar_usuario)


PEDACO = np.zeros((3, 3, 4), dtype=bool)
PEDACO[0] = True
PEDACO[1:, 1, 2:] = True  # torto: um lugar trocado de eixo apareceria


@pytest.mark.parametrize("vezes", [1, 3])
def test_sai_dos_tres_planos_e_so_o_pedaco(client, db, cena, vezes):
    ficha_id, h = cena
    todos = [("axial", z) for z in range(10)] + [("sagital", 5), ("coronal", 4)]
    _gravar(client, h, ficha_id, CHEIO, todos, vezes=vezes)
    _gravar(client, h, ficha_id, CHEIO, [("axial", 3)], nome="Canal")
    _gravar(client, h, ficha_id, CHEIO, [("axial", 3)], pessoal=True)

    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h)
    assert r.status_code == 200, r.text
    esperado = CHEIO.copy()
    esperado[2:5, 2:5, 3:7] &= ~PEDACO
    assert (_volume(client, h, ficha_id) == esperado).all()
    assert len(r.json()["itens"]) == 3 + 1 + 1
    assert _volume(client, h, ficha_id, "Canal")[3].all()
    assert _volume(client, h, ficha_id, pessoal="true")[3].all()

    # a resposta se perdeu, e o pedido foi repetido: nada mais sai
    de_novo = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h)
    assert de_novo.json() == {"itens": [], "pixels": 0}

    volta = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": r.json()["itens"]}, headers=h)
    assert volta.json() == {"desfeitos": 5}
    assert _volume(client, h, ficha_id).all()


def test_quem_aceitou_fica_registrado_e_cada_corte_guarda_como_estava(client, db, cena):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2), ("axial", 3)])
    client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h)
    registro = db.query(AuditLog).filter(AuditLog.acao == "segmentacao_pedaco_tirado").order_by(AuditLog.id.desc()).first()
    assert registro.usuario_id is not None
    assert "2 corte(s) (14 pixels)" in registro.detalhes
    cortes = [s.id for s in db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id)]
    assert [v.pixels for v in db.query(SegmentacaoVersao).filter(SegmentacaoVersao.curadoria_id.in_(cortes))] == [96, 96]


def test_desfazer_nao_passa_por_cima_de_um_traco_novo(client, db, cena):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2), ("axial", 3)])
    itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h).json()["itens"]
    novo = np.zeros((8, 12), dtype=bool)
    novo[0, 0] = True
    client.patch(f"/segmentacoes/{itens[1]['id']}", json={"mascara": _data_url(novo)}, headers=h)
    antes = _volume(client, h, ficha_id)
    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": itens}, headers=h)
    assert r.status_code == 409
    assert (_volume(client, h, ficha_id) == antes).all()


def test_traco_que_esperava_a_vez_nao_e_apagado_pelo_desfazer(client, db, cena):
    """Outra aba grava um traco assim que a retirada termina, antes de a resposta sair: a versao devolvida
    tem de ser a da retirada, e nao a do traco."""
    from sqlalchemy import event, text

    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2), ("axial", 3)])
    traco = mascara_de_pontos(np.eye(8, 12, dtype=bool))
    alvo = db.query(SegmentacaoCuradoria.id).filter_by(curation_id=ficha_id, corte=3).scalar()
    motor = db.get_bind()
    db.rollback()
    gravou = []

    def outra_aba(sessao):
        with motor.begin() as c:
            # so depois da retirada: a mascara ja perdeu o pedaco
            if gravou or pixels_pintados(c.execute(text("SELECT mascara FROM segmentacoes_curadoria WHERE id = :i"), {"i": alvo}).scalar()) == 96:
                return
            gravou.append(c.execute(text("UPDATE segmentacoes_curadoria SET mascara = :m, atualizado_em = clock_timestamp() WHERE id = :i"), {"m": traco, "i": alvo}).rowcount)

    event.listen(Session, "after_commit", outra_aba)
    try:
        itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h).json()["itens"]
    finally:
        event.remove(Session, "after_commit", outra_aba)
    assert gravou == [1]
    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": itens}, headers=h)
    assert r.status_code == 409
    db.expire_all()
    assert db.query(SegmentacaoCuradoria.mascara).filter_by(id=alvo).scalar() == traco


def test_desfazer_repetido_porque_a_resposta_se_perdeu(client, cena):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2), ("axial", 3)])
    itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h).json()["itens"]
    feitos = [client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": itens}, headers=h) for _ in range(2)]
    assert [(r.status_code, r.json()) for r in feitos] == [(200, {"desfeitos": 2}), (200, {"desfeitos": 0})]
    assert _volume(client, h, ficha_id)[2:4].all()


def test_desfazer_respeita_a_linha_escudo_desenhada_depois(client, cena):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2)])
    itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)), headers=h).json()["itens"]
    canto = {"nome": "Dente 36", "pontos": [[0.7, 0.7], [1, 0.7], [1, 1], [0.7, 1]], "ligada": True}
    assert client.put(f"/segmentacoes/ficha/{ficha_id}/escudo", json=canto, headers=h).status_code == 200
    antes = _volume(client, h, ficha_id)
    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "itens": itens}, headers=h)
    assert r.status_code == 422 and "linha escudo" in r.json()["detail"]
    assert (_volume(client, h, ficha_id) == antes).all()


@pytest.mark.parametrize("pessoal", [False, True])
def test_a_retirada_espera_a_vez_da_mesma_fila_da_pintura(client, db, cena, monkeypatch, pessoal):
    from app.modules import segmentacoes_retirada_router as rota

    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2)], pessoal=pessoal)
    ordem = []
    vez, linhas = rota.esperar_a_vez, rota._linhas_pintura
    monkeypatch.setattr(rota, "esperar_a_vez", lambda *a: (ordem.append("vez"), vez(*a))[1])
    monkeypatch.setattr(rota, "_linhas_pintura", lambda *a, **k: (ordem.append(k.get("travar")), linhas(*a, **k))[1])
    itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2), pessoal=pessoal), headers=h).json()["itens"]
    client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "pessoal": pessoal, "itens": itens}, headers=h)
    assert ordem == ["vez", True, "vez", True]


def test_area_pessoal_so_a_de_quem_pede(client, db, criar_usuario, cena):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2)], pessoal=True)
    outro = _auth_plano(client, db, criar_usuario, UserRole.curador, "workstation")
    _gravar(client, outro, ficha_id, CHEIO, [("axial", 2)], pessoal=True)
    itens = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2), pessoal=True), headers=outro).json()["itens"]
    assert len(itens) == 1
    assert _volume(client, h, ficha_id, pessoal="true")[2].all()
    assert not _volume(client, outro, ficha_id, pessoal="true")[2].all()
    # nem com o numero do corte do outro da para desfazer
    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar/desfazer", json={"nome": "Dente 36", "pessoal": True, "itens": itens}, headers=h)
    assert r.status_code == 409
    assert db.query(SegmentacaoPessoal).filter_by(curation_id=ficha_id).count() == 2
    assert db.query(SegmentacaoCuradoria).filter_by(curation_id=ficha_id).count() == 0


def test_quem_nao_pinta_nao_tira(client, db, criar_usuario, criar_ficha, cena):
    _, h = cena
    aprovada = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia").id
    _gravar(client, h, aprovada, CHEIO, [("axial", 2)])
    url = f"/segmentacoes/ficha/{aprovada}/estrutura-tirar"
    sem_plano = _auth_plano(client, db, criar_usuario, UserRole.estudante, "free")
    com_plano = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    item = {"id": db.query(SegmentacaoCuradoria.id).filter_by(curation_id=aprovada).scalar(), "versao": "2027-01-01T00:00:00Z", "anterior": "x"}
    for quem, pessoal, codigo in ((com_plano, False, 403), (sem_plano, True, 403), ({}, False, 401)):
        client.cookies.clear()
        assert client.post(url, json=_pedido(PEDACO, (3, 2, 2), pessoal=pessoal), headers=quem).status_code == codigo
        assert client.post(url + "/desfazer", json={"nome": "Dente 36", "pessoal": pessoal, "itens": [item]}, headers=quem).status_code == codigo
    # a ficha que a pessoa nao ve: a mesma resposta de "nao existe"
    fechada = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia").id
    client.cookies.clear()
    assert client.post(f"/segmentacoes/ficha/{fechada}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2), pessoal=True), headers=com_plano).status_code == 404
    assert _volume(client, h, aprovada)[2].all()


@pytest.mark.parametrize("muda,codigo", [
    ({"inicio": [10, 2, 2]}, 422),  # passa da tomografia
    ({"dados": "AAAA"}, 422),  # tamanho errado
    ({"dados": "#" * 8}, 422),
    ({"dimensoes": [4096, 4096, 4096]}, 422),
    ({"dimensoes": [0, 3, 3]}, 422),
    ({"nome": "Dente 11"}, 404),
])
def test_pedido_torto_nao_muda_nada(client, cena, muda, codigo):
    ficha_id, h = cena
    _gravar(client, h, ficha_id, CHEIO, [("axial", 2)])
    r = client.post(f"/segmentacoes/ficha/{ficha_id}/estrutura-tirar", json=_pedido(PEDACO, (3, 2, 2)) | muda, headers=h)
    assert r.status_code == codigo, r.text
    assert _volume(client, h, ficha_id)[2].all()


@pytest.mark.parametrize("plano,corte", [("axial", 3), ("sagital", 6), ("coronal", 3)])
def test_a_secao_fica_onde_a_imagem_mostra(plano, corte):
    vol = np.zeros((10, 8, 12), dtype=bool)
    vol[2:5, 2:5, 3:7] = PEDACO
    assert (secao_do_pedaco(PEDACO, (3, 2, 2), GRADE, plano, corte) == s3.reslice(vol, plano, corte)).all()


def test_fora_do_pedaco_nao_ha_secao():
    assert secao_do_pedaco(PEDACO, (3, 2, 2), GRADE, "axial", 1) is None
    assert secao_do_pedaco(PEDACO, (3, 2, 2), GRADE, "sagital", 7) is None


@pytest.mark.parametrize("forma", [(8, 12), (16, 24), (20, 31), (4, 6), (5, 7), (20, 7)])
def test_mascara_de_outro_tamanho_perde_o_pedaco_no_volume(forma):
    # a mascara inteira pintada, menos o pedaco: no volume, o miolo do pedaco some e o que esta longe fica
    secao = np.zeros((8, 12), dtype=bool)
    secao[2:6, 4:10] = True
    mascara = ~no_tamanho_da_mascara(secao, forma)
    no_grid = s3._redimensionar(mascara, 12, 8)
    assert not no_grid[3:5, 5:9].any()
    assert no_grid[0].all() and no_grid[:, :3].all() and no_grid[7].all()
    if forma[0] >= 8 and forma[1] >= 12:
        assert (no_grid == ~secao).all()


def test_tons_da_caixa_no_voxel_certo(client, db, criar_usuario, cena, monkeypatch):
    from app.modules import segmentacoes_router as rota
    from app.modules.reconstrucao import fonte

    exame = (np.arange(10 * 8 * 12).reshape(10, 8, 12) * 2 + 1000).astype(np.int16)
    monkeypatch.setattr(fonte, "carregar_volume", lambda g, r: type("V", (), {"dados": exame[:, r[0]:r[1], r[2]:r[3]]})())
    monkeypatch.setattr(fonte, "escala_do_exame", lambda g: (2.0, 1000.0, False))
    monkeypatch.setattr(rota, "MARGEM_DOS_TONS", 2)
    ficha_id, h = cena
    tinta = np.zeros_like(CHEIO)
    tinta[4:6, 3:5, 6:8] = True
    _gravar(client, h, ficha_id, tinta, [("axial", 4), ("axial", 5)])
    pedido = {"nome": "Dente 36", "interpolar": "false", "tons_da_caixa": "true"}
    url = f"/segmentacoes/ficha/{ficha_id}/estrutura3d"
    j = client.get(url, params=pedido, headers=h).json()
    assert "tons" not in j and j["tons_em_hu"] is False
    nx, ny, nz = j["dimensoes"]
    assert (nx, ny, nz) == (6, 6, 6)
    x, y, z = (round(o / e) for o, e in zip(j["origem_mm"], j["espacamento_mm"]))
    tons = np.frombuffer(base64.b64decode(j["tons_da_caixa"]), dtype="<i2").reshape(nz, ny, nx)
    assert (tons == (exame[z:z + nz, y:y + ny, x:x + nx].astype(int) - 1000) // 2).all()

    monkeypatch.setattr(rota, "MAX_VOXELS_COM_TONS", 100)
    grande = client.get(url, params=pedido, headers=h)
    assert grande.status_code == 422 and "um dente" in grande.json()["detail"]
    estudante = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    client.cookies.clear()
    assert client.get(url, params=pedido, headers=estudante).status_code == 404
