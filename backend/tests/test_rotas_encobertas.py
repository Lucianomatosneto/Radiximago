"""
Uma rota de endereco fixo registrada depois de uma com {id} nunca e alcancada: em 30/12/2026
"/curation/triagem" passou a responder 422, porque um import mudou a ordem das rotas (RDX-261).
"""

from app.main import app
from tests.test_estudante_403_em_rotas_restritas import _todas_as_rotas


def _encobre(antes: str, depois: str) -> bool:
    a, d = antes.strip("/").split("/"), depois.strip("/").split("/")
    return len(a) == len(d) and antes != depois and all(x == y or x.startswith("{") for x, y in zip(a, d))


def test_nenhuma_rota_fica_escondida_atras_de_outra():
    rotas = _todas_as_rotas(app.routes)
    assert len(rotas) > 100
    encobertas = [
        f"{sorted(d.methods & a.methods)} {d.path} atras de {a.path}"
        for n, d in enumerate(rotas)
        for a in rotas[:n]
        if a.methods & d.methods and _encobre(a.path, d.path)
    ]
    assert encobertas == []
