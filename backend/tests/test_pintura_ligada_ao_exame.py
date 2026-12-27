"""
RDX-030 (N1-01, segunda parte, 23/12/2026): a pintura pessoal pertence a pessoa
e ao EXAME, nao a ficha. Apagar a ficha nao apaga a pintura, e a ficha que vier
depois a encontra.
"""

import os
import subprocess
import sys
import threading
import uuid
from pathlib import Path

import numpy as np
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.modules.curation import orientacao
from app.modules.curations import Curation, CurationHistory, StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.segmentacoes import recortar_mascara
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.segmentacoes_router import _linhas_pintura
from app.modules.substituir_instancia import substituir_arquivo
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_geometria_imagem import _dicom, _radiografia
from tests.test_girar_imagem import OrthancFalso
from tests.test_segmentacoes import _matriz, _nova, _png

BACKEND = Path(__file__).resolve().parents[1]
ANTES, DEPOIS = "b2c4d6e8f0a1", "c7d9e1f3a5b8"


def _entrar(client, usuario):
    return cabecalho_auth(obter_token(client, usuario.email))


def _apagar_ficha(db, curation_id):
    """Como um roteiro de manutencao faria: direto no banco."""
    db.query(CurationHistory).filter(CurationHistory.curation_id == curation_id).delete()
    db.query(Curation).filter(Curation.id == curation_id).delete()
    db.commit()


@pytest.fixture()
def tomografia(db):
    """Dois cortes da mesma serie: o exame e um so."""
    marca = uuid.uuid4().hex[:12]
    cortes = [
        OrthancReference(orthanc_id=f"suite-fake-{marca}-{i}", study_instance_uid=f"1.2.{marca}", series_instance_uid=f"1.2.{marca}.1",
                         sop_instance_uid=f"1.2.{marca}.1.{i}", resource_type="instance", em_volume=True)
        for i in range(2)
    ]
    db.add_all(cortes)
    db.commit()
    ids = [c.id for c in cortes]
    yield ids
    db.rollback()
    for (cid,) in db.query(Curation.id).filter(Curation.orthanc_reference_id.in_(ids)).all():
        _apagar_ficha(db, cid)
    db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.orthanc_reference_id.in_(ids)).delete()
    db.query(OrthancReference).filter(OrthancReference.id.in_(ids)).delete()
    db.commit()


def test_fechar_sair_entrar_e_reabrir_5_vezes_nao_muda_nada(client, criar_usuario, tomografia):
    curador = criar_usuario(perfil=UserRole.curador)
    h = _entrar(client, curador)
    ficha = client.post(f"/curation/{tomografia[0]}", json={}, headers=h).json()["curation_id"]
    corpo = {**_nova(), "plano": "axial", "corte": 3}
    pintura = client.post(f"/segmentacoes-pessoais/ficha/{ficha}", json=corpo, headers=h).json()
    for _ in range(5):
        assert client.post(f"/curation/{ficha}/soltar", headers=h).status_code == 204
        client.post("/auth/logout", headers=h)
        client.app.state.limiter.reset()  # o limite de entradas por minuto nao e o assunto
        h = _entrar(client, curador)
        assert client.post(f"/curation/{tomografia[0]}", json={}, headers=h).json()["curation_id"] == ficha
        assert client.get(f"/segmentacoes-pessoais/ficha/{ficha}", headers=h).json()["itens"] == [pintura]


def test_apagar_a_ficha_nao_apaga_a_pintura_e_a_ficha_nova_a_recebe(client, db, criar_usuario, criar_referencia):
    ref = criar_referencia()
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    ficha = client.post(f"/curation/{ref.id}", json={}, headers=h).json()["curation_id"]
    pintura = client.post(f"/segmentacoes-pessoais/ficha/{ficha}", json=_nova(), headers=h).json()

    _apagar_ficha(db, ficha)
    guardada = db.get(SegmentacaoPessoal, pintura["id"])
    assert guardada is not None and guardada.curation_id is None and guardada.orthanc_reference_id == ref.id

    nova = client.post(f"/curation/{ref.id}", json={}, headers=h).json()["curation_id"]
    assert nova != ficha
    itens = client.get(f"/segmentacoes-pessoais/ficha/{nova}", headers=h).json()["itens"]
    assert itens == [{**pintura, "curation_id": nova}]
    # religada de verdade: sair sem salvar nao troca o numero da ficha outra vez
    client.post(f"/curation/{nova}/soltar", headers=h)
    db.expire_all()
    assert db.get(Curation, nova) is not None


def test_a_tomografia_e_uma_so_mesmo_com_ficha_em_outro_corte(client, db, criar_usuario, tomografia):
    fichas = [Curation(orthanc_reference_id=r, tipo_radiografia="tomografia", status=StatusCuradoria.APROVADA.value) for r in tomografia]
    db.add_all(fichas)
    db.commit()
    a, b = (f.id for f in fichas)
    curador = criar_usuario(perfil=UserRole.curador)
    h = _entrar(client, curador)
    outro = _entrar(client, criar_usuario(perfil=UserRole.professor))
    corpo = {**_nova(), "plano": "axial", "corte": 3}
    pintura = client.post(f"/segmentacoes-pessoais/ficha/{a}", json=corpo, headers=h).json()

    assert client.get(f"/segmentacoes-pessoais/ficha/{b}", headers=h).json()["itens"] == [{**pintura, "curation_id": b}]
    assert client.get(f"/segmentacoes/areas/{b}", headers=h).json()["pessoal"] == 1
    # o 3D acha a pintura; a camada da ficha continua vazia
    assert [len(_linhas_pintura(db, fichas[1], "dente 36", curador, pessoal)) for pessoal in (True, False)] == [1, 0]
    # continua privada
    assert client.get(f"/segmentacoes-pessoais/ficha/{b}", headers=outro).json()["itens"] == []
    # e pode ser publicada na ficha aberta
    r = client.post(f"/segmentacoes-pessoais/ficha/{b}/publicar", json={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 201, r.text
    assert len(client.get(f"/segmentacoes/ficha/{b}", headers=h).json()["itens"]) == 1


def test_radiografias_da_mesma_serie_nao_se_misturam(client, db, criar_usuario, criar_ficha):
    """Periapicais da boca toda costumam vir na mesma serie: sao imagens diferentes."""
    a, b = criar_ficha(), criar_ficha()
    refs = [db.get(OrthancReference, f.orthanc_reference_id) for f in (a, b)]
    refs[1].series_instance_uid = refs[0].series_instance_uid
    db.commit()
    h = _entrar(client, criar_usuario(perfil=UserRole.professor))
    assert client.post(f"/segmentacoes-pessoais/ficha/{a.id}", json=_nova(), headers=h).status_code == 201
    assert client.get(f"/segmentacoes-pessoais/ficha/{b.id}", headers=h).json()["itens"] == []
    assert client.get(f"/segmentacoes/areas/{b.id}", headers=h).json()["pessoal"] == 0


def test_girar_ou_recortar_leva_as_pinturas_pessoais(client, db, criar_usuario, criar_ficha, monkeypatch):
    """RDX-072: antes so a pintura da ficha acompanhava a imagem."""
    orthanc = OrthancFalso(monkeypatch)
    ficha, vizinha = criar_ficha(), criar_ficha()
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    db.get(OrthancReference, vizinha.orthanc_reference_id).series_instance_uid = ref.series_instance_uid
    db.commit()
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(120, 200)))
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    aluno = _entrar(client, criar_usuario(perfil=UserRole.estudante))

    def pintar(ficha_id, quem):
        return client.post(f"/segmentacoes-pessoais/ficha/{ficha_id}", json=_nova(), headers=quem).json()

    def ver(ficha_id, quem):
        return client.get(f"/segmentacoes-pessoais/ficha/{ficha_id}", headers=quem).json()["itens"][0]

    original = _matriz(pintar(ficha.id, h)["mascara"])
    pintar(ficha.id, aluno)
    da_vizinha = pintar(vizinha.id, h)

    r = client.post(f"/curation/imagem/{ref.id}/girar", json={"graus": 90}, headers=h)
    assert r.status_code == 200, r.text
    girada = np.rot90(original, -1)
    for quem in (h, aluno):
        pintura = ver(ficha.id, quem)
        assert (pintura["largura"], pintura["altura"]) == (20, 40)
        assert np.array_equal(_matriz(pintura["mascara"]), girada)
    # outra radiografia da mesma serie nao foi girada
    assert ver(vizinha.id, h) == da_vizinha

    # recorte (roteiro recortar_molduras.py): imagem 120x200, metade de cima
    db.expire_all()
    substituir_arquivo(
        db, db.get(OrthancReference, ref.id), _dicom(_radiografia(100, 120)), acao="moldura_recortada", detalhes="teste.", usuario_id=None,
        marcacoes=lambda m: m or [], ponto=lambda x, y: (x, y), mascara=lambda png: recortar_mascara(png, (0, 0, 120, 100), 120, 200),
    )
    assert np.array_equal(_matriz(ver(ficha.id, aluno)["mascara"]), girada[:20])


@pytest.mark.parametrize("area", ["segmentacoes", "segmentacoes-pessoais"])
def test_pintura_gravada_durante_o_giro_nao_se_perde_nem_fica_torta(client, db, criar_usuario, criar_ficha, monkeypatch, area):
    """RDX-074: o traco era gravado, a tela dizia "Salvo", e o giro escrevia por cima a pintura de antes."""
    orthanc = OrthancFalso(monkeypatch)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(120, 200)))
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    pintura = client.post(f"/{area}/ficha/{ficha.id}", json=_nova(), headers=h).json()
    original = _matriz(pintura["mascara"])
    respostas: dict[str, int] = {}
    pedidos = {
        "traco": lambda: client.patch(f"/{area}/{pintura['id']}", json={"mascara": _png(caixa=(0, 0, 20, 10))}, headers=h),
        "nova": lambda: client.post(f"/{area}/ficha/{ficha.id}", json={**_nova(), "nome": "Outra"}, headers=h),
    }
    correndo = [threading.Thread(target=lambda n=n, p=p: respostas.update({n: p().status_code})) for n, p in pedidos.items()]
    girar = orientacao.girar_mascara

    def girar_devagar(png, graus):
        for t in correndo:
            if not t.ident:
                t.start()
        for t in correndo:
            t.join(0.8)
        return girar(png, graus)

    monkeypatch.setattr(orientacao, "girar_mascara", girar_devagar)
    assert client.post(f"/curation/imagem/{ref.id}/girar", json={"graus": 90}, headers=h).status_code == 200
    for t in correndo:
        t.join(10)
    assert respostas == {"traco": 409, "nova": 409}  # a tela sabe que nao entrou, e confere de novo
    itens = client.get(f"/{area}/ficha/{ficha.id}", headers=h).json()["itens"]
    assert len(itens) == 1 and np.array_equal(_matriz(itens[0]["mascara"]), np.rot90(original, -1))
    # depois do giro, pintar volta ao normal
    assert pedidos["traco"]().status_code == 200 and pedidos["nova"]().status_code == 201


def test_publicar_durante_o_giro_copia_a_pintura_ja_girada(client, db, criar_usuario, criar_ficha, monkeypatch):
    orthanc = OrthancFalso(monkeypatch)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(120, 200)))
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    original = _matriz(client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=h).json()["mascara"])
    respostas = []
    publicar = threading.Thread(target=lambda: respostas.append(client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/publicar", json={"nome": _nova()["nome"]}, headers=h).status_code))
    girar = orientacao.girar_mascara

    def girar_devagar(png, graus):
        if not publicar.ident:
            publicar.start()
            publicar.join(0.8)
        return girar(png, graus)

    monkeypatch.setattr(orientacao, "girar_mascara", girar_devagar)
    assert client.post(f"/curation/imagem/{ref.id}/girar", json={"graus": 90}, headers=h).status_code == 200
    publicar.join(10)
    assert respostas == [201]
    copia = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"][0]
    assert np.array_equal(_matriz(copia["mascara"]), np.rot90(original, -1))


@pytest.mark.parametrize("pedido", ["segmentacoes", "segmentacoes-pessoais", "publicar", "publicar tomografia"])
def test_criar_e_publicar_nao_esperam_quem_muda_outro_dado_da_imagem(client, db, criar_usuario, criar_ficha, pedido):
    """Salvar a origem e a triagem escrevem na auditoria antes da imagem: esperar por elas travaria os dois."""
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia" if "tomografia" in pedido else "periapical")
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    corte = {"plano": "axial", "corte": 3} if "tomografia" in pedido else {}
    if "publicar" in pedido:
        assert client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json={**_nova(), **corte}, headers=h).status_code == 201
    enviar = {
        "publicar": lambda: client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/publicar", json={"nome": _nova()["nome"]}, headers=h),
    }.get(pedido.split()[0], lambda: client.post(f"/{pedido}/ficha/{ficha.id}", json=_nova(), headers=h))
    respostas = []
    fio = threading.Thread(target=lambda: respostas.append(enviar().status_code))
    db.query(OrthancReference).filter(OrthancReference.id == ficha.orthanc_reference_id).update({"tipo_preliminar": "periapical"})
    try:
        fio.start()
        fio.join(5)
        assert respostas == [201]
    finally:
        db.rollback()
        fio.join(10)


def test_o_giro_leva_o_traco_que_entrou_um_instante_antes(client, db, criar_usuario, criar_ficha, monkeypatch):
    orthanc = OrthancFalso(monkeypatch)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(120, 200)))
    h = _entrar(client, criar_usuario(perfil=UserRole.curador))
    pintura = client.post(f"/segmentacoes/ficha/{ficha.id}", json=_nova(), headers=h).json()
    novo = _png(caixa=(0, 0, 20, 10))
    enviar = orthanc._enviar

    def enviar_e_pintar(conteudo):  # o giro ja comecou, e ainda nao chegou as pinturas
        assert client.patch(f"/segmentacoes/{pintura['id']}", json={"mascara": novo}, headers=h).status_code == 200
        return enviar(conteudo)

    monkeypatch.setattr(orientacao.orthanc_client, "enviar_instancia", enviar_e_pintar)
    assert client.post(f"/curation/imagem/{ref.id}/girar", json={"graus": 90}, headers=h).status_code == 200
    item = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"][0]
    assert np.array_equal(_matriz(item["mascara"]), np.rot90(_matriz(novo), -1))


@pytest.fixture()
def banco_vazio():
    """Um banco so para ir e voltar com a migracao."""
    nome = f"radix_teste_migracao_{uuid.uuid4().hex[:8]}"
    url = make_url(settings.DATABASE_URL)
    servidor = create_engine(url, isolation_level="AUTOCOMMIT")
    with servidor.connect() as c:
        c.execute(text(f'CREATE DATABASE "{nome}"'))
    motor = create_engine(url.set(database=nome))

    def alembic(*args):
        ambiente = {**os.environ, "DATABASE_URL": url.set(database=nome).render_as_string(hide_password=False)}
        r = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=ambiente, capture_output=True, text=True, check=False)
        assert r.returncode == 0, r.stderr[-3000:]

    try:
        yield motor, alembic
    finally:
        motor.dispose()
        with servidor.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{nome}" WITH (FORCE)'))
        servidor.dispose()


def test_migracao_vai_e_volta_sem_perder_pintura(banco_vazio):
    motor, alembic = banco_vazio
    alembic("upgrade", ANTES)
    with motor.begin() as c:
        c.execute(text("INSERT INTO users (id, nome, email, senha_hash, perfil) VALUES (1, 'T', 't@teste.example', 'x', 'curador')"))
        c.execute(text("INSERT INTO orthanc_references (id, orthanc_id, series_instance_uid, resource_type, em_volume) "
                       "VALUES (1, 'a', 's1', 'instance', true), (2, 'b', 's2', 'instance', false)"))
        c.execute(text("INSERT INTO curations (id, orthanc_reference_id, modalidade, tipo_radiografia, status, anonimizacao_validada) "
                       "VALUES (10, 1, 'CT', 'tomografia', 'em_analise', false), (20, 2, 'RX', 'periapical', 'em_analise', false)"))
        c.execute(text("INSERT INTO segmentacoes_pessoais (id, usuario_id, curation_id, nome, cor, mascara, largura, altura) "
                       "VALUES (1, 1, 10, 'Osso', '#ffffff', 'x', 8, 8), (2, 1, 20, 'Canal', '#ffffff', 'x', 8, 8)"))

    def pinturas(colunas):
        with motor.connect() as c:
            return [tuple(r) for r in c.execute(text(f"SELECT {colunas} FROM segmentacoes_pessoais ORDER BY id"))]

    alembic("upgrade", DEPOIS)
    assert pinturas("id, curation_id, orthanc_reference_id, series_instance_uid") == [(1, 10, 1, "s1"), (2, 20, 2, "s2")]

    # volta comum: tudo como era, inclusive o "obrigatorio"
    alembic("downgrade", ANTES)
    assert pinturas("id, curation_id") == [(1, 10), (2, 20)]
    with motor.connect() as c:
        assert c.execute(text("SELECT is_nullable FROM information_schema.columns WHERE table_name = 'segmentacoes_pessoais' "
                              "AND column_name = 'curation_id'")).scalar() == "NO"

    # volta com pinturas sem ficha: a que tem ficha nova e religada, a outra fica guardada
    alembic("upgrade", DEPOIS)
    with motor.begin() as c:
        c.execute(text("DELETE FROM curations"))
        c.execute(text("INSERT INTO curations (id, orthanc_reference_id, modalidade, tipo_radiografia, status, anonimizacao_validada) "
                       "VALUES (11, 1, 'CT', 'tomografia', 'em_analise', false)"))
    assert pinturas("id, curation_id") == [(1, None), (2, None)]
    alembic("downgrade", ANTES)
    assert pinturas("id, curation_id") == [(1, 11), (2, None)]
    # e subir de novo ainda sabe de que exame ela e
    alembic("upgrade", DEPOIS)
    assert pinturas("id, curation_id, orthanc_reference_id, series_instance_uid") == [(1, 11, 1, "s1"), (2, None, 2, "s2")]
