"""
Rotas de planos de assinatura (20/12/2026, Fluxo de Acesso v6, Secao 3.1).

Por enquanto so informacao para a tela de assinatura (precos, cota do Free e o
plano do proprio usuario). A cobranca de verdade (criar preference, webhook)
entra no PR 2, com as credenciais do Mercado Pago.
"""
from fastapi import APIRouter, Depends

from app.core.config import settings
from app.modules.auth import obter_usuario_atual
from app.modules.users import User

router = APIRouter(prefix="/planos", tags=["Planos"])


@router.get("/info")
def info_planos(usuario: User = Depends(obter_usuario_atual)):
    """Dados para a tela de assinatura. Exige login (qualquer perfil).
    Os precos sao apenas para exibicao; a cobranca sera pelo Mercado Pago."""
    return {
        "promocional": settings.PLANO_PRECO_PROMOCIONAL,
        "moeda": "BRL",
        "meu_plano": getattr(usuario, "plano", "pago"),
        "individual": {
            "preco_mensal": settings.PLANO_PRECO_INDIVIDUAL_MENSAL,
        },
        "workstation": {
            "preco_mensal": settings.PLANO_PRECO_WORKSTATION_MENSAL,
            "preco_parceira": settings.PLANO_PRECO_WORKSTATION_PARCEIRA,
        },
        "estudante_institucional": {
            "preco_mensal": settings.PLANO_PRECO_ESTUDANTE_MENSAL_NO_ANUAL,
            "preco_anual": settings.PLANO_PRECO_ESTUDANTE_ANUAL,
            "ciclo": "anual",
        },
        "institucional": {
            "contato": settings.PLANO_CONTATO_INSTITUCIONAL,
        },
        "cota_free": {
            "img_2d_mes": settings.COTA_FREE_2D_MES,
            "tcrm_mes1": settings.COTA_FREE_TCRM_MES1,
            "tcrm_demais": settings.COTA_FREE_TCRM_DEMAIS,
        },
    }
