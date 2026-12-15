"""
Termos de Uso e Politica de Privacidade v1.4 (13/12/2026) - CLOUDFLARE E
AVISO DE CONTEUDO INDEVIDO.

Achados da conferencia com os "checklists do Instagram" (13/12/2026):
- o Radix esta no ar pelo tunel da Cloudflare, que trata o endereco de rede
  de todo visitante, mas a Politica nao a citava entre os fornecedores
  (LGPD, art. 9, transparencia; art. 33, transferencia internacional);
- nao havia um canal escrito para avisar sobre conteudo que viole direito
  autoral, possa identificar um paciente ou seja improprio (o acervo de
  teste tem imagens obtidas na internet).
Como os textos mudam, todos aceitam de novo no proximo acesso.
"""

from datetime import datetime, timezone

from app.modules import termos_uso
from app.modules.termos_uso import CODIGO_PENDENTE, AceiteTermosUso
from app.modules.users import UserRole
from tests.test_termos_uso import _aceitar, _login


def test_versao_em_vigor_e_a_1_4():
    assert termos_uso.TERMOS_VERSAO == "1.4"
    assert termos_uso.TERMOS_VIGENCIA == "13/12/2026"
    mudancas = termos_uso.TERMOS_MUDANCAS
    assert "Cloudflare" in mudancas and "direito autoral" in mudancas


def test_quem_aceitou_a_1_3_precisa_aceitar_a_1_4(criar_usuario, db):
    u = criar_usuario(perfil=UserRole.estudante)
    db.add(AceiteTermosUso(usuario_id=u.id, versao="1.3", perfil="estudante", resumo_textos="0" * 64,
                           aceito_em=datetime.now(timezone.utc)))
    db.commit()
    nav = _login(u.email)
    meus = nav.get("/termos/meus").json()
    assert meus["pendente"] is True and meus["versao"] == "1.4" and "Cloudflare" in meus["mudancas"]
    assert nav.get("/pasta?estudo=1.2.3").json()["detail"] == CODIGO_PENDENTE
    assert _aceitar(nav, "estudante", versao="1.3").status_code == 409
    assert _aceitar(nav, "estudante", versao="1.4").status_code == 200


def test_politica_cita_a_cloudflare_e_o_pais(client):
    privacidade = client.get("/termos").json()["privacidade"]
    assert "**Versão 1.4** · vigente desde 13/12/2026" in privacidade
    # com quem compartilhamos (clausula 5): quem, para que e quais dados
    assert "Cloudflare, empresa com sede nos Estados Unidos" in privacidade
    assert "**endereço de rede**" in privacidade
    assert "não guarda o acervo nem o banco de dados" in privacidade
    # transferencia internacional (clausula 6)
    assert "inclusive nos **Estados Unidos**" in privacidade


def test_termos_tem_canal_para_conteudo_indevido(client):
    termos = client.get("/termos").json()["termos_uso"]
    assert "9.4. **Aviso de conteúdo indevido.**" in termos
    assert "viola direito autoral" in termos and "pode identificar um paciente" in termos
    assert "**retirado de circulação**" in termos
