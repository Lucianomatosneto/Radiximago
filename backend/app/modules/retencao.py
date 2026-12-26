"""
Prazos de guarda aplicados automaticamente (OWASP ASVS 14.2.4 -
docs/DADOS_E_PRIVACIDADE.md, secao 2).

Uma vez por dia, enquanto o servidor estiver ligado:
- registros de auditoria com mais de AUDITORIA_RETENCAO_ANOS sao apagados.
  O banco so permite apagar registros acima desse prazo (gatilho
  radix_auditoria_protegida, migracao a4c8e2f6b1d9) - os dois valores
  precisam ser iguais (conferido em tests/test_registros_seguranca.py);
- sessoes encerradas ha mais de 30 dias sao apagadas;
- janelas de envio de foto (app/modules/janela_foto.py) com mais de 30
  dias sao apagadas;
- dados do paciente do envio do estudante (app/modules/dados_paciente.py)
  sem movimento ha mais de 30 dias sao anonimizados (29/11/2026);
- itens da pasta pessoal da Estacao (app/modules/pasta.py) com mais de
  DIAS_GUARDAR_PASTA (1 ano) sao apagados: imagens no Orthanc e registro
  (04/12/2026); cada limpeza com itens apagados vai para a auditoria.
- cortes de estruturas pintadas que a pessoa apagou (segmentacoes_apagadas)
  ha mais de 30 dias saem de vez (25/12/2026).
Referencia do prazo: 5 anos, o mesmo exigido para a guarda de dados de
pesquisa (Resolucao CNS 466/2012, item XI.2.f).
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from app.core.database import SessionLocal

logger = logging.getLogger(__name__)

AUDITORIA_RETENCAO_ANOS = 5
INTERVALO_LIMPEZA_SEGUNDOS = 24 * 3600


def limpar_registros_vencidos() -> dict:
    from app.modules.audit_logs import AuditLog
    from app.modules.janela_foto import DIAS_GUARDAR_JANELAS, JanelaEnvioFoto
    from app.modules.sessoes import DIAS_GUARDAR_SESSOES, SessaoUsuario

    agora = datetime.now(timezone.utc)
    db = SessionLocal()
    try:
        auditoria = (
            db.query(AuditLog)
            .filter(AuditLog.criado_em < agora - timedelta(days=365 * AUDITORIA_RETENCAO_ANOS + 2))
            .delete(synchronize_session=False)
        )
        sessoes = (
            db.query(SessaoUsuario)
            .filter(SessaoUsuario.encerrada_em.isnot(None),
                    SessaoUsuario.encerrada_em < agora - timedelta(days=DIAS_GUARDAR_SESSOES))
            .delete(synchronize_session=False)
        )
        janelas = (
            db.query(JanelaEnvioFoto)
            .filter(JanelaEnvioFoto.expira_em < agora - timedelta(days=DIAS_GUARDAR_JANELAS))
            .delete(synchronize_session=False)
        )
        from app.modules.dados_paciente import anonimizar_vencidos
        pacientes = anonimizar_vencidos(db)
        from app.modules.pasta import DIAS_GUARDAR_PASTA, apagar_pasta_vencida
        pasta = apagar_pasta_vencida(db, agora)
        if pasta:
            db.add(AuditLog(usuario_id=None, acao="pasta_itens_vencidos", entidade="pasta_item", entidade_id=None,
                            resultado="sucesso",
                            detalhes=f"{pasta} itens da pasta pessoal apagados pelo prazo de guarda ({DIAS_GUARDAR_PASTA} dias)."))
        from app.modules.convites import apagar_convites_encerrados
        convites = apagar_convites_encerrados(db, agora)
        from app.modules.momentos import apagar_momentos_vencidos
        momentos = apagar_momentos_vencidos(db, agora)
        from app.modules.segmentacoes_apagadas import limpar_vencidas
        estruturas = limpar_vencidas(db, agora)
        db.commit()
        return {"auditoria": auditoria, "sessoes": sessoes, "janelas_foto": janelas, "dados_paciente": pacientes,
                "pasta_pessoal": pasta, "convites": convites, "melhores_momentos": momentos,
                "estruturas_apagadas": estruturas}
    finally:
        db.close()


async def limpeza_diaria() -> None:
    while True:
        try:
            resultado = await asyncio.to_thread(limpar_registros_vencidos)
            if any(resultado.values()):
                logger.info("Limpeza por prazo de guarda: %s", resultado)
        except Exception:
            logger.exception("Limpeza por prazo de guarda falhou; nova tentativa amanha.")
        await asyncio.sleep(INTERVALO_LIMPEZA_SEGUNDOS)
