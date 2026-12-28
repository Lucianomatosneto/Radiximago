"""
Aula guiada e exercicio da tomografia (05/12/2026, Onda 2 da Estacao):
- so os perfis de grupos criam; so em exame que o dono pode abrir;
- so o dono edita, apaga e compartilha (e so com os PROPRIOS grupos);
- quem participa do grupo ve SEM as respostas e pode responder;
- a correcao e na hora e NADA da resposta e guardado (decisao do Luciano);
- auditoria sem os textos; sai junto com a conta do dono.
"""
from app.modules.audit_logs import AuditLog
from app.modules.aulas import RoteiroAula, RoteiroAulaGrupo, apagar_roteiros_da_pessoa
from app.modules.curations import StatusCuradoria
from app.modules.grupos import GrupoEnvio, GrupoEnvioMembro
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token

CENA = {"tipo": "cena", "titulo": "Canal mandibular", "texto": "Veja o trajeto no coronal", "layout": "quatro",
        "quadro": "coronal", "janela": "osso", "espessura_mm": 1, "modo": "media", "centro": [10.123, 20, 30]}
PERGUNTA = {"tipo": "pergunta", "titulo": "Exercício", "texto": "Clique no forame mentual", "centro": [10, 20, 30],
            "resposta": "Forame mentual", "alvo": [12, 22, 30], "raio_mm": 4}


def _grupo(db, dono, membros):
    g = GrupoEnvio(dono_id=dono.id, nome=f"Turma {dono.id}")
    db.add(g)
    db.flush()
    for m in membros:
        db.add(GrupoEnvioMembro(grupo_id=g.id, usuario_id=m.id))
    db.commit()
    return g


def _apagar_grupos(db, *grupos):
    for g in grupos:
        db.query(GrupoEnvio).filter(GrupoEnvio.id == g.id).delete()
    db.commit()


def test_professor_cria_edita_compartilha_e_aluno_responde_sem_ver_a_resposta(client, db, criar_usuario, criar_ficha):
    prof = criar_usuario(perfil=UserRole.professor)
    aluno = criar_usuario()
    estranho = criar_usuario()
    t_prof, t_aluno, t_estranho = (obter_token(client, u.email) for u in (prof, aluno, estranho))
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    grupo = _grupo(db, prof, [aluno])
    try:
        r = client.post("/aulas", json={"serie_uid": serie, "titulo": "  Mandíbula  ", "passos": [CENA, PERGUNTA]},
                        headers=cabecalho_auth(t_prof))
        assert r.status_code == 201, r.text
        aula = r.json()
        assert aula["titulo"] == "Mandíbula" and aula["e_dono"] is True
        assert aula["passos"][0]["centro"] == [10.12, 20.0, 30.0]
        assert aula["passos"][0]["alvo"] is None  # cena nao guarda resposta
        assert aula["passos"][1]["alvo"] == [12.0, 22.0, 30.0]
        # RDX-200: o plano que o quadro mostrava, em serie nao axial; passo sem isso continua valendo
        assert aula["passos"][0]["mostra"] is None
        for mostra, situacao in (("axial", 200), ("obliquo", 422), (None, 200)):
            r = client.put(f"/aulas/{aula['id']}", json={"titulo": "Mandíbula", "passos": [{**CENA, "mostra": mostra}, PERGUNTA]}, headers=cabecalho_auth(t_prof))
            assert r.status_code == situacao, r.text
            if situacao == 200:
                assert r.json()["passos"][0]["mostra"] == mostra
        # antes de compartilhar: o aluno nao ve
        assert client.get(f"/aulas?serie={serie}", headers=cabecalho_auth(t_aluno)).json()["compartilhadas"] == []
        assert client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_aluno)).status_code == 404
        # compartilha com o proprio grupo
        assert client.put(f"/aulas/{aula['id']}/grupos", json={"grupos": [grupo.id]}, headers=cabecalho_auth(t_prof)).json() == {"grupos": [grupo.id]}
        lista = client.get(f"/aulas?serie={serie}", headers=cabecalho_auth(t_aluno)).json()
        assert lista["minhas"] == [] and len(lista["compartilhadas"]) == 1
        vista = client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_aluno)).json()
        assert vista["e_dono"] is False and vista["grupos"] == []
        p2 = vista["passos"][1]
        assert p2["pergunta"] is True and "alvo" not in p2 and "resposta" not in p2 and "raio_mm" not in p2
        assert p2["tentativas"] == 3  # o aluno ve o numero de tentativas (regra, nao resposta)
        # quem nao participa nao ve nem responde
        assert client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_estranho)).status_code == 404
        assert client.post(f"/aulas/{aula['id']}/passos/2/responder", json={"ponto": [12, 22, 30]},
                           headers=cabecalho_auth(t_estranho)).status_code == 404
        # o aluno responde: perto acerta, longe erra; a correcao NAO revela a resposta (08/12/2026)
        antes = db.query(AuditLog).count()
        certo = client.post(f"/aulas/{aula['id']}/passos/2/responder", json={"ponto": [13, 23, 31]}, headers=cabecalho_auth(t_aluno)).json()
        assert certo == {"acerto": True}  # so acerto: nem distancia, nem alvo, nem resposta
        errado = client.post(f"/aulas/{aula['id']}/passos/2/responder", json={"ponto": [30, 22, 30]}, headers=cabecalho_auth(t_aluno)).json()
        assert errado == {"acerto": False}
        # NADA da resposta foi guardado (nem auditoria)
        assert db.query(AuditLog).count() == antes
        # o passo 1 nao e pergunta; numero fora da lista
        assert client.post(f"/aulas/{aula['id']}/passos/1/responder", json={"ponto": [1, 2, 3]}, headers=cabecalho_auth(t_aluno)).status_code == 404
        assert client.post(f"/aulas/{aula['id']}/passos/9/responder", json={"ponto": [1, 2, 3]}, headers=cabecalho_auth(t_aluno)).status_code == 404
        # so o dono edita / apaga / compartilha
        assert client.put(f"/aulas/{aula['id']}", json={"titulo": "x", "passos": [CENA]}, headers=cabecalho_auth(t_aluno)).status_code == 403
        r = client.put(f"/aulas/{aula['id']}", json={"titulo": "Mandíbula 2", "passos": [CENA]}, headers=cabecalho_auth(t_prof))
        assert r.status_code == 200 and len(r.json()["passos"]) == 1
        # auditoria sem os textos
        regs = db.query(AuditLog).filter(AuditLog.entidade == "roteiro_aula", AuditLog.entidade_id == aula["id"]).all()
        assert {a.acao for a in regs} == {"aula_criada", "aula_compartilhada", "aula_editada"}
        assert all("forame" not in (a.detalhes or "").lower() and "mandíbula" not in (a.detalhes or "").lower() for a in regs)
        assert client.delete(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_prof)).status_code == 204
        assert db.get(RoteiroAula, aula["id"]) is None
    finally:
        _apagar_grupos(db, grupo)


def test_recusas_perfil_exame_grupo_alheio_e_dados_invalidos(client, db, criar_usuario, criar_ficha):
    prof = criar_usuario(perfil=UserRole.professor)
    outro_prof = criar_usuario(perfil=UserRole.professor)
    aluno = criar_usuario()
    t_prof, t_aluno = obter_token(client, prof.email), obter_token(client, aluno.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    alheio = _grupo(db, outro_prof, [])
    try:
        # estudante nao cria aula
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [CENA]}, headers=cabecalho_auth(t_aluno)).status_code == 403
        # pergunta sem resposta/alvo; ponto invalido; passos demais
        sem_alvo = {**PERGUNTA, "alvo": None}
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [sem_alvo]}, headers=cabecalho_auth(t_prof)).status_code == 422
        ruim = {**CENA, "centro": [1, 2]}
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [ruim]}, headers=cabecalho_auth(t_prof)).status_code == 422
        enorme = {**CENA, "centro": [1e9, 0, 0]}
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [enorme]}, headers=cabecalho_auth(t_prof)).status_code == 422
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [CENA] * 31}, headers=cabecalho_auth(t_prof)).status_code == 422
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "   ", "passos": [CENA]}, headers=cabecalho_auth(t_prof)).status_code == 422
        # exame que o dono nao pode abrir (ficha pendente para professor? usa uid inexistente)
        assert client.post("/aulas", json={"serie_uid": "1.2.999.999", "titulo": "a", "passos": [CENA]}, headers=cabecalho_auth(t_prof)).status_code == 404
        aula = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [CENA]}, headers=cabecalho_auth(t_prof)).json()
        # compartilhar com grupo de OUTRA pessoa: recusado
        assert client.put(f"/aulas/{aula['id']}/grupos", json={"grupos": [alheio.id]}, headers=cabecalho_auth(t_prof)).status_code == 404
        assert db.query(RoteiroAulaGrupo).filter(RoteiroAulaGrupo.roteiro_id == aula["id"]).count() == 0
        # sai junto com a conta
        assert apagar_roteiros_da_pessoa(db, prof.id) == 1
        db.commit()
        assert db.get(RoteiroAula, aula["id"]) is None
    finally:
        _apagar_grupos(db, alheio)


def test_acerto_geometria_fase_b(client, db, criar_usuario, criar_ficha):
    """08/12/2026 (Fase B): a marcacao da lesao e uma FORMA no plano (circulo,
    oval ou seta) X uma FAIXA de cortes ao longo da normal. Acerto = clique
    dentro da forma e dentro da faixa. Pergunta antiga (sem normal) = esfera 3D."""
    prof = criar_usuario(perfil=UserRole.professor)
    t = obter_token(client, prof.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    base = {"tipo": "pergunta", "titulo": "q", "texto": "", "layout": "quatro", "quadro": "axial",
            "janela": "osso", "espessura_mm": 0, "modo": "media", "centro": [0, 0, 10], "resposta": "Lesão"}
    P1 = {**base, "metodo": "inicio_fim", "forma": "circulo", "alvo": [0, 0, 10], "raio_mm": 5,
          "normal": [0, 0, 1], "corte_inicio": [0, 0, 5], "corte_fim": [0, 0, 15]}
    P2 = {**base, "metodo": "centro", "forma": "circulo", "alvo": [0, 0, 10], "raio_mm": 5, "normal": [0, 0, 1]}
    P3 = {**base, "metodo": "centro", "forma": "oval", "alvo": [0, 0, 10], "raio_mm": 6, "raio_b_mm": 3,
          "normal": [0, 0, 1], "cima": [0, 1, 0]}
    P4 = {**base, "metodo": "centro", "forma": "seta", "alvo": [0, 0, 10], "raio_mm": 4,
          "normal": [0, 0, 1], "seta_cauda": [10, 10, 10]}
    P5 = {**base, "alvo": [0, 0, 10], "raio_mm": 5}  # legado: sem normal -> esfera 3D
    aula = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [P1, P2, P3, P4, P5]},
                       headers=cabecalho_auth(t))
    assert aula.status_code == 201, aula.text
    aid = aula.json()["id"]

    def acerto(n, ponto):
        r = client.post(f"/aulas/{aid}/passos/{n}/responder", json={"ponto": ponto}, headers=cabecalho_auth(t))
        return r.json()["acerto"]

    # P1 cilindro (z 5..15, raio 5 no plano xy)
    assert acerto(1, [3, 0, 10]) is True
    assert acerto(1, [3, 0, 20]) is False   # fora da faixa de cortes
    assert acerto(1, [8, 0, 10]) is False   # fora do circulo
    # P2 centro (disco com folga de 3 mm no eixo dos cortes)
    assert acerto(2, [3, 0, 10]) is True
    assert acerto(2, [3, 0, 14]) is False   # corte longe demais
    # P3 oval (raio 6 x 3)
    assert acerto(3, [5, 0, 10]) is True
    assert acerto(3, [0, 4, 10]) is False
    # P4 seta (raio 4 em volta da ponta)
    assert acerto(4, [2, 0, 10]) is True
    assert acerto(4, [6, 0, 10]) is False
    # P5 legado: esfera 3D de raio 5
    assert acerto(5, [0, 0, 13]) is True
    assert acerto(5, [0, 0, 16]) is False
    # validacao: inicio_fim sem os cortes -> 422
    ruim = {**base, "metodo": "inicio_fim", "alvo": [0, 0, 10], "normal": [0, 0, 1]}
    assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [ruim]},
                       headers=cabecalho_auth(t)).status_code == 422


def test_aluno_que_sai_do_grupo_deixa_de_ver(client, db, criar_usuario, criar_ficha):
    prof = criar_usuario(perfil=UserRole.professor)
    aluno = criar_usuario()
    t_prof, t_aluno = obter_token(client, prof.email), obter_token(client, aluno.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    grupo = _grupo(db, prof, [aluno])
    try:
        aula = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [CENA, PERGUNTA]}, headers=cabecalho_auth(t_prof)).json()
        client.put(f"/aulas/{aula['id']}/grupos", json={"grupos": [grupo.id]}, headers=cabecalho_auth(t_prof))
        assert client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_aluno)).status_code == 200
        db.query(GrupoEnvioMembro).filter(GrupoEnvioMembro.grupo_id == grupo.id).delete()
        db.commit()
        assert client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_aluno)).status_code == 404
        assert client.get(f"/aulas?serie={serie}", headers=cabecalho_auth(t_aluno)).json()["compartilhadas"] == []
    finally:
        _apagar_grupos(db, grupo)


def test_gabarito_so_no_fim_e_tentativas_por_questao(client, db, criar_usuario, criar_ficha):
    """08/12/2026 (Fase A do exercicio "ache a lesao"): o professor define o numero
    de tentativas por questao; a resposta (gabarito) so e entregue por uma rota
    propria, usada quando o aluno FINALIZA - nunca na correcao de cada clique."""
    prof = criar_usuario(perfil=UserRole.professor)
    aluno = criar_usuario()
    estranho = criar_usuario()
    t_prof, t_aluno, t_estranho = (obter_token(client, u.email) for u in (prof, aluno, estranho))
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    grupo = _grupo(db, prof, [aluno])
    try:
        pergunta = {**PERGUNTA, "tentativas": 2}
        aula = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [CENA, pergunta]},
                           headers=cabecalho_auth(t_prof)).json()
        client.put(f"/aulas/{aula['id']}/grupos", json={"grupos": [grupo.id]}, headers=cabecalho_auth(t_prof))
        # o aluno ve o numero de tentativas (regra), mas nunca a geometria da resposta
        p2 = client.get(f"/aulas/{aula['id']}", headers=cabecalho_auth(t_aluno)).json()["passos"][1]
        assert p2["tentativas"] == 2 and "alvo" not in p2 and "resposta" not in p2
        # gabarito: dono e participante recebem a resposta; quem nao participa, 404
        gab_prof = client.get(f"/aulas/{aula['id']}/gabarito", headers=cabecalho_auth(t_prof))
        assert gab_prof.status_code == 200
        item = gab_prof.json()["perguntas"][0]
        assert item["numero"] == 2 and item["resposta"] == "Forame mentual" and item["alvo"] == [12.0, 22.0, 30.0]
        assert item["raio_mm"] == 4.0 and item["forma"] == "circulo" and item["metodo"] == "centro" and item["normal"] is None
        gab_aluno = client.get(f"/aulas/{aula['id']}/gabarito", headers=cabecalho_auth(t_aluno))
        assert gab_aluno.status_code == 200 and gab_aluno.json()["perguntas"][0]["resposta"] == "Forame mentual"
        assert client.get(f"/aulas/{aula['id']}/gabarito", headers=cabecalho_auth(t_estranho)).status_code == 404
        # tentativas fora da faixa 1..10: recusado
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [{**PERGUNTA, "tentativas": 0}]},
                           headers=cabecalho_auth(t_prof)).status_code == 422
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [{**PERGUNTA, "tentativas": 99}]},
                           headers=cabecalho_auth(t_prof)).status_code == 422
    finally:
        _apagar_grupos(db, grupo)


def test_raio_grande_aceito_para_estruturas(client, db, criar_usuario, criar_ficha):
    """08/12/2026: marcar ESTRUTURAS grandes (maxila, seio) exige raio maior que
    os 30 mm antigos - o limite subiu para 150 mm. Era isto que barrava o salvar:
    o arrasto na imagem gravava um raio grande e o servidor recusava (erro 422)."""
    prof = criar_usuario(perfil=UserRole.professor)
    t = obter_token(client, prof.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    base = {"tipo": "pergunta", "titulo": "q", "texto": "", "centro": [0, 0, 10],
            "resposta": "Maxila", "alvo": [0, 0, 10], "normal": [0, 0, 1],
            "forma": "oval", "cima": [0, 1, 0]}
    grande = {**base, "raio_mm": 80, "raio_b_mm": 95}
    r = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [grande]},
                    headers=cabecalho_auth(t))
    assert r.status_code == 201, r.text
    assert r.json()["passos"][0]["raio_mm"] == 80.0
    assert r.json()["passos"][0]["raio_b_mm"] == 95.0
    # acima de 150 mm continua recusado (um limite ainda existe)
    demais = {**base, "raio_mm": 200}
    assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [demais]},
                       headers=cabecalho_auth(t)).status_code == 422


def test_caixa_3d_retangulo_e_descritor(client, db, criar_usuario, criar_ficha):
    """08/12/2026 (marcacao evoluida): metodo CAIXA 3D (6 limites), forma
    RETANGULO, e os campos descritor (DeCS) e estrutura (Atlas) ligados a marca."""
    prof = criar_usuario(perfil=UserRole.professor)
    t = obter_token(client, prof.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    base = {"tipo": "pergunta", "titulo": "q", "texto": "", "centro": [0, 0, 10], "resposta": "Maxila"}

    # Caixa 3D: bloco x[-5,5] y[-5,5] z[5,15] + descritor + estrutura
    caixa = {**base, "metodo": "caixa", "alvo": [0, 0, 10], "caixa_min": [-5, -5, 5],
             "caixa_max": [5, 5, 15], "descritor": "Cárie Dentária", "estrutura": "Dente 16"}
    r = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [caixa]}, headers=cabecalho_auth(t))
    assert r.status_code == 201, r.text
    aid = r.json()["id"]
    assert r.json()["passos"][0]["descritor"] == "Cárie Dentária"
    assert r.json()["passos"][0]["estrutura"] == "Dente 16"

    def acerto(n, ponto):
        return client.post(f"/aulas/{aid}/passos/{n}/responder", json={"ponto": ponto}, headers=cabecalho_auth(t)).json()["acerto"]
    assert acerto(1, [0, 0, 10]) is True     # centro do bloco
    assert acerto(1, [4, 4, 14]) is True      # dentro dos seis limites
    assert acerto(1, [0, 0, 30]) is False     # fora em z
    assert acerto(1, [20, 0, 10]) is False    # fora em x

    # Caixa sem os dois cantos -> 422
    incompleta = {**base, "metodo": "caixa", "alvo": [0, 0, 10], "caixa_min": [-5, -5, 5]}
    assert client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [incompleta]},
                       headers=cabecalho_auth(t)).status_code == 422

    # Retangulo girado (cima = eixo y): aceita o canto que o oval recusaria
    ret = {**base, "metodo": "centro", "forma": "retangulo", "alvo": [0, 0, 10],
           "raio_mm": 6, "raio_b_mm": 3, "normal": [0, 0, 1], "cima": [0, 1, 0]}
    aid2 = client.post("/aulas", json={"serie_uid": serie, "titulo": "a", "passos": [ret]},
                       headers=cabecalho_auth(t)).json()["id"]
    r2 = lambda ponto: client.post(f"/aulas/{aid2}/passos/1/responder", json={"ponto": ponto}, headers=cabecalho_auth(t)).json()["acerto"]
    assert r2([5, 2.5, 10]) is True    # dentro do retangulo |u|<=6 |v|<=3 (fora do oval)
    assert r2([5, 4, 10]) is False     # v=4 > 3: fora


def test_descricao_e_pagina_minhas_aulas(client, db, criar_usuario, criar_ficha):
    """Item 8.3: a aula guarda descricao; GET /aulas/minhas lista TODAS as
    aulas do dono com data (criado_em), turmas (grupos) e descricao."""
    prof = criar_usuario(perfil=UserRole.professor)
    t_prof = obter_token(client, prof.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    serie = ficha.orthanc_reference.series_instance_uid
    grupo = _grupo(db, prof, [])
    try:
        r = client.post("/aulas", json={"serie_uid": serie, "titulo": "Aula A", "descricao": "  Caso de canal  ",
                                         "passos": [CENA, PERGUNTA]}, headers=cabecalho_auth(t_prof))
        assert r.status_code == 201, r.text
        aula = r.json()
        assert aula["descricao"] == "Caso de canal"  # guardada e aparada (strip)
        assert aula["criado_em"]
        client.put(f"/aulas/{aula['id']}/grupos", json={"grupos": [grupo.id]}, headers=cabecalho_auth(t_prof))

        mine = client.get("/aulas/minhas", headers=cabecalho_auth(t_prof)).json()
        reg = next(a for a in mine["aulas"] if a["id"] == aula["id"])
        assert reg["descricao"] == "Caso de canal" and reg["criado_em"]
        assert reg["turmas"] == [{"id": grupo.id, "nome": grupo.nome}]
        assert reg["total_passos"] == 2 and reg["total_perguntas"] == 1

        # editar troca a descricao
        r2 = client.put(f"/aulas/{aula['id']}", json={"titulo": "Aula A", "descricao": "Nova", "passos": [CENA]},
                        headers=cabecalho_auth(t_prof))
        assert r2.status_code == 200 and r2.json()["descricao"] == "Nova"

        # descricao grande demais: recusada (422)
        assert client.post("/aulas", json={"serie_uid": serie, "titulo": "b", "descricao": "x" * 501,
                                           "passos": [CENA]}, headers=cabecalho_auth(t_prof)).status_code == 422

        # quem nao cria aulas (aluno) nao acessa a pagina "Minhas aulas"
        aluno = criar_usuario()
        t_aluno = obter_token(client, aluno.email)
        assert client.get("/aulas/minhas", headers=cabecalho_auth(t_aluno)).status_code == 403
    finally:
        apagar_roteiros_da_pessoa(db, prof.id)
        db.commit()
        _apagar_grupos(db, grupo)
