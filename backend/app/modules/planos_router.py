"""
Rotas de planos de assinatura (20/12/2026, Fluxo de Acesso v6, Secao 3.1).

Por enquanto so informacao para a tela de assinatura (precos, cota do Free e o
plano do proprio usuario). A cobranca de verdade (criar preference, webhook)
entra no PR 2, com as credenciais do Mercado Pago.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.instituicoes import Instituicao
from app.modules.users import User

router = APIRouter(prefix="/planos", tags=["Planos"])


def _eh_membro_parceira(db: Session, usuario: User) -> bool:
    """True se o usuário está vinculado (users.instituicao_id) a uma instituição
    marcada como PARCEIRA — tem direito ao preço de parceira no Workstation.
    (21/12/2026; reconhecimento por domínio de e-mail virá com o sistema
    institucional de domínios.)"""
    iid = getattr(usuario, "instituicao_id", None)
    if not iid:
        return False
    inst = db.get(Instituicao, iid)
    return bool(inst and inst.parceira)


@router.get("/info")
def info_planos(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Dados para a tela de assinatura. Exige login (qualquer perfil).
    Os precos sao apenas para exibicao; a cobranca sera pelo Mercado Pago."""
    sou_parceiro = _eh_membro_parceira(db, usuario)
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
            # 21/12/2026: este usuário é membro de instituição parceira?
            "sou_parceiro": sou_parceiro,
            # preço que ELE pagaria (parceira = metade)
            "meu_preco": (
                settings.PLANO_PRECO_WORKSTATION_PARCEIRA if sou_parceiro
                else settings.PLANO_PRECO_WORKSTATION_MENSAL
            ),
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
