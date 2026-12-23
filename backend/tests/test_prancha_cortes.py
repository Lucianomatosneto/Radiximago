"""
Prancha de cortes (05/12/2026, Onda 3 da Estacao, item 8): cortes da pasta
pessoal numerados, com legenda e regua de 10 mm, em PDF; so o dono.
"""
import io
from datetime import datetime, timezone

import numpy as np
import pytest
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, SecondaryCaptureImageStorage, generate_uid

from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.pasta import PastaItem
from app.modules import prancha_cortes
from app.modules.prancha_cortes import (
    CortePrancha, corte_do_dicom, filme_em_pdf, montar_filme, montar_grade, montar_prancha_cortes, prancha_em_pdf,
)
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _dicom(pixels: np.ndarray, *, comentario="Corte 1: 0 mm (plano axial).", pixel_mm=0.25, janela=(1000, 2000),
           foto="MONOCHROME2") -> bytes:
    ds = Dataset()
    ds.file_meta = FileMetaDataset()
    ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds.file_meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    ds.file_meta.MediaStorageSOPInstanceUID = generate_uid()
    ds.SOPClassUID = SecondaryCaptureImageStorage
    ds.SOPInstanceUID = ds.file_meta.MediaStorageSOPInstanceUID
    ds.Rows, ds.Columns = pixels.shape[:2]
    if pixels.ndim == 3:
        ds.SamplesPerPixel, ds.PhotometricInterpretation, ds.PlanarConfiguration = 3, "RGB", 0
        ds.BitsAllocated, ds.BitsStored, ds.HighBit = 8, 8, 7
    else:
        ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, foto
        ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 16, 15
        if janela:
            ds.WindowCenter, ds.WindowWidth = janela
    ds.PixelRepresentation = 0
    if pixel_mm:
        ds.PixelSpacing = [pixel_mm, pixel_mm]
    if comentario:
        ds.ImageComments = comentario
    ds.PixelData = pixels.tobytes()
    b = io.BytesIO()
    ds.save_as(b, enforce_file_format=True)
    return b.getvalue()


def test_corte_do_dicom_aplica_a_janela_le_legenda_e_pixel():
    px = np.tile(np.arange(0, 2000, 20, dtype=np.uint16), (60, 1))
    c = corte_do_dicom(_dicom(px))
    a = np.asarray(c.imagem)
    assert c.legenda.startswith("Corte 1") and c.pixel_mm == 0.25 and c.imagem.mode == "L"
    assert a[0, 0] == 0 and a[0, -1] >= 250  # janela 0..2000 ocupa toda a faixa
    # MONOCHROME1 inverte; sem janela usa percentis; sem PixelSpacing a regua some
    inv = np.asarray(corte_do_dicom(_dicom(px, foto="MONOCHROME1")).imagem)
    assert inv[0, 0] == 255
    sem = corte_do_dicom(_dicom(px, janela=None, pixel_mm=None, comentario=None))
    assert sem.pixel_mm is None and sem.legenda == "" and np.asarray(sem.imagem).max() == 255
    # colorida (panoramica com o canal desenhado)
    rgb = np.zeros((20, 30, 3), dtype=np.uint8)
    rgb[..., 0] = 200
    cor = corte_do_dicom(_dicom(rgb))
    assert cor.imagem.mode == "RGB" and np.asarray(cor.imagem)[0, 0, 0] == 200


def test_monta_folhas_numeradas_com_regua_e_recusa_pedidos_ruins():
    corte = CortePrancha(imagem=_cinza(), legenda="Corte X", pixel_mm=0.2)
    paginas = montar_prancha_cortes([corte] * 13, "Teste", 12, datetime(2026, 12, 5, tzinfo=timezone.utc))
    assert len(paginas) == 2 and paginas[0].size == (1240, 1754)
    # a regua (amarela) aparece
    a = np.asarray(paginas[0])
    assert ((a[..., 0] > 240) & (a[..., 1] > 190) & (a[..., 2] < 60)).sum() > 20
    with pytest.raises(ValueError):
        montar_prancha_cortes([corte], "x", 7)
    with pytest.raises(ValueError):
        montar_prancha_cortes([], "x", 12)
    with pytest.raises(ValueError):
        montar_prancha_cortes([corte] * 401, "x", 20)
    pdf = prancha_em_pdf([corte] * 3, "Teste", 6)
    assert pdf.startswith(b"%PDF")


def test_montar_grade_e_filme_layouts():
    # FILME (Grupo E, 13/12/2026): motor comum colunas x linhas + layouts do filme
    corte = CortePrancha(imagem=_cinza(), legenda="Corte X", pixel_mm=0.2)
    # grade 2x2 = 4 por folha -> 5 imagens dão 2 folhas
    paginas = montar_grade([corte] * 5, "Filme", 2, 2)
    assert len(paginas) == 2 and paginas[0].size == (1240, 1754)
    # o filme só aceita layouts da lista (1x2, 2x2, 3x3… valem)
    assert len(montar_filme([corte], "x", 1, 2)) == 1
    assert len(montar_filme([corte] * 9, "x", 3, 3)) == 1
    with pytest.raises(ValueError):
        montar_filme([corte], "x", 5, 5)  # layout fora da lista
    with pytest.raises(ValueError):
        montar_grade([corte], "x", 0, 2)  # layout inválido
    with pytest.raises(ValueError):
        montar_grade([], "x", 2, 2)  # sem cortes
    pdf = filme_em_pdf([corte] * 2, "Filme", 2, 1)
    assert pdf.startswith(b"%PDF")


def _cinza():
    from PIL import Image

    return Image.fromarray(np.full((200, 300), 128, dtype=np.uint8), "L")


def test_rota_so_do_dono_em_pdf_e_auditada(client, db, criar_usuario, criar_referencia, monkeypatch):
    dono = criar_usuario(perfil=UserRole.estudante)
    outro = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia()
    item = PastaItem(usuario_id=dono.id, orthanc_reference_id=ref.id, estudo_origem_uid="1.2.3", estudo_uid="9.9.8",
                     serie_uid=f"9.9.8.{dono.id}", numero_serie=9902, tipo="panoramica", nome="Lado 36", parametros={},
                     total_imagens=3, bytes=10, instancias_orthanc=["c1", "c2", "c3"])
    db.add(item)
    db.commit()
    try:
        px = np.full((40, 60), 900, dtype=np.uint16)
        monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda ident: _dicom(px, comentario=f"Corte {ident}"))
        reguas = []
        monkeypatch.setattr(prancha_cortes, "texto_da_regua", lambda c: reguas.append(c) or "10 mm")
        r = client.get(f"/pasta/{item.id}/prancha?por_folha=6", headers=cabecalho_auth(obter_token(client, dono.email)))
        assert r.status_code == 200, r.text
        assert r.headers["content-type"] == "application/pdf" and r.content.startswith(b"%PDF")
        assert "attachment" in r.headers["content-disposition"]
        assert reguas == [False] * 3  # N1-04: exame nunca calibrado
        log = db.query(AuditLog).filter(AuditLog.acao == "pasta_prancha_cortes", AuditLog.entidade_id == item.id).one()
        assert "3 cortes" in log.detalhes and "Lado 36" not in log.detalhes
        assert client.get(f"/pasta/{item.id}/prancha", headers=cabecalho_auth(obter_token(client, outro.email))).status_code == 404
        assert client.get(f"/pasta/{item.id}/prancha?por_folha=7", headers=cabecalho_auth(obter_token(client, dono.email))).status_code == 422
        # nenhum corte legivel: avisa
        monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda ident: b"lixo")
        assert client.get(f"/pasta/{item.id}/prancha", headers=cabecalho_auth(obter_token(client, dono.email))).status_code == 502
    finally:
        db.query(PastaItem).filter(PastaItem.id == item.id).delete()
        db.commit()


def test_filme_da_pasta_monta_pdf_do_dono_e_valida(client, db, criar_usuario, criar_referencia, monkeypatch):
    # FILME (Grupo E, 13/12/2026): itens escolhidos + layout -> PDF, só do dono.
    dono = criar_usuario(perfil=UserRole.estudante)
    outro = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia()
    item = PastaItem(usuario_id=dono.id, orthanc_reference_id=ref.id, estudo_origem_uid="1.2.3", estudo_uid="9.9.7",
                     serie_uid=f"9.9.7.{dono.id}", numero_serie=9907, tipo="reformatacao", nome="Molar 36", parametros={},
                     total_imagens=4, bytes=10, instancias_orthanc=["c1", "c2", "c3", "c4"])
    db.add(item)
    db.commit()
    try:
        px = np.full((40, 60), 900, dtype=np.uint16)
        monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda ident: _dicom(px, comentario=f"Corte {ident}"))
        tok = cabecalho_auth(obter_token(client, dono.email))
        # layout 2x2 válido -> PDF
        reguas = []
        monkeypatch.setattr(prancha_cortes, "texto_da_regua", lambda c: reguas.append(c) or "10 mm")
        r = client.get(f"/pasta/filme?item={item.id}&colunas=2&linhas=2&titulo=Meu filme", headers=tok)
        assert r.status_code == 200, r.text
        assert r.headers["content-type"] == "application/pdf" and r.content.startswith(b"%PDF")
        assert "attachment" in r.headers["content-disposition"]
        assert reguas == [False] * 4  # N1-04: exame nunca calibrado
        log = db.query(AuditLog).filter(AuditLog.acao == "pasta_filme", AuditLog.entidade_id == item.id).one()
        assert "4 imagens" in log.detalhes and "Molar 36" not in log.detalhes  # auditoria sem nome dado pelo usuário
        # layout fora da lista -> 422
        assert client.get(f"/pasta/filme?item={item.id}&colunas=5&linhas=5", headers=tok).status_code == 422
        # item de outro dono -> 404
        assert client.get(f"/pasta/filme?item={item.id}&colunas=2&linhas=2",
                          headers=cabecalho_auth(obter_token(client, outro.email))).status_code == 404
        # nenhuma imagem legível -> 502
        monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda ident: b"lixo")
        assert client.get(f"/pasta/filme?item={item.id}&colunas=2&linhas=2", headers=tok).status_code == 502
    finally:
        db.query(PastaItem).filter(PastaItem.id == item.id).delete()
        db.commit()


def test_regua_marca_quando_a_escala_nao_foi_confirmada():
    # N1-04: 10 mm so sao 10 mm se a escala do exame foi conferida
    from app.modules.prancha_cortes import texto_da_regua

    assert [texto_da_regua(c) for c in (False, True, None)] == ["10 mm (não calibrado)", "10 mm", "10 mm"]
    data = datetime(2026, 12, 23, tzinfo=timezone.utc)
    folha = lambda c: montar_prancha_cortes([CortePrancha(_cinza(), "X", 0.2, c)], "T", 6, data)[0].tobytes()  # noqa: E731
    assert folha(False) != folha(True) == folha(None)


def test_posicao_do_melhor_momento_leva_a_marca():
    from types import SimpleNamespace

    from app.modules.prancha_router import linhas_do_momento

    momento = SimpleNamespace(plano="axial", corte=3, total_cortes=9, posicao_mm=[21.4, 36.8, 20.0], estrutura="", descricao="", complementares="")
    posicao = lambda c: linhas_do_momento(momento, c)[1].valor  # noqa: E731
    assert posicao(False) == "21.4 · 36.8 · 20.0 (não calibrado)"
    assert posicao(True) == posicao(None) == "21.4 · 36.8 · 20.0"
