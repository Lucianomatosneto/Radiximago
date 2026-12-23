"""
QUAL RECONSTRUCAO ABRE PRIMEIRO (N2-13 / RDX-033, 23/12/2026).

Antes abria sempre a mais recente, mesmo com a curva da arcada tracada errada.
Agora vale a escolha do curador. Sem escolha, nesta ordem:
  1. a que tem o canal mandibular marcado (o curador trabalhou nela);
  2. a que tem a curva em formato de arcada (conta geometrica, abaixo);
  3. a mais recente.
E so a ordem de abrir: nada aqui diz qual imagem e melhor clinicamente.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.modules.reconstrucao.modelo import ReconstrucaoTomografia

# altura do arco dividida pela distancia entre as pontas
ALTURA_MIN, ALTURA_MAX = 0.2, 2.0
FOLGA = 0.05  # quanto a curva pode passar para o outro lado, ou voltar, na mesma medida


def parece_arcada(pontos: Sequence[Sequence[float]]) -> bool:
    """A curva e um arco so: abre para um lado, sem ondular nem voltar atras."""
    if len(pontos) < 3:
        return False
    (x0, y0), (x1, y1) = pontos[0], pontos[-1]
    corda = math.hypot(x1 - x0, y1 - y0)
    if corda <= 0:
        return False
    ux, uy = (x1 - x0) / corda, (y1 - y0) / corda
    ao_longo = [((x - x0) * ux + (y - y0) * uy) / corda for x, y in pontos]
    alturas = [((y - y0) * ux - (x - x0) * uy) / corda for x, y in pontos]
    if max(alturas) < -min(alturas):
        alturas = [-a for a in alturas]
    topo = alturas.index(max(alturas))
    sobe = all(b >= a - FOLGA for a, b in zip(alturas[:topo], alturas[1:topo + 1]))
    desce = all(b <= a + FOLGA for a, b in zip(alturas[topo:], alturas[topo + 1:]))
    avanca = all(b >= a - FOLGA for a, b in zip(ao_longo, ao_longo[1:]))
    return avanca and sobe and desce and min(alturas) >= -FOLGA and ALTURA_MIN <= alturas[topo] <= ALTURA_MAX


def _curva_certa(r: ReconstrucaoTomografia) -> bool:
    try:
        return parece_arcada([(float(x), float(y)) for x, y in (r.parametros or {}).get("pontos_px") or []])
    except (TypeError, ValueError):
        return False


def primeira_a_abrir(linhas: Sequence[ReconstrucaoTomografia]) -> int | None:
    """O id da reconstrucao que a tela abre."""
    if not linhas:
        return None
    return max(linhas, key=lambda r: (r.padrao, bool(r.canal), _curva_certa(r), r.id)).id


def definir_padrao(db: Session, ref_id: int, rec_id: int, padrao: bool) -> bool:
    """Uma so por exame. Devolve se mudou (quem chama confirma no banco).
    Desfazer so vale para a que e a padrao: nao mexe na escolha de outra."""
    linhas = (
        db.query(ReconstrucaoTomografia)
        .filter(ReconstrucaoTomografia.orthanc_reference_id == ref_id)
        .order_by(ReconstrucaoTomografia.id)
        .populate_existing()
        .with_for_update()  # duas escolhas ao mesmo tempo: uma espera a outra
        .all()
    )
    escolhida = next((r for r in linhas if r.id == rec_id), None)
    if escolhida is None or escolhida.padrao == padrao:
        return False
    for r in linhas:
        r.padrao = False
    db.flush()  # solta a anterior antes: o banco so aceita uma por exame
    escolhida.padrao = padrao
    db.flush()
    return True
