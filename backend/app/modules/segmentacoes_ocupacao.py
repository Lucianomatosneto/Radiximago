"""
ONDE A TINTA NOVA NAO PODE ENTRAR (RDX-366, 02/01/2027): a tinta das outras estruturas da mesma area de pintura e o que
fica fora da linha escudo ligada. Numa caixa de voxels da tomografia [z, y, x], e nao no exame inteiro, que nao caberia na
memoria a cada pedido. So leitura.
"""

from collections.abc import Iterable

import numpy as np

from app.modules.segmentacao3d import FatiaPintada, GradeVolume, fatia_no_grid, ler_mascara_png
from app.modules.segmentacoes_escudo import EscudoDaEstrutura, tubo_no_corte

Caixa = tuple[int, int, int, int, int, int]  # x0, y0, z0, e quantos em x, y, z


def ocupados_na_caixa(outras: Iterable, escudo: EscudoDaEstrutura | None, grade: GradeVolume, caixa: Caixa) -> np.ndarray:
    """`outras`: os cortes pintados das outras estruturas (plano, corte, mascara)."""
    x0, y0, z0, nx, ny, nz = caixa
    fx, fy, fz = slice(x0, x0 + nx), slice(y0, y0 + ny), slice(z0, z0 + nz)
    ocupado = np.zeros((nz, ny, nx), dtype=bool)
    do_plano = {"axial": (z0, nz), "sagital": (x0, nx), "coronal": (y0, ny)}
    for s in outras:
        comeca, quantos = do_plano[s.plano]
        if not 0 <= s.corte - comeca < quantos:
            continue  # nem abre a mascara
        plano, i, m = fatia_no_grid(FatiaPintada(plano=s.plano, corte=s.corte, mascara=ler_mascara_png(s.mascara)), grade)
        if plano == "axial":
            ocupado[i - z0] |= m[fy, fx]
        elif plano == "sagital":
            ocupado[:, :, i - x0] |= m[fz, fy]
        else:
            ocupado[:, i - y0, :] |= m[fz, fx]
    if escudo is not None and escudo.ligada:
        for k in range(nz):
            ocupado[k] |= ~tubo_no_corte(escudo, "axial", z0 + k, grade.colunas, grade.linhas)[fy, fx]
    return ocupado
