"""
ESTACAO DE TRABALHO DA TOMOGRAFIA (30/11/2026, etapa 1a) - guardas de seguranca
conferidas no codigo das telas (frontend/next.config.mjs e lib/estacao).

- as imagens da Estacao passam SEMPRE pela portaria das imagens
  (radix-orthanc-cors: login + permissao do estudo), nunca direto no Orthanc;
- a CSP so ganhou 'wasm-unsafe-eval' (compilar WebAssembly); 'unsafe-eval'
  (eval de texto) continua so em desenvolvimento;
- o motor fica com a reducao do volume (lossy downsampling) desligada.
"""

import re
from pathlib import Path

import pytest

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"

pytestmark = pytest.mark.skipif(not FRONTEND.is_dir(), reason="pasta frontend indisponivel neste ambiente")


def _config() -> str:
    return (FRONTEND / "next.config.mjs").read_text(encoding="utf-8")


def test_repasse_dicomweb_so_pela_portaria():
    config = _config()
    bloco = config.split("async rewrites()", 1)[1].split("async redirects()", 1)[0]
    assert "source: '/dicom-web/:caminho*'" in bloco
    # padrao: a portaria (nginx com auth_request), nunca o Orthanc (porta 8042)
    assert "'http://radix-orthanc-cors'" in bloco
    assert "radix-orthanc:" not in bloco and "8042" not in bloco
    # so o caminho do DICOMweb e repassado (nada de curinga para o servidor inteiro)
    assert len(re.findall(r"source:", bloco)) == 1


def test_csp_wasm_sem_eval_em_producao():
    config = _config()
    linha = next(l for l in config.splitlines() if "script-src" in l and "`" in l)
    assert "'wasm-unsafe-eval'" in linha
    # 'unsafe-eval' so entra quando DESENVOLVIMENTO
    assert "${DESENVOLVIMENTO ? \" 'unsafe-eval'\" : ''}" in linha


def test_motor_sem_reducao_do_volume():
    motor = (FRONTEND / "src/lib/estacao/motor.ts").read_text(encoding="utf-8")
    assert "lossyDownsampling: { final: false, interactive: false, interleavedLoading: false }" in motor
    assert "preferSizeOverAccuracy: false" in motor


def test_dados_pedem_imagens_na_propria_origem_com_cookie():
    dados = (FRONTEND / "src/lib/estacao/dados.ts").read_text(encoding="utf-8")
    assert "export const RAIZ_DICOMWEB = '/dicom-web'" in dados
    assert "credentials: 'include'" in dados
    # portaria recusou = mensagem de "sem permissao" (nao some em silencio)
    assert "r.status === 401 || r.status === 403" in dados


def test_pagina_valida_uids_do_endereco():
    pagina = (FRONTEND / "src/app/estacao/page.tsx").read_text(encoding="utf-8")
    assert pagina.count("/^[0-9.]{1,64}$/") == 2
    assert "useVerificarSessao" in pagina
