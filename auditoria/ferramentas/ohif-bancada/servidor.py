"""BANCADA DO VISUALIZADOR - servidor de ensaio com o OHIF DE VERDADE (07/12/2026).

Para que serve
--------------
O Radix muda o visualizador OHIF por fora (ohif/app-config.template.js):
traducoes, tecla Delete, mouse, "tamanho real" etc. O ambiente de testes das
telas NAO tem o OHIF; la o OHIF e imitado. Foi assim que duas correcoes
passaram nos testes e falharam na producao (PR 310 e PR 313): tinham sido
escritas para um OHIF imaginado.

Este servidor sobe, numa porta local e so para testes:
  - os arquivos do OHIF (pacote oficial @ohif/app, na MESMA versao da producao);
  - o app-config.js gerado do template do repositorio;
  - um DICOMweb de mentira em /dicom-web, com tres imagens INVENTADAS (um
    degrade com faixas). Nenhum dado de pessoa.

Quem liga e o servir.sh desta pasta (ele baixa o OHIF e gera o app-config.js).
Leia o LEIA-ME.md.

Uso direto:
  python servidor.py --dist CAMINHO/dist --config CAMINHO/app-config.js --porta 8765
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from pydicom.dataset import Dataset
from pydicom.uid import ExplicitVRLittleEndian

RAIZ_UID = "1.2.826.0.1.3680043.10.1337"  # raiz de identificadores so para ensaio
CAPTURA_SECUNDARIA = "1.2.840.10008.5.1.4.1.1.7"  # Secondary Capture Image Storage
RAIO_X_DIGITAL = "1.2.840.10008.5.1.4.1.1.1.1"  # Digital X-Ray Image Storage - For Presentation

LARGURA, ALTURA = 600, 400

# Os dois estudos de ensaio (os mesmos numeros estao em ohif-real/ohif.spec.ts)
ESTUDO_SEM_ESCALA = f"{RAIZ_UID}.1"  # como uma radiografia que chegou sem tamanho de pixel
ESTUDO_COM_ESCALA = f"{RAIZ_UID}.2"  # como as series que o Radix gera: 0,5 mm por pixel
ESTUDO_SO_DETECTOR = f"{RAIZ_UID}.3"  # radiografia de aparelho: so o tamanho do pixel NO DETECTOR (0,2 mm)


def _pixels() -> bytes:
    """Degrade horizontal com faixas: da para ver que a imagem apareceu."""
    x = np.linspace(20, 235, LARGURA, dtype=np.float32)
    img = np.tile(x, (ALTURA, 1))
    img[::40, :] = 255
    img[:, ::60] = 0
    return img.astype(np.uint8).tobytes()


def _instancia(
    n: int,
    descricao: str,
    modalidade: str,
    espacamento: list[float] | None,
    *,
    classe: str = CAPTURA_SECUNDARIA,
    espacamento_no_detector: list[float] | None = None,
) -> Dataset:
    ds = Dataset()
    ds.SOPClassUID = classe
    ds.SOPInstanceUID = f"{RAIZ_UID}.{n}.1.1"
    ds.StudyInstanceUID = f"{RAIZ_UID}.{n}"
    ds.SeriesInstanceUID = f"{RAIZ_UID}.{n}.1"
    ds.PatientName = "ENSAIO^BANCADA"
    ds.PatientID = f"BANCADA-{n}"
    ds.StudyDate = "20260101"
    ds.StudyTime = "120000"
    ds.AccessionNumber = ""
    ds.StudyID = str(n)
    ds.StudyDescription = descricao
    ds.SeriesDescription = descricao
    ds.Modality = modalidade
    ds.SeriesNumber = 1
    ds.InstanceNumber = 1
    ds.Rows = ALTURA
    ds.Columns = LARGURA
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 8
    ds.BitsStored = 8
    ds.HighBit = 7
    ds.PixelRepresentation = 0
    ds.WindowCenter = 128
    ds.WindowWidth = 255
    ds.NumberOfFrames = 1
    if espacamento:
        ds.PixelSpacing = espacamento
    if espacamento_no_detector:
        ds.ImagerPixelSpacing = espacamento_no_detector
    return ds


ESTUDOS = {
    ESTUDO_SEM_ESCALA: _instancia(1, "ENSAIO sem escala", "PX", None),
    ESTUDO_COM_ESCALA: _instancia(2, "ENSAIO com escala 0,5 mm", "OT", [0.5, 0.5]),
    ESTUDO_SO_DETECTOR: _instancia(3, "ENSAIO pixel do detector 0,2 mm", "DX", None, classe=RAIO_X_DIGITAL, espacamento_no_detector=[0.2, 0.2]),
}
PIXELS = _pixels()

NIVEL_ESTUDO = ["StudyInstanceUID", "PatientName", "PatientID", "StudyDate", "StudyTime", "AccessionNumber", "StudyID", "StudyDescription"]
NIVEL_SERIE = ["StudyInstanceUID", "SeriesInstanceUID", "Modality", "SeriesNumber", "SeriesDescription"]


def _json(ds: Dataset, campos: list[str] | None = None) -> dict:
    if campos is None:
        return ds.to_json_dict()
    recorte = Dataset()
    for campo in campos:
        if campo in ds:
            setattr(recorte, campo, getattr(ds, campo))
    return recorte.to_json_dict()


def _estudo_json(ds: Dataset) -> dict:
    d = _json(ds, NIVEL_ESTUDO)
    d["00080061"] = {"vr": "CS", "Value": [ds.Modality]}  # ModalitiesInStudy
    d["00201206"] = {"vr": "IS", "Value": [1]}  # NumberOfStudyRelatedSeries
    d["00201208"] = {"vr": "IS", "Value": [1]}  # NumberOfStudyRelatedInstances
    return d


def _serie_json(ds: Dataset) -> dict:
    d = _json(ds, NIVEL_SERIE)
    d["00201209"] = {"vr": "IS", "Value": [1]}  # NumberOfSeriesRelatedInstances
    return d


class Pedido(BaseHTTPRequestHandler):
    dist = "."
    config = ""

    def log_message(self, *_):  # silencioso: quem mostra o resultado e o teste
        pass

    def _manda(self, codigo: int, corpo: bytes, tipo: str, extra: dict | None = None):
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        for nome, valor in (extra or {}).items():
            self.send_header(nome, valor)
        self.end_headers()
        self.wfile.write(corpo)

    def _manda_json(self, dados):
        self._manda(200, json.dumps(dados).encode(), "application/dicom+json")

    def do_GET(self):  # noqa: N802 (nome exigido pela biblioteca)
        url = urlparse(self.path)
        caminho = url.path
        if caminho == "/app-config.js":
            with open(Pedido.config, "rb") as arquivo:
                return self._manda(200, arquivo.read(), "application/javascript")
        if caminho.startswith("/dicom-web/"):
            return self._dicomweb(caminho[len("/dicom-web"):], parse_qs(url.query))
        return self._arquivo(caminho)

    # ------------------------------------------------------------ DICOMweb de mentira
    def _dicomweb(self, c: str, consulta: dict):
        if c == "/studies":
            pedido = (consulta.get("StudyInstanceUID") or consulta.get("0020000D") or [None])[0]
            lista = [ds for uid, ds in ESTUDOS.items() if not pedido or uid in pedido.split(",")]
            return self._manda_json([_estudo_json(ds) for ds in lista])
        m = re.fullmatch(r"/studies/([\d.]+)/series", c)
        if m and m.group(1) in ESTUDOS:
            return self._manda_json([_serie_json(ESTUDOS[m.group(1)])])
        m = re.fullmatch(r"/studies/([\d.]+)(?:/series/[\d.]+)?/(?:metadata|instances)", c)
        if m and m.group(1) in ESTUDOS:
            return self._manda_json([_json(ESTUDOS[m.group(1)])])
        m = re.fullmatch(r"/studies/([\d.]+)/series/[\d.]+/instances/[\d.]+/frames/\d+", c)
        if m and m.group(1) in ESTUDOS:
            limite = "ENSAIOBANCADA"
            corpo = (
                f"--{limite}\r\nContent-Type: application/octet-stream; transfer-syntax={ExplicitVRLittleEndian}\r\n\r\n".encode()
                + PIXELS
                + f"\r\n--{limite}--\r\n".encode()
            )
            return self._manda(200, corpo, f'multipart/related; type="application/octet-stream"; boundary={limite}')
        return self._manda(404, b"[]", "application/dicom+json")

    # ------------------------------------------------------------ arquivos do OHIF
    def _arquivo(self, caminho: str):
        relativo = caminho.lstrip("/") or "index.html"
        alvo = os.path.normpath(os.path.join(Pedido.dist, relativo))
        dentro = alvo == Pedido.dist or alvo.startswith(Pedido.dist + os.sep)
        if not dentro or not os.path.isfile(alvo):
            # aplicativo de pagina unica: /viewer, / etc. devolvem o index.html
            if "." in os.path.basename(relativo):
                return self._manda(404, b"", "text/plain")
            alvo = os.path.join(Pedido.dist, "index.html")
        tipo = "application/wasm" if alvo.endswith(".wasm") else (mimetypes.guess_type(alvo)[0] or "application/octet-stream")
        with open(alvo, "rb") as arquivo:
            corpo = arquivo.read()
        # os mesmos cabecalhos de isolamento que o nginx da imagem do OHIF manda
        self._manda(200, corpo, tipo, {"Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp"})


def main():
    p = argparse.ArgumentParser(description="Bancada do visualizador: OHIF de verdade com imagens inventadas.")
    p.add_argument("--dist", required=True, help="pasta dist do pacote @ohif/app")
    p.add_argument("--config", required=True, help="app-config.js gerado do template do repositorio")
    p.add_argument("--porta", type=int, default=8765)
    a = p.parse_args()
    Pedido.dist = os.path.abspath(a.dist)
    Pedido.config = os.path.abspath(a.config)
    print(f"bancada do OHIF em http://127.0.0.1:{a.porta}/viewer?StudyInstanceUIDs={ESTUDO_SEM_ESCALA}", flush=True)
    # so 127.0.0.1: a bancada nao fica visivel para outros computadores da rede
    ThreadingHTTPServer(("127.0.0.1", a.porta), Pedido).serve_forever()


if __name__ == "__main__":
    main()
