"""
FILA: CONTINUAR AS FICHAS QUE O CURADOR SALVOU (pedido do Luciano,
23/11/2026 e revisado em 15/12/2026).

Causa original: abrir uma imagem na Curadoria ja cria a ficha (em analise).
Quem saia sem aprovar perdia a imagem de vista: a fila so mostrava imagens
SEM ficha. Foi o que aconteceu com as 2 tomografias do acervo.

Regra vigente (15/12/2026 - "so o Salvar reserva"):
- ABRIR nao reserva mais. A reserva nasce no primeiro Salvar e vale UMA
  SEMANA ("reserva ativa" = salvo_em ha menos de 7 dias);
- a fila mostra, marcadas como "em_andamento", as fichas com RESERVA ATIVA
  do PROPRIO curador (para continuar), e elas contam na modalidade;
- abrir de novo a propria ficha devolve a MESMA ficha (nao da 409);
- ficha com reserva ativa de OUTRO curador fica fora da fila e nao pode ser
  aberta por esse caminho (409);
- ficha so ABERTA (nunca salva) ou com a reserva de 7 dias EXPIRADA volta
  para a fila geral - qualquer curador pode retoma-la (POST devolve 200 e
  assume a ficha).
Dados inventados.
"""

from datetime import datetime, timedelta, timezone

from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _cab(client, usuario):
    from app.main import app
    app.state.limiter.reset()
    return cabecalho_auth(obter_token(client, usuario.email))


def _ficha_na_fila(criar_ficha, db, curador, status=StatusCuradoria.EM_ANALISE.value, tipo="tomografia", salvo="agora"):
    """Ficha de um curador na fila. salvo: 'agora' = reserva ATIVA (salva ha
    pouco); 'expirada' = salva ha mais de uma semana (volta a fila); None =
    nunca salva, so aberta (volta a fila)."""
    ficha = criar_ficha(status=status, tipo_radiografia=tipo)
    ficha.curador_id = curador.id
    ficha.orthanc_reference.enquadramento = "sem_borda"
    ficha.orthanc_reference.tipo_preliminar = tipo
    if salvo == "agora":
        ficha.salvo_em = datetime.now(timezone.utc)
    elif salvo == "expirada":
        ficha.salvo_em = datetime.now(timezone.utc) - timedelta(days=8)
    db.commit()
    return ficha


def _fila(client, cab, tipo=None):
    r = client.get("/curation/pending", headers=cab, params={"limit": 200, **({"tipo": tipo} if tipo else {})})
    assert r.status_code == 200, r.text
    return r.json()


def test_minha_ficha_em_analise_aparece_na_fila_para_continuar(client, criar_usuario, criar_ficha, db):
    eu = criar_usuario(perfil=UserRole.curador)
    ficha = _ficha_na_fila(criar_ficha, db, eu)
    cab = _cab(client, eu)
    fila = _fila(client, cab)
    item = next(i for i in fila["itens"] if i["orthanc_reference_id"] == ficha.orthanc_reference_id)
    assert item["curation_id"] == ficha.id and item["em_andamento"] is True
    assert fila["por_tipo"].get("tomografia", 0) >= 1
    assert any(i["orthanc_reference_id"] == ficha.orthanc_reference_id for i in _fila(client, cab, "tomografia")["itens"])
    # abrir de novo: a mesma ficha, sem erro
    r = client.post(f"/curation/{ficha.orthanc_reference_id}", headers=cab, json={})
    assert r.status_code in (200, 201), r.text
    assert r.json()["curation_id"] == ficha.id


def test_ficha_com_reserva_ativa_de_outro_curador_nao_aparece(client, criar_usuario, criar_ficha, db):
    """Ficha SALVA ha pouco por outro curador (reserva ativa): fica fora da
    fila dos demais e nao pode ser aberta por esse caminho (409)."""
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    ficha = _ficha_na_fila(criar_ficha, db, dono, salvo="agora")
    cab = _cab(client, outro)
    assert all(i["orthanc_reference_id"] != ficha.orthanc_reference_id for i in _fila(client, cab)["itens"])
    assert client.post(f"/curation/{ficha.orthanc_reference_id}", headers=cab, json={}).status_code == 409


def test_ficha_so_aberta_de_outro_volta_para_a_fila(client, criar_usuario, criar_ficha, db):
    """15/12/2026: ABRIR nao reserva. Uma ficha que outro curador apenas abriu
    (nunca salvou) volta para a fila geral: qualquer curador a ve e, ao abrir,
    a retoma (POST 200, assume a ficha)."""
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    ficha = _ficha_na_fila(criar_ficha, db, dono, salvo=None)
    cab = _cab(client, outro)
    assert any(i["orthanc_reference_id"] == ficha.orthanc_reference_id for i in _fila(client, cab)["itens"])
    r = client.post(f"/curation/{ficha.orthanc_reference_id}", headers=cab, json={})
    assert r.status_code in (200, 201), r.text
    assert r.json()["curation_id"] == ficha.id
    db.expire_all()
    db.refresh(ficha)
    assert ficha.curador_id == outro.id  # o novo curador assumiu


def test_reserva_expirada_de_outro_volta_para_a_fila(client, criar_usuario, criar_ficha, db):
    """A reserva vale UMA SEMANA. Passados mais de 7 dias sem finalizar, a
    ficha de outro curador volta para a fila e pode ser retomada (POST 200)."""
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    ficha = _ficha_na_fila(criar_ficha, db, dono, salvo="expirada")
    cab = _cab(client, outro)
    assert any(i["orthanc_reference_id"] == ficha.orthanc_reference_id for i in _fila(client, cab)["itens"])
    r = client.post(f"/curation/{ficha.orthanc_reference_id}", headers=cab, json={})
    assert r.status_code in (200, 201), r.text
    assert r.json()["curation_id"] == ficha.id


def test_ficha_aprovada_nao_volta_para_a_fila(client, criar_usuario, criar_ficha, db):
    eu = criar_usuario(perfil=UserRole.curador)
    ficha = _ficha_na_fila(criar_ficha, db, eu, status=StatusCuradoria.APROVADA.value)
    cab = _cab(client, eu)
    assert all(i["orthanc_reference_id"] != ficha.orthanc_reference_id for i in _fila(client, cab)["itens"])
    assert client.post(f"/curation/{ficha.orthanc_reference_id}", headers=cab, json={}).status_code == 409


def test_imagem_sem_ficha_continua_sem_marca_de_andamento(client, criar_usuario, criar_referencia, db):
    eu = criar_usuario(perfil=UserRole.curador)
    ref = criar_referencia()
    ref.enquadramento = "sem_borda"
    db.commit()
    item = next(i for i in _fila(client, _cab(client, eu))["itens"] if i["orthanc_reference_id"] == ref.id)
    assert item["curation_id"] is None and item["em_andamento"] is False
