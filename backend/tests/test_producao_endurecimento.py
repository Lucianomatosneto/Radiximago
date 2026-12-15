"""Endurecimento para a internet (02/11/2026): o que NAO pode ficar exposto em producao.

Leem os arquivos de implantacao (Caddyfile, docker-compose.prod.yml) e o codigo da
API. Se a pasta nao estiver montada no ambiente de teste, o teste e pulado.
"""

from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]


def _ler(caminho: str) -> str:
    arquivo = RAIZ / caminho
    if not arquivo.exists():
        pytest.skip(f"{caminho} nao esta montado neste ambiente de teste")
    return arquivo.read_text(encoding="utf-8")


def test_caddy_nao_publica_saude_detalhada_da_api():
    texto = _ler("caddy/Caddyfile")
    bloco = texto[texto.index("api.radiximago.com.br {"):]
    assert "/health/database" in bloco and "/health/orthanc" in bloco
    assert "respond @saude_interna 404" in bloco
    # o bloqueio vem ANTES de repassar para a API
    assert bloco.index("respond @saude_interna 404") < bloco.index("reverse_proxy radix-api:8000")
    # /health simples continua liberado (nao esta na lista bloqueada)
    assert "path /health/database /health/orthanc" in bloco


def test_producao_fecha_portas_do_orthanc_e_da_api():
    texto = _ler("docker-compose.prod.yml")
    for servico in ("radix-orthanc:", "radix-orthanc-cors:", "radix-ohif:", "radix-api:", "radix-frontend:"):
        i = texto.index(f"  {servico}")
        fim = texto.find("\n  radix-", i + 5)
        trecho = texto[i:fim if fim != -1 else len(texto)]
        assert "ports: !reset []" in trecho, f"{servico} deixa porta aberta em producao"


def test_documentacao_da_api_fica_desligada_em_producao():
    codigo = (RAIZ / "backend" / "app" / "main.py")
    texto = codigo.read_text(encoding="utf-8") if codigo.exists() else _ler("backend/app/main.py")
    assert '_DOCUMENTACAO_LIGADA = settings.ENVIRONMENT != "production"' in texto
    for rota in ("docs_url", "redoc_url", "openapi_url"):
        assert f'{rota}="/' in texto and "if _DOCUMENTACAO_LIGADA else None" in texto


def test_imagem_da_api_nao_leva_testes_nem_dados_de_usuarios():
    # ASVS 15.2.3 (13/12/2026): testes (com DICOM de teste), fotos de perfil e
    # anexos da curadoria (podem ter termos de pacientes) nunca entram na imagem
    ignorar = _ler("backend/.dockerignore").split()
    for item in ("tests/", "dicom_teste/", "uploads/", "anexos_curadoria/", "*.dcm", ".env"):
        assert item in ignorar, item


def test_tunel_roda_o_codigo_da_imagem_e_so_monta_pastas_de_dados():
    texto = _ler("docker-compose.tunel.yml")
    bloco = texto.split("  radix-api:", 1)[1].split("\n  radix-", 1)[0]
    assert "volumes: !override" in bloco
    assert "./backend:/app" not in bloco
    for pasta in ("./backend/uploads:/app/uploads", "./backend/anexos_curadoria:/app/anexos_curadoria", "./backups:/backups:ro"):
        assert pasta in bloco, pasta
