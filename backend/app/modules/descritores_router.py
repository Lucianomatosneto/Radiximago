"""
Rotas da ficha de cada achado (ver descritores_achados.py).

- GET /descritores/ficha?texto=Cárie em dentina  -> ficha aprovada (ou 404)
- GET /descritores/imagem/{codigo}               -> imagem ilustrativa (ou 404)

Qualquer usuario logado le (material didatico, sem dado de paciente).
"""

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import FileResponse

from app.modules.auth import obter_usuario_atual
from app.modules.descritores_achados import caminho_imagem, codigo_do_texto, ficha_do_achado
from app.modules.users import User

router = APIRouter(prefix="/descritores", tags=["Ficha dos achados"])

SEM_FICHA = "Ainda não há ficha aprovada para este achado."


@router.get("/ficha")
def ficha(
    texto: str = Query(min_length=1, max_length=150),
    usuario: User = Depends(obter_usuario_atual),  # noqa: ARG001 - so exige login
):
    codigo = codigo_do_texto(texto)
    resultado = ficha_do_achado(codigo) if codigo else None
    if resultado is None:
        raise HTTPException(status_code=404, detail=SEM_FICHA)
    return resultado


@router.get("/imagem/{codigo}")
def imagem(
    codigo: str = Path(min_length=1, max_length=60),  # ASVS 1.3.3: todo texto recebido tem tamanho maximo
    usuario: User = Depends(obter_usuario_atual),  # noqa: ARG001
):
    caminho = caminho_imagem(codigo)
    if caminho is None:
        raise HTTPException(status_code=404, detail="Imagem ainda não disponível para este achado.")
    return FileResponse(caminho, headers={"Cache-Control": "private, max-age=3600"})
