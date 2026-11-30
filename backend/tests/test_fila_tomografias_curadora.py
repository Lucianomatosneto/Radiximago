"""
TOMOGRAFIAS NA FILA DA CURADORIA (relatorio de auditoria, ponto 27b -
29/11/2026). Duas causas para "as tomografias pendentes nao aparecem para a
curadora":
1) a fila so aceitava imagens com a moldura branca resolvida; um exame em
   volume (tomografia) que entrou sem esse resultado - ou marcado "incerto" -
   ficava fora para sempre. Moldura branca nao se aplica a tomografia;
2) exame que OUTRO curador abriu (abrir cria a ficha) sai da fila dos demais.
   Continua assim (nada e reatribuido), mas a fila agora informa quantos
   estao com outro curador e com quem.
Radiografia com moldura incerta continua fora (regra mantida).
"""

import pytest

from app.modules.curations import Curation, StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _fila(client, usuario, **params):
    r = client.get("/curation/pending", params={"limit": 200, **params},
                   headers=cabecalho_auth(obter_token(client, usuario.email)))
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("enquadramento", [None, "incerto", "nao_verificado"])
def test_tomografia_entra_na_fila_sem_depender_da_moldura(client, db, criar_usuario, criar_referencia, enquadramento):
    curadora = criar_usuario(perfil=UserRole.curador)
    tomo = criar_referencia()
    tomo.em_volume, tomo.enquadramento, tomo.tipo_preliminar = True, enquadramento, "tomografia"
    radio = criar_referencia()
    radio.enquadramento, radio.tipo_preliminar = "incerto", "periapical"
    db.commit()
    dados = _fila(client, curadora)
    ids = {i["orthanc_reference_id"] for i in dados["itens"]}
    assert tomo.id in ids
    assert radio.id not in ids  # radiografia com moldura incerta continua fora
    assert dados["por_tipo"].get("tomografia", 0) >= 1
    assert tomo.id in {i["orthanc_reference_id"] for i in _fila(client, curadora, tipo="tomografia")["itens"]}


def test_fila_avisa_exame_aberto_por_outro_curador(client, db, criar_usuario, criar_referencia):
    gabriely = criar_usuario(perfil=UserRole.curador)
    outro = criar_usuario(perfil=UserRole.curador)
    tomo = criar_referencia()
    tomo.em_volume, tomo.enquadramento, tomo.tipo_preliminar = True, "sem_borda", "tomografia"
    db.add(Curation(orthanc_reference_id=tomo.id, tipo_radiografia="tomografia",
                    status=StatusCuradoria.EM_ANALISE.value, curador_id=outro.id))
    db.commit()
    dados = _fila(client, gabriely)
    assert tomo.id not in {i["orthanc_reference_id"] for i in dados["itens"]}  # continua com o outro
    aviso = [a for a in dados["em_andamento_outros"] if a["curador"] == outro.nome]
    assert aviso == [{"tipo": "tomografia", "curador": outro.nome, "total": 1}]
    # quem abriu continua vendo na propria fila
    assert tomo.id in {i["orthanc_reference_id"] for i in _fila(client, outro)["itens"]}
