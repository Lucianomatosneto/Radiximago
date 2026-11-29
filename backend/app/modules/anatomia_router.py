"""
Rotas da anatomia por dente (ver anatomia_dentaria.py).

- GET /anatomia/dentes/{fdi}         -> texto anatomico do dente (ou "pendente")
- GET /anatomia/dentes/{fdi}/imagem  -> imagem anatomica do dente (404 se nao ha)

Qualquer usuario logado le (e conteudo didatico, sem dado de paciente).
Numero fora da numeracao FDI: 404 (OWASP ASVS 2.2.1 - lista fechada).
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app.modules.anatomia_dentaria import anatomia_do_dente, caminho_imagem, dente_valido
from app.modules.auth import obter_usuario_atual
from app.modules.users import User

router = APIRouter(prefix="/anatomia", tags=["Anatomia dentária"])

DENTE_INVALIDO = "Dente fora da numeração FDI."


@router.get("/dentes/{fdi}")
def anatomia(fdi: int, usuario: User = Depends(obter_usuario_atual)):  # noqa: ARG001 - so exige login
    if not dente_valido(fdi):
        raise HTTPException(status_code=404, detail=DENTE_INVALIDO)
    return anatomia_do_dente(fdi)


@router.get("/dentes/{fdi}/imagem")
def imagem_anatomia(fdi: int, usuario: User = Depends(obter_usuario_atual)):  # noqa: ARG001
    caminho = caminho_imagem(fdi) if dente_valido(fdi) else None
    if caminho is None:
        raise HTTPException(status_code=404, detail="Imagem anatômica ainda não disponível para este dente.")
    return FileResponse(caminho, headers={"Cache-Control": "private, max-age=3600"})
