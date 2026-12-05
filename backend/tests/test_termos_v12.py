"""
Termos de Uso e Politica de Privacidade v1.2 (17/11/2026) - GRUPOS.

Os grupos ampliados (entrada consentida, modo aula e comentarios particulares)
passaram a tratar dados novos: de quais grupos a pessoa participa, convites e
pedidos, e comentarios. Por isso os textos mudam e todos aceitam de novo.
Confere (04/12/2026: a versao em vigor passou a 1.3 - test_termos_v13.py;
aqui ficam so os textos dos grupos, que continuam valendo):
- os Termos, a Politica e os anexos dos perfis explicam os grupos: entrada so
  com acordo das duas partes, quem ve o que, comentarios particulares, a ficha
  oficial que nao muda e por quanto tempo os dados ficam.
"""

from app.modules import termos_uso


def test_textos_explicam_os_grupos(client):
    d = client.get("/termos").json()
    termos, privacidade, perfis = d["termos_uso"], d["privacidade"], d["perfis"]
    assert f"**Versão {termos_uso.TERMOS_VERSAO}**" in termos and f"**Versão {termos_uso.TERMOS_VERSAO}**" in privacidade

    # Termos: entrada com acordo das duas partes, comentarios particulares, ficha oficial intacta
    assert "aceita um convite" in termos and "autoriza o seu pedido" in termos
    assert "comentários em imagens de grupo" in termos.lower()
    assert "não alteram a ficha oficial" in termos
    assert "nome de grupo, mensagem ou comentário" in termos

    # Politica: dado tratado, quem ve e por quanto tempo
    assert "Participação em grupos" in privacidade
    assert "participantes não veem uns aos outros" in privacidade
    assert "só o nome do grupo e quem o criou" in privacidade
    assert "vencem em 30 dias" in privacidade
    assert "Comentários em imagens de grupo" in privacidade

    # Anexos dos perfis
    assert "pedir para entrar" in perfis["estudante"]
    for perfil in ("professor", "pesquisador", "curador"):
        assert "modo aula" in perfis[perfil].lower(), perfil
        assert "ninguém entra sem concordar" in perfis[perfil], perfil
