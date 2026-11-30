"""
SERVIDOR DICOMweb DE TESTE para a Estacao de trabalho (30/11/2026).

So para desenvolvimento e testes automaticos: gera uma tomografia
odontologica SINTETICA (nenhum dado de paciente - formas geometricas que
imitam ar, partes moles, arcada, dentes e canal) e responde as tres rotas
DICOMweb que a Estacao usa, no mesmo formato do Orthanc:

  GET /dicom-web/studies/{estudo}/series                          (QIDO)
  GET /dicom-web/studies/{estudo}/series/{serie}/metadata         (WADO-RS)
  GET /dicom-web/studies/{estudo}/series/{serie}/instances/{sop}/frames/1

Uso:  python servidor_dicomweb_teste.py [porta]   (padrao 8099)
A escala e a de muitas TCFC (0 a 4095, NAO e HU), para testar a conversao.
"""
from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pydicom
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

ESTUDO = "2.25.1000000000000000000000000000000001"
SERIE = "2.25.1000000000000000000000000000000002"
COLUNAS, LINHAS, CORTES = 192, 192, 128
ESPACO = 0.3  # mm (voxel isotropico)


def volume_sintetico() -> np.ndarray:
    """Valores 0..4095: ar 0, partes moles ~1000, osso 2000-2600, dentes ~3200."""
    z, y, x = np.mgrid[0:CORTES, 0:LINHAS, 0:COLUNAS].astype(np.float32)
    cx, cy = COLUNAS / 2, LINHAS * 0.62
    v = np.zeros((CORTES, LINHAS, COLUNAS), np.float32)
    # rosto (partes moles): elipse grande
    v[((x - cx) / 85) ** 2 + ((y - LINHAS / 2) / 80) ** 2 < 1] = 1000
    # arcada (ferradura): anel eliptico, so a metade de cima
    r = np.sqrt(((x - cx) / 60) ** 2 + ((y - cy) / 55) ** 2)
    arcada = (r > 0.75) & (r < 1.0) & (y < cy + 10)
    nivel_osso = (z > 30) & (z < 90)
    v[arcada & nivel_osso] = 2300
    # dentes: cilindros sobre a arcada, mais densos, com o canal (polpa) no meio
    for ang in np.linspace(np.pi * 0.08, np.pi * 0.92, 12):
        tx, ty = cx + 52 * np.cos(ang), cy - 48 * np.sin(ang)
        d = np.sqrt((x - tx) ** 2 + (y - ty) ** 2)
        dente = (d < 6) & (z > 55) & (z < 115)
        v[dente] = 3200
        v[(d < 1.6) & (z > 60) & (z < 110)] = 1100
    # canal mandibular: tubo de baixa densidade dentro do osso
    canal = (np.abs(r - 0.875) < 0.04) & (np.abs(z - 45) < 4) & (y < cy + 10)
    v[canal] = 1050
    rng = np.random.default_rng(7)
    v += rng.normal(0, 40, v.shape).astype(np.float32)
    return np.clip(v, 0, 4095).astype(np.uint16)


VOLUME = volume_sintetico()
SOPS = [f"2.25.{2000000000000000000000000000000000 + k}" for k in range(CORTES)]


def instancia(k: int) -> Dataset:
    ds = Dataset()
    ds.file_meta = FileMetaDataset()
    ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds.SOPClassUID = "1.2.840.10008.5.1.4.1.1.2"
    ds.SOPInstanceUID = SOPS[k]
    ds.StudyInstanceUID = ESTUDO
    ds.SeriesInstanceUID = SERIE
    ds.FrameOfReferenceUID = "2.25.1000000000000000000000000000000003"
    ds.Modality = "CT"
    ds.PatientName = "SINTETICO^TESTE"
    ds.PatientID = "RADIX-TESTE-SINTETICO"
    ds.StudyDate = "20260101"
    ds.SeriesNumber = 1
    ds.InstanceNumber = k + 1
    ds.Rows, ds.Columns = LINHAS, COLUNAS
    ds.PixelSpacing = [ESPACO, ESPACO]
    ds.SliceThickness = ESPACO
    ds.ImagePositionPatient = [0.0, 0.0, k * ESPACO]
    ds.ImageOrientationPatient = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0]
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 16
    ds.BitsStored = 12
    ds.HighBit = 11
    ds.PixelRepresentation = 0
    ds.RescaleIntercept = 0
    ds.RescaleSlope = 1
    ds.WindowCenter = 2048
    ds.WindowWidth = 4096
    return ds


def metadados() -> list[dict]:
    saida = []
    for k in range(CORTES):
        j = instancia(k).to_json_dict()
        j["7FE00010"] = {"vr": "OW", "BulkDataURI": f"/dicom-web/studies/{ESTUDO}/series/{SERIE}/instances/{SOPS[k]}/frames/1"}
        j["00020010"] = {"vr": "UI", "Value": [ExplicitVRLittleEndian]}
        saida.append(j)
    return saida


METADADOS = json.dumps(metadados()).encode()


class Tratador(BaseHTTPRequestHandler):
    def log_message(self, *a):  # silencioso
        pass

    def _enviar(self, corpo: bytes, tipo: str, extra: dict | None = None):
        self.send_response(200)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corpo)

    def do_GET(self):  # noqa: N802
        caminho = self.path.split("?")[0]
        base = f"/dicom-web/studies/{ESTUDO}/series"
        if caminho == base:
            qido = [{"0020000E": {"vr": "UI", "Value": [SERIE]}, "00080060": {"vr": "CS", "Value": ["CT"]},
                     "00200011": {"vr": "IS", "Value": [1]}, "00201209": {"vr": "IS", "Value": [CORTES]}}]
            return self._enviar(json.dumps(qido).encode(), "application/dicom+json")
        if caminho == f"{base}/{SERIE}/metadata":
            return self._enviar(METADADOS, "application/dicom+json")
        prefixo = f"{base}/{SERIE}/instances/"
        if caminho.startswith(prefixo) and caminho.endswith("/frames/1"):
            sop = caminho[len(prefixo):-len("/frames/1")]
            if sop not in SOPS:
                self.send_error(404)
                return
            dados = VOLUME[SOPS.index(sop)].tobytes()
            fronteira = "radixfronteira"
            corpo = (f"--{fronteira}\r\nContent-Type: application/octet-stream;transfer-syntax={ExplicitVRLittleEndian}\r\n\r\n").encode() \
                + dados + f"\r\n--{fronteira}--\r\n".encode()
            return self._enviar(corpo, f'multipart/related; type="application/octet-stream"; boundary={fronteira}')
        self.send_error(404)


if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8099
    print(f"DICOMweb de teste em http://127.0.0.1:{porta}/dicom-web (estudo {ESTUDO})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", porta), Tratador).serve_forever()
