"""
Termos de Uso e Politica de Privacidade v1.3 (04/12/2026) - PASTA PESSOAL.

A pasta pessoal da Estacao de trabalho (reformatacoes, fotos do 3D em rotacao,
panoramicas) passou a tratar um dado novo: o vinculo "quem gerou o que", com
prazo de guarda de 1 ano e exclusao junto com a conta. Por isso a Politica
mudou e todos aceitaram de novo (decisao do Luciano, controlador, 04/12/2026).
Confere (13/12/2026: a versao em vigor passou a 1.4 - test_termos_v14.py;
aqui fica so o texto da pasta, que continua valendo):
- a Politica explica a pasta: o que guarda, para que, quem ve, base legal e prazo.
"""


def test_politica_explica_a_pasta_pessoal(client):
    privacidade = client.get("/termos").json()["privacidade"]
    # o que guarda, para que, quem ve e a base legal (clausula 3)
    assert "Pasta pessoal da Estação de trabalho: imagens que **você** gera" in privacidade
    assert "**só você vê** a sua pasta" in privacidade
    # por quanto tempo (clausula 7)
    assert "**1 ano** a partir de quando cada imagem foi gerada" in privacidade
    assert "Se a conta for excluída, a pasta é apagada junto" in privacidade
