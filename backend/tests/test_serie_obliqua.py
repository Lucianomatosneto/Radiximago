"""
SERIE POR ANGULACAO (Estacao de trabalho, etapa 1b - 30/11/2026).

Criterios de aceite conferidos aqui (Orthanc FALSO e volumes ARTIFICIAIS -
nenhum dado real):
- motor: com o plano reto (axial) o corte gerado e IGUAL ao corte original
  (nada se perde); com o plano girado, uma esfera continua um disco do
  mesmo raio (geometria certa em qualquer angulo); faixa em media, MIP e
  MinIP; pixel = menor voxel do exame (qualidade total);
- parametros invalidos (vetor sem direcao, centro fora, cortes demais,
  imagem grande demais) sao recusados;
- servidor: so curador e administrador geram/listam; serie NOVA de
  TOMOGRAFIA REFORMATADA no MESMO estudo (mesmo StudyInstanceUID e
  FrameOfReferenceUID), com posicao e orientacao de cada corte coerentes
  com o plano pedido; a original nao e reenviada; autoria, data e
  parametros registrados; auditoria "reconstrucao_obliqua"; os cortes nao
  entram como imagens novas na sincronizacao com o Orthanc.
"""
import io

import numpy as np
import pytest
from pydicom import dcmread
from pydicom.uid import CTImageStorage

from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.reconstrucao import fonte
from app.modules.reconstrucao.modelo import ReconstrucaoMPR
from app.modules.reconstrucao.motor import Volume, corte_obliquo, plano_obliquo
from app.modules.reconstrucao.router import instancias_derivadas
from app.modules.users import UserRole
from tests.test_reconstrucao_api import (  # noqa: F401 - fixtures reaproveitadas
    COLUNAS, ESP_XY, ESP_Z, ESTUDO, LINHAS, NZ, SERIE, _cab, orthanc_falso, tomografia,
)

AXIAL = {"normal": [0, 0, -1], "cima": [0, -1, 0]}  # camera axial da Estacao (cornerstone3D)


def _esfera(n=41, esp=0.5, raio_mm=4.0):
    """volume cubico com uma esfera clara (1000) no centro, fundo 0"""
    z, y, x = np.mgrid[0:n, 0:n, 0:n] * esp
    c = (n - 1) * esp / 2
    dados = np.where((x - c) ** 2 + (y - c) ** 2 + (z - c) ** 2 <= raio_mm ** 2, 1000, 0).astype(np.int16)
    return Volume(dados=dados, espacamento=(esp, esp, esp)), c


# ------------------------------------------------------------------ motor
def test_plano_reto_reproduz_o_corte_original():
    rng = np.random.default_rng(7)
    dados = rng.integers(-1000, 2000, size=(12, 9, 11)).astype(np.int16)
    vol = Volume(dados=dados, espacamento=(1.0, 0.5, 0.5))
    origem = [10.0, 20.0, 30.0]
    k = 6  # corte do meio
    centro = [10.0 + 2.0, 20.0 + 1.0, 30.0 + k * 1.0]
    plano = plano_obliquo(vol, origem, AXIAL["normal"], AXIAL["cima"], centro, -2, 2, 1.0)
    assert plano.pixel_mm == 0.5 and (plano.linhas, plano.colunas) == (9, 11)
    assert plano.direita.tolist() == [1, 0, 0] and plano.baixo.tolist() == [0, 1, 0]
    img, canto = corte_obliquo(vol, origem, plano, 2)  # deslocamento 0 = o corte k
    assert np.allclose(img, dados[k])
    assert np.allclose(canto, [10.0, 20.0, 30.0 + k])
    # normal (0,0,-1): +1 mm ao longo da normal = 1 corte ABAIXO
    img_mais, canto_mais = corte_obliquo(vol, origem, plano, 3)
    assert np.allclose(img_mais, dados[k - 1]) and canto_mais[2] == pytest.approx(30.0 + k - 1)


@pytest.mark.parametrize("normal,cima", [
    ([1, 1, 1], [0, 0, 1]),
    ([0, 0.6, 0.8], [0, -0.8, 0.6]),
    ([0.3, -0.9, 0.2], [0, 0, 1]),
])
def test_esfera_vira_disco_do_mesmo_raio_em_qualquer_angulo(normal, cima):
    vol, c = _esfera()
    origem = [0.0, 0.0, 0.0]
    plano = plano_obliquo(vol, origem, normal, cima, [c, c, c], 0, 0, 1.0)
    img, canto = corte_obliquo(vol, origem, plano, 0)
    area_mm2 = float((img > 500).sum()) * plano.pixel_mm ** 2
    assert area_mm2 == pytest.approx(np.pi * 4.0 ** 2, rel=0.12)
    # o pixel claro mais central fica onde a geometria (posicao + orientacao) diz
    i, j = np.argwhere(img > 500).mean(axis=0)
    ponto = canto + j * plano.pixel_mm * plano.direita + i * plano.pixel_mm * plano.baixo
    assert np.allclose(ponto, [c, c, c], atol=plano.pixel_mm)
    # orientacao DICOM: direita e baixo perpendiculares entre si e a normal
    assert abs(np.dot(plano.direita, plano.baixo)) < 1e-9
    assert abs(np.dot(plano.direita, plano.normal)) < 1e-9


def test_faixa_media_mip_minip():
    dados = np.zeros((11, 5, 5), dtype=np.int16)
    dados[5] = 900  # so o corte do meio claro
    dados[4] = -300
    vol = Volume(dados=dados, espacamento=(1.0, 1.0, 1.0))
    plano = plano_obliquo(vol, [0, 0, 0], AXIAL["normal"], AXIAL["cima"], [2, 2, 5], 0, 0, 1.0, espessura_mm=2.0)
    mip, _ = corte_obliquo(vol, [0, 0, 0], plano, 0, 2.0, "mip")
    minip, _ = corte_obliquo(vol, [0, 0, 0], plano, 0, 2.0, "minip")
    media, _ = corte_obliquo(vol, [0, 0, 0], plano, 0, 2.0, "media")
    fino, _ = corte_obliquo(vol, [0, 0, 0], plano, 0)
    assert np.allclose(mip, 900) and np.allclose(minip, -300) and np.allclose(fino, 900)
    assert np.allclose(media, 200)  # (-300 + 900 + 0) / 3 planos (z = 4, 5, 6)
    with pytest.raises(ValueError, match="Modo"):
        corte_obliquo(vol, [0, 0, 0], plano, 0, 2.0, "outro")


def test_parametros_invalidos():
    vol, c = _esfera(n=11)
    base = dict(vol=vol, origem_volume=[0, 0, 0], centro=[c, c, c], inicio_mm=0, fim_mm=0, intervalo_mm=1.0)
    with pytest.raises(ValueError, match="sem direção"):
        plano_obliquo(normal=[0, 0, 0], cima=[0, 1, 0], **base)
    with pytest.raises(ValueError, match="sem direção"):
        plano_obliquo(normal=[0, 0, 1], cima=[0, 0, 5], **base)  # cima paralelo a normal
    with pytest.raises(ValueError, match="inválido"):
        plano_obliquo(normal=[0, 0], cima=[0, 1, 0], **base)
    with pytest.raises(ValueError, match="fora da tomografia"):
        plano_obliquo(**{**base, "centro": [99, 0, 0]}, normal=[0, 0, 1], cima=[0, 1, 0])
    with pytest.raises(ValueError, match="Cortes demais"):
        plano_obliquo(**{**base, "inicio_mm": -250, "fim_mm": 250}, normal=[0, 0, 1], cima=[0, 1, 0])
    with pytest.raises(ValueError, match="Intervalo"):
        plano_obliquo(**{**base, "intervalo_mm": 0.01}, normal=[0, 0, 1], cima=[0, 1, 0])
    with pytest.raises(ValueError, match="Espessura"):
        plano_obliquo(normal=[0, 0, 1], cima=[0, 1, 0], espessura_mm=99, **base)
    grande = Volume(dados=np.zeros((3, 3, 3), dtype=np.int16), espacamento=(400.0, 0.1, 400.0))
    with pytest.raises(ValueError, match="grande demais"):
        plano_obliquo(grande, [0, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0.1, 1], 0, 0, 1.0)


# ------------------------------------------------------------------ servidor
@pytest.fixture()
def serie_tc(db, tomografia):  # noqa: F811
    tomografia.series_instance_uid = SERIE
    db.commit()
    yield tomografia
    db.query(ReconstrucaoMPR).filter(ReconstrucaoMPR.orthanc_reference_id == tomografia.id).delete()
    db.commit()


def _pedido(**extra):
    # meio do volume artificial (70 x 60 colunas/linhas de 0,4 mm; 40 cortes de 0,5 mm)
    centro = [(COLUNAS - 1) * ESP_XY / 2, (LINHAS - 1) * ESP_XY / 2, (NZ - 1) * ESP_Z / 2]
    return {"normal": [0, 0.5, 0.866], "cima": [0, -0.866, 0.5], "centro": centro,
            "inicio_mm": -2, "fim_mm": 2, "intervalo_mm": 1, "espessura_mm": 0, "modo": "media", "nome": "Longo eixo 36", **extra}


@pytest.fixture()
def calibrado_fora_da_origem(orthanc_falso, monkeypatch):  # noqa: F811
    """O exame comeca em (-12, 7) mm no arquivo, e o curador dobrou a escala.
    Com a origem em (0, 0, 0), esquecer a calibracao da origem nao aparece."""
    ler = orthanc_client.obter_arquivo_instancia

    def deslocado(oid):
        ds = dcmread(io.BytesIO(ler(oid)))
        ds.ImagePositionPatient = [-12.0, 7.0, float(ds.ImagePositionPatient[2])]
        buf = io.BytesIO()
        ds.save_as(buf, enforce_file_format=True)
        return buf.getvalue()

    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", deslocado)
    monkeypatch.setattr(fonte, "buscar_calibracao", {SERIE: ESP_XY * 2}.get)
    return orthanc_falso


def test_serie_obliqua_em_exame_calibrado_sai_do_lugar_pedido(client, criar_usuario, serie_tc, calibrado_fora_da_origem):
    # RDX-149: o PR 727 renomeou o campo da calibracao, e aqui ela passou a ser ignorada
    dente = [(-12 + 35 * ESP_XY) * 2, (7 + 20 * ESP_XY) * 2, 20 * ESP_Z * 2]  # mm calibrados
    r = client.post(f"/reconstrucao/serie/{SERIE}/obliqua", headers=_cab(client, criar_usuario),
                    json=_pedido(normal=[0, 0, 1], cima=[0, -1, 0], centro=dente, inicio_mm=0, fim_mm=0))
    assert r.status_code == 201, r.text
    ds = dcmread(io.BytesIO(calibrado_fora_da_origem[0]))
    img = ds.pixel_array.astype(float)
    ys, xs = np.nonzero(img > (img.min() + img.max()) / 2)
    iop = np.array([float(v) for v in ds.ImageOrientationPatient])
    achado = (np.array([float(v) for v in ds.ImagePositionPatient])
              + iop[:3] * xs.mean() * float(ds.PixelSpacing[1]) + iop[3:] * ys.mean() * float(ds.PixelSpacing[0]))
    assert np.allclose(achado, dente, atol=0.5), (achado, dente)


def test_origem_da_estrutura_no_3d_leva_a_calibracao(calibrado_fora_da_origem):
    # RDX-149: sem isto o 3D da estrutura pintada aparece deslocado sobre o volume da Estacao
    from app.modules.segmentacoes_router import _origem_paciente

    assert _origem_paciente(fonte.geometria("corte-00")) == pytest.approx([-24.0, 14.0, 0.0])


def test_gera_serie_obliqua_no_mesmo_estudo(client, criar_usuario, serie_tc, orthanc_falso, db):  # noqa: F811
    cab = _cab(client, criar_usuario)
    r = client.post(f"/reconstrucao/serie/{SERIE}/obliqua", headers=cab, json=_pedido())
    assert r.status_code == 201, r.text
    dados = r.json()
    assert dados["plano"] == "obliquo" and dados["total_cortes"] == 5 and dados["estudo_uid"] == ESTUDO
    assert dados["numero_serie"] == 9801 and dados["tamanho_pixel_mm"] == pytest.approx(ESP_XY)
    assert dados["parametros"]["nome"] == "Longo eixo 36" and dados["criado_por"]
    assert len(orthanc_falso) == 5  # so os cortes novos
    cortes = [dcmread(io.BytesIO(b)) for b in orthanc_falso]
    ds = cortes[0]
    assert ds.SOPClassUID == CTImageStorage and ds.Modality == "CT"
    assert list(ds.ImageType) == ["DERIVED", "SECONDARY", "REFORMATTED"]
    assert ds.StudyInstanceUID == ESTUDO and ds.SeriesInstanceUID == dados["serie_uid"] != SERIE
    assert ds.ReferencedSeriesSequence[0].SeriesInstanceUID == SERIE
    assert ds.SeriesDescription == "RADIX - Angulada Longo eixo 36"
    assert ds.PatientID == "ANON-SINTETICO"  # dados do paciente: so os ja anonimizados da origem
    # orientacao = (direita, baixo) do plano pedido; normal da imagem = -normal pedida
    iop = np.array([float(v) for v in ds.ImageOrientationPatient])
    normal_img = np.cross(iop[:3], iop[3:])
    assert np.allclose(normal_img, -np.array([0, 0.5, 0.866]) / np.linalg.norm([0, 0.5, 0.866]), atol=1e-4)
    # cortes a 1 mm um do outro ao longo da normal, na ordem
    pos = np.array([[float(v) for v in c.ImagePositionPatient] for c in cortes])
    passos = np.linalg.norm(np.diff(pos, axis=0), axis=1)
    assert np.allclose(passos, 1.0, atol=1e-3)
    assert [int(c.InstanceNumber) for c in cortes] == [1, 2, 3, 4, 5]
    assert float(ds.SpacingBetweenSlices) == 1.0 and float(ds.SliceThickness) == pytest.approx(ESP_XY)
    assert len({(float(c.WindowCenter), float(c.WindowWidth)) for c in cortes}) == 1  # mesma janela na serie
    # registro, auditoria e a sincronizacao ignora os cortes gerados
    rec = db.query(ReconstrucaoMPR).filter(ReconstrucaoMPR.id == dados["id"]).one()
    assert rec.parametros["pixel_origem_mm"] == pytest.approx(ESP_XY)  # RDX-071: a escala da hora
    assert rec.instancias_orthanc == [f"derivada-{i}" for i in range(1, 6)]
    assert set(rec.instancias_orthanc) <= instancias_derivadas(db)
    log = db.query(AuditLog).filter(AuditLog.acao == "reconstrucao_obliqua", AuditLog.entidade_id == serie_tc.id).first()
    assert log and "5 cortes" in log.detalhes
    # a lista mostra a serie gerada; a segunda serie ganha o numero seguinte
    lista = client.get(f"/reconstrucao/serie/{SERIE}/obliqua", headers=cab).json()
    assert [x["id"] for x in lista] == [dados["id"]]
    r2 = client.post(f"/reconstrucao/serie/{SERIE}/obliqua", headers=cab,
                     json=_pedido(nome="", espessura_mm=3, modo="mip", inicio_mm=0, fim_mm=0))
    assert r2.status_code == 201 and r2.json()["numero_serie"] == 9802
    ds2 = dcmread(io.BytesIO(orthanc_falso[-1]))
    assert ds2.SeriesDescription == "RADIX - Serie angulada (TC)" and float(ds2.SliceThickness) == 3.0


def test_so_curadoria_gera_e_lista(client, criar_usuario, serie_tc, orthanc_falso):  # noqa: F811
    for perfil in (UserRole.estudante, UserRole.professor):
        cab = _cab(client, criar_usuario, perfil)
        assert client.post(f"/reconstrucao/serie/{SERIE}/obliqua", headers=cab, json=_pedido()).status_code == 403
        assert client.get(f"/reconstrucao/serie/{SERIE}/obliqua", headers=cab).status_code == 403
    assert client.post(f"/reconstrucao/serie/{SERIE}/obliqua", json=_pedido()).status_code == 401
    assert orthanc_falso == []
    admin = _cab(client, criar_usuario, UserRole.administrador)
    assert client.get(f"/reconstrucao/serie/{SERIE}/obliqua", headers=admin).status_code == 200


def test_pedidos_recusados(client, criar_usuario, serie_tc, orthanc_falso):  # noqa: F811
    cab = _cab(client, criar_usuario)
    url = f"/reconstrucao/serie/{SERIE}/obliqua"
    assert client.post("/reconstrucao/serie/abc;drop/obliqua", headers=cab, json=_pedido()).status_code in (404, 422)
    assert client.post("/reconstrucao/serie/1.2.3.4/obliqua", headers=cab, json=_pedido()).status_code == 404
    assert client.post(url, headers=cab, json=_pedido(normal=[0, 0])).status_code == 422
    assert client.post(url, headers=cab, json=_pedido(nome="<script>")).status_code == 422
    assert client.post(url, headers=cab, json=_pedido(modo="soma")).status_code == 422
    r = client.post(url, headers=cab, json=_pedido(normal=[0, 0, 0]))
    assert r.status_code == 422 and "sem direção" in r.json()["detail"]
    r = client.post(url, headers=cab, json=_pedido(centro=[500, 0, 0]))
    assert r.status_code == 422 and "fora da tomografia" in r.json()["detail"]
    r = client.post(url, headers=cab, json=_pedido(inicio_mm=-250, fim_mm=250, intervalo_mm=0.5))
    assert r.status_code == 422 and "Cortes demais" in r.json()["detail"]
    assert orthanc_falso == []
