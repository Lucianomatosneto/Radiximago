"""
ESCALA DAS RADIOGRAFIAS 2D NO VISUALIZADOR (06/12/2026, relatorio de teste
BUG-16; decisao do Luciano: "Calibracao pelo curador").

Problema: em radiografias 2D (panoramica, periapical...) o tamanho do pixel
do cabecalho nao da milimetro de verdade (e o do detector, sem a ampliacao,
ou nem existe) - a regua do visualizador mostrava 1380 mm numa panoramica.

O que esta rota faz: a portaria das imagens (orthanc/cors-proxy.conf.template)
manda para ca o pedido dos METADADOS de uma serie
(/dicom-web/studies/{estudo}/series/{serie}/metadata). O Radix busca no
Orthanc e, so nas series 2D (modalidade que nao e CT, MR ou PT):
- serie CALIBRADA pelo curador (tabela calibracoes_serie): entrega o tamanho
  do pixel calibrado - a regua mostra mm corretos;
- serie SEM calibracao: tira o tamanho do pixel - a regua mostra "px", em vez
  de milimetros inventados.
O arquivo no Orthanc nao muda. Tomografias passam sem mudanca (a Estacao
aplica a calibracao no navegador, ver frontend/src/lib/estacao/calibracao.ts).
Permissao: a mesma regra da portaria (classificar_pedido + decidir).
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response
from sqlalchemy.orm import Session

from app.core.acesso_imagens import classificar_pedido, decidir
from app.core.cabecalhos import disposicao_de_arquivo
from app.core.config import settings
from app.core.database import get_db
from app.modules import orthanc_client
from app.modules.auth import obter_usuario_atual
from app.modules.calibracao import CalibracaoSerie
from app.modules.users import User

router = APIRouter(prefix="/visualizador", tags=["Visualizador (portaria das imagens)"])

MODALIDADES_VOLUME = {"CT", "MR", "PT"}
TAG_MODALIDADE = "00080060"
TAGS_ESCALA = ("00280030", "00181164", "00181114", "00280A02", "00280A04")  # PixelSpacing, ImagerPixelSpacing, ampliacao, tipo/descricao de calibracao


def ajustar_escala_2d(instancias: list[dict], mm_por_pixel: float | None) -> list[dict]:
    """Copia das instancias com a escala do Radix (so series 2D)."""
    saida = []
    for inst in instancias:
        modalidade = str(((inst.get(TAG_MODALIDADE) or {}).get("Value") or [""])[0]).upper()
        if modalidade in MODALIDADES_VOLUME:
            saida.append(inst)
            continue
        nova = {k: v for k, v in inst.items() if k not in TAGS_ESCALA}
        if mm_por_pixel:
            nova["00280030"] = {"vr": "DS", "Value": [mm_por_pixel, mm_por_pixel]}
            nova["00280A02"] = {"vr": "CS", "Value": ["FIDUCIAL"]}  # calibrada por referencia conhecida
        saida.append(nova)
    return saida


@router.get("/dicomweb-metadados/{estudo}/{serie}", include_in_schema=False)
def metadados_da_serie(
    request: Request,
    # um Path() para CADA parametro: o mesmo objeto nos dois fazia o FastAPI
    # entregar o estudo no lugar da serie (pego pelo teste)
    estudo: str = Path(..., min_length=3, max_length=64, pattern=r"^[0-9.]+$"),
    serie: str = Path(..., min_length=3, max_length=64, pattern=r"^[0-9.]+$"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    from app.modules.visualizador_router import _perfil, _uids_permitidos

    caminho = f"/dicom-web/studies/{estudo}/series/{serie}/metadata"
    if not decidir(_perfil(usuario), "GET", classificar_pedido(caminho), lambda uids: _uids_permitidos(db, usuario, uids)):
        raise HTTPException(status_code=403, detail="Sem permissão para esta imagem.")
    calibrada = db.query(CalibracaoSerie.mm_por_pixel).filter(CalibracaoSerie.serie_uid == serie).first()
    db.close()  # BUG-15: nao segura a conexao do banco durante o pedido ao Orthanc
    # o Orthanc monta os enderecos das respostas com o Host: o mesmo que o navegador usou
    cabecalhos = {"Accept": "application/dicom+json"}
    if request.headers.get("host"):
        cabecalhos["Host"] = request.headers["host"]
    r = orthanc_client._client.get(f"{settings.ORTHANC_URL}{caminho}", headers=cabecalhos, timeout=60.0)
    if r.status_code == 404:
        raise HTTPException(status_code=404, detail="Série não encontrada.")
    r.raise_for_status()
    instancias = ajustar_escala_2d(r.json(), float(calibrada[0]) if calibrada else None)
    return Response(content=json.dumps(instancias, separators=(",", ":")), media_type="application/dicom+json",
                    headers={"Content-Disposition": disposicao_de_arquivo("radix-imago-metadados.json")})
