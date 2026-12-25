"""
PASTA DO USUARIO (Estacao de trabalho, 01/12/2026).

Criterios de aceite (Orthanc FALSO e volume ARTIFICIAL - nenhum dado real):
- qualquer perfil que pode abrir a tomografia gera na PROPRIA pasta:
  reformatacao (serie por angulacao) e aquisicao em rotacao do 3D;
- tudo vai para um estudo PRIVADO da pessoa (outro StudyInstanceUID, mesmo
  paciente anonimizado), um por tomografia de origem;
- so o dono lista, ve, baixa e apaga; a portaria das imagens so libera o
  estudo privado para o dono;
- limites: PNG valido, tamanho, quantidade por direcao, espaco por pessoa;
- auditoria e a sincronizacao com o Orthanc ignora as instancias geradas.
"""
import io
import json
import zipfile

import numpy as np
import pytest
from PIL import Image
from pydicom import dcmread
from pydicom.uid import CTImageStorage, SecondaryCaptureImageStorage

from app.modules import orthanc_client, pasta_router
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.pasta import PastaItem
from app.modules.reconstrucao.router import instancias_derivadas
from app.modules.users import UserRole
from app.modules.visualizador_router import _uids_permitidos
from tests.test_reconstrucao_api import (  # noqa: F401 - fixtures reaproveitadas
    COLUNAS, ESP_XY, ESP_Z, ESTUDO, LINHAS, NZ, SERIE, _cab, orthanc_falso,
)


@pytest.fixture()
def tc_aprovada(db, criar_ficha):
    """tomografia artificial com ficha APROVADA (estudante pode abrir)"""
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    ref = ficha.orthanc_reference
    ref.ficha_teste = ficha
    ref.orthanc_id = "corte-00"
    ref.study_instance_uid = ESTUDO
    ref.series_instance_uid = SERIE
    ref.em_volume = False
    db.commit()
    yield ref
    db.query(PastaItem).filter(PastaItem.orthanc_reference_id == ref.id).delete()
    db.commit()


@pytest.fixture()
def orthanc_pasta(monkeypatch, orthanc_falso):  # noqa: F811
    apagadas: list[str] = []
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda ident: b"\x89PNG-" + ident.encode())

    def excluir(ident):
        if ident == "derivada-quebrada":
            raise RuntimeError("ja apagada")
        apagadas.append(ident)

    monkeypatch.setattr(orthanc_client, "excluir_instancia", excluir)
    return orthanc_falso, apagadas


def _reformatacao(**extra):
    centro = [(COLUNAS - 1) * ESP_XY / 2, (LINHAS - 1) * ESP_XY / 2, (NZ - 1) * ESP_Z / 2]
    return {"serie_uid": SERIE, "normal": [0, 0, -1], "cima": [0, -1, 0], "centro": centro,
            "inicio_mm": -1, "fim_mm": 1, "intervalo_mm": 1, "nome": "Meu corte", **extra}


def _png(cor=(200, 180, 150), lado=32):
    saida = io.BytesIO()
    Image.new("RGB", (lado, lado), cor).save(saida, format="PNG")
    return saida.getvalue()


def _rotacao(client, cab, esquerda=1, direita=1, cima=0, baixo=0, imagens=None, **extra):
    total = esquerda + direita + cima + baixo + 1
    dados = {"serie_uid": SERIE, "passo_graus": 15, "esquerda": esquerda, "direita": direita, "cima": cima,
             "baixo": baixo, "rotulos": [f"Ângulo {i}" for i in range(total)], "nome": "Giro", **extra}
    arquivos = imagens if imagens is not None else [("imagens", (f"{i}.png", _png(), "image/png")) for i in range(total)]
    return client.post("/pasta/rotacao", headers=cab, data={"dados": json.dumps(dados)}, files=arquivos)


def test_estudante_gera_reformatacao_na_propria_pasta(client, criar_usuario, tc_aprovada, orthanc_pasta, db):
    enviados, _ = orthanc_pasta
    estudante = criar_usuario(perfil=UserRole.estudante)
    from tests.conftest import cabecalho_auth, obter_token

    cab = cabecalho_auth(obter_token(client, estudante.email))
    r = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao())
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["parametros"]["pixel_origem_mm"] == pytest.approx(ESP_XY)  # RDX-071: a escala da hora
    assert item["tipo"] == "reformatacao" and item["total_imagens"] == 3 and item["numero_serie"] == 9901
    assert item["estudo_origem_uid"] == ESTUDO and item["estudo_uid"] != ESTUDO
    ds = dcmread(io.BytesIO(enviados[0]))
    assert ds.SOPClassUID == CTImageStorage
    assert ds.StudyInstanceUID == item["estudo_uid"] and ds.StudyDescription == "RADIX - Pasta pessoal (derivadas)"
    assert ds.SeriesDescription == "RADIX - Minha reformatação Meu corte"
    assert ds.PatientID == "ANON-SINTETICO"
    # a segunda vai para o MESMO estudo privado, numero seguinte
    r2 = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao(nome=""))
    assert r2.json()["estudo_uid"] == item["estudo_uid"] and r2.json()["numero_serie"] == 9902
    assert dcmread(io.BytesIO(enviados[-1])).SeriesDescription == "RADIX - Minha reformatação"
    # portaria: o dono abre o estudo privado; outra pessoa nao
    outro = criar_usuario(perfil=UserRole.estudante)
    assert _uids_permitidos(db, estudante, frozenset({item["estudo_uid"]})) == {item["estudo_uid"]}
    assert _uids_permitidos(db, outro, frozenset({item["estudo_uid"]})) == set()
    # sincronizacao ignora; auditoria registra
    assert set(db.get(PastaItem, item["id"]).instancias_orthanc) <= instancias_derivadas(db)
    assert db.query(AuditLog).filter(AuditLog.acao == "pasta_reformatacao", AuditLog.usuario_id == estudante.id).count() == 2


def test_salvar_filme_como_imagem(client, criar_usuario, tc_aprovada, orthanc_pasta, db):
    """Grupo E Fase 3: a grade do filme (um PNG feito na tela) vira uma imagem
    em Minhas imagens (tipo 'filme'), do dono; valida layout e dono dos itens."""
    enviados, _ = orthanc_pasta
    estudante = criar_usuario(perfil=UserRole.estudante)
    from tests.conftest import cabecalho_auth, obter_token

    cab = cabecalho_auth(obter_token(client, estudante.email))
    # um item de origem (reformatação) para citar no filme
    origem = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao()).json()

    def _salvar(dados, imagem=None, cabecalho=cab):
        arq = imagem if imagem is not None else [("imagem", ("filme.png", _png(), "image/png"))]
        return client.post("/pasta/filme/salvar", headers=cabecalho, data={"dados": json.dumps(dados)}, files=arq)

    base = {"serie_uid": SERIE, "nome": "Meu filme", "colunas": 2, "linhas": 2, "itens": [origem["id"]]}
    r = _salvar(base)
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["tipo"] == "filme" and item["total_imagens"] == 1
    assert item["estudo_uid"] != ESTUDO  # foi para o estudo privado da pessoa
    ds = dcmread(io.BytesIO(enviados[-1]))
    assert ds.SeriesDescription == "RADIX - Filme Meu filme"
    assert db.query(AuditLog).filter(AuditLog.acao == "pasta_filme_salvo", AuditLog.usuario_id == estudante.id).count() == 1

    # layout fora da lista -> 422
    assert _salvar({**base, "colunas": 5, "linhas": 5}).status_code == 422
    # dados não-JSON -> 422
    assert client.post("/pasta/filme/salvar", headers=cab, data={"dados": "{nao e json"},
                       files=[("imagem", ("f.png", _png(), "image/png"))]).status_code == 422
    # citar item de outra pessoa -> 404
    outro = criar_usuario(perfil=UserRole.estudante)
    cab2 = cabecalho_auth(obter_token(client, outro.email))
    assert _salvar(base, cabecalho=cab2).status_code == 404


def test_rotacao_do_3d_lista_ver_baixar_apagar(client, criar_usuario, tc_aprovada, orthanc_pasta, db):
    enviados, apagadas = orthanc_pasta
    cab = _cab(client, criar_usuario, UserRole.professor)
    r = _rotacao(client, cab, esquerda=2, direita=1, cima=1, baixo=1)
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["tipo"] == "rotacao3d" and item["total_imagens"] == 6
    assert item["parametros"]["passo_graus"] == 15 and item["parametros"]["rotulos"][0] == "Ângulo 0"
    ds = dcmread(io.BytesIO(enviados[0]))
    assert ds.SOPClassUID == SecondaryCaptureImageStorage and ds.PhotometricInterpretation == "RGB"
    assert ds.SamplesPerPixel == 3 and ds.Rows == 32 and ds.StudyInstanceUID == item["estudo_uid"]
    assert ds.ImageComments == "Ângulo 0" and ds.SeriesDescription == "RADIX - Rotação 3D Giro"
    assert tuple(np.frombuffer(ds.PixelData, dtype=np.uint8)[:3]) == (200, 180, 150)
    # lista (pelo estudo de origem ou pelo privado), com o espaco usado
    for estudo in (ESTUDO, item["estudo_uid"]):
        lista = client.get(f"/pasta?estudo={estudo}", headers=cab).json()
        assert [i["id"] for i in lista["itens"]] == [item["id"]]
        assert lista["bytes_usados"] == item["bytes"] > 0 and lista["limite_bytes"] == 1024 ** 3
    # ver uma imagem e baixar o ZIP
    im = client.get(f"/pasta/{item['id']}/imagem/2", headers=cab)
    assert im.status_code == 200 and im.headers["content-type"] == "image/png" and im.content == b"\x89PNG-derivada-2"
    assert client.get(f"/pasta/{item['id']}/imagem/99", headers=cab).status_code == 404
    z = client.get(f"/pasta/{item['id']}/zip", headers=cab)
    assert z.status_code == 200 and "attachment" in z.headers["content-disposition"]
    assert len(zipfile.ZipFile(io.BytesIO(z.content)).namelist()) == 6
    # outra pessoa: nada (404, sem revelar que existe)
    outro = _cab(client, criar_usuario, UserRole.administrador)
    assert client.get(f"/pasta/{item['id']}/imagem/1", headers=outro).status_code == 404
    assert client.get(f"/pasta/{item['id']}/zip", headers=outro).status_code == 404
    assert client.delete(f"/pasta/{item['id']}", headers=outro).status_code == 404
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=outro).json()["itens"] == []
    # apagar: some do Orthanc (mesmo com uma ja apagada) e do registro
    db.get(PastaItem, item["id"]).instancias_orthanc = [*db.get(PastaItem, item["id"]).instancias_orthanc, "derivada-quebrada"]
    db.commit()
    assert client.delete(f"/pasta/{item['id']}", headers=cab).status_code == 200
    assert apagadas == [f"derivada-{i}" for i in range(1, 7)]
    assert db.get(PastaItem, item["id"]) is None
    log = db.query(AuditLog).filter(AuditLog.acao == "pasta_item_apagado").order_by(AuditLog.id.desc()).first()
    assert "1 ja nao estavam" in log.detalhes


def test_rotacao_recusada(client, criar_usuario, tc_aprovada, orthanc_pasta, monkeypatch):
    enviados, apagadas = orthanc_pasta
    cab = _cab(client, criar_usuario, UserRole.estudante)
    assert _rotacao(client, cab, esquerda=0, direita=0).status_code == 422  # so a de frente
    assert _rotacao(client, cab, esquerda=19).status_code == 422
    falta = [("imagens", ("a.png", _png(), "image/png"))]
    assert "Eram esperadas 3" in _rotacao(client, cab, imagens=falta).json()["detail"]
    nao_png = [("imagens", (f"{i}.png", b"GIF89a....", "image/png")) for i in range(3)]
    assert _rotacao(client, cab, imagens=nao_png).status_code == 422
    quebrado = [("imagens", (f"{i}.png", b"\x89PNG\r\n\x1a\nlixo", "image/png")) for i in range(3)]
    assert _rotacao(client, cab, imagens=quebrado).json()["detail"] == "Imagem PNG inválida."
    grande = [("imagens", (f"{i}.png", _png(lado=2100), "image/png")) for i in range(3)]
    assert "2048" in _rotacao(client, cab, imagens=grande).json()["detail"]
    monkeypatch.setattr(pasta_router, "MAX_PNG_BYTES", 10)
    assert _rotacao(client, cab).status_code == 413
    monkeypatch.setattr(pasta_router, "MAX_PNG_BYTES", 4 * 1024 * 1024)
    assert client.post("/pasta/rotacao", headers=cab, data={"dados": "{nao e json"},
                       files=[("imagens", ("a.png", _png(), "image/png"))]).status_code == 422
    assert _rotacao(client, cab, nome="<script>").status_code == 422
    assert _rotacao(client, cab, serie_uid="1.2.3.4").status_code == 404
    assert enviados == []
    # falha no meio do envio ao Orthanc: apaga o que ja tinha ido
    chamadas = {"n": 0}

    def enviar_falhando(conteudo):
        chamadas["n"] += 1
        if chamadas["n"] == 2:
            raise RuntimeError("Orthanc caiu")
        return {"ID": f"parcial-{chamadas['n']}"}

    monkeypatch.setattr(orthanc_client, "enviar_instancia", enviar_falhando)
    try:
        assert _rotacao(client, cab).status_code == 500
    except RuntimeError:
        pass  # cliente de teste que repassa o erro do servidor
    assert apagadas == ["parcial-1"]


def test_sem_permissao_na_tomografia_e_pasta_cheia(client, criar_usuario, tc_aprovada, orthanc_pasta, monkeypatch, db):
    cab = _cab(client, criar_usuario, UserRole.estudante)
    # a ficha deixa de estar aprovada: o estudante nao abre mais a tomografia
    tc_aprovada.ficha_teste.status = StatusCuradoria.EM_ANALISE.value
    db.commit()
    assert client.post("/pasta/reformatacao", headers=cab, json=_reformatacao()).status_code == 404
    tc_aprovada.ficha_teste.status = StatusCuradoria.APROVADA.value
    db.commit()
    monkeypatch.setattr(pasta_router, "LIMITE_ITENS", 0)
    r = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao())
    assert r.status_code == 409 and "cheia" in r.json()["detail"]
    assert _rotacao(client, cab).status_code == 409
    # sem login
    assert client.get(f"/pasta?estudo={ESTUDO}").status_code == 401
    assert client.get("/pasta?estudo=abc;drop", headers=cab).status_code == 422


def test_reformatacao_com_servidor_ocupado(client, criar_usuario, tc_aprovada, orthanc_pasta):
    cab = _cab(client, criar_usuario, UserRole.estudante)
    pasta_router.TRAVA.acquire()
    try:
        assert client.post("/pasta/reformatacao", headers=cab, json=_reformatacao()).status_code == 409
    finally:
        pasta_router.TRAVA.release()


# 06/12/2026 (relatorio de teste, BUG-03): no banco REAL a coluna
# series_instance_uid guarda o ID INTERNO do Orthanc (ParentSeries), e a
# Estacao manda o UID DICOM - "Minha pasta", Momentos e Aula diziam
# "Serie nao encontrada" com a serie original. Agora o UID DICOM e traduzido.
def test_serie_pedida_pelo_uid_dicom_acha_o_registro_com_id_interno(client, criar_usuario, tc_aprovada, orthanc_pasta, monkeypatch, db):
    tc_aprovada.series_instance_uid = "a1b2c3d4-id-interno-do-orthanc"
    db.commit()
    from tests.conftest import cabecalho_auth, obter_token

    estudante = criar_usuario(perfil=UserRole.estudante)
    cab = cabecalho_auth(obter_token(client, estudante.email))
    # sem a traducao (Orthanc nao achou): continua "nao encontrada"
    monkeypatch.setattr(orthanc_client, "ids_internos_da_serie", lambda uid: [])
    r = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao())
    assert r.status_code == 404 and "Série não encontrada" in r.json()["detail"]
    # com a traducao UID DICOM -> ID interno: gera normalmente
    monkeypatch.setattr(orthanc_client, "ids_internos_da_serie", lambda uid: ["a1b2c3d4-id-interno-do-orthanc"] if uid == SERIE else [])
    r = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao())
    assert r.status_code == 201, r.text


def test_nome_editavel_da_pasta_do_exame(client, criar_usuario, db):
    """C parte 2 (11/12/2026): a pessoa poe um nome na sua Pasta do exame; e so
    dela, faz upsert (nao duplica), corta espacos, aceita vazio e recusa texto
    invalido."""
    from app.modules.pasta import PastaNome

    cab = _cab(client, criar_usuario, UserRole.estudante)
    # comeca sem nome
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=cab).json()["nome_pasta"] == ""
    # define (corta espacos)
    r = client.put("/pasta/nome", headers=cab, json={"estudo": ESTUDO, "nome": "  Caso do 36  "})
    assert r.status_code == 200
    assert r.json()["nome_pasta"] == "Caso do 36"
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=cab).json()["nome_pasta"] == "Caso do 36"
    # atualiza: upsert, nao duplica a linha
    client.put("/pasta/nome", headers=cab, json={"estudo": ESTUDO, "nome": "Outro nome"})
    assert db.query(PastaNome).filter(PastaNome.estudo_uid == ESTUDO).count() == 1
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=cab).json()["nome_pasta"] == "Outro nome"
    # o nome e so da pessoa: outra nao ve
    outro = _cab(client, criar_usuario, UserRole.professor)
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=outro).json()["nome_pasta"] == ""
    # vazio limpa o nome
    assert client.put("/pasta/nome", headers=cab, json={"estudo": ESTUDO, "nome": ""}).json()["nome_pasta"] == ""
    assert client.get(f"/pasta?estudo={ESTUDO}", headers=cab).json()["nome_pasta"] == ""
    # texto invalido (caractere proibido) e recusado
    assert client.put("/pasta/nome", headers=cab, json={"estudo": ESTUDO, "nome": "x<script>"}).status_code == 422
    # teardown
    db.query(PastaNome).filter(PastaNome.estudo_uid == ESTUDO).delete()
    db.commit()
