"""
"Minhas imagens" aceita a imagem PROPRIA do usuario (20/12/2026, Fluxo de
Acesso v6, Secao 5, Caminho B).

Cobre: o helper de copia automatica (idempotente), a listagem trazendo as
proprias, o DELETE da propria, e as constraints do modelo (XOR curadoria x
imagem propria).
"""
import pytest
from sqlalchemy.exc import IntegrityError

from app.modules.saved_images import SavedImage, garantir_imagem_propria_salva
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def test_helper_cria_e_e_idempotente(db, criar_usuario, criar_referencia):
    usuario = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia(ativo=True)
    assert garantir_imagem_propria_salva(db, usuario.id, ref.id) is True
    db.commit()
    assert garantir_imagem_propria_salva(db, usuario.id, ref.id) is False  # ja existe
    n = db.query(SavedImage).filter(
        SavedImage.user_id == usuario.id, SavedImage.orthanc_reference_id == ref.id
    ).count()
    assert n == 1


def test_listagem_traz_as_proprias(client, db, criar_usuario, criar_referencia):
    usuario = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia(ativo=True)
    garantir_imagem_propria_salva(db, usuario.id, ref.id)
    db.commit()
    token = obter_token(client, usuario.email)
    corpo = client.get("/saved-images/", headers=cabecalho_auth(token)).json()
    ids = [p["id"] for p in corpo["proprias"]]
    assert ref.id in ids
    # a entrada propria nao polui a lista de curadorias salvas
    assert corpo["itens"] == []


def test_delete_da_propria(client, db, criar_usuario, criar_referencia):
    usuario = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia(ativo=True)
    garantir_imagem_propria_salva(db, usuario.id, ref.id)
    db.commit()
    token = obter_token(client, usuario.email)
    resp = client.delete(f"/saved-images/propria/{ref.id}", headers=cabecalho_auth(token))
    assert resp.status_code == 200
    assert db.query(SavedImage).filter(SavedImage.orthanc_reference_id == ref.id).count() == 0
    # apagar de novo: 404
    assert client.delete(f"/saved-images/propria/{ref.id}", headers=cabecalho_auth(token)).status_code == 404


def test_constraint_xor_curadoria_ou_propria(db, criar_usuario, criar_ficha, criar_referencia):
    usuario = criar_usuario(perfil=UserRole.estudante)
    ref = criar_referencia(ativo=True)
    ficha = criar_ficha()
    # os dois ao mesmo tempo: proibido
    db.add(SavedImage(user_id=usuario.id, curation_id=ficha.id, orthanc_reference_id=ref.id))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
    # nenhum dos dois: proibido
    db.add(SavedImage(user_id=usuario.id))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
