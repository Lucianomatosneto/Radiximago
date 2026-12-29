"""RDX-238 (29/12/2026): bibliotecas com aviso de seguranca publicado e ainda sem versao corrigida.

Pillow 13.0.0, CVE-2026-137940: uma divisao no ImageMath derruba o programa com uma imagem montada para isso. O Radix
nao usa o ImageMath, e estes testes garantem que continue assim. Saiu versao corrigida: atualizar o requirements.txt e
apagar a linha daqui e a de auditoria/config/excecoes_seguranca.json (que vence em 21/01/2027).
"""

import ast
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
PROIBIDOS = {"ImageMath": "Pillow, CVE-2026-137940", "_imagingmath": "Pillow, CVE-2026-137940"}


def usos(codigo: str) -> list[str]:
    """Os nomes proibidos que este codigo importa ou usa. Comentario e texto solto nao contam."""
    achados = set()
    for no in ast.walk(ast.parse(codigo)):
        if isinstance(no, (ast.Import, ast.ImportFrom)):
            nomes = [parte for a in no.names for parte in a.name.split(".")] + (getattr(no, "module", None) or "").split(".")
        elif isinstance(no, ast.Attribute):
            nomes = [no.attr]
        elif isinstance(no, ast.Constant) and isinstance(no.value, str) and no.value.count(" ") == 0:
            nomes = no.value.split(".")  # importlib.import_module("PIL.ImageMath")
        else:
            continue
        achados.update(n for n in nomes if n in PROIBIDOS)
    return sorted(achados)


def test_o_codigo_que_vai_ao_ar_nao_usa_o_que_tem_aviso_sem_correcao():
    servidor = RAIZ / "backend"  # a imagem do servidor leva a pasta toda; os testes nao rodam nela
    arquivos = [a for a in servidor.rglob("*.py") if not {"tests", ".venv", "venv"} & set(a.relative_to(servidor).parts)]
    arquivos += (RAIZ / "whisper").glob("*.py")
    assert len(arquivos) > 50, f"So {len(arquivos)} arquivos em {RAIZ}: o teste precisa do repositorio inteiro"
    # utf-8-sig: ha arquivo com a marca invisivel do Windows no comeco
    achados = {str(a.relative_to(RAIZ)): u for a in arquivos if (u := usos(a.read_text(encoding="utf-8-sig")))}
    assert not achados, f"Uso de funcao com falha de seguranca conhecida: {achados}. Motivo: {PROIBIDOS}"


@pytest.mark.parametrize("codigo", [
    "from PIL import ImageMath",
    "import PIL.ImageMath",
    "from PIL.ImageMath import lambda_eval",
    "import PIL\nPIL.ImageMath.lambda_eval(f)",
    "import importlib\nimportlib.import_module('PIL.ImageMath')",
])
def test_reconhece_cada_jeito_de_usar(codigo):
    assert usos(codigo) == ["ImageMath"]


def test_comentario_e_outros_modulos_nao_contam():
    assert usos("# ImageMath tem uma falha\n'''nao usar ImageMath aqui'''\nfrom PIL import Image, ImageChops") == []
