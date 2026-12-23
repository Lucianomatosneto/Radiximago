"""N2-13 / RDX-033: a reconstrucao escolhida pelo curador abre primeiro. Sem
escolha: canal marcado, depois curva em arco, depois a mais recente."""

import pytest
from sqlalchemy.exc import IntegrityError

from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.reconstrucao.modelo import ReconstrucaoTomografia
from app.modules.reconstrucao.padrao import definir_padrao, parece_arcada
from app.modules.users import UserRole
from tests.test_reconstrucao_api import _cab

ARCO = [[10, 45], [20, 28], [35, 20], [50, 28], [60, 45]]
ERRADA = [[10, 45], [20, 20], [35, 48], [50, 22], [60, 45]]  # ondula


@pytest.mark.parametrize("pontos, certa", [
    (ARCO, True),
    ([[x, 90 - y] for x, y in ARCO], True),  # aberta para o outro lado (mandibula ou imagem virada)
    ([[y, x] for x, y in ARCO], True),  # exame girado
    (list(reversed(ARCO)), True),  # tracada da direita para a esquerda
    ([[10, 45], [35, 5], [60, 20]], True),  # assimetrica
    (ERRADA, False),
    ([[10, 45], [30, 44], [60, 45]], False),  # quase reta
    ([[10, 45], [50, 20], [20, 22], [60, 45]], False),  # volta atras
    ([[10, 45], [25, 25], [40, 45], [55, 65], [70, 45]], False),  # em S
    ([[10, 10], [10, 10], [10, 10]], False),
    ([[10, 10], [20, 20]], False),
    ([], False),
])
def test_curva_em_formato_de_arcada(pontos, certa):
    assert parece_arcada(pontos) is certa


@pytest.fixture
def exame(client, criar_usuario, criar_ficha, db):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")

    def nova(pontos, canal=None):
        r = ReconstrucaoTomografia(
            orthanc_reference_id=ficha.orthanc_reference_id, parametros={"pontos_px": pontos}, serie_panoramica_uid="1.2", serie_cortes_uid="1.3",
            total_cortes=5, tamanho_pixel_mm=0.5, instancias_orthanc=[], canal=canal)
        db.add(r)
        db.commit()
        return r.id

    cab = _cab(client, criar_usuario, UserRole.curador)
    url = f"/search/{ficha.id}/tomografia/reconstrucoes"

    def abre(cabecalho=cab):
        lista = client.get(url, headers=cabecalho).json()
        assert [r["id"] for r in lista] == sorted((r["id"] for r in lista), reverse=True)  # a numeracao da tela nao muda
        [primeira] = [r["id"] for r in lista if r["abre_primeiro"]]
        return primeira

    return ficha, nova, abre, cab, url


def test_sem_escolha_nao_abre_a_de_curva_errada(exame):
    _, nova, abre, _, _ = exame
    certa = nova(ARCO)
    nova(ERRADA)
    assert abre() == certa
    mais_nova = nova(ARCO)
    assert abre() == mais_nova
    com_canal = nova(ERRADA, canal={"tracados": []})
    nova(ARCO)
    assert abre() == com_canal


def test_parametros_antigos_ou_estranhos_nao_derrubam_a_lista(exame):
    _, nova, abre, _, _ = exame
    nova(None)
    ultima = nova([["a", None], 3])
    assert abre() == ultima


def test_curador_escolhe_troca_e_desfaz(client, criar_usuario, db, exame):
    ficha, nova, abre, cab, url = exame
    um, dois = nova(ARCO), nova(ERRADA)
    assert client.put(f"{url}/{dois}/padrao", headers=cab).json() == {"id": dois, "padrao": True}
    assert abre() == dois
    assert client.put(f"{url}/{um}/padrao", headers=cab).status_code == 200
    lista = client.get(url, headers=cab).json()
    assert [(r["id"], r["padrao"], r["pode_escolher"]) for r in lista] == [(dois, False, True), (um, True, True)]
    # desfazer a que nao e a padrao nao mexe na escolha
    assert client.put(f"{url}/{dois}/padrao?padrao=false", headers=cab).status_code == 200
    assert abre() == um and db.query(ReconstrucaoTomografia).filter_by(padrao=True).count() == 1
    assert client.put(f"{url}/{um}/padrao?padrao=false", headers=cab).status_code == 200
    assert db.query(ReconstrucaoTomografia).filter_by(padrao=True).count() == 0
    assert db.query(AuditLog).filter_by(acao="reconstrucao_padrao", entidade_id=ficha.orthanc_reference_id).count() == 3
    # quem estuda ve a mesma, mas nao escolhe
    client.put(f"{url}/{dois}/padrao", headers=cab)
    aluno = _cab(client, criar_usuario, UserRole.estudante)
    assert abre(aluno) == dois
    assert not any(r["pode_escolher"] for r in client.get(url, headers=aluno).json())
    assert client.put(f"{url}/{um}/padrao", headers=aluno).status_code == 403


def test_reconstrucao_de_outro_exame_e_ficha_nao_aprovada(client, criar_ficha, db, exame):
    ficha, nova, _, cab, url = exame
    rec = nova(ARCO)
    outra = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    assert client.put(f"/search/{outra.id}/tomografia/reconstrucoes/{rec}/padrao", headers=cab).status_code == 404
    assert client.put(f"{url}/{rec}/padrao").status_code == 401
    ficha.status = StatusCuradoria.EM_ANALISE.value
    db.commit()
    assert client.put(f"{url}/{rec}/padrao", headers=cab).status_code == 404


def test_o_banco_so_aceita_uma_por_exame(db, exame):
    _, nova, _, _, _ = exame
    nova(ARCO)
    nova(ARCO)
    db.query(ReconstrucaoTomografia).update({"padrao": False})
    db.commit()
    with pytest.raises(IntegrityError):
        db.query(ReconstrucaoTomografia).update({"padrao": True})
    db.rollback()


def test_desfazer_nao_apaga_a_escolha_de_outro_curador(db, exame):
    ficha, nova, _, _, _ = exame
    um, dois = nova(ARCO), nova(ARCO)
    assert definir_padrao(db, ficha.orthanc_reference_id, um, True)
    assert definir_padrao(db, ficha.orthanc_reference_id, dois, True)
    assert definir_padrao(db, ficha.orthanc_reference_id, um, False) is False
    db.commit()
    assert db.get(ReconstrucaoTomografia, dois).padrao
