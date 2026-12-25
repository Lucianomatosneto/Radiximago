"""BANCADA DA ESTACAO - servidor de ensaio (22/12/2026, RDX-023).

Os testes das telas rodam sem placa de video e IMITAM o motor de imagens. Por
isso imagem esticada, quadro preto ou corte trocado nao aparecem neles. Aqui a
Estacao DE VERDADE (telas compiladas) abre num navegador de verdade, com o
exame sintetico de backend/tests/exame_sintetico.py: nenhum dado de paciente.

Este servidor faz o papel dos dois servicos que a Estacao chama:
  - /dicom-web/...  as imagens (no lugar do Orthanc e da portaria);
  - o resto         a API, com uma sessao de ensaio e respostas vazias.
So atende neste computador (127.0.0.1). Nao grava nada.

Quem liga e o servir.sh desta pasta. Uso direto:
  python servidor_bancada.py --porta 8790 --telas http://127.0.0.1:3790
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

import numpy as np  # noqa: E402
from pydicom.uid import ExplicitVRLittleEndian  # noqa: E402

from tests.exame_sintetico import cortes_coronais, cortes_dicom, cortes_inclinados  # noqa: E402

# os mesmos numeros estao em frontend-testes/estacao-real/apoio.ts
RAIZ_UID = "1.2.826.0.1.3680043.10.1338"
ESTUDO_CALIBRADO = f"{RAIZ_UID}.1"
ESTUDO_SEM_ESCALA = f"{RAIZ_UID}.2"
ESTUDO_GRANDE = f"{RAIZ_UID}.5"
ESTUDO_CORONAL = f"{RAIZ_UID}.3"
ESTUDO_INCLINADO = f"{RAIZ_UID}.4"

SESSAO = {
    "id": 1, "nome": "Ensaio da Bancada", "email": "ensaio@bancada.example", "perfil": "curador",
    "plano": "workstation", "foto_perfil_url": None, "termos_uso_pendentes": False, "termo_ciencia_pendente": False,
}
# o que a Estacao pede ao abrir; o resto responde 404, como um recurso que nao existe
RESPOSTAS = {
    "/auth/me": SESSAO,
    "/pasta": {"itens": [], "bytes_usados": 0, "limite_bytes": 1024**3},
    "/aulas": {"minhas": [], "compartilhadas": []},
    "/grupos": [],
}
FRONTEIRA = "radixbancada"


def cortes_do_exame_grande() -> list:
    """O mesmo exame com 400 cortes de 240 x 240 (RDX-135): com 80 cortes, a entrega a
    placa de video em lotes acaba depressa demais para mostrar um defeito."""
    base, saida = cortes_dicom(), []
    for k in range(400):
        ds = deepcopy(base[k * len(base) // 400])
        img = np.frombuffer(ds.PixelData, dtype=np.uint16).reshape(ds.Rows, ds.Columns)
        ds.PixelData = np.kron(img, np.ones((2, 2), dtype=np.uint16)).tobytes()
        ds.Rows, ds.Columns = ds.Rows * 2, ds.Columns * 2
        ds.PixelSpacing, ds.SliceThickness = [0.25, 0.25], 0.1
        ds.ImagePositionPatient, ds.InstanceNumber = [0.0, 0.0, round(k * 0.1, 3)], k + 1
        saida.append(ds)
    return saida


class Exame:
    """Um estudo com uma serie, pronto para responder o DICOMweb."""

    def __init__(self, estudo: str, cortes: list):
        self.estudo, self.serie = estudo, f"{estudo}.1"
        self.pixels: dict[str, bytes] = {}
        metadados = []
        for k, ds in enumerate(cortes):
            sop = f"{self.serie}.{k + 1}"
            ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.SOPInstanceUID = self.estudo, self.serie, sop
            self.pixels[sop] = ds.PixelData
            del ds.PixelData
            item = ds.to_json_dict()
            item["00020010"] = {"vr": "UI", "Value": [ExplicitVRLittleEndian]}
            metadados.append(item)
        self.metadados = json.dumps(metadados).encode()
        self.series = json.dumps([{
            "0020000E": {"vr": "UI", "Value": [self.serie]},
            "00080060": {"vr": "CS", "Value": ["CT"]},
            "00200011": {"vr": "IS", "Value": [1]},
            "00201209": {"vr": "IS", "Value": [len(self.pixels)]},
            "0008103E": {"vr": "LO", "Value": ["Exame sintetico"]},
        }]).encode()


ROTA_DICOM = re.compile(r"^/dicom-web/studies/([\d.]+)/series(?:/([\d.]+)/(?:(metadata)|instances/([\d.]+)/frames/1))?$")


def criar_tratador(exames: dict[str, Exame], telas: str):
    class Tratador(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def _enviar(self, status: int, corpo: bytes, tipo: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(corpo)))
            self.send_header("Access-Control-Allow-Origin", telas)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.end_headers()
            self.wfile.write(corpo)

        def _nao_existe(self) -> None:
            self._enviar(404, b'{"detail": "a bancada nao tem este recurso"}', "application/json")

        def do_GET(self) -> None:  # noqa: N802
            caminho = urlparse(self.path).path
            rota = ROTA_DICOM.match(caminho)
            if not rota:
                if caminho in RESPOSTAS:
                    self._enviar(200, json.dumps(RESPOSTAS[caminho]).encode(), "application/json")
                else:
                    self._nao_existe()
                return
            estudo, serie, metadados, sop = rota.groups()
            exame = exames.get(estudo)
            if exame is None or (serie and serie != exame.serie) or (sop and sop not in exame.pixels):
                self._nao_existe()
            elif metadados:
                self._enviar(200, exame.metadados, "application/dicom+json")
            elif sop:
                inicio = f"--{FRONTEIRA}\r\nContent-Type: application/octet-stream;transfer-syntax={ExplicitVRLittleEndian}\r\n\r\n"
                corpo = inicio.encode() + exame.pixels[sop] + f"\r\n--{FRONTEIRA}--\r\n".encode()
                self._enviar(200, corpo, f'multipart/related; type="application/octet-stream"; boundary={FRONTEIRA}')
            else:
                self._enviar(200, exame.series, "application/dicom+json")

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._enviar(204, b"", "text/plain")

        def do_POST(self) -> None:  # noqa: N802
            self._nao_existe()

        do_PUT = do_DELETE = do_POST

    return Tratador


def principal() -> None:
    p = argparse.ArgumentParser(description="Servidor de ensaio da Estacao")
    p.add_argument("--porta", type=int, default=8790)
    p.add_argument("--telas", default="http://127.0.0.1:3790", help="endereco das telas (para o CORS)")
    a = p.parse_args()
    exames = {e.estudo: e for e in (
        Exame(ESTUDO_CALIBRADO, cortes_dicom()), Exame(ESTUDO_SEM_ESCALA, cortes_dicom(com_escala=False)),
        Exame(ESTUDO_CORONAL, cortes_coronais()), Exame(ESTUDO_INCLINADO, cortes_inclinados()),
        Exame(ESTUDO_GRANDE, cortes_do_exame_grande()),
    )}
    print(f"Servidor da bancada em http://127.0.0.1:{a.porta}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.porta), criar_tratador(exames, a.telas)).serve_forever()


if __name__ == "__main__":
    principal()
