"""
LIBERAR IMAGEM NO MODO "SO ANONIMIZACAO + REGIAO" (pedido do Luciano,
15/12/2026).

Objetivo: imagens que chegam dos computadores radiograficos sao anonimizadas
sozinhas e aguardam na fila para receber SO a curadoria de anonimizacao +
metadados (modo 'metadados'), ficando entao acessiveis ao estudante na busca
por tipo/regiao/dente - sem precisar da curadoria completa (achados,
qualidade, descricao).

Regra dos campos minimos POR MODO (common._campos_minimos_faltando):
- os dois modos: anonimizacao validada (conferida pelo curador) + tipo de
  radiografia + localizacao (dente OU regiao anatomica);
- modo 'metadados': exige tambem IDADE (faixa etaria) e GENERO - e NAO exige
  achado, qualidade nem descricao;
- modo 'completa': exige achado + qualidade + descricao (como sempre) e NAO
  exige idade/genero.

Dados inventados.
"""

from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, completar_ficha, obter_token


def _aprovar(client, token, curation_id):
    return client.post(
        f"/curation/{curation_id}/approve",
        headers=cabecalho_auth(token),
        json={"anonimizacao_validada": True, "observacoes": "conferido na suite"},
    )


def _ficha_metadados(db, ficha, *, dentes=None, regioes=None, idade=True, genero=True):
    """Deixa a ficha no modo metadados com os campos pedidos (sem achado,
    qualidade nem descricao)."""
    ficha.modo_curadoria = "metadados"
    if dentes is not None:
        ficha.dentes = dentes
    if regioes is not None:
        ficha.regioes_imagem = regioes
    ficha.idade_min = 20 if idade else None
    ficha.idade_max = 40 if idade else None
    ficha.genero = "feminino" if genero else None
    db.commit()
    return ficha


def test_metadados_aprova_com_tipo_dente_idade_genero(client, criar_usuario, criar_ficha, db):
    """Caminho feliz: periapical no modo metadados com dente + idade + genero
    (sem achado/qualidade/descricao) e liberada."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _ficha_metadados(db, ficha, dentes=[36])

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == StatusCuradoria.APROVADA.value
    db.refresh(ficha)
    assert ficha.modo_curadoria == "metadados"  # continua marcada como metadados


def test_metadados_nao_exige_achado_qualidade_descricao(client, criar_usuario, criar_ficha, db):
    """No modo metadados, faltar achado/qualidade/descricao NAO impede liberar."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _ficha_metadados(db, ficha, dentes=[11])
    # garante que nao ha achado/qualidade/descricao
    ficha.alteracoes_observadas = None
    ficha.achado_principal = None
    ficha.qualidade_tecnica = None
    ficha.descricao_didatica = None
    db.commit()

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 200, r.text


def test_metadados_bloqueia_sem_idade(client, criar_usuario, criar_ficha, db):
    """No modo metadados a idade (faixa etaria) e obrigatoria."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _ficha_metadados(db, ficha, dentes=[36], idade=False)

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 422, r.text
    assert "faixa etária" in r.json()["detail"]


def test_metadados_bloqueia_sem_genero(client, criar_usuario, criar_ficha, db):
    """No modo metadados o genero e obrigatorio."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _ficha_metadados(db, ficha, dentes=[36], genero=False)

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 422, r.text
    assert "gênero" in r.json()["detail"]


def test_metadados_oclusal_aprova_com_arcada_superior(client, criar_usuario, criar_ficha, db):
    """Oclusal no modo metadados: basta a arcada (regiao maxila = superior),
    sem precisar marcar dentes um a um."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="oclusal")
    _ficha_metadados(db, ficha, dentes=None, regioes=["maxila"])
    ficha.dentes = None
    db.commit()

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 200, r.text


def test_metadados_bloqueia_sem_localizacao(client, criar_usuario, criar_ficha, db):
    """Mesmo no modo metadados, falta de dente E de regiao bloqueia."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _ficha_metadados(db, ficha, dentes=None, regioes=None)
    ficha.dentes = None
    ficha.regioes_imagem = None
    db.commit()

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 422, r.text
    assert "dente ou região anatômica" in r.json()["detail"]


def test_completa_nao_exige_idade_nem_genero(client, criar_usuario, criar_ficha, db):
    """Modo completa (padrao) NAO passa a exigir idade/genero: a regra nova e
    so do caminho metadados."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    completar_ficha(db, ficha)  # dente + achado + qualidade + descricao; sem idade/genero

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 200, r.text
    db.refresh(ficha)
    assert ficha.modo_curadoria == "completa"


def test_completa_ainda_exige_descricao(client, criar_usuario, criar_ficha, db):
    """Modo completa continua exigindo a descricao didatica (regra inalterada)."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    completar_ficha(db, ficha)
    ficha.descricao_didatica = None  # tira a descricao
    db.commit()

    r = _aprovar(client, token, ficha.id)
    assert r.status_code == 422, r.text
    assert "descrição didática" in r.json()["detail"]
