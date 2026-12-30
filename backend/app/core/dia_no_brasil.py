"""
O DIA DE HOJE, NO BRASIL (RDX-090, 30/12/2026).

O relogio do servidor esta em UTC: das 21h a meia-noite de Brasilia, a "data de hoje" dele ja e a de
amanha. Usar aqui para datas que a pessoa le ou que ficam na imagem. Para instantes (prazo,
auditoria, criado_em), continuar com datetime.now(timezone.utc).
"""

from datetime import datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _fuso() -> tzinfo:
    try:
        return ZoneInfo("America/Sao_Paulo")
    except ZoneInfoNotFoundError:  # computador sem a lista de fusos: vale o de hoje, sem horario de verao
        return timezone(timedelta(hours=-3))


FUSO = _fuso()


def agora_no_brasil() -> datetime:
    return datetime.now(FUSO)
