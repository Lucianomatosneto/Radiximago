"""29/11/2026: imagem-modelo do dente 16 (molar superior direito) enviada pelo
Luciano. Confere que o "?" acha a imagem sozinho pelo nome do arquivo e que
nenhum outro dente "pega emprestada" a imagem do 16."""
from app.modules.anatomia_dentaria import anatomia_do_dente, caminho_imagem


def test_dente_16_tem_imagem_pelo_nome_do_arquivo():
    caminho = caminho_imagem(16)
    assert caminho is not None and caminho.name == "16.png"
    assert anatomia_do_dente(16)["tem_imagem"] is True


def test_outros_dentes_nao_usam_a_imagem_do_16():
    for dente in (11, 17, 26, 36, 46, 55):
        assert caminho_imagem(dente) is None
        assert anatomia_do_dente(dente)["tem_imagem"] is False
