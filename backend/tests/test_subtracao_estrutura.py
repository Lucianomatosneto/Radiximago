"""
SÉRIE SEM A ESTRUTURA (C-3, ensino/pesquisa, 20/12/2026).

Confere:
- gerar_serie_subtraida vira para AR (-1000 HU) só os voxels da máscara, corte
  a corte, alinhado ao grid (máscara[k] = corte g.ids[k]); fora da máscara nada
  muda; a série nova é DERIVED/SECONDARY, referencia a original e vai para o
  estudo privado; rollback tira do Orthanc o que subiu se algo falhar no meio;
- o endpoint é gateado por RECURSO_VOLUMETRIA_ESTRUTURA (404 quando desligado),
  404 para estrutura inexistente, e no caminho feliz salva um item 'subtracao'
  na pasta pessoal e registra a auditoria.
Dados inventados (grid pequeno, Orthanc simulado).
"""

import io

import numpy as np
import pytest
from pydicom import dcmread
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

from app.core.config import settings
from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.pasta import PastaItem
from app.modules.reconstrucao import fonte, router as recon
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _auth, _png

CT_STORAGE = "1.2.840.10008.5.1.4.1.1.2"
FUNDO = 40  # valor bruto do "tecido" fora da estrutura


def _corte_dicom(linhas: int, colunas: int, serie_uid: str) -> bytes:
    ds = Dataset()
    ds.file_meta = FileMetaDataset()
    ds.file_meta.MediaStorageSOPClassUID = CT_STORAGE
    ds.file_meta.MediaStorageSOPInstanceUID = generate_uid()
    ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds.SOPClassUID = CT_STORAGE
    ds.SOPInstanceUID = ds.file_meta.MediaStorageSOPInstanceUID
    ds.SeriesInstanceUID = serie_uid
    ds.StudyInstanceUID = generate_uid()
    ds.Modality = "CT"
    ds.Rows, ds.Columns = linhas, colunas
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 16, 15
    ds.PixelRepresentation = 1  # int16 com sinal (aceita -1000)
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.RescaleSlope, ds.RescaleIntercept = 1, 0  # bruto == HU
    ds.ImageType = ["ORIGINAL", "PRIMARY", "AXIAL"]
    ds.PixelData = np.full((linhas, colunas), FUNDO, dtype=np.int16).tobytes()
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    return buf.getvalue()


class _FakeOrthanc:
    """Orthanc simulado: guarda os cortes por id e captura o que é enviado."""

    def __init__(self, cortes: dict[str, bytes]):
        self.cortes = cortes
        self.enviados: list[bytes] = []
        self.excluidos: list[str] = []
        self._n = 0
        self.falhar_no = None  # 1-based: falha ao enviar o n-ésimo

    def obter_arquivo_instancia(self, oid):
        return self.cortes[oid]

    def enviar_instancia(self, conteudo):
        self._n += 1
        if self.falhar_no is not None and self._n == self.falhar_no:
            raise RuntimeError("falha simulada no envio")
        self.enviados.append(conteudo)
        return {"ID": f"up{self._n}"}

    def excluir_instancia(self, ident):
        self.excluidos.append(ident)


class _G:
    def __init__(self, ids, linhas=8, colunas=12, serie="1.2.serie.orig", fator=1.0):
        self.ids = ids
        self.linhas, self.colunas = linhas, colunas
        self.espacamento = (2.0, 0.5, 0.5)
        self.escala = fonte.Escala(fator=fator)
        self.primeiro = type("Cab", (), {"SeriesInstanceUID": serie})()


def _ligar_orthanc(monkeypatch, fake):
    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", fake.obter_arquivo_instancia)
    monkeypatch.setattr(orthanc_client, "enviar_instancia", fake.enviar_instancia)
    monkeypatch.setattr(orthanc_client, "excluir_instancia", fake.excluir_instancia)


# ----------------------------------------------------------------- unidade (gerar_serie_subtraida)


def test_subtrai_so_os_voxels_da_mascara_e_marca_derivada(monkeypatch):
    linhas, colunas, n = 8, 12, 4
    serie = "1.2.serie.orig"
    cortes = {f"c{i}": _corte_dicom(linhas, colunas, serie) for i in range(n)}
    g = _G(list(cortes.keys()), linhas, colunas, serie)
    fake = _FakeOrthanc(cortes)
    _ligar_orthanc(monkeypatch, fake)

    mascara = np.zeros((n, linhas, colunas), dtype=bool)
    mascara[1, 2:5, 3:7] = True   # estrutura no corte 1
    mascara[3, 0:2, 0:2] = True   # e no corte 3

    r = recon.gerar_serie_subtraida(g, mascara, "Dente 36", 9901, "1.2.estudo.privado", serie)

    assert r.total_cortes == n and r.cortes_alterados == 2 and len(r.instancias) == n
    assert len(fake.enviados) == n and not fake.excluidos
    saidas = [dcmread(io.BytesIO(b)) for b in fake.enviados]
    # todos na mesma série nova, numerados em ordem, derivados, referenciando a original
    assert {s.SeriesInstanceUID for s in saidas} == {r.serie_uid}
    assert [int(s.InstanceNumber) for s in saidas] == [1, 2, 3, 4]
    for s in saidas:
        assert list(s.ImageType[:2]) == ["DERIVED", "SECONDARY"]
        assert s.StudyInstanceUID == "1.2.estudo.privado"
        assert s.ReferencedSeriesSequence[0].SeriesInstanceUID == serie
    # pixels: dentro da máscara viram ar (-1000); fora continuam FUNDO
    p1 = saidas[1].pixel_array
    assert (p1[2:5, 3:7] == -1000).all()
    assert (p1[0:2, 7:] == FUNDO).all()  # fora da estrutura, intocado
    assert (saidas[0].pixel_array == FUNDO).all()  # corte sem pintura, intocado
    assert (saidas[3].pixel_array[0:2, 0:2] == -1000).all()


def test_rollback_tira_do_orthanc_se_falhar_no_meio(monkeypatch):
    linhas, colunas, n = 8, 12, 4
    serie = "1.2.serie.orig"
    cortes = {f"c{i}": _corte_dicom(linhas, colunas, serie) for i in range(n)}
    g = _G(list(cortes.keys()), linhas, colunas, serie)
    fake = _FakeOrthanc(cortes)
    fake.falhar_no = 3  # falha ao enviar o 3º corte
    _ligar_orthanc(monkeypatch, fake)
    mascara = np.zeros((n, linhas, colunas), dtype=bool)
    mascara[0, 1:3, 1:3] = True
    with pytest.raises(RuntimeError):
        recon.gerar_serie_subtraida(g, mascara, "X", 9901, "1.2.estudo.privado", serie)
    # subiram 2 antes de falhar -> os 2 foram excluídos (nada pela metade)
    assert fake.excluidos == ["up1", "up2"]


def test_mascara_de_tamanho_errado_recusada():
    g = _G([f"c{i}" for i in range(4)])
    with pytest.raises(ValueError):
        recon.gerar_serie_subtraida(g, np.zeros((3, 8, 12), dtype=bool), "X", 9901, "e", "s")


def test_extrai_so_a_estrutura_ar_fora_hu_dentro(monkeypatch):
    linhas, colunas, n = 8, 12, 4
    serie = "1.2.serie.orig"
    cortes = {f"c{i}": _corte_dicom(linhas, colunas, serie) for i in range(n)}
    g = _G(list(cortes.keys()), linhas, colunas, serie)
    fake = _FakeOrthanc(cortes)
    _ligar_orthanc(monkeypatch, fake)

    mascara = np.zeros((n, linhas, colunas), dtype=bool)
    mascara[1, 2:5, 3:7] = True  # estrutura só no corte 1

    r = recon.gerar_serie_extraida(g, mascara, "Dente 36", 9901, "1.2.estudo.privado", serie)
    assert r.total_cortes == n and r.cortes_alterados == 1 and len(r.instancias) == n
    saidas = [dcmread(io.BytesIO(b)) for b in fake.enviados]
    assert {s.SeriesInstanceUID for s in saidas} == {r.serie_uid}
    for s in saidas:
        assert list(s.ImageType[:2]) == ["DERIVED", "SECONDARY"]
    # corte 1: dentro da máscara mantém a HU (FUNDO); fora vira ar
    p1 = saidas[1].pixel_array
    assert (p1[2:5, 3:7] == FUNDO).all()   # estrutura: HU real preservada
    assert (p1[0:2, 0:2] == -1000).all()   # fora da estrutura: ar
    # corte sem estrutura: tudo ar
    assert (saidas[0].pixel_array == -1000).all()


# ----------------------------------------------------------------- endpoint


@pytest.fixture
def tomografia_fake(monkeypatch):
    """fonte.geometria + Orthanc simulado com cortes de 8x12; devolve o fake."""
    serie = "1.2.serie.orig"
    cortes = {f"c{i}": _corte_dicom(8, 12, serie) for i in range(10)}
    fake = _FakeOrthanc(cortes)
    _ligar_orthanc(monkeypatch, fake)
    monkeypatch.setattr(fonte, "geometria", lambda orthanc_id: _G(list(cortes.keys()), 8, 12, serie))
    return fake


def _pintar(client, h, ficha_id, nome, corte, caixa):
    corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _png(largura=12, altura=8, caixa=caixa),
             "plano": "axial", "corte": corte}
    r = client.post(f"/segmentacoes/ficha/{ficha_id}", json=corpo, headers=h)
    assert r.status_code == 201, r.text


def test_endpoint_gateado_pela_chave_desligada(client, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(settings, "RECURSO_VOLUMETRIA_ESTRUTURA", False)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    r = client.post(f"/segmentacoes/ficha/{ficha.id}/subtrair-estrutura", json={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 404


def test_endpoint_estrutura_inexistente(client, criar_usuario, criar_ficha, tomografia_fake):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    r = client.post(f"/segmentacoes/ficha/{ficha.id}/subtrair-estrutura", json={"nome": "Canal"}, headers=h)
    assert r.status_code == 404


def test_endpoint_salva_serie_sem_estrutura_na_pasta(client, db, criar_usuario, criar_ficha, tomografia_fake):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    usuario = criar_usuario(perfil=UserRole.curador)
    h = cabecalho_auth(obter_token(client, usuario.email))
    _pintar(client, h, ficha.id, "Dente 36", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", 5, (4, 2, 8, 6))
    r = client.post(f"/segmentacoes/ficha/{ficha.id}/subtrair-estrutura", json={"nome": " dente 36 "}, headers=h)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["total_cortes"] == 10 and j["cortes_alterados"] >= 2 and j["uso"] == "ensino_pesquisa"
    item = db.get(PastaItem, j["item_id"])
    assert item is not None and item.tipo == "subtracao" and item.usuario_id == usuario.id
    assert item.parametros["pixel_origem_mm"] == 0.5  # RDX-071
    assert item.serie_uid == j["serie_uid"] and item.total_imagens == 10
    assert tomografia_fake.enviados and not tomografia_fake.excluidos
    reg = (db.query(AuditLog).filter(AuditLog.usuario_id == usuario.id, AuditLog.acao == "pasta_subtracao_estrutura")
           .order_by(AuditLog.id.desc()).first())
    assert reg is not None
    # limpeza (o teardown do criar_ficha não conhece itens da pasta)
    db.query(PastaItem).filter(PastaItem.id == item.id).delete()
    db.commit()


def test_endpoint_extrai_so_a_estrutura_na_pasta(client, db, criar_usuario, criar_ficha, tomografia_fake):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    usuario = criar_usuario(perfil=UserRole.curador)
    h = cabecalho_auth(obter_token(client, usuario.email))
    _pintar(client, h, ficha.id, "Dente 36", 2, (4, 2, 8, 6))
    r = client.post(f"/segmentacoes/ficha/{ficha.id}/extrair-estrutura", json={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["total_cortes"] == 10 and j["uso"] == "ensino_pesquisa"
    item = db.get(PastaItem, j["item_id"])
    assert item is not None and item.tipo == "extracao" and item.total_imagens == 10
    assert item.parametros["pixel_origem_mm"] == 0.5  # RDX-071
    reg = (db.query(AuditLog).filter(AuditLog.usuario_id == usuario.id, AuditLog.acao == "pasta_extracao_estrutura")
           .order_by(AuditLog.id.desc()).first())
    assert reg is not None
    db.query(PastaItem).filter(PastaItem.id == item.id).delete()
    db.commit()


@pytest.mark.parametrize("gerar", [recon.gerar_serie_subtraida, recon.gerar_serie_extraida])
@pytest.mark.parametrize("fator, pixel, posicao, espessura", [(1.0, 0.5, 6.0, 2.0), (2.0, 1.0, 12.0, 4.0)])
def test_copia_leva_a_calibracao_da_serie(monkeypatch, gerar, fator, pixel, posicao, espessura):
    # RDX-069: sem isto a serie nova voltava para a escala do arquivo
    ds = dcmread(io.BytesIO(_corte_dicom(8, 12, "1.2.serie.orig")))
    ds.PixelSpacing, ds.ImagePositionPatient, ds.SliceThickness, ds.SliceLocation = [0.5, 0.5], [-3.0, 4.0, 6.0], 2.0, 6.0
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    fake = _FakeOrthanc({"c0": buf.getvalue()})
    _ligar_orthanc(monkeypatch, fake)
    mascara = np.zeros((1, 8, 12), dtype=bool)
    mascara[0, 2:5, 3:7] = True

    gerar(_G(["c0"], fator=fator), mascara, "Dente 36", 9901, "1.2.estudo.privado", "1.2.serie.orig")

    novo = dcmread(io.BytesIO(fake.enviados[0]))
    assert list(novo.PixelSpacing) == [pixel, pixel]
    assert float(novo.ImagePositionPatient[2]) == posicao and float(novo.SliceThickness) == espessura
    assert float(novo.SliceLocation) == posicao  # RDX-071
    assert ("Escala calibrada pelo curador: pixel de 1 mm." in novo.DerivationDescription) is (fator != 1)
    assert len(novo.DerivationDescription) <= 1024


@pytest.mark.parametrize("gerar", [recon.gerar_serie_subtraida, recon.gerar_serie_extraida])
@pytest.mark.parametrize("escala, pixel", [(fonte.Escala(pixel_mm=0.25, calibrada=True), [0.25, 0.25]), (fonte.Escala(), None)])
def test_copia_de_arquivo_sem_tamanho_de_pixel(monkeypatch, gerar, escala, pixel):
    # RDX-057: calibrada, a copia passa a dizer o pixel; sem calibracao, continua sem dizer
    ds = dcmread(io.BytesIO(_corte_dicom(8, 12, "1.2.serie.orig")))
    if "PixelSpacing" in ds:
        del ds.PixelSpacing
    ds.ImagePositionPatient, ds.SliceThickness = [-3.0, 4.0, 6.0], 2.0
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    fake = _FakeOrthanc({"c0": buf.getvalue()})
    _ligar_orthanc(monkeypatch, fake)
    mascara = np.zeros((1, 8, 12), dtype=bool)
    mascara[0, 2:5, 3:7] = True
    g = _G(["c0"])
    g.escala = escala

    gerar(g, mascara, "Dente 36", 9901, "1.2.estudo.privado", "1.2.serie.orig")

    novo = dcmread(io.BytesIO(fake.enviados[0]))
    assert (list(novo.PixelSpacing) if "PixelSpacing" in novo else None) == pixel
    assert float(novo.ImagePositionPatient[2]) == 6.0 and float(novo.SliceThickness) == 2.0


def test_escala_sem_tamanho_do_pixel_no_arquivo(monkeypatch):
    # RDX-057: a calibracao diz o tamanho do pixel que falta. A posicao e a espessura dos
    # cortes ja estao em mm no arquivo: multiplica-las mudava a altura do exame
    monkeypatch.setattr(fonte, "buscar_calibracao", {"1.2.s": 0.25}.get)
    ds = Dataset()
    ds.SeriesInstanceUID, ds.ImagePositionPatient, ds.SliceThickness = "1.2.s", [-3.0, 4.0, 6.0], 2.0
    escala = fonte.escala_da_serie(ds)
    fonte.gravar_na_escala(ds, escala)
    assert escala == fonte.Escala(pixel_mm=0.25, calibrada=True)
    assert list(ds.PixelSpacing) == [0.25, 0.25]
    assert list(ds.ImagePositionPatient) == [-3.0, 4.0, 6.0] and ds.SliceThickness == 2.0
    assert "pixel de 0.25 mm" in ds.DerivationDescription


def test_pixel_nao_quadrado_calibra_pela_largura(monkeypatch):
    # RDX-071: a mesma conta da Estacao (frontend/src/lib/estacao/calibracao.ts)
    monkeypatch.setattr(fonte, "buscar_calibracao", {"1.2.s": 0.8}.get)
    ds = Dataset()
    ds.SeriesInstanceUID, ds.PixelSpacing, ds.ImagePositionPatient = "1.2.s", [0.5, 0.4], [-3.0, 4.0, 6.0]
    fonte.gravar_na_escala(ds, fonte.escala_da_serie(ds))
    assert list(ds.PixelSpacing) == [1.0, 0.8] and list(ds.ImagePositionPatient) == [-6.0, 8.0, 12.0]
