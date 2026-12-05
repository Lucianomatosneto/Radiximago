"""No modo tunel, o OHIF precisa confiar nas telas em https://app.radiximago.com.br
(frame-ancestors e postMessage). Achado no 1o uso pela internet, 05/12/2026."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def test_tunel_define_origem_confiavel_do_ohif():
    texto = (RAIZ / "docker-compose.tunel.yml").read_text(encoding="utf-8")
    bloco = texto.split("\n  radix-ohif:\n", 1)
    assert len(bloco) == 2, "docker-compose.tunel.yml precisa configurar o radix-ohif"
    assert "RADIX_ORIGEM_CONFIAVEL=https://app.radiximago.com.br" in bloco[1].split("\n  radix-", 1)[0]
