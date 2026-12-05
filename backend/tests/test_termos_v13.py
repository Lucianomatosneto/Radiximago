"""
Termos de Uso e Politica de Privacidade v1.3 (04/12/2026) - PASTA PESSOAL.

A pasta pessoal da Estacao de trabalho (reformatacoes, fotos do 3D em rotacao,
panoramicas) passou a tratar um dado novo: o vinculo "quem gerou o que", com
prazo de guarda de 1 ano e exclusao junto com a conta. Por isso a Politica
muda e todos aceitam de novo (decisao do Luciano, controlador, 04/12/2026).
Confere:
- a versao em vigor e a 1.3, com o resumo do que mudou;
- quem aceitou a 1.2 precisa aceitar a 1.3 no proximo acesso;
- a Politica explica a pasta: o que guarda, para que, quem ve, base legal e prazo.
"""

from datetime import datetime, timezone

from app.modules import termos_uso
from app.modules.termos_uso import CODIGO_PENDENTE, AceiteTermosUso
from app.modules.users import UserRole
from tests.test_termos_uso import _aceitar, _login


def test_versao_em_vigor_e_a_1_3():
    assert termos_uso.TERMOS_VERSAO == "1.3"
    assert termos_uso.TERMOS_VIGENCIA == "04/12/2026"
    mudancas = termos_uso.TERMOS_MUDANCAS.lower()
    assert "pasta pessoal" in mudancas and "1 ano" in mudancas and "conta" in mudancas


def test_quem_aceitou_a_1_2_precisa_aceitar_a_1_3(criar_usuario, db):
    u = criar_usuario(perfil=UserRole.estudante)
    db.add(AceiteTermosUso(usuario_id=u.id, versao="1.2", perfil="estudante", resumo_textos="0" * 64,
                           aceito_em=datetime.now(timezone.utc)))
    db.commit()
    nav = _login(u.email)
    meus = nav.get("/termos/meus").json()
    assert meus["pendente"] is True and meus["versao"] == "1.3" and "pasta pessoal" in meus["mudancas"].lower()
    assert nav.get("/pasta?estudo=1.2.3").json()["detail"] == CODIGO_PENDENTE
    assert _aceitar(nav, "estudante", versao="1.2").status_code == 409
    assert _aceitar(nav, "estudante", versao="1.3").status_code == 200


def test_politica_explica_a_pasta_pessoal(client):
    privacidade = client.get("/termos").json()["privacidade"]
    assert "**Versão 1.3** · vigente desde 04/12/2026" in privacidade
    # o que guarda, para que, quem ve e a base legal (clausula 3)
    assert "Pasta pessoal da Estação de trabalho: imagens que **você** gera" in privacidade
    assert "**só você vê** a sua pasta" in privacidade
    # por quanto tempo (clausula 7)
    assert "**1 ano** a partir de quando cada imagem foi gerada" in privacidade
    assert "Se a conta for excluída, a pasta é apagada junto" in privacidade
