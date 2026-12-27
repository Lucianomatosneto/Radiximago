"""
CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, BUG-02 e BUG-16).

- curador/administrador gravam e desfazem; estudante so le; tudo na auditoria;
- o servidor aplica a calibracao nas contas da tomografia (espacamento,
  posicao do 1o corte e a conferencia de espacamento regular dos cortes);
- validacoes: faixa do tamanho do pixel e referencia obrigatoria na linha.
"""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from pydicom.dataset import Dataset
from pydicom.sequence import Sequence

from app.modules.audit_logs import AuditLog
from app.modules import orthanc_client
from app.modules.calibracao import CalibracaoSerie, escala_da_gerada, escala_da_origem, escala_do_momento, gerada_na_escala_atual, uid_da_origem
from app.modules.pasta import PastaItem
from app.modules.reconstrucao import fonte
from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_reconstrucao_api import ESP_XY, ESP_Z, NZ, SERIE, _cab
from tests.test_reconstrucao_api import orthanc_falso, tomografia  # noqa: F401 - fixtures


@pytest.fixture()
def serie(tomografia, db):  # noqa: F811
    tomografia.series_instance_uid = SERIE
    db.commit()
    yield tomografia
    db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == SERIE).delete()
    db.commit()


def _conferir(client, cab, **outros):
    corpo = {"mm_por_pixel": 0.8, "medido_mm": 20.4, "real_mm": 20, "estrutura": "régua de acrílico", "medida_uid": "m-2", **outros}
    return client.post(f"{_url()}/conferencia", headers=cab, json=corpo)


def _url():
    return f"/calibracao/serie/{SERIE}"


def test_curador_calibra_e_o_servidor_usa_nas_contas(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    cab = _cab(client, criar_usuario)
    assert client.get(_url(), headers=cab).json() == {"calibracao": None, "confirmada": False}

    r = client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "pixel_arquivo_mm": ESP_XY, "metodo": "linha",
                                               "referencia_mm": 8.5, "estrutura": "coroa do 11"})
    assert r.status_code == 200, r.text
    assert r.json()["confirmada"] is False  # RDX-037: falta conferir em um segundo objeto
    c = r.json()["calibracao"]
    assert c["mm_por_pixel"] == 0.8 and c["metodo"] == "linha" and c["referencia_mm"] == 8.5 and c["calibrado_por"]

    # o fator (0,8 / 0,4 = 2) vale para os 3 eixos, como o tamanho real
    g = client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()
    assert g["espacamento_mm"] == pytest.approx([ESP_Z * 2, 0.8, 0.8])
    assert g["altura_mm"] == pytest.approx((NZ - 1) * ESP_Z * 2)
    # a conferencia de espacamento regular continua passando com o fator
    geo = fonte.geometria("corte-00")
    vol = fonte.carregar_volume(geo, (0, 10, 0, 10))
    assert vol.espacamento == pytest.approx((ESP_Z * 2, 0.8, 0.8))

    log = db.query(AuditLog).filter(AuditLog.acao == "calibracao_medidas").order_by(AuditLog.id.desc()).first()
    assert SERIE in log.detalhes and "0.8 mm" in log.detalhes and "coroa do 11" in log.detalhes

    # desfazer: volta ao valor do arquivo
    assert client.delete(_url(), headers=cab).json() == {"calibracao": None, "confirmada": False}
    g = client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()
    assert g["espacamento_mm"] == pytest.approx([ESP_Z, ESP_XY, ESP_XY])
    assert db.query(AuditLog).filter(AuditLog.acao == "calibracao_medidas_desfeita").count() >= 1


@pytest.mark.parametrize("perfil", [UserRole.estudante, UserRole.professor, UserRole.pesquisador])
def test_quem_nao_e_curador_nao_calibra(client, criar_usuario, serie, orthanc_falso, perfil):  # noqa: F811
    cab = _cab(client, criar_usuario, perfil)
    corpo = {"mm_por_pixel": 0.3, "metodo": "valor"}
    assert client.put(_url(), headers=cab, json=corpo).status_code == 403
    assert client.delete(_url(), headers=cab).status_code == 403


@pytest.mark.parametrize("corpo", [
    {"mm_por_pixel": 0.001, "metodo": "valor"},
    {"mm_por_pixel": 9, "metodo": "valor"},
    {"mm_por_pixel": 0.3, "metodo": "linha", "estrutura": "régua"},  # linha sem o tamanho real
    {"mm_por_pixel": 0.3, "metodo": "linha", "referencia_mm": 8.5, "estrutura": " "},  # e sem dizer o que mediu
    {"mm_por_pixel": 0.3, "metodo": "outro"},
])
def test_valores_invalidos(client, criar_usuario, serie, orthanc_falso, corpo):  # noqa: F811
    assert client.put(_url(), headers=_cab(client, criar_usuario), json=corpo).status_code == 422


def test_serie_que_nao_existe(client, criar_usuario, serie, orthanc_falso):  # noqa: F811
    r = client.get("/calibracao/serie/9.9.9.9", headers=_cab(client, criar_usuario))
    assert r.status_code == 404


def test_geometria_diz_se_a_escala_foi_confirmada(client, criar_usuario, serie, orthanc_falso):  # noqa: F811
    # N1-04: a tela so marca "nao calibrado" quando o servidor diz False
    cab = _cab(client, criar_usuario)
    geo = lambda: client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()["calibrado"]  # noqa: E731
    assert geo() is False
    client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"})
    assert geo() is False  # calibrada, mas ainda nao conferida (RDX-037)
    assert _conferir(client, cab).status_code == 200
    assert geo() is True
    client.delete(_url(), headers=cab)
    assert geo() is False


@pytest.mark.parametrize("calibradas, conferidas, esperado", [
    ({}, [], False), ({"1.origem": 0.3}, ["1.origem"], None), ({"1.derivada": 0.3}, ["1.derivada"], True),
    ({"1.origem": 0.3}, [], False), ({"1.derivada": 0.3}, [], False),  # RDX-037: calibrada e nao conferida
])
def test_serie_derivada_de_calibrada_nao_e_dada_como_nao_calibrada(serie, orthanc_falso, monkeypatch, calibradas, conferidas, esperado):  # noqa: F811
    # marcar errado uma medida calibrada e pior que nao marcar
    ler = fonte.ler_corte

    def derivado(oid, so_cabecalho=False):
        ds = ler(oid, so_cabecalho)
        origem = Dataset()
        origem.SeriesInstanceUID = "1.origem"
        ds.SeriesInstanceUID = "1.derivada"
        ds.ReferencedSeriesSequence = Sequence([origem])
        return ds

    monkeypatch.setattr(fonte, "ler_corte", derivado)
    monkeypatch.setattr(fonte, "buscar_calibracao", calibradas.get)
    monkeypatch.setattr(fonte, "escala_conferida", conferidas.__contains__)
    assert fonte.geometria("corte-00").calibrado is esperado


@pytest.mark.parametrize("conferidas", [[], ["1.x"]])
def test_calibrar_com_o_mesmo_valor_do_arquivo_conta_como_calibrada(serie, orthanc_falso, monkeypatch, conferidas):  # noqa: F811
    # RDX-057: fator 1 nao e "sem calibracao": o curador mediu e o arquivo estava certo
    ds = fonte.ler_corte("corte-00", so_cabecalho=True)
    pixel = float(ds.PixelSpacing[1])
    uid = str(ds.SeriesInstanceUID)
    monkeypatch.setattr(fonte, "buscar_calibracao", {uid: pixel}.get)
    monkeypatch.setattr(fonte, "escala_conferida", lambda u: u == uid and bool(conferidas))
    g = fonte.geometria("corte-00")
    assert g.escala.fator == 1.0
    assert g.calibrado is bool(conferidas)


def test_serie_gerada_herda_a_duvida_da_origem(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # N1-04: a serie da pasta pessoal nao tem calibracao propria. Origem nunca
    # calibrada: a tela marca. Calibrada: nao se sabe se a serie e de antes.
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    cab, cab_outro = (cabecalho_auth(obter_token(client, u.email)) for u in (dono, outro))
    db.add(PastaItem(usuario_id=dono.id, orthanc_reference_id=serie.id, estudo_origem_uid="1.2", estudo_uid="1.3", serie_uid="1.2.gerada",
                     numero_serie=9001, tipo="reformatacao", nome="", parametros={}, total_imagens=1, bytes=1, instancias_orthanc=[]))
    db.commit()
    url = "/calibracao/serie/1.2.gerada"
    assert client.get(url, headers=cab).json() == {"calibracao": None, "confirmada": False}
    assert client.get(url, headers=cab_outro).status_code == 404  # e so do dono
    client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"})
    assert client.get(url, headers=cab).json() == {"calibracao": None, "confirmada": False}
    _conferir(client, cab)
    assert client.get(url, headers=cab).json() == {"calibracao": None, "confirmada": None}
    assert client.put(url, headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"}).status_code == 404  # calibra-se a original
    db.query(PastaItem).filter(PastaItem.serie_uid == "1.2.gerada").delete()
    db.commit()


def test_serie_gerada_quando_a_calibracao_muda_depois(client, criar_usuario, serie, orthanc_falso, db, monkeypatch):  # noqa: F811
    # RDX-071: a copia leva a escala da hora em que foi feita. Trocada a calibracao,
    # os mm dela nao valem mais, mesmo que a nova escala esteja conferida
    monkeypatch.setattr(fonte, "gerada_na_escala_atual", gerada_na_escala_atual)
    cab = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
    criadas = []

    def recortar():
        r = client.post("/pasta/recorte-cortes", headers=cab, json={"serie_uid": SERIE, "primeiro": 5, "ultimo": 7})
        assert r.status_code == 201, r.text
        criadas.append(r.json()["id"])
        return r.json()["serie_uid"]

    ler = fonte.ler_corte

    def situacao(uid):
        """(o que a Estacao le, o que o servidor diz da geometria): os dois concordam"""
        def copia(oid, so_cabecalho=False):
            ds = ler(oid, so_cabecalho)
            origem = Dataset()
            origem.SeriesInstanceUID, ds.SeriesInstanceUID, ds.ReferencedSeriesSequence = SERIE, uid, Sequence([origem])
            return ds
        with monkeypatch.context() as m:
            m.setattr(fonte, "ler_corte", copia)
            servidor = fonte.geometria("corte-00").calibrado
        tela = client.get(f"/calibracao/serie/{uid}", headers=cab).json()["confirmada"]
        assert tela is servidor
        return tela

    def calibrar(mm):
        assert client.put(_url(), headers=cab, json={"mm_por_pixel": mm, "metodo": "valor"}).status_code == 200
        r = _conferir(client, cab, mm_por_pixel=mm)
        assert r.status_code == 200, r.text

    try:
        antes = recortar()  # na escala do arquivo (0,4 mm)
        assert situacao(antes) is False
        calibrar(0.8)
        com_08 = recortar()
        assert (situacao(antes), situacao(com_08)) == (False, None)
        calibrar(0.6)  # trocou
        com_06 = recortar()
        assert (situacao(antes), situacao(com_08), situacao(com_06)) == (False, False, None)
        calibrar(0.8)  # voltou ao valor de antes: a copia de 0,8 esta certa de novo
        assert (situacao(com_08), situacao(com_06)) == (None, False)
        client.delete(_url(), headers=cab)  # desfez
        assert {situacao(s) for s in (antes, com_08, com_06)} == {False}
    finally:
        db.query(PastaItem).filter(PastaItem.id.in_(criadas)).delete()
        db.commit()


class _Banco:
    """so o que escala_da_origem pergunta: ha calibracao conferida para este uid?"""
    def __init__(self, calibradas):
        self.calibradas = calibradas

    def query(self, *_):
        return self

    def filter(self, condicao, *_outras):
        self.pedido = condicao.right.value
        return self

    def first(self):
        return (1,) if self.pedido in self.calibradas else None


@pytest.mark.parametrize("guardado, dicom, calibradas, esperado", [
    ("1.2.3", None, [], False),
    ("1.2.3", None, ["1.2.3"], None),
    ("id-do-orthanc", "1.2.3", [], False),
    ("id-do-orthanc", "1.2.3", ["1.2.3"], None),
    ("id-do-orthanc", None, ["1.2.3"], None),  # Orthanc fora do ar: nao da para dizer "nao calibrado"
    (None, None, [], None),
])
def test_escala_da_origem_so_nega_quando_tem_certeza(monkeypatch, guardado, dicom, calibradas, esperado):
    monkeypatch.setattr(orthanc_client, "series_instance_uid_dicom", lambda _uid: dicom)
    assert escala_da_origem(_Banco(calibradas), SimpleNamespace(series_instance_uid=guardado)) is esperado


def test_lista_pergunta_ao_orthanc_uma_vez_so(monkeypatch):
    perguntas = []
    monkeypatch.setattr(orthanc_client, "series_instance_uid_dicom", lambda uid: perguntas.append(uid) or "1.2.3")
    origem = uid_da_origem(SimpleNamespace(series_instance_uid="id-do-orthanc"))
    assert [escala_da_gerada(_Banco([]), origem) for _ in range(5)] == [False] * 5
    assert perguntas == ["id-do-orthanc"]


def test_serie_publicada_segue_a_permissao_do_exame(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # MPR, panoramica e cortes publicados no estudo: le quem pode abrir o exame
    cab, cab_aluno = _cab(client, criar_usuario), _cab(client, criar_usuario, UserRole.estudante)
    comum = {"orthanc_reference_id": serie.id, "parametros": {}, "total_cortes": 1, "tamanho_pixel_mm": 0.4, "instancias_orthanc": []}
    db.add_all([ReconstrucaoMPR(plano="axial", serie_uid="1.2.mpr", numero_serie=9, **comum),
                ReconstrucaoTomografia(serie_panoramica_uid="1.2.pano", serie_cortes_uid="1.2.cortes", **comum)])
    db.commit()
    try:
        for uid in ("1.2.mpr", "1.2.pano", "1.2.cortes"):
            assert client.get(f"/calibracao/serie/{uid}", headers=cab).json() == {"calibracao": None, "confirmada": False}, uid
            assert client.get(f"/calibracao/serie/{uid}", headers=cab_aluno).status_code == 404, uid  # exame nao aprovado
        serie.ativo = False
        db.commit()
        assert client.get("/calibracao/serie/1.2.mpr", headers=cab).status_code == 404
    finally:
        serie.ativo = True
        for modelo in (ReconstrucaoMPR, ReconstrucaoTomografia):
            db.query(modelo).filter(modelo.orthanc_reference_id == serie.id).delete()
        db.commit()


def test_cortes_da_pasta_e_series_com_o_canal_dizem_a_situacao_da_escala(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # RDX-070/151: respondiam 404, e os mm saiam sem a marca
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    cab, cab_outro = (cabecalho_auth(obter_token(client, u.email)) for u in (dono, outro))
    cab_aluno = _cab(client, criar_usuario, UserRole.estudante)
    feita_em = {"pixel_origem_mm": 0.4}
    db.add_all([
        PastaItem(usuario_id=dono.id, orthanc_reference_id=serie.id, estudo_origem_uid="1.2", estudo_uid="1.3", serie_uid="1.2.minha",
                  numero_serie=9001, tipo="panoramica", nome="", parametros={**feita_em, "serie_cortes_uid": "1.2.minha.cortes"},
                  total_imagens=2, bytes=1, instancias_orthanc=[]),
        ReconstrucaoTomografia(orthanc_reference_id=serie.id, serie_panoramica_uid="1.2.pano", serie_cortes_uid="1.2.cortes",
                               parametros=feita_em, total_cortes=1, tamanho_pixel_mm=0.4, instancias_orthanc=[],
                               canal={"serie_panoramica_uid": "1.2.canal", "serie_cortes_uid": "1.2.canal.cortes", "series_anteriores": ["1.2.velha"]}),
    ])
    db.commit()
    ler = lambda uid, c=cab: client.get(f"/calibracao/serie/{uid}", headers=c)  # noqa: E731
    try:
        do_exame = ("1.2.canal", "1.2.canal.cortes", "1.2.velha")
        for uid in ("1.2.minha.cortes", *do_exame):
            assert ler(uid).json() == {"calibracao": None, "confirmada": False}, uid
        assert ler("1.2.minha.cortes", cab_outro).status_code == 404  # a pasta e so do dono
        assert {ler(uid, cab_aluno).status_code for uid in do_exame} == {404}  # exame nao aprovado
        for mm, esperado in ((0.4, None), (0.8, False)):  # conferida na mesma escala: nao se marca; em outra, marca
            client.put(_url(), headers=cab, json={"mm_por_pixel": mm, "metodo": "valor"})
            assert _conferir(client, cab, mm_por_pixel=mm).status_code == 200
            for uid in ("1.2.minha.cortes", *do_exame):
                assert ler(uid).json()["confirmada"] is esperado, (uid, mm)
                assert gerada_na_escala_atual(uid, SERIE) is (esperado is None), (uid, mm)
    finally:
        db.query(PastaItem).filter(PastaItem.serie_uid == "1.2.minha").delete()
        db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == serie.id).delete()
        db.commit()


def test_melhor_momento_de_outra_escala_leva_a_marca(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # RDX-151: a posicao em mm nao acompanha a troca da calibracao
    cab = _cab(client, criar_usuario)

    def momento(pixel_mm=None, serie_uid=SERIE):
        return SimpleNamespace(serie_uid=serie_uid, pixel_mm=pixel_mm, criado_em=datetime.now(timezone.utc))

    def calibrar(mm):
        assert client.put(_url(), headers=cab, json={"mm_por_pixel": mm, "pixel_arquivo_mm": ESP_XY, "metodo": "valor"}).status_code == 200
        assert _conferir(client, cab, mm_por_pixel=mm).status_code == 200

    def situacao(*momentos):
        db.expire_all()
        return [escala_do_momento(db, serie, m) for m in momentos]

    no_arquivo, antigo = momento(ESP_XY), momento()  # `antigo`: de antes de a escala ser guardada
    assert situacao(no_arquivo, antigo) == [False, False]  # nunca calibrada
    calibrar(ESP_XY)  # so confirma o valor do arquivo
    assert situacao(no_arquivo, antigo) == [None, False]
    calibrar(0.8)
    com_08, antigo = momento(0.8), momento()
    assert situacao(no_arquivo, com_08, antigo) == [False, None, None]
    # a pagina ficou aberta desde antes da troca, ou abriu sem conseguir ler a calibracao
    assert situacao(momento(ESP_XY)) == [False]
    calibrar(ESP_XY)  # volta ao valor do arquivo
    assert situacao(no_arquivo, com_08, antigo) == [None, False, False]
    calibrar(0.6)
    # momento novo, numa serie gerada na escala antiga
    db.add(ReconstrucaoMPR(orthanc_reference_id=serie.id, plano="axial", serie_uid="1.2.mpr", numero_serie=9, parametros={"pixel_origem_mm": 0.8},
                           total_cortes=1, tamanho_pixel_mm=0.8, instancias_orthanc=[]))
    db.commit()
    try:
        assert situacao(momento(0.6), momento(0.8, "1.2.mpr")) == [None, False]
        calibrar(0.8)  # a serie gerada volta a valer
        assert situacao(momento(0.8, "1.2.mpr")) == [None]
    finally:
        db.query(ReconstrucaoMPR).filter(ReconstrucaoMPR.serie_uid == "1.2.mpr").delete()
        db.commit()


# ------------------------------------------------------------ RDX-037: conferencia no 2o objeto
LINHA = {"mm_por_pixel": 0.8, "pixel_arquivo_mm": ESP_XY, "metodo": "linha", "referencia_mm": 8.5, "estrutura": "coroa do 11", "referencia_uid": "m-1"}


def test_conferencia_confirma_e_registra_quem_quando_e_o_que(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    cab = _cab(client, criar_usuario)
    outro = criar_usuario(perfil=UserRole.curador)
    assert _conferir(client, cab).status_code == 409  # ainda nao calibrou
    client.put(_url(), headers=cab, json=LINHA)
    r = _conferir(client, cabecalho_auth(obter_token(client, outro.email)))
    assert r.status_code == 200, r.text
    lido = client.get(_url(), headers=cab).json()
    assert lido == r.json() and lido["confirmada"] is True
    c = lido["calibracao"]["conferencia"]
    assert c.pop("conferido_em")
    assert c == {"medido_mm": 20.4, "real_mm": 20, "estrutura": "régua de acrílico", "conferido_por": outro.nome}
    log = db.query(AuditLog).filter(AuditLog.acao == "calibracao_conferida", AuditLog.usuario_id == outro.id).one()
    assert SERIE in log.detalhes and "medido 20.4 mm, real 20 mm" in log.detalhes
    # calibrar de novo: a escala muda e a conferencia antiga nao vale
    r = client.put(_url(), headers=cab, json={**LINHA, "mm_por_pixel": 0.7}).json()
    assert r["confirmada"] is False and r["calibracao"]["conferencia"] is None and r["calibracao"]["referencia_uid"] == "m-1"


@pytest.mark.parametrize("outros, status, motivo", [
    ({"medido_mm": 21.0}, 200, ""),
    ({"medido_mm": 19.0}, 200, ""),
    ({"medido_mm": 21.1}, 422, "5,5%"),
    ({"medido_mm": 18.9}, 422, "5,5%"),
    ({"medido_mm": 8.8, "real_mm": 8}, 200, ""),  # 10%, mas dentro de 1 pixel (0,8 mm)
    ({"medido_mm": 8.9, "real_mm": 8}, 422, "11,3%"),
    ({"medido_mm": 7.9, "real_mm": 7.9}, 422, "pequeno demais"),
    ({"estrutura": " Coroa  do 11 "}, 422, "outro objeto"),
    ({"medida_uid": "m-1"}, 422, "outro objeto"),
    ({"mm_por_pixel": 0.4}, 409, "mudou"),
    ({"estrutura": "   "}, 422, ""),
    ({"real_mm": 0}, 422, ""),
])
def test_conferencia_so_aceita_outro_objeto_que_bate(client, criar_usuario, serie, orthanc_falso, outros, status, motivo):  # noqa: F811
    cab = _cab(client, criar_usuario)
    client.put(_url(), headers=cab, json=LINHA)
    r = _conferir(client, cab, **outros)
    assert r.status_code == status, r.text
    assert motivo in str(r.json().get("detail", ""))
    assert client.get(_url(), headers=cab).json()["confirmada"] is (status == 200)


@pytest.mark.parametrize("perfil", [UserRole.estudante, UserRole.professor, UserRole.pesquisador])
def test_quem_nao_e_curador_nao_confere(client, criar_usuario, serie, orthanc_falso, perfil):  # noqa: F811
    client.put(_url(), headers=_cab(client, criar_usuario), json=LINHA)
    assert _conferir(client, _cab(client, criar_usuario, perfil)).status_code == 403
    assert client.post(f"{_url()}/conferencia", json={}).status_code == 401


def test_calibrar_e_conferir_ao_mesmo_tempo_nao_confirma_a_escala_nova(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # a conferencia comecou antes e ainda nao terminou: calibrar espera por ela e a descarta
    from threading import Thread

    cab = _cab(client, criar_usuario)
    client.put(_url(), headers=cab, json=LINHA)
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == SERIE).with_for_update().one()
    respostas = []
    outra = Thread(target=lambda: respostas.append(client.put(_url(), headers=cab, json={**LINHA, "mm_por_pixel": 0.3})))
    outra.start()
    outra.join(1.5)
    assert outra.is_alive()  # esta esperando a trava
    c.conferido_em = c.calibrado_em
    db.commit()
    outra.join(10)
    assert respostas[0].status_code == 200
    assert client.get(_url(), headers=cab).json()["confirmada"] is False
