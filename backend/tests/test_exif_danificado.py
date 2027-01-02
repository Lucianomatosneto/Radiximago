"""RDX-371: foto boa com o EXIF danificado continua entrando, sem girar, e sem levar o EXIF junto."""

import io
import struct

import pydicom
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageOps

from app.core.config import settings
from app.main import app
from app.modules import foto_para_dicom
from app.modules.anexos_curadoria import AnexoCuradoria, _regravar
from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_envios_imagens import orthanc_falso  # noqa: F401 (fixture)
from tests.test_foto_celular import _cab, _foto

ORIENTACAO = 0x0112


def _exif(contagem: int) -> bytes:
    """Etiqueta de orientacao; com contagem grande, ela aponta para fora do arquivo."""
    return b"Exif\0\0MM\0*\0\0\0\x08\0\x01" + struct.pack(">HHII", ORIENTACAO, 3, contagem, 0x00060000) + b"\0\0\0\0NOME-NO-EXIF"


def _jpg(contagem: int) -> bytes:
    saida = io.BytesIO()
    Image.linear_gradient("L").resize((640, 480)).convert("RGB").save(saida, "JPEG", exif=_exif(contagem))
    return saida.getvalue()


def test_exif_bom_gira_e_danificado_fica_como_esta():
    for contagem, tamanho in ((1, (480, 640)), (10241, (640, 480))):
        dados, _, _, *anexo = _regravar(_jpg(contagem))
        foto = pydicom.dcmread(io.BytesIO(foto_para_dicom.converter(_jpg(contagem))))
        assert tuple(anexo) == (foto.Columns, foto.Rows) == tamanho
        assert b"NOME-NO-EXIF" not in dados and b"Exif" not in dados


def test_outra_etiqueta_danificada_nao_impede_o_giro():
    largura_fora_do_arquivo = struct.pack(">HHII", 0x0100, 4, 500, 90000)
    exif = b"Exif\0\0MM\0*\0\0\0\x08\0\x02" + largura_fora_do_arquivo + struct.pack(">HHII", ORIENTACAO, 3, 1, 0x00060000) + b"\0\0\0\0"
    for formato in ("JPEG", "PNG", "WEBP"):
        saida = io.BytesIO()
        Image.new("RGB", (64, 48)).save(saida, formato, exif=exif)
        assert _regravar(saida.getvalue())[3:] == (48, 64), formato


@pytest.mark.parametrize("orientacao", range(10))
def test_cada_orientacao_sai_como_a_pillow_faria(orientacao):
    exif = Image.Exif()
    exif[ORIENTACAO] = orientacao
    saida = io.BytesIO()
    Image.effect_noise((64, 48), 90).save(saida, "PNG", exif=exif)
    with Image.open(saida) as a, Image.open(saida) as b:
        assert foto_para_dicom.endireitar(a).tobytes() == ImageOps.exif_transpose(b).tobytes()


def test_imagem_cortada_ao_meio_continua_recusada():
    with pytest.raises(foto_para_dicom.FotoInvalida):
        foto_para_dicom.converter(_jpg(10241)[:2000])


def test_as_rotas_aceitam_a_foto_com_exif_danificado(client, criar_usuario, criar_ficha, db, tmp_path, monkeypatch, orthanc_falso):  # noqa: F811
    monkeypatch.setattr(settings, "ANEXOS_DIR", str(tmp_path))
    servidor = TestClient(app, raise_server_exceptions=False)
    curador, ficha = criar_usuario(perfil=UserRole.curador), criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    try:
        r = servidor.post(f"/curation/{ficha.id}/anexos", headers=cabecalho_auth(obter_token(client, curador.email)),
                          files={"arquivo": ("a.jpg", _jpg(10241), "image/jpeg")})
        assert r.status_code == 200, r.text
    finally:
        db.query(AnexoCuradoria).filter(AnexoCuradoria.curation_id == ficha.id).delete()
        db.commit()
    r = _foto(servidor, _cab(client, criar_usuario()), conteudo=_jpg(10241))
    assert r.status_code == 200, r.text
